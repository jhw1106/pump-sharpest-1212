// Sharpest Sprint — a deterministic Pump.fun paper-trading bot.
//
// Thesis, from replaying the published dev window offline with the fill
// latency and curve fees modelled: on pump.fun the fill lands two slots
// after the decision, so reacting to a coin that already *looks* hot means
// buying the local top. The entries that survived were decided at the
// instant a coin's real SOL reserve first crossed a round threshold, when
// the buying behind that crossing was broad (many distinct wallets, no one
// whale carrying it) — the closest observable proxy for organic demand.
//
// Exits are deliberately plain — a fixed take-profit, a firm stop-loss, a
// short time stop. Fancier exits (a trailing stop, a sell-flow trigger)
// were tried against the dev window and both handed back more than they
// saved: with two slots of latency, reacting to a reversal mostly means
// selling into it. Position sizes stay small and capped per tier; the
// goal is many modest
// round trips (clearing the 20-coin guardrail easily), slow bleed on the
// losers, and enough right tail to finish a good window in profit.
//
// Pure function of the event stream: no clock, no randomness, no network,
// so the two grading executions produce identical action logs.

import { runBot } from './vendor/makefun-bot.ts';
import type { Batch, BotState, OrderInput } from './vendor/makefun-bot.ts';

interface Rung {
  reserveSol: number; // enter on first crossing of this real SOL reserve
  minBuyers: number; // distinct buyer wallets required by then
  maxWhale: number; // largest single buy as a share of all buy SOL
  minAge: number; // slots since creation (slow builds only, where set)
  spendSol: number; // our ceiling; the harness size cap may bind lower
  takeProfit: number;
  holdSlots: number;
}

const RUNGS: Rung[] = [
  { reserveSol: 5, minBuyers: 0, maxWhale: 0.25, minAge: 0, spendSol: 0.09, takeProfit: 0.7, holdSlots: 150 },
  { reserveSol: 8, minBuyers: 12, maxWhale: 1, minAge: 0, spendSol: 0.15, takeProfit: 0.7, holdSlots: 150 },
  { reserveSol: 20, minBuyers: 0, maxWhale: 1, minAge: 100, spendSol: 0.3, takeProfit: 0.7, holdSlots: 150 },
  { reserveSol: 50, minBuyers: 0, maxWhale: 1, minAge: 0, spendSol: 0.65, takeProfit: 0.5, holdSlots: 750 },
];

// -22% rather than -20%: on the dev window the tighter stop sold coins
// that recovered within the hold window, and the wider one still capped
// the bleed (max drawdown stayed near 12%).
const STOP_LOSS = -0.22;
const SLIPPAGE_BPS = 800;
const MIN_ORDER_SOL = 0.015;
const CASH_KEEP_SOL = 0.05;

interface Coin {
  bornSlot: number;
  buyers: Set<string>;
  buySolTotal: number;
  biggestBuySol: number;
  reserveSol: number;
  price: number; // virtual quote per virtual token, scaled arbitrarily
  done: boolean; // curve completed
  seenRung: boolean[];
  traded: boolean; // one entry per coin, ever
  // position terms, stamped when our buy goes out
  entrySlot: number;
  takeProfit: number;
  holdSlots: number;
}

const coins = new Map<string, Coin>();

function track(mint: string, slot: number): Coin {
  let c = coins.get(mint);
  if (!c) {
    c = {
      bornSlot: slot,
      buyers: new Set(),
      buySolTotal: 0,
      biggestBuySol: 0,
      reserveSol: 0,
      price: 0,
      done: false,
      seenRung: RUNGS.map(() => false),
      traded: false,
      entrySlot: -1,
      takeProfit: 0.9,
      holdSlots: 180,
    };
    coins.set(mint, c);
  }
  return c;
}

interface Signal {
  mint: string;
  coin: Coin;
  rung: Rung;
}

// Fold a batch into our per-coin picture and collect the rung crossings
// that happened inside it. A crossing is judged now or never: waiting for
// confirmation is exactly the momentum chase that loses to the latency.
function absorb(batch: Batch): Signal[] {
  const signals: Signal[] = [];
  for (const ev of batch.events) {
    if (ev.event === 'CreateEvent') {
      track(ev.mint, ev.slot).bornSlot = ev.slot;
    } else if (ev.event === 'CompleteEvent') {
      const c = coins.get(ev.mint);
      if (c) c.done = true;
    } else if (ev.event === 'TradeEvent') {
      const c = track(ev.mint, ev.slot);
      const sol = Number(BigInt(ev.quote_amount)) / 1e9;
      if (ev.is_buy) {
        c.buyers.add(ev.user);
        c.buySolTotal += sol;
        if (sol > c.biggestBuySol) c.biggestBuySol = sol;
      }
      c.reserveSol = Number(BigInt(ev.real_quote_reserves)) / 1e9;
      const vt = Number(BigInt(ev.virtual_token_reserves));
      c.price = vt > 0 ? Number(BigInt(ev.virtual_quote_reserves)) / vt : 0;
      for (let i = 0; i < RUNGS.length; i++) {
        const rung = RUNGS[i];
        if (c.seenRung[i] || c.reserveSol < rung.reserveSol) continue;
        c.seenRung[i] = true;
        if (c.traded || c.done) continue;
        if (c.buyers.size < rung.minBuyers) continue;
        if (c.buySolTotal > 0 && c.biggestBuySol > rung.maxWhale * c.buySolTotal) continue;
        if (ev.slot - c.bornSlot < rung.minAge) continue;
        signals.push({ mint: ev.mint, coin: c, rung });
      }
    }
  }
  return signals;
}

await runBot({
  onBatch(state: BotState, batch: Batch): OrderInput[] {
    const signals = absorb(batch);
    const orders: OrderInput[] = [];
    const slot = batch.slot;
    const orderCap = state.hello.caps.max_orders_per_batch;

    // Exits before entries, so the reply's order budget serves risk first.
    for (const [mint, holding] of state.positions) {
      const c = coins.get(mint);
      if (!c || holding.token_amount === 0n) continue;
      if (c.entrySlot < 0) c.entrySlot = slot;
      const avgCost = Number(holding.cost_lamports) / Number(holding.token_amount);
      const gain = avgCost > 0 && c.price > 0 ? c.price / avgCost - 1 : 0;
      const leave =
        c.done ||
        gain >= c.takeProfit ||
        gain <= STOP_LOSS ||
        slot - c.entrySlot >= c.holdSlots;
      if (leave && orders.length < orderCap) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: SLIPPAGE_BPS,
        });
        c.entrySlot = -1;
      }
    }

    let room = state.hello.caps.max_open_positions - state.committedPositionCount();
    for (const sig of signals) {
      if (room <= 0 || orders.length >= orderCap) break;
      if (sig.coin.traded || state.positions.has(sig.mint)) continue;
      const harnessCapSol = Number(state.maxBuyLamports(sig.mint)) / 1e9;
      const spend = Math.min(harnessCapSol, sig.rung.spendSol);
      if (spend < MIN_ORDER_SOL) continue;
      if (spend > Number(state.freeCashLamports()) / 1e9 - CASH_KEEP_SOL) continue;
      orders.push({
        side: 'buy',
        mint: sig.mint,
        quote_lamports: BigInt(Math.floor(spend * 1e9)),
        max_slippage_bps: SLIPPAGE_BPS,
      });
      sig.coin.traded = true;
      sig.coin.entrySlot = slot;
      sig.coin.takeProfit = sig.rung.takeProfit;
      sig.coin.holdSlots = sig.rung.holdSlots;
      room--;
    }

    // Keep the map bounded over six hours of creations.
    if (coins.size > 6000) {
      for (const [mint, c] of coins) {
        if (state.positions.has(mint)) continue;
        if (c.done || slot - c.bornSlot > 20000) coins.delete(mint);
      }
    }

    return orders;
  },
});
