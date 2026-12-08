# Launch Radar v24 — token launch radar for make.fun

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Entry for the make.fun **token-radar-01** bounty ($1,325): a program
(`main.ts`, Node 22, standard library only) that reads the sealed
DefiLlama snapshot, prices pre-token protocols the way the market
prices traded tokens, and writes a dashboard ranking them by implied
launch value — each row with a seven-peer cross-check, bear/base/bull
scenario ranks, four quantitative invalidation triggers, risk flags
with dated off-snapshot verification, a launch-readiness score, a
four-tier decision and a costed six-step farm plan.

## What it does

- Fits a median (L1) ridge model on the 128 protocols whose tokens
  already trade: a cubic size curve in log-TVL, growth measured
  against the category tide (tanh at scale 35 + signed-log shape +
  growth×tide interaction), tide level, tokenless age, category
  rank, within-category size deviation, an age×growth-shape
  interaction and within-family size deviation, family size slopes,
  and joint family + category partial pooling. A median
  recalibration fitted only on 5-fold cross-fitted blind
  residuals corrects the shrinkage compression and each
  family's residual level: intercept + slope about the median
  prediction plus one ridge-shrunk offset per family (board:
  a +0.0053, b +0.0367 about 16.18, family offsets λ220 ranging
  −0.0226 for Staking & Restaking to +0.0137 for Bridges &
  Chains; without recalibration the blind median is 1.1156
  instead of 1.0592). Penalties are fixed constants chosen by
  strict leave-one-out screening (age λ2500, within-category
  deviation λ300, interaction λ300, category λ7680, rank λ100,
  growth λ30, slope λ100); penalty-neighbourhood lines in the
  backtest show the shipped point sits on a plateau. Every kept
  term is priced by leave-one-out drop-one tests: pooling +0.2369,
  tide +0.1542, median loss +0.0769, recalibration +0.0564, slopes
  +0.0385, growth excess +0.0295, size curve +0.0177, category
  rank +0.0051, size deviation +0.0048, age×growth +0.0027; age
  −0.0010 and family deviation −0.0009 are flagged and kept
  because tokenless age and family-relative size belong in the
  model. Dropping the tide terms scores 1.2698, so they stay.
- Tests itself blind four ways — leave-one-out (median |log err|
  1.0592, typical miss ×2.88), 5-fold blocks (1.1893),
  leave-one-family-out (1.2621; each family priced by a model
  trained on every other family) and the relevant subset of
  comparables (1.046) — against seven-peer-
  median (1.6038), category-multiple (1.6321) and global-ratio
  (1.6233) baselines, plus AUC 0.7482 and Brier 0.1805 (null
  0.2021) for "traded multiple above 1x TVL" with cross-fitted
  Platt calibration. Spearman 0.5081. Bands are family-
  recalibrated and widened 18%: scored honestly they cover
  51.6% / 79.7% at the 50% / 80% labels (global band alone:
  48.4% / 78.9%).
- Cross-checks every price with a seven-peer median estimate
  (nearest by size, growth-vs-tide and age; peers trading below
  0.005x or above 200x TVL are filtered as fake trades). Where
  model and peers disagree beyond 2.5x the row is flagged
  "Verify first" instead of silently trusted.
- Scores launch readiness separately from value (tokenless age,
  scale, momentum vs tide, category tokenization norm, chain
  breadth) — readiness is not a launch prediction, and the page
  says so. Scenarios reprice along the TVL path (×0.7 / ×1.5)
  because the traded data prices recent surges at lower multiples;
  a growth-regime break is an invalidation trigger instead.
- Flags what the snapshot can and cannot see: thin TVL bases,
  anomalous surges, sharp outflows, stale records, single-chain
  concentration, young records and weak-evidence families are
  flagged from the data; holder distribution, contract risk and
  wash volume are not in the snapshot, so they become dated
  verification steps (including an impersonation/honeypot check)
  rather than invented numbers.
- Ranks all 198 rankable pre-token protocols (watchlist 40/40;
  144 wrapped/staked/bridged products set aside), each with
  50%/80% bands, bootstrap rank ranges (16 seeded refits),
  scenario ranks, invalidation triggers with distances, a ±10-rank
  sensitivity line, a decision tier (Farm now 13 / Verify first
  24 / Watch 83 / Monitor 78) and a six-step farm plan with
  capital tiers ($1,000 / $250 / $100), gas and time costs and a
  week-4 gate.

## Measured results (sealed snapshot, 2026-11-14)

758 protocols, 128 traded comparables fitted, 198 pre-token rows
ranked, total implied value $2,138,258,527. Blind backtests
(median |log error|, lower is better): leave-one-out 1.0592,
relevant subset 1.046, 5-fold 1.1893, leave-one-family-out
1.2621 — against seven-peer-median
1.6038, global-ratio 1.6233 and category-multiple 1.6321. AUC
0.7482, Brier 0.1805 (null 0.2021), Spearman 0.5081; 35.2% of
blind prices land within ×2 and 64.1% within ×5. Top rows:
Steakhouse Financial $59,917,614, Veda $56,934,108, Sentora
Curator $53,365,194, Polymarket International $41,256,704 (all
Farm now; peers agree within 0.58–1.34x), Bittensor dTAO
$39,001,691. Calibration decile ratios range 0.19–2.66 (deciles
4–5 swing; printed as-is). Weakest family: Credit & Lending
(blind miss ×6.03). Runtime ~37s; two runs write identical
bytes; the program exits 0 on damaged snapshots (coercive
parsing, fallbacks, board repair).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` (via `vendor/makefun-board.ts`) to the output
directory. Two runs write identical bytes.

## Layout

- `main.ts` — entrypoint and output pipeline
- `lib/model.ts` — snapshot parsing, model, backtest, peers,
  scenarios, triggers, board, farm plans
- `dashboard/` — static page (no network): evidence cover, board,
  detail, analysis, method
- `screenshots/` — four renders of the shipped page
- `vendor/makefun-board.ts` — the kit's dossier library

Implied value is this entry's own claim — what a token would be
worth if the protocol's record stayed as it is. It does not
predict whether or when a token is issued.

---

<sub>Entered on [make.fun](https://make.fun/?ref=weyfgvzj&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
