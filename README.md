# Launch Radar v13 — token launch radar for make.fun

[![make.fun](https://img.shields.io/badge/make.fun-token--radar--01-teal)](https://make.fun/c/token-radar-01)

Entry for the make.fun **token-radar-01** bounty ($1,325): a program
(`main.ts`, Node 22, standard library only) that reads the sealed
DefiLlama snapshot, prices pre-token protocols the way the market
prices traded tokens, and writes a dashboard ranking them by implied
launch value — each row with a costed, dated farm plan.

## What it does

- Fits a median (L1) ridge model on the 128 protocols whose tokens
  already trade: cubic size curve in log-TVL, growth vs category
  tide, tide level, tokenless age, category rank, and family +
  category partial pooling. Penalties are chosen by 5-fold CV inside
  the program.
- Tests itself blind three ways — leave-one-out, nested LOO
  (penalties re-chosen per fold), and 5-fold blocks — all scored
  against the global-ratio median baseline, plus an AUC/Brier score
  for "traded multiple above 1x TVL" with cross-fitted calibration.
- Ranks all 198 rankable pre-token protocols (watchlist 40/40), each
  with a 50%/80% band from family blind-test residuals, a
  peer-median price check (five nearest traded peers), bootstrap
  rank intervals (24 seeded refits), scenario ranks, quantified
  kill switches, a decision tier (Farm now / Watch / Monitor), and
  a six-step costed farm plan with a dated checklist.
- The dashboard's first screen is the evidence: LOO/nested/5-fold
  errors, AUC, Brier vs null, band coverage, and the Farm-now cards.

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
- `lib/model.ts` — snapshot parsing, model, backtest, board, farm plans
- `dashboard/` — static page (no network): board, detail, analysis, method
- `screenshots/` — three renders of the shipped page
- `vendor/makefun-board.ts` — the kit's dossier library

Implied value is this entry's own claim — what a token would be
worth if the protocol's record stayed as it is. It does not predict
whether or when a token is issued.

---
Built by Francis-G-Liu for make.fun · ref=weyfgvzj
