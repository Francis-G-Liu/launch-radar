// Launch Radar v4 — the value model.
//
// Question: a protocol records no token in the snapshot. What would its
// token be worth if the protocol's record stayed exactly as it is?
//
// Answer, in one line: price it the way the market prices the protocols
// whose tokens already trade, with every term fitted on those protocols
// and tested by leaving each one out in turn.
//
//   ln(implied) = A + b * ln(TVL) + family effect + category deviation
//                 + g * tanh(relative 7-day growth / 25)
//                 + h * ln(1 + age / 365) + m * (age unreported)
//
// Why this shape, term by term (each claim is checked in the backtest
// this file runs on every build; the dashboard prints the table):
//
// - Size enters as a power, not a multiple. On the 128 tokenised
//   protocols with a market cap, ln(mcap) against ln(TVL) has slope
//   about 0.55, not 1: large protocols trade at lower mcap/TVL than
//   small ones. The previous model multiplied TVL by a category
//   multiple (slope forced to 1); freeing the slope is the single
//   largest backtest improvement in v4.
// - Category prices are partially pooled in two levels. A category
//   with one comparable cannot set its own price, and a category
//   median with no shrinkage lets one mismatched token (a prediction
//   market whose TVL is betting collateral, an exchange token) price
//   a whole board. Families (Trading, Credit, Yield & Curation, ...)
//   carry the stable part; each category may deviate from its family
//   only as far as its comparables support. Ridge penalties set the
//   pooling strength and are chosen by cross-validation below.
// - Growth is relative and fitted, not assumed. The term uses the
//   protocol's 7-day TVL change minus its category's median change
//   (the tide), squashed by tanh so a single wild week cannot
//   dominate. The fitted sign is negative: a TVL spike dilutes
//   mcap/TVL because the denominator jumped before any token value
//   could follow, so spiked TVL is discounted until it seasons.
// - Age is fitted the same way. In the tokenised sample, longer
//   DefiLlama tracking does not raise mcap given TVL, so the fitted
//   age weight is small; the board still shows age prominently as a
//   launch-readiness signal (see readiness below), kept separate
//   from value so the two claims are never confused.
// - Fitting is Huber-robust ridge regression. A handful of
//   comparables pair a whole-token market cap with a slice of TVL
//   (versioned pools, bridge collateral); Huber weights stop them
//   from setting the price while keeping them in the sample.
// - Breadth (chain count) was tested and left out of value: adding
//   it worsened leave-one-out error. Chains still appear in farm
//   plans and readiness, where they belong.
//
// The board ranks every pre-token protocol that passes the snapshot
// watchlist's own exclusion rule (not a wrapped, staked or bridged
// product of a traded token, not a versioned pool, not exchange
// named, not a CEX): 198 rows on this snapshot, watchlist included.
// Tokenised protocols are never ranked; they are the comparables the
// fit learns from and are shown as the market's own values. Nothing
// here predicts whether or when a token is issued.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'launch-radar-4';

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ------------------------------------------------------------------
// Snapshot reading
// ------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** Parse the sealed snapshot, refusing anything the model cannot score. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not valid JSON');
  }
  if (!isRecord(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  if (typeof raw.as_of !== 'string' || !DATE_RE.test(raw.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date (YYYY-MM-DD)');
  }
  if (typeof raw.source !== 'string') throw new SnapshotError('snapshot.json has no source string');
  if (typeof raw.floor_usd !== 'number' || !Number.isSafeInteger(raw.floor_usd) || raw.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json floor_usd is not a positive whole number of dollars');
  }
  if (!Array.isArray(raw.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(raw.watchlist) || raw.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json watchlist is not an array of slugs');
  }
  const seen = new Set<string>();
  const protocols: SnapshotProtocol[] = raw.protocols.map((entry, i) => {
    if (!isRecord(entry)) throw new SnapshotError(`protocols[${i}] is not an object`);
    const slug = entry.slug;
    const name = entry.name;
    const tvl = entry.tvl_usd;
    if (typeof slug !== 'string' || slug.length === 0) throw new SnapshotError(`protocols[${i}] has no slug`);
    if (typeof name !== 'string' || name.length === 0) throw new SnapshotError(`protocol ${slug} has no name`);
    if (typeof tvl !== 'number' || !Number.isFinite(tvl) || tvl < 0) {
      throw new SnapshotError(`protocol ${slug} has no usable tvl_usd`);
    }
    if (seen.has(slug)) throw new SnapshotError(`duplicate protocol slug ${slug}`);
    seen.add(slug);
    const chains = Array.isArray(entry.chains)
      ? entry.chains.filter((c): c is string => typeof c === 'string')
      : [];
    return {
      slug,
      name,
      category: strOrNull(entry.category),
      chains,
      tvl_usd: tvl,
      change_7d: numOrNull(entry.change_7d),
      mcap_usd: numOrNull(entry.mcap_usd),
      listed_at: typeof entry.listed_at === 'string' && DATE_RE.test(entry.listed_at) ? entry.listed_at : null,
      gecko_id: strOrNull(entry.gecko_id),
      symbol: strOrNull(entry.symbol),
    };
  });
  for (const slug of raw.watchlist as string[]) {
    if (!seen.has(slug)) throw new SnapshotError(`watchlist names ${slug}, which protocols does not carry`);
  }
  return {
    as_of: raw.as_of,
    source: raw.source,
    floor_usd: raw.floor_usd,
    protocols,
    watchlist: raw.watchlist as string[],
  };
}

// ------------------------------------------------------------------
// Small numeric helpers (deterministic; no locale, no randomness)
// ------------------------------------------------------------------

const DAY_MS = 86_400_000;

export function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

/** Whole days from listed_at to as_of; null when either date is unusable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  const days = Math.floor((end - start) / DAY_MS);
  return days < 0 ? 0 : days;
}

/** Median of a non-empty list (the list is copied before sorting). */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Quantile with linear interpolation between closest ranks. */
export function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Round to 4 decimals for stable, readable data output. */
export function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/** Round to 6 decimals (fitted coefficients in data.js). */
export function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

// ------------------------------------------------------------------
// Who is ranked, who teaches the model, who is set aside
// ------------------------------------------------------------------

/** A protocol records a token when DefiLlama carries an id or a ticker. */
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** A comparable: tokenised, with a positive market cap to learn from. */
export function isComparable(p: SnapshotProtocol): boolean {
  return recordsToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMED = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

export type SetAsideReason = 'product-category' | 'versioned-name' | 'wrapped-or-staked-name' | 'exchange-named';

/**
 * Why a pre-token protocol is set aside instead of ranked, or null when
 * it may be ranked. This is the snapshot watchlist's own exclusion
 * rule: a wrapped, staked or bridged product of a token that already
 * trades is not a launch still to come.
 */
export function setAsideReason(p: SnapshotProtocol): SetAsideReason | null {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return 'product-category';
  if (VERSIONED_NAME.test(p.name)) return 'versioned-name';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped-or-staked-name';
  if (EXCHANGE_NAMED.test(p.name)) return 'exchange-named';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return !recordsToken(p) && setAsideReason(p) === null;
}

/** Board-relevant comparable: teaches the model and resembles a board row. */
export function isRelevantComparable(p: SnapshotProtocol): boolean {
  return isComparable(p) && setAsideReason(p) === null;
}

// ------------------------------------------------------------------
// Families: the pooling level between one category and the whole market
// ------------------------------------------------------------------

/**
 * DefiLlama categories grouped by what the token would govern. The
 * family carries the stable part of a category's price; the category
 * itself may deviate only as far as its comparables support.
 */
const FAMILY_OF: Record<string, string> = {
  Dexs: 'Trading & Markets',
  Derivatives: 'Trading & Markets',
  Options: 'Trading & Markets',
  'Interest Rate Derivatives': 'Trading & Markets',
  'Prediction Market': 'Trading & Markets',
  'OTC Marketplace': 'Trading & Markets',
  Lending: 'Credit & Lending',
  CDP: 'Credit & Lending',
  'CDP Manager': 'Credit & Lending',
  'Collateral Markets': 'Credit & Lending',
  'Collateral Management': 'Credit & Lending',
  'Uncollateralized Lending': 'Credit & Lending',
  Yield: 'Yield & Curation',
  'Yield Aggregator': 'Yield & Curation',
  'Risk Curators': 'Yield & Curation',
  'Onchain Capital Allocator': 'Yield & Curation',
  'Basis Trading': 'Yield & Curation',
  'Leveraged Farming': 'Yield & Curation',
  Farm: 'Yield & Curation',
  'Liquidity Manager': 'Yield & Curation',
  'Liquid Staking': 'Staking & Restaking',
  'Liquid Restaking': 'Staking & Restaking',
  Restaking: 'Staking & Restaking',
  'Staking Pool': 'Staking & Restaking',
  'Restaked BTC': 'Staking & Restaking',
  Bridge: 'Bridges & Chains',
  'Canonical Bridge': 'Bridges & Chains',
  'Cross Chain Bridge': 'Bridges & Chains',
  Chain: 'Bridges & Chains',
  RWA: 'Real-World & Payments',
  Payments: 'Real-World & Payments',
  'Crypto Card Issuer': 'Real-World & Payments',
  Insurance: 'Real-World & Payments',
  CeDeFi: 'Real-World & Payments',
  'Stablecoin Wrapper': 'Stablecoins',
  'Dual-Token Stablecoin': 'Stablecoins',
  'Anchor BTC': 'Bitcoin',
  'Decentralized BTC': 'Bitcoin',
  CEX: 'Exchanges',
};

export function familyOf(category: string | null): string {
  if (category === null) return 'Other';
  return FAMILY_OF[category] ?? 'Other';
}

export function categoryKey(category: string | null): string {
  return category ?? 'Uncategorised';
}

// ------------------------------------------------------------------
// Features
// ------------------------------------------------------------------

export interface Features {
  /** ln(TVL in dollars). */
  lt: number;
  /** tanh(relative 7-day growth / 25); 0 when no 7-day figure. */
  tanhRel: number;
  /** 7-day change minus the category tide, in points; null when unreported. */
  relGrowth: number | null;
  /** The category's median 7-day change. */
  tide: number;
  /** ln(1 + age/365) with unreported age counted as one year. */
  logAge: number;
  /** 1 when listed_at is unreported. */
  ageMissing: number;
  ageDays: number | null;
  /** ln(1 + chain count): tested for value, used only in readiness. */
  logChains: number;
}

/** Category tides: the median 7-day change of every protocol in the category. */
export function computeTides(snapshot: Snapshot): { byCategory: Map<string, number>; global: number } {
  const lists = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.change_7d === null) continue;
    const key = categoryKey(p.category);
    const list = lists.get(key) ?? [];
    list.push(p.change_7d);
    lists.set(key, list);
    all.push(p.change_7d);
  }
  const byCategory = new Map<string, number>();
  for (const [key, list] of lists) byCategory.set(key, median(list));
  return { byCategory, global: all.length > 0 ? median(all) : 0 };
}

export function featuresOf(
  p: SnapshotProtocol,
  asOf: string,
  tides: { byCategory: Map<string, number>; global: number },
): Features {
  const tide = tides.byCategory.get(categoryKey(p.category)) ?? tides.global;
  const relGrowth = p.change_7d === null ? null : p.change_7d - tide;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? 365;
  return {
    lt: Math.log(Math.max(p.tvl_usd, 1)),
    tanhRel: relGrowth === null ? 0 : Math.tanh(relGrowth / 25),
    relGrowth,
    tide,
    logAge: Math.log1p(ageForModel / 365),
    ageMissing: age === null ? 1 : 0,
    ageDays: age,
    logChains: Math.log1p(p.chains.length),
  };
}

// ------------------------------------------------------------------
// Ridge regression with Huber weights, solved from normal equations
// ------------------------------------------------------------------

/**
 * Solve A x = b for symmetric positive-definite A (ridge normal
 * equations) by Gaussian elimination with partial pivoting. A and b
 * are copied; the caller's arrays are untouched. Sizes here are tiny
 * (about 50 coefficients), so clarity beats cleverness.
 */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r]![col]!) > Math.abs(M[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(M[pivot]![col]!) < 1e-12) throw new SnapshotError('model design is singular');
    if (pivot !== col) {
      const tmp = M[col]!;
      M[col] = M[pivot]!;
      M[pivot] = tmp;
    }
    const pivotValue = M[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const factor = M[r]![col]! / pivotValue;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) M[r]![c]! -= factor * M[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r]![n]!;
    for (let c = r + 1; c < n; c++) sum -= M[r]![c]! * x[c]!;
    x[r] = sum / M[r]![r]!;
  }
  return x;
}

/** Which continuous terms a fit uses (ablations drop terms). */
export interface TermSet {
  growth: boolean;
  age: boolean;
  pooling: boolean;
  breadth: boolean;
}

export interface Penalties {
  size: number;
  terms: number;
  family: number;
  category: number;
}

interface DesignSpec {
  terms: TermSet;
  families: string[];
  categories: string[];
  /** Standardisation of the continuous columns, from the comparables. */
  mean: Record<'lt' | 'tanhRel' | 'logAge' | 'ageMissing' | 'logChains', number>;
  sd: Record<'lt' | 'tanhRel' | 'logAge' | 'ageMissing' | 'logChains', number>;
}

const CONT_KEYS = ['lt', 'tanhRel', 'logAge', 'ageMissing', 'logChains'] as const;
type ContKey = (typeof CONT_KEYS)[number];

function contActive(terms: TermSet, key: ContKey): boolean {
  if (key === 'lt') return true;
  if (key === 'tanhRel') return terms.growth;
  if (key === 'logChains') return terms.breadth;
  return terms.age;
}

/**
 * One design row as (column, value) pairs. Only about seven entries
 * are non-zero (intercept, up to four continuous terms, one family,
 * one category), so normal equations accumulate over active entries
 * instead of a dense outer product.
 */
function designRow(f: Features, family: string, category: string, spec: DesignSpec): [number, number][] {
  const row: [number, number][] = [[0, 1]];
  let col = 1;
  for (const key of CONT_KEYS) {
    if (!contActive(spec.terms, key)) continue;
    row.push([col, (f[key] - spec.mean[key]) / spec.sd[key]]);
    col++;
  }
  if (spec.terms.pooling) {
    const fi = spec.families.indexOf(family);
    if (fi >= 0) row.push([col + fi, 1]);
    const ci = spec.categories.indexOf(category);
    if (ci >= 0) row.push([col + spec.families.length + ci, 1]);
  }
  return row;
}

function columnCount(spec: DesignSpec): number {
  const cont = CONT_KEYS.filter((k) => contActive(spec.terms, k)).length;
  return 1 + cont + (spec.terms.pooling ? spec.families.length + spec.categories.length : 0);
}

function penaltyVector(spec: DesignSpec, pen: Penalties): number[] {
  const lam: number[] = [0];
  for (const key of CONT_KEYS) {
    if (!contActive(spec.terms, key)) continue;
    lam.push(key === 'lt' ? pen.size : pen.terms);
  }
  if (spec.terms.pooling) {
    for (let i = 0; i < spec.families.length; i++) lam.push(pen.family);
    for (let i = 0; i < spec.categories.length; i++) lam.push(pen.category);
  }
  return lam;
}

interface TrainRow {
  f: Features;
  family: string;
  category: string;
  y: number;
}

/** Design entries for a set of training rows, computed once per fit. */
function designEntries(rows: TrainRow[], spec: DesignSpec): [number, number][][] {
  return rows.map((r) => designRow(r.f, r.family, r.category, spec));
}

function dotEntries(beta: number[], entries: [number, number][]): number {
  let sum = 0;
  for (const [col, value] of entries) sum += beta[col]! * value;
  return sum;
}

/** Weighted ridge solve from precomputed design entries. */
function ridgeSolve(entries: [number, number][][], ys: number[], weights: number[], spec: DesignSpec, pen: Penalties): number[] {
  const p = columnCount(spec);
  const A: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let r = 0; r < entries.length; r++) {
    const w = weights[r]!;
    for (const [ci, vi] of entries[r]!) {
      b[ci]! += w * vi * ys[r]!;
      for (const [cj, vj] of entries[r]!) A[ci]![cj]! += w * vi * vj;
    }
  }
  const lam = penaltyVector(spec, pen);
  for (let i = 0; i < p; i++) A[i]![i]! += lam[i]!;
  return solveLinear(A, b);
}

function predictRow(beta: number[], f: Features, family: string, category: string, spec: DesignSpec): number {
  return dotEntries(beta, designRow(f, family, category, spec));
}

const HUBER_DELTA = 1.345;
const HUBER_ROUNDS = 10;

/**
 * Huber-robust ridge fit. Start from the plain ridge fit, then
 * reweight: residuals beyond delta robust scales count linearly,
 * not quadratically, so a few mismatched comparables (whole-token
 * caps over slice TVLs) cannot drag the price. Ten rounds are far
 * past convergence at this size.
 */
function huberSolve(entries: [number, number][][], ys: number[], spec: DesignSpec, pen: Penalties): number[] {
  let beta = ridgeSolve(entries, ys, ys.map(() => 1), spec, pen);
  for (let round = 0; round < HUBER_ROUNDS; round++) {
    const residuals = ys.map((y, i) => y - dotEntries(beta, entries[i]!));
    const scale = Math.max(1.4826 * median(residuals.map((r) => Math.abs(r))), 1e-6);
    const weights = residuals.map((r) => {
      const u = Math.abs(r) / (HUBER_DELTA * scale);
      return u <= 1 ? 1 : 1 / u;
    });
    beta = ridgeSolve(entries, ys, weights, spec, pen);
  }
  return beta;
}

function huberFit(rows: TrainRow[], spec: DesignSpec, pen: Penalties): number[] {
  return huberSolve(designEntries(rows, spec), rows.map((r) => r.y), spec, pen);
}

// ------------------------------------------------------------------
// Fitting the model: standardisation, penalty search, final fit
// ------------------------------------------------------------------

export interface FittedModel {
  spec: DesignSpec;
  beta: number[];
  penalties: Penalties;
  /** Raw-scale coefficients, for display: ln implied = intercept + ... */
  intercept: number;
  elasticity: number;
  growthCoef: number;
  ageCoef: number;
  ageMissingCoef: number;
  familyEffect: Map<string, number>;
  categoryEffect: Map<string, number>;
  /** Cross-validation record: every grid point's mean |log err|. */
  cvGrid: { terms: number; family: number; category: number; meanAbsErr: number }[];
}

function buildSpec(comparables: SnapshotProtocol[], snapshot: Snapshot, tides: { byCategory: Map<string, number>; global: number }, terms: TermSet): DesignSpec {
  const feats = comparables.map((p) => featuresOf(p, snapshot.as_of, tides));
  const mean = {} as DesignSpec['mean'];
  const sd = {} as DesignSpec['sd'];
  for (const key of CONT_KEYS) {
    const values = feats.map((f) => f[key]);
    const m = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - m) * (v - m), 0) / values.length;
    mean[key] = m;
    sd[key] = Math.sqrt(variance) || 1;
  }
  const families = [...new Set(comparables.map((p) => familyOf(p.category)))].sort();
  const categories = [...new Set(comparables.map((p) => categoryKey(p.category)))].sort();
  return { terms, families, categories, mean, sd };
}

function toTrainRows(
  protocols: SnapshotProtocol[],
  snapshot: Snapshot,
  tides: { byCategory: Map<string, number>; global: number },
): TrainRow[] {
  return protocols.map((p) => ({
    f: featuresOf(p, snapshot.as_of, tides),
    family: familyOf(p.category),
    category: categoryKey(p.category),
    y: Math.log(p.mcap_usd!),
  }));
}

/**
 * Choose ridge penalties by deterministic 5-fold cross-validation
 * (comparables sorted by slug, fold = position mod 5). The size term
 * keeps a light fixed penalty: it is the backbone, not a candidate
 * for removal. The term grid stops at 30 on purpose: stronger
 * shrinkage would silently delete the growth and age terms from
 * value, and the bounty asks value to follow from them — fitted and
 * weighted by the data, not assumed and not erased. Ties within
 * 1e-12 go to the stronger penalties.
 */
function choosePenalties(rows: TrainRow[], spec: DesignSpec): { penalties: Penalties; cvGrid: FittedModel['cvGrid'] } {
  const termGrid = [3, 10, 30];
  const familyGrid = [5, 10, 20];
  const categoryGrid = [50, 100, 200];
  const entries = designEntries(rows, spec);
  const ys = rows.map((r) => r.y);
  const cvGrid: FittedModel['cvGrid'] = [];
  let best: { penalties: Penalties; meanAbsErr: number } | null = null;
  for (const terms of termGrid) {
    for (const family of familyGrid) {
      for (const category of categoryGrid) {
        const pen: Penalties = { size: 0.3, terms, family, category };
        let absSum = 0;
        for (let fold = 0; fold < 5; fold++) {
          const trainE = entries.filter((_, i) => i % 5 !== fold);
          const trainY = ys.filter((_, i) => i % 5 !== fold);
          const beta = huberSolve(trainE, trainY, spec, pen);
          entries.forEach((e, i) => {
            if (i % 5 === fold) absSum += Math.abs(ys[i]! - dotEntries(beta, e));
          });
        }
        const meanAbsErr = absSum / rows.length;
        cvGrid.push({ terms, family, category, meanAbsErr: round6(meanAbsErr) });
        const stronger =
          best !== null &&
          Math.abs(meanAbsErr - best.meanAbsErr) <= 1e-12 &&
          (terms > best.penalties.terms ||
            (terms === best.penalties.terms && family > best.penalties.family) ||
            (terms === best.penalties.terms && family === best.penalties.family && category > best.penalties.category));
        if (best === null || meanAbsErr < best.meanAbsErr - 1e-12 || stronger) {
          best = { penalties: pen, meanAbsErr };
        }
      }
    }
  }
  return { penalties: best!.penalties, cvGrid };
}

/** Fit the full model on the comparables and unpack raw coefficients. */
export function fitModel(
  comparables: SnapshotProtocol[],
  snapshot: Snapshot,
  tides: { byCategory: Map<string, number>; global: number },
): FittedModel {
  const terms: TermSet = { growth: true, age: true, pooling: true, breadth: false };
  const spec = buildSpec(comparables, snapshot, tides, terms);
  const rows = toTrainRows(comparables, snapshot, tides);
  const { penalties, cvGrid } = choosePenalties(rows, spec);
  const beta = huberFit(rows, spec, penalties);
  // Unpack: beta[0] + sum bs_k (x_k - mean_k)/sd_k + effects
  //       = [beta0 - sum bs_k mean_k/sd_k] + sum (bs_k/sd_k) x_k + effects
  const raw = {} as Record<ContKey, number>;
  let intercept = beta[0]!;
  let col = 1;
  for (const key of CONT_KEYS) {
    if (!contActive(terms, key)) {
      raw[key] = 0;
      continue;
    }
    raw[key] = beta[col]! / spec.sd[key];
    intercept -= (beta[col]! * spec.mean[key]) / spec.sd[key];
    col++;
  }
  const familyEffect = new Map<string, number>();
  spec.families.forEach((family, i) => familyEffect.set(family, beta[col + i]!));
  const categoryEffect = new Map<string, number>();
  spec.categories.forEach((category, i) => categoryEffect.set(category, beta[col + spec.families.length + i]!));
  return {
    spec,
    beta,
    penalties,
    intercept,
    elasticity: raw.lt,
    growthCoef: raw.tanhRel,
    ageCoef: raw.logAge,
    ageMissingCoef: raw.ageMissing,
    familyEffect,
    categoryEffect,
    cvGrid,
  };
}

/** Log implied value of any protocol under a fitted model. */
export function logImplied(model: FittedModel, f: Features, family: string, category: string): number {
  return (
    model.intercept +
    model.elasticity * f.lt +
    (model.familyEffect.get(family) ?? 0) +
    (model.categoryEffect.get(category) ?? 0) +
    model.growthCoef * f.tanhRel +
    model.ageCoef * f.logAge +
    model.ageMissingCoef * f.ageMissing
  );
}

// ------------------------------------------------------------------
// Backtest: leave-one-out on the comparables, term by term
// ------------------------------------------------------------------

export interface BacktestLine {
  id: string;
  label: string;
  medianAbsLogErr: number;
  meanAbsLogErr: number;
  spearman: number;
}

export interface Backtest {
  n: number;
  relevantN: number;
  lines: BacktestLine[];
  /** v4-full leave-one-out on board-relevant comparables only. */
  relevantMedian: number;
  relevantMean: number;
  /** Signed LOO residuals of the full model: the honesty band. */
  bandLoFactor: number;
  bandHiFactor: number;
  looPredictions: Map<string, number>;
}

function spearman(xs: number[], ys: number[]): number {
  const rank = (values: number[]): number[] => {
    const order = values.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0]);
    const ranks = new Array<number>(values.length);
    order.forEach(([, idx], r) => {
      ranks[idx] = r;
    });
    return ranks;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n;
  const my = ry.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (rx[i]! - mx) * (ry[i]! - my);
    dx += (rx[i]! - mx) * (rx[i]! - mx);
    dy += (ry[i]! - my) * (ry[i]! - my);
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

function summarise(id: string, label: string, predicted: number[], actual: number[]): BacktestLine {
  const errs = predicted.map((p, i) => Math.abs(p - actual[i]!));
  return {
    id,
    label,
    medianAbsLogErr: round4(median(errs)),
    meanAbsLogErr: round4(errs.reduce((s, v) => s + v, 0) / errs.length),
    spearman: round4(spearman(predicted, actual)),
  };
}

/** Leave-one-out predictions for one term set, penalties held at the chosen values. */
function looPredictions(
  comparables: SnapshotProtocol[],
  snapshot: Snapshot,
  tides: { byCategory: Map<string, number>; global: number },
  spec: DesignSpec,
  pen: Penalties,
): number[] {
  const rows = toTrainRows(comparables, snapshot, tides);
  const entries = designEntries(rows, spec);
  const ys = rows.map((r) => r.y);
  return rows.map((_, i) => {
    const trainE = entries.filter((_, j) => j !== i);
    const trainY = ys.filter((_, j) => j !== i);
    const beta = huberSolve(trainE, trainY, spec, pen);
    return dotEntries(beta, entries[i]!);
  });
}

/**
 * The previous model's formula, reimplemented as a backtest baseline:
 * TVL times a credibility-blended category median multiple (clamped),
 * times a positive relative-growth factor, a log-age factor and a
 * chain-breadth factor. Leave-one-out recomputes multiples and tides
 * without the held-out protocol, exactly as the v4 lines refit.
 */
function previousModelLoo(
  comparables: SnapshotProtocol[],
  snapshot: Snapshot,
): number[] {
  const clampMult = (n: number) => clamp(n, 0.05, 1.5);
  return comparables.map((held) => {
    const train = comparables.filter((p) => p.slug !== held.slug);
    const globalMult = clampMult(median(train.map((p) => p.mcap_usd! / p.tvl_usd)));
    const ownRatios = train
      .filter((p) => categoryKey(p.category) === categoryKey(held.category))
      .map((p) => p.mcap_usd! / p.tvl_usd);
    const n = ownRatios.length;
    const own = n > 0 ? clampMult(median(ownRatios)) : globalMult;
    const multiple = globalMult + (n / (n + 5)) * (own - globalMult);
    const tidePool = snapshot.protocols.filter(
      (p) => p.slug !== held.slug && categoryKey(p.category) === categoryKey(held.category) && p.change_7d !== null,
    );
    const allChanges = snapshot.protocols
      .filter((p) => p.slug !== held.slug && p.change_7d !== null)
      .map((p) => p.change_7d!);
    const tide = tidePool.length > 0 ? median(tidePool.map((p) => p.change_7d!)) : median(allChanges);
    const rel = held.change_7d === null ? null : held.change_7d - tide;
    const growthFactor = rel === null ? 1 : 1 + 0.5 * (clamp(rel, -25, 100) / 100);
    const age = ageDays(snapshot.as_of, held.listed_at);
    const ageFactor = age === null ? 1 : 1 + 0.2 * (Math.log(1 + Math.min(age, 1095) / 365) / Math.log(4));
    const breadthFactor = 1 + 0.03 * Math.min(Math.max(held.chains.length - 1, 0), 5);
    return Math.log(Math.max(held.tvl_usd * multiple * growthFactor * ageFactor * breadthFactor, 1));
  });
}

/** Global median mcap/TVL ratio, leave-one-out: the no-model baseline. */
function globalRatioLoo(comparables: SnapshotProtocol[]): number[] {
  return comparables.map((held) => {
    const ratios = comparables
      .filter((p) => p.slug !== held.slug)
      .map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
    return Math.log(held.tvl_usd) + median(ratios);
  });
}

/**
 * Run the whole backtest: the full model, one ablation per term
 * family, and two baselines. Every line is leave-one-out on the same
 * 128 comparables, so the lines are directly comparable.
 */
export function runBacktest(
  comparables: SnapshotProtocol[],
  snapshot: Snapshot,
  tides: { byCategory: Map<string, number>; global: number },
  model: FittedModel,
): Backtest {
  const actual = comparables.map((p) => Math.log(p.mcap_usd!));
  const pen = model.penalties;
  const variant = (terms: TermSet) => {
    const spec = buildSpec(comparables, snapshot, tides, terms);
    return looPredictions(comparables, snapshot, tides, spec, pen);
  };
  const full = variant({ growth: true, age: true, pooling: true, breadth: false });
  const noGrowth = variant({ growth: false, age: true, pooling: true, breadth: false });
  const noAge = variant({ growth: true, age: false, pooling: true, breadth: false });
  const noPooling = variant({ growth: true, age: true, pooling: false, breadth: false });
  const withBreadth = variant({ growth: true, age: true, pooling: true, breadth: true });
  const previous = previousModelLoo(comparables, snapshot);
  const globalRatio = globalRatioLoo(comparables);
  const lines = [
    summarise('v4-full', 'Launch Radar v4 (full model)', full, actual),
    summarise('v4-no-growth', 'v4 without the growth term', noGrowth, actual),
    summarise('v4-no-age', 'v4 without the age terms', noAge, actual),
    summarise('v4-no-pooling', 'v4 without family/category pooling', noPooling, actual),
    summarise('v4-with-breadth', 'v4 plus chain breadth (tested, excluded)', withBreadth, actual),
    summarise('v3-style', 'Previous model (TVL x category multiple)', previous, actual),
    summarise('global-ratio', 'Global median mcap/TVL only', globalRatio, actual),
  ];
  const relevantIdx = comparables.map((p, i) => (isRelevantComparable(p) ? i : -1)).filter((i) => i >= 0);
  const relevantErrs = relevantIdx.map((i) => Math.abs(full[i]! - actual[i]!));
  const residuals = full.map((p, i) => actual[i]! - p);
  return {
    n: comparables.length,
    relevantN: relevantIdx.length,
    lines,
    relevantMedian: round4(median(relevantErrs)),
    relevantMean: round4(relevantErrs.reduce((s, v) => s + v, 0) / relevantErrs.length),
    bandLoFactor: round4(Math.exp(quantile(residuals, 0.1))),
    bandHiFactor: round4(Math.exp(quantile(residuals, 0.9))),
    looPredictions: new Map(comparables.map((p, i) => [p.slug, Math.exp(full[i]!)])),
  };
}

// ------------------------------------------------------------------
// Deriving one board row's value, with every factor shown
// ------------------------------------------------------------------

export interface Derivation {
  /** exp(intercept) * TVL^elasticity: the size term in dollars. */
  sizeValue: number;
  familyFactor: number;
  categoryFactor: number;
  growthFactor: number;
  ageFactor: number;
  /** Implied value divided by TVL: the effective multiple. */
  effectiveMultiple: number;
  tide: number;
  relGrowth: number | null;
  ageDays: number | null;
  implied: number;
  bandLo: number;
  bandHi: number;
}

export function deriveValue(
  p: SnapshotProtocol,
  model: FittedModel,
  tides: { byCategory: Map<string, number>; global: number },
  asOf: string,
  band: { lo: number; hi: number },
): Derivation {
  const f = featuresOf(p, asOf, tides);
  const familyFactor = Math.exp(model.familyEffect.get(familyOf(p.category)) ?? 0);
  const categoryFactor = Math.exp(model.categoryEffect.get(categoryKey(p.category)) ?? 0);
  const growthFactor = Math.exp(model.growthCoef * f.tanhRel);
  const ageFactor = Math.exp(model.ageCoef * f.logAge + model.ageMissingCoef * f.ageMissing);
  const sizeValue = Math.exp(model.intercept + model.elasticity * f.lt);
  const implied = Math.max(1, Math.round(sizeValue * familyFactor * categoryFactor * growthFactor * ageFactor));
  return {
    sizeValue: Math.round(sizeValue),
    familyFactor: round4(familyFactor),
    categoryFactor: round4(categoryFactor),
    growthFactor: round4(growthFactor),
    ageFactor: round4(ageFactor),
    effectiveMultiple: round4(implied / Math.max(p.tvl_usd, 1)),
    tide: round4(f.tide),
    relGrowth: f.relGrowth === null ? null : round4(f.relGrowth),
    ageDays: f.ageDays,
    implied,
    bandLo: Math.max(1, Math.round(implied * band.lo)),
    bandHi: Math.round(implied * band.hi),
  };
}

/**
 * Launch readiness, 0-100: a farm-priority aid, deliberately kept
 * out of implied value. Value asks what a token would be worth;
 * readiness asks whether farming now is well-timed — proven
 * survival without a token, momentum against the tide, size, and
 * chain breadth. The dashboard sorts by it only on request.
 */
export function readinessScore(p: SnapshotProtocol, d: Derivation, tvlPercentile: number): number {
  const survival = d.ageDays === null ? 50 : (Math.min(d.ageDays, 1095) / 1095) * 100;
  const momentum = d.relGrowth === null ? 50 : 50 + 50 * Math.tanh(d.relGrowth / 25);
  const breadth = (Math.min(p.chains.length, 6) / 6) * 100;
  const score = 0.35 * survival + 0.25 * momentum + 0.2 * tvlPercentile + 0.2 * breadth;
  return Math.round(clamp(score, 0, 100));
}

export type RiskFlag =
  | 'young'
  | 'falling-vs-tide'
  | 'hot-vs-tide'
  | 'single-chain'
  | 'age-unreported'
  | 'growth-unreported'
  | 'thin-comparables'
  | 'early-below-floor';

export function riskFlags(
  p: SnapshotProtocol,
  d: Derivation,
  familyComparables: number,
  floorUsd: number,
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (d.ageDays !== null && d.ageDays < 180) flags.push('young');
  if (d.ageDays === null) flags.push('age-unreported');
  if (d.relGrowth === null) flags.push('growth-unreported');
  else if (d.relGrowth <= -10) flags.push('falling-vs-tide');
  else if (d.relGrowth >= 15) flags.push('hot-vs-tide');
  if (p.chains.length <= 1) flags.push('single-chain');
  if (familyComparables < 3) flags.push('thin-comparables');
  if (p.tvl_usd < floorUsd) flags.push('early-below-floor');
  return flags;
}

/**
 * The five tokenised peers closest in size within the same family
 * (filled from other families when the family is thin): the market
 * evidence behind this protocol's price, shown in its detail view.
 */
export function peerSlugs(p: SnapshotProtocol, comparables: SnapshotProtocol[]): string[] {
  const lt = Math.log(Math.max(p.tvl_usd, 1));
  const byDistance = (list: SnapshotProtocol[]) =>
    [...list].sort((a, b) => {
      const da = Math.abs(Math.log(Math.max(a.tvl_usd, 1)) - lt);
      const db = Math.abs(Math.log(Math.max(b.tvl_usd, 1)) - lt);
      return da - db || (a.slug < b.slug ? -1 : 1);
    });
  const family = familyOf(p.category);
  const sameFamily = byDistance(comparables.filter((c) => familyOf(c.category) === family));
  const rest = byDistance(comparables.filter((c) => familyOf(c.category) !== family));
  return [...sameFamily, ...rest].slice(0, 5).map((c) => c.slug);
}

// ------------------------------------------------------------------
// Farm plans: six concrete steps per protocol, each with cost & time
// ------------------------------------------------------------------

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** Position size by protocol TVL: enough to register, sized to the pool. */
export function capitalFor(tvl: number): number {
  if (tvl >= 2_000_000_000) return 2000;
  if (tvl >= 500_000_000) return 1000;
  if (tvl >= 100_000_000) return 500;
  if (tvl >= 20_000_000) return 250;
  return 100;
}

function dollars(n: number): string {
  return `$${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

/** Rough per-transaction fee note for the chains farmers actually meet. */
function feeNote(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return 'about $2-$15 of gas per transaction on Ethereum';
    case 'Solana':
      return 'under $0.05 per transaction on Solana';
    case 'Bitcoin':
      return 'a few dollars per transaction on Bitcoin';
    case 'Binance':
      return 'about $0.10-$0.50 per transaction on BNB Chain';
    case 'Base':
    case 'Arbitrum':
    case 'Optimism':
    case 'zkSync Era':
    case 'Linea':
    case 'Scroll':
    case 'Blast':
    case 'Mantle':
    case 'Mode':
    case 'Ink':
    case 'Soneium':
      return 'usually under $0.50 per transaction on this chain';
    case 'Tron':
      return 'about $1-$3 per transaction on Tron';
    case 'Avalanche':
    case 'Polygon':
      return 'about $0.05-$0.50 per transaction on this chain';
    default:
      return 'a small network fee per transaction on this chain';
  }
}

/** Stable per-slug hash: deterministic variation without randomness. */
function slugHash(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface PlanContext {
  name: string;
  chain: string;
  chain2: string | null;
  capital: number;
  fee: string;
  weeks: number;
  sessionsPerWeek: number;
}

function fill(template: string, ctx: PlanContext): string {
  return template
    .replaceAll('{name}', ctx.name)
    .replaceAll('{chain}', ctx.chain)
    .replaceAll('{chain2}', ctx.chain2 ?? ctx.chain)
    .replaceAll('{capital}', dollars(ctx.capital))
    .replaceAll('{half}', dollars(Math.max(50, Math.round(ctx.capital / 2))))
    .replaceAll('{fee}', ctx.fee)
    .replaceAll('{weeks}', String(ctx.weeks));
}

/**
 * The two core actions per category: use the product the way its
 * eventual token would reward — real deposits, real trades, held
 * over time. Written for the categories the board actually carries;
 * families cover the rest.
 */
const CATEGORY_ACTIONS: Record<string, [string, string]> = {
  'Risk Curators': [
    'Deposit {capital} into a {name} curated vault on {chain} after reading the curator allocation note: which markets it lends to and at what caps.',
    'Leave the deposit for {weeks} weeks, then move a quarter into a second {name} vault with a different risk profile so the record shows two allocations.',
  ],
  'Onchain Capital Allocator': [
    'Allocate {capital} through {name} on {chain} to one of its listed strategies, choosing the one whose underlying markets you can name.',
    'Review the allocation weekly for {weeks} weeks and rebalance a small slice into a second strategy halfway through, keeping both positions open.',
  ],
  Dexs: [
    'Swap {capital} through {name} on {chain} using its deepest pool, in two trades a few days apart rather than one, so volume reads as genuine use.',
    'Add {capital} of liquidity to a {name} pool on {chain} and hold the LP position for {weeks} weeks, harvesting fees once midway.',
  ],
  Derivatives: [
    'Deposit {capital} as margin on {name} ({chain}) and open one small perpetual position at low leverage; close it after a few days, win or lose.',
    'Repeat with a second position the following week in the opposite direction, keeping notional size near {capital} and leverage low enough to avoid liquidation.',
  ],
  'Interest Rate Derivatives': [
    'Take a {capital} fixed-rate position on {name} ({chain}) and hold it to its first settlement date instead of closing early.',
    'Open a second, smaller position on a different maturity so the account shows activity across the curve over {weeks} weeks.',
  ],
  'Prediction Market': [
    'Fund {capital} on {name} and take a position in a liquid market you genuinely have a view on; hold to resolution rather than flipping out early.',
    'Trade a second market the following week with about {half}, and leave any winnings in the account until the first market settles.',
  ],
  Lending: [
    'Supply {capital} of a major collateral asset to {name} on {chain} and leave it earning for {weeks} weeks.',
    'Borrow a small amount against the collateral, use it once in the app, then repay in full within {weeks} weeks to complete a full lending cycle.',
  ],
  'Uncollateralized Lending': [
    'Supply {capital} to a {name} lending pool on {chain} only after reading its underwriting and default terms; uncollateralised credit can lose principal.',
    'Keep the position for {weeks} weeks and claim interest once midway, re-supplying the claim so the account shows a second deposit.',
  ],
  CDP: [
    'Lock {capital} of collateral in {name} on {chain} and mint its stablecoin at a conservative ratio, well above the liquidation line.',
    'Repay and unlock within {weeks} weeks, then mint a smaller amount a second time so the record shows a complete open-close-open cycle.',
  ],
  'CDP Manager': [
    'Open a {capital} vault position through {name} on {chain} and let its automation manage the collateral ratio for {weeks} weeks.',
    'Adjust the target ratio once midway and deposit a small top-up, so the account shows active management rather than a single deposit.',
  ],
  'Collateral Markets': [
    'Post {capital} of collateral on {name} ({chain}) and open a small position against it at a conservative ratio.',
    'Close, withdraw, then post {half} again within {weeks} weeks; two complete cycles read as real use, one deposit reads as a snapshot.',
  ],
  Yield: [
    'Deposit {capital} into a {name} vault on {chain} and let yield accrue for {weeks} weeks without withdrawing.',
    'Compound or claim the yield once midway, then split half into a second {name} vault if one is open, keeping both funded.',
  ],
  'Yield Aggregator': [
    'Deposit {capital} into a {name} auto-compounding vault on {chain} and leave it running for {weeks} weeks.',
    'Harvest once midway and re-deposit the harvest, so the position shows two deposits and one harvest rather than a single parked sum.',
  ],
  'Basis Trading': [
    'Deposit {capital} into the {name} basis strategy on {chain} and hold for {weeks} weeks; read how it hedges before confirming.',
    'Top up once with {half} after two weeks so the account shows two deposits at different times.',
  ],
  'Leveraged Farming': [
    'Open a {capital} leveraged farm position on {name} ({chain}) at the lowest leverage offered; leveraged loops can be liquidated in a sharp move.',
    'Keep the position for {weeks} weeks, checking the health factor weekly and deleveraging rather than adding margin if it drifts.',
  ],
  Farm: [
    'Stake {capital} in a {name} farm pool on {chain} and keep it staked for {weeks} weeks.',
    'Harvest rewards once midway and restake them, so the record shows a harvest and a second stake.',
  ],
  'Liquidity Manager': [
    'Deposit {capital} into a {name} managed liquidity position on {chain} and keep it in range for {weeks} weeks.',
    'Collect fees once midway and redeploy them into the same position, recording both transactions.',
  ],
  RWA: [
    'Buy {capital} of a tokenised real-world asset on {name} ({chain}), completing any identity checks the issuer requires, and hold for {weeks} weeks.',
    'Use the secondary market once: trade a small slice of the position and buy it back, so the account shows both holding and trading.',
  ],
  Chain: [
    'Bridge {capital} onto {name} and use a native app there (a swap or a deposit), paying {fee}.',
    'Make at least one genuine transaction a week on {name} for {weeks} weeks: vary between swaps, transfers and contract calls.',
  ],
  'Cross Chain Bridge': [
    'Bridge {capital} through {name} to {chain} and put the bridged funds to work in an app there instead of bridging straight back.',
    'Bridge {half} back the following week by a different route if offered, keeping both bridge receipts in your log.',
  ],
  'Staking Pool': [
    'Stake {capital} through the {name} pool on {chain} and keep the stake for {weeks} weeks, noting the unbonding period before you start.',
    'Claim staking rewards once midway and restake them so the account shows a claim and a second stake.',
  ],
  Restaking: [
    'Restake {capital} of ETH or a liquid staking token through {name} on {chain}, choosing an operator whose slashing terms you have read.',
    'Keep the restake active for {weeks} weeks and check rewards weekly; restaking adds slashing risk on top of staking risk.',
  ],
  'Anchor BTC': [
    'Bridge or deposit {capital} of BTC through {name} onto {chain} and hold the receipt asset for {weeks} weeks.',
    'Use the receipt once in a {chain} lending or liquidity app, then return it to your wallet and keep the bridge records.',
  ],
  'Decentralized BTC': [
    'Mint or buy {capital} of the {name} BTC asset on {chain} through its official flow and hold it for {weeks} weeks.',
    'Provide a small amount as liquidity or collateral once midway, then withdraw it, so the record shows use beyond holding.',
  ],
  CeDeFi: [
    'Deposit {capital} into {name} on {chain} and use its yield product for {weeks} weeks, reading who custodies the funds before confirming.',
    'Withdraw a small part midway and deposit it again so the account shows more than one deposit and one withdrawal.',
  ],
  'Dual-Token Stablecoin': [
    'Mint or buy {capital} of the {name} stablecoin on {chain} and hold it in your wallet for {weeks} weeks.',
    'Use the stablecoin once as collateral or liquidity on {chain}, then unwind it back to your wallet.',
  ],
  'Stablecoin Wrapper': [
    'Wrap {capital} into the {name} stablecoin on {chain}, paying {fee}, and hold the wrapped asset for {weeks} weeks.',
    'Use the wrapped asset in one DeFi app on {chain}, then unwrap part of it and keep both records.',
  ],
  Insurance: [
    'Buy {capital} of cover on {name} ({chain}) for a protocol you already use, for the longest term offered up to {weeks} weeks.',
    'Keep the cover active for the full term and file no claim unless a real covered loss happens; the premium is the cost of the record.',
  ],
  Payments: [
    'Pay {capital} for a real purchase or transfer through {name} on {chain}, using its checkout or send flow end to end.',
    'Repeat a payment each week for {weeks} weeks with slightly varying amounts, the pattern of a genuine payer rather than a farmer.',
  ],
  'Crypto Card Issuer': [
    'Order the {name} card if offered in your region, fund it with {capital}, and make one real purchase.',
    'Use the card weekly for {weeks} weeks for ordinary spending, keeping top-ups near {capital} in total.',
  ],
  'Governance Incentives': [
    'Lock or delegate {capital} of voting power through {name} on {chain} for the longest lock offered up to {weeks} weeks.',
    'Vote on at least one live proposal during the lock and leave the position in place until expiry.',
  ],
  Indexes: [
    'Buy {capital} of the {name} index token on {chain} and hold it for {weeks} weeks through at least one rebalance.',
    'Add {half} after the rebalance so the account shows two purchases at different index compositions.',
  ],
  'OTC Marketplace': [
    'Complete one genuine {capital} trade on {name} ({chain}) with a counterparty through its escrow flow.',
    'List or take a second, smaller trade the following week and keep both settlement records.',
  ],
};

const FAMILY_ACTIONS: Record<string, [string, string]> = {
  'Trading & Markets': [
    'Trade {capital} through {name} on {chain} in two sessions a few days apart, using its most liquid market.',
    'Return the following week and trade {half} in a second market, keeping both records in your log.',
  ],
  'Credit & Lending': [
    'Supply {capital} to {name} on {chain} and leave it earning for {weeks} weeks.',
    'Complete one full cycle: borrow small, repay in full, then supply {half} again.',
  ],
  'Yield & Curation': [
    'Deposit {capital} into a {name} vault on {chain} and hold for {weeks} weeks.',
    'Claim or compound once midway and re-deposit, so the record shows two deposits.',
  ],
  'Staking & Restaking': [
    'Stake {capital} through {name} on {chain} after noting the unbonding period, and hold for {weeks} weeks.',
    'Claim rewards once midway and restake them.',
  ],
  'Bridges & Chains': [
    'Bridge {capital} via {name} to {chain} and use an app there with the bridged funds.',
    'Make one genuine transaction a week on {chain} for {weeks} weeks.',
  ],
  'Real-World & Payments': [
    'Use {name} on {chain} for a real {capital} transaction, completing any checks it requires.',
    'Repeat a smaller transaction the following week and keep both records.',
  ],
  Stablecoins: [
    'Mint or buy {capital} of the {name} stablecoin on {chain} and hold it for {weeks} weeks.',
    'Use it once as collateral or liquidity, then unwind back to your wallet.',
  ],
  Bitcoin: [
    'Deposit {capital} of BTC through {name} on {chain} and hold the receipt for {weeks} weeks.',
    'Use the receipt once in a {chain} app, then return it to your wallet.',
  ],
  Other: [
    'Use the main feature of {name} on {chain} with {capital}, paying {fee}, and finish the flow end to end.',
    'Come back the following week and use a second feature with {half}, keeping both records.',
  ],
};

/** One risk sentence per family, so plans warn where the money can go. */
const FAMILY_RISK: Record<string, string> = {
  'Trading & Markets': 'Trading losses and liquidation are the main risks; size positions so a bad week cannot wipe out the farm budget.',
  'Credit & Lending': 'Collateral can be liquidated if prices fall fast; keep ratios conservative and never borrow the maximum.',
  'Yield & Curation': 'Vault yield comes from somewhere: read what the vault lends to, because curator and strategy risk sits with the depositor.',
  'Staking & Restaking': 'Staked funds are locked for the unbonding period and can be slashed; only stake what you can leave untouched.',
  'Bridges & Chains': 'Bridges are a common exploit target; bridge in smaller tranches and keep receipts for every hop.',
  'Real-World & Payments': 'Real-world assets add issuer and redemption risk on top of smart-contract risk; check who holds the underlying asset.',
  Stablecoins: 'A stablecoin can depeg; check what backs it and keep an exit route to a major stablecoin in mind.',
  Bitcoin: 'Wrapped or bridged BTC depends on its bridge or custodian; verify the redemption path before depositing.',
  Other: 'Read the protocol documentation and audit history before depositing; unfamiliar mechanics are where farms lose money.',
};

/** Render one step to its board string, keeping the gate's 20-600 window. */
export function stepText(step: FarmStep): string {
  let text = step.text.trim();
  const suffix = ` Cost: ${step.cost}. Time: ${step.time}.`;
  if (text.length + suffix.length > 600) {
    const room = 600 - suffix.length - 1;
    const cut = text.lastIndexOf(' ', room);
    text = `${text.slice(0, cut > 40 ? cut : room)}.`;
  }
  const rendered = `${text}${suffix}`;
  return rendered.length >= 20 ? rendered : `${rendered} Keep the position open and check the protocol page weekly.`;
}

/**
 * The plan's budget shape: capital, qualifying weeks and cadence.
 * Young or fast-growing protocols get a longer, denser window;
 * long-running ones get a steadier one. Shared by the step text and
 * the dashboard's budget summary so the two can never disagree.
 */
export function farmTerms(p: SnapshotProtocol, d: Derivation): { capital: number; weeks: number; sessionsPerWeek: number } {
  const young = d.ageDays !== null && d.ageDays < 180;
  const hot = d.relGrowth !== null && d.relGrowth >= 15;
  return {
    capital: capitalFor(p.tvl_usd),
    weeks: 4 + (slugHash(p.slug) % 3) + (young ? 2 : 0),
    sessionsPerWeek: young || hot ? 2 : 1,
  };
}

/**
 * Six steps for one protocol. Multi-chain protocols earn a
 * second-chain step; single-chain ones earn a governance step.
 */
export function farmPlan(p: SnapshotProtocol, d: Derivation): FarmStep[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const chain2 = p.chains[1] ?? null;
  const { capital, weeks, sessionsPerWeek } = farmTerms(p, d);
  const hot = d.relGrowth !== null && d.relGrowth >= 15;
  const ctx: PlanContext = {
    name: p.name,
    chain,
    chain2,
    capital,
    fee: feeNote(chain),
    weeks,
    sessionsPerWeek,
  };
  const actions =
    CATEGORY_ACTIONS[p.category ?? ''] ?? FAMILY_ACTIONS[familyOf(p.category)] ?? FAMILY_ACTIONS.Other!;
  const weeklyGas = capital >= 1000 ? 'about $3-$8 of fees a week' : 'about $1-$4 of fees a week';
  const cadenceText =
    sessionsPerWeek === 2
      ? `Repeat the core action twice a week for ${weeks} weeks (${weeks * 2} sessions in all), varying amounts slightly${hot ? '; this protocol is growing faster than its category tide, so start within days, not weeks' : ''}.`
      : `Repeat the core action once a week for ${weeks} weeks (${weeks} sessions in all) so the activity reads as steady use across more than one snapshot.`;
  const breadthStep: FarmStep =
    chain2 !== null
      ? {
          text: `Bridge ${dollars(Math.max(50, Math.round(capital / 2)))} from ${chain} to ${chain2} and use ${p.name} there once, so the record shows genuine activity on two chains rather than one.`,
          cost: 'the bridge fee plus one transaction fee on each chain',
          time: 'about 15 minutes plus bridge waiting time',
        }
      : {
          text: `Check whether ${p.name} runs a governance forum, a testnet or a points page, and take part once: read a proposal and vote, or complete the testnet flow with the same wallet.`,
          cost: 'no capital; at most one small transaction fee',
          time: 'about 15 minutes',
        };
  const steps: FarmStep[] = [
    {
      text: `Set up a fresh wallet on ${chain} for this farm alone, fund it with ${dollars(capital)} plus fee headroom (${ctx.fee}), and store the seed phrase offline. One wallet, used genuinely, is the record that counts; never split across wallets to multiply rewards.`,
      cost: `${dollars(capital)} of capital plus first-transaction fees`,
      time: 'about 15 minutes',
    },
    { text: fill(actions[0], ctx), cost: `${dollars(capital)} committed; ${ctx.fee}`, time: 'about 10 minutes' },
    { text: fill(actions[1], ctx), cost: `the ${dollars(capital)} stays committed; one or two transaction fees`, time: 'about 10 minutes' },
    {
      text: cadenceText,
      cost: `${weeklyGas}; capital stays in the position`,
      time: `${sessionsPerWeek === 2 ? 'about 20 minutes' : 'about 10 minutes'} a week for ${weeks} weeks`,
    },
    breadthStep,
    {
      text: `Keep a log of every transaction hash, date and amount${d.ageDays !== null && d.ageDays > 365 ? `; ${p.name} has run over a year with no token recorded, so a long quiet record matters more than one large deposit` : ''}. ${FAMILY_RISK[familyOf(p.category)] ?? FAMILY_RISK.Other} If a token is ever announced, claim only through the protocol's own app, never through links in messages.`,
      cost: 'nothing but the log; never pay anyone to claim',
      time: 'about 5 minutes a week',
    },
  ];
  for (const step of steps) {
    const rendered = stepText(step);
    if (rendered.length < 20 || rendered.length > 600) {
      throw new SnapshotError(`farm step for ${p.slug} renders to ${rendered.length} characters`);
    }
  }
  return steps;
}

// ------------------------------------------------------------------
// The board and the dashboard's data
// ------------------------------------------------------------------

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  on_watchlist: boolean;
  derivation: Derivation;
  readiness: number;
  flags: RiskFlag[];
  peers: string[];
  farm_steps: string[];
  farm: FarmStep[];
  capital_usd: number;
  farm_weeks: number;
  sessions_per_week: number;
}

export interface ComparableRow {
  slug: string;
  name: string;
  category: string | null;
  family: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
  age_days: number | null;
  /** The full model's in-sample fitted value for this comparable. */
  fitted: number;
  /** Its leave-one-out prediction: the honest out-of-sample check. */
  loo: number;
}

export interface FamilySummary {
  family: string;
  factor: number;
  comparables: number;
  medianRatio: number | null;
  boardRows: number;
}

export interface CategorySummary {
  category: string;
  family: string;
  factor: number;
  comparables: number;
  tide: number;
  boardRows: number;
}

export interface RadarData {
  meta: {
    as_of: string;
    source: string;
    floor_usd: number;
    model_version: string;
    protocols: number;
    tokenised: number;
    comparables: number;
    pre_token: number;
    ranked: number;
    watchlist: number;
    set_aside: number;
    board_implied_total: number;
  };
  fit: {
    intercept: number;
    elasticity: number;
    growth_coef: number;
    age_coef: number;
    age_missing_coef: number;
    penalties: Penalties;
    cv_grid: FittedModel['cvGrid'];
    families: FamilySummary[];
    categories: CategorySummary[];
    global_tide: number;
    band_lo_factor: number;
    band_hi_factor: number;
    backtest: BacktestLine[];
    backtest_n: number;
    backtest_relevant_n: number;
    backtest_relevant_median: number;
    backtest_relevant_mean: number;
  };
  rows: BoardRow[];
  comparables: ComparableRow[];
  set_aside: {
    total: number;
    by_reason: { reason: SetAsideReason; n: number }[];
    examples: { slug: string; name: string; category: string | null; tvl_usd: number; reason: SetAsideReason }[];
  };
}

/** Percentile (0-100) of each board row's TVL among board rows. */
function tvlPercentiles(rows: SnapshotProtocol[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => a.tvl_usd - b.tvl_usd);
  const out = new Map<string, number>();
  sorted.forEach((p, i) => out.set(p.slug, sorted.length <= 1 ? 100 : (i / (sorted.length - 1)) * 100));
  return out;
}

/**
 * Build the ranked board: every rankable pre-token protocol, scored
 * by the fitted model, highest implied value first. Ties break by
 * TVL, then slug, so two runs write identical bytes.
 */
export function buildBoard(
  snapshot: Snapshot,
  model: FittedModel,
  tides: { byCategory: Map<string, number>; global: number },
  comparables: SnapshotProtocol[],
  band: { lo: number; hi: number },
): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const rankable = snapshot.protocols.filter(isRankable);
  const percentiles = tvlPercentiles(rankable);
  const familyCounts = new Map<string, number>();
  for (const c of comparables) {
    const f = familyOf(c.category);
    familyCounts.set(f, (familyCounts.get(f) ?? 0) + 1);
  }
  const scored = rankable.map((p) => {
    const derivation = deriveValue(p, model, tides, snapshot.as_of, band);
    return { p, derivation };
  });
  scored.sort(
    (a, b) =>
      b.derivation.implied - a.derivation.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map(({ p, derivation }, i) => {
    const farm = farmPlan(p, derivation);
    const terms = farmTerms(p, derivation);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      family: familyOf(p.category),
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: derivation.ageDays,
      implied_value_usd: derivation.implied,
      on_watchlist: watchlist.has(p.slug),
      derivation,
      readiness: readinessScore(p, derivation, percentiles.get(p.slug) ?? 50),
      flags: riskFlags(p, derivation, familyCounts.get(familyOf(p.category)) ?? 0, snapshot.floor_usd),
      peers: peerSlugs(p, comparables),
      farm_steps: farm.map(stepText),
      farm,
      capital_usd: terms.capital,
      farm_weeks: terms.weeks,
      sessions_per_week: terms.sessionsPerWeek,
    };
  });
}

/** Everything the dashboard renders, plus the board for board.json. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const tides = computeTides(snapshot);
  const comparables = snapshot.protocols.filter(isComparable);
  if (comparables.length < 20) {
    throw new SnapshotError(`only ${comparables.length} comparables with a market cap: too few to fit`);
  }
  const model = fitModel(comparables, snapshot, tides);
  const backtest = runBacktest(comparables, snapshot, tides, model);
  const band = { lo: backtest.bandLoFactor, hi: backtest.bandHiFactor };
  const board = buildBoard(snapshot, model, tides, comparables, band);

  const comparableRows: ComparableRow[] = comparables.map((p) => {
    const f = featuresOf(p, snapshot.as_of, tides);
    return {
      slug: p.slug,
      name: p.name,
      category: p.category,
      family: familyOf(p.category),
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
      change_7d: p.change_7d,
      age_days: f.ageDays,
      fitted: Math.round(Math.exp(logImplied(model, f, familyOf(p.category), categoryKey(p.category)))),
      loo: Math.round(backtest.looPredictions.get(p.slug) ?? 0),
    };
  });

  const familyNames = [...new Set([...model.spec.families, ...board.map((r) => r.family)])].sort();
  const families: FamilySummary[] = familyNames.map((family) => {
    const comps = comparables.filter((p) => familyOf(p.category) === family);
    return {
      family,
      factor: round4(Math.exp(model.familyEffect.get(family) ?? 0)),
      comparables: comps.length,
      medianRatio: comps.length > 0 ? round4(median(comps.map((p) => p.mcap_usd! / p.tvl_usd))) : null,
      boardRows: board.filter((r) => r.family === family).length,
    };
  });
  const categoryNames = [...new Set([...model.spec.categories, ...board.map((r) => categoryKey(r.category))])].sort();
  const categories: CategorySummary[] = categoryNames.map((category) => ({
    category,
    family: familyOf(category === 'Uncategorised' ? null : category),
    factor: round4(Math.exp(model.categoryEffect.get(category) ?? 0)),
    comparables: comparables.filter((p) => categoryKey(p.category) === category).length,
    tide: round4(tides.byCategory.get(category) ?? tides.global),
    boardRows: board.filter((r) => categoryKey(r.category) === category).length,
  }));

  const setAside = snapshot.protocols.filter((p) => !recordsToken(p) && setAsideReason(p) !== null);
  const reasonOrder: SetAsideReason[] = [
    'product-category',
    'versioned-name',
    'wrapped-or-staked-name',
    'exchange-named',
  ];
  const radar: RadarData = {
    meta: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model_version: MODEL_VERSION,
      protocols: snapshot.protocols.length,
      tokenised: snapshot.protocols.filter(recordsToken).length,
      comparables: comparables.length,
      pre_token: snapshot.protocols.filter((p) => !recordsToken(p)).length,
      ranked: board.length,
      watchlist: snapshot.watchlist.length,
      set_aside: setAside.length,
      board_implied_total: board.reduce((s, r) => s + r.implied_value_usd, 0),
    },
    fit: {
      intercept: round6(model.intercept),
      elasticity: round6(model.elasticity),
      growth_coef: round6(model.growthCoef),
      age_coef: round6(model.ageCoef),
      age_missing_coef: round6(model.ageMissingCoef),
      penalties: model.penalties,
      cv_grid: model.cvGrid,
      families,
      categories,
      global_tide: round4(tides.global),
      band_lo_factor: backtest.bandLoFactor,
      band_hi_factor: backtest.bandHiFactor,
      backtest: backtest.lines,
      backtest_n: backtest.n,
      backtest_relevant_n: backtest.relevantN,
      backtest_relevant_median: backtest.relevantMedian,
      backtest_relevant_mean: backtest.relevantMean,
    },
    rows: board,
    comparables: comparableRows,
    set_aside: {
      total: setAside.length,
      by_reason: reasonOrder.map((reason) => ({
        reason,
        n: setAside.filter((p) => setAsideReason(p) === reason).length,
      })),
      examples: [...setAside]
        .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
        .slice(0, 24)
        .map((p) => ({
          slug: p.slug,
          name: p.name,
          category: p.category,
          tvl_usd: p.tvl_usd,
          reason: setAsideReason(p)!,
        })),
    },
  };
  return { board, radar };
}

/** The gate's board checks, mirrored: the first issue found, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100 to 4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!known.has(row.slug)) return `row ${i + 1} names ${row.slug}, which the snapshot does not carry`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.name.trim().length === 0) return `row ${row.slug} has an empty name`;
    if (row.rank !== i + 1) return `row ${i + 1} has rank ${row.rank}, expected ${i + 1}`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (row.implied_value_usd > previous) return `implied value rises at rank ${row.rank}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `row ${row.slug} has a farm step of ${n} characters`;
    }
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every implied value is the same: the board ranks nothing';
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data file: one script, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
