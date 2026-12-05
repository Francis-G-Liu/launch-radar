# launch-radar v6

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty: the
pre-token protocols of a sealed DefiLlama snapshot, ranked by an
implied token value fitted as a **median** on the protocols whose
tokens already trade — and tested by leaving each of them out in
turn. The board opens with its answer (the five protocols to farm
first, and why), every row carries a one-line verdict, a local
uncertainty band, its multiple against traded peers, and a costed
farm plan.

v6 keeps v5's model exactly (same fit, same leave-one-out score)
and rebuilds the presentation around what a reader can verify at
a glance: a headline answer with no duplicate picks, ten ranked
rows visible on the first screen, the blind-test calibration
chart on the board itself, a detail view that shows the full
derivation, the traded peers behind the price (actual caps and
blind predictions), and all six farm steps with cost and time.

## The model

```
ln(implied) = 8.532 + 0.444·ln(TVL) + 0.083·((ln TVL − 18.5)/2)²
              + family effect + category deviation
              − 0.644·tanh((7d − tide)/25) + 0.388·(tide/10)
              − 0.008·ln(1 + age/365) + 0.035·(age unreported)
              + 0.114·(category TVL percentile)
```

Coefficients are not constants typed into the code: `lib/model.ts`
refits them from the snapshot on every run. The fit is a
conditional median — iteratively reweighted ridge minimising
absolute log error on the 128 tokenised protocols with a market
cap, the same quantity the backtest reports. Penalties are
per-term; family (λ=10), category (λ=240) and growth scale are
chosen by deterministic 5-fold cross-validation over 27 grid
points, then the leave-one-out backtest is re-run and printed in
the dashboard.

- **Median, not mean.** Some comparables pair a whole-token cap
  with a slice of TVL (versioned pools, bridge collateral). A mean
  fit compromises with them; a median fit prices the typical
  protocol and leaves the mismatches in the residual tail, where
  the bands show them. The Huber-mean ablation costs +5% median
  error.
- **Size is a curve, not a power.** Elasticity rises with size:
  0.35 at $10M TVL, 0.44 at $100M, 0.54 at $1B. The traded market
  discounts mid-size TVL most heavily.
- **Growth is two terms.** Beating the category tide is
  discounted until the TVL seasons (−0.644 on the tanh-squashed
  excess), while a rising tide itself carries a premium (+0.388
  per 10 points). One term cannot say both; dropping both costs
  +7% median error.
- **Category rank.** The largest protocol in its category earns a
  leader premium raw size misses (+0.114 across the percentile
  range).
- **Family + category pooling.** The family carries the stable
  part of the price (×0.77–×1.60); a category deviates only as far
  as its comparables support. Dropping pooling costs +15%.
- **Age is fitted near zero** (3y vs new ≈ ×0.99; dropping it
  changes median error by +0.3%), so age drives farm readiness
  and plan length instead of value. Chain breadth likewise stays
  out of value.

Leave-one-out on the 128 comparables: median |log err| **1.1887**
(typical error ×3.3), mean **1.5136**, Spearman **0.4837** —
against 1.2748 / 1.5839 / 0.4268 for the v4 Huber-mean model
recomputed on the identical protocol (−6.8% median, −4.4% mean).
A nested check that re-runs the penalty search inside every fold
scores 1.2048, bounding tuning optimism at ~1%. On the 92
board-relevant comparables the score is 1.1778 against v4's
1.3117 (−10.2%). Every ablation is in the dashboard's Method view
and in `RESULTS.md`.

Each row's band is local: 50% and 80% ranges from its own
family's leave-one-out residuals, topped up by nearest
comparables when thin and shrunk toward the global band
(×0.30–×3.25 at 50%). Evidence grades: A = 117 rows, B = 43,
C = 38. Each row also states its implied multiple next to the
median multiple of its five nearest traded peers, so a small
multiple (the board's #1 prices at 0.021× TVL against a peer
median of 0.044×) reads as market context, not as a broken model.

The board ranks all 198 pre-token protocols passing the snapshot
watchlist's exclusion rule (watchlist 40/40 covered; 138 rows
below the $50M floor; implied total $2,056,203,375). Tokenised
protocols are never ranked — they are the comparables. Products
of traded tokens (144) are set aside with reasons. “Records no
token” describes DefiLlama's record, not proof that no token
exists; nothing here predicts a launch.

Each farm plan has six titled steps with explicit cost and time:
wallet setup, two category-specific core actions, a weekly
cadence sized to the protocol's age and momentum, a second-chain
or governance step, and records with stop conditions. The detail
view totals capital, estimated fees, sessions and hands-on
minutes, with a week-by-week timeline.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to `out/`. Serve `out/` statically and open
`dashboard/index.html`; the page needs no network. Node 22+,
standard library only. Two runs write identical bytes (verified).
Screenshot states are deep-linkable (`?detail=<slug>`,
`?seg=watch`, `?compare=<slug>,<slug>`).

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — feature extraction, median-ridge fitting, CV
  penalty search, leave-one-out + nested backtest with ablations,
  local bands and evidence grades, per-row verdicts and peer
  context, board construction, farm-plan generation,
  gate-mirroring validation.
- `dashboard/` — `index.html`, `app.css`, `app.js`: headline
  farm-first answer, KPI line, board with per-row verdicts,
  segment chips (incl. “priced below peers”), filters/sorts, a
  three-way compare tray, and a rail with the blind-test
  calibration chart; per-protocol detail with verdict box, band
  bar, derivation waterfall with running values, traded-peer
  evidence table, sensitivities and the full farm budget;
  analysis charts and a method view printing the fitted
  equation, the blind test in plain multiples, and the limits.
- `screenshots/` — board, detail and filtered renders (1440×1152).
- `vendor/makefun-board.ts` — make.fun's dossier library, unchanged.
- `RESULTS.md` — backtest evidence, rubric mapping, gate self-check.
