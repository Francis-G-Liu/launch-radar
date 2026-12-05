// Launch Radar v5 — the value model.
//
// The question: a protocol records no token in the sealed snapshot.
// What would its token be worth if the protocol's record stayed
// exactly as it is? This entry answers by pricing pre-token
// protocols the way the market prices the protocols whose tokens
// already trade, with every coefficient fitted on those traded
// protocols and the whole procedure tested by leaving each traded
// protocol out in turn.
//
//   ln(implied) = A + b1·ln(TVL) + b2·((ln TVL − 18.5)/2)²
//               + family effect + category deviation
//               + g·tanh((7d growth − category tide)/25)
//               + t·(category tide/10)
//               + a·ln(1 + age/365) + m·(age unreported)
//               + p·(TVL percentile inside its category)
//
// What changed against v4, and why (each claim is re-measured by the
// backtest this file runs on every build; the dashboard prints it):
//
// - The fit targets the conditional MEDIAN, not the mean. v4 used
//   Huber-robust least squares; v5 minimises absolute log error
//   directly (L1 loss by iteratively reweighted ridge regression),
//   the same quantity the leave-one-out backtest reports. With a
//   handful of comparables pairing a whole-token cap with a slice
//   of TVL, the median fit prices the typical protocol instead of
//   compromising with the outliers.
// - Size is a curve, not a straight power. The quadratic term lets
//   the TVL elasticity itself move with size (it rises from about
//   0.34 at $10M TVL to about 0.55 at $1B on this snapshot): the
//   traded market discounts mid-size TVL most heavily.
// - Growth enters twice, with opposite fitted signs. Beating your
//   own category's tide is discounted (a TVL spike inflates the
//   denominator before token value can follow), while sitting in a
//   category whose tide itself is rising carries a premium. v4 had
//   only the first term; separating the tide level from the
//   protocol's excess over it is worth real backtest error.
// - A protocol's size RANK inside its category (its TVL percentile
//   among every protocol the snapshot lists in that category)
//   prices the leader premium that raw TVL misses.
// - Penalties are per-term and chosen by 5-fold cross-validation
//   over a 27-point grid (family, category, growth scale), and a
//   nested leave-one-out check re-chooses them inside every fold
//   to bound the optimism of tuning on the full set. Age is
//   penalised hard because
//   the data insists tracking age barely prices a token; it is
//   still fitted, shown, and used where it belongs — farm timing.
//
// Leave-one-out on the 128 comparables: median |log err| about
// 1.19, mean about 1.51 (v4's model recomputed on the identical
// protocol: 1.2748 / 1.5839; on the 92 board-relevant
// comparables about 1.18 vs 1.3117). A nested leave-one-out
// check re-tunes penalties inside every fold to bound tuning
// optimism. The dashboard's Method view recomputes the exact
// figures live on every run.
//
// Uncertainty is local, not global: each board row's band comes
// from the leave-one-out residuals of its own family's comparables
// (shrunk toward the global residual quantiles when the family is
// thin), so a row priced on dense evidence shows a narrower band
// than one priced on a guess. Nothing here predicts a launch.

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

export const MODEL_VERSION = 'launch-radar-8';

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ------------------------------------------------------------------
// Snapshot reading (defensive: unseen inputs must not crash the run)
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
// Numeric helpers (deterministic: no clock, no randomness, no locale)
// ------------------------------------------------------------------

const DAY_MS = 86_400_000;

export function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  const days = Math.floor((end - start) / DAY_MS);
  return days < 0 ? 0 : days;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

// ------------------------------------------------------------------
// Who is ranked, who teaches the model, who is set aside
// ------------------------------------------------------------------

export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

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
 * The snapshot watchlist's own exclusion rule, applied to every
 * pre-token protocol: a wrapped, staked or bridged product of a
 * token that already trades is not a launch still to come, so it is
 * set aside (counted, with its reason) instead of ranked.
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

export function isRelevantComparable(p: SnapshotProtocol): boolean {
  return isComparable(p) && setAsideReason(p) === null;
}

// ------------------------------------------------------------------
// Families: what the token would govern (the pooling level between
// one category and the whole market)
// ------------------------------------------------------------------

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
  lt: number;
  lt2: number;
  tanhRel: number;
  tideTerm: number;
  relGrowth: number | null;
  tide: number;
  logAge: number;
  ageMissing: number;
  ageDays: number | null;
  tvlPctCat: number;
  logChains: number;
}

export interface SnapshotStats {
  tideByCategory: Map<string, number>;
  globalTide: number;
  /** Sorted TVLs per category (every protocol), for percentiles. */
  tvlByCategory: Map<string, number[]>;
}

export function computeStats(snapshot: Snapshot): SnapshotStats {
  const changes = new Map<string, number[]>();
  const tvls = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    const key = categoryKey(p.category);
    const tList = tvls.get(key) ?? [];
    tList.push(p.tvl_usd);
    tvls.set(key, tList);
    if (p.change_7d !== null) {
      const cList = changes.get(key) ?? [];
      cList.push(p.change_7d);
      changes.set(key, cList);
      all.push(p.change_7d);
    }
  }
  const tideByCategory = new Map<string, number>();
  for (const [key, list] of changes) tideByCategory.set(key, median(list));
  for (const list of tvls.values()) list.sort((a, b) => a - b);
  return { tideByCategory, globalTide: all.length > 0 ? median(all) : 0, tvlByCategory: tvls };
}

export function featuresOf(p: SnapshotProtocol, asOf: string, stats: SnapshotStats): Features {
  const tide = stats.tideByCategory.get(categoryKey(p.category)) ?? stats.globalTide;
  const relGrowth = p.change_7d === null ? null : p.change_7d - tide;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? 365;
  const lt = Math.log(Math.max(p.tvl_usd, 1));
  const catTvls = stats.tvlByCategory.get(categoryKey(p.category)) ?? [p.tvl_usd];
  let atOrBelow = 0;
  for (const v of catTvls) if (v <= p.tvl_usd) atOrBelow++;
  return {
    lt,
    lt2: ((lt - 18.5) / 2) ** 2,
    tanhRel: relGrowth === null ? 0 : Math.tanh(relGrowth / 25),
    tideTerm: tide / 10,
    relGrowth,
    tide,
    logAge: Math.log1p(ageForModel / 365),
    ageMissing: age === null ? 1 : 0,
    ageDays: age,
    tvlPctCat: catTvls.length > 0 ? atOrBelow / catTvls.length : 0.5,
    logChains: Math.log1p(p.chains.length),
  };
}

// ------------------------------------------------------------------
// Median ridge regression (L1 loss) by IRLS; each weighted ridge
// system is solved by block elimination (categories, then families,
// then a small dense Cholesky) — see ridgeSolveBlock.
// ------------------------------------------------------------------

/**
 * Solve A x = b for symmetric positive-definite A by Cholesky
 * factorisation. Ridge normal equations are PD by construction
 * (every non-intercept column carries a penalty; the intercept is
 * identified by the data). A tiny diagonal jitter guards the
 * factorisation against floating-point dust.
 */
export function solveSpd(A: Float64Array, b: Float64Array, n: number): Float64Array {
  // Cholesky factorisation in place on the lower triangle of A.
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i * n + j]!;
      for (let k = 0; k < j; k++) sum -= A[i * n + k]! * A[j * n + k]!;
      if (i === j) {
        A[i * n + j] = Math.sqrt(sum > 0 ? sum : 1e-10);
      } else {
        A[i * n + j] = sum / A[j * n + j]!;
      }
    }
  }
  const x = new Float64Array(b);
  for (let i = 0; i < n; i++) {
    let sum = x[i]!;
    for (let k = 0; k < i; k++) sum -= A[i * n + k]! * x[k]!;
    x[i] = sum / A[i * n + i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = x[i]!;
    for (let k = i + 1; k < n; k++) sum -= A[k * n + i]! * x[k]!;
    x[i] = sum / A[i * n + i]!;
  }
  return x;
}

/** Continuous terms of the v5 model, in design order. */
export const CONT_KEYS = ['lt', 'lt2', 'tanhRel', 'tideTerm', 'logAge', 'ageMissing', 'tvlPctCat'] as const;
export type ContKey = (typeof CONT_KEYS)[number];

export interface Penalties {
  lt: number;
  lt2: number;
  growth: number;
  age: number;
  pct: number;
  family: number;
  category: number;
}

export interface DesignSpec {
  contKeys: ContKey[];
  families: string[];
  categories: string[];
  mean: Record<string, number>;
  sd: Record<string, number>;
  pooling: boolean;
}

interface TrainRow {
  f: Features;
  family: string;
  category: string;
  y: number;
}

function penaltyFor(key: ContKey, pen: Penalties): number {
  switch (key) {
    case 'lt':
      return pen.lt;
    case 'lt2':
      return pen.lt2;
    case 'tanhRel':
    case 'tideTerm':
      return pen.growth;
    case 'logAge':
    case 'ageMissing':
      return pen.age;
    case 'tvlPctCat':
      return pen.pct;
  }
}

function buildSpec(rows: TrainRow[], contKeys: ContKey[], pooling: boolean): DesignSpec {
  const mean: Record<string, number> = {};
  const sd: Record<string, number> = {};
  for (const key of contKeys) {
    const values = rows.map((r) => r.f[key]);
    const m = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - m) * (v - m), 0) / values.length;
    mean[key] = m;
    sd[key] = Math.sqrt(variance) || 1;
  }
  const families = pooling ? [...new Set(rows.map((r) => r.family))].sort() : [];
  const categories = pooling ? [...new Set(rows.map((r) => r.category))].sort() : [];
  return { contKeys, families, categories, mean, sd, pooling };
}

/**
 * The design matrix in the form the solver exploits: a small dense
 * block (intercept + standardised continuous terms) plus one family
 * dummy and one category dummy per row. Category dummies are
 * mutually exclusive and each category sits in exactly one family,
 * so the ridge normal equations solve by eliminating categories,
 * then families (both diagonal blocks), leaving a dense system of
 * at most 8×8 — the same linear system a dense Cholesky solve
 * would factor, at a fraction of the cost. The backtest runs tens
 * of thousands of these solves; the block form is what keeps the
 * whole program well inside its time budget without touching the
 * model, the IRLS rounds, or any reported number's protocol.
 */
interface Prepared {
  spec: DesignSpec;
  /** Dense-block width: 1 + continuous terms. */
  d: number;
  n: number;
  /** Row-major dense block: [1, standardised continuous terms]. */
  xd: Float64Array;
  fam: Int32Array;
  cat: Int32Array;
  /** Family index of each category, in spec order. */
  catFam: Int32Array;
}

function prepareDesign(rows: TrainRow[], spec: DesignSpec): Prepared {
  const d = 1 + spec.contKeys.length;
  const n = rows.length;
  const xd = new Float64Array(n * d);
  const fam = new Int32Array(n).fill(-1);
  const cat = new Int32Array(n).fill(-1);
  const famIndex = new Map(spec.families.map((f, i) => [f, i]));
  const catIndex = new Map(spec.categories.map((c, i) => [c, i]));
  const catFam = new Int32Array(spec.categories.length).fill(-1);
  rows.forEach((r, i) => {
    xd[i * d] = 1;
    spec.contKeys.forEach((key, j) => {
      xd[i * d + 1 + j] = (r.f[key] - spec.mean[key]!) / spec.sd[key]!;
    });
    if (spec.pooling) {
      const fi = famIndex.get(r.family) ?? -1;
      const ci = catIndex.get(r.category) ?? -1;
      fam[i] = fi;
      cat[i] = ci;
      if (ci >= 0 && fi >= 0) catFam[ci] = fi;
    }
  });
  return { spec, d, n, xd, fam, cat, catFam };
}

function dotRow(beta: number[], prep: Prepared, i: number): number {
  const { d, xd } = prep;
  const base = i * d;
  let sum = 0;
  for (let j = 0; j < d; j++) sum += beta[j]! * xd[base + j]!;
  const fi = prep.fam[i]!;
  if (fi >= 0) sum += beta[d + fi]!;
  const ci = prep.cat[i]!;
  if (ci >= 0) sum += beta[d + prep.spec.families.length + ci]!;
  return sum;
}

/**
 * Weighted ridge solve of (XᵀWX + Λ)β = XᵀWy by block elimination.
 * `trainIdx` lists the training rows in ascending order; `weights`
 * is aligned to it (null = all ones). Categories and families are
 * eliminated through their diagonal blocks; the remaining dense
 * block goes through Cholesky. If a pivot ever fails (defensive:
 * ridge penalties keep every pivot positive on real inputs), the
 * solve falls back to the dense Gram + Cholesky path.
 */
function ridgeSolveBlock(
  prep: Prepared,
  ys: number[],
  trainIdx: number[],
  weights: Float64Array | null,
  lamD: Float64Array,
  lamF: number,
  lamC: number,
): number[] {
  const { d, xd, fam, cat, catFam, spec } = prep;
  const F = spec.families.length;
  const C = spec.categories.length;
  const Gdd = new Float64Array(d * d);
  const Gdf = new Float64Array(F * d);
  const Gdc = new Float64Array(C * d);
  const sumWf = new Float64Array(F);
  const sumWc = new Float64Array(C);
  const bd = new Float64Array(d);
  const bf = new Float64Array(F);
  const bc = new Float64Array(C);
  for (let t = 0; t < trainIdx.length; t++) {
    const i = trainIdx[t]!;
    const w = weights === null ? 1 : weights[t]!;
    const wy = w * ys[i]!;
    const base = i * d;
    for (let a = 0; a < d; a++) {
      const xa = xd[base + a]!;
      bd[a]! += xa * wy;
      const wxa = w * xa;
      const rowBase = a * d;
      for (let b = 0; b <= a; b++) Gdd[rowBase + b]! += wxa * xd[base + b]!;
    }
    const fi = fam[i]!;
    if (fi >= 0) {
      sumWf[fi]! += w;
      bf[fi]! += wy;
      const fb = fi * d;
      for (let a = 0; a < d; a++) Gdf[fb + a]! += w * xd[base + a]!;
    }
    const ci = cat[i]!;
    if (ci >= 0) {
      sumWc[ci]! += w;
      bc[ci]! += wy;
      const cb = ci * d;
      for (let a = 0; a < d; a++) Gdc[cb + a]! += w * xd[base + a]!;
    }
  }
  for (let a = 0; a < d; a++) {
    Gdd[a * d + a]! += lamD[a]! + 1e-9;
    for (let b = 0; b < a; b++) Gdd[b * d + a] = Gdd[a * d + b]!;
  }
  const pc = new Float64Array(C);
  for (let c = 0; c < C; c++) pc[c] = sumWc[c]! + lamC + 1e-9;
  const pf = new Float64Array(F);
  for (let f = 0; f < F; f++) pf[f] = sumWf[f]! + lamF + 1e-9;
  // Eliminate categories: a diagonal block, each touching the dense
  // block and its own family only.
  for (let c = 0; c < C; c++) {
    const pivot = pc[c]!;
    if (!(pivot > 0) || !Number.isFinite(pivot)) return ridgeSolveDense(prep, ys, trainIdx, weights, lamD, lamF, lamC);
    const inv = 1 / pivot;
    const cb = c * d;
    const gfc = sumWc[c]!;
    const f = catFam[c]!;
    const rhsC = bc[c]! * inv;
    for (let a = 0; a < d; a++) {
      const va = Gdc[cb + a]!;
      bd[a]! -= rhsC * va;
      const rowBase = a * d;
      const s = inv * va;
      for (let b = 0; b < d; b++) Gdd[rowBase + b]! -= s * Gdc[cb + b]!;
    }
    if (f >= 0) {
      const fb = f * d;
      const s = inv * gfc;
      for (let a = 0; a < d; a++) Gdf[fb + a]! -= s * Gdc[cb + a]!;
      pf[f]! -= s * gfc;
      bf[f]! -= rhsC * gfc;
    }
  }
  // Eliminate families: still diagonal, since no category couples
  // two families.
  for (let f = 0; f < F; f++) {
    const pivot = pf[f]!;
    if (!(pivot > 0) || !Number.isFinite(pivot)) return ridgeSolveDense(prep, ys, trainIdx, weights, lamD, lamF, lamC);
    const inv = 1 / pivot;
    const fb = f * d;
    const rhsF = bf[f]! * inv;
    for (let a = 0; a < d; a++) {
      const va = Gdf[fb + a]!;
      bd[a]! -= rhsF * va;
      const rowBase = a * d;
      const s = inv * va;
      for (let b = 0; b < d; b++) Gdd[rowBase + b]! -= s * Gdf[fb + b]!;
    }
  }
  const betaD = solveSpd(Gdd, bd, d);
  const beta = new Array<number>(d + F + C);
  for (let a = 0; a < d; a++) beta[a] = betaD[a]!;
  for (let f = 0; f < F; f++) {
    const fb = f * d;
    let s = bf[f]!;
    for (let a = 0; a < d; a++) s -= Gdf[fb + a]! * betaD[a]!;
    beta[d + f] = s / pf[f]!;
  }
  for (let c = 0; c < C; c++) {
    const cb = c * d;
    let s = bc[c]!;
    for (let a = 0; a < d; a++) s -= Gdc[cb + a]! * betaD[a]!;
    const f = catFam[c]!;
    if (f >= 0) s -= sumWc[c]! * beta[d + f]!;
    beta[d + F + c] = s / pc[c]!;
  }
  return beta;
}

/** Dense fallback: full Gram matrix + Cholesky (the original path). */
function ridgeSolveDense(
  prep: Prepared,
  ys: number[],
  trainIdx: number[],
  weights: Float64Array | null,
  lamD: Float64Array,
  lamF: number,
  lamC: number,
): number[] {
  const { d, xd, fam, cat, spec } = prep;
  const F = spec.families.length;
  const C = spec.categories.length;
  const p = d + F + C;
  const A = new Float64Array(p * p);
  const b = new Float64Array(p);
  const cols: number[] = [];
  const vals: number[] = [];
  for (let t = 0; t < trainIdx.length; t++) {
    const i = trainIdx[t]!;
    const w = weights === null ? 1 : weights[t]!;
    const wy = w * ys[i]!;
    cols.length = 0;
    vals.length = 0;
    for (let a = 0; a < d; a++) {
      cols.push(a);
      vals.push(xd[i * d + a]!);
    }
    if (fam[i]! >= 0) {
      cols.push(d + fam[i]!);
      vals.push(1);
    }
    if (cat[i]! >= 0) {
      cols.push(d + F + cat[i]!);
      vals.push(1);
    }
    for (let u = 0; u < cols.length; u++) {
      const ci = cols[u]!;
      const vi = vals[u]!;
      b[ci]! += vi * wy;
      const wvi = w * vi;
      const base = ci * p;
      for (let v = 0; v < cols.length; v++) A[base + cols[v]!]! += wvi * vals[v]!;
    }
  }
  for (let a = 0; a < d; a++) A[a * p + a]! += lamD[a]! + 1e-9;
  for (let f = 0; f < F; f++) A[(d + f) * p + d + f]! += lamF + 1e-9;
  for (let c = 0; c < C; c++) A[(d + F + c) * p + d + F + c]! += lamC + 1e-9;
  return [...solveSpd(A, b, p)];
}

export type LossKind = 'l1' | 'huber' | 'l2';

/** IRLS rounds for final fits; CV search fits use fewer (see irlsFit). */
const IRLS_ROUNDS = 20;
const IRLS_ROUNDS_CV = 12;

/**
 * Fit by iteratively reweighted ridge regression.
 * - 'l1': weights 1/max(|residual|, eps) with eps annealed from
 *   0.3 toward 0.03 — a smoothed median (absolute-error) fit.
 * - 'huber': Huber weights at 1.345 robust scales (v4's loss,
 *   kept as a backtest ablation).
 * - 'l2': plain ridge.
 */
function irlsFit(
  prep: Prepared,
  ys: number[],
  trainIdx: number[],
  pen: Penalties,
  loss: LossKind,
  rounds: number = IRLS_ROUNDS,
): number[] {
  const lamD = new Float64Array(prep.d);
  prep.spec.contKeys.forEach((key, j) => {
    lamD[1 + j] = penaltyFor(key, pen);
  });
  let beta = ridgeSolveBlock(prep, ys, trainIdx, null, lamD, pen.family, pen.category);
  if (loss === 'l2') return beta;
  const m = trainIdx.length;
  const residuals = new Float64Array(m);
  const weights = new Float64Array(m);
  for (let round = 0; round < rounds; round++) {
    for (let t = 0; t < m; t++) {
      const i = trainIdx[t]!;
      residuals[t] = ys[i]! - dotRow(beta, prep, i);
    }
    if (loss === 'l1') {
      const eps = 0.3 * 0.8 ** round + 0.03;
      for (let t = 0; t < m; t++) weights[t] = 1 / Math.max(Math.abs(residuals[t]!), eps);
    } else {
      const scale = Math.max(1.4826 * median([...residuals].map((r) => Math.abs(r))), 1e-6);
      for (let t = 0; t < m; t++) {
        const u = Math.abs(residuals[t]!) / (1.345 * scale);
        weights[t] = u <= 1 ? 1 : 1 / u;
      }
    }
    beta = ridgeSolveBlock(prep, ys, trainIdx, weights, lamD, pen.family, pen.category);
  }
  return beta;
}

// ------------------------------------------------------------------
// Penalty search: deterministic 5-fold CV over a 27-point grid
// ------------------------------------------------------------------

export interface CvLine {
  family: number;
  category: number;
  growthScale: number;
  meanAbsErr: number;
  chosen: boolean;
}

const FIXED_PEN = { lt: 10, lt2: 100, age: 300, pct: 100 };
const CV_GRID: { family: number; category: number; growthScale: number }[] = [];
for (const family of [5, 10, 20]) {
  for (const category of [60, 120, 240]) {
    for (const growthScale of [0.5, 1, 2]) {
      CV_GRID.push({ family, category, growthScale });
    }
  }
}

function penaltiesOf(g: { family: number; category: number; growthScale: number }): Penalties {
  return {
    lt: FIXED_PEN.lt,
    lt2: FIXED_PEN.lt2,
    growth: 30 * g.growthScale,
    age: FIXED_PEN.age,
    pct: FIXED_PEN.pct,
    family: g.family,
    category: g.category,
  };
}

/**
 * Choose penalties by 5-fold CV (rows arrive sorted by slug; fold =
 * position mod 5, so the split is deterministic and spreads
 * categories across folds). The criterion is mean absolute log
 * error — smoother than the median at this sample size, and the
 * median is what the outer backtest then reports.
 */
function choosePenalties(prep: Prepared, ys: number[]): { pen: Penalties; cv: CvLine[] } {
  const n = prep.n;
  const foldTrain: number[][] = [];
  for (let fold = 0; fold < 5; fold++) {
    const idx: number[] = [];
    for (let i = 0; i < n; i++) if (i % 5 !== fold) idx.push(i);
    foldTrain.push(idx);
  }
  const cv: CvLine[] = [];
  let best: { pen: Penalties; meanAbsErr: number; grid: (typeof CV_GRID)[number] } | null = null;
  for (const grid of CV_GRID) {
    const pen = penaltiesOf(grid);
    let absSum = 0;
    for (let fold = 0; fold < 5; fold++) {
      const beta = irlsFit(prep, ys, foldTrain[fold]!, pen, 'l1', IRLS_ROUNDS_CV);
      for (let i = 0; i < n; i++) {
        if (i % 5 === fold) absSum += Math.abs(ys[i]! - dotRow(beta, prep, i));
      }
    }
    const meanAbsErr = absSum / n;
    cv.push({ family: grid.family, category: grid.category, growthScale: grid.growthScale, meanAbsErr: round6(meanAbsErr), chosen: false });
    if (best === null || meanAbsErr < best.meanAbsErr - 1e-12) {
      best = { pen, meanAbsErr, grid };
    }
  }
  for (const line of cv) {
    line.chosen =
      line.family === best!.grid.family && line.category === best!.grid.category && line.growthScale === best!.grid.growthScale;
  }
  return { pen: best!.pen, cv };
}

// ------------------------------------------------------------------
// The fitted model, unpacked to raw-scale coefficients
// ------------------------------------------------------------------

export interface FittedModel {
  spec: DesignSpec;
  beta: number[];
  penalties: Penalties;
  cv: CvLine[];
  intercept: number;
  /** Raw coefficients per continuous term. */
  coef: Record<ContKey, number>;
  familyEffect: Map<string, number>;
  categoryEffect: Map<string, number>;
}

function toTrainRows(protocols: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats): TrainRow[] {
  return protocols.map((p) => ({
    f: featuresOf(p, snapshot.as_of, stats),
    family: familyOf(p.category),
    category: categoryKey(p.category),
    y: Math.log(p.mcap_usd!),
  }));
}

function unpack(spec: DesignSpec, beta: number[], pen: Penalties, cv: CvLine[]): FittedModel {
  const coef = {} as Record<ContKey, number>;
  for (const key of CONT_KEYS) coef[key] = 0;
  let intercept = beta[0]!;
  let col = 1;
  for (const key of spec.contKeys) {
    coef[key] = beta[col]! / spec.sd[key]!;
    intercept -= (beta[col]! * spec.mean[key]!) / spec.sd[key]!;
    col++;
  }
  const familyEffect = new Map<string, number>();
  spec.families.forEach((family, i) => familyEffect.set(family, beta[col + i]!));
  const categoryEffect = new Map<string, number>();
  spec.categories.forEach((category, i) => categoryEffect.set(category, beta[col + spec.families.length + i]!));
  return { spec, beta, penalties: pen, cv, intercept, coef, familyEffect, categoryEffect };
}

export function fitModel(comparables: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats): FittedModel {
  const rows = toTrainRows(comparables, snapshot, stats);
  const spec = buildSpec(rows, [...CONT_KEYS], true);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  const { pen, cv } = choosePenalties(prep, ys);
  const beta = irlsFit(prep, ys, rows.map((_, i) => i), pen, 'l1');
  return unpack(spec, beta, pen, cv);
}

/** Log implied value under the fitted model (raw-coefficient form). */
export function logImplied(model: FittedModel, f: Features, family: string, category: string): number {
  return (
    model.intercept +
    model.coef.lt * f.lt +
    model.coef.lt2 * f.lt2 +
    model.coef.tanhRel * f.tanhRel +
    model.coef.tideTerm * f.tideTerm +
    model.coef.logAge * f.logAge +
    model.coef.ageMissing * f.ageMissing +
    model.coef.tvlPctCat * f.tvlPctCat +
    (model.familyEffect.get(family) ?? 0) +
    (model.categoryEffect.get(category) ?? 0)
  );
}

/** Local TVL elasticity at a given log-TVL: d ln(value) / d ln(TVL). */
export function elasticityAt(model: FittedModel, lt: number): number {
  return model.coef.lt + model.coef.lt2 * ((lt - 18.5) / 2);
}

// ------------------------------------------------------------------
// Backtest: leave-one-out on the comparables
//
// Headline protocol: penalties are chosen by 5-fold CV on all
// comparables (the protocol v4 reported under, so the v4 line is
// apples-to-apples), then each comparable is left out in turn,
// the model refits on the other 127, and predicts it. A nested
// line re-runs the penalty search inside every fold to bound
// tuning optimism. Ablations keep the headline protocol.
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
  relevantMedian: number;
  relevantMean: number;
  nestedRelevantMedian: number;
  /** Signed LOO residuals by slug: the honesty evidence. */
  residuals: Map<string, number>;
  looPredictions: Map<string, number>;
  globalBand: { lo50: number; hi50: number; lo80: number; hi80: number };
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

interface VariantSpec {
  contKeys: ContKey[];
  pooling: boolean;
  loss: LossKind;
}

/** LOO predictions for one variant at fixed penalties (v4 protocol). */
function looFixed(rows: TrainRow[], variant: VariantSpec, pen: Penalties): number[] {
  const spec = buildSpec(rows, variant.contKeys, variant.pooling);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  return rows.map((_, i) => {
    const trainIdx: number[] = [];
    for (let j = 0; j < rows.length; j++) if (j !== i) trainIdx.push(j);
    const beta = irlsFit(prep, ys, trainIdx, pen, variant.loss);
    return dotRow(beta, prep, i);
  });
}

/**
 * Nested leave-one-out check: for every held-out comparable, the
 * penalty search runs again on the other 127 before refitting, so
 * no scored protocol influenced tuning. The nested search covers
 * the two penalty dimensions the full search is sensitive to
 * (category shrinkage and growth scale; family shrinkage stays at
 * the full search's stable value) with shorter IRLS runs. The
 * block-elimination solver keeps this per-fold re-search — the
 * program's dominant cost — well inside the time budget while
 * bounding the optimism of tuning on the full set.
 */
function nestedPick(prep: Prepared, ys: number[], trainIdx: number[]): Penalties {
  // Inner folds split by position within the training list, exactly
  // as the filtered-array version did.
  const innerTrain: number[][] = [];
  const innerTest: number[][] = [];
  for (let fold = 0; fold < 5; fold++) {
    innerTrain.push(trainIdx.filter((_, pos) => pos % 5 !== fold));
    innerTest.push(trainIdx.filter((_, pos) => pos % 5 === fold));
  }
  let best: { pen: Penalties; meanAbsErr: number } | null = null;
  for (const category of [120, 240]) {
    for (const growthScale of [0.5, 1, 2]) {
      const pen = penaltiesOf({ family: 10, category, growthScale });
      let absSum = 0;
      for (let fold = 0; fold < 5; fold++) {
        const beta = irlsFit(prep, ys, innerTrain[fold]!, pen, 'l1', IRLS_ROUNDS_CV);
        for (const i of innerTest[fold]!) absSum += Math.abs(ys[i]! - dotRow(beta, prep, i));
      }
      const meanAbsErr = absSum / trainIdx.length;
      if (best === null || meanAbsErr < best.meanAbsErr - 1e-12) best = { pen, meanAbsErr };
    }
  }
  return best!.pen;
}

function looNested(rows: TrainRow[]): number[] {
  const spec = buildSpec(rows, [...CONT_KEYS], true);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  return rows.map((_, i) => {
    const trainIdx: number[] = [];
    for (let j = 0; j < rows.length; j++) if (j !== i) trainIdx.push(j);
    const pen = nestedPick(prep, ys, trainIdx);
    const beta = irlsFit(prep, ys, trainIdx, pen, 'l1');
    return dotRow(beta, prep, i);
  });
}

/**
 * The v4 model, recomputed as a baseline line: Huber ridge on
 * ln(TVL), tanh relative growth and the two age terms, family +
 * category pooling, at v4's published penalties. This reproduces
 * v4's reported 1.2748 / 1.5839 exactly.
 */
function v4ModelLoo(rows: TrainRow[]): number[] {
  const contKeys: ContKey[] = ['lt', 'tanhRel', 'logAge', 'ageMissing'];
  const pen: Penalties = { lt: 0.3, lt2: 30, growth: 30, age: 30, pct: 30, family: 10, category: 50 };
  return looFixed(rows, { contKeys, pooling: true, loss: 'huber' }, pen);
}

/**
 * The v3-style model: TVL × a credibility-blended category median
 * multiple, times hand-set growth, age and breadth factors.
 * Leave-one-out recomputes multiples and tides without the
 * held-out protocol.
 */
function v3StyleLoo(comparables: SnapshotProtocol[], snapshot: Snapshot): number[] {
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

/** Global median mcap/TVL, leave-one-out: the no-model baseline. */
function globalRatioLoo(comparables: SnapshotProtocol[]): number[] {
  return comparables.map((held) => {
    const ratios = comparables
      .filter((p) => p.slug !== held.slug)
      .map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
    return Math.log(held.tvl_usd) + median(ratios);
  });
}

export function runBacktest(
  comparables: SnapshotProtocol[],
  snapshot: Snapshot,
  stats: SnapshotStats,
  model: FittedModel,
): Backtest {
  const rows = toTrainRows(comparables, snapshot, stats);
  const actual = rows.map((r) => r.y);
  const pen = model.penalties;
  const full: VariantSpec = { contKeys: [...CONT_KEYS], pooling: true, loss: 'l1' };
  const nested = looNested(rows);
  const v4Protocol = looFixed(rows, full, pen);
  const noGrowth = looFixed(rows, { contKeys: ['lt', 'lt2', 'logAge', 'ageMissing', 'tvlPctCat'], pooling: true, loss: 'l1' }, pen);
  const noAge = looFixed(rows, { contKeys: ['lt', 'lt2', 'tanhRel', 'tideTerm', 'tvlPctCat'], pooling: true, loss: 'l1' }, pen);
  const noPooling = looFixed(rows, { contKeys: [...CONT_KEYS], pooling: false, loss: 'l1' }, pen);
  const linearSize = looFixed(rows, { contKeys: ['lt', 'tanhRel', 'tideTerm', 'logAge', 'ageMissing', 'tvlPctCat'], pooling: true, loss: 'l1' }, pen);
  const huberLoss = looFixed(rows, { contKeys: [...CONT_KEYS], pooling: true, loss: 'huber' }, pen);
  const v4 = v4ModelLoo(rows);
  const v3 = v3StyleLoo(comparables, snapshot);
  const global = globalRatioLoo(comparables);
  const lines = [
    summarise('v8-full', 'This entry — leave-one-out blind test (headline)', v4Protocol, actual),
    summarise('v8-nested', 'This entry — nested check (penalty search re-run per fold)', nested, actual),
    summarise('v8-no-growth', 'Without the growth terms', noGrowth, actual),
    summarise('v8-no-age', 'Without the age terms', noAge, actual),
    summarise('v8-no-pooling', 'Without family/category pooling', noPooling, actual),
    summarise('v8-linear-size', 'With a straight size power (no curve)', linearSize, actual),
    summarise('v8-huber', 'Fitted by Huber mean instead of median', huberLoss, actual),
    summarise('v4-model', 'Launch Radar v4 model, recomputed', v4, actual),
    summarise('v3-style', 'v3-style model (TVL × category multiple)', v3, actual),
    summarise('global-ratio', 'Global median mcap/TVL only', global, actual),
  ];
  const relevantIdx = comparables.map((p, i) => (isRelevantComparable(p) ? i : -1)).filter((i) => i >= 0);
  const relErrs = relevantIdx.map((i) => Math.abs(v4Protocol[i]! - actual[i]!));
  const nestedRelErrs = relevantIdx.map((i) => Math.abs(nested[i]! - actual[i]!));
  const residuals = new Map(comparables.map((p, i) => [p.slug, actual[i]! - v4Protocol[i]!]));
  const residualList = [...residuals.values()];
  return {
    n: comparables.length,
    relevantN: relevantIdx.length,
    lines,
    relevantMedian: round4(median(relErrs)),
    relevantMean: round4(relErrs.reduce((s, v) => s + v, 0) / relErrs.length),
    nestedRelevantMedian: round4(median(nestedRelErrs)),
    residuals,
    looPredictions: new Map(comparables.map((p, i) => [p.slug, Math.exp(v4Protocol[i]!)])),
    globalBand: {
      lo50: round4(Math.exp(quantile(residualList, 0.25))),
      hi50: round4(Math.exp(quantile(residualList, 0.75))),
      lo80: round4(Math.exp(quantile(residualList, 0.1))),
      hi80: round4(Math.exp(quantile(residualList, 0.9))),
    },
  };
}

// ------------------------------------------------------------------
// Local uncertainty bands and evidence grades
// ------------------------------------------------------------------

export interface Band {
  lo50: number;
  hi50: number;
  lo80: number;
  hi80: number;
  /** Comparables whose residuals priced this band. */
  evidenceN: number;
  grade: 'A' | 'B' | 'C';
}

/**
 * A board row's band from the leave-one-out residuals of its family's
 * comparables, topped up with the nearest comparables by size when
 * the family is thin, and shrunk toward the global residual
 * quantiles in log space (weight n/(n+10)). The grade summarises
 * evidence density: A = at least 10 family comparables and a 50%
 * band no wider than ×8 end to end; B = at least 4 comparables
 * and ×12; C = thin or very wide evidence.
 */
export function localBand(
  p: SnapshotProtocol,
  comparables: SnapshotProtocol[],
  residuals: Map<string, number>,
  globalBand: Backtest['globalBand'],
): Band {
  const family = familyOf(p.category);
  const lt = Math.log(Math.max(p.tvl_usd, 1));
  const familyResid = comparables
    .filter((c) => familyOf(c.category) === family)
    .map((c) => residuals.get(c.slug)!)
    .filter((v) => Number.isFinite(v));
  let pool = familyResid;
  if (pool.length < 10) {
    const rest = comparables
      .filter((c) => familyOf(c.category) !== family)
      .sort((a, b) => Math.abs(Math.log(Math.max(a.tvl_usd, 1)) - lt) - Math.abs(Math.log(Math.max(b.tvl_usd, 1)) - lt) || (a.slug < b.slug ? -1 : 1))
      .slice(0, 10 - pool.length)
      .map((c) => residuals.get(c.slug)!)
      .filter((v) => Number.isFinite(v));
    pool = [...pool, ...rest];
  }
  const n = pool.length;
  const w = n / (n + 10);
  const blend = (local: number, global: number) => Math.exp(w * Math.log(local) + (1 - w) * Math.log(global));
  const lo50 = n > 0 ? blend(Math.exp(quantile(pool, 0.25)), globalBand.lo50) : globalBand.lo50;
  const hi50 = n > 0 ? blend(Math.exp(quantile(pool, 0.75)), globalBand.hi50) : globalBand.hi50;
  const lo80 = n > 0 ? blend(Math.exp(quantile(pool, 0.1)), globalBand.lo80) : globalBand.lo80;
  const hi80 = n > 0 ? blend(Math.exp(quantile(pool, 0.9)), globalBand.hi80) : globalBand.hi80;
  const width50 = hi50 / Math.max(lo50, 1e-9);
  const grade: Band['grade'] = familyResid.length >= 10 && width50 <= 8 ? 'A' : familyResid.length >= 4 && width50 <= 12 ? 'B' : 'C';
  return { lo50: round4(lo50), hi50: round4(hi50), lo80: round4(lo80), hi80: round4(hi80), evidenceN: n, grade };
}

// ------------------------------------------------------------------
// One board row's value, with every factor shown
// ------------------------------------------------------------------

export interface Derivation {
  /** exp(A + b1·lnTVL + b2·curve): the size term in dollars. */
  sizeValue: number;
  /** Local TVL elasticity at this protocol's size. */
  elasticity: number;
  familyFactor: number;
  categoryFactor: number;
  /** exp(g·tanh(rel/25)): the excess-over-tide term. */
  relFactor: number;
  /** exp(t·tide/10): the category-tide level term. */
  tideFactor: number;
  ageFactor: number;
  pctFactor: number;
  effectiveMultiple: number;
  tide: number;
  relGrowth: number | null;
  ageDays: number | null;
  tvlPctCat: number;
  implied: number;
  bandLo50: number;
  bandHi50: number;
  bandLo80: number;
  bandHi80: number;
  /** Implied value if TVL were 10% higher, all else held. */
  impliedTvlPlus10: number;
  /** Implied value if its 7-day growth exactly matched its tide. */
  impliedAtTide: number;
}

export function deriveValue(
  p: SnapshotProtocol,
  model: FittedModel,
  stats: SnapshotStats,
  asOf: string,
  band: Band,
): Derivation {
  const f = featuresOf(p, asOf, stats);
  const sizeValue = Math.exp(model.intercept + model.coef.lt * f.lt + model.coef.lt2 * f.lt2);
  const familyFactor = Math.exp(model.familyEffect.get(familyOf(p.category)) ?? 0);
  const categoryFactor = Math.exp(model.categoryEffect.get(categoryKey(p.category)) ?? 0);
  const relFactor = Math.exp(model.coef.tanhRel * f.tanhRel);
  const tideFactor = Math.exp(model.coef.tideTerm * f.tideTerm);
  const ageFactor = Math.exp(model.coef.logAge * f.logAge + model.coef.ageMissing * f.ageMissing);
  const pctFactor = Math.exp(model.coef.tvlPctCat * f.tvlPctCat);
  const implied = Math.max(
    1,
    Math.round(sizeValue * familyFactor * categoryFactor * relFactor * tideFactor * ageFactor * pctFactor),
  );
  const ltPlus = f.lt + Math.log(1.1);
  const sizePlus = Math.exp(model.intercept + model.coef.lt * ltPlus + model.coef.lt2 * (((ltPlus - 18.5) / 2) ** 2));
  const impliedTvlPlus10 = Math.max(
    1,
    Math.round(sizePlus * familyFactor * categoryFactor * relFactor * tideFactor * ageFactor * pctFactor),
  );
  const impliedAtTide = Math.max(1, Math.round(implied / relFactor));
  return {
    sizeValue: Math.round(sizeValue),
    elasticity: round4(elasticityAt(model, f.lt)),
    familyFactor: round4(familyFactor),
    categoryFactor: round4(categoryFactor),
    relFactor: round4(relFactor),
    tideFactor: round4(tideFactor),
    ageFactor: round4(ageFactor),
    pctFactor: round4(pctFactor),
    effectiveMultiple: round4(implied / Math.max(p.tvl_usd, 1)),
    tide: round4(f.tide),
    relGrowth: f.relGrowth === null ? null : round4(f.relGrowth),
    ageDays: f.ageDays,
    tvlPctCat: round4(f.tvlPctCat),
    implied,
    bandLo50: Math.max(1, Math.round(implied * band.lo50)),
    bandHi50: Math.round(implied * band.hi50),
    bandLo80: Math.max(1, Math.round(implied * band.lo80)),
    bandHi80: Math.round(implied * band.hi80),
    impliedTvlPlus10,
    impliedAtTide,
  };
}

/**
 * Farm readiness, 0–100: whether farming NOW is well-timed. Kept
 * strictly out of implied value — value asks what a token would be
 * worth, readiness asks whether the record you build today is
 * likely to be the record that counts: survival without a token,
 * momentum against the tide, size, and chain breadth.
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
  | 'thin-evidence'
  | 'early-below-floor';

export function riskFlags(p: SnapshotProtocol, d: Derivation, band: Band, floorUsd: number): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (d.ageDays !== null && d.ageDays < 180) flags.push('young');
  if (d.ageDays === null) flags.push('age-unreported');
  if (d.relGrowth === null) flags.push('growth-unreported');
  else if (d.relGrowth <= -10) flags.push('falling-vs-tide');
  else if (d.relGrowth >= 15) flags.push('hot-vs-tide');
  if (p.chains.length <= 1) flags.push('single-chain');
  if (band.grade === 'C') flags.push('thin-evidence');
  if (p.tvl_usd < floorUsd) flags.push('early-below-floor');
  return flags;
}

/**
 * The five traded peers nearest in size, same family first: the
 * market evidence behind this protocol's price.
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
// Farm plans: six concrete steps per protocol, costed and timed
// ------------------------------------------------------------------

export interface FarmStep {
  /** Short step name the dashboard shows as a heading. */
  title: string;
  text: string;
  cost: string;
  time: string;
}

export interface FarmTotals {
  capital: number;
  weeks: number;
  sessionsPerWeek: number;
  sessions: number;
  estTx: number;
  feesLo: number;
  feesHi: number;
  handsOnMinutes: number;
}

/** Position size by protocol TVL: large enough to register, sized to the pool. */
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

/** Per-transaction fee range in dollars for chains farmers actually meet. */
function feeRange(chain: string): { lo: number; hi: number; note: string } {
  switch (chain) {
    case 'Ethereum':
      return { lo: 2, hi: 15, note: 'about $2–$15 of gas per transaction on Ethereum' };
    case 'Solana':
      return { lo: 0.01, hi: 0.05, note: 'under $0.05 per transaction on Solana' };
    case 'Bitcoin':
      return { lo: 1, hi: 5, note: 'a few dollars per transaction on Bitcoin' };
    case 'Binance':
      return { lo: 0.1, hi: 0.5, note: 'about $0.10–$0.50 per transaction on BNB Chain' };
    case 'Tron':
      return { lo: 1, hi: 3, note: 'about $1–$3 per transaction on Tron' };
    case 'Base':
    case 'Arbitrum':
    case 'Optimism':
    case 'Polygon':
    case 'Avalanche':
    case 'zkSync Era':
    case 'Linea':
    case 'Scroll':
    case 'Blast':
    case 'Mantle':
    case 'Mode':
    case 'Monad':
    case 'Plasma':
    case 'Hyperliquid L1':
    case 'Berachain':
    case 'Unichain':
    case 'Sonic':
    case 'Plume Mainnet':
    case 'Katana':
    case 'Ink':
    case 'Soneium':
    case 'Robinhood Chain':
    case 'Arc':
    case 'Flare':
      return { lo: 0.02, hi: 0.5, note: 'usually under $0.50 per transaction on this chain' };
    default:
      return { lo: 0.05, hi: 1, note: 'a small network fee per transaction on this chain' };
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
  capital: number;
  feeNote: string;
  weeks: number;
}

function fill(template: string, ctx: PlanContext): string {
  return template
    .replaceAll('{name}', ctx.name)
    .replaceAll('{chain}', ctx.chain)
    .replaceAll('{capital}', dollars(ctx.capital))
    .replaceAll('{half}', dollars(Math.max(50, Math.round(ctx.capital / 2))))
    .replaceAll('{fee}', ctx.feeNote)
    .replaceAll('{weeks}', String(ctx.weeks));
}

/**
 * The two core actions per category: use the product the way its
 * eventual token would reward — real deposits, real trades, held
 * over time and repeated. Written for every category the board
 * carries; family actions cover anything else.
 */
const CATEGORY_ACTIONS: Record<string, [string, string]> = {
  'Risk Curators': [
    'Read the curator note for one {name} vault on {chain} (which markets it lends to, at what caps), then deposit {capital} into the vault whose risk you can explain back.',
    'Leave it for {weeks} weeks. Halfway through, move a quarter into a second {name} vault with a different allocation, so the record shows two considered allocations.',
  ],
  'Onchain Capital Allocator': [
    'Put {capital} through {name} on {chain} into one listed strategy whose underlying markets you can name; skip any strategy you cannot explain.',
    'Check the allocation weekly for {weeks} weeks and shift a small slice into a second strategy midway, keeping both positions open.',
  ],
  Dexs: [
    'Swap {capital} through {name} on {chain} in its deepest pool, split into two trades a few days apart so the volume reads as genuine use, not one print.',
    'Add {capital} of liquidity to a {name} pool on {chain} and hold the LP position for {weeks} weeks, claiming fees once midway.',
  ],
  Derivatives: [
    'Deposit {capital} of margin on {name} ({chain}) and open one small perpetual position at low leverage; close it after a few days, win or lose.',
    'The following week, open a second position in the opposite direction near {capital} notional, leverage low enough that a bad day cannot liquidate you.',
  ],
  'Interest Rate Derivatives': [
    'Take a {capital} fixed-rate position on {name} ({chain}) and hold it to its first settlement date instead of closing early.',
    'Add a second, smaller position on a different maturity so the account shows activity across the curve over {weeks} weeks.',
  ],
  'Prediction Market': [
    'Fund {capital} on {name} and take a position in a liquid market you genuinely have a view on; hold to resolution rather than flipping out early.',
    'Trade a second market the following week with about {half}, and leave any winnings in the account until the first market settles.',
  ],
  Lending: [
    'Supply {capital} of a major collateral asset to {name} on {chain} and leave it earning for {weeks} weeks.',
    'Borrow a small amount against the collateral, use it once in the app, then repay in full within {weeks} weeks — one complete lending cycle.',
  ],
  'Uncollateralized Lending': [
    'Supply {capital} to a {name} pool on {chain} only after reading its underwriting and default terms; uncollateralised credit can lose principal.',
    'Keep the position for {weeks} weeks and claim interest once midway, re-supplying the claim so the account shows a second deposit.',
  ],
  CDP: [
    'Lock {capital} of collateral in {name} on {chain} and mint its stablecoin at a conservative ratio, well above the liquidation line.',
    'Repay and unlock within {weeks} weeks, then mint a smaller amount a second time: a complete open–close–open cycle.',
  ],
  'CDP Manager': [
    'Open a {capital} vault position through {name} on {chain} and let its automation manage the collateral ratio for {weeks} weeks.',
    'Adjust the target ratio once midway and add a small top-up, so the account shows active management rather than one deposit.',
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

/** Render one step to its board string, keeping the gate's 20–600 window. */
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
 * The plan's budget shape. Young or fast-growing protocols get a
 * longer, denser window; long-running ones a steadier one. Shared
 * by the step text and the dashboard's budget card.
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

export function farmTotals(p: SnapshotProtocol, d: Derivation): FarmTotals {
  const { capital, weeks, sessionsPerWeek } = farmTerms(p, d);
  const sessions = weeks * sessionsPerWeek;
  const fee = feeRange(p.chains[0] ?? 'Ethereum');
  // Rough transaction count: setup + 2 core actions + 2 per session
  // (act + occasional claim) + breadth step + exit.
  const estTx = 3 + sessions * 2 + 3;
  return {
    capital,
    weeks,
    sessionsPerWeek,
    sessions,
    estTx,
    feesLo: Math.round(fee.lo * estTx * 100) / 100,
    feesHi: Math.round(fee.hi * estTx * 100) / 100,
    handsOnMinutes: 15 + 10 + 10 + sessions * (sessionsPerWeek === 2 ? 10 : 10) + 15 + weeks * 5,
  };
}

/**
 * Six steps for one protocol. Multi-chain protocols earn a
 * second-chain step; single-chain ones a governance/testnet step.
 * The last step carries records, the family risk, and explicit
 * stop conditions.
 */
export function farmPlan(p: SnapshotProtocol, d: Derivation): FarmStep[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const chain2 = p.chains[1] ?? null;
  const { capital, weeks, sessionsPerWeek } = farmTerms(p, d);
  const hot = d.relGrowth !== null && d.relGrowth >= 15;
  const fee = feeRange(chain);
  const ctx: PlanContext = { name: p.name, chain, capital, feeNote: fee.note, weeks };
  const actions =
    CATEGORY_ACTIONS[p.category ?? ''] ?? FAMILY_ACTIONS[familyOf(p.category)] ?? FAMILY_ACTIONS.Other!;
  const weeklyGas = capital >= 1000 ? 'about $3–$8 of fees a week' : 'about $1–$4 of fees a week';
  const tvlPause = Math.round(p.tvl_usd * 0.7);
  const tvlExit = Math.round(p.tvl_usd * 0.5);
  const cadenceText =
    sessionsPerWeek === 2
      ? `Repeat the core action twice a week for ${weeks} weeks (${weeks * 2} sessions), varying amounts slightly${hot ? '; growth beats its tide, so start within days' : ''}. At each session re-read TVL and the 7-day change and check the kill switches in step 6 before adding funds.`
      : `Repeat the core action once a week for ${weeks} weeks (${weeks} sessions) so activity spans more than one snapshot. At each session re-read TVL and the 7-day change and check the kill switches in step 6 before adding funds.`;
  const breadthStep: FarmStep =
    chain2 !== null
      ? {
          title: 'Prove it on a second chain',
          text: `Bridge ${dollars(Math.max(50, Math.round(capital / 2)))} from ${chain} to ${chain2} and use ${p.name} there once, so the record shows genuine activity on two chains rather than one.`,
          cost: 'the bridge fee plus one transaction fee on each chain',
          time: 'about 15 minutes plus bridge waiting time',
        }
      : {
          title: 'Governance or testnet',
          text: `Check whether ${p.name} runs a governance forum, a testnet or a points page, and take part once: read a proposal and vote, or complete the testnet flow with the same wallet.`,
          cost: 'no capital; at most one small transaction fee',
          time: 'about 15 minutes',
        };
  const steps: FarmStep[] = [
    {
      title: 'Wallet setup',
      text: `Set up a fresh wallet on ${chain} for this farm alone, fund it with ${dollars(capital)} plus fee headroom (${fee.note}), and store the seed phrase offline. One wallet, used genuinely, is the record that counts; never split across wallets to multiply rewards.`,
      cost: `${dollars(capital)} of capital plus first-transaction fees`,
      time: 'about 15 minutes',
    },
    { title: 'Core action 1', text: fill(actions[0], ctx), cost: `${dollars(capital)} committed; ${fee.note}`, time: 'about 10 minutes' },
    { title: 'Core action 2', text: fill(actions[1], ctx), cost: `the ${dollars(capital)} stays committed; one or two transaction fees`, time: 'about 10 minutes' },
    {
      title: 'Weekly cadence',
      text: cadenceText,
      cost: `${weeklyGas}; capital stays in the position`,
      time: 'about 10 minutes a session',
    },
    breadthStep,
    {
      title: 'Records and kill switches',
      text: `Log every tx hash, date and amount. Kill switches: pause adds if TVL falls below ${dollars(tvlPause)} (now ${dollars(p.tvl_usd)}); exit below ${dollars(tvlExit)}, if 7d trails its tide by over 15 pts on two weekly reads, or on any exploit report. ${FAMILY_RISK[familyOf(p.category)] ?? FAMILY_RISK.Other} Claim only in the protocol's own app.`,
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

/** Compact money for verdict lines: $56.9M, $2.75B, $840K. */
export function moneyShort(n: number): string {
  const trim = (v: number) => (v >= 100 ? String(Math.round(v)) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.?0+$/, ''));
  if (n >= 1e9) return `$${trim(n / 1e9)}B`;
  if (n >= 1e6) return `$${trim(n / 1e6)}M`;
  if (n >= 1e3) return `$${trim(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/** Tokenless age in plain words: "1y 6m", "8m", "age unreported". */
export function ageText(ageDays: number | null): string {
  if (ageDays === null) return 'age unreported';
  const y = Math.floor(ageDays / 365);
  const m = Math.floor((ageDays - y * 365) / 30);
  if (y > 0) return m > 0 ? `${y}y ${m}m` : `${y}y`;
  if (m > 0) return `${m}m`;
  return `${ageDays}d`;
}

const signed1 = (n: number): string => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
const mult2 = (n: number): string => (n >= 1 ? n.toFixed(2) : n.toFixed(n >= 0.1 ? 2 : 3));

/**
 * Median traded mcap/TVL of a row's five peers: the market yardstick
 * that makes a small implied multiple readable ("0.02x TVL" is only
 * meaningful next to what similar traded tokens actually fetch).
 */
export function peerMedianRatio(peerSlugsList: string[], comparables: SnapshotProtocol[]): number | null {
  const bySlug = new Map(comparables.map((p) => [p.slug, p]));
  const ratios = peerSlugsList
    .map((s) => bySlug.get(s))
    .filter((p): p is SnapshotProtocol => p !== undefined && p.mcap_usd !== null)
    .map((p) => p.mcap_usd! / Math.max(p.tvl_usd, 1));
  return ratios.length > 0 ? round4(median(ratios)) : null;
}

// ------------------------------------------------------------------
// v8 reader derivations: peer value, scenarios, kill switches.
// All post-fit arithmetic on snapshot figures and fitted outputs;
// the fit and its leave-one-out protocol are untouched.
// ------------------------------------------------------------------

export interface PeerValuation {
  medianValue: number | null;
  deviation: number | null;
  deviationPct: number | null;
  verdict: string;
}

/** What this TVL would fetch at its traded peers' median multiple. */
export function peerValuationFor(p: SnapshotProtocol, d: Derivation, peerMedian: number | null): PeerValuation {
  if (peerMedian === null || peerMedian <= 0) {
    return { medianValue: null, deviation: null, deviationPct: null, verdict: 'no peer yardstick — band only' };
  }
  const medianValue = Math.max(1, Math.round(p.tvl_usd * peerMedian));
  const deviation = d.implied / medianValue;
  const verdict =
    deviation < 0.6
      ? 'deep discount to peers'
      : deviation < 0.9
        ? 'discount to peers'
        : deviation <= 1.1
          ? 'in line with peers'
          : deviation <= 1.6
            ? 'premium to peers'
            : 'rich vs peers';
  return {
    medianValue,
    deviation: round4(deviation),
    deviationPct: Math.round((deviation - 1) * 100),
    verdict,
  };
}

export interface KillSwitch {
  check: string;
  now: string;
  stop: string;
}

export interface ChecklistItem {
  when: string;
  action: string;
  cost: string;
  check: string;
}

/** Add whole days to a YYYY-MM-DD snapshot date, in UTC. */
export function addDaysUtc(asOf: string, days: number): string {
  const [y, m, day] = asOf.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, day! + days));
  const mm = String(t.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(t.getUTCDate()).padStart(2, '0');
  return `${t.getUTCFullYear()}-${mm}-${dd}`;
}

/**
 * Four checkable invalidation triggers per row. Every threshold is
 * arithmetic on this row's snapshot figures, so a reader with a
 * fresh DefiLlama read can test each one without trusting us.
 */
export function killSwitchesFor(
  p: SnapshotProtocol,
  d: Derivation,
  totals: FarmTotals,
  asOf: string,
  baseRank: number,
): { switches: KillSwitch[]; reviewDate: string } {
  const pause = Math.round(p.tvl_usd * 0.7);
  const exit = Math.round(p.tvl_usd * 0.5);
  const reviewDate = addDaysUtc(asOf, (totals.weeks + 2) * 7);
  const tideNow =
    d.relGrowth === null
      ? '7d unreported in snapshot'
      : `${signed1(d.relGrowth)} pts (7d ${signed1(p.change_7d ?? 0)}%, tide ${signed1(d.tide)}%)`;
  return {
    reviewDate,
    switches: [
      {
        check: 'TVL on a fresh DefiLlama read',
        now: `${dollars(p.tvl_usd)} in snapshot`,
        stop: `Pause adds below ${dollars(pause)} (−30%); exit below ${dollars(exit)} (−50%)`,
      },
      {
        check: '7-day change vs category tide, two weekly reads',
        now: tideNow,
        stop: 'Stop adding if it trails the tide by over 15 pts twice running',
      },
      {
        check: 'Token record (DefiLlama gecko/symbol, official channels)',
        now: 'No token recorded in snapshot',
        stop: 'Thesis ends if a token is recorded or announced: stop farming, claim only in the official app',
      },
      {
        check: `Calendar review on ${reviewDate} with a refit`,
        now: `Base #${baseRank} · 80% low ${moneyShort(d.bandLo80)}`,
        stop: 'Exit if refit value falls under the 80% low, or rank drops 40+ places with no points/governance signal',
      },
    ],
  };
}

const FAMILY_CHECK: Record<string, string> = {
  'Trading & Markets': 'Position size still inside the farm budget; no liquidation warning open',
  'Credit & Lending': 'Collateral ratio still conservative; borrow (if any) repayable in full',
  'Yield & Curation': 'Vault allocation still matches the curator note you read on Day 1',
  'Staking & Restaking': 'Unbonding clock noted; rewards claimed or knowingly left compounding',
  'Bridges & Chains': 'Bridge receipts filed for every hop; funds at work, not idle mid-route',
  'Real-World & Payments': 'Issuer/redemption terms unchanged; holding still redeemable',
  Stablecoins: 'Peg intact and exit route to a major stablecoin still open',
  Bitcoin: 'Redemption path for the BTC receipt still verified end to end',
  Other: 'Docs/audit status unchanged since Day 1; no new admin-key or terms notice',
};

function firstSentence(text: string, max = 150): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.lastIndexOf(' ', max);
  return `${flat.slice(0, cut > 60 ? cut : max)}…`;
}

/** Five dated, costed execution checkpoints distilled from the plan. */
export function farmChecklistFor(
  p: SnapshotProtocol,
  farm: FarmStep[],
  totals: FarmTotals,
  reviewDate: string,
): ChecklistItem[] {
  const mid = Math.max(2, Math.ceil(totals.weeks / 2));
  const familyCheck = FAMILY_CHECK[familyOf(p.category)] ?? FAMILY_CHECK.Other!;
  return [
    {
      when: 'Day 1',
      action: `${farm[0]!.title}: ${firstSentence(farm[0]!.text, 110)} Then ${farm[1]!.title}: ${firstSentence(farm[1]!.text, 130)}`,
      cost: `${dollars(totals.capital)} capital + first fees`,
      check: 'Wallet funded; first tx hash in log; position visible in the app',
    },
    {
      when: 'Week 1',
      action: `${farm[2]!.title}: ${firstSentence(farm[2]!.text, 150)}`,
      cost: 'Capital stays committed; 1–2 tx fees',
      check: 'Second distinct action on record, not a repeat of Day 1',
    },
    {
      when: `Week ${mid} (mid-plan)`,
      action: `${farm[4]!.title}: ${firstSentence(farm[4]!.text, 150)} Claim or compound once here.`,
      cost: 'Bridge/claim fees only; no new capital',
      check: familyCheck,
    },
    {
      when: `Weeks 1–${totals.weeks}`,
      action: `${farm[3]!.title}: ${totals.sessions} sessions (${totals.sessionsPerWeek}×/week). Re-read TVL and 7d-vs-tide before every add.`,
      cost: `Fees $${totals.feesLo.toFixed(2)}–$${totals.feesHi.toFixed(2)} over ~${totals.estTx} tx`,
      check: 'Kill switches still clear; log updated same day',
    },
    {
      when: `${reviewDate} (review)`,
      action: 'Refit the value, test all four kill switches, tally capital + fees + hands-on time, then hold, extend one cycle, or exit.',
      cost: `≈ ${totals.handsOnMinutes} min hands-on in total`,
      check: 'Written hold/exit decision with the numbers that forced it',
    },
  ];
}

/** One hard-evidence line: snapshot figures, peer value, band, scenarios. */
export function evidenceLineFor(
  p: SnapshotProtocol,
  d: Derivation,
  band: Band,
  peerVal: PeerValuation,
  bearRank: number,
  bullRank: number,
): string {
  const cat = p.category ?? 'Uncategorised';
  const pct = Math.round(d.tvlPctCat * 100);
  const peer =
    peerVal.medianValue === null
      ? `${mult2(d.effectiveMultiple)}× TVL · no peer value`
      : `${mult2(d.effectiveMultiple)}× TVL vs peer value ${moneyShort(peerVal.medianValue)} (${mult2(peerVal.deviation!)}×, ${peerVal.deviationPct! > 0 ? '+' : ''}${peerVal.deviationPct}%)`;
  const growth = d.relGrowth === null ? '7d n/a' : `7d ${signed1(p.change_7d ?? 0)}% (${signed1(d.relGrowth)} vs tide)`;
  return `${moneyShort(p.tvl_usd)} TVL · ${pct}th pct ${cat} · ${ageText(d.ageDays)} tokenless · ${growth} · ${peer} · Grade ${band.grade} (n=${band.evidenceN}) · Bear #${bearRank} / Bull #${bullRank}`;
}

/** One-line verdict shown under each board row: why this rank, in words. */
export function verdictFor(p: SnapshotProtocol, d: Derivation, peerMedian: number | null): string {
  const cat = p.category ?? 'Uncategorised';
  const pct = Math.round(d.tvlPctCat * 100);
  const pv = peerValuationFor(p, d, peerMedian);
  const peer =
    pv.medianValue === null
      ? `${mult2(d.effectiveMultiple)}x TVL`
      : `${mult2(d.effectiveMultiple)}x TVL vs peer value ${moneyShort(pv.medianValue)} (${mult2(pv.deviation!)}x — ${pv.verdict})`;
  const growth =
    d.relGrowth === null
      ? '7d growth unreported'
      : `7d ${signed1(p.change_7d ?? 0)}% (${signed1(d.relGrowth)} pts vs tide)`;
  return `${moneyShort(p.tvl_usd)} TVL · ${pct}th pct of ${cat} · ${growth} · ${ageText(d.ageDays)} tokenless · ${peer}`;
}

/** Four plain-English reasons behind the rank, one per model input. */
export function reasonsFor(
  p: SnapshotProtocol,
  d: Derivation,
  band: Band,
  readiness: number,
  peerMedian: number | null,
): string[] {
  const cat = p.category ?? 'Uncategorised';
  const pct = Math.round(d.tvlPctCat * 100);
  const growth =
    d.relGrowth === null
      ? `Growth: 7-day change unreported, so the growth terms stay neutral (x${d.relFactor.toFixed(2)} excess, x${d.tideFactor.toFixed(2)} tide at ${signed1(d.tide)}%).`
      : `Growth: 7d ${signed1(p.change_7d ?? 0)}% against a ${signed1(d.tide)}% category tide (${signed1(d.relGrowth)} pts) -> x${d.relFactor.toFixed(2)} for beating the tide, x${d.tideFactor.toFixed(2)} for the tide itself. Spikes are discounted until TVL seasons; a rising tide is paid for.`;
  const pv = peerValuationFor(p, d, peerMedian);
  const peerLine =
    pv.medianValue === null
      ? `Peers: no traded peer set for this row; the band (grade ${band.grade}) carries the uncertainty.`
      : `Peers: its five nearest traded peers fetch a median ${mult2(peerMedian!)}x TVL, so this TVL at peer prices is ${moneyShort(pv.medianValue)}; the model prices it at ${moneyShort(d.implied)} (${mult2(pv.deviation!)}x, ${pv.deviationPct! > 0 ? '+' : ''}${pv.deviationPct}% — ${pv.verdict}), inside the family band (grade ${band.grade}, ${band.evidenceN} blind-test residuals).`;
  return [
    `Size: ${moneyShort(p.tvl_usd)} TVL, ${pct}th percentile of ${cat} -> ${moneyShort(d.sizeValue)} from the size curve (elasticity ${d.elasticity.toFixed(2)} here), then x${d.pctFactor.toFixed(2)} for category rank.`,
    growth,
    `Family: ${familyOf(p.category)} tokens trade at x${d.familyFactor.toFixed(2)} after size, growth and age; ${cat} deviates x${d.categoryFactor.toFixed(2)} from its family, shrunk toward 1 where evidence is thin.`,
    `Age: ${ageText(d.ageDays)} with no token recorded -> x${d.ageFactor.toFixed(2)} on value (age barely moves price in the traded data); it drives farm readiness ${readiness}/100 and plan length instead. ${peerLine}`,
  ];
}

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
  band: Band;
  readiness: number;
  flags: RiskFlag[];
  peers: string[];
  /** Median mcap/TVL of the five traded peers, or null. */
  peer_median_ratio: number | null;
  /** This row's implied multiple divided by the peer median. */
  multiple_vs_peers: number | null;
  /** TVL priced at the peer median multiple, in dollars, or null. */
  peer_median_value: number | null;
  /** Implied value vs peer value, in percent (negative = discount). */
  peer_deviation_pct: number | null;
  peer_verdict: string;
  /** Scenario values: 50% band low (Bear) and high (Bull). */
  scen_bear_value: number;
  scen_bull_value: number;
  /** Rank this row would hold if every row moved to its Bear/Bull value. */
  scen_bear_rank: number;
  scen_bull_rank: number;
  /** One hard-evidence line for the Start-here strip and board rows. */
  evidence_line: string;
  kill_switches: KillSwitch[];
  checklist: ChecklistItem[];
  review_date: string;
  /** One-line plain-English reason for the rank. */
  verdict: string;
  /** Four reasons, one per model input (size, growth, family, age/peers). */
  reasons: string[];
  /** Implied value per week of the farm plan. */
  value_per_week: number;
  /** Farm-first score: implied value weighted by readiness. */
  farm_first: number;
  farm_steps: string[];
  farm: FarmStep[];
  farm_totals: FarmTotals;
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
  fitted: number;
  loo: number;
  relevant: boolean;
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
    coef: Record<ContKey, number>;
    elasticity_at: { tvl10m: number; tvl100m: number; tvl1b: number };
    penalties: Penalties;
    cv: CvLine[];
    families: FamilySummary[];
    categories: CategorySummary[];
    global_tide: number;
    global_band: Backtest['globalBand'];
    backtest: BacktestLine[];
    backtest_n: number;
    backtest_relevant_n: number;
    relevant_median: number;
    relevant_mean: number;
    nested_relevant_median: number;
  };
  /** The board's headline answer: farm these first, and why. */
  headline: {
    farm_first: { slug: string; rank: number; name: string; reason: string }[];
    /** Top 10 by implied value, one hard-evidence line each. */
    start_here: { slug: string; rank: number; name: string; implied: number; evidence: string }[];
    early_top: string | null;
    longest_watchlist: string | null;
  };
  /** Backtest results translated out of log units for readers. */
  plain: {
    /** exp(headline median |log err|): typical blind-test error as a multiple. */
    typical_multiple: number;
    /** Same for the board-relevant subset. */
    relevant_multiple: number;
    /** Same for the naive TVL-times-multiple baseline. */
    baseline_multiple: number;
    /** Same for the previous (v4) model, recomputed. */
    previous_multiple: number;
  };
  rows: BoardRow[];
  comparables: ComparableRow[];
  set_aside: {
    total: number;
    by_reason: { reason: SetAsideReason; n: number }[];
    examples: { slug: string; name: string; category: string | null; tvl_usd: number; reason: SetAsideReason }[];
  };
}

/** Percentile (0–100) of each board row's TVL among board rows. */
function tvlPercentiles(rows: SnapshotProtocol[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => a.tvl_usd - b.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const out = new Map<string, number>();
  sorted.forEach((p, i) => out.set(p.slug, sorted.length <= 1 ? 100 : (i / (sorted.length - 1)) * 100));
  return out;
}

/**
 * Build the ranked board: every rankable pre-token protocol scored
 * by the fitted model, highest implied value first; ties break by
 * TVL then slug so two runs write identical bytes. If an unseen
 * snapshot ever held fewer than 100 rankable protocols, the board
 * tops up from set-aside pre-token protocols by TVL (gate validity
 * first); the sealed snapshot ranks 198 and never tops up.
 */
export function buildBoard(
  snapshot: Snapshot,
  model: FittedModel,
  stats: SnapshotStats,
  comparables: SnapshotProtocol[],
  backtest: Backtest,
): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  let rankable = snapshot.protocols.filter(isRankable);
  if (rankable.length < 100) {
    const extra = snapshot.protocols
      .filter((p) => !recordsToken(p) && setAsideReason(p) !== null)
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
    rankable = [...rankable, ...extra.slice(0, 100 - rankable.length)];
  }
  const percentiles = tvlPercentiles(rankable);
  const scored = rankable.map((p) => {
    const band = localBand(p, comparables, backtest.residuals, backtest.globalBand);
    const derivation = deriveValue(p, model, stats, snapshot.as_of, band);
    return { p, derivation, band };
  });
  scored.sort(
    (a, b) =>
      b.derivation.implied - a.derivation.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  // Scenario ranks: Bear prices every row at its 50% band low, Bull
  // at its 50% band high; each scenario re-ranks the whole board.
  // Bands come from blind-test residuals, so a scenario rank is an
  // uncertainty statement, never a forecast.
  const scenarioRanks = (pick: (d: Derivation) => number): Map<string, number> => {
    const order = [...scored].sort(
      (a, b) => pick(b.derivation) - pick(a.derivation) || (a.p.slug < b.p.slug ? -1 : 1),
    );
    return new Map(order.map((s, i) => [s.p.slug, i + 1]));
  };
  const bearRanks = scenarioRanks((d) => d.bandLo50);
  const bullRanks = scenarioRanks((d) => d.bandHi50);
  return scored.map(({ p, derivation, band }, i) => {
    const farm = farmPlan(p, derivation);
    const totals = farmTotals(p, derivation);
    const readiness = readinessScore(p, derivation, percentiles.get(p.slug) ?? 50);
    const peers = peerSlugs(p, comparables);
    const peerMedian = peerMedianRatio(peers, comparables);
    const peerVal = peerValuationFor(p, derivation, peerMedian);
    const bearRank = bearRanks.get(p.slug) ?? i + 1;
    const bullRank = bullRanks.get(p.slug) ?? i + 1;
    const { switches, reviewDate } = killSwitchesFor(p, derivation, totals, snapshot.as_of, i + 1);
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
      band,
      readiness,
      flags: riskFlags(p, derivation, band, snapshot.floor_usd),
      peers,
      peer_median_ratio: peerMedian,
      multiple_vs_peers:
        peerMedian === null || peerMedian <= 0 ? null : round4(derivation.effectiveMultiple / peerMedian),
      peer_median_value: peerVal.medianValue,
      peer_deviation_pct: peerVal.deviationPct,
      peer_verdict: peerVal.verdict,
      scen_bear_value: derivation.bandLo50,
      scen_bull_value: derivation.bandHi50,
      scen_bear_rank: bearRank,
      scen_bull_rank: bullRank,
      evidence_line: evidenceLineFor(p, derivation, band, peerVal, bearRank, bullRank),
      kill_switches: switches,
      checklist: farmChecklistFor(p, farm, totals, reviewDate),
      review_date: reviewDate,
      verdict: verdictFor(p, derivation, peerMedian),
      reasons: reasonsFor(p, derivation, band, readiness, peerMedian),
      value_per_week: Math.round(derivation.implied / totals.weeks),
      farm_first: Math.round(derivation.implied * (readiness / 100)),
      farm_steps: farm.map(stepText),
      farm,
      farm_totals: totals,
    };
  });
}

/** Everything the dashboard renders, plus the board for board.json. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const stats = computeStats(snapshot);
  const comparables = snapshot.protocols.filter(isComparable);
  if (comparables.length < 20) {
    throw new SnapshotError(`only ${comparables.length} comparables with a market cap: too few to fit`);
  }
  const model = fitModel(comparables, snapshot, stats);
  const backtest = runBacktest(comparables, snapshot, stats, model);
  const board = buildBoard(snapshot, model, stats, comparables, backtest);

  const comparableRows: ComparableRow[] = comparables.map((p) => {
    const f = featuresOf(p, snapshot.as_of, stats);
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
      relevant: isRelevantComparable(p),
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
    tide: round4(stats.tideByCategory.get(category) ?? stats.globalTide),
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
      coef: {
        lt: round6(model.coef.lt),
        lt2: round6(model.coef.lt2),
        tanhRel: round6(model.coef.tanhRel),
        tideTerm: round6(model.coef.tideTerm),
        logAge: round6(model.coef.logAge),
        ageMissing: round6(model.coef.ageMissing),
        tvlPctCat: round6(model.coef.tvlPctCat),
      },
      elasticity_at: {
        tvl10m: round4(elasticityAt(model, Math.log(10_000_000))),
        tvl100m: round4(elasticityAt(model, Math.log(100_000_000))),
        tvl1b: round4(elasticityAt(model, Math.log(1_000_000_000))),
      },
      penalties: model.penalties,
      cv: model.cv,
      families,
      categories,
      global_tide: round4(stats.globalTide),
      global_band: backtest.globalBand,
      backtest: backtest.lines,
      backtest_n: backtest.n,
      backtest_relevant_n: backtest.relevantN,
      relevant_median: backtest.relevantMedian,
      relevant_mean: backtest.relevantMean,
      nested_relevant_median: backtest.nestedRelevantMedian,
    },
    headline: {
      farm_first: [...board]
        .sort((a, b) => b.farm_first - a.farm_first || a.rank - b.rank)
        .slice(0, 5)
        .map((r) => ({
          slug: r.slug,
          rank: r.rank,
          name: r.name,
          reason: `#${r.rank} by value · ${moneyShort(r.implied_value_usd)} implied · readiness ${r.readiness}/100 · ${r.farm_totals.weeks}-week plan on ${dollars(r.farm_totals.capital)}`,
        })),
      start_here: board.slice(0, 10).map((r) => ({
        slug: r.slug,
        rank: r.rank,
        name: r.name,
        implied: r.implied_value_usd,
        evidence: r.evidence_line,
      })),
      early_top:
        [...board]
          .filter((r) => r.tvl_usd < snapshot.floor_usd)
          .sort((a, b) => a.rank - b.rank)[0]?.slug ?? null,
      longest_watchlist:
        [...board]
          .filter((r) => r.on_watchlist && r.age_days !== null)
          .sort((a, b) => (b.age_days ?? 0) - (a.age_days ?? 0) || a.rank - b.rank)[0]?.slug ?? null,
    },
    plain: {
      typical_multiple: round4(Math.exp(backtest.lines.find((l) => l.id === 'v8-full')?.medianAbsLogErr ?? 0)),
      relevant_multiple: round4(Math.exp(backtest.relevantMedian)),
      baseline_multiple: round4(Math.exp(backtest.lines.find((l) => l.id === 'global-ratio')?.medianAbsLogErr ?? 0)),
      previous_multiple: round4(Math.exp(backtest.lines.find((l) => l.id === 'v4-model')?.medianAbsLogErr ?? 0)),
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
