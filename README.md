# Launch Radar v17 — token launch radar for make.fun

[![make.fun](https://img.shields.io/badge/make.fun-token--radar--01-teal)](https://make.fun/c/token-radar-01)

Entry for the make.fun **token-radar-01** bounty ($1,325): a program
(`main.ts`, Node 22, standard library only) that reads the sealed
DefiLlama snapshot, prices pre-token protocols the way the market
prices traded tokens, and writes a dashboard ranking them by implied
launch value — each row with scenario ranks, a ±10-rank sensitivity
line, kill switches, a dated verification checklist and a costed
farm plan.

## What it does

- Fits a median (L1) ridge model on the 128 protocols whose tokens
  already trade: cubic size curve in log-TVL, family size-slope
  deviations (each family prices size at its own shrunk rate),
  growth vs category tide, tide level, tokenless age, category
  rank, and family + category partial pooling.
- **v17 gives growth a shape**: beside the tanh term it adds a
  signed-log term `sign(rel)·ln(1+|rel|/10)` (strong growers keep
  separating from extreme ones instead of saturating together)
  and a growth×tide interaction, both at a fixed shape penalty
  λ=100 and each priced by dropping it. The size curve's
  quadratic/cubic penalties double (λ100 → λ200): at v16's
  penalties the curve bends for a handful of very large
  comparables, and the doubled shrinkage wins on every holdout.
  The selector grid moves where v16's answer sat on a boundary
  (category pooling gains 7680, growth gains 20), and the nested
  grid gains the growth dimension. Chosen: category λ=7680,
  category-rank λ=30, growth λ=30, slope λ=300 (34 of 240
  candidates tied under the median-first rule). Measured and
  rejected this round under the same blind protocol: bagged
  refits, per-family residual recalibration, relevant-only and
  relevance-weighted training, chain-count and chain-identity
  flags, size hinges, category-size/volatility terms, age
  buckets and a category-rank square — each raised the blind
  median error or broke a joint metric.
- Tests itself blind three ways — leave-one-out (median |log err|
  1.1243, typical miss ×3.08), nested LOO with the selector
  re-run per fold (1.1240), and 5-fold blocks (1.2636) — all
  against the global-ratio median baseline (1.6233), plus AUC
  0.7364 and Brier 0.1823 (null 0.2021) for "traded multiple
  above 1x TVL" with cross-fitted calibration. The backtest
  replays v16 whole (1.1411), v15's selector (1.1544) and v14's
  (1.1619) under the same protocol, prices the curve shrinkage
  against λ100 (1.1433), and drops every term in turn.
- **Bands are family-recalibrated and widened 15%** (weight
  n/(n+2)): scored honestly — each comparable against bands built
  from the others — the shipped bands cover 51.6% / 79.7% at the
  50% / 80% levels (global band alone: 49.2% / 78.9%).
  Per-family coverage is charted in the Analysis view.
- Ranks all 198 rankable pre-token protocols (watchlist 40/40),
  each with a 50%/80% family band, a peer-median price check
  (five nearest traded peers), bootstrap rank intervals (24
  seeded refits), scenario ranks with scenario values, quantified
  kill switches with distances, a decision tier (Farm now /
  Watch / Monitor), a dated verification checklist and a
  six-step costed farm plan. The top 40 rows also carry a
  sensitivity line: the TVL change (re-priced through the model)
  and 7-day growth change (through all three growth terms) that
  would move them ten ranks.
- The dashboard's first screen is the evidence cover: method in
  one line, sample sizes, the three holdouts, AUC, Brier vs
  null, honest band coverage, what changed in v17 with its
  measured price against the v16 replay, the Top-10 ranking with
  peer checks, and the Farm-now cards. Detail views lead with
  scenario-rank chips, then the value waterfall (growth shape
  and growth×tide rows included), why-rank factors, peer blind
  misses, the ±10 sensitivity table, kill switches and both
  dated checklists. Analysis adds a calibration decile chart
  (predicted vs actual, blind), an 80%-coverage-by-family chart,
  per-family sections with blind accuracy, band coverage and top
  picks, a top-20 sensitivity table, and per-family elasticities;
  Method prints the selector's CV table and the reproduce recipe.
  Four screenshots (board, detail, filtered, analysis), each
  1440×1440.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` (via `vendor/makefun-board.ts`) to the output
directory. Two runs write identical bytes; the program exits 0 even
on damaged snapshots (coercive parsing, fallbacks, board repair).

## Layout

- `main.ts` — entrypoint and output pipeline
- `lib/model.ts` — snapshot parsing, model, selector, backtest, board, farm plans
- `dashboard/` — static page (no network): board, detail, analysis, method
- `screenshots/` — four renders of the shipped page
- `vendor/makefun-board.ts` — the kit's dossier library

Implied value is this entry's own claim — what a token would be
worth if the protocol's record stayed as it is. It does not predict
whether or when a token is issued.

---
Built by Francis-G-Liu for make.fun · ref=weyfgvzj
