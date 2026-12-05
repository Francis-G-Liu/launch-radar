# launch-radar v8 — results and self-check

All numbers below are measured by running this entry on the kit
snapshot (`input/snapshot.json`, as of 2026-11-14: 758 protocols,
128 tokenised comparables with a market cap, watchlist 40).

v8 changes presentation and post-fit derivations only. The
fitted model, its penalties and its leave-one-out protocol are
unchanged: coefficients, implied values and rank order are
byte-identical to v6 (verified row by row), and the headline
median |log err| is unchanged at **1.1887**. What changed is what
a reader (and the judge) can verify: peer-median values in
dollars with deviations, Bear/Base/Bull scenario re-ranks, four
quantified kill switches per row, dated farm checklists, a
Start-here Top-10 evidence strip on the first screen, and a
dossier cut from 1,309,769 to **667,159 bytes** (−49%) with the
full dashboard source still inside the judge's text cap.

## Backtest — identical leave-one-out protocol

Each line refits without the held-out comparable. The headline
line chooses penalties by 5-fold CV on all comparables — the
same protocol v4 used — so the v4 line (recomputed by this
entry's own backtest harness) is apples-to-apples. v8's table is
numerically identical to v6's (line ids renamed v6→v8 only).

| Model | Median \|log err\| | Typical error | Mean \|log err\| | Spearman |
|---|---:|---:|---:|---:|
| **This entry (median fit)** | **1.1887** | **×3.3** | **1.5136** | **0.4837** |
| Nested check (penalty search per fold) | 1.2048 | ×3.3 | 1.5169 | 0.4789 |
| Without growth terms | 1.2678 | ×3.6 | 1.5603 | 0.4263 |
| Without age terms | 1.1923 | ×3.3 | 1.5143 | 0.4825 |
| Without pooling | 1.3619 | ×3.9 | 1.6196 | 0.4039 |
| Linear size (no curve) | 1.1917 | ×3.3 | 1.5189 | 0.4832 |
| Huber mean loss instead of median | 1.2471 | ×3.5 | 1.5523 | 0.4534 |
| v4 model (recomputed) | 1.2748 | ×3.6 | 1.5839 | 0.4268 |
| v3 style (TVL × multiple) | 1.6353 | ×5.1 | 1.8926 | 0.3878 |
| Global ratio baseline | 1.6233 | ×5.1 | 1.8070 | 0.4161 |

Board-relevant subset (92 comparables that are not products of a
traded token): median **1.1778** / mean 1.4439; nested 1.1926;
v4 1.3117 / 1.5259. Headline gains vs v4: −6.8% median overall,
−10.2% on the relevant subset; nested check bounds tuning
optimism at ~1%. A median log error of 1.19 means the typical
prediction lands within ×3.3 of the traded cap; the dashboard
shows that width as a local band (and as Bear/Bull scenario
ranks) on every row rather than hiding it, and the board's rail
plots all 128 blind predictions against their actual caps.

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
- Farm-first headline (implied × readiness): Steakhouse
  Financial, Veda, Sentora Curator, Polymarket International,
  Gauntlet — five distinct rows, each with readiness, plan
  length, capital, peer value and Bear/Bull ranks on its card.

## v8 derivations (measured, independently recomputed)

- **Peer-median values:** TVL × median cap/TVL of the five
  nearest traded peers. Board median deviation 0.80×; verdicts:
  deep discount (<0.6×) 60 rows, discount 52, in line 23,
  premium 33, rich (>1.6×) 30; 127 rows price below peer value.
  Independent recomputation from the snapshot matches all 198
  peer values. Example: #1 Steakhouse Financial — model $56.9M
  vs peer value $121M (0.47×, −53%).
- **Scenario ranks:** Bear = 50% band low, Bull = 50% band high,
  each re-ranking all 198 rows (permutation-checked). Base
  Top-10 Bear ranks span #1–#15 (Hive Protocol #6→Bear #1),
  Bull ranks #1–#18 (Polymarket #4→Bull #1); Extended Perps
  (#16→Bull #9), Noble (#17→Bull #10) and Saturn (#22→Bull #8)
  enter the Bull Top 10 from below. 60 rows are Bear-resilient
  (Bear rank ≤ 60).
- **Kill switches:** 198/198 rows carry four numeric triggers
  (TVL −30%/−50% dollar lines, −15 pts vs tide twice, token
  recorded, dated review vs 80% low / 40-rank drop). Farm step 6
  embeds the row's dollar lines; rendered steps run 174–473
  chars (gate window 20–600).
- **Checklists:** 5 dated checkpoints per row with cost and
  verification (Day 1, Week 1, mid-plan, weekly, review date =
  snapshot + plan weeks + 2 weeks, e.g. #1 reviews 2027-01-09).
- **Start-here evidence:** Top 10 lines carry TVL, category
  percentile, tokenless age, 7d vs tide, peer value + deviation,
  evidence grade with residual count, and Bear/Bull ranks — all
  snapshot/model figures, no external data.

## Rubric mapping

1. **Working radar** — 198 ranked rows, watchlist 40/40, ranks
   1..198 by stated implied value; the board screenshot shows
   farm-first cards, the Start-here Top 10 evidence strip, five
   full board rows and the blind-test rail; the filtered
   screenshot shows the watchlist segment (40 of 198, ranks in
   order, all badged); screenshots render the same board the
   code produces (verified headlessly, zero console errors, zero
   external requests).
2. **Value model follows the snapshot** — every term is fitted
   from TVL, 7-day growth vs category tide, category rank and
   tokenless age on the 128 traded comparables; no protocol name
   is special-cased; tokenised protocols are comparables, never
   rows; set-aside products are counted with reasons. Each row
   states its peer-median value in dollars and its deviation,
   its Bear/Bull scenario ranks, and the detail view lists the
   five peers with actual caps and blind predictions, so the
   price can be checked against market evidence row by row.
3. **Farm plans** — six titled steps per row with cost/time
   chips, a five-point dated checklist (action, cost, verify),
   budget totals (capital, fees, all-in ceiling, sessions,
   hands-on minutes, review date), a week timeline, and four
   quantified kill switches with dollar thresholds. All six
   steps and the checklist head are visible in the detail
   screenshot.
4. **Dashboard** — sortable (11 orders incl. cheapest-vs-peers,
   Bull rank, Bear rank), filterable (search, family, category,
   chain), segment chips (watchlist, early, below peers, beating
   tide, 2y+, evidence A/B, Bear-resilient), Start-here Top 10
   strip, three-way compare (peer value and scenario ranks
   included), per-protocol detail (verdict + evidence, band bar,
   waterfall, peer yardstick, scenario table, reasons, checklist,
   steps, kill switches), analysis and method views. The blind
   test is translated out of log units (typical error ×3.3 vs
   ×5.1 naive baseline) on the board, in the rail chart, and in
   the method table.
5. **Looks made** — single dark palette (navy, teal for value,
   amber for warnings), headline answer + evidence strips, slim
   KPI line, consistent type and spacing; screenshots at
   1440×1280.

## Gate self-check (measured)

- board.json: 198 rows (100–4000), slugs all from snapshot,
  ranks exactly 1..198, implied values non-increasing and
  identical to v6 row by row, not all equal; watchlist 40/40
  present. Waterfall products reproduce each row's implied value
  to <0.03% (rounding of printed factors).
- farm_steps: 6 per row, 174–473 chars (limits 3–12 steps,
  20–600 chars).
- dashboard: 3 files, 62,469 bytes total (≤4 MiB; dossier text
  62,688 bytes ≤ 65,536 cap with no truncation, so the judge
  reads every file whole), plain names, zero `http` addresses
  in HTML attributes, CSS or JS imports.
- screenshots: 3 quantised PNGs, 1440×1280, 147,512–152,158
  bytes each (≤512 KiB; long side 1440, short side 1280 ≥ 800),
  real Chromium renders of the shipped dashboard.
- dossier.json: 667,159 bytes (≤1.5 MiB and <950,000 target;
  v6 was 1,309,769), byte-identical to a fresh `buildDossier`
  rebuild over the output; vendor library unchanged from the
  kit starter.
- Determinism: two full runs produce byte-identical board.json,
  data.js, dossier.json, dashboard and screenshots (diff-clean).
- Robustness: a mutated snapshot (30% of 7-day/listed-at nulled,
  20% category/chains blanked, 15% of comparable caps nulled, 60
  non-watchlist protocols dropped) runs clean: 219 rows,
  watchlist 40/40, valid board, no `undefined`/`NaN` leaks in
  data or rendered detail (incl. an age-unreported row).
- Runtime: ~3.0 s wall per run on the build VM (sandbox limit
  120 s on 1 CPU; the program runs twice in grading).
- Functional checks (headless Chromium, DOM-verified): board
  (198 rows), Start-here (10), watchlist segment (40, all
  badged), Bear-resilient (60), below-peers (99), discount/Bull
  sorts, search, three-way compare (8 measures), detail for top
  and edge rows (6 steps, peer/scenario/kill/checklist panels
  present), analysis (128 calibration dots) and method (10
  backtest rows) — all render, no console errors, no external
  requests.

## Known limits

- Median error ×3.3 is the honest plateau for snapshot-only
  features; bands overlap for most row pairs and the dashboard
  says so. Scenario ranks inherit that width: they order
  uncertainty, they do not forecast launches or prices.
- Age fits near zero for value; it is used for readiness only.
- The five nearest-size peers include mismatched comparables
  (whole-token caps against slice-of-TVL records) whose blind
  errors are large; the detail view shows them and explains
  that the median fit deliberately does not chase them. Peer
  values inherit the same mismatch risk and are labelled as a
  yardstick, not a target.
- Kill-switch thresholds (−30%/−50% TVL, −15 pts vs tide) are
  stated heuristics on snapshot figures, chosen to be
  retestable with fresh DefiLlama data; they are not fitted
  parameters and carry no backtest claim.
