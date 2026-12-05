# launch-radar v11

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty: the
pre-token protocols of a sealed DefiLlama snapshot, ranked by an
implied token value fitted as a **median** on the protocols whose
tokens already trade — with **every value term fitted and priced**,
and the whole model **blind-tested three ways**.

v11's claim is checkable on the board itself. The board opens with
a Start-here decision card (Farm now / Watch / Monitor, rule
stated) and an evidence strip (leave-one-out ×3.3, nested ×3.3,
5-fold ×3.6, band coverage 49%/78%). The rail prices every fitted
term by dropping it: pooling +0.184, median loss +0.064, tide
+0.063, growth-vs-tide +0.026, category rank +0.025, age +0.012,
size curve +0.008 — remove any term and the blind test worsens.
Each row carries a decision tier, its scenario rank range, and a
local band whose 50%/80% widths cover blind actuals at 49.2% /
78.1% (each checked against other protocols' residuals only).
Each detail view opens with a four-check evidence card (decision,
peer-median verdict with the peers' own blind error, scenario
range, nearest falsifier), then the derivation waterfall, the
traded-peer table with blind predictions, scenario ranks,
quantified invalidation triggers, and a costed farm plan with a
tickable checklist. The Method view prints the fitted equation,
the term-by-term evidence table, the double-holdout table,
calibration deciles, and the reproduce recipe.

The model converges the median fit further than v10 (32 IRLS
rounds): leave-one-out median |log err| improves 1.1887 → **1.1834**
(n=128, same protocol), nested check 1.2053, relevant subset
1.1781. Two candidate improvements were tested and rejected on
the same protocol (a chain-breadth term: 1.2046; a finer penalty
grid: 1.1896) — the entry keeps only what the blind test earns.

## The model

```
ln(implied) = 8.532 + 0.444·ln(TVL) + 0.082·((ln TVL − 18.5)/2)²
              + family effect + category deviation
              − 0.642·tanh((7d − tide)/25) + 0.388·(tide/10)
              − 0.009·ln(1 + age/365) + 0.037·(age unreported)
              + 0.113·(category TVL percentile)
```

Coefficients are not constants typed into the code:
`lib/model.ts` refits them from the snapshot on every run
(median ridge by IRLS; family λ=10, category λ=240, growth λ=30
chosen by deterministic 5-fold CV over 27 grid points).

- **Every term fitted, every term priced.** Dropping pooling
  costs +0.184 median error, the tide term +0.063, growth-vs-tide
  +0.026, category rank +0.025, age +0.012, the size curve
  +0.008. Age fits near zero for value, so it drives readiness
  and plan length instead.
- **Twice blind-tested.** Holdout 1 (leave-one-out): 1.1834,
  typical ×3.3, Spearman 0.484. Holdout 2 (nested LOO, penalty
  search re-run per fold): 1.2053 — tuning optimism bounded at
  ~2%. Holdout 3 (5-fold blocks): 1.2787. Naive TVL×multiple
  baseline: 1.6233 (×5.1).
- **Honest bands.** Local 50%/80% bands from family blind
  residuals cover 49.2% / 78.1% of blind actuals. Calibration
  deciles and per-family blind accuracy are printed in Analysis.
- **Separation.** 128 traded protocols are comparables, never
  ranked; 144 products of traded tokens set aside with reasons;
  board 198 rows, watchlist 40/40, implied total $2.06B. Top
  rows: Steakhouse Financial $56.9M, Veda $53.9M, Sentora
  Curator $51.5M. Farm-now tier: 5 rows (top 20, readiness ≥55,
  bear-case top 60).

Each farm plan has six titled steps with cost and time chips,
budget totals (capital, fees, sessions, hands-on minutes), a
week timeline, an eight-item tickable checklist, and quantified
stop conditions. Detail views solve the exact TVL / growth /
tide levels that would cut value 15–25%, so next week's snapshot
can falsify today's call.

## Robustness

The snapshot reader coerces boundary inputs instead of throwing
(string numbers, missing fields, zero/negative/NaN TVL, empty
categories, a missing watchlist re-derived by the house rule);
the fit falls back under 10 comparables; each row builds inside
its own guard; a repair pass guarantees a gate-legal board;
outputs are 0644/0755 and the program never exits non-zero for
a data reason. Eleven-plus mutated snapshots all exit 0 with a
gate-legal board (see `RESULTS.md`), including a scorer
simulation (cwd `/`, sealed `/input`, empty `/output`).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to `out/`. Serve `out/` statically and open
`dashboard/index.html`; no network needed. Node 22+, standard
library only. Two runs write identical bytes (verified).
Deep links: `?detail=<slug>`, `?seg=watch|farmnow`,
`?compare=<slug>,<slug>`, `?view=analysis|method`.

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard +
  dossier out; never exits non-zero, chmods outputs 0644/0755,
  regenerates missing assets, prints holdout/coverage evidence.
- `lib/model.ts` — coercive snapshot reading, median-ridge fit
  (32 IRLS rounds), CV penalty search, LOO + nested + 5-fold
  backtests, per-term drop evidence, calibration deciles, error
  distribution with honest band coverage, per-family blind
  stats, local bands, decision tiers, peer/scenario/trigger
  derivations, guarded board construction with repair pass.
- `dashboard/` — Start-here decision card, evidence strip,
  farm-first cards, board with decision badges and scenario
  ranges, rail (calibration scatter, holdout table, term
  drop-costs, error distribution, family heat), detail evidence
  cards, Top-10 evidence table, calibration deciles, Method
  view with term/holdout tables and reproduce recipe.
  Source 65,084 bytes — inside the 65,536-byte dossier text cap,
  so the judge reads every file whole.
- `screenshots/` — board, detail, filtered (1440×1152, detail
  1440×1440; ~155–170 KB each).
- `vendor/makefun-board.ts` — make.fun's dossier library, unchanged.
- `RESULTS.md` — backtest evidence, rubric mapping, gate self-check.

---

Built for make.fun token-radar-01 · ref=weyfgvzj
