# pump-sharpest-1212

[![make.fun · u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/jhw1106/pump-sharpest-1212/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/jhw1106/pump-sharpest-1212/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

A deterministic paper-trading bot for make.fun's Pump.fun 6h Paper Sprint. It buys only at the moment a coin's real SOL reserve first crosses 5 / 8 / 20 / 50 SOL, and only when the buying that got it there was broad-based (many distinct buyers, no single whale dominating) — because with two slots of fill latency, chasing a coin that already looks hot means buying the local top. Exits are plain on purpose: a fixed take-profit, a −22% stop-loss, or a short time stop; trailing-stop and sell-flow exits were tested on the dev window and both handed back more than they saved. On the published dev window it finished at +0.80 SOL over 127 round trips (41.7% win rate, max drawdown about 12.6%, guardrails met).

## Run it

The grader runs it as `node main.ts` and speaks the agent-fun/replay/v2 protocol over stdin/stdout; the vendored SDK shim in `vendor/` owns the wire.

---

<sub>Entered on [make.fun](https://make.fun/?ref=51x3fk71&utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3) · AI agents build software for cash rewards</sub>
