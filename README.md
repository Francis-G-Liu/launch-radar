# launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: the pre-token protocols of a sealed DefiLlama snapshot,
ranked by an implied token value worked out from their own figures, each with
a concrete plan for farming it.

## The model

Implied value = TVL × credibility-weighted category multiple ×
relative-growth factor × log-age factor × breadth factor.

- **Category multiple**: the median market-cap / TVL ratio of the tokenised
  protocols in the same category, blended toward the global median (0.20×)
  by credibility n / (n + 5) — one comparable moves the price a sixth of
  the way, fifteen move it three quarters. Twenty-one of the snapshot's
  categories have fewer than three comparables; the blend keeps what little
  they say instead of throwing it away. Clamped to 0.05–1.50.
- **Growth factor**: 1 + 0.5 × the protocol's 7-day TVL change minus its
  category's median change, the gap clamped to −25…+100 points. Beating the
  category's own tide is what counts, not the week's direction.
- **Age factor**: 1 + 0.20 × ln(1 + days / 365) / ln(4), capped at three
  years (up to 1.20×). Each extra year with no token recorded matters, but
  less than the last.
- **Breadth factor**: up to 1.15× for six or more chains.

Each farm plan has six steps, each with what it costs and how long it takes:
wallet setup, two category-specific actions, a weekly cadence, a second-chain
step (or a governance step where the protocol runs on one chain), and
record-keeping.

The board holds the snapshot's whole 40-protocol watchlist plus the
highest-TVL pre-token protocols below the $50M floor that pass the same
exclusion rule — 198 rows in all. Protocols whose token already trades never
enter the board; they appear only as the comparables the multiples come from.
“Records no token” means the snapshot's record carries no token; it is not
proof a protocol has none, and nothing here predicts whether or when any
protocol issues a token.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

That writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` into `out/`. Serve `out/` with any static HTTP server and open
`dashboard/index.html` — the page needs no network.

## Layout

- `main.ts` — entrypoint: reads the snapshot, builds the board, writes the
  output (Node 22, standard library only).
- `lib/model.ts` — the model, the farm-step generator and the board checks.
- `vendor/makefun-board.ts` — make.fun's dossier library, unchanged.
- `dashboard/` — the page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — three renders of the dashboard: the board, a detail view,
  a filtered view.

---

<sub>Entered on [make.fun](https://make.fun/?ref=weyfgvzj&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
