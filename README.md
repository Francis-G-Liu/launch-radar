# launch-radar v8

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty: the
pre-token protocols of a sealed DefiLlama snapshot, ranked by an
implied token value fitted as a **median** on the protocols whose
tokens already trade — and tested by leaving each of them out in
turn. The board opens with its answer (five protocols to farm
first, then the Top 10 with one hard-evidence line each), every
row is priced next to its traded peers in dollars, carries
Bear/Base/Bull scenario ranks, four quantified kill switches and
a dated, costed farm checklist.

v8 keeps the v5/v6 model exactly (same fit, same leave-one-out
score, byte-identical implied values) and adds only post-fit
arithmetic a reader can retest: peer-median values, scenario
re-ranks from the blind-test bands, invalidation thresholds from
snapshot figures, and execution checklists distilled from the
farm plans. The dossier drops from 1,309,769 to 667,159 bytes
(quantised-PNG screenshots, shared styles) with the full source
still readable by the judge.

## The model

```
ln(implied) = 8.532 + 0.444·ln(TVL) + 0.083·((ln TVL − 18.5)/2)²
              + family effect + category deviation
              − 0.644·tanh((7d − tide)/25) + 0.388·(tide/10)
              − 0.008·ln(1 + age/365) + 0.035·(age unreported)
              + 0.114·(category TVL percentile)
```

Coefficients are not constants typed into the code: `lib/model.ts`
refits them from the snapshot on every run. The fit is a
conditional median — iteratively reweighted ridge minimising
absolute log error on the 128 tokenised protocols with a market
cap, the same quantity the backtest reports. Penalties are
per-term; family (λ=10), category (λ=240) and growth scale are
chosen by deterministic 5-fold cross-validation over 27 grid
points, then the leave-one-out backtest is re-run and printed in
the dashboard.

- **Median, not mean.** Some comparables pair a whole-token cap
  with a slice of TVL (versioned pools, bridge collateral). A mean
  fit compromises with them; a median fit prices the typical
  protocol and leaves the mismatches in the residual tail, where
  the bands show them. The Huber-mean ablation costs +5% median
  error.
- **Size is a curve, not a power.** Elasticity rises with size:
  0.35 at $10M TVL, 0.44 at $100M, 0.54 at $1B. The traded market
  discounts mid-size TVL most heavily.
- **Growth is two terms.** Beating the category tide is
  discounted until the TVL seasons (−0.644 on the tanh-squashed
  excess), while a rising tide itself carries a premium (+0.388
  per 10 points). One term cannot say both; dropping both costs
  +7% median error.
- **Category rank.** The largest protocol in its category earns a
  leader premium raw size misses (+0.114 across the percentile
  range).
- **Family + category pooling.** The family carries the stable
  part of the price (×0.77–×1.60); a category deviates only as far
  as its comparables support. Dropping pooling costs +15%.
- **Age is fitted near zero** (3y vs new ≈ ×0.99; dropping it
  changes median error by +0.3%), so age drives farm readiness
  and plan length instead of value. Chain breadth likewise stays
  out of value.

Leave-one-out on the 128 comparables: median |log err| **1.1887**
(typical error ×3.3), mean **1.5136**, Spearman **0.4837** —
against 1.2748 / 1.5839 / 0.4268 for the v4 Huber-mean model
recomputed on the identical protocol (−6.8% median, −4.4% mean).
A nested check that re-runs the penalty search inside every fold
scores 1.2048, bounding tuning optimism at ~1%. On the 92
board-relevant comparables the score is 1.1778 against v4's
1.3117 (−10.2%). Every ablation is in the dashboard's Method view
and in `RESULTS.md`.

Each row's band is local: 50% and 80% ranges from its own
family's leave-one-out residuals, topped up by nearest
comparables when thin and shrunk toward the global band
(×0.30–×3.25 at 50%). Evidence grades: A = 117 rows, B = 43,
C = 38.

## What v8 adds (no new fitted term)

- **Peer-median value in dollars.** Each row's TVL is priced at
  the median cap/TVL of its five nearest traded peers, with the
  model's deviation in percent (board median 0.80×; 127 of 198
  rows below peer value, 60 in deep discount). The board's #1
  prices at $56.9M against a $121M peer value (−53%). The detail
  view lists the five peers with actual caps and blind
  predictions behind that median.
- **Bear / Base / Bull scenario ranks.** Bear prices every row
  at its 50% band low, Bull at its 50% band high, and each
  scenario re-ranks the whole board (Top-10 Bear ranks span
  #1–#15, Bull #1–#18; three rows outside the Base Top 10 enter
  the Bull Top 10). Sort by Bull rank or Bear resilience, or
  filter to the 60 Bear-resilient rows. Scenarios state
  blind-test uncertainty, never a forecast.
- **Quantified kill switches.** Four checkable invalidation
  rules per row, all arithmetic on snapshot figures: pause adds
  below 70% of snapshot TVL and exit below 50%; stop adding if
  7-day growth trails its category tide by over 15 points on
  two weekly reads; the thesis ends if DefiLlama records a
  token or one is announced; a dated review (snapshot + plan +
  2 weeks) exits if a refit falls under the 80% band low or
  drops 40+ ranks without a points/governance signal. Farm
  step 6 carries the row's own dollar thresholds.
- **Dated farm checklists.** Five checkpoints per row (Day 1,
  Week 1, mid-plan, weekly cadence, review date), each with the
  product-specific action, its cost and what to verify. Budget
  chips total capital, estimated fees, the all-in ceiling,
  sessions, hands-on minutes and the review date.
- **Start-here evidence strip.** The Top 10 by implied value on
  the first screen, one hard-evidence line each (TVL, category
  percentile, tokenless age, growth vs tide, peer value and
  deviation, evidence grade, Bear/Bull ranks). Board rows carry
  the same line; the detail verdict repeats it in full.

The board ranks all 198 pre-token protocols passing the snapshot
watchlist's exclusion rule (watchlist 40/40 covered; 138 rows
below the $50M floor; implied total $2,056,203,375). Tokenised
protocols are never ranked — they are the comparables. Products
of traded tokens (144) are set aside with reasons. "Records no
token" describes DefiLlama's record, not proof that no token
exists; nothing here predicts a launch.

Each farm plan has six titled steps with explicit cost and time:
wallet setup, two category-specific core actions, a weekly
cadence sized to the protocol's age and momentum (with a
kill-switch check at every session), a second-chain or
governance step, and records with the quantified stop rules.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to `out/`. Serve `out/` statically and open
`dashboard/index.html`; the page needs no network. Node 22+,
standard library only. Two runs write identical bytes (verified).
Screenshot states are deep-linkable (`?detail=<slug>`,
`?seg=watch`, `?compare=<slug>,<slug>`).

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — feature extraction, median-ridge fitting, CV
  penalty search, leave-one-out + nested backtest with ablations,
  local bands and evidence grades, peer-median valuation,
  Bear/Bull scenario ranks, kill switches, farm checklists,
  Start-here evidence lines, board construction, farm-plan
  generation, gate-mirroring validation.
- `dashboard/` — `index.html`, `app.css`, `app.js`: farm-first
  answer, Start-here Top 10 evidence strip, KPI line, board with
  per-row evidence lines, peer values and scenario ranks, segment
  chips (incl. Bear-resilient), filters and 11 sorts (incl.
  cheapest-vs-peers, Bull rank, Bear rank), a three-way compare
  tray, and a rail with the blind-test calibration chart;
  per-protocol detail with verdict + evidence, band bar,
  derivation waterfall, peer-median yardstick table, scenario
  table, reasons, farm budget, dated checklist, six steps and
  kill-switch table; analysis charts and a method view printing
  the fitted equation, the blind test in plain multiples, the v8
  derivations and the limits.
- `screenshots/` — board, detail and filtered renders
  (1440×1280 quantised PNGs, 145–152 KB each).
- `vendor/makefun-board.ts` — make.fun's dossier library, unchanged.
- `RESULTS.md` — backtest evidence, rubric mapping, gate self-check.
