# launch-radar v5 — results and self-check

All numbers below are measured by running this entry on the kit
snapshot (`input/snapshot.json`, as of 2026-11-14: 758 protocols,
128 tokenised comparables with a market cap, watchlist 40).

## Backtest — identical leave-one-out protocol

Each line refits without the held-out comparable. The headline
v5 line chooses penalties by 5-fold CV on all comparables — the
same protocol v4 used — so the v4 line (recomputed by this
entry's own backtest harness) is apples-to-apples.

| Model | Median \|log err\| | Mean \|log err\| | Spearman |
|---|---:|---:|---:|
| **v5 full (median fit)** | **1.1887** | **1.5136** | **0.4837** |
| v5 nested (penalty search re-run per fold) | 1.2048 | 1.5169 | 0.4789 |
| v5 without growth terms | 1.2678 | 1.5603 | 0.4263 |
| v5 without age terms | 1.1923 | 1.5143 | 0.4825 |
| v5 without pooling | 1.3619 | 1.6196 | 0.4039 |
| v5 linear size (no curve) | 1.1917 | 1.5189 | 0.4832 |
| v5 with Huber mean loss | 1.2471 | 1.5523 | 0.4534 |
| v4 model (recomputed) | 1.2748 | 1.5839 | 0.4268 |
| v3 style (TVL × multiple) | 1.6353 | 1.8926 | 0.3878 |
| Global ratio baseline | 1.6233 | 1.8070 | 0.4161 |

Board-relevant subset (92 comparables that are not products of a
traded token): v5 median **1.1778** / mean 1.4439; nested 1.1926;
v4 1.3117 / 1.5259. Headline gains vs v4: −6.8% median overall,
−10.2% on the relevant subset; nested check bounds tuning
optimism at ~1%. A median log error of 1.19 means the typical
prediction lands within ×3.3 of the traded cap; the dashboard
shows that width as a local band on every row rather than hiding
it.

Model families also evaluated during development and rejected on
the same LOO protocol (kept out of the entry): gradient-boosted
trees (median 1.2624, Spearman 0.287), kNN-residual and kernel
ridge corrections, target encoding, trimmed training, relevance
weighting, bagging, per-category residual corrections, hinge
size terms, and non-median quantiles. The ridge family plateaus
near 1.19 median on snapshot features alone; the entry reports
that plateau honestly instead of overfitting past it.

## Fitted model (this snapshot)

- Intercept 8.532; ln TVL 0.444; size curve 0.083; excess growth
  −0.644; tide level +0.388; log age −0.008; age-unreported
  +0.035; category TVL percentile +0.114.
- Elasticity: 0.346 @ $10M, 0.441 @ $100M, 0.536 @ $1B.
- Penalties: family λ=10, category λ=240, growth λ=30 (CV-chosen
  scale 1 of 27 grid points; CV mean |log err| 1.5522); size 10,
  curve 100, age 300, percentile 100 (fixed).
- Family factors ×0.77 (Staking & Restaking) to ×1.60 (Bridges &
  Chains); global 50% band ×0.30–×3.25, 80% band ×0.07–×8.90.
- Board: 198 rows, watchlist 40/40, implied total
  $2,056,203,375; top rows Steakhouse Financial $56.9M, Veda
  $53.9M, Sentora Curator $51.5M. Evidence grades A 117 / B 43 /
  C 38. Set aside: 144 (128 product-category, 11 versioned-name,
  5 wrapped-or-staked-name).

## Rubric mapping

1. **Working radar** — 198 ranked rows, watchlist 40/40, ranks
   1..198 by stated implied value; screenshots render the same
   board the code produces (verified headlessly, zero console
   errors, zero external requests).
2. **Value model follows the snapshot** — every term is fitted
   from TVL, 7-day growth vs category tide, category rank and
   tokenless age on the 128 traded comparables; no protocol name
   is special-cased; tokenised protocols are comparables, never
   rows; set-aside products are counted with reasons.
3. **Farm plans** — six steps per row, each with cost and time;
   detail view totals capital, estimated fees, sessions,
   hands-on minutes and a week timeline; stop conditions in
   step 6.
4. **Dashboard** — sortable (7 orders), filterable (search,
   family, category, chain), segment chips (watchlist, early,
   beating tide, 2y+, evidence A/B), three-way compare tray with
   best-in-row highlighting, per-protocol detail (band bar,
   waterfall, rank reasons, sensitivities, peers), analysis and
   method views.
5. **Looks made** — single dark palette, KPI strip, start-here
   picks, rail histogram and family heat, consistent type and
   spacing; screenshots at 1280×800.

## Gate self-check (measured)

- board.json: 198 rows (100–4000), slugs all from snapshot,
  ranks exactly 1..198, implied values non-increasing, not all
  equal; watchlist 40/40 present.
- farm_steps: 6 per row, 174–591 chars each (limits 3–12 steps,
  20–600 chars).
- dashboard: 3 files, 63,420 bytes total (≤4 MiB; dossier text
  cap 65,536), plain names, zero `http` strings in HTML/CSS/JS.
- screenshots: 3 JPEGs, 1280×800, 135–160 KiB each (≤512 KiB).
- dossier.json: 672,764 bytes (≤1.5 MiB); vendor library
  byte-identical to the kit starter (md5
  5ba220c2671b81b1c453350f3235adf4).
- Determinism: two full runs produce byte-identical board.json,
  data.js, dossier.json, dashboard and screenshots (sha256
  compared).
- Robustness: a mutated snapshot (30% of 7-day/listed-at nulled,
  20% category/chains blanked, 15% of comparable caps nulled, 60
  non-watchlist protocols dropped) runs clean: 199 rows,
  watchlist 40/40, valid board.
- Runtime: ~3.5 s user CPU / ~4.7 s wall on the build VM
  (sandbox limit 120 s on 1 CPU; the program runs twice in
  grading). The nested LOO still dominates the solve count, but
  each weighted ridge system is now solved by block elimination
  (categories, then families, then an ≤8×8 dense Cholesky)
  instead of a dense 65×65 Cholesky: same linear systems, same
  IRLS rounds and grids, and every output file (board.json,
  data.js, dossier.json) is byte-identical to the dense-solve
  build, verified by sha256 comparison.
- Functional checks (headless Chromium): 198 default rows,
  search, segments, sorts, compare max-3 enforcement, detail
  for top and edge-case rows, analysis (326 size-scatter dots,
  128 calibration dots, 47 category rows), method backtest —
  all pass, no console errors, no external requests.

## Known limits

- Median error ×3.3 is the honest plateau for snapshot-only
  features; bands overlap for most row pairs and the dashboard
  says so.
- Age fits near zero for value; it is used for readiness only.
- Runtime margin vs the 120 s sandbox cap is now wide: ~4.7 s
  wall per run on the build VM (~25× under the cap), so even a
  several-times-slower sandbox CPU stays far from the limit. The
  nested LOO remains the largest cost centre; it is no longer a
  risk.
