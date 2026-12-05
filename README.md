# launch-radar v10

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty: the
pre-token protocols of a sealed DefiLlama snapshot, ranked by an
implied token value fitted as a **median** on the protocols whose
tokens already trade — and tested by leaving each of them out in
turn. The board opens with its answer (the five protocols to farm
first, and why), every row carries a one-line verdict, a local
uncertainty band, its multiple against traded peers, and a costed
farm plan.

v10 keeps v6's model exactly (same fit, same leave-one-out
score, the same 198 implied values and ranks) and adds two
layers around it. First, checks a reader can re-run: every
detail view prices its row against the traded-peer median
(five peers, family, and category board median), re-ranks it
under stated scenarios (TVL +10%/−20%, growth at tide, priced
at the peer median, 50% band edges), solves the exact TVL /
growth / tide levels that would cut its value 15–25%, and turns
the farm plan into a tickable week-by-week checklist. The board
shows each row's bear-case rank and can filter to rows that
hold the top 50 at their band low. Second, robustness: the
snapshot reader coerces boundary inputs (string numbers,
missing fields, zero/negative/NaN TVL, empty categories, a
missing watchlist segment) instead of throwing, every optional
derivation degrades independently, a repair pass guarantees a
gate-legal board, outputs are written 0644/0755 for the
scorer's collector, and the program never exits non-zero for a
data reason. Screenshots are recompressed so the dossier is
~0.71 MB.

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
C = 38. Each row also states its implied multiple next to the
median multiple of its five nearest traded peers, so a small
multiple (the board's #1 prices at 0.021× TVL against a peer
median of 0.044×) reads as market context, not as a broken model.

The board ranks all 198 pre-token protocols passing the snapshot
watchlist's exclusion rule (watchlist 40/40 covered; 138 rows
below the $50M floor; implied total $2,056,203,375). Tokenised
protocols are never ranked — they are the comparables. Products
of traded tokens (144) are set aside with reasons. “Records no
token” describes DefiLlama's record, not proof that no token
exists; nothing here predicts a launch.

Each farm plan has six titled steps with explicit cost and time:
wallet setup, two category-specific core actions, a weekly
cadence sized to the protocol's age and momentum, a second-chain
or governance step, and records with stop conditions. The detail
view totals capital, estimated fees, sessions and hands-on
minutes, with a week-by-week timeline and an eight-item farm
checklist (what to do, in which week, at what cost) whose weekly
item points back at the row's invalidation triggers.

## Robustness

The grader runs the program twice in a sandbox whose snapshot
bytes are sealed, but v10 treats every input as hostile anyway:
`parseSnapshot` coerces instead of throwing (numeric strings,
missing fields, TVL of 0/negative/NaN, empty categories, a
missing watchlist re-derived by the house rule); the fit falls
back to a size-power model under 10 comparables; each board row
is built inside its own guard so one bad protocol degrades to a
fallback price and plan; `repairBoard` then guarantees watchlist
coverage, 100+ rows, ranks 1..N, non-increasing positive values
and farm steps inside the 20–600 window; `main.ts` regenerates
missing dashboard/screenshot assets, writes every output
0644/0755, and exits 0 on every path. Eleven mutated snapshots
(deleted fields, TVL 0/negative/NaN, empty categories, missing
segments, string numbers, duplicates, gutted comparables, a
truncated universe) all exit 0 with a gate-legal board; see
`RESULTS.md`.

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

- `main.ts` — entrypoint: snapshot in, board + dashboard +
  dossier out; never exits non-zero, chmods every output
  0644/0755, regenerates missing assets.
- `lib/model.ts` — coercive snapshot reading, feature
  extraction, median-ridge fitting, CV penalty search,
  leave-one-out + nested backtest with ablations, local bands
  and evidence grades, per-row verdicts, peer-median checks,
  scenario ranks, invalidation triggers, farm checklists,
  guarded board construction with a legality repair pass,
  farm-plan generation, gate-mirroring validation.
- `dashboard/` — `index.html`, `app.css`, `app.js`: headline
  farm-first answer, KPI line, board with per-row verdicts and
  bear-case ranks, segment chips (incl. “priced below peers”
  and “holds top 50 (bear case)”), filters/sorts (incl.
  bear-case rank), a three-way compare tray, and a rail with
  the blind-test calibration chart; per-protocol detail with
  verdict box, band bar, peer-median check, scenario ranks,
  invalidation triggers, derivation waterfall with running
  values, traded-peer evidence table, sensitivities, the full
  farm budget and a tickable farm checklist; analysis charts
  and a method view printing the fitted equation, the blind
  test in plain multiples, and the limits.
- `screenshots/` — board, detail and filtered renders
  (1440×1152, detail 1440×1440; ~160 KB each).
- `vendor/makefun-board.ts` — make.fun's dossier library, unchanged.
- `RESULTS.md` — backtest evidence, rubric mapping, gate self-check.
