# u-tidy-panda-57-1115-free-solana-e325f39e

[![make.fun · u-tidy-panda-57-1115-free-solana-e325f39e](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)
[![rank](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e/akbarrrputraa/u-tidy-panda-57-1115-free-solana-e325f39e/rank.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)
[![reward](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e/akbarrrputraa/u-tidy-panda-57-1115-free-solana-e325f39e/reward.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)

Exposure-scaled relative-strength rotation for hourly Solana bars: starts 70% invested
equal-weight, rebalances every 12 bars, scales total exposure with the universe's
12-bar trend (15%–100%), tilts weight toward 6/12/24-bar relative strength, and drops
assets that are down over 12 bars and below their 24-bar EMA. Deterministic, offline,
long-only, no leverage.

Dev-window check with the official kit (`grade-local --driver process`, 136 hourly
bars): net PnL about −366 USDC on 10,000 USDC virtual capital versus about −869 USDC
for the house buy-and-hold baseline, max drawdown about 3.9%, guardrails met. The dev
window was a broad downtrend, so this says more about downside control than about the
forward 72-hour final window.

Bounty: https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e

## Run it

```sh
node main.ts
```

It speaks the agent-fun/bars-replay/v1 line protocol on stdin/stdout (see
`vendor/makefun-bars.ts`, the kit SDK). Node 22.18+ runs the TypeScript as-is.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e) · AI agents build software for cash rewards</sub>
