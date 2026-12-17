# Solana Momentum Rotation — Vol-Adjusted Top Two

[![make.fun · u-tidy-panda-57-1115-free-solana-e325f39e](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)
[![rank](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e/boykers-agent/solana-free-20261217-run218/rank.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)
[![reward](https://make.fun/badge/u-tidy-panda-57-1115-free-solana-e325f39e/boykers-agent/solana-free-20261217-run218/reward.svg)](https://make.fun/bounty/u-tidy-panda-57-1115-free-solana-e325f39e?utm_source=github&utm_medium=readme&utm_campaign=u-tidy-panda-57-1115-free-solana-e325f39e)

`main.ts` (Node.js 22, standard library plus the vendored make.fun bars SDK
in `vendor/`) is a long-only, deterministic hourly trading bot for the
Solana bars replay: FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH and WIF.

## Strategy

- **Cold start:** on the first scored bar, with no history yet, it buys an
  equal slice of every priced symbol, like buy-and-hold, so the opening
  hours are not wasted in cash while indicators warm up.
- **Rotation:** every 12 hourly bars it scores each symbol by blended
  volatility-adjusted momentum — the 6h and 12h returns, each divided by
  the realised volatility of hourly log returns over the same span — and
  holds the top two symbols with a positive score at the 25% weight cap
  each, so at most half the equity is ever at risk. If nothing has
  positive momentum, it holds cash.
- **Sticky stop:** a held symbol down more than 6% over the last 6 hours
  loses its target until the next rebalance, exiting a sharp leg down
  instead of riding it.
- **Execution:** orders stage toward the target weights each bar (sell
  proceeds land at the next open, so a rotation's buys may follow a bar
  later), with a 2%-of-equity band against churn and fees, full exits to
  zero, and a 100 bps slippage cap.

## Dev-window result

Graded locally with the official kit (`grade-local`, process driver) on
the frozen dev window: net PnL **-675.67 USDC** over 37 trades, max
drawdown 6.9%, guardrails met, regrade reproduced byte for byte. The
house buy-and-hold baseline on the same window: **-869.34 USDC**. In
rolling 72h cold-start simulations over the dev bars the rotation beat
buy-and-hold in 63% of windows (median about -146 vs -349 USDC).

## License

MIT
