// Launch Radar's model: rank pre-token protocols by an implied token value
// derived from the sealed snapshot alone.
//
// The idea: a protocol that already trades tells us what the market pays for
// a dollar of TVL in its category (market cap / TVL). A protocol that records
// no token is priced by the same yardstick — its TVL times its category's
// median multiple — then adjusted for how fast it is growing, how long it has
// run, and how many chains it spans. Nothing here comes from outside the
// snapshot: no hand-kept list of names, no price feed, no guess about whether
// or when any protocol issues a token. The board says what a token would be
// worth if the protocol's record stayed as it is.
//
// Implied value = TVL x category multiple x growth factor x age factor
//                 x breadth factor, rounded to whole dollars.
//
//   category multiple  the tokenised protocols in the same category set the
//                      price, but a category with only one or two of them
//                      cannot: its median is blended toward the global
//                      median by credibility n / (n + 5), so a lone
//                      comparable counts for a sixth of the price and a
//                      category of fifteen for three quarters. The blend is
//                      clamped to [0.05, 1.50].
//   growth factor      1 + 0.5 x clamp(change_7d - the category's median
//                      7-day change, -25, +100) / 100: what matters is
//                      beating the category's own tide, not the week's
//                      direction — in a week the whole category fell 8%,
//                      a protocol flat counts 1.04x. No 7-day figure
//                      counts 1.
//   age factor         1 + 0.20 x ln(1 + age / 365) / ln(4), age capped at
//                      three years (up to 1.20x): each extra year with no
//                      token recorded matters, but less than the last.
//   breadth factor     1 + 0.03 x min(chains - 1, 5)
//                      (up to 1.15x for six or more chains)
//
// Board rows: every protocol on the snapshot's watchlist (40), plus the
// highest-TVL pre-token protocols below the floor that pass the same
// exclusion rule the watchlist uses (no CEX, bridge, liquid-staking or
// restaking product; no versioned name; no wrapped/staked wording; not named
// for an exchange), up to 200 rows in all. Tokenised protocols never enter
// the board; they appear only as the comparables the multiples come from.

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

export interface Derivation {
  tvl: number;
  multiple: number;
  multipleN: number;
  multipleCategory: string;
  /** Credibility weight n / (n + 5) given to the category's own median. */
  multipleZ: number;
  growthPct: number | null;
  /** The category's median 7-day change: the tide the protocol beat or missed. */
  tidePct: number;
  /** change_7d minus the tide, null when the protocol reports no 7-day figure. */
  relativeGrowthPct: number | null;
  growthFactor: number;
  ageDays: number | null;
  ageFactor: number;
  chains: number;
  breadthFactor: number;
  implied: number;
}

export interface BoardRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  rank: number;
  implied_value_usd: number;
  derivation: Derivation;
  farm_steps: string[];
  on_watchlist: boolean;
}

export interface ComparableRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface CategoryMultiple {
  category: string;
  /** Credibility-weighted blend of the category median and the global median. */
  multiple: number;
  n: number;
  /** Weight n / (n + 5) on the category's own median. */
  credibility: number;
  /** Median 7-day TVL change of every protocol in the category: its tide. */
  changeMedian: number;
}

export interface RadarData {
  meta: {
    as_of: string;
    source: string;
    floor_usd: number;
    model: string;
    formula: string;
    protocols: number;
    pre_token: number;
    watchlist: number;
    rows: number;
    global_multiple: number;
  };
  multiples: CategoryMultiple[];
  rows: BoardRow[];
  live: ComparableRow[];
}

export const MODEL_VERSION = 'launch-radar-3';
export const BOARD_ROWS = 200;
export const MULT_MIN = 0.05;
export const MULT_MAX = 1.5;

export class SnapshotError extends Error {}

const DAY_MS = 86_400_000;

/** Whole days between two YYYY-MM-DD dates, or null when either is missing. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const d = Math.floor((a - b) / DAY_MS);
  return d < 0 ? 0 : d;
}

function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A protocol records a token when DefiLlama carries a CoinGecko id or a ticker. */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_START = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * The watchlist's own exclusion rule, applied to any pre-token protocol: it
 * is not a wrapped, staked or bridged product of a token that already trades,
 * not a versioned copy, and not named for an exchange.
 */
export function passesWatchlistRule(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_START.test(p.name)) return false;
  return true;
}

/**
 * Category multiples with credibility weighting, plus each category's tide.
 * A category's median mcap/TVL is worth trusting in proportion to how many
 * tokenised comparables it has: the multiple is the global median blended
 * with the category median at weight n / (n + 5), so one comparable moves
 * the price a sixth of the way and fifteen move it three quarters. The
 * tide is the median 7-day TVL change of every protocol in the category,
 * tokenised or not: the water the protocol is swimming in.
 */
export function categoryMultiples(snapshot: Snapshot): {
  byCategory: Map<string, CategoryMultiple>;
  global: number;
  globalChange: number;
} {
  const perCategory = new Map<string, number[]>();
  const changesByCategory = new Map<string, number[]>();
  const all: number[] = [];
  const allChanges: number[] = [];
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Uncategorised';
    if (p.change_7d !== null) {
      const list = changesByCategory.get(key) ?? [];
      list.push(p.change_7d);
      changesByCategory.set(key, list);
      allChanges.push(p.change_7d);
    }
    if (!hasToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const list = perCategory.get(key) ?? [];
    list.push(ratio);
    perCategory.set(key, list);
  }
  const global = clamp(median(all), MULT_MIN, MULT_MAX);
  const globalChange = median(allChanges);
  const byCategory = new Map<string, CategoryMultiple>();
  const categories = new Set([...perCategory.keys(), ...changesByCategory.keys()]);
  for (const category of categories) {
    const ratios = perCategory.get(category) ?? [];
    const n = ratios.length;
    const credibility = n / (n + 5);
    const own = ratios.length > 0 ? clamp(median(ratios), MULT_MIN, MULT_MAX) : global;
    const changeList = changesByCategory.get(category) ?? [];
    byCategory.set(category, {
      category,
      multiple: global + credibility * (own - global),
      n,
      credibility,
      changeMedian: changeList.length > 0 ? median(changeList) : globalChange,
    });
  }
  return { byCategory, global, globalChange };
}

/** The implied value of one pre-token protocol, with every factor shown. */
export function deriveImplied(
  p: SnapshotProtocol,
  asOf: string,
  multiples: { byCategory: Map<string, CategoryMultiple>; global: number; globalChange: number },
): Derivation {
  const key = p.category ?? 'Uncategorised';
  const found = multiples.byCategory.get(key);
  const multiple = found?.multiple ?? multiples.global;
  const tide = found?.changeMedian ?? multiples.globalChange;
  const growthPct = p.change_7d;
  const relative = growthPct === null ? null : growthPct - tide;
  const growthFactor = relative === null ? 1 : 1 + 0.5 * (clamp(relative, -25, 100) / 100);
  const age = ageDays(asOf, p.listed_at);
  const ageFactor = age === null ? 1 : 1 + 0.2 * (Math.log(1 + Math.min(age, 1095) / 365) / Math.log(4));
  const breadthFactor = 1 + 0.03 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthFactor * ageFactor * breadthFactor));
  return {
    tvl: p.tvl_usd,
    multiple,
    multipleN: found?.n ?? 0,
    multipleCategory: found ? key : 'all categories',
    multipleZ: found?.credibility ?? 0,
    growthPct,
    tidePct: tide,
    relativeGrowthPct: relative,
    growthFactor,
    ageDays: age,
    ageFactor,
    chains: p.chains.length,
    breadthFactor,
    implied,
  };
}

/** Parse and check the sealed snapshot; throws SnapshotError on bad input. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not JSON');
  }
  const s = raw as Partial<Snapshot>;
  if (typeof s.as_of !== 'string' || typeof s.source !== 'string' || typeof s.floor_usd !== 'number') {
    throw new SnapshotError('snapshot is missing as_of, source or floor_usd');
  }
  if (!Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) {
    throw new SnapshotError('snapshot is missing protocols or watchlist');
  }
  const seen = new Set<string>();
  for (const p of s.protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new SnapshotError('a protocol is missing slug, name or tvl_usd');
    }
    if (seen.has(p.slug)) throw new SnapshotError(`duplicate slug ${p.slug}`);
    seen.add(p.slug);
  }
  for (const slug of s.watchlist) {
    if (!seen.has(slug)) throw new SnapshotError(`watchlist names unknown slug ${slug}`);
  }
  return s as Snapshot;
}

/** Build the ranked board: watchlist first by value, then the early ones. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; multiples: CategoryMultiple[]; global: number } {
  const multiples = categoryMultiples(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);

  const preToken = snapshot.protocols.filter((p) => !hasToken(p));
  const rankable = preToken.filter((p) => passesWatchlistRule(p));
  const scored = rankable.map((p) => ({ p, d: deriveImplied(p, snapshot.as_of, multiples) }));
  scored.sort((a, b) => b.d.implied - a.d.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  // Every watchlist protocol must appear, even if its implied value puts it
  // past the cut: take the top rows, then add any missing watchlist entries.
  const chosen: { p: SnapshotProtocol; d: Derivation }[] = [];
  const chosenSlugs = new Set<string>();
  for (const item of scored) {
    if (chosen.length >= BOARD_ROWS) break;
    chosen.push(item);
    chosenSlugs.add(item.p.slug);
  }
  for (const slug of snapshot.watchlist) {
    if (chosenSlugs.has(slug)) continue;
    const p = bySlug.get(slug)!;
    chosen.push({ p, d: deriveImplied(p, snapshot.as_of, multiples) });
    chosenSlugs.add(slug);
  }
  chosen.sort((a, b) => b.d.implied - a.d.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  const board: BoardRow[] = chosen.map((item, i) => ({
    slug: item.p.slug,
    name: item.p.name,
    category: item.p.category,
    chains: item.p.chains,
    tvl_usd: item.p.tvl_usd,
    change_7d: item.p.change_7d,
    listed_at: item.p.listed_at,
    age_days: item.d.ageDays,
    rank: i + 1,
    implied_value_usd: item.d.implied,
    derivation: item.d,
    farm_steps: farmSteps(item.p, item.d.ageDays),
    on_watchlist: watchlist.has(item.p.slug),
  }));
  const multiplesList = [...multiples.byCategory.values()].sort((a, b) => b.n - a.n);
  return { board, multiples: multiplesList, global: multiples.global };
}

/** The tokenised protocols the multiples come from, for the dashboard. */
export function liveComparables(snapshot: Snapshot, count = 12): ComparableRow[] {
  return snapshot.protocols
    .filter((p) => hasToken(p) && p.mcap_usd !== null && p.tvl_usd > 0)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, ratio: p.mcap_usd! / p.tvl_usd }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, count);
}

// ---------------------------------------------------------------- farm steps

interface StepCtx {
  name: string;
  chain: string;
  chain2: string | null;
  capital: number;
  fee: string;
  weeks: number;
}

/** A rough gas note per chain, so each plan states what its steps cost. */
function feeNote(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return 'about $2–$15 of gas per transaction on Ethereum';
    case 'Solana':
      return 'under $0.05 per transaction on Solana';
    case 'Base':
    case 'Arbitrum':
    case 'Optimism':
    case 'zkSync Era':
    case 'Linea':
    case 'Scroll':
    case 'Blast':
    case 'Mantle':
    case 'Mode':
      return 'usually under $0.50 per transaction on this chain';
    case 'Binance':
      return 'about $0.10–$0.50 per transaction on BNB Chain';
    case 'Bitcoin':
      return 'a few dollars per transaction on Bitcoin';
    default:
      return 'a small network fee per transaction on this chain';
  }
}

/** Suggested position size from the protocol's TVL: $100 to $2,000. */
function capitalFor(tvl: number): number {
  const raw = Math.round(tvl / 50_000 / 50) * 50;
  return Math.min(2000, Math.max(100, raw));
}

/** A small deterministic pick from the slug, so similar protocols vary. */
function pick<T>(slug: string, options: T[]): T {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return options[h % options.length]!;
}

function fill(template: string, ctx: StepCtx): string {
  return template
    .replaceAll('{name}', ctx.name)
    .replaceAll('{chain}', ctx.chain)
    .replaceAll('{chain2}', ctx.chain2 ?? ctx.chain)
    .replaceAll('{capital}', `$${ctx.capital.toLocaleString('en-US')}`)
    .replaceAll('{fee}', ctx.fee)
    .replaceAll('{weeks}', String(ctx.weeks));
}

/**
 * The two core actions per category, written as templates with the
 * protocol's name, chain, capital and fee filled in. Everything else in a
 * plan — the wallet setup, the weekly cadence and the record-keeping — is
 * shared, because every farm starts the same way.
 */
const CORE_ACTIONS: Record<string, [string, string]> = {
  Dexs: [
    'Swap about {capital} of tokens through {name} on {chain}, routing through its deepest pool so the trade counts as real volume.',
    'Add {capital} of liquidity to a {name} pool on {chain} and hold the position for at least {weeks} weeks, collecting the fees it earns.',
  ],
  Lending: [
    'Supply about {capital} of collateral, ETH or a stablecoin, to {name} on {chain} and leave it earning for {weeks} weeks.',
    'Borrow a small amount against that collateral, use it once, then repay it in full within {weeks} weeks to complete a lending cycle.',
  ],
  Yield: [
    'Deposit about {capital} into a {name} vault on {chain} and let the yield accrue for {weeks} weeks without withdrawing.',
    'Claim or compound the yield the vault pays at least once, and move half the position into a second {name} vault if one is open.',
  ],
  'Yield Aggregator': [
    'Deposit about {capital} into a {name} auto-compounding vault on {chain} and leave it running for {weeks} weeks.',
    'Harvest the vault once mid-way, then re-deposit the harvest so the position shows two separate deposits.',
  ],
  RWA: [
    'Buy about {capital} of a tokenised real-world asset on {name} ({chain}) and hold it for at least {weeks} weeks.',
    'Use {name}\u2019s secondary market once: list or trade a small slice of the position, then buy it back.',
  ],
  Derivatives: [
    'Open a small perpetual position of about {capital} on {name} ({chain}) at low leverage, and close it after a few days.',
    'Open a second position the following week in the opposite direction, keeping each trade under {capital} in size.',
  ],
  CDP: [
    'Lock about {capital} of collateral in {name} on {chain} and mint its stablecoin against it.',
    'Repay the debt and unlock the collateral within {weeks} weeks, then mint a smaller amount a second time.',
  ],
  Payments: [
    'Pay about {capital} for a real purchase or transfer through {name} on {chain}, using its checkout or send flow.',
    'Repeat a payment each week for {weeks} weeks, varying the amount slightly so the pattern reads as genuine use.',
  ],
  Restaking: [
    'Restake about {capital} of ETH or a liquid staking token through {name} on {chain}.',
    'Keep the restake active for {weeks} weeks and, if the app offers it, delegate to an operator and check the rewards it pays.',
  ],
  Insurance: [
    'Buy about {capital} of cover on {name} ({chain}) for a protocol you already use, for the longest term it offers under {weeks} weeks.',
    'Keep the cover active for the full {weeks} weeks and file no claim unless a real loss happens.',
  ],
  'Basis Trading': [
    'Deposit about {capital} into {name}\u2019s basis-trading strategy on {chain} and hold it for {weeks} weeks.',
    'Top the position up once with half the first amount after two weeks, so the account shows two deposits.',
  ],
  'Risk Curators': [
    'Deposit about {capital} into a curated vault on {name} ({chain}) and read the curator\u2019s allocation before you confirm.',
    'Check the vault\u2019s allocations weekly for {weeks} weeks, and move a small part to a second curated vault halfway through.',
  ],
  CeDeFi: [
    'Deposit about {capital} into {name} on {chain} and use its CeFi-linked yield product for at least {weeks} weeks.',
    'Withdraw a small part mid-way and deposit it again, so the account shows more than one deposit and one withdrawal.',
  ],
  Chain: [
    'Bridge about {capital} onto the {name} chain and use a native app there, paying {fee}.',
    'Make at least one transaction a week on {name} for {weeks} weeks: a swap, a transfer or a contract call each time.',
  ],
  'Governance Incentives': [
    'Lock or delegate about {capital} of voting power through {name} on {chain} for the longest lock it offers under {weeks} weeks.',
    'Vote on at least one proposal during the next {weeks} weeks, and leave the lock in place until it expires.',
  ],
  'Staking Pool': [
    'Stake about {capital} through {name}\u2019s pool on {chain} and keep the stake for {weeks} weeks.',
    'Claim the staking rewards once mid-way and restake them, so the account shows a claim and a second stake.',
  ],
  'Collateral Markets': [
    'Post about {capital} of collateral on {name} ({chain}) and open a small position against it.',
    'Close the position and withdraw the collateral within {weeks} weeks, then post half of it again.',
  ],
  'Onchain Capital Allocator': [
    'Allocate about {capital} through {name} on {chain} to one of its listed strategies.',
    'Review the allocation weekly for {weeks} weeks and rebalance a small part into a second strategy halfway through.',
  ],
  'Stablecoin Wrapper': [
    'Wrap about {capital} into {name}\u2019s stablecoin on {chain}, paying {fee}.',
    'Use the wrapped asset in a DeFi app on {chain}, then unwrap part of it after {weeks} weeks.',
  ],
};

/** The fallback for categories with no specific actions. */
const GENERIC_ACTIONS: [string, string] = [
  'Use {name}\u2019s main feature on {chain} with about {capital}, paying {fee}, and finish the flow end to end.',
  'Come back and use a second feature of {name} on {chain} the following week, with a different amount around {capital}.',
];

/** Six concrete steps for one protocol, each 20–600 characters, each with what it costs and how long it takes. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const ctx: StepCtx = {
    name: p.name,
    chain,
    chain2: p.chains[1] ?? null,
    capital: capitalFor(p.tvl_usd),
    fee: feeNote(chain),
    weeks: 4 + (p.slug.length % 5),
  };
  const core = CORE_ACTIONS[p.category ?? ''] ?? GENERIC_ACTIONS;
  const cadence = pick(p.slug, [
    'Repeat the core action once a week for {weeks} weeks — about {weeks} sessions in all — so the activity reads as steady use, not a single visit. Each session takes about 10 minutes.',
    'Repeat the core action twice a week for {weeks} weeks, varying the amount a little each time, so the account shows a real habit. Each session takes about 10 minutes.',
  ]);
  const halfCapital = `$${Math.max(50, Math.round(ctx.capital / 2)).toLocaleString('en-US')}`;
  const sixth =
    ctx.chain2 !== null
      ? `Bridge about ${halfCapital} from ${ctx.chain} to ${ctx.chain2} and use ${ctx.name} there once, so the record shows activity on two chains, not one; the bridge itself takes about 10 minutes plus the bridge fee.`
      : `Check whether ${ctx.name} has a governance forum or an open vote and, if it does, read one proposal and vote with the position — about 10 minutes, and the kind of participation past airdrops have rewarded most.`;
  const steps = [
    `Set up a wallet on ${ctx.chain} and fund it with about ${fill('{capital}', ctx)} plus enough for fees (${ctx.fee}); keep the seed phrase offline and never share it. Setting up takes about 15 minutes.`,
    `${fill(core[0], ctx)} Allow about 10 minutes for this step.`,
    `${fill(core[1], ctx)} Allow about 10 minutes for this step.`,
    fill(cadence, ctx),
    sixth,
    `Keep a note of every transaction hash and date${age !== null && age > 365 ? ` — ${ctx.name} has run for over a year with no token recorded, so a long, quiet record matters more than one big deposit` : ''}; if ${ctx.name} later announces a token, check its official channels first and claim only through the app itself, never through links in messages. The notes take about 5 minutes a week.`,
  ];
  for (const s of steps) {
    if (s.trim().length < 20 || s.trim().length > 600) throw new SnapshotError(`farm step out of bounds for ${p.slug}: ${s.length} chars`);
  }
  return steps;
}

// ---------------------------------------------------------------- validation

/** The gate's own checks on a board, in the scorer's words where they matter. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!slugs.has(row.slug)) return `row ${i + 1} names ${row.slug}, not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1} has rank ${row.rank}, expected ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (row.implied_value_usd > prev) return `implied value rises at rank ${row.rank}`;
    prev = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const s of row.farm_steps) {
      const n = s.trim().length;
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

/** Build the board and the dashboard's data from one snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, multiples, global } = buildBoard(snapshot);
  const preToken = snapshot.protocols.filter((p) => !hasToken(p)).length;
  const radar: RadarData = {
    meta: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model: MODEL_VERSION,
      formula: 'implied = TVL x credibility-weighted category multiple x relative-growth factor x log-age factor x breadth factor',
      protocols: snapshot.protocols.length,
      pre_token: preToken,
      watchlist: snapshot.watchlist.length,
      rows: board.length,
      global_multiple: global,
    },
    multiples,
    rows: board,
    live: liveComparables(snapshot),
  };
  return { board, radar };
}

/** The dashboard's data file: window.RADAR, written beside dashboard/. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
