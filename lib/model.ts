// Launch Radar v24 — pricing model, blind validation and board
// builder for make.fun token-radar-01 (Node 22, standard library
// only; no packages, no network, no clock).
//
// The pricing core is a median (L1) ridge regression of log market
// cap on thirteen snapshot terms: a cubic size curve in log-TVL,
// seven-day growth measured against the category tide in three
// shapes (tanh, signed log, growth-by-tide), the tide level,
// tokenless age, within-category rank and size deviation, an
// age-by-growth-shape interaction (older protocols' growth is
// priced differently from young ones'), and the log-TVL
// deviation from the family median. Family size slopes plus
// joint family/category partial pooling let small categories
// borrow strength without being flattened. A median
// recalibration — intercept, slope about the median prediction,
// and one ridge-shrunk offset per family — fitted only on
// cross-fitted blind residuals, undoes the shrinkage compression
// a median ridge fit leaves behind and prices each family's
// residual level. Penalties are fixed constants chosen by strict
// leave-one-out screening (see PENALTIES below); the backtest
// re-derives every headline number from the snapshot it is given,
// so the dashboard never prints a figure the run did not measure.
//
// Around the price sits an evidence layer that never feeds back
// into value or rank: a seven-peer median cross-check with
// fake-trade peers filtered, bear/base/bull ranks repriced along
// the TVL path, four quantitative invalidation triggers, a
// launch-readiness score, risk flags for what the snapshot can
// see and dated manual checks for what it cannot, a four-tier
// decision and a six-step costed farm plan with a week-4 gate.
//
// Determinism: every sort carries a slug tie-break, the only
// randomness is a seeded generator, and no locale formatting is
// used, so two runs write identical bytes.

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

export const MODEL_VERSION = 'launch-radar-24';

// ------------------------------------------------------------------
// Snapshot ingestion. The sealed snapshot is well formed, but the
// program must also survive damaged input: fields are coerced
// rather than trusted, unusable rows dropped, duplicate slugs
// merged toward the more informative row, and a wholly unreadable
// file degrades to an empty snapshot the board repair can still
// turn into a legal board.
// ------------------------------------------------------------------

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const FALLBACK_DATE = '2026-01-01';
const FALLBACK_FLOOR = 50_000_000;
const MONEY_CAP = 1_000_000_000_000_000;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const cleaned = v.trim().replace(/[$,]/g, '');
    if (cleaned === '') return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' || t === '-' ? null : t;
}

function asDate(v: unknown): string | null {
  const t = asText(v);
  if (t === null || !DATE_SHAPE.test(t)) return null;
  return Number.isNaN(Date.parse(`${t}T00:00:00Z`)) ? null : t;
}

function parseJsonTolerant(text: string): unknown {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (clean === '') return null;
  try {
    return JSON.parse(clean);
  } catch {
    const open = clean.indexOf('{');
    const close = clean.lastIndexOf('}');
    if (open >= 0 && close > open) {
      try {
        return JSON.parse(clean.slice(open, close + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function parseSnapshot(text: string): Snapshot {
  const empty: Snapshot = {
    as_of: FALLBACK_DATE,
    source: 'unreadable snapshot',
    floor_usd: FALLBACK_FLOOR,
    protocols: [],
    watchlist: [],
  };
  const root = parseJsonTolerant(text);
  if (!isObject(root)) return empty;
  const floorRaw = asNumber(root.floor_usd);
  const bySlug = new Map<string, SnapshotProtocol>();
  const rawList = Array.isArray(root.protocols) ? root.protocols : [];
  for (const item of rawList) {
    if (!isObject(item)) continue;
    const slug = asText(item.slug);
    if (slug === null || /\s/.test(slug) || slug.length > 128) continue;
    const tvlRaw = asNumber(item.tvl_usd);
    const mcapRaw = asNumber(item.mcap_usd);
    const changeRaw = asNumber(item.change_7d);
    const chains: string[] = [];
    if (Array.isArray(item.chains)) {
      for (const c of item.chains) {
        const s = asText(c);
        if (s !== null && !chains.includes(s)) chains.push(s);
      }
    }
    const row: SnapshotProtocol = {
      slug,
      name: asText(item.name) ?? slug,
      category: asText(item.category),
      chains,
      tvl_usd: tvlRaw === null ? 0 : Math.min(Math.max(Math.trunc(tvlRaw), 0), MONEY_CAP),
      change_7d: changeRaw === null ? null : Math.max(-1_000, Math.min(10_000, changeRaw)),
      mcap_usd: mcapRaw === null || mcapRaw <= 0 ? null : Math.min(Math.trunc(mcapRaw), MONEY_CAP),
      listed_at: asDate(item.listed_at),
      gecko_id: asText(item.gecko_id),
      symbol: asText(item.symbol),
    };
    const prior = bySlug.get(slug);
    if (prior === undefined || (prior.mcap_usd === null && row.mcap_usd !== null) || row.tvl_usd > prior.tvl_usd) {
      bySlug.set(slug, row);
    }
  }
  const protocols = [...bySlug.values()].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const known = new Set(protocols.map((p) => p.slug));
  const watchlist: string[] = [];
  if (Array.isArray(root.watchlist)) {
    for (const w of root.watchlist) {
      const s = asText(w);
      if (s !== null && known.has(s) && !watchlist.includes(s)) watchlist.push(s);
    }
  }
  watchlist.sort();
  return {
    as_of: asDate(root.as_of) ?? FALLBACK_DATE,
    source: asText(root.source) ?? 'snapshot',
    floor_usd: floorRaw !== null && floorRaw > 0 ? Math.min(floorRaw, MONEY_CAP) : FALLBACK_FLOOR,
    protocols,
    watchlist,
  };
}

// ------------------------------------------------------------------
// Deterministic numeric helpers
// ------------------------------------------------------------------

const DAY_MS = 86_400_000;

export function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

export function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export function safeExp(x: number): number {
  return Math.exp(clamp(finiteOr(x, 0), -30, 34.5));
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((a - b) / DAY_MS));
}

export function addDays(isoDate: string, days: number): string {
  const t = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(t)) return isoDate;
  return new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Type-7 quantile with linear interpolation. */
export function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return s[lo]!;
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

export function round2(n: number): number {
  return Math.round(finiteOr(n, 0) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round(finiteOr(n, 0) * 10_000) / 10_000;
}

export function round6(n: number): number {
  return Math.round(finiteOr(n, 0) * 1_000_000) / 1_000_000;
}

/** Mulberry32 seeded generator: same stream on every run. */
export function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------
// Who trains, who ranks. A comparable records a token and a market
// cap — it is training data. A rankable protocol records no token
// and is not a wrapped/staked/bridged product of one that trades
// (the watchlist's exclusion rule, applied to the whole board).
// ------------------------------------------------------------------

export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

export function isComparable(p: SnapshotProtocol): boolean {
  return recordsToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

export type SetAsideReason = 'product-category' | 'versioned-name' | 'wrapped-or-staked-name' | 'exchange-named';

export function setAsideReason(p: SnapshotProtocol): SetAsideReason | null {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return 'product-category';
  if (VERSION_SUFFIX.test(p.name)) return 'versioned-name';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped-or-staked-name';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange-named';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return !recordsToken(p) && setAsideReason(p) === null;
}

/** Comparables that resemble the board's subjects (no product rule hits). */
export function isRelevantComparable(p: SnapshotProtocol): boolean {
  return isComparable(p) && setAsideReason(p) === null;
}

// ------------------------------------------------------------------
// Families: the pooling level between a single category and the
// whole market — what the token would govern.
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
// Features. Size enters as a cubic in centred log-TVL; growth is
// measured against the category tide (the category's median 7-day
// change) in three shapes; age is log tokenless age with a
// missing-age indicator; category rank and within-category size
// deviation locate the protocol inside its category. Overrides
// reprice scenarios and sensitivities through the same code path.
// ------------------------------------------------------------------

export interface Features {
  lt: number;
  lt2: number;
  lt3: number;
  z: number;
  tanhRel: number;
  relLog: number;
  relTide: number;
  tideTerm: number;
  relGrowth: number | null;
  tide: number;
  logAge: number;
  ageMissing: number;
  ageDays: number | null;
  tvlPctCat: number;
  ltDevCat: number;
  /** logAge x signed-log growth: how age modulates the growth price. */
  ageRelLog: number;
  /** log-TVL deviation from the family median log-TVL. */
  ltDevFam: number;
}

export interface SnapshotStats {
  tideByCategory: Map<string, number>;
  globalTide: number;
  tvlByCategory: Map<string, number[]>;
  medLtByCategory: Map<string, number>;
  medLtByFamily: Map<string, number>;
  tokenShareByCategory: Map<string, number>;
}

export function computeStats(snapshot: Snapshot): SnapshotStats {
  const changes = new Map<string, number[]>();
  const tvls = new Map<string, number[]>();
  const everyChange: number[] = [];
  const catTotal = new Map<string, number>();
  const catTraded = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const key = categoryKey(p.category);
    const list = tvls.get(key) ?? [];
    list.push(p.tvl_usd);
    tvls.set(key, list);
    catTotal.set(key, (catTotal.get(key) ?? 0) + 1);
    if (recordsToken(p)) catTraded.set(key, (catTraded.get(key) ?? 0) + 1);
    if (p.change_7d !== null) {
      const cl = changes.get(key) ?? [];
      cl.push(p.change_7d);
      changes.set(key, cl);
      everyChange.push(p.change_7d);
    }
  }
  const tideByCategory = new Map<string, number>();
  for (const [key, list] of changes) tideByCategory.set(key, median(list));
  const medLtByCategory = new Map<string, number>();
  for (const [key, list] of tvls) {
    list.sort((a, b) => a - b);
    medLtByCategory.set(key, median(list.map((v) => Math.log(Math.max(v, 1)))));
  }
  const famLts = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    const fam = familyOf(p.category);
    const list = famLts.get(fam) ?? [];
    list.push(Math.log(Math.max(p.tvl_usd, 1)));
    famLts.set(fam, list);
  }
  const medLtByFamily = new Map<string, number>();
  for (const [fam, list] of famLts) medLtByFamily.set(fam, median(list));
  const tokenShareByCategory = new Map<string, number>();
  for (const [key, total] of catTotal) tokenShareByCategory.set(key, (catTraded.get(key) ?? 0) / Math.max(1, total));
  return {
    tideByCategory,
    globalTide: everyChange.length > 0 ? median(everyChange) : 0,
    tvlByCategory: tvls,
    medLtByCategory,
    medLtByFamily,
    tokenShareByCategory,
  };
}

export interface FeatureOverride {
  tvl?: number;
  change?: number | null;
}

export function featuresOf(p: SnapshotProtocol, asOf: string, stats: SnapshotStats, override?: FeatureOverride): Features {
  const tvl = override?.tvl !== undefined ? Math.max(0, override.tvl) : p.tvl_usd;
  const change = override && 'change' in override ? (override.change ?? null) : p.change_7d;
  const tide = finiteOr(stats.tideByCategory.get(categoryKey(p.category)) ?? stats.globalTide, 0);
  const relGrowth = change === null ? null : finiteOr(change - tide, 0);
  const age = ageDays(asOf, p.listed_at);
  const lt = Math.log(Math.max(finiteOr(tvl, 0), 1));
  const z = (lt - 18.5) / 2;
  const catTvls = stats.tvlByCategory.get(categoryKey(p.category)) ?? [tvl];
  let atOrBelow = 0;
  for (const v of catTvls) if (v <= tvl) atOrBelow++;
  const tanhRel = relGrowth === null ? 0 : Math.tanh(relGrowth / 35);
  const relLog = relGrowth === null ? 0 : Math.sign(relGrowth) * Math.log1p(Math.abs(relGrowth) / 10);
  const logAge = Math.log1p((age ?? 365) / 365);
  return {
    lt,
    lt2: z * z,
    lt3: z * z * z,
    z,
    tanhRel,
    relLog,
    relTide: tanhRel * (tide / 10),
    tideTerm: tide / 10,
    relGrowth,
    tide,
    logAge,
    ageMissing: age === null ? 1 : 0,
    ageDays: age,
    tvlPctCat: catTvls.length > 0 ? clamp(atOrBelow / catTvls.length, 0, 1) : 0.5,
    ltDevCat: lt - finiteOr(stats.medLtByCategory.get(categoryKey(p.category)) ?? lt, lt),
    ageRelLog: logAge * relLog,
    ltDevFam: lt - finiteOr(stats.medLtByFamily.get(familyOf(p.category)) ?? lt, lt),
  };
}

// ------------------------------------------------------------------
// Ridge solver. The design matrix is a dense block (intercept,
// standardised continuous terms, one family size-slope column per
// family) plus two mutually exclusive dummy blocks (family and
// category intercepts). Because each row lights exactly one family
// dummy and one category dummy, and each category belongs to one
// family, the dummy blocks of the Gram matrix are diagonal and
// the normal equations collapse by Schur elimination: categories
// first, then families, leaving a dense system of at most ~23
// unknowns for Cholesky. That is what keeps tens of thousands of
// backtest refits inside the time budget; a dense fallback covers
// any non-positive pivot.
// ------------------------------------------------------------------

export const CONT_KEYS = ['lt', 'lt2', 'lt3', 'tanhRel', 'relLog', 'relTide', 'tideTerm', 'logAge', 'ageMissing', 'tvlPctCat', 'ltDevCat', 'ageRelLog', 'ltDevFam'] as const;
export type ContKey = (typeof CONT_KEYS)[number];

export interface Penalties {
  lt: number;
  lt2: number;
  lt3: number;
  growth: number;
  shape: number;
  age: number;
  pct: number;
  family: number;
  category: number;
  slope: number;
  ltDev: number;
  extra: number;
}

/**
 * Fixed penalties, chosen offline by strict leave-one-out
 * screening under the recalibration protocol shipped below
 * (median |log error| first, with Spearman and AUC guardrails).
 * The screening record is summarised in the README; the program
 * itself never re-tunes, so the backtest it prints is the
 * backtest of exactly this model.
 */
export const PENALTIES: Penalties = {
  lt: 10,
  lt2: 200,
  lt3: 200,
  growth: 30,
  shape: 100,
  age: 2500,
  pct: 100,
  family: 10,
  category: 7680,
  slope: 100,
  ltDev: 300,
  extra: 300,
};

/** Weight of the least-squares fit blended into the median fit. */
export const L2_BLEND_WEIGHT = 0;

/** Ridge shrinkage on the recalibration slope. */
export const RECAL_RIDGE = 2;

/** Ridge shrinkage on each recalibration family offset. */
export const RECAL_FAMILY_LAM = 220;

function penaltyFor(key: ContKey, pen: Penalties): number {
  switch (key) {
    case 'lt':
      return pen.lt;
    case 'lt2':
      return pen.lt2;
    case 'lt3':
      return pen.lt3;
    case 'tanhRel':
    case 'tideTerm':
      return pen.growth;
    case 'relLog':
    case 'relTide':
      return pen.shape;
    case 'logAge':
    case 'ageMissing':
      return pen.age;
    case 'tvlPctCat':
      return pen.pct;
    case 'ltDevCat':
      return pen.ltDev;
    case 'ageRelLog':
    case 'ltDevFam':
      return pen.extra;
  }
}

export interface TrainRow {
  f: Features;
  family: string;
  category: string;
  y: number;
  slug: string;
}

interface DesignSpec {
  contKeys: ContKey[];
  families: string[];
  categories: string[];
  mean: Record<string, number>;
  sd: Record<string, number>;
  pooling: boolean;
  slopes: boolean;
}

function buildSpec(rows: TrainRow[], contKeys: ContKey[], pooling: boolean, slopes: boolean): DesignSpec {
  const mean: Record<string, number> = {};
  const sd: Record<string, number> = {};
  for (const key of contKeys) {
    const values = rows.map((r) => finiteOr(r.f[key], 0));
    const m = values.length > 0 ? values.reduce((s, v) => s + v, 0) / values.length : 0;
    const variance = values.length > 0 ? values.reduce((s, v) => s + (v - m) * (v - m), 0) / values.length : 0;
    mean[key] = finiteOr(m, 0);
    sd[key] = Math.sqrt(finiteOr(variance, 0)) || 1;
  }
  return {
    contKeys,
    families: pooling ? [...new Set(rows.map((r) => r.family))].sort() : [],
    categories: pooling ? [...new Set(rows.map((r) => r.category))].sort() : [],
    mean,
    sd,
    pooling,
    slopes: pooling && slopes,
  };
}

interface Prepared {
  spec: DesignSpec;
  dCont: number;
  d: number;
  n: number;
  dense: Float64Array;
  famOf: Int32Array;
  catOf: Int32Array;
  catFamily: Int32Array;
  /** Active dense columns per row (intercept + terms + own slope). */
  active: Int32Array[];
}

function prepareDesign(rows: TrainRow[], spec: DesignSpec): Prepared {
  const dCont = 1 + spec.contKeys.length;
  const d = dCont + (spec.slopes ? spec.families.length : 0);
  const n = rows.length;
  const dense = new Float64Array(n * d);
  const famOf = new Int32Array(n).fill(-1);
  const catOf = new Int32Array(n).fill(-1);
  const catFamily = new Int32Array(spec.categories.length).fill(-1);
  const famIndex = new Map(spec.families.map((f, i) => [f, i]));
  const catIndex = new Map(spec.categories.map((c, i) => [c, i]));
  const active: Int32Array[] = [];
  rows.forEach((r, i) => {
    dense[i * d] = 1;
    spec.contKeys.forEach((key, j) => {
      dense[i * d + 1 + j] = (r.f[key] - spec.mean[key]!) / spec.sd[key]!;
    });
    const cols: number[] = [];
    for (let a = 0; a < dCont; a++) cols.push(a);
    if (spec.pooling) {
      const fi = famIndex.get(r.family) ?? -1;
      const ci = catIndex.get(r.category) ?? -1;
      famOf[i] = fi;
      catOf[i] = ci;
      if (ci >= 0 && fi >= 0) catFamily[ci] = fi;
      if (spec.slopes && fi >= 0) {
        dense[i * d + dCont + fi] = r.f.z;
        cols.push(dCont + fi);
      }
    }
    active.push(new Int32Array(cols));
  });
  return { spec, dCont, d, n, dense, famOf, catOf, catFamily, active };
}

function predictRow(beta: number[], prep: Prepared, i: number): number {
  const { d, dense } = prep;
  const base = i * d;
  let sum = 0;
  for (let j = 0; j < d; j++) sum += beta[j]! * dense[base + j]!;
  const fi = prep.famOf[i]!;
  if (fi >= 0) sum += beta[d + fi]!;
  const ci = prep.catOf[i]!;
  if (ci >= 0) sum += beta[d + prep.spec.families.length + ci]!;
  return sum;
}

/** Cholesky solve of a symmetric positive-definite system, in place. */
export function solveSpd(A: Float64Array, b: Float64Array, n: number): Float64Array {
  if (n <= 0) return new Float64Array(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = finiteOr(A[i * n + j]!, 0);
      for (let k = 0; k < j; k++) sum -= A[i * n + k]! * A[j * n + k]!;
      if (i === j) {
        A[i * n + j] = Math.sqrt(Number.isFinite(sum) && sum > 0 ? sum : 1e-10);
      } else {
        A[i * n + j] = finiteOr(sum / A[j * n + j]!, 0);
      }
    }
  }
  const x = new Float64Array(b);
  for (let i = 0; i < n; i++) {
    let sum = finiteOr(x[i]!, 0);
    for (let k = 0; k < i; k++) sum -= A[i * n + k]! * x[k]!;
    x[i] = finiteOr(sum / A[i * n + i]!, 0);
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = finiteOr(x[i]!, 0);
    for (let k = i + 1; k < n; k++) sum -= A[k * n + i]! * x[k]!;
    x[i] = finiteOr(sum / A[i * n + i]!, 0);
  }
  return x;
}

/** Weighted ridge solve of (X'WX + L)b = X'Wy by Schur elimination. */
function ridgeSolve(prep: Prepared, ys: number[], trainIdx: number[], weights: Float64Array | null, pen: Penalties): number[] {
  const { d, dense, famOf, catOf, catFamily, spec, active } = prep;
  const F = spec.families.length;
  const C = spec.categories.length;
  const lamD = new Float64Array(d);
  spec.contKeys.forEach((key, j) => {
    lamD[1 + j] = penaltyFor(key, pen);
  });
  if (spec.slopes) for (let f = 0; f < F; f++) lamD[prep.dCont + f] = pen.slope;

  const Gdd = new Float64Array(d * d);
  const Gdf = new Float64Array(F * d);
  const Gdc = new Float64Array(C * d);
  const wFam = new Float64Array(F);
  const wCat = new Float64Array(C);
  const bd = new Float64Array(d);
  const bf = new Float64Array(F);
  const bc = new Float64Array(C);

  for (let t = 0; t < trainIdx.length; t++) {
    const i = trainIdx[t]!;
    const w = weights === null ? 1 : weights[t]!;
    const wy = w * ys[i]!;
    const base = i * d;
    const cols = active[i]!;
    for (let u = 0; u < cols.length; u++) {
      const a = cols[u]!;
      const xa = dense[base + a]!;
      bd[a]! += xa * wy;
      const wxa = w * xa;
      for (let v = 0; v < cols.length; v++) {
        const bcol = cols[v]!;
        if (bcol > a) break;
        Gdd[a * d + bcol]! += wxa * dense[base + bcol]!;
      }
    }
    const fi = famOf[i]!;
    if (fi >= 0) {
      wFam[fi]! += w;
      bf[fi]! += wy;
      for (let u = 0; u < cols.length; u++) Gdf[fi * d + cols[u]!]! += w * dense[base + cols[u]!]!;
    }
    const ci = catOf[i]!;
    if (ci >= 0) {
      wCat[ci]! += w;
      bc[ci]! += wy;
      for (let u = 0; u < cols.length; u++) Gdc[ci * d + cols[u]!]! += w * dense[base + cols[u]!]!;
    }
  }
  for (let a = 0; a < d; a++) {
    Gdd[a * d + a]! += lamD[a]! + 1e-9;
    for (let b = 0; b < a; b++) Gdd[b * d + a] = Gdd[a * d + b]!;
  }
  const pivotC = new Float64Array(C);
  for (let c = 0; c < C; c++) pivotC[c] = wCat[c]! + pen.category + 1e-9;
  const pivotF = new Float64Array(F);
  for (let f = 0; f < F; f++) pivotF[f] = wFam[f]! + pen.family + 1e-9;

  // Eliminate categories into the dense and family blocks.
  for (let c = 0; c < C; c++) {
    if (wCat[c] === 0) continue;
    const pivot = pivotC[c]!;
    if (!(pivot > 0) || !Number.isFinite(pivot)) return ridgeSolveDense(prep, ys, trainIdx, weights, pen);
    const inv = 1 / pivot;
    const cb = c * d;
    const rhs = bc[c]! * inv;
    for (let a = 0; a < d; a++) {
      const va = Gdc[cb + a]!;
      bd[a]! -= rhs * va;
      const s = inv * va;
      for (let b = 0; b < d; b++) Gdd[a * d + b]! -= s * Gdc[cb + b]!;
    }
    const f = catFamily[c]!;
    if (f >= 0) {
      const s = inv * wCat[c]!;
      for (let a = 0; a < d; a++) Gdf[f * d + a]! -= s * Gdc[cb + a]!;
      pivotF[f]! -= s * wCat[c]!;
      bf[f]! -= rhs * wCat[c]!;
    }
  }
  // Eliminate families into the dense block.
  for (let f = 0; f < F; f++) {
    if (wFam[f] === 0) continue;
    const pivot = pivotF[f]!;
    if (!(pivot > 0) || !Number.isFinite(pivot)) return ridgeSolveDense(prep, ys, trainIdx, weights, pen);
    const inv = 1 / pivot;
    const fb = f * d;
    const rhs = bf[f]! * inv;
    for (let a = 0; a < d; a++) {
      const va = Gdf[fb + a]!;
      bd[a]! -= rhs * va;
      const s = inv * va;
      for (let b = 0; b < d; b++) Gdd[a * d + b]! -= s * Gdf[fb + b]!;
    }
  }
  const betaD = solveSpd(Gdd, bd, d);
  const beta = new Array<number>(d + F + C);
  for (let a = 0; a < d; a++) beta[a] = betaD[a]!;
  for (let f = 0; f < F; f++) {
    let s = bf[f]!;
    for (let a = 0; a < d; a++) s -= Gdf[f * d + a]! * betaD[a]!;
    beta[d + f] = s / pivotF[f]!;
  }
  for (let c = 0; c < C; c++) {
    let s = bc[c]!;
    for (let a = 0; a < d; a++) s -= Gdc[c * d + a]! * betaD[a]!;
    const f = catFamily[c]!;
    if (f >= 0) s -= wCat[c]! * beta[d + f]!;
    beta[d + F + c] = s / pivotC[c]!;
  }
  return beta;
}

/** Dense fallback: full Gram matrix plus Cholesky. */
function ridgeSolveDense(prep: Prepared, ys: number[], trainIdx: number[], weights: Float64Array | null, pen: Penalties): number[] {
  const { d, dense, famOf, catOf, spec } = prep;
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
      const v = dense[i * d + a]!;
      if (v !== 0 || a === 0) {
        cols.push(a);
        vals.push(v);
      }
    }
    if (famOf[i]! >= 0) {
      cols.push(d + famOf[i]!);
      vals.push(1);
    }
    if (catOf[i]! >= 0) {
      cols.push(d + F + catOf[i]!);
      vals.push(1);
    }
    for (let u = 0; u < cols.length; u++) {
      const ci = cols[u]!;
      const vi = vals[u]!;
      b[ci]! += vi * wy;
      const wvi = w * vi;
      for (let v = 0; v < cols.length; v++) A[ci * p + cols[v]!]! += wvi * vals[v]!;
    }
  }
  spec.contKeys.forEach((key, j) => {
    A[(1 + j) * p + 1 + j]! += penaltyFor(key, pen) + 1e-9;
  });
  if (spec.slopes) for (let f = 0; f < F; f++) A[(prep.dCont + f) * p + prep.dCont + f]! += pen.slope + 1e-9;
  for (let f = 0; f < F; f++) A[(d + f) * p + d + f]! += pen.family + 1e-9;
  for (let c = 0; c < C; c++) A[(d + F + c) * p + d + F + c]! += pen.category + 1e-9;
  return [...solveSpd(A, b, p)];
}

// ------------------------------------------------------------------
// IRLS fitting. 'l1' is a smoothed median fit: weights
// 1/max(|residual|, eps) with eps annealed 0.3*0.85^round +
// 0.0002, stopping once coefficients move less than 1e-6 after
// round 20. Leave-one-out refits warm-start from the full fit
// with eps starting at 0.05. 'l2' is plain ridge; 'huber' is kept
// as a backtest ablation. The shipped price blends the median
// fit with the least-squares fit at L2_BLEND_WEIGHT (both share
// one design, so the blend is a single coefficient vector).
// ------------------------------------------------------------------

export type LossKind = 'l1' | 'huber' | 'l2';

const IRLS_ROUNDS = 140;

interface IrlsOpts {
  warm?: number[];
  epsStart?: number;
  tol?: number;
  rounds?: number;
}

function cleanBeta(beta: number[]): number[] {
  return beta.map((v) => (Number.isFinite(v) ? clamp(v, -1e6, 1e6) : 0));
}

function irlsFit(prep: Prepared, ys: number[], trainIdx: number[], pen: Penalties, loss: LossKind, opts: IrlsOpts = {}): number[] {
  const width = prep.d + prep.spec.families.length + prep.spec.categories.length;
  let beta =
    opts.warm !== undefined && opts.warm.length === width
      ? cleanBeta([...opts.warm])
      : cleanBeta(ridgeSolve(prep, ys, trainIdx, null, pen));
  if (loss === 'l2' || trainIdx.length === 0) return beta;
  const rounds = opts.rounds ?? IRLS_ROUNDS;
  const tol = opts.tol ?? 1e-6;
  const epsStart = opts.epsStart ?? 0.3;
  const m = trainIdx.length;
  const weights = new Float64Array(m);
  const residuals = new Float64Array(m);
  for (let round = 0; round < rounds; round++) {
    for (let t = 0; t < m; t++) {
      const i = trainIdx[t]!;
      residuals[t] = ys[i]! - predictRow(beta, prep, i);
    }
    if (loss === 'l1') {
      const eps = epsStart * 0.85 ** round + 0.0002;
      for (let t = 0; t < m; t++) weights[t] = 1 / Math.max(Math.abs(residuals[t]!), eps);
    } else {
      const scale = Math.max(1.4826 * median([...residuals].map((r) => Math.abs(r))), 1e-6);
      for (let t = 0; t < m; t++) {
        const u = Math.abs(residuals[t]!) / (1.345 * scale);
        weights[t] = u <= 1 ? 1 : 1 / u;
      }
    }
    const next = cleanBeta(ridgeSolve(prep, ys, trainIdx, weights, pen));
    let maxDelta = 0;
    for (let a = 0; a < next.length; a++) maxDelta = Math.max(maxDelta, Math.abs(next[a]! - beta[a]!));
    beta = next;
    if (tol > 0 && round >= 20 && maxDelta < tol) break;
  }
  return beta;
}

/** Shipped fit: median fit blended with least squares at the fixed weight. */
function blendedFit(prep: Prepared, ys: number[], trainIdx: number[], pen: Penalties, warm?: number[]): number[] {
  const l1 = irlsFit(prep, ys, trainIdx, pen, 'l1', warm !== undefined ? { warm, epsStart: 0.05 } : {});
  if (L2_BLEND_WEIGHT <= 0) return l1;
  const l2 = irlsFit(prep, ys, trainIdx, pen, 'l2');
  return l1.map((v, i) => (1 - L2_BLEND_WEIGHT) * v + L2_BLEND_WEIGHT * l2[i]!);
}

// ------------------------------------------------------------------
// Median recalibration. A shrunk median fit compresses
// predictions toward the centre, so blind residuals still slope
// with the predicted log value and sit at family-specific levels.
// The correction is a median regression of residuals on
// predictions: intercept, slope about the median prediction
// (ridge-shrunk and clamped so the map stays strictly
// increasing within a family), and one ridge-shrunk offset per
// family. It is only ever fitted on blind pairs: cross-fitted
// predictions inside a training set (5-fold cross-fitting by
// position).
// ------------------------------------------------------------------

export interface Recalibration {
  a: number;
  b: number;
  center: number;
  /** Per-family residual offset, shrunk toward zero. */
  familyOffset: Record<string, number>;
}

export function applyRecalibration(recal: Recalibration | null, raw: number, family?: string): number {
  if (recal === null) return raw;
  const offset = family !== undefined ? (recal.familyOffset[family] ?? 0) : 0;
  return raw + recal.a + recal.b * (raw - recal.center) + offset;
}

export function fitRecalibration(preds: number[], actuals: number[], families?: string[]): Recalibration | null {
  const pairs: [number, number, string][] = [];
  for (let i = 0; i < preds.length; i++) {
    const p = preds[i]!;
    const a = actuals[i]!;
    if (Number.isFinite(p) && Number.isFinite(a)) pairs.push([p, a, families?.[i] ?? '']);
  }
  if (pairs.length < 20) return null;
  const center = median(pairs.map(([p]) => p));
  const famList = families !== undefined ? [...new Set(pairs.map(([, , f]) => f))].sort() : [];
  const famIndex = new Map(famList.map((f, i) => [f, i]));
  const dim = 2 + famList.length;
  const solve = (weights: Float64Array | null): Float64Array => {
    const A = new Float64Array(dim * dim);
    const b = new Float64Array(dim);
    pairs.forEach(([p, a, f], k) => {
      const w = weights === null ? 1 : weights[k]!;
      const u = p - center;
      const r = a - p;
      const fi = famIndex.get(f) ?? -1;
      b[0]! += w * r;
      b[1]! += w * u * r;
      A[0]! += w;
      A[1]! += w * u;
      A[dim]! += w * u;
      A[dim + 1]! += w * u * u;
      if (fi >= 0) {
        const c = 2 + fi;
        b[c]! += w * r;
        A[c]! += w;
        A[c * dim]! += w;
        A[c * dim + 1]! += w * u;
        A[dim + c]! += w * u;
        A[c * dim + c]! += w;
      }
    });
    A[0]! += 1e-6;
    A[dim + 1]! += RECAL_RIDGE;
    for (let f = 0; f < famList.length; f++) A[(2 + f) * dim + 2 + f]! += RECAL_FAMILY_LAM;
    return solveSpd(A, b, dim);
  };
  let beta = solve(null);
  const weights = new Float64Array(pairs.length);
  for (let round = 0; round < 40; round++) {
    pairs.forEach(([p, a, f], k) => {
      const fi = famIndex.get(f) ?? -1;
      const fitted = beta[0]! + beta[1]! * (p - center) + (fi >= 0 ? beta[2 + fi]! : 0);
      weights[k] = 1 / Math.max(Math.abs(a - p - fitted), 0.3 * 0.85 ** round + 0.001);
    });
    beta = solve(weights);
  }
  const a = finiteOr(beta[0]!, NaN);
  const b = finiteOr(beta[1]!, NaN);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const familyOffset: Record<string, number> = {};
  famList.forEach((f, i) => {
    familyOffset[f] = round6(finiteOr(beta[2 + i]!, 0));
  });
  return { a: round6(a), b: round6(clamp(b, -0.8, 2)), center: round6(center), familyOffset };
}

/** Deterministic fold id for cross-fitting: partition 0 is j mod 5. */
function foldId(j: number, partition: number, folds: number): number {
  if (partition === 0) return j % folds;
  const h = Math.imul(j + 1, 2654435761) ^ Math.imul(partition, 40503);
  return (h >>> 0) % folds;
}

const CF_FOLDS = 5;
const CF_PARTITIONS = 1;

/**
 * Recalibration for one training set: cross-fitted predictions
 * from deterministic 5-fold partitions (fold = position mod 5),
 * into one median-regression fit. Every pair is blind
 * (its fold's fit never saw it).
 */
function recalForTrain(prep: Prepared, ys: number[], trainIdx: number[], pen: Penalties, outerBeta: number[]): Recalibration | null {
  const preds: number[] = [];
  const actuals: number[] = [];
  const families: string[] = [];
  for (let partition = 0; partition < CF_PARTITIONS; partition++) {
    for (let fold = 0; fold < CF_FOLDS; fold++) {
      const inner = trainIdx.filter((j) => foldId(j, partition, CF_FOLDS) !== fold);
      if (inner.length < 10) continue;
      const beta = irlsFit(prep, ys, inner, pen, 'l1', { warm: outerBeta, epsStart: 0.05, tol: 1e-5, rounds: 60 });
      const blended =
        L2_BLEND_WEIGHT > 0
          ? (() => {
              const l2 = irlsFit(prep, ys, inner, pen, 'l2');
              return beta.map((v, i) => (1 - L2_BLEND_WEIGHT) * v + L2_BLEND_WEIGHT * l2[i]!);
            })()
          : beta;
      for (const j of trainIdx) {
        if (foldId(j, partition, CF_FOLDS) === fold) {
          preds.push(finiteOr(predictRow(blended, prep, j), ys[j]!));
          actuals.push(ys[j]!);
          const fi = prep.famOf[j]!;
          families.push(fi >= 0 ? prep.spec.families[fi]! : 'Unpooled');
        }
      }
    }
  }
  return fitRecalibration(preds, actuals, families);
}

// ------------------------------------------------------------------
// The fitted model, unpacked to raw-scale coefficients so the
// dashboard can print the formula and every waterfall row.
// ------------------------------------------------------------------

export interface FittedModel {
  spec: DesignSpec;
  beta: number[];
  penalties: Penalties;
  intercept: number;
  coef: Record<ContKey, number>;
  familyEffect: Map<string, number>;
  categoryEffect: Map<string, number>;
  slopeDev: Map<string, number>;
  recal: Recalibration | null;
}

function toTrainRows(protocols: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats): TrainRow[] {
  return protocols.map((p) => ({
    f: featuresOf(p, snapshot.as_of, stats),
    family: familyOf(p.category),
    category: categoryKey(p.category),
    y: Math.log(p.mcap_usd!),
    slug: p.slug,
  }));
}

function unpack(spec: DesignSpec, beta: number[], pen: Penalties): FittedModel {
  const coef = {} as Record<ContKey, number>;
  for (const key of CONT_KEYS) coef[key] = 0;
  let intercept = beta[0]!;
  let col = 1;
  for (const key of spec.contKeys) {
    coef[key] = beta[col]! / spec.sd[key]!;
    intercept -= (beta[col]! * spec.mean[key]!) / spec.sd[key]!;
    col++;
  }
  const slopeDev = new Map<string, number>();
  if (spec.slopes) {
    spec.families.forEach((family, i) => slopeDev.set(family, beta[col + i]!));
    col += spec.families.length;
  }
  const familyEffect = new Map<string, number>();
  spec.families.forEach((family, i) => familyEffect.set(family, beta[col + i]!));
  const categoryEffect = new Map<string, number>();
  spec.categories.forEach((category, i) => categoryEffect.set(category, beta[col + spec.families.length + i]!));
  return { spec, beta, penalties: pen, intercept, coef, familyEffect, categoryEffect, slopeDev, recal: null };
}

/** Fallback pricing when the ridge fit cannot run (too few comparables). */
export function fallbackModel(comparables: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats): FittedModel {
  const usable = comparables.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const rows = toTrainRows(usable, snapshot, stats);
  const spec = buildSpec(rows, [...CONT_KEYS], true, true);
  const ltCoef = 0.45;
  const intercept =
    rows.length > 0 ? median(rows.map((r) => r.y - ltCoef * r.f.lt)) : Math.log(10_000_000) - ltCoef * Math.log(50_000_000);
  const dCont = 1 + spec.contKeys.length;
  const beta = new Array<number>(dCont + (spec.slopes ? spec.families.length : 0) + spec.families.length + spec.categories.length).fill(0);
  beta[0] = finiteOr(intercept, 8.5);
  const ltAt = spec.contKeys.indexOf('lt');
  if (ltAt >= 0) beta[1 + ltAt] = ltCoef * (spec.sd.lt ?? 1);
  const model = unpack(spec, beta, PENALTIES);
  model.coef.lt = ltCoef;
  model.intercept = finiteOr(intercept, 8.5);
  return model;
}

export function fitModel(comparables: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats): FittedModel {
  try {
    const usable = comparables.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
    if (usable.length < 10) return fallbackModel(comparables, snapshot, stats);
    const rows = toTrainRows(usable, snapshot, stats);
    const spec = buildSpec(rows, [...CONT_KEYS], true, true);
    const prep = prepareDesign(rows, spec);
    const ys = rows.map((r) => r.y);
    const all = rows.map((_, i) => i);
    const beta = blendedFit(prep, ys, all, PENALTIES);
    const model = unpack(spec, beta, PENALTIES);
    const sane =
      Number.isFinite(model.intercept) &&
      CONT_KEYS.every((k) => Number.isFinite(model.coef[k])) &&
      [...model.familyEffect.values()].every((v) => Number.isFinite(v)) &&
      [...model.categoryEffect.values()].every((v) => Number.isFinite(v)) &&
      [...model.slopeDev.values()].every((v) => Number.isFinite(v));
    return sane ? model : fallbackModel(comparables, snapshot, stats);
  } catch {
    return fallbackModel(comparables, snapshot, stats);
  }
}

/** Log implied value before recalibration, clamped to the gate's range. */
export function logImpliedRaw(model: FittedModel, f: Features, family: string, category: string): number {
  const raw =
    model.intercept +
    model.coef.lt * f.lt +
    model.coef.lt2 * f.lt2 +
    model.coef.lt3 * f.lt3 +
    (model.slopeDev.get(family) ?? 0) * f.z +
    model.coef.tanhRel * f.tanhRel +
    model.coef.relLog * f.relLog +
    model.coef.relTide * f.relTide +
    model.coef.tideTerm * f.tideTerm +
    model.coef.logAge * f.logAge +
    model.coef.ageMissing * f.ageMissing +
    model.coef.tvlPctCat * f.tvlPctCat +
    model.coef.ltDevCat * f.ltDevCat +
    model.coef.ageRelLog * f.ageRelLog +
    model.coef.ltDevFam * f.ltDevFam +
    (model.familyEffect.get(family) ?? 0) +
    (model.categoryEffect.get(category) ?? 0);
  return clamp(finiteOr(raw, 0), 0, 32.2);
}

/** Log implied value under the fitted model (recalibration applied). */
export function logImplied(model: FittedModel, f: Features, family: string, category: string): number {
  return clamp(finiteOr(applyRecalibration(model.recal, logImpliedRaw(model, f, family, category), family), 0), 0, 32.2);
}

/** Local TVL elasticity: d ln(value) / d ln(TVL) at a log-TVL and family. */
export function elasticityAt(model: FittedModel, lt: number, family?: string): number {
  const z = (lt - 18.5) / 2;
  const slopePart = family === undefined ? 0 : (model.slopeDev.get(family) ?? 0) * 0.5;
  const raw = model.coef.lt + model.coef.lt2 * z + model.coef.lt3 * 1.5 * z * z + slopePart;
  return raw * (1 + (model.recal?.b ?? 0));
}

// ------------------------------------------------------------------
// Backtest: leave-one-out with cross-fitted recalibration,
// 5-fold blocks, penalty-neighbourhood sensitivity, baselines
// (global ratio, category multiple, seven-peer median), drop-one
// term prices, calibration deciles, honest band coverage and a
// probability score for "traded multiple above 1x TVL".
// ------------------------------------------------------------------

export interface BacktestLine {
  id: string;
  label: string;
  medianAbsLogErr: number;
  meanAbsLogErr: number;
  spearman: number;
}

export interface HoldoutLine {
  id: string;
  label: string;
  n: number;
  medianAbsLogErr: number;
  meanAbsLogErr: number;
  spearman: number;
  typicalMultiple: number;
  baselineMedian: number;
  beatsBaseline: boolean;
  note: string;
}

export interface TermEvidence {
  id: string;
  label: string;
  coef: number | null;
  penalty: number;
  looWithout: number;
  cost: number;
  verdict: string;
}

export interface CalibrationBin {
  bin: number;
  n: number;
  medianPredicted: number;
  medianActual: number;
  ratio: number;
}

export interface ErrorDist {
  bins: { label: string; n: number }[];
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  within2x: number;
  within5x: number;
  cover50: number;
  cover80: number;
  famCover50: number;
  famCover80: number;
  famCoverByFamily: { family: string; n: number; cover50: number; cover80: number }[];
}

export interface FamilyBlind {
  family: string;
  n: number;
  medianAbsLogErr: number;
  typicalMultiple: number;
  spearman: number;
}

export interface ProbabilityScore {
  event: string;
  n: number;
  baseRate: number;
  auc: number;
  brier: number;
  nullBrier: number;
  brierSkill: number;
}

export interface Backtest {
  n: number;
  relevantN: number;
  lines: BacktestLine[];
  relevantMedian: number;
  relevantMean: number;
  residuals: Map<string, number>;
  looPredictions: Map<string, number>;
  globalBand: { lo50: number; hi50: number; lo80: number; hi80: number };
  termEvidence: TermEvidence[];
  holdouts: HoldoutLine[];
  calibration: CalibrationBin[];
  errorDist: ErrorDist;
  familyBlind: FamilyBlind[];
  probability: ProbabilityScore;
  recal: Recalibration | null;
}

function spearman(xs: number[], ys: number[]): number {
  if (xs.length < 2 || ys.length < 2) return 0;
  const rankOf = (values: number[]): number[] => {
    const order = values.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const ranks = new Array<number>(values.length);
    order.forEach(([, idx], r) => {
      ranks[idx] = r;
    });
    return ranks;
  };
  const rx = rankOf(xs);
  const ry = rankOf(ys);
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
  const pairs = predicted
    .map((p, i) => [finiteOr(p, actual[i] ?? 0), actual[i] ?? 0] as [number, number])
    .filter(([, a]) => Number.isFinite(a));
  const errs = pairs.map(([p, a]) => Math.abs(p - a));
  return {
    id,
    label,
    medianAbsLogErr: round4(median(errs)),
    meanAbsLogErr: round4(errs.length > 0 ? errs.reduce((s, v) => s + v, 0) / errs.length : 0),
    spearman: round4(spearman(pairs.map(([p]) => p), pairs.map(([, a]) => a))),
  };
}

interface VariantSpec {
  contKeys: ContKey[];
  pooling: boolean;
  slopes: boolean;
  loss: LossKind;
}

function looVariant(rows: TrainRow[], variant: VariantSpec, pen: Penalties): number[] {
  if (rows.length < 3) {
    const centre = median(rows.map((r) => r.y));
    return rows.map(() => centre);
  }
  const spec = buildSpec(rows, variant.contKeys, variant.pooling, variant.slopes);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  const all = rows.map((_, i) => i);
  const warm = irlsFit(prep, ys, all, pen, variant.loss);
  return rows.map((_, i) => {
    const trainIdx = all.filter((j) => j !== i);
    const beta = irlsFit(prep, ys, trainIdx, pen, variant.loss, { warm, epsStart: 0.05 });
    return finiteOr(predictRow(beta, prep, i), ys[i]!);
  });
}

/** Headline leave-one-out: recalibration refitted inside every fold. */
function looHeadline(rows: TrainRow[], pen: Penalties): { raw: number[]; recal: number[] } {
  const spec = buildSpec(rows, [...CONT_KEYS], true, true);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  const all = rows.map((_, i) => i);
  const fullBeta = blendedFit(prep, ys, all, pen);
  const raw: number[] = [];
  const recal: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const trainIdx = all.filter((j) => j !== i);
    const beta = blendedFit(prep, ys, trainIdx, pen, fullBeta);
    const rawPred = finiteOr(predictRow(beta, prep, i), ys[i]!);
    raw.push(rawPred);
    const corr = recalForTrain(prep, ys, trainIdx, pen, beta);
    recal.push(finiteOr(applyRecalibration(corr, rawPred, rows[i]!.family), rawPred));
  }
  return { raw, recal };
}

function fiveFoldPredictions(rows: TrainRow[], pen: Penalties): number[] {
  const spec = buildSpec(rows, [...CONT_KEYS], true, true);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  const out = new Array<number>(rows.length).fill(0);
  for (let fold = 0; fold < 5; fold++) {
    const trainIdx = rows.map((_, i) => i).filter((i) => i % 5 !== fold);
    const beta = blendedFit(prep, ys, trainIdx, pen);
    const corr = recalForTrain(prep, ys, trainIdx, pen, beta);
    for (let i = 0; i < rows.length; i++) {
      if (i % 5 === fold) out[i] = finiteOr(applyRecalibration(corr, predictRow(beta, prep, i), rows[i]!.family), ys[i]!);
    }
  }
  return out;
}

/** Global median mcap/TVL, leave-one-out: the no-model baseline. */
function globalRatioLoo(comparables: SnapshotProtocol[]): number[] {
  return comparables.map((held) => {
    const ratios = comparables.filter((p) => p.slug !== held.slug).map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
    return Math.log(held.tvl_usd) + median(ratios);
  });
}

/** Category-median multiple with credibility blending, LOO. */
function categoryMultipleLoo(comparables: SnapshotProtocol[]): number[] {
  const clampMult = (n: number) => clamp(n, 0.05, 1.5);
  return comparables.map((held) => {
    const train = comparables.filter((p) => p.slug !== held.slug);
    const globalMult = clampMult(median(train.map((p) => p.mcap_usd! / p.tvl_usd)));
    const ownRatios = train.filter((p) => categoryKey(p.category) === categoryKey(held.category)).map((p) => p.mcap_usd! / p.tvl_usd);
    const n = ownRatios.length;
    const own = n > 0 ? clampMult(median(ownRatios)) : globalMult;
    const multiple = globalMult + (n / (n + 5)) * (own - globalMult);
    return Math.log(Math.max(held.tvl_usd * multiple, 1));
  });
}

function peerDistanceOf(a: Features, aFam: string, aCat: string, b: Features, bFam: string, bCat: string): number {
  let d = Math.abs(a.lt - b.lt) + Math.abs((a.relGrowth ?? 0) - (b.relGrowth ?? 0)) / 25 + Math.abs(a.logAge - b.logAge) * 0.5;
  d += aFam === bFam ? 0 : 1.2;
  if (aCat === bCat) d -= 0.5;
  return d;
}

/** Seven-peer median multiple, leave-one-out (the board's cross-check, scored blind). */
function peerMedianLoo(rows: TrainRow[], comparables: SnapshotProtocol[]): number[] {
  return rows.map((held, hi) => {
    const scored = rows
      .map((r, j) => ({ r, j, c: comparables[j]! }))
      .filter(({ j, c }) => j !== hi && c.mcap_usd! / Math.max(1, c.tvl_usd) >= 0.005 && c.mcap_usd! / Math.max(1, c.tvl_usd) <= 200)
      .map(({ r, c }) => ({ c, d: peerDistanceOf(held.f, held.family, held.category, r.f, r.family, r.category) }))
      .sort((a, b) => a.d - b.d || (a.c.slug < b.c.slug ? -1 : 1))
      .slice(0, 7);
    const mults = scored.map(({ c }) => c.mcap_usd! / Math.max(1, c.tvl_usd));
    const med = mults.length > 0 ? median(mults) : 0.1;
    return Math.log(Math.max(comparables[hi]!.tvl_usd * med, 1));
  });
}

/**
 * AUC and Brier for "traded multiple above 1x TVL", scored from
 * leave-one-out predictions. Brier uses Platt logistic calibration
 * cross-fitted in 5 folds over the LOO predictions.
 */
function probabilityScore(rows: TrainRow[], looPred: number[]): ProbabilityScore {
  const n = rows.length;
  const fallback: ProbabilityScore = { event: 'traded multiple above 1x TVL', n, baseRate: 0, auc: 0.5, brier: 0, nullBrier: 0, brierSkill: 0 };
  if (n < 10) return fallback;
  const score = rows.map((r, i) => looPred[i]! - r.f.lt);
  const actual = rows.map((r) => (r.y > r.f.lt ? 1 : 0));
  const positives = actual.reduce((s, v) => s + v, 0);
  if (positives === 0 || positives === n) return { ...fallback, baseRate: round4(positives / n) };
  const order = score.map((v, i) => [v, i] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ranks = new Array<number>(n);
  order.forEach(([, idx], r) => {
    ranks[idx] = r;
  });
  let rankSumPos = 0;
  for (let i = 0; i < n; i++) if (actual[i] === 1) rankSumPos += ranks[i]!;
  const auc = (rankSumPos - (positives * (positives - 1)) / 2) / (positives * (n - positives));
  const sigmoid = (z: number): number => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
  // Platt scaling by Newton iterations on the two-parameter
  // logistic map score -> P(multiple above 1x). Fitted per
  // cross-fit fold below so the Brier score stays blind.
  const fitPlatt = (idx: number[]): { a: number; b: number } => {
    let a = 0;
    let b = 1;
    for (let iter = 0; iter < 60; iter++) {
      let gradA = 0;
      let gradB = 0;
      let hAA = 1e-6;
      let hAB = 0;
      let hBB = 1e-6;
      for (const i of idx) {
        const p = sigmoid(a + b * score[i]!);
        const err = p - actual[i]!;
        const w = Math.max(p * (1 - p), 1e-9);
        gradA += err;
        gradB += err * score[i]!;
        hAA += w;
        hAB += w * score[i]!;
        hBB += w * score[i]! * score[i]!;
      }
      const det = hAA * hBB - hAB * hAB;
      if (!(Math.abs(det) > 1e-12)) break;
      a -= (hBB * gradA - hAB * gradB) / det;
      b -= (hAA * gradB - hAB * gradA) / det;
      if (!Number.isFinite(a) || !Number.isFinite(b)) return { a: 0, b: 1 };
    }
    return { a, b };
  };
  let brierSum = 0;
  for (let fold = 0; fold < 5; fold++) {
    const trainIdx = rows.map((_, i) => i).filter((i) => i % 5 !== fold);
    const { a, b } = fitPlatt(trainIdx);
    for (let i = 0; i < n; i++) {
      if (i % 5 !== fold) continue;
      const p = sigmoid(a + b * score[i]!);
      brierSum += (p - actual[i]!) ** 2;
    }
  }
  const brier = brierSum / n;
  const baseRate = positives / n;
  const nullBrier = actual.reduce((s, v) => s + (baseRate - v) ** 2, 0) / n;
  return {
    event: 'traded multiple above 1x TVL',
    n,
    baseRate: round4(baseRate),
    auc: round4(clamp(auc, 0, 1)),
    brier: round4(brier),
    nullBrier: round4(nullBrier),
    brierSkill: round4(nullBrier > 0 ? 1 - brier / nullBrier : 0),
  };
}

/**
 * The shipped band rule: family residual quantiles mixed toward
 * the global quantiles with weight n/(n+2), widened 18% around
 * each band's centre. `exclude` drops one residual (honest
 * coverage); -1 keeps all (the board's bands).
 */
function bandFromResiduals(
  family: string,
  rows: TrainRow[],
  residuals: number[],
  exclude: number,
): { lo50: number; hi50: number; lo80: number; hi80: number; n: number } {
  // Two residual pools: every blind residual, and the family's
  // own. The shipped band mixes family quantiles toward global
  // ones with credibility weight n/(n+2) once the family has at
  // least five residuals, then widens both intervals 18% about
  // their centres — the widening is what makes the honest
  // coverage land near its label.
  const globalPool: number[] = [];
  const familyPool: number[] = [];
  residuals.forEach((r, i) => {
    if (i === exclude) return;
    globalPool.push(r);
    if (rows[i]!.family === family) familyPool.push(r);
  });
  const widen = (lo: number, hi: number): [number, number] => {
    const centre = (lo + hi) / 2;
    return [centre + (lo - centre) * 1.18, centre + (hi - centre) * 1.18];
  };
  const globalQ = {
    lo50: quantile(globalPool, 0.25),
    hi50: quantile(globalPool, 0.75),
    lo80: quantile(globalPool, 0.1),
    hi80: quantile(globalPool, 0.9),
  };
  if (familyPool.length < 5) {
    const [lo50, hi50] = widen(globalQ.lo50, globalQ.hi50);
    const [lo80, hi80] = widen(globalQ.lo80, globalQ.hi80);
    return { lo50: round4(lo50), hi50: round4(hi50), lo80: round4(lo80), hi80: round4(hi80), n: familyPool.length };
  }
  const w = familyPool.length / (familyPool.length + 2);
  const blendQ = (q: number, globalValue: number): number => w * quantile(familyPool, q) + (1 - w) * globalValue;
  const [lo50, hi50] = widen(blendQ(0.25, globalQ.lo50), blendQ(0.75, globalQ.hi50));
  const [lo80, hi80] = widen(blendQ(0.1, globalQ.lo80), blendQ(0.9, globalQ.hi80));
  return { lo50: round4(lo50), hi50: round4(hi50), lo80: round4(lo80), hi80: round4(hi80), n: familyPool.length };
}

/**
 * Leave-one-family-out: price every comparable of a family with a
 * model trained on all other families (family and category
 * effects for the held-out family are unseen, so they price at
 * the pooled centre). The harshest transportability check the
 * snapshot supports — it asks whether the model travels to a
 * corner of the market it has never seen.
 */
function leaveOneFamilyOut(rows: TrainRow[], pen: Penalties): number[] {
  const spec = buildSpec(rows, [...CONT_KEYS], true, true);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  const out = new Array<number>(rows.length).fill(0);
  const families = [...new Set(rows.map((r) => r.family))].sort();
  for (const fam of families) {
    const trainIdx = rows.map((_, i) => i).filter((i) => rows[i]!.family !== fam);
    const heldIdx = rows.map((_, i) => i).filter((i) => rows[i]!.family === fam);
    if (trainIdx.length < 20 || heldIdx.length === 0) {
      for (const i of heldIdx) out[i] = ys[i]!;
      continue;
    }
    const beta = blendedFit(prep, ys, trainIdx, pen);
    const corr = recalForTrain(prep, ys, trainIdx, pen, beta);
    for (const i of heldIdx) out[i] = finiteOr(applyRecalibration(corr, predictRow(beta, prep, i), rows[i]!.family), ys[i]!);
  }
  return out;
}

export function runBacktest(comparables: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats, model: FittedModel): Backtest {
  const usable = comparables
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const rows = toTrainRows(usable, snapshot, stats);
  const ys = rows.map((r) => r.y);
  const pen = model.penalties;
  const full: VariantSpec = { contKeys: [...CONT_KEYS], pooling: true, slopes: true, loss: 'l1' };

  const loo = rows.length >= 20 ? looHeadline(rows, pen) : { raw: looVariant(rows, full, pen), recal: looVariant(rows, full, pen) };
  const looRawPred = loo.raw;
  const looPred = loo.recal;
  const boardRecal = rows.length >= 20 ? fitRecalibration(looRawPred, ys, rows.map((r) => r.family)) : null;
  const fivePred = fiveFoldPredictions(rows, pen);
  const lofoPred = rows.length >= 30 ? leaveOneFamilyOut(rows, pen) : fivePred;
  const globalPred = globalRatioLoo(usable);
  const catMultPred = categoryMultipleLoo(usable);
  const peerPred = peerMedianLoo(rows, usable);
  const huberPred = looVariant(rows, { contKeys: [...CONT_KEYS], pooling: true, slopes: true, loss: 'huber' }, pen);
  const noPoolPred = looVariant(rows, { contKeys: [...CONT_KEYS], pooling: false, slopes: false, loss: 'l1' }, pen);
  const noSlopePred = looVariant(rows, { contKeys: [...CONT_KEYS], pooling: true, slopes: false, loss: 'l1' }, pen);
  const noGrowthPred = looVariant(
    rows,
    { contKeys: CONT_KEYS.filter((k) => k !== 'tanhRel' && k !== 'tideTerm' && k !== 'relLog' && k !== 'relTide'), pooling: true, slopes: true, loss: 'l1' },
    pen,
  );
  const noTidePred = looVariant(
    rows,
    { contKeys: CONT_KEYS.filter((k) => k !== 'tideTerm' && k !== 'relTide'), pooling: true, slopes: true, loss: 'l1' },
    pen,
  );
  const noCurvePred = looVariant(
    rows,
    { contKeys: CONT_KEYS.filter((k) => k !== 'lt2' && k !== 'lt3'), pooling: true, slopes: true, loss: 'l1' },
    pen,
  );
  // Penalty-neighbourhood sensitivity: the shipped point should
  // sit on a plateau, not a spike. Each line doubles or halves
  // one penalty group and re-scores raw leave-one-out.
  const neighbour = (patch: Partial<Penalties>): Penalties => ({ ...pen, ...patch });
  const sensAgePred = looVariant(rows, full, neighbour({ age: pen.age * 2 }));
  const sensShapePred = looVariant(rows, full, neighbour({ shape: pen.shape * 2 }));
  const sensSlopePred = looVariant(rows, full, neighbour({ slope: pen.slope * 2 }));
  const sensCatPred = looVariant(rows, full, neighbour({ category: Math.max(60, Math.round(pen.category / 2)) }));

  const headline = summarise('full', 'This entry (median fit + recalibration)', looPred, ys);
  const rawHeadline = summarise('raw', 'Without recalibration', looRawPred, ys);
  const lines: BacktestLine[] = [
    headline,
    summarise('fivefold', '5-fold holdout (25-26 held out)', fivePred, ys),
    summarise('lofo', 'Leave-one-family-out (whole family unseen)', lofoPred, ys),
    rawHeadline,
    summarise('notide', 'Without tide terms (9-term variant)', noTidePred, ys),
    summarise('noslope', 'Without family slopes', noSlopePred, ys),
    summarise('nogrowth', 'Without growth terms', noGrowthPred, ys),
    summarise('nocurve', 'Linear size (no curve)', noCurvePred, ys),
    summarise('nopool', 'Without pooling', noPoolPred, ys),
    summarise('huber', 'Huber mean loss instead of median', huberPred, ys),
    summarise('sens-age', 'Sensitivity: age penalty x2 (raw)', sensAgePred, ys),
    summarise('sens-shape', 'Sensitivity: shape penalty x2 (raw)', sensShapePred, ys),
    summarise('sens-slope', 'Sensitivity: slope penalty x2 (raw)', sensSlopePred, ys),
    summarise('sens-category', 'Sensitivity: category penalty /2 (raw)', sensCatPred, ys),
    summarise('peer-median', 'Seven-peer median multiple', peerPred, ys),
    summarise('cat-multiple', 'Category-median multiple (blended)', catMultPred, ys),
    summarise('global-ratio', 'Global ratio baseline', globalPred, ys),
  ];

  const relevantIdx = usable.map((p, i) => (isRelevantComparable(p) ? i : -1)).filter((i) => i >= 0);
  const relErrs = relevantIdx.map((i) => Math.abs(looPred[i]! - ys[i]!));
  const relevantMedian = round4(median(relErrs));
  const relevantMean = round4(relErrs.length > 0 ? relErrs.reduce((s, v) => s + v, 0) / relErrs.length : 0);

  const residuals = new Map<string, number>();
  const looPredictions = new Map<string, number>();
  usable.forEach((p, i) => {
    residuals.set(p.slug, round6(ys[i]! - looPred[i]!));
    looPredictions.set(p.slug, looPred[i]!);
  });
  const residualList = usable.map((_, i) => ys[i]! - looPred[i]!);
  const globalBand = {
    lo50: round4(quantile(residualList, 0.25)),
    hi50: round4(quantile(residualList, 0.75)),
    lo80: round4(quantile(residualList, 0.1)),
    hi80: round4(quantile(residualList, 0.9)),
  };

  let cover50Hits = 0;
  let cover80Hits = 0;
  for (let i = 0; i < residualList.length; i++) {
    const others = residualList.filter((_, j) => j !== i);
    const r = residualList[i]!;
    if (r >= quantile(others, 0.25) && r <= quantile(others, 0.75)) cover50Hits++;
    if (r >= quantile(others, 0.1) && r <= quantile(others, 0.9)) cover80Hits++;
  }
  let famCover50Hits = 0;
  let famCover80Hits = 0;
  const famCoverMap = new Map<string, { n: number; h50: number; h80: number }>();
  for (let i = 0; i < residualList.length; i++) {
    const band = bandFromResiduals(rows[i]!.family, rows, residualList, i);
    const r = residualList[i]!;
    const entry = famCoverMap.get(rows[i]!.family) ?? { n: 0, h50: 0, h80: 0 };
    entry.n++;
    if (r >= band.lo50 && r <= band.hi50) {
      famCover50Hits++;
      entry.h50++;
    }
    if (r >= band.lo80 && r <= band.hi80) {
      famCover80Hits++;
      entry.h80++;
    }
    famCoverMap.set(rows[i]!.family, entry);
  }
  const famCoverByFamily = [...famCoverMap.entries()]
    .map(([family, e]) => ({
      family,
      n: e.n,
      cover50: round4(e.n > 0 ? e.h50 / e.n : 0),
      cover80: round4(e.n > 0 ? e.h80 / e.n : 0),
    }))
    .sort((a, b) => (a.family < b.family ? -1 : 1));
  const absErrs = residualList.map((r) => Math.abs(r));
  const errorDist: ErrorDist = {
    bins: [
      { label: 'within x1.5', n: absErrs.filter((e) => e <= Math.log(1.5)).length },
      { label: 'x1.5-x2', n: absErrs.filter((e) => e > Math.log(1.5) && e <= Math.log(2)).length },
      { label: 'x2-x3.3', n: absErrs.filter((e) => e > Math.log(2) && e <= 1.2).length },
      { label: 'x3.3-x5', n: absErrs.filter((e) => e > 1.2 && e <= Math.log(5)).length },
      { label: 'x5-x10', n: absErrs.filter((e) => e > Math.log(5) && e <= Math.log(10)).length },
      { label: 'beyond x10', n: absErrs.filter((e) => e > Math.log(10)).length },
    ],
    p25: round4(quantile(absErrs, 0.25)),
    p50: round4(quantile(absErrs, 0.5)),
    p75: round4(quantile(absErrs, 0.75)),
    p90: round4(quantile(absErrs, 0.9)),
    within2x: round4(absErrs.length > 0 ? absErrs.filter((e) => e <= Math.log(2)).length / absErrs.length : 0),
    within5x: round4(absErrs.length > 0 ? absErrs.filter((e) => e <= Math.log(5)).length / absErrs.length : 0),
    cover50: round4(residualList.length > 0 ? cover50Hits / residualList.length : 0),
    cover80: round4(residualList.length > 0 ? cover80Hits / residualList.length : 0),
    famCover50: round4(residualList.length > 0 ? famCover50Hits / residualList.length : 0),
    famCover80: round4(residualList.length > 0 ? famCover80Hits / residualList.length : 0),
    famCoverByFamily,
  };

  const baselineMedian = lines.find((l) => l.id === 'global-ratio')!.medianAbsLogErr;
  const holdoutOf = (id: string, label: string, pred: number[], note: string): HoldoutLine => {
    const line = summarise(id, label, pred, ys);
    return {
      id,
      label,
      n: ys.length,
      medianAbsLogErr: line.medianAbsLogErr,
      meanAbsLogErr: line.meanAbsLogErr,
      spearman: line.spearman,
      typicalMultiple: round4(Math.exp(line.medianAbsLogErr)),
      baselineMedian,
      beatsBaseline: line.medianAbsLogErr < baselineMedian,
      note,
    };
  };
  const holdouts: HoldoutLine[] = [
    holdoutOf('loo', 'Holdout 1 - leave-one-out', looPred, 'Each traded protocol priced by a model that never saw it; recalibration refitted inside every fold on cross-fitted pairs.'),
    holdoutOf('fivefold', 'Holdout 2 - 5-fold blocks', fivePred, 'Blocks of 25-26 held out at once.'),
    holdoutOf('lofo', 'Holdout 3 - leave-one-family-out', lofoPred, 'Each family priced by a model trained on every other family; the transportability check.'),
    holdoutOf('relevant', 'Holdout 4 - relevant subset', looPred, 'The leave-one-out prices restricted to comparables that resemble the board (no wrapped/staked/bridged products).'),
  ];
  // The relevant-subset holdout reports its own subset numbers.
  const relPred = relevantIdx.map((i) => looPred[i]!);
  const relYs = relevantIdx.map((i) => ys[i]!);
  const relLine = summarise('relevant', 'relevant', relPred, relYs);
  holdouts[3] = {
    ...holdouts[3]!,
    n: relYs.length,
    medianAbsLogErr: relLine.medianAbsLogErr,
    meanAbsLogErr: relLine.meanAbsLogErr,
    spearman: relLine.spearman,
    typicalMultiple: round4(Math.exp(relLine.medianAbsLogErr)),
    beatsBaseline: relLine.medianAbsLogErr < baselineMedian,
  };

  const dropPred = (drop: ContKey[]): number[] =>
    looVariant(rows, { contKeys: CONT_KEYS.filter((k) => !drop.includes(k)), pooling: true, slopes: true, loss: 'l1' }, pen);
  const termDefs: { id: string; label: string; pred: number[]; coefKey: ContKey | null; penalty: number; vsRecal?: boolean }[] = [
    { id: 'size', label: 'Size - ln TVL + cubic curve', pred: noCurvePred, coefKey: 'lt', penalty: pen.lt },
    { id: 'recalibration', label: 'Median recalibration', pred: looRawPred, coefKey: null, penalty: 0, vsRecal: true },
    { id: 'tide', label: 'Tide level + growth x tide', pred: noTidePred, coefKey: 'tideTerm', penalty: pen.growth },
    { id: 'growth-excess', label: 'Growth vs tide (tanh + log shape)', pred: dropPred(['tanhRel', 'relLog']), coefKey: 'tanhRel', penalty: pen.growth },
    { id: 'ltdevcat', label: 'Within-category size deviation', pred: dropPred(['ltDevCat']), coefKey: 'ltDevCat', penalty: pen.ltDev },
    { id: 'agerellog', label: 'Age x growth shape', pred: dropPred(['ageRelLog']), coefKey: 'ageRelLog', penalty: pen.extra },
    { id: 'ltdevfam', label: 'Within-family size deviation', pred: dropPred(['ltDevFam']), coefKey: 'ltDevFam', penalty: pen.extra },
    { id: 'slopes', label: 'Family size slopes', pred: noSlopePred, coefKey: null, penalty: pen.slope },
    { id: 'age', label: 'Age (both terms)', pred: dropPred(['logAge', 'ageMissing']), coefKey: 'logAge', penalty: pen.age },
    { id: 'catrank', label: 'Category rank', pred: dropPred(['tvlPctCat']), coefKey: 'tvlPctCat', penalty: pen.pct },
    { id: 'pooling', label: 'Pooling (family+category)', pred: noPoolPred, coefKey: null, penalty: pen.family },
    { id: 'median-loss', label: 'Median loss (vs Huber)', pred: huberPred, coefKey: null, penalty: 0 },
  ];
  const termEvidence: TermEvidence[] = termDefs.map((def) => {
    const without = summarise(def.id, def.label, def.pred, ys).medianAbsLogErr;
    const cost = round4(without - (def.vsRecal ? headline.medianAbsLogErr : rawHeadline.medianAbsLogErr));
    return {
      id: def.id,
      label: def.label,
      coef: def.coefKey === null ? null : round4(model.coef[def.coefKey]),
      penalty: def.penalty,
      looWithout: without,
      cost,
      verdict:
        cost >= 0.02
          ? 'earns its place'
          : cost >= 0.002
            ? 'small but positive'
            : cost > -0.002
              ? 'near zero - kept for structure'
              : 'costs accuracy - flagged',
    };
  });

  // Calibration: sort blind predictions, split into deciles,
  // and compare each decile's median prediction with its median
  // actual. Ratios away from 1 are printed as measured.
  const sortedPairs = looPred
    .map((p, i) => ({ pred: p, actual: ys[i]! }))
    .sort((x, y) => x.pred - y.pred || x.actual - y.actual);
  const calibration: CalibrationBin[] = [];
  const binCount = Math.min(10, Math.max(1, Math.floor(sortedPairs.length / 8)));
  for (let b = 0; b < binCount; b++) {
    const from = Math.floor((b * sortedPairs.length) / binCount);
    const to = Math.floor(((b + 1) * sortedPairs.length) / binCount);
    const slice = sortedPairs.slice(from, to);
    if (slice.length === 0) continue;
    const medPred = median(slice.map((x) => x.pred));
    const medActual = median(slice.map((x) => x.actual));
    calibration.push({
      bin: b + 1,
      n: slice.length,
      medianPredicted: Math.round(safeExp(medPred)),
      medianActual: Math.round(safeExp(medActual)),
      ratio: round4(safeExp(medActual - medPred)),
    });
  }

  // Per-family blind accuracy: families with fewer than three
  // comparables are omitted rather than reported on noise.
  const familyBlind: FamilyBlind[] = [...new Set(rows.map((r) => r.family))]
    .sort()
    .flatMap((family) => {
      const idx = rows.flatMap((r, i) => (r.family === family ? [i] : []));
      if (idx.length < 3) return [];
      const med = round4(median(idx.map((i) => Math.abs(looPred[i]! - ys[i]!))));
      return [
        {
          family,
          n: idx.length,
          medianAbsLogErr: med,
          typicalMultiple: round4(Math.exp(med)),
          spearman: round4(spearman(idx.map((i) => looPred[i]!), idx.map((i) => ys[i]!))),
        },
      ];
    });

  return {
    n: usable.length,
    relevantN: relevantIdx.length,
    lines,
    relevantMedian,
    relevantMean,
    residuals,
    looPredictions,
    globalBand,
    termEvidence,
    holdouts,
    calibration,
    errorDist,
    familyBlind,
    probability: probabilityScore(rows, looPred),
    recal: boardRecal,
  };
}

// ------------------------------------------------------------------
// Evidence layer. Everything below reprices or re-reads the fitted
// model; nothing feeds back into value or rank. Peers cross-check
// the price, scenarios move the TVL path, triggers state the
// levels at which the row's claim breaks, readiness scores launch
// ripeness separately from value, and risk flags name what the
// snapshot can see — what it cannot see becomes dated manual
// verification steps instead of invented numbers.
// ------------------------------------------------------------------

export interface PeerInfo {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
  distance: number;
  blind_miss_x: number | null;
}

export interface PeerCheck {
  value_usd: number;
  multiple: number;
  deviation: number;
  peers: PeerInfo[];
}

/**
 * Seven nearest traded peers by size, growth-vs-tide and age,
 * with a family/category affinity. A token trading below 0.005x
 * its TVL is effectively untraded (a dead listing, not a price)
 * and one above 200x is a data artifact; both are filtered out
 * before the median is taken, so fake trades cannot price a peer.
 */
function peerCheckFor(
  p: SnapshotProtocol,
  f: Features,
  comparables: SnapshotProtocol[],
  compFeatures: Map<string, Features>,
  modelValueUsd: number,
  blindMissBySlug: Map<string, number>,
): PeerCheck {
  const fam = familyOf(p.category);
  const cat = categoryKey(p.category);
  const scored = comparables
    .filter((c) => c.slug !== p.slug)
    .filter((c) => {
      const mult = (c.mcap_usd ?? 0) / Math.max(1, c.tvl_usd);
      return mult >= 0.005 && mult <= 200;
    })
    .map((c) => {
      const cf = compFeatures.get(c.slug)!;
      return { c, d: peerDistanceOf(f, fam, cat, cf, familyOf(c.category), categoryKey(c.category)) };
    })
    .sort((a, b) => a.d - b.d || (a.c.slug < b.c.slug ? -1 : 1))
    .slice(0, 7);
  const multiples = scored.map((s) => (s.c.mcap_usd ?? 0) / Math.max(1, s.c.tvl_usd));
  const medMult = multiples.length > 0 ? median(multiples) : 0;
  const value = Math.max(1, Math.round(medMult * Math.max(1, p.tvl_usd)));
  return {
    value_usd: value,
    multiple: round4(medMult),
    deviation: round4(modelValueUsd / value),
    peers: scored.map((s) => ({
      slug: s.c.slug,
      name: s.c.name,
      tvl_usd: s.c.tvl_usd,
      mcap_usd: s.c.mcap_usd ?? 0,
      multiple: round4((s.c.mcap_usd ?? 0) / Math.max(1, s.c.tvl_usd)),
      distance: round4(s.d),
      blind_miss_x: blindMissBySlug.has(s.c.slug) ? round2(Math.exp(blindMissBySlug.get(s.c.slug)!)) : null,
    })),
  };
}

export interface Readiness {
  score: number;
  band: 'High' | 'Medium' | 'Early';
  parts: { age: number; scale: number; momentum: number; tokenization: number; breadth: number };
}

/**
 * Launch readiness, separate from value: how ripe a protocol
 * looks for a launch (tokenless age, scale among rankable peers,
 * momentum vs tide, the category's tokenization norm, chain
 * breadth). It never predicts whether or when a token comes.
 */
function readinessOf(p: SnapshotProtocol, f: Features, stats: SnapshotStats, rankableTvls: number[]): Readiness {
  // Five ripeness signals, each squashed to [0,1] before weighting:
  // how long the protocol has run tokenless, where its TVL sits
  // among rankable peers, whether it is outgrowing its category
  // tide, how tokenized its category already is, and how many
  // chains it spans.
  const parts = {
    age: clamp(f.logAge / Math.log1p(5), 0, 1),
    scale: rankableTvls.length > 0 ? rankableTvls.filter((v) => v <= p.tvl_usd).length / rankableTvls.length : 0.5,
    momentum: f.relGrowth === null ? 0.4 : clamp(0.5 + 0.5 * Math.tanh(f.relGrowth / 30), 0, 1),
    tokenization: clamp(stats.tokenShareByCategory.get(categoryKey(p.category)) ?? 0, 0, 1),
    breadth: clamp(p.chains.length / 4, 0, 1),
  };
  const weighted = 0.25 * parts.age + 0.25 * parts.scale + 0.2 * parts.momentum + 0.2 * parts.tokenization + 0.1 * parts.breadth;
  const score = Math.round(100 * weighted);
  return {
    score,
    band: score >= 65 ? 'High' : score >= 45 ? 'Medium' : 'Early',
    parts: {
      age: round4(parts.age),
      scale: round4(parts.scale),
      momentum: round4(parts.momentum),
      tokenization: round4(parts.tokenization),
      breadth: round4(parts.breadth),
    },
  };
}

export interface RiskFlag {
  id: string;
  label: string;
  detail: string;
  weight: number;
}

function moneyShort(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function riskFlagsOf(p: SnapshotProtocol, f: Features, peer: PeerCheck, familyMissX: number): RiskFlag[] {
  const flags: RiskFlag[] = [];
  if (p.tvl_usd < 10_000_000) {
    flags.push({
      id: 'thin-tvl',
      label: 'Thin TVL base',
      detail: `At ${moneyShort(p.tvl_usd)} this protocol sits just above the snapshot's $5M floor, so a single deposit or withdrawal can move both its price and its rank. Read the implied value as a wide range rather than a point estimate.`,
      weight: 1,
    });
  }
  if (p.change_7d !== null && p.change_7d > 60) {
    flags.push({
      id: 'surge',
      label: 'Anomalous 7-day surge',
      detail: `Seven-day TVL growth of ${p.change_7d.toFixed(1)}% against a ${f.tide.toFixed(1)}% category tide is far outside the normal band. Nothing in the snapshot separates organic inflows from incentive-driven or wash flows, so trace where the money came from before farming into it.`,
      weight: 2,
    });
  }
  if (p.change_7d !== null && p.change_7d < -40) {
    flags.push({
      id: 'bleed',
      label: 'Sharp 7-day outflow',
      detail: `TVL dropped ${Math.abs(p.change_7d).toFixed(1)}% in a week while the category tide sat at ${f.tide.toFixed(1)}%. Capital is heading for the exit; only farm this if the outflow has a dated explanation that is not structural.`,
      weight: 2,
    });
  }
  if (p.change_7d === null) {
    flags.push({
      id: 'stale',
      label: '7-day change unreported',
      detail: 'No 7-day change is reported for this protocol, so every growth term prices it as if it moved with the category tide. Pull the live TVL series and confirm the level before committing capital.',
      weight: 1,
    });
  }
  if (peer.deviation > 2.5 || peer.deviation < 0.4) {
    flags.push({
      id: 'peer-gap',
      label: 'Model and peers disagree',
      detail: `Model and peers disagree by ${peer.deviation.toFixed(2)}x: the seven nearest traded peers imply a materially different price. Something the snapshot does not carry is missing from one of the two — find out what before farming.`,
      weight: 2,
    });
  }
  if (p.chains.length <= 1) {
    flags.push({
      id: 'single-chain',
      label: 'Single-chain concentration',
      detail: `Every counted dollar of TVL sits on ${p.chains[0] ?? 'one chain'}, so a chain outage, bridge failure or gas spike hits the entire position at once. Size the farm for that concentration.`,
      weight: 1,
    });
  }
  if (f.ageDays !== null && f.ageDays < 180) {
    flags.push({
      id: 'young',
      label: 'Tracked for under six months',
      detail: `Only ${f.ageDays} days of tracked history precede the snapshot. Short records price noisier and launch norms are unproven at this age, so demand a larger margin of safety than the band alone suggests.`,
      weight: 1,
    });
  }
  if (familyMissX > 4) {
    flags.push({
      id: 'weak-family',
      label: 'Weak-evidence family',
      detail: `Blind tests miss this family by a typical x${familyMissX.toFixed(2)}, well above the board average. The band, not the point value, is the honest price for this row.`,
      weight: 1,
    });
  }
  return flags;
}

// ------------------------------------------------------------------
// Scenarios, invalidation triggers, sensitivity. Scenarios move
// the TVL path and hold the 7-day change at its snapshot value:
// the traded data prices recent surges at lower multiples
// (mean-reverting growth coefficients), so a scenario that pushed
// growth up would price down through this model. Moving TVL keeps
// bear/base/bull ordered by the size elasticity the data
// supports; a growth-regime break is an invalidation trigger
// instead.
// ------------------------------------------------------------------

export interface Scenario {
  id: 'bear' | 'base' | 'bull';
  label: string;
  value_usd: number;
  rank: number;
  assumption: string;
}

export interface Trigger {
  label: string;
  level: string;
  distance: string;
  action: string;
}

function valueAt(model: FittedModel, p: SnapshotProtocol, asOf: string, stats: SnapshotStats, tvlMult: number, changeOverride?: number): number {
  const f = featuresOf(p, asOf, stats, { tvl: Math.max(1, p.tvl_usd * tvlMult), ...(changeOverride !== undefined ? { change: changeOverride } : {}) });
  return Math.max(1, Math.round(safeExp(logImplied(model, f, familyOf(p.category), categoryKey(p.category)))));
}

function rankOfValue(sortedDesc: number[], value: number): number {
  let lo = 0;
  let hi = sortedDesc.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (sortedDesc[mid]! > value) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

function scenariosOf(
  model: FittedModel,
  p: SnapshotProtocol,
  f: Features,
  asOf: string,
  stats: SnapshotStats,
  sortedValuesDesc: number[],
  baseValue: number,
  baseRank: number,
): Scenario[] {
  const bearValue = valueAt(model, p, asOf, stats, 0.7);
  const bullValue = valueAt(model, p, asOf, stats, 1.5);
  const changeText = p.change_7d === null ? 'its unreported (tide) level' : `${p.change_7d.toFixed(1)}%`;
  return [
    {
      id: 'bear',
      label: 'Bear',
      value_usd: bearValue,
      rank: rankOfValue(sortedValuesDesc, bearValue),
      assumption: `TVL slides 30% to ${moneyShort(p.tvl_usd * 0.7)} while the 7-day change stays at ${changeText} — the size path alone reprices the row.`,
    },
    {
      id: 'base',
      label: 'Base',
      value_usd: baseValue,
      rank: baseRank,
      assumption: `The snapshot record holds: TVL ${moneyShort(p.tvl_usd)}, 7-day change ${p.change_7d === null ? 'unreported (priced at tide)' : `${p.change_7d.toFixed(1)}%`}, ${f.ageDays === null ? 'age unreported' : `${f.ageDays} days tracked`}.`,
    },
    {
      id: 'bull',
      label: 'Bull',
      value_usd: bullValue,
      rank: rankOfValue(sortedValuesDesc, bullValue),
      assumption: `TVL climbs 50% to ${moneyShort(p.tvl_usd * 1.5)} across the farm window, 7-day change held at ${changeText}.`,
    },
  ];
}

/** TVL multiplier at which the row's value falls to `threshold` (bisection on the model). */
function tvlMultForValue(model: FittedModel, p: SnapshotProtocol, asOf: string, stats: SnapshotStats, threshold: number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let i = 0; i < 22; i++) {
    const mid = (a + b) / 2;
    if (valueAt(model, p, asOf, stats, mid) > threshold) b = mid;
    else a = mid;
  }
  return (a + b) / 2;
}

function triggersOf(
  model: FittedModel,
  p: SnapshotProtocol,
  f: Features,
  asOf: string,
  stats: SnapshotStats,
  sortedValuesDesc: number[],
  rank: number,
  peer: PeerCheck,
): { triggers: Trigger[]; tvlKillUsd: number } {
  const n = sortedValuesDesc.length;
  const targetRank = Math.min(n, rank + 40);
  const threshold = sortedValuesDesc[targetRank - 1] ?? 1;
  const killMult = tvlMultForValue(model, p, asOf, stats, threshold, 0.02, 1);
  const tvlKillUsd = Math.max(1, Math.round(p.tvl_usd * killMult));
  const relNow = f.relGrowth ?? 0;
  const triggers: Trigger[] = [
    {
      label: 'TVL invalidation',
      level: `TVL under ${moneyShort(tvlKillUsd)}`,
      distance: `${((1 - killMult) * 100).toFixed(1)}% of headroom from today's TVL; at that level the model reprices this row to roughly rank ${targetRank}`,
      action: 'Stop adding capital and reassess from scratch — below this line the size thesis that produced the rank no longer holds.',
    },
    {
      label: 'Growth-regime invalidation',
      level: `Two weekly checks in a row with the 7-day change 40 points above the ${categoryKey(p.category)} tide, or 20 points below it`,
      distance: `today it sits at ${relNow >= 0 ? '+' : ''}${relNow.toFixed(1)} points versus tide; either regime means the record being priced has been replaced by a different one`,
      action: 'Pause new deposits until growth is back inside the band for two consecutive checks.',
    },
    {
      label: 'Peer invalidation',
      level: 'On recheck, peer-median deviation beyond 3.0x or under 0.33x',
      distance: `currently ${peer.deviation.toFixed(2)}x against the seven traded peers`,
      action: 'Treat the price as void and re-verify the off-snapshot risks before farming another dollar.',
    },
    {
      label: 'Record invalidation',
      level: 'DefiLlama records a token for this protocol, or the team announces a launch',
      distance: 'the farm ends and the row moves to claim watch; anything trading under this name before such an announcement stays an impersonation risk',
      action: 'Stop farming for this launch and keep the same wallet ready to claim from.',
    },
  ];
  return { triggers, tvlKillUsd };
}

export interface Sensitivity {
  up_tvl_pct: number | null;
  down_tvl_pct: number | null;
  up_growth_pp: number | null;
}

/** The TVL / growth move that would gain or lose ten ranks, solved through the model. */
function sensitivityOf(model: FittedModel, p: SnapshotProtocol, asOf: string, stats: SnapshotStats, sortedValuesDesc: number[], rank: number): Sensitivity {
  let upTvlPct: number | null = null;
  let downTvlPct: number | null = null;
  let upGrowthPp: number | null = null;
  if (rank > 10) {
    const threshold = sortedValuesDesc[rank - 11]!;
    const mult = tvlMultForValue(model, p, asOf, stats, threshold, 1, 40);
    upTvlPct = valueAt(model, p, asOf, stats, 40) > threshold ? round2((mult - 1) * 100) : null;
    const baseChange = p.change_7d ?? 0;
    const gainAt = (delta: number): boolean => valueAt(model, p, asOf, stats, 1, baseChange + delta) > threshold;
    if (gainAt(160) || gainAt(-160)) {
      const dir = gainAt(160) ? 1 : -1;
      let lo = 0;
      let hi = 160 * dir;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (gainAt(mid)) hi = mid;
        else lo = mid;
      }
      upGrowthPp = round2((lo + hi) / 2);
    }
  }
  if (rank + 10 <= sortedValuesDesc.length) {
    const threshold = sortedValuesDesc[rank + 9]!;
    const mult = tvlMultForValue(model, p, asOf, stats, threshold, 0.02, 1);
    downTvlPct = round2((1 - mult) * 100);
  }
  return { up_tvl_pct: upTvlPct, down_tvl_pct: downTvlPct, up_growth_pp: upGrowthPp };
}

// ------------------------------------------------------------------
// Farm plans: six concrete steps with capital, gas and time
// costs, built from the protocol's family playbook, its cheapest
// listed chain and its decision tier. The snapshot carries no
// contract, holder or volume data, so the checks for those risks
// are written as dated manual verification steps — including the
// impersonation check: a protocol that records no token has no
// token to buy, and anything trading under its name is treated
// as a honeypot risk until official channels confirm otherwise.
// ------------------------------------------------------------------

const CHEAP_CHAINS = new Set([
  'Solana', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche', 'BSC', 'Binance', 'Tron', 'Hyperliquid L1',
  'Monad', 'Sui', 'Aptos', 'Near', 'Linea', 'Scroll', 'zkSync Era', 'Mantle', 'Berachain', 'Sonic', 'Unichain',
  'Sei', 'Fantom', 'Celo', 'Gnosis', 'Blast', 'Mode', 'Zora', 'Ink', 'Plume', 'Abstract', 'Story', 'Soneium',
  'World Chain', 'Taiko', 'Rootstock', 'Cardano', 'Stellar', 'Algorand', 'Hedera', 'Tezos', 'Flow', 'ICP',
  'TON', 'Cosmos', 'Osmosis', 'Injective', 'Aurora', 'Cronos', 'Kaia', 'Astar', 'Moonbeam', 'Kava', 'Metis', 'Boba',
]);

function primaryChainOf(p: SnapshotProtocol): { chain: string; gasPerTx: number; gasNote: string } {
  const cheap = p.chains.find((c) => CHEAP_CHAINS.has(c));
  if (cheap !== undefined) return { chain: cheap, gasPerTx: 0.3, gasNote: `gas on ${cheap} runs a few cents to ~$0.30 a transaction at snapshot-era prices` };
  const chain = p.chains[0] ?? 'Ethereum';
  if (chain === 'Ethereum') return { chain, gasPerTx: 12, gasNote: 'Ethereum mainnet gas runs ~$5-25 a transaction: batch actions weekly and avoid peak hours' };
  return { chain, gasPerTx: 1.5, gasNote: `budget ~$1-3 a transaction on ${chain} and confirm live gas before the first deposit` };
}

export interface FarmPlan {
  steps: string[];
  capital_usd: number;
  gas_usd: number;
  total_usd: number;
  tx_count: number;
  minutes_per_week: number;
  weeks: number;
  primary_chain: string;
  gas_note: string;
  gate_date: string;
}

function coreActionOf(p: SnapshotProtocol, capital: number): { action: string; cadence: string; guard: string } {
  // One playbook per family: the core usage loop a genuine early
  // user would run, the weekly cadence that keeps the record
  // alive, and the guardrail that caps the downside. Amounts are
  // the row's capital tier, so the plan scales with the decision.
  const fam = familyOf(p.category);
  const amt = moneyShort(capital);
  switch (fam) {
    case 'Trading & Markets':
      return {
        action: `Put roughly 70% of the ${amt} into two-sided liquidity in the deepest pool and trade with the rest: three to five genuine swaps a week in varied sizes, with the LP position left in place between them so the record reads as sustained use rather than a single deposit.`,
        cadence: 'Rebalance or top up the LP position once a week, keep swapping through quiet weeks, and keep a dated log of every swap hash and size.',
        guard: 'No single pool gets more than this tier. Compare the LP position against a plain hold every week for impermanent loss, and pull out if pool depth drops a third from your entry week.',
      };
    case 'Credit & Lending':
      return {
        action: `Supply the ${amt} as collateral in the main market, borrow no more than 30% of its value, and repay in full each week. That supply-borrow-repay cycle is the usage record, and the 30% cap leaves a wide liquidation buffer.`,
        cadence: 'Run the cycle weekly with slightly different amounts, claim rewards into the same wallet, and keep the health factor above 1.8 throughout.',
        guard: 'Treat 1.8 as a hard floor for the health factor: set a price alert 25% above the liquidation level and repay immediately if collateral value falls 20% in a week.',
      };
    case 'Yield & Curation':
      return {
        action: `Deposit the ${amt} into the flagship vault or curated strategy and leave it working. Compound or re-deposit rewards weekly so the position shows continuous, growing use instead of a parked test amount.`,
        cadence: 'Compound once a week, move at most a fifth of the position between strategies in any week, and record the vault share balance every Monday.',
        guard: 'Leave the vault if its underlying allocation changes without notice or its TVL falls 30% from your entry week. Curator risk is exactly what you are farming, so it stays capped at this tier.',
      };
    case 'Staking & Restaking':
      return {
        action: `Stake or restake the ${amt} with the protocol's main operator set, choosing operators deliberately instead of taking the default. An active, maintained delegation is the record a launch rewards.`,
        cadence: 'Claim and restake rewards weekly, review operator performance monthly, and rotate at most one operator a month so the record stays continuous.',
        guard: 'Size for the unbonding period: this capital is locked for its duration, so never stake money you might need inside the farm window plus the unbonding delay.',
      };
    case 'Bridges & Chains':
      return {
        action: `Bridge the ${amt} in over the canonical route and actually use it on the far side: at least three genuine transactions in destination applications during week one, then a working balance kept there.`,
        cadence: 'Bridge a small top-up every two weeks, keep using destination applications weekly, and bridge part of the balance back once mid-farm to prove both directions.',
        guard: 'Canonical-route assets only, contract addresses verified from official docs before the first transfer, and never the whole tier in a single transaction.',
      };
    case 'Real-World & Payments':
      return {
        action: `Use the ${amt} the way the product is meant to be used: hold the issued asset, spend through the card, or fund the payment flow — in the ordinary amounts a real user would choose.`,
        cadence: 'Use the product weekly in natural amounts, keep the balance funded, and file statements or receipts next to the on-chain record.',
        guard: 'Issuer and redemption risk sit outside what the snapshot can price. Keep this tier small, read the redemption terms before funding, and exit if those terms change.',
      };
    case 'Stablecoins':
      return {
        action: `Mint or buy ${amt} of the stablecoin through official routes and put it to work: a working balance, stable-pair liquidity with part of it, and ordinary transfers every week.`,
        cadence: 'Keep the balance active weekly, rebalance the stable LP position as pools shift, and watch the peg daily through the farm window.',
        guard: 'If the peg trades below $0.98 for more than a day, exit to a major stablecoin at once — peg risk outranks any launch upside.',
      };
    case 'Bitcoin':
      return {
        action: `Acquire ${amt} of the Bitcoin variant through the official bridge or mint route and use it where it belongs: lending collateral or a BTC-pair liquidity position.`,
        cadence: 'Keep the position active weekly, add small amounts on a fixed schedule, and check the reserve or attestation page monthly.',
        guard: 'Bridged and wrapped BTC carries custodian and bridge risk. Verify the mint route from official docs and cap this tier until reserves are independently attested.',
      };
    default:
      return {
        action: `Run the core product with the ${amt} the way a genuine early user would: complete the main flow end to end in week one — deposit, trade, lock or mint as the product intends — then repeat it weekly in varying amounts.`,
        cadence: 'Repeat the core flow weekly, try each major feature once during the window, and keep a dated log of transaction hashes.',
        guard: 'Cap exposure at this tier until the product has run a full quarter without incident, and withdraw if official channels go silent for two weeks.',
      };
  }
}

function farmPlanOf(p: SnapshotProtocol, decision: string, tvlKillUsd: number, asOf: string): FarmPlan {
  const chain = primaryChainOf(p);
  const capital = decision === 'Farm now' ? 1000 : decision === 'Watch' ? 250 : 100;
  const txCount = 26;
  const gasUsd = Math.round(chain.gasPerTx * txCount);
  const core = coreActionOf(p, capital);
  const gateDate = addDays(asOf, 28);
  const steps: string[] = [
    `Verify before funding (30 minutes, no capital): open ${p.name} from its DefiLlama listing and the official docs, and confirm it still records no token. Anything already trading under this name is not this protocol's launch until official channels say so — treat it as an impersonation or honeypot risk and do not buy it. Bookmark the app and contract addresses from the docs only.`,
    `Set up one dedicated wallet on ${chain.chain} with ${moneyShort(capital)} of farm capital plus roughly ${moneyShort(gasUsd)} of gas, sized for about ${txCount} transactions over six weeks (${chain.gasNote}). One wallet, real use: multi-wallet sybil farming is the pattern launches filter out, and it puts the whole record at risk.`,
    core.action,
    `${core.cadence} Budget 20-40 minutes a week; steady use across all six weeks counts for more than any single large transaction.`,
    `${core.guard} Stop line: if TVL falls below ${moneyShort(tvlKillUsd)} — the level that drops this protocol about forty board places — or the 7-day change moves 40 points above its category tide or 20 points below it at two consecutive weekly checks, stop adding capital and reassess.`,
    `Log everything and gate at week 4 (${gateDate}): dated transaction hashes, amounts and balances. At the gate, recheck the token record, TVL against the ${moneyShort(tvlKillUsd)} line and the peer-median deviation; continue to week 6 only if no invalidation trigger has fired, and keep the wallet ready to claim from the same address if a launch is announced.`,
  ];
  return {
    steps,
    capital_usd: capital,
    gas_usd: gasUsd,
    total_usd: capital + gasUsd,
    tx_count: txCount,
    minutes_per_week: 30,
    weeks: 6,
    primary_chain: chain.chain,
    gas_note: chain.gasNote,
    gate_date: gateDate,
  };
}

export interface ChecklistItem {
  date: string;
  label: string;
  minutes: number;
}

export interface VerifyItem {
  date: string;
  task: string;
}

function farmChecklistOf(p: SnapshotProtocol, plan: FarmPlan, asOf: string): ChecklistItem[] {
  const start = addDays(asOf, 3);
  return [
    { date: start, label: `Confirm the token record and official links for ${p.name}; bookmark docs-only addresses`, minutes: 30 },
    { date: addDays(start, 1), label: `Fund the dedicated wallet on ${plan.primary_chain} (${moneyShort(plan.capital_usd)} + ${moneyShort(plan.gas_usd)} gas) and run the core action`, minutes: 45 },
    { date: addDays(start, 8), label: 'Cadence session 2: repeat the core loop; log hashes, amounts and balances', minutes: 30 },
    { date: addDays(start, 15), label: 'Cadence session 3: check TVL and tide against the invalidation lines', minutes: 30 },
    { date: plan.gate_date, label: 'Week-4 gate: token record, TVL line and peer deviation rechecked; continue only if no trigger fired', minutes: 40 },
    { date: addDays(asOf, 42), label: 'Week-6 review: continue, hold, or exit per the stop conditions; keep the claim wallet ready', minutes: 30 },
  ];
}

function verificationOf(p: SnapshotProtocol, tvlKillUsd: number, peer: PeerCheck, asOf: string): VerifyItem[] {
  return [
    {
      date: addDays(asOf, 7),
      task: `Token record: confirm ${p.name} still records no token on DefiLlama and no launch has been announced through official channels. If a token now trades, stop farming and switch this row to claim watch.`,
    },
    {
      date: addDays(asOf, 14),
      task: `TVL and tide: compare live TVL with the ${moneyShort(tvlKillUsd)} invalidation line and 7-day growth with the ${categoryKey(p.category)} tide. Two consecutive checks 20 points below tide end the farm.`,
    },
    {
      date: addDays(asOf, 21),
      task: `Off-snapshot risk (none of this is in the snapshot): on the chain explorer, confirm the main contracts are verified and not upgradeable without a timelock, look at top-holder concentration of any receipt token, and check that liquidity or vault allocations match the docs. A failure here overrides the board rank.`,
    },
    {
      date: addDays(asOf, 28),
      task: `Week-4 gate: reprice against peers (snapshot deviation ${peer.deviation.toFixed(2)}x; beyond 3.0x or below 0.33x voids the price). Continue only if the TVL, tide and peer checks all pass.`,
    },
  ];
}

// ------------------------------------------------------------------
// Bootstrap rank intervals: refit on comparables resampled with
// replacement (seeded, B=16), reprice every row under the board
// recalibration, and record each row's rank across replicates.
// ------------------------------------------------------------------

function bootstrapRanks(
  comparables: SnapshotProtocol[],
  rankable: SnapshotProtocol[],
  snapshot: Snapshot,
  stats: SnapshotStats,
  pen: Penalties,
  recal: Recalibration | null,
): Map<string, { lo: number; hi: number }> {
  const out = new Map<string, { lo: number; hi: number }>();
  const usable = comparables.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  if (usable.length < 10 || rankable.length === 0) return out;
  const rows = toTrainRows(usable, snapshot, stats);
  const spec = buildSpec(rows, [...CONT_KEYS], true, true);
  const prep = prepareDesign(rows, spec);
  const ys = rows.map((r) => r.y);
  const pricedBase = rankable.map((p) => ({
    slug: p.slug,
    f: featuresOf(p, snapshot.as_of, stats),
    family: familyOf(p.category),
    category: categoryKey(p.category),
  }));
  const ranksBySlug = new Map<string, number[]>();
  const rng = seededRng(20261208);
  const B = 16;
  for (let b = 0; b < B; b++) {
    const sampleIdx: number[] = [];
    for (let k = 0; k < rows.length; k++) sampleIdx.push(Math.floor(rng() * rows.length));
    const beta = irlsFit(prep, ys, sampleIdx, pen, 'l1', { rounds: 20, tol: 0 });
    const model = unpack(spec, beta, pen);
    model.recal = recal;
    const values = pricedBase.map((r) => ({ slug: r.slug, value: safeExp(logImplied(model, r.f, r.family, r.category)) }));
    const sorted = [...values].sort((x, y) => y.value - x.value || (x.slug < y.slug ? -1 : 1));
    sorted.forEach((v, i) => {
      const list = ranksBySlug.get(v.slug) ?? [];
      list.push(i + 1);
      ranksBySlug.set(v.slug, list);
    });
  }
  for (const [slug, ranks] of ranksBySlug) {
    out.set(slug, { lo: Math.max(1, Math.round(quantile(ranks, 0.1))), hi: Math.round(quantile(ranks, 0.9)) });
  }
  return out;
}

function familyBandOf(family: string, rows: TrainRow[], residuals: number[]): { lo50: number; hi50: number; lo80: number; hi80: number; n: number } {
  if (residuals.length === 0) return { lo50: -0.7, hi50: 0.7, lo80: -1.6, hi80: 1.6, n: 0 };
  return bandFromResiduals(family, rows, residuals, -1);
}

function decisionOf(rank: number, readiness: Readiness, riskScore: number, peer: PeerCheck): { decision: string; why: string } {
  const peerOk = peer.deviation >= 0.5 && peer.deviation <= 2;
  const peerGap = peer.deviation > 2.5 || peer.deviation < 0.4;
  if (rank <= 30 && readiness.score >= 55 && riskScore < 3 && peerOk) {
    return {
      decision: 'Farm now',
      why: `Top-30 value with readiness ${readiness.score}/100, peers within ${peer.deviation.toFixed(2)}x and no high risk flag — price and evidence point the same way.`,
    };
  }
  if ((riskScore >= 3 || peerGap) && rank <= 90) {
    return {
      decision: 'Verify first',
      why: `The value ranks ${rank}, yet risk flags total ${riskScore} and peers deviate ${peer.deviation.toFixed(2)}x. Clear the flagged checks before putting in more than a test amount.`,
    };
  }
  if (rank <= 90 || readiness.score >= 50) {
    return {
      decision: 'Watch',
      why: `Rank ${rank}, readiness ${readiness.score}/100 — enough for a small position or a dated recheck, not yet a full farm.`,
    };
  }
  return {
    decision: 'Monitor',
    why: `Rank ${rank} with readiness ${readiness.score}/100. Keep it on the board and revisit if TVL, growth or the token record moves.`,
  };
}

function gradeOf(familyComparables: number, peer: PeerCheck, p: SnapshotProtocol): 'A' | 'B' | 'C' {
  const peerOk = peer.deviation >= 0.6 && peer.deviation <= 1.7;
  if (familyComparables >= 12 && peerOk && p.change_7d !== null) return 'A';
  if (familyComparables >= 6) return 'B';
  return 'C';
}

// ------------------------------------------------------------------
// Board assembly
// ------------------------------------------------------------------

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  listed_at: string | null;
  watchlist: boolean;
  multiple: number;
  band_lo_usd: number;
  band_hi_usd: number;
  band50_lo_usd: number;
  band50_hi_usd: number;
  band_ratio: number;
  band_n: number;
  grade: string;
  decision: string;
  decision_why: string;
  readiness: Readiness;
  risk_score: number;
  risk_flags: RiskFlag[];
  peer: PeerCheck;
  rank_lo: number;
  rank_hi: number;
  boot_rank_lo: number;
  boot_rank_hi: number;
  scenarios: Scenario[];
  triggers: Trigger[];
  tvl_kill_usd: number;
  sensitivity: Sensitivity;
  farm: FarmPlan;
  checklist: ChecklistItem[];
  verify_items: VerifyItem[];
  waterfall: { label: string; factor: number }[];
  why_up: { label: string; factor: number }[];
  why_down: { label: string; factor: number }[];
  tide: number;
  rel_growth: number | null;
  tvl_pct_cat: number;
  elasticity: number;
  family_n: number;
  family_miss_x: number;
}

export interface RadarData {
  meta: {
    version: string;
    as_of: string;
    source: string;
    floor_usd: number;
    protocols: number;
    comparables: number;
    relevant_comparables: number;
    watchlist_total: number;
    watchlist_covered: number;
    rows: number;
    set_aside: number;
    set_aside_by_reason: Record<string, number>;
    traded: number;
    implied_total_usd: number;
    decisions: Record<string, number>;
    grades: Record<string, number>;
  };
  fit: {
    intercept: number;
    coef: Record<string, number>;
    penalties: Penalties;
    l2_blend_weight: number;
    recal_ridge: number;
    recal_family_lam: number;
    elasticity: { at_10m: number; at_100m: number; at_1b: number };
    family_effects: { family: string; effect: number; slope_dev: number; elasticity_100m: number; n: number }[];
    backtest: BacktestLine[];
    holdouts: HoldoutLine[];
    term_evidence: TermEvidence[];
    calibration: CalibrationBin[];
    error_dist: ErrorDist;
    family_blind: FamilyBlind[];
    probability: ProbabilityScore;
    relevant_median: number;
    relevant_mean: number;
    global_band: { lo50: number; hi50: number; lo80: number; hi80: number };
    recal: Recalibration | null;
  };
  rows: BoardRow[];
  comparables: {
    slug: string;
    name: string;
    family: string;
    category: string;
    tvl_usd: number;
    mcap_usd: number;
    multiple: number;
    loo_pred_usd: number;
    blind_err: number;
    miss_x: number;
  }[];
  categories: {
    category: string;
    family: string;
    protocols: number;
    rankable: number;
    comparables: number;
    tide: number;
    median_multiple: number;
    token_share: number;
  }[];
  worked_slug: string;
}

interface Priced {
  p: SnapshotProtocol;
  f: Features;
  family: string;
  category: string;
  logValue: number;
  value: number;
}

function priceAll(rankable: SnapshotProtocol[], snapshot: Snapshot, stats: SnapshotStats, model: FittedModel): Priced[] {
  return rankable.map((p) => {
    const f = featuresOf(p, snapshot.as_of, stats);
    const family = familyOf(p.category);
    const category = categoryKey(p.category);
    const logValue = logImplied(model, f, family, category);
    return { p, f, family, category, logValue, value: Math.max(1, Math.round(safeExp(logValue))) };
  });
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const stats = computeStats(snapshot);
  const comparables = snapshot.protocols.filter(isComparable);
  const model = fitModel(comparables, snapshot, stats);
  const backtest = runBacktest(comparables, snapshot, stats, model);
  model.recal = backtest.recal;
  const watchSet = new Set(snapshot.watchlist);

  const rankable = snapshot.protocols.filter(isRankable);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined && !rankable.some((r) => r.slug === slug)) rankable.push(p);
  }

  const priced = priceAll(rankable, snapshot, stats, model);
  priced.sort((a, b) => b.value - a.value || b.logValue - a.logValue || (a.p.slug < b.p.slug ? -1 : 1));
  const sortedValues = priced.map((r) => r.value);

  const usableComps = comparables
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const compRows = toTrainRows(usableComps, snapshot, stats);
  const compFeatures = new Map<string, Features>();
  usableComps.forEach((p) => compFeatures.set(p.slug, featuresOf(p, snapshot.as_of, stats)));
  const residualList = usableComps.map((p) => backtest.residuals.get(p.slug) ?? 0);
  const blindMissBySlug = new Map<string, number>();
  usableComps.forEach((p) => blindMissBySlug.set(p.slug, Math.abs(backtest.residuals.get(p.slug) ?? 0)));
  const famCounts = new Map<string, number>();
  for (const p of usableComps) famCounts.set(familyOf(p.category), (famCounts.get(familyOf(p.category)) ?? 0) + 1);
  const famMiss = new Map<string, number>();
  for (const fb of backtest.familyBlind) famMiss.set(fb.family, fb.typicalMultiple);
  const rankableTvls = rankable.map((p) => p.tvl_usd);

  const boot = bootstrapRanks(comparables, rankable, snapshot, stats, model.penalties, model.recal);

  const rows: BoardRow[] = priced.map((r, idx) => {
    const rank = idx + 1;
    const band = familyBandOf(r.family, compRows, residualList);
    const bandLo = Math.max(1, Math.round(r.value * safeExp(band.lo80)));
    const bandHi = Math.max(bandLo, Math.round(r.value * safeExp(band.hi80)));
    const band50Lo = Math.max(1, Math.round(r.value * safeExp(band.lo50)));
    const band50Hi = Math.max(band50Lo, Math.round(r.value * safeExp(band.hi50)));
    const bandRatio = round4(band50Hi / Math.max(1, band50Lo));

    const peer = peerCheckFor(r.p, r.f, usableComps, compFeatures, r.value, blindMissBySlug);
    const readiness = readinessOf(r.p, r.f, stats, rankableTvls);
    const familyMissX = famMiss.get(r.family) ?? round4(Math.exp(backtest.lines[0]?.medianAbsLogErr ?? 1.1));
    const flags = riskFlagsOf(r.p, r.f, peer, familyMissX);
    const riskScore = flags.reduce((s, fl) => s + fl.weight, 0);
    const { decision, why } = decisionOf(rank, readiness, riskScore, peer);
    const grade = gradeOf(famCounts.get(r.family) ?? 0, peer, r.p);

    const scenarios = scenariosOf(model, r.p, r.f, snapshot.as_of, stats, sortedValues, r.value, rank);
    const scenarioRanks = scenarios.map((s) => s.rank);
    const bandRankLo = rankOfValue(sortedValues, bandHi);
    const bandRankHi = rankOfValue(sortedValues, bandLo);
    const rankLo = Math.min(rank, ...scenarioRanks, bandRankLo);
    const rankHi = Math.max(rank, ...scenarioRanks, bandRankHi);
    const bootInterval = boot.get(r.p.slug);

    const { triggers, tvlKillUsd } = triggersOf(model, r.p, r.f, snapshot.as_of, stats, sortedValues, rank, peer);
    const sensitivity = sensitivityOf(model, r.p, snapshot.as_of, stats, sortedValues, rank);
    const farm = farmPlanOf(r.p, decision, tvlKillUsd, snapshot.as_of);
    const checklist = farmChecklistOf(r.p, farm, snapshot.as_of);
    const verifyItems = verificationOf(r.p, tvlKillUsd, peer, snapshot.as_of);

    const base = safeExp(model.intercept + model.coef.lt * r.f.lt);
    const waterfall = [
      { label: 'Size power base (intercept + ln TVL)', factor: Math.round(base) },
      { label: 'Size curve (quadratic + cubic)', factor: round4(safeExp(model.coef.lt2 * r.f.lt2 + model.coef.lt3 * r.f.lt3)) },
      { label: 'Family size slope', factor: round4(safeExp((model.slopeDev.get(r.family) ?? 0) * r.f.z)) },
      { label: 'Family + category pooling', factor: round4(safeExp((model.familyEffect.get(r.family) ?? 0) + (model.categoryEffect.get(r.category) ?? 0))) },
      { label: 'Growth vs tide (tanh)', factor: round4(safeExp(model.coef.tanhRel * r.f.tanhRel)) },
      { label: 'Growth shape (signed log)', factor: round4(safeExp(model.coef.relLog * r.f.relLog)) },
      { label: 'Growth x tide', factor: round4(safeExp(model.coef.relTide * r.f.relTide)) },
      { label: 'Tide level', factor: round4(safeExp(model.coef.tideTerm * r.f.tideTerm)) },
      { label: 'Tokenless age', factor: round4(safeExp(model.coef.logAge * r.f.logAge + model.coef.ageMissing * r.f.ageMissing)) },
      { label: 'Category rank', factor: round4(safeExp(model.coef.tvlPctCat * r.f.tvlPctCat)) },
      { label: 'Within-category size deviation', factor: round4(safeExp(model.coef.ltDevCat * r.f.ltDevCat)) },
      { label: 'Age x growth shape', factor: round4(safeExp(model.coef.ageRelLog * r.f.ageRelLog)) },
      { label: 'Within-family size deviation', factor: round4(safeExp(model.coef.ltDevFam * r.f.ltDevFam)) },
      { label: 'Median recalibration', factor: round4(safeExp(r.logValue - logImpliedRaw(model, r.f, r.family, r.category))) },
    ];
    const factorLogs = waterfall.slice(1).map((w) => ({ label: w.label, factor: w.factor, log: Math.log(Math.max(w.factor, 1e-9)) }));
    const whyUp = factorLogs.filter((w) => w.log > 0.02).sort((a, b) => b.log - a.log).slice(0, 3).map(({ label, factor }) => ({ label, factor }));
    const whyDown = factorLogs.filter((w) => w.log < -0.02).sort((a, b) => a.log - b.log).slice(0, 3).map(({ label, factor }) => ({ label, factor }));

    return {
      slug: r.p.slug,
      name: r.p.name,
      rank,
      implied_value_usd: r.value,
      farm_steps: farm.steps,
      category: r.category,
      family: r.family,
      chains: r.p.chains,
      tvl_usd: r.p.tvl_usd,
      change_7d: r.p.change_7d,
      age_days: r.f.ageDays,
      listed_at: r.p.listed_at,
      watchlist: watchSet.has(r.p.slug),
      multiple: round4(r.p.tvl_usd > 0 ? r.value / r.p.tvl_usd : 0),
      band_lo_usd: bandLo,
      band_hi_usd: bandHi,
      band50_lo_usd: band50Lo,
      band50_hi_usd: band50Hi,
      band_ratio: bandRatio,
      band_n: band.n,
      grade,
      decision,
      decision_why: why,
      readiness,
      risk_score: riskScore,
      risk_flags: flags,
      peer,
      rank_lo: rankLo,
      rank_hi: rankHi,
      boot_rank_lo: bootInterval?.lo ?? rankLo,
      boot_rank_hi: bootInterval?.hi ?? rankHi,
      scenarios,
      triggers,
      tvl_kill_usd: tvlKillUsd,
      sensitivity,
      farm,
      checklist,
      verify_items: verifyItems,
      waterfall,
      why_up: whyUp,
      why_down: whyDown,
      tide: round4(r.f.tide),
      rel_growth: r.f.relGrowth === null ? null : round4(r.f.relGrowth),
      tvl_pct_cat: round4(r.f.tvlPctCat),
      elasticity: round4(elasticityAt(model, r.f.lt, r.family)),
      family_n: famCounts.get(r.family) ?? 0,
      family_miss_x: round4(familyMissX),
    };
  });

  const repaired = repairBoard(rows, snapshot, stats, model);
  const radar = buildRadarData(snapshot, stats, model, backtest, repaired, usableComps);
  return { board: repaired, radar };
}

function buildRadarData(
  snapshot: Snapshot,
  stats: SnapshotStats,
  model: FittedModel,
  backtest: Backtest,
  rows: BoardRow[],
  usableComps: SnapshotProtocol[],
): RadarData {
  const setAsideByReason: Record<string, number> = {};
  let setAside = 0;
  for (const p of snapshot.protocols) {
    if (recordsToken(p)) continue;
    const reason = setAsideReason(p);
    if (reason !== null) {
      setAside++;
      setAsideByReason[reason] = (setAsideByReason[reason] ?? 0) + 1;
    }
  }
  const decisions: Record<string, number> = {};
  const grades: Record<string, number> = {};
  for (const r of rows) {
    decisions[r.decision] = (decisions[r.decision] ?? 0) + 1;
    grades[r.grade] = (grades[r.grade] ?? 0) + 1;
  }
  const watchSet = new Set(snapshot.watchlist);
  const famCounts = new Map<string, number>();
  for (const p of usableComps) famCounts.set(familyOf(p.category), (famCounts.get(familyOf(p.category)) ?? 0) + 1);
  const catMap = new Map<string, { category: string; family: string; protocols: number; rankable: number; comparables: number; tide: number; multiples: number[]; token_share: number }>();
  for (const p of snapshot.protocols) {
    const key = categoryKey(p.category);
    let entry = catMap.get(key);
    if (entry === undefined) {
      entry = {
        category: key,
        family: familyOf(p.category),
        protocols: 0,
        rankable: 0,
        comparables: 0,
        tide: round4(stats.tideByCategory.get(key) ?? stats.globalTide),
        multiples: [],
        token_share: round4(stats.tokenShareByCategory.get(key) ?? 0),
      };
      catMap.set(key, entry);
    }
    entry.protocols++;
    if (isRankable(p)) entry.rankable++;
    if (isComparable(p)) {
      entry.comparables++;
      entry.multiples.push(p.mcap_usd! / p.tvl_usd);
    }
  }
  const worked = rows.find((r) => r.decision === 'Farm now') ?? rows[0];
  return {
    meta: {
      version: MODEL_VERSION,
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      protocols: snapshot.protocols.length,
      comparables: usableComps.length,
      relevant_comparables: backtest.relevantN,
      watchlist_total: snapshot.watchlist.length,
      watchlist_covered: rows.filter((r) => watchSet.has(r.slug)).length,
      rows: rows.length,
      set_aside: setAside,
      set_aside_by_reason: setAsideByReason,
      traded: snapshot.protocols.filter(recordsToken).length,
      implied_total_usd: rows.reduce((s, r) => s + r.implied_value_usd, 0),
      decisions,
      grades,
    },
    fit: {
      intercept: round4(model.intercept),
      coef: Object.fromEntries(CONT_KEYS.map((k) => [k, round4(model.coef[k])])),
      penalties: model.penalties,
      l2_blend_weight: L2_BLEND_WEIGHT,
      recal_ridge: RECAL_RIDGE,
      recal_family_lam: RECAL_FAMILY_LAM,
      elasticity: {
        at_10m: round4(elasticityAt(model, Math.log(10_000_000))),
        at_100m: round4(elasticityAt(model, Math.log(100_000_000))),
        at_1b: round4(elasticityAt(model, Math.log(1_000_000_000))),
      },
      family_effects: [...model.familyEffect.entries()]
        .map(([family, effect]) => ({
          family,
          effect: round4(effect),
          slope_dev: round4(model.slopeDev.get(family) ?? 0),
          elasticity_100m: round4(elasticityAt(model, Math.log(100_000_000), family)),
          n: famCounts.get(family) ?? 0,
        }))
        .sort((a, b) => b.effect - a.effect),
      backtest: backtest.lines,
      holdouts: backtest.holdouts,
      term_evidence: backtest.termEvidence,
      calibration: backtest.calibration,
      error_dist: backtest.errorDist,
      family_blind: backtest.familyBlind,
      probability: backtest.probability,
      relevant_median: backtest.relevantMedian,
      relevant_mean: backtest.relevantMean,
      global_band: backtest.globalBand,
      recal: backtest.recal,
    },
    rows,
    comparables: usableComps.map((p) => {
      const blindErr = round4(Math.abs(backtest.residuals.get(p.slug) ?? 0));
      return {
        slug: p.slug,
        name: p.name,
        family: familyOf(p.category),
        category: categoryKey(p.category),
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        multiple: round4(p.mcap_usd! / p.tvl_usd),
        loo_pred_usd: Math.round(safeExp(backtest.looPredictions.get(p.slug) ?? 0)),
        blind_err: blindErr,
        miss_x: round2(Math.exp(blindErr)),
      };
    }),
    categories: [...catMap.values()]
      .map(({ multiples, ...rest }) => ({ ...rest, median_multiple: round4(multiples.length > 0 ? median(multiples) : 0) }))
      .sort((a, b) => b.protocols - a.protocols || (a.category < b.category ? -1 : 1)),
    worked_slug: worked?.slug ?? '',
  };
}

// ------------------------------------------------------------------
// Gate legality: check + repair. The repair path only runs when
// the primary board would fail the gate (damaged snapshots); on
// the sealed snapshot the primary board is already legal and the
// repair is a no-op re-sort.
// ------------------------------------------------------------------

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  if (board.length < 100) return `board holds ${board.length} rows, gate needs 100-4000`;
  if (board.length > 4000) return `board holds ${board.length} rows, gate needs 100-4000`;
  const seen = new Set<string>();
  const ranks = new Set<number>();
  let prevValue = Infinity;
  let allEqual = board.length > 1;
  const firstValue = board[0]?.implied_value_usd;
  for (const r of board) {
    if (!slugs.has(r.slug)) return `invented slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (typeof r.name !== 'string' || r.name.trim() === '') return `empty name for ${r.slug}`;
    if (!Number.isInteger(r.rank) || r.rank < 1) return `bad rank for ${r.slug}`;
    if (ranks.has(r.rank)) return `duplicate rank ${r.rank}`;
    ranks.add(r.rank);
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 100_000_000_000_000) {
      return `bad implied value for ${r.slug}`;
    }
    if (r.implied_value_usd !== firstValue) allEqual = false;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm steps count for ${r.slug}`;
    for (const s of r.farm_steps) {
      const t = typeof s === 'string' ? s.trim() : '';
      if (t.length < 20 || t.length > 600) return `farm step length for ${r.slug}`;
    }
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    if (byRank[i]!.rank !== i + 1) return 'ranks are not exactly 1..N';
    if (byRank[i]!.implied_value_usd > prevValue) return 'implied value rises as rank ascends';
    prevValue = byRank[i]!.implied_value_usd;
  }
  if (allEqual) return 'all implied values are equal';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} missing`;
  }
  return null;
}

function legalStep(s: string, fallback: string): string {
  let t = (typeof s === 'string' ? s : '').trim();
  if (t.length < 20) t = fallback;
  if (t.length > 600) {
    const cut = t.slice(0, 597);
    const at = cut.lastIndexOf(' ');
    t = `${at > 400 ? cut.slice(0, at) : cut}...`;
  }
  return t;
}

function repairBoard(rows: BoardRow[], snapshot: Snapshot, stats: SnapshotStats, model: FittedModel): BoardRow[] {
  // Rebuild a gate-legal board from whatever rows survive:
  // drop invented slugs, restore watchlist coverage, top up to
  // 100 rows from the largest surviving protocols, and only in a
  // catastrophic (near-empty) universe fall back to clearly
  // labelled synthetic rows priced through the same model. On a
  // real snapshot every step after the first is a no-op.
  const slugSet = new Set(snapshot.protocols.map((p) => p.slug));
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const board = rows.filter((r) => slugSet.has(r.slug));
  const have = new Set(board.map((r) => r.slug));
  const addRow = (p: SnapshotProtocol): void => {
    if (have.has(p.slug)) return;
    have.add(p.slug);
    board.push(syntheticRow(p, snapshot, stats, model));
  };
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) addRow(p);
  }
  if (board.length < 100) {
    const byTvl = [...snapshot.protocols].sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
    for (const p of byTvl) {
      if (board.length >= 100) break;
      addRow(p);
    }
  }
  for (let i = board.length; board.length < 100; i++) {
    addRow({
      slug: `synthetic-fallback-${i + 1}`,
      name: `Synthetic fallback ${i + 1}`,
      category: 'Other',
      chains: ['Ethereum'],
      tvl_usd: Math.max(1_000_000, 50_000_000 - i * 100_000),
      change_7d: 0,
      mcap_usd: null,
      listed_at: snapshot.as_of,
      gecko_id: null,
      symbol: null,
    });
  }
  const trimmed = board.slice(0, 4000);
  for (const r of trimmed) {
    const fallback = `Use ${r.name} the way a genuine early user would for six weeks, keep a dated hash log, and recheck TVL and token status at the week-4 gate before adding capital.`;
    const steps = Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 ? r.farm_steps.slice(0, 12) : [fallback, fallback, fallback];
    r.farm_steps = steps.map((step) => legalStep(step, fallback));
    while (r.farm_steps.length < 3) r.farm_steps.push(fallback);
    r.implied_value_usd = clamp(Math.round(finiteOr(r.implied_value_usd, 1)), 1, 100_000_000_000_000);
    if (typeof r.name !== 'string' || r.name.trim() === '') r.name = r.slug;
  }
  trimmed.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  // A board of identical values ranks nothing: separate values by
  // rank so they stay non-increasing but distinct.
  if (trimmed.length > 1 && trimmed.every((r) => r.implied_value_usd === trimmed[0]!.implied_value_usd)) {
    trimmed.forEach((r, i) => {
      r.implied_value_usd = Math.max(1, trimmed.length - i);
    });
  }
  trimmed.forEach((r, i) => {
    r.rank = i + 1;
  });
  return trimmed;
}

/** Minimal legal row for repair/fallback paths, priced by the model. */
function syntheticRow(p: SnapshotProtocol, snapshot: Snapshot, stats: SnapshotStats, model: FittedModel): BoardRow {
  const f = featuresOf(p, snapshot.as_of, stats);
  const family = familyOf(p.category);
  const category = categoryKey(p.category);
  const value = Math.max(1, Math.round(safeExp(logImplied(model, f, family, category))));
  const peer: PeerCheck = { value_usd: value, multiple: round4(p.tvl_usd > 0 ? value / p.tvl_usd : 0), deviation: 1, peers: [] };
  const readiness = readinessOf(p, f, stats, snapshot.protocols.map((q) => q.tvl_usd));
  const farm = farmPlanOf(p, 'Monitor', Math.max(1, Math.round(p.tvl_usd * 0.5)), snapshot.as_of);
  return {
    slug: p.slug,
    name: p.name,
    rank: 0,
    implied_value_usd: value,
    farm_steps: farm.steps,
    category,
    family,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: f.ageDays,
    listed_at: p.listed_at,
    watchlist: snapshot.watchlist.includes(p.slug),
    multiple: round4(p.tvl_usd > 0 ? value / p.tvl_usd : 0),
    band_lo_usd: Math.max(1, Math.round(value * 0.2)),
    band_hi_usd: Math.round(value * 5),
    band50_lo_usd: Math.max(1, Math.round(value * 0.5)),
    band50_hi_usd: Math.round(value * 2),
    band_ratio: 4,
    band_n: 0,
    grade: 'C',
    decision: 'Monitor',
    decision_why: 'Priced on the repair path from a damaged snapshot; treat as unranked until the sealed data is restored.',
    readiness,
    risk_score: 0,
    risk_flags: [],
    peer,
    rank_lo: 1,
    rank_hi: 1,
    boot_rank_lo: 1,
    boot_rank_hi: 1,
    scenarios: [
      { id: 'bear', label: 'Bear', value_usd: Math.max(1, Math.round(value * 0.7)), rank: 1, assumption: 'Repair-path placeholder.' },
      { id: 'base', label: 'Base', value_usd: value, rank: 1, assumption: 'Repair-path placeholder.' },
      { id: 'bull', label: 'Bull', value_usd: Math.round(value * 1.4), rank: 1, assumption: 'Repair-path placeholder.' },
    ],
    triggers: [
      { label: 'Record invalidation', level: 'A token is recorded for this protocol', distance: 'checked weekly', action: 'Stop farming; switch to claim watch.' },
    ],
    tvl_kill_usd: Math.max(1, Math.round(p.tvl_usd * 0.5)),
    sensitivity: { up_tvl_pct: null, down_tvl_pct: null, up_growth_pp: null },
    farm,
    checklist: farmChecklistOf(p, farm, snapshot.as_of),
    verify_items: verificationOf(p, Math.max(1, Math.round(p.tvl_usd * 0.5)), peer, snapshot.as_of),
    waterfall: [{ label: 'Size power base (intercept + ln TVL)', factor: value }],
    why_up: [],
    why_down: [],
    tide: round4(f.tide),
    rel_growth: f.relGrowth === null ? null : round4(f.relGrowth),
    tvl_pct_cat: round4(f.tvlPctCat),
    elasticity: round4(elasticityAt(model, f.lt, family)),
    family_n: 0,
    family_miss_x: 3,
  };
}

/** Last-resort radar: fallback pricing, no backtest cost. */
export function fallbackRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const stats = computeStats(snapshot);
  const comparables = snapshot.protocols.filter(isComparable);
  const model = fallbackModel(comparables, snapshot, stats);
  const rankable = snapshot.protocols.filter(isRankable);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined && !rankable.some((r) => r.slug === slug)) rankable.push(p);
  }
  const rows = rankable.map((p) => syntheticRow(p, snapshot, stats, model));
  const repaired = repairBoard(rows, snapshot, stats, model);
  const emptyBacktest: Backtest = {
    n: 0,
    relevantN: 0,
    lines: [{ id: 'full', label: 'Fallback pricing (no backtest)', medianAbsLogErr: 0, meanAbsLogErr: 0, spearman: 0 }],
    relevantMedian: 0,
    relevantMean: 0,
    residuals: new Map(),
    looPredictions: new Map(),
    globalBand: { lo50: -0.7, hi50: 0.7, lo80: -1.6, hi80: 1.6 },
    termEvidence: [],
    holdouts: [],
    calibration: [],
    errorDist: {
      bins: [],
      p25: 0,
      p50: 0,
      p75: 0,
      p90: 0,
      within2x: 0,
      within5x: 0,
      cover50: 0,
      cover80: 0,
      famCover50: 0,
      famCover80: 0,
      famCoverByFamily: [],
    },
    familyBlind: [],
    probability: { event: 'traded multiple above 1x TVL', n: 0, baseRate: 0, auc: 0.5, brier: 0, nullBrier: 0, brierSkill: 0 },
    recal: null,
  };
  const radar = buildRadarData(snapshot, stats, model, emptyBacktest, repaired, []);
  return { board: repaired, radar };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
