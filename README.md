# Launch Radar v16 — token launch radar for make.fun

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
- **v16 rebuilds penalty selection again, median-first**: v15's
  paired one-SE tie collapsed to ~0.0002 on shared folds and could
  not move toward the median at all (the CV-median-best candidates
  sat twenty paired SEs away for a 0.3% mean gap). v16 scores a
  240-point grid (category-rank gains λ=45, slope gains 150/200,
  category pooling gains 3840) on repeated stratified 5-fold CV
  (3 seeded repeats, strata = family × size tercile), admits every
  candidate whose CV mean is within 0.5% of the best, and among
  those within 0.5% of the best CV median (22 tied) takes the
  most-regularised. Chosen: category λ=3840, category-rank λ=45,
  growth λ=30, slope λ=200. Candidate snapshot features v15 never
  used (chain count, multi-chain/Ethereum flags, size×growth and
  tide×rank interactions, category size, growth convexity) were
  each measured under the same blind protocol and rejected — all
  raised the median error; blends with Huber/L2/category-multiple
  predictions did the same.
- Tests itself blind three ways — leave-one-out (median |log err|
  1.1411, typical miss ×3.13), nested LOO with the selector
  re-run per fold (1.1487), and 5-fold blocks (1.2707) — all
  against the global-ratio median baseline (1.6233), plus AUC
  0.7301 and Brier 0.1836 (null 0.2021) for "traded multiple
  above 1x TVL" with cross-fitted calibration. The selector is
  priced against v15's (1.1544) and v14's (1.1619) under the same
  protocol; every model term is priced by dropping it.
- **Bands are recalibrated per family** (weight n/(n+2), widened
  10%): scored honestly — each comparable against bands built
  from the others — the shipped bands cover 50.0% / 78.9% at the
  50% / 80% levels, and the weakest family (Credit & Lending,
  blind miss ×5.88) improves its 80% coverage from 63% under the
  global band to 74%. Per-family coverage is printed.
- Ranks all 198 rankable pre-token protocols (watchlist 40/40),
  each with a 50%/80% family band, a peer-median price check
  (five nearest traded peers), bootstrap rank intervals (24
  seeded refits), scenario ranks with scenario values, quantified
  kill switches with distances, a decision tier (Farm now /
  Watch / Monitor), a dated verification checklist and a
  six-step costed farm plan. The top 40 rows also carry a
  sensitivity line: the TVL change (re-priced through the model)
  and 7-day growth change that would move them ten ranks.
- The dashboard's first screen is the evidence cover: method in
  one line, sample sizes, the three holdouts, AUC, Brier vs
  null, honest band coverage, what changed in v16 with its
  measured price, the Top-10 ranking with peer checks, and the
  Farm-now cards. Detail views lead with scenario-rank chips,
  then the value waterfall, why-rank factors, peer blind misses,
  the ±10 sensitivity table, kill switches and both dated
  checklists. Analysis adds a calibration decile chart
  (predicted vs actual, blind), per-family sections with blind
  accuracy, band coverage and top picks, a top-20 sensitivity
  table, and per-family elasticities; Method prints the
  selector's CV table and the reproduce recipe.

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
