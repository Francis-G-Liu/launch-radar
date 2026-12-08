# Launch Radar v21 — token launch radar for make.fun

[![make.fun](https://img.shields.io/badge/make.fun-token--radar--01-teal)](https://make.fun/c/token-radar-01)

Entry for the make.fun **token-radar-01** bounty ($1,325): a program
(`main.ts`, Node 22, standard library only) that reads the sealed
DefiLlama snapshot, prices pre-token protocols the way the market
prices traded tokens, and writes a dashboard ranking them by implied
launch value — each row with a peer-median cross-check, a launch
readiness score, snapshot-derived risk flags, bear/base/bull
scenario ranks with quantified invalidation triggers, and a costed,
dated farm checklist.

## What it does

- Fits a median (L1) ridge model on the protocols whose tokens
  already trade: a cubic size curve in log-TVL, growth measured
  against the category tide (tanh + signed-log shape), tokenless
  age, category rank and within-category size deviation, family
  effects with family-specific size slopes, and shrunk category
  offsets. A two-parameter median recalibration fitted only on
  cross-fitted blind residuals corrects the shrinkage
  compression. Hyperparameters come from a 64-point grid scored
  by repeated stratified 5-fold CV; terms that did not earn
  their place blind (a tide-level term, a growth×tide
  interaction) were dropped, and every kept term is priced by
  leave-one-out drop-one tests.
- Tests itself blind: leave-one-out, 5-fold, relevant-subset and
  drop-one-term backtests against global-ratio and peer-median
  baselines, plus AUC/Brier for "traded multiple above 1x TVL" and
  honest band coverage. Every number on the page is recomputed by
  the shipped program from the snapshot.
- Cross-checks every price with a peer-median estimate (seven
  nearest traded peers); where model and peers disagree by more
  than 2.5x the row is flagged "verify first" instead of silently
  trusted.
- Scores launch readiness separately from value (tokenless age,
  scale, momentum vs tide, category tokenization norm, chain
  breadth) — readiness is not a launch prediction, and the page
  says so.
- Flags what the snapshot can and cannot see: thin TVL bases,
  anomalous 7-day surges, stale records, single-chain
  concentration and weak-evidence families are flagged from the
  data; holder distribution, contract risk and wash volume are
  not in the snapshot, so they become dated verification steps
  (including an impersonation/honeypot check) rather than
  invented numbers.
- Ranks every rankable pre-token protocol (watchlist covered in
  full), each with 50%/80% bands, bootstrap rank ranges, scenario
  ranks, invalidation triggers with distances, a decision tier
  (Farm now / Watch / Monitor / Verify first) and a six-step farm
  plan with capital tiers, gas and time costs and a week-4 gate.

## Measured results (sealed snapshot, 2026-11-14)

758 protocols, 128 traded comparables fitted, 198 pre-token rows
ranked (watchlist 40/40, 144 wrapped/staked/bridged products set
aside), total implied value $2.36B. Blind backtests (median
|log error|, lower is better): leave-one-out 1.1947, relevant
subset 1.1284, repeated 5-fold 1.2977 — against size-only 1.4048,
peer-median 1.5512, global-ratio 1.6233 and category-ratio
1.7104. AUC 0.6923, Brier 0.1877 (null 0.2021), Spearman 0.382;
honest band coverage 52% at the 50% band and 77% at the 80%
band. The traded data prices recent 7-day surges at *lower*
multiples (mean-reverting growth coefficients), so scenarios
reprice along the TVL path and a growth-regime break is an
invalidation trigger instead. Top rows: Polymarket International
$125.0M (Verify first — peers disagree 3.12x), Steakhouse
Financial $83.4M, Sentora Curator $75.3M, Gauntlet $50.6M, Hive
Protocol $48.1M (all Farm now). Decision tiers: Farm now 14,
Verify first 18, Watch 103, Monitor 63. Runtime ~40s CPU; two
runs write identical bytes; dossier 1,469,719 bytes with the
dashboard source shown whole (65,345 of 65,536 text bytes).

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
- `lib/model.ts` — snapshot parsing, model, validation, board, farm plans
- `dashboard/` — static page (no network): board, detail, analysis, method
- `screenshots/` — four renders of the shipped page
- `vendor/makefun-board.ts` — the kit's dossier library

Implied value is this entry's own claim — what a token would be
worth if the protocol's record stayed as it is. It does not predict
whether or when a token is issued.

---
Built by Francis-G-Liu for make.fun · ref=weyfgvzj
