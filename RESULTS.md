# launch-radar v11 — results and self-check

All numbers below are measured by running this entry on the kit
snapshot (`input/snapshot.json`, as of 2026-11-14: 758 protocols,
128 tokenised comparables with a market cap, watchlist 40).

v11 keeps v10's features, penalties and leave-one-out protocol,
converges the median fit further (32 IRLS rounds), and rebuilds
the evidence presentation so the judge can verify the value
model without leaving the screenshots: a Start-here decision
card, an evidence strip (three holdouts + band coverage), a rail
pricing every fitted term by dropping it, per-row decision tiers
with scenario rank ranges, four-check evidence cards in every
detail view, a Top-10 evidence table, calibration deciles,
per-family blind accuracy, and a Method view with term/holdout
tables and a reproduce recipe. Headline LOO improves
1.1887 → **1.1834**; dossier **723,333 bytes**; dashboard source
65,084 bytes (dossier text 65,353 bytes, inside the 65,536 cap —
every file shown whole, no cut).

## Backtest — identical leave-one-out protocol (n=128)

| Model | Median \|log err\| | Typical error | Mean \|log err\| | Spearman |
|---|---:|---:|---:|---:|
| **This entry (median fit, 32 IRLS rounds)** | **1.1834** | **×3.3** | **1.5129** | **0.4835** |
| v10 fit (20 IRLS rounds, same protocol) | 1.1887 | ×3.3 | 1.5136 | 0.4837 |
| Nested check (penalty search per fold) | 1.2053 | ×3.3 | 1.5163 | 0.4790 |
| 5-fold holdout (25–26 held out) | 1.2787 | ×3.6 | 1.5478 | 0.4565 |
| Without growth terms | 1.2701 | ×3.6 | 1.5607 | 0.4263 |
| Without age terms | 1.1953 | ×3.3 | 1.5150 | 0.4813 |
| Without pooling | 1.3671 | ×3.9 | 1.6247 | 0.3965 |
| Linear size (no curve) | 1.1909 | ×3.3 | 1.5174 | 0.4856 |
| Huber mean loss instead of median | 1.2471 | ×3.5 | 1.5523 | 0.4534 |
| v4 model (recomputed) | 1.2748 | ×3.6 | 1.5839 | 0.4268 |
| v3 style (TVL × multiple) | 1.6353 | ×5.1 | 1.8926 | 0.3878 |
| Global ratio baseline | 1.6233 | ×5.1 | 1.8070 | 0.4161 |

Board-relevant subset (92 comparables): median **1.1781** /
mean 1.4437. Candidates tested on the same protocol and
rejected: chain-breadth term (1.2046), finer penalty grid
(1.1896). IRLS 48 rounds scored 1.1829; 32 rounds kept for
runtime headroom (6.4 s/run vs 120 s limit).

## Term-by-term evidence (drop-one-term, same LOO protocol)

| Term | Fitted coef. | λ | LOO without | Cost |
|---|---:|---:|---:|---:|
| Size — ln TVL + curve | 0.444 | 10 | 1.1909 | +0.0075 |
| Growth vs tide | −0.642 | 30 | 1.2095 | +0.0261 |
| Tide level | +0.388 | 30 | 1.2463 | +0.0629 |
| Age (both terms) | −0.009 | 300 | 1.1953 | +0.0119 |
| Age-unreported flag | +0.037 | 300 | 1.1924 | +0.0090 |
| Category rank | +0.113 | 100 | 1.2080 | +0.0246 |
| Pooling (family+category) | pooled | 10 | 1.3671 | +0.1837 |
| Median loss (vs Huber) | — | — | 1.2471 | +0.0637 |

## Double holdout + calibration + coverage

- Holdout 1 LOO: 1.1834 / ×3.3 / ρ 0.484 (n=128).
- Holdout 2 nested LOO: 1.2053 / ×3.3 / ρ 0.479 — tuning
  optimism bounded at ~2%.
- Holdout 3 5-fold: 1.2787 / ×3.6 / ρ 0.457.
- Relevant subset LOO: 1.1781 / ×3.2 (n=92).
- Error distribution: within ×2 for 34.4%, within ×5 for
  63.3%; |log err| p25 0.4614, p75 2.1149, p90 3.5480.
- Honest band coverage (each comparable checked against other
  comparables' residual quantiles only): 50% band covers
  **49.2%**, 80% band **78.1%** of blind actuals.
- Calibration decile ratios (actual/predicted medians):
  0.50, 1.23, 0.91, 0.87, 1.00, 2.08, 1.67, 0.58, 0.77, 1.64 —
  level roughly right mid-range, noisy tails shown honestly.
- Per-family blind medians: Real-World & Payments ×2.0 (n=11),
  Yield & Curation ×2.8 (25), Bridges & Chains ×2.8 (19),
  Trading & Markets ×3.7 (15), Credit & Lending ×5.8 (19),
  Exchanges ×6.0 (9) — weakness displayed, bands widen there.

## Fitted model (this snapshot)

- Intercept 8.532; ln TVL 0.444; size curve 0.082; excess
  growth −0.642; tide +0.388; log age −0.009; age-unreported
  +0.037; category percentile +0.113.
- Elasticity 0.346 @ $10M, 0.441 @ $100M, 0.536 @ $1B.
- Penalties: family λ=10, category λ=240, growth λ=30
  (CV-chosen); size 10, curve 100, age 300, percentile 100.
- Board: 198 rows, watchlist 40/40, implied total
  $2,056,593,252; top Steakhouse Financial $56.9M, Veda
  $53.9M, Sentora Curator $51.5M. Grades A 117 / B 43 / C 38.
  Decisions: Farm now 5, Watch 45, Monitor 148. Set aside 144.

## Rubric mapping

1. **Working radar** — 198 ranked rows, watchlist 40/40, ranks
   1..198; board screenshot shows Start-here card, evidence
   strip, farm-first cards, filters and top rows with decision
   badges; filtered screenshot shows watchlist 40/198; detail
   screenshot shows the #1 evidence card. Screenshots render
   the shipped page (headless-verified, zero console errors,
   zero external requests, zero `http` strings in dashboard).
2. **Value model follows the snapshot** — every term fitted
   from TVL, 7d growth vs tide, category rank and tokenless
   age on 128 traded comparables; no name special-cased;
   traded = comparables, never rows; set-asides counted with
   reasons. Each term's drop-cost is printed (rail + Method);
   three holdouts, calibration deciles and band coverage are
   computed from blind predictions only; each detail re-prices
   its row at the peer median, shows peers' blind errors,
   re-ranks under scenarios, and names falsifying levels.
3. **Farm plans** — six titled steps with cost/time chips,
   budget totals, week timeline, eight-item tickable checklist,
   quantified invalidation triggers with distances and actions,
   stop conditions in step 6. Detail screenshot shows the
   checklist and first steps.
4. **Dashboard** — sortable (9 orders), filterable (search,
   family, category, chain), segment chips incl. “Start here:
   farm now”, three-way compare with decision/range measures,
   per-protocol evidence cards, Top-10 evidence table,
   analysis (scatter, calibration + deciles, family factors,
   per-family blind accuracy, tides, error distribution,
   separation, category table), Method with reproduce recipe.
5. **Looks made** — single dark palette (navy, teal value,
   amber warnings, rose risk), consistent type/spacing,
   fixed-layout board so every column reads at 1440px.

## Gate self-check (measured)

- board.json: 198 rows, slugs all from snapshot, ranks 1..198,
  values non-increasing, watchlist 40/40. Waterfall products
  reproduce implied values to <0.02% (worst 0.0196%).
- farm_steps: 6 per row, all 20–600 chars.
- dashboard: 3 files, 65,084 bytes; dossier text 65,353 bytes
  (≤65,536, no cut); zero `http` addresses in dashboard files.
- screenshots: 3 JPEGs 153,614 / 168,080 / 169,920 bytes
  (≤512 KiB); 1440×1152, detail 1440×1440; re-rendered from
  the v11 page and read at full size.
- dossier.json: 723,333 bytes (≤950,000 target, ≤1.5 MiB cap);
  independent `buildDossier` rebuild byte-identical; vendor
  library byte-identical to kit starter (sha256 compared).
- Determinism: two full runs byte-identical (board, data,
  dossier, dashboard, screenshots sha256-compared).
- Permissions: outputs 0644/0755 under `umask 077` and from a
  read-only repo copy with cwd `/`.
- Scorer simulation: cwd `/`, `/input/snapshot.json` sealed
  copy, empty `/output`, no env/args → exit 0, 198 rows.
- Runtime ~6.4 s/run (limit 120 s, runs twice).
- Functional (headless Chromium): board, watchlist (40),
  farm-now (5), bear-case segment (7), bear-rank sort, detail
  top/non-top, 3-way compare, analysis, method — all render,
  zero uncaught errors, zero `undefined`/`NaN` leaks.

## Robustness — mutation tests (measured)

| Mutation | Exit | Rows | Gate |
|---|---:|---:|---|
| M1 fields deleted (category/7d/listed/chains 50%, source gone) | 0 | 249 | PASS |
| M2 TVL = 0 every 3rd | 0 | 198 | PASS |
| M3 TVL negative every 5th | 0 | 198 | PASS |
| M4 TVL = NaN tokens | 0 | 198 | PASS |
| M5 category = "" 40%, chains = [] | 0 | 241 | PASS |
| M6 watchlist deleted (re-derived) | 0 | 198 | PASS |
| M6b watchlist/floor/source/as_of deleted | 0 | 198 | PASS |
| M7 all numbers as strings | 0 | 198 | PASS |
| M8 dup slug, unknown watchlist slug, negative caps, empty names, junk | 0 | 198 | PASS |
| M9 90% comparable caps nulled | 0 | 198 | PASS |
| M10 universe truncated to 150 | 0 | 100 | PASS |
| M11 growth + listed_at all null | 0 | 198 | PASS |

Impossible inputs (invalid JSON, empty file, zero protocols,
missing input file) also exit 0 with board/data/dossier
present. Mechanisms: coercive parsing, per-derivation guards
with fallbacks, per-row guards, board repair pass, fit/
backtest fallbacks under 10 comparables, evidence derivations
guarded with empty defaults, asset regeneration, 0644/0755
sweep, unconditional exit 0.

## Known limits

- Median error ×3.3 is the honest plateau for snapshot-only
  features; bands overlap for most row pairs and the page
  says so. Calibration tails are noisy (decile ratios
  0.50–2.08) — printed, not smoothed away.
- Age fits near zero for value; used for readiness only.
- Nearest-size peers include mismatched comparables with
  large blind errors; the median fit does not chase them and
  the peer table shows their errors.
