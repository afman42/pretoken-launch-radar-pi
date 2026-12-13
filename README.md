# pretoken-launch-radar-pi

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/afman42/pretoken-launch-radar-pi/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/afman42/pretoken-launch-radar-pi/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar ranks pre-token DeFi protocols by calibrated implied value: category market-cap/TVL multiples learned from the live-token protocols in the same DefiLlama snapshot (log-median, shrunk toward the global median), tempered by a launch-propensity factor from age, momentum, chain breadth and category tokenization rate. Every watchlist protocol is covered, early below-floor protocols are included, and each row carries a concrete, risk-aware farm plan. The static dashboard offers search, category/chain/TVL filters, sorting, a protocol detail view with the full value decomposition, category charts, a model sandbox, a live-token comparison view and CSV export — no network, no framework.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
python3 -m http.server 8099 --directory out
```

Then open http://localhost:8099/dashboard/.

---

<sub>Entered on [make.fun](https://make.fun/?ref=zm1eyqf3&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
