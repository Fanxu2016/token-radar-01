# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Fanxu2016/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Fanxu2016/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over a sealed DefiLlama snapshot: it scores every protocol that records no token with a four-factor model (TVL, seven-day growth, age with no token, chain breadth), ranks all 198 of them by implied value with the 40-protocol watchlist fully covered, and gives each one an eight-step farm plan with costs and times. Wrapped, staked and bridged products of tokens that already trade are left off the board, and live-token protocols are set aside with their market caps shown. The dashboard is a static page with search, category and chain filters, sortable columns, a per-protocol detail view that recomputes the model in the browser, and a what-if sandbox for the model weights.

## Run it

```sh
node main.ts --input snapshot.json --output out
```

Then open `out/dashboard/index.html` in a browser. The program writes `out/board.json`, `out/data.js` and `out/dossier.json`, and copies the dashboard and screenshots into `out/`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=7jejj3rk&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
