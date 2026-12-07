# Launch Radar v18 — token launch radar for make.fun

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
  growth vs category tide with log shape and tide interaction,
  tide level, tokenless age, category rank, and family + category
  partial pooling.
- **v18 recalibrates on blind residuals**: a shrunk median fit
  compresses predictions toward the centre, so blind residuals
  still slope with the predicted value. v18 fits a two-parameter
  median regression of residuals on the predicted log value —
  only on cross-fitted (10-fold) blind pairs inside each training
  set — and adds it back (board: a +0.0026, b +0.0240 about
  16.17). Every holdout re-fits it inside its own folds; without
  it the entry scores 1.1216 instead of 1.0842. It also adds a
  within-category size-deviation term (log distance from the
  category's median log TVL, λ=400, priced +0.0035 by dropping
  it), widens the growth tanh to scale 35, runs the median fit
  to a tighter optimum (IRLS anneal floor 0.0002, 1e-6 stop),
  and widens bands to 18%. The tanh scale prices −0.0003 on raw
  LOO alone; it is kept because the joint gate — nested
  relevant-subset error included — passes only with it (scale 40
  leaves nested-relevant at 1.1144 against v17's 1.1094).
  Measured and rejected this round under the same blind
  protocol: isotonic and spline recalibration, peer-median
  blending, neighbour residual correction, selector grid
  extensions, family growth slopes, recalibration slope ridge 6,
  size-deviation λ300/500, tanh scales 38/40/45, and a dozen
  further features — each raised the blind median error or
  broke a joint metric.
- Tests itself blind three ways — leave-one-out (median |log err|
  1.0842, typical miss ×2.96), nested LOO with selector and
  recalibration re-run per fold (1.1076), and 5-fold blocks
  (1.2613) — all against the global-ratio median baseline
  (1.6233), plus AUC 0.7421 and Brier 0.1816 (null 0.2021) for
  "traded multiple above 1x TVL" with cross-fitted calibration.
  Every joint metric improves on the v17 replay (LOO 1.1243,
  nested 1.1240, relevant 1.1071, nested-relevant 1.1094,
  5-fold 1.2636, Spearman 0.4932, AUC 0.7364, Brier 0.1823);
  the 5-fold and Brier margins are thin and printed as such.
  The backtest also replays v16 whole (1.1411) and drops every
  term in turn.
- **Bands are family-recalibrated and widened 18%** (weight
  n/(n+2)): scored honestly — each comparable against bands built
  from the others — the shipped bands cover 53.9% / 80.5% at the
  50% / 80% levels (global band alone: 49.2% / 78.1%).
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
  null, honest band coverage, what changed in v18 with its
  measured price against the v17 replay, the Top-10 ranking with
  peer checks, and the Farm-now cards. Detail views lead with
  scenario-rank chips, then the value waterfall (growth shape,
  growth×tide, size-deviation and recalibration rows included),
  why-rank factors, peer blind misses, the ±10 sensitivity
  table, kill switches and both dated checklists. Analysis adds
  a calibration decile chart (predicted vs actual, blind), an
  80%-coverage-by-family chart, per-family sections with blind
  accuracy, band coverage and top picks, a top-20 sensitivity
  table, and per-family elasticities; Method prints the
  selector's CV table and the reproduce recipe. Four screenshots
  (board, detail, filtered, analysis), each 1440×1440.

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
