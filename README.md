# Launch Radar v15 — token launch radar for make.fun

[![make.fun](https://img.shields.io/badge/make.fun-token--radar--01-teal)](https://make.fun/c/token-radar-01)

Entry for the make.fun **token-radar-01** bounty ($1,325): a program
(`main.ts`, Node 22, standard library only) that reads the sealed
DefiLlama snapshot, prices pre-token protocols the way the market
prices traded tokens, and writes a dashboard ranking them by implied
launch value — each row with scenario ranks, kill switches, a dated
verification checklist and a costed farm plan.

## What it does

- Fits a median (L1) ridge model on the 128 protocols whose tokens
  already trade: cubic size curve in log-TVL, family size-slope
  deviations (each family prices size at its own shrunk rate),
  growth vs category tide, tide level, tokenless age, category
  rank, and family + category partial pooling.
- **v15 rebuilds penalty selection**: repeated stratified 5-fold
  CV (3 seeded repeats, strata = family × size tercile) over a
  108-point grid, with a paired one-standard-error rule toward
  the median — candidates tied with the best CV mean within one
  paired SE (6 of 108) compete on CV median, the quantity the
  headline reports. Chosen: category λ=1920, category-rank
  λ=100, growth λ=30, slope λ=300.
- Tests itself blind three ways — leave-one-out (median |log err|
  1.1544, typical miss ×3.17), nested LOO with the selector
  re-run per fold (1.1569), and 5-fold blocks (1.2689) — all
  against the global-ratio median baseline (1.6233), plus AUC
  0.7310 and Brier 0.1834 (null 0.2021) for "traded multiple
  above 1x TVL" with cross-fitted calibration. The selector
  itself is priced against v14's (1.1619) under the same
  protocol; every model term is priced by dropping it.
- Ranks all 198 rankable pre-token protocols (watchlist 40/40),
  each with a 50%/80% band from family blind-test residuals, a
  peer-median price check (five nearest traded peers), bootstrap
  rank intervals (24 seeded refits), scenario ranks with
  scenario values, quantified kill switches with distances, a
  decision tier (Farm now / Watch / Monitor), a dated
  verification checklist (token status, TVL vs kill levels,
  tide, week-4 gate) and a six-step costed farm plan with a
  dated checklist.
- The dashboard's first screen is the evidence cover: method in
  one line, sample sizes, the three holdouts, AUC, Brier vs
  null, band coverage, what changed in v15 with its measured
  price, the Top-10 ranking with peer checks, and the Farm-now
  cards. Detail views lead with scenario-rank chips, then the
  value waterfall as log-scale bars, why-rank factors, peer
  blind misses, kill switches and both dated checklists;
  Analysis adds a blind predicted-vs-actual scatter and
  per-family elasticities; Method prints the selector's CV
  table and the reproduce recipe.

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
- `screenshots/` — three renders of the shipped page
- `vendor/makefun-board.ts` — the kit's dossier library

Implied value is this entry's own claim — what a token would be
worth if the protocol's record stayed as it is. It does not predict
whether or when a token is issued.

---
Built by Francis-G-Liu for make.fun · ref=weyfgvzj
