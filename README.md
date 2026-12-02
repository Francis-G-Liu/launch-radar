# launch-radar v4

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Francis-G-Liu/launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for make.fun's token-radar-01 bounty: the
pre-token protocols of a sealed DefiLlama snapshot, ranked by an
implied token value whose every term is fitted on the protocols
whose tokens already trade — and tested by leaving each of them out
in turn. Each row carries a concrete farm plan.

## The model

```
ln(implied) = 6.149 + 0.570·ln(TVL) + family effect + category deviation
              − 1.046·tanh(relative 7-day growth / 25)
              − 0.029·ln(1 + age/365) − 0.052·(age unreported)
```

Coefficients are not constants typed into the code: `lib/model.ts`
refits them from the snapshot on every run (Huber-robust ridge
regression on the 128 tokenised protocols with a market cap; ridge
penalties chosen by deterministic 5-fold cross-validation), then
re-runs the leave-one-out backtest and prints it in the dashboard.

- **Size is a power, not a multiple.** The traded market's own
  log–log slope is ≈0.57, not 1: large protocols trade at lower
  mcap/TVL. Freeing the slope is the largest single improvement
  over the previous model.
- **Family + category pooling.** Categories are grouped into
  families (Trading & Markets, Credit & Lending, Yield & Curation,
  …). The family carries the stable part of the price; a category
  deviates only as far as its comparables support (ridge shrinkage).
- **Growth is relative and fitted negative.** A TVL spike dilutes
  mcap/TVL until it seasons, so growth above the category tide is
  discounted, not rewarded. The term is tanh-squashed so one wild
  week cannot dominate.
- **Age is fitted small** and shown separately as launch readiness,
  which orders farm priority but never enters implied value.
- **Chain breadth was tested and excluded** from value (it raised
  leave-one-out error); it remains in readiness and farm plans.

Leave-one-out on the 128 comparables: median |log err| **1.2748**,
mean **1.5839** — against 1.6353 / 1.8926 for the previous
TVL×multiple model on the identical protocol (−22.0% median,
−16.3% mean). Every term's ablation is in the dashboard's Method
view and in `RESULTS.md`.

The board ranks all 198 pre-token protocols passing the snapshot
watchlist's exclusion rule (watchlist 40/40 covered; 138 rows below
the $50M floor). Tokenised protocols are never ranked — they are
the comparables. Wrapped/staked/bridged products of traded tokens
(144) are set aside with reasons. “Records no token” describes
DefiLlama's record, not proof that no token exists; nothing here
predicts a launch.

Each farm plan has six steps with explicit cost and time: wallet
setup, two category-specific actions, a weekly cadence sized to
the protocol's age and momentum, a second-chain or governance
step, and record-keeping with family-specific risk notes.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` to `out/`. Serve `out/` statically and open
`dashboard/index.html`; the page needs no network. Node 22+,
standard library only. Two runs write identical bytes.

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — feature extraction, robust ridge fitting, CV
  penalty search, leave-one-out backtest with ablations, board
  construction, farm-plan generation, gate-mirroring validation.
- `dashboard/` — `index.html`, `app.css`, `app.js`: board with
  filters/sorts and an analysis rail, per-protocol detail with
  derivation waterfall and market peers, analysis charts, and a
  method view printing the fitted equation and backtest.
- `screenshots/` — board, detail and filtered renders (1280×800).
- `vendor/makefun-board.ts` — make.fun's dossier library, unchanged.
- `RESULTS.md` — backtest evidence, rubric mapping, gate self-check.
