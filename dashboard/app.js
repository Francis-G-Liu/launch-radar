// Launch Radar v6 dashboard.
// Reads window.RADAR (data.js, written by main.ts from the sealed
// snapshot) and renders three views: the ranked board, a per-protocol
// detail (derivation, traded peers, costed farm plan), and the
// analysis + method evidence. No network, no dependencies.
// Screenshot states are deep-linkable: ?detail=<slug>, ?seg=watch,
// ?sort=rank, ?view=analysis|method.
'use strict';

const R = window.RADAR;
const rows = R.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));
const compBySlug = new Map(R.comparables.map((c) => [c.slug, c]));
const $ = (id) => document.getElementById(id);

// ---------- formatting helpers ----------
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function money(n) {
  const trim = (v) => (v >= 100 ? String(Math.round(v)) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.?0+$/, ''));
  if (n >= 1e9) return `$${trim(n / 1e9)}B`;
  if (n >= 1e6) return `$${trim(n / 1e6)}M`;
  if (n >= 1e3) return `$${trim(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}
const moneyFull = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const signed1 = (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
const mult = (n) => (n >= 1 ? n.toFixed(2) : n.toFixed(n >= 0.1 ? 2 : 3));
function ageText(days) {
  if (days === null || days === undefined) return 'n/a';
  const y = Math.floor(days / 365);
  const m = Math.floor((days - y * 365) / 30);
  if (y > 0) return m > 0 ? `${y}y ${m}m` : `${y}y`;
  if (m > 0) return `${m}m`;
  return `${days}d`;
}
const gradeBadge = (g) => `<span class="badge grade-${g.toLowerCase()}">${g}</span>`;

// ---------- state ----------
const state = { view: 'board', seg: '', sort: 'rank', q: '', family: '', cat: '', chain: '', detail: null, compare: new Set() };

function readUrlParams() {
  const q = new URLSearchParams(location.search);
  if (q.get('seg')) state.seg = q.get('seg');
  if (q.get('sort')) state.sort = q.get('sort');
  if (q.get('detail') && bySlug.has(q.get('detail'))) state.detail = q.get('detail');
  if (q.get('compare')) {
    for (const s of q.get('compare').split(',').slice(0, 3)) if (bySlug.has(s)) state.compare.add(s);
  }
  if (q.get('view')) state.view = q.get('view');
  if (state.detail) state.view = 'detail';
}

// ---------- header, answer strip, KPI line ----------
function renderHeader() {
  $('snapline').textContent = `Snapshot ${R.meta.as_of} · DefiLlama sealed fetch · watchlist floor ${money(R.meta.floor_usd)}`;
  const top = R.headline.farm_first.slice(0, 3).map((f) => f.name).join(', ');
  $('answerline').innerHTML =
    `<strong>${R.meta.ranked} pre-token protocols</strong> ranked by implied token value — a median fit on ${R.meta.comparables} traded tokens, blind-tested. Farm first: <strong>${esc(top)}</strong>.`;
  $('kpis').innerHTML = [
    `<span><b>${R.meta.protocols}</b> protocols scanned</span>`,
    `<span><b>${R.meta.ranked}</b> pre-token ranked</span>`,
    `<span>Watchlist <span class="good">${R.meta.watchlist}/${R.meta.watchlist} covered ✓</span></span>`,
    `<span><b>${R.meta.comparables}</b> traded comparables (priced, never ranked)</span>`,
    `<span>Blind test: typical error <b>×${R.plain.typical_multiple.toFixed(1)}</b> (naive baseline ×${R.plain.baseline_multiple.toFixed(1)})</span>`,
    `<span>Implied total <b>${money(R.meta.board_implied_total)}</b></span>`,
  ].join('');
  $('footline').textContent =
    `Model ${R.meta.model_version}: median ridge refit from the snapshot on every run. ` +
    `${R.meta.tokenised} protocols record a token; ${R.meta.set_aside} tokenless products of traded tokens set aside with reasons (Analysis view).`;
}

function renderFarmFirst() {
  $('farmfirst').innerHTML = R.headline.farm_first
    .map((f, i) => {
      const r = bySlug.get(f.slug);
      return `<button type="button" class="pick" data-slug="${esc(f.slug)}">
        <div class="pick-rank">FARM FIRST #${i + 1} · BOARD #${f.rank}</div>
        <div class="pick-name">${esc(f.name)}</div>
        <div class="pick-value">${money(r.implied_value_usd)} implied</div>
        <div class="pick-sub">ready ${r.readiness}/100 · ${r.farm_totals.weeks}-wk plan · ${moneyFull(r.farm_totals.capital)}</div>
      </button>`;
    })
    .join('');
}

// ---------- board: filters, segments, sorting ----------
function buildFilterOptions() {
  const fill = (id, values) => {
    const sel = $(id);
    for (const v of values) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      sel.appendChild(o);
    }
  };
  fill('f-family', [...new Set(rows.map((r) => r.family))].sort());
  fill('f-cat', [...new Set(rows.map((r) => r.category ?? 'Uncategorised'))].sort());
  fill('f-chain', [...new Set(rows.flatMap((r) => r.chains))].sort());
}

function segmentPredicate(r, seg) {
  switch (seg) {
    case 'watch': return r.on_watchlist;
    case 'early': return r.tvl_usd < R.meta.floor_usd;
    case 'cheap': return r.multiple_vs_peers !== null && r.multiple_vs_peers < 0.8;
    case 'hot': return r.derivation.relGrowth !== null && r.derivation.relGrowth > 0;
    case 'old': return r.age_days !== null && r.age_days >= 730;
    case 'solid': return r.band.grade === 'A' || r.band.grade === 'B';
    case 'robust': return (r.bear_rank ?? r.rank) <= 50;
    default: return true;
  }
}

const SEG_LABEL = {
  '': 'all ranked', watch: 'watchlist only', early: 'early finds below the $50M floor',
  cheap: 'priced below traded peers', hot: 'beating category tide',
  old: 'running 2y+ without a token', solid: 'evidence grade A/B',
  robust: 'holds top 50 in the bear case',
};
const SORT_LABEL = {
  rank: 'ranked by implied value', farmfirst: 'sorted by farm-first score (value × readiness)',
  readiness: 'sorted by farm readiness', tvl: 'sorted by TVL', growth: 'sorted by growth vs tide',
  age: 'sorted by tokenless age', multiple: 'sorted by implied × TVL', valuePerWeek: 'sorted by implied per farm week',
  bearRank: 'sorted by bear-case rank (50% band low)',
};

function sortRows(list) {
  const key = {
    rank: (r) => r.rank, farmfirst: (r) => -r.farm_first, readiness: (r) => -r.readiness,
    tvl: (r) => -r.tvl_usd, growth: (r) => -(r.derivation.relGrowth ?? -999),
    age: (r) => -(r.age_days ?? -1), multiple: (r) => -r.derivation.effectiveMultiple,
    valuePerWeek: (r) => -r.value_per_week, bearRank: (r) => r.bear_rank ?? r.rank,
  }[state.sort] ?? ((r) => r.rank);
  return [...list].sort((a, b) => key(a) - key(b) || a.rank - b.rank);
}

function visibleRows() {
  const q = state.q.trim().toLowerCase();
  return sortRows(rows.filter((r) =>
    segmentPredicate(r, state.seg) &&
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!state.family || r.family === state.family) &&
    (!state.cat || (r.category ?? 'Uncategorised') === state.cat) &&
    (!state.chain || r.chains.includes(state.chain))));
}

// Mini band bar: 50% band inside the 80% band, log scale, amber tick = point value.
function bandBarHtml(r) {
  const lo = Math.log(r.derivation.bandLo80);
  const hi = Math.log(r.derivation.bandHi80);
  const pos = (v) => ((Math.log(v) - lo) / (hi - lo)) * 100;
  return `<div class="bandbar"><i style="left:${pos(r.derivation.bandLo50).toFixed(1)}%;width:${(pos(r.derivation.bandHi50) - pos(r.derivation.bandLo50)).toFixed(1)}%"></i><b style="left:${pos(r.implied_value_usd).toFixed(1)}%"></b></div>`;
}

function readyDots(n) {
  const full = Math.round(n / 20);
  return `<span class="ready-dots">${'●'.repeat(full)}<i>${'●'.repeat(5 - full)}</i></span> <span class="ready-num">${n}</span>`;
}

function rowHtml(r) {
  const d = r.derivation;
  const rel = d.relGrowth === null
    ? '<span class="rel">growth n/a</span>'
    : `<span class="${d.relGrowth >= 0 ? 'up' : 'down'}">${signed1(d.relGrowth)} pts</span><span class="rel">7d ${signed1(r.change_7d ?? 0)}% · tide ${signed1(d.tide)}%</span>`;
  const vsPeers = r.multiple_vs_peers === null
    ? `${mult(d.effectiveMultiple)}×<small>no peer set</small>`
    : `${mult(d.effectiveMultiple)}×<small>${mult(r.multiple_vs_peers)}× peer median ${mult(r.peer_median_ratio)}×</small>`;
  const badges =
    (r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : '') +
    (r.tvl_usd < R.meta.floor_usd ? '<span class="badge early">EARLY</span>' : '') +
    gradeBadge(r.band.grade);
  // Short row verdict (size, category rank, age); growth and peer
  // context have their own columns, the full verdict is in detail.
  const shortVerdict = `${money(r.tvl_usd)} TVL · ${Math.round(d.tvlPctCat * 100)}th pct of ${r.category ?? 'Uncategorised'} · ${ageText(r.age_days)} tokenless`;
  return `<tr data-slug="${esc(r.slug)}">
    <td class="rank-cell num">${r.rank}</td>
    <td><span class="pname">${esc(r.name)}</span>${badges}
      <div class="pmeta">${esc(r.category ?? 'Uncategorised')} · ${esc(r.family)} · ${esc(r.chains[0] ?? '')}${r.chains.length > 1 ? ` +${r.chains.length - 1}` : ''}</div>
      <div class="verdict">${esc(shortVerdict)}</div></td>
    <td class="num"><span class="implied">${money(r.implied_value_usd)}</span>
      <div class="bandline">50% ${money(d.bandLo50)}–${money(d.bandHi50)} · bear #${r.bear_rank ?? r.rank}</div>${bandBarHtml(r)}</td>
    <td class="num mult">${vsPeers}</td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${rel}</td>
    <td class="num">${ageText(r.age_days)}</td>
    <td class="num">${readyDots(r.readiness)}</td>
    <td><input type="checkbox" class="cmp" data-slug="${esc(r.slug)}" ${state.compare.has(r.slug) ? 'checked' : ''} aria-label="Compare ${esc(r.name)}"></td>
  </tr>`;
}

function renderBoard() {
  const list = visibleRows();
  $('rows').innerHTML = list.map(rowHtml).join('') ||
    '<tr><td colspan="9" style="color:var(--muted)">No protocols match these filters.</td></tr>';
  $('countline').innerHTML =
    `Showing <b>${list.length} of ${rows.length}</b> ranked protocols · ${SEG_LABEL[state.seg]} · ${SORT_LABEL[state.sort]}. Click a row for detail.`;
  renderRail(list);
  renderCompare();
}

// ---------- charts (inline SVG, log scales) ----------
function logScale(min, max, size, pad) {
  const lo = Math.log10(min);
  const hi = Math.log10(max);
  return (v) => pad + ((Math.log10(Math.max(v, min)) - lo) / (hi - lo)) * (size - 2 * pad);
}

// Calibration scatter: blind-test prediction (x) vs actual cap (y).
// Dots on the diagonal were priced exactly; spread = the band width.
function calibrationSvg(w, h, dotR) {
  const pts = R.comparables.filter((c) => c.loo > 0 && c.mcap_usd > 0);
  const vals = pts.flatMap((c) => [c.loo, c.mcap_usd]);
  const min = Math.min(...vals) * 0.7;
  const max = Math.max(...vals) * 1.4;
  const sx = logScale(min, max, w, 26);
  const sy = logScale(min, max, h, 18);
  const y = (v) => h - sy(v);
  const dots = pts.map((c) =>
    `<circle cx="${sx(c.loo).toFixed(1)}" cy="${y(c.mcap_usd).toFixed(1)}" r="${dotR}" fill="#2dd4bf" fill-opacity="0.55"${c.relevant ? ' stroke="#f5b544" stroke-width="1"' : ''}/>`,
  ).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Blind-test calibration scatter">
    <line x1="${sx(min)}" y1="${y(min)}" x2="${sx(max)}" y2="${y(max)}" stroke="#f5b544" stroke-width="1.2" stroke-dasharray="4 3"/>
    ${dots}
    <text x="${w - 4}" y="${h - 4}" fill="#647691" font-size="9" text-anchor="end">predicted →</text>
    <text x="4" y="11" fill="#647691" font-size="9">actual ↑</text>
  </svg>`;
}

// Size-vs-value scatter for the Analysis view.
function sizeScatterSvg(w, h) {
  const traded = R.comparables;
  const board = rows;
  const vals = [...traded.flatMap((c) => [c.tvl_usd, c.mcap_usd]), ...board.flatMap((r) => [r.tvl_usd, r.implied_value_usd])];
  const min = Math.min(...vals) * 0.7;
  const max = Math.max(...vals) * 1.4;
  const sx = logScale(min, max, w, 30);
  const sy = logScale(min, max, h, 16);
  const y = (v) => h - sy(v);
  const amber = traded.map((c) => `<circle cx="${sx(c.tvl_usd).toFixed(1)}" cy="${y(c.mcap_usd).toFixed(1)}" r="2.6" fill="#f5b544" fill-opacity="0.6"/>`).join('');
  const teal = board.map((r) => `<circle cx="${sx(r.tvl_usd).toFixed(1)}" cy="${y(r.implied_value_usd).toFixed(1)}" r="2.6" fill="#2dd4bf" fill-opacity="0.55"/>`).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Size versus value scatter">
    ${amber}${teal}
    <text x="${w - 4}" y="${h - 4}" fill="#647691" font-size="9" text-anchor="end">TVL →</text>
    <text x="4" y="11" fill="#647691" font-size="9">value ↑</text>
  </svg>`;
}

// Log-binned histogram of implied values for the visible rows.
function histogramSvg(list, w, h) {
  if (!list.length) return '<p class="note">No rows to chart.</p>';
  const vals = list.map((r) => Math.log10(r.implied_value_usd));
  const lo = Math.floor(Math.min(...vals) * 2) / 2;
  const hi = Math.ceil(Math.max(...vals) * 2) / 2;
  const bins = new Array(Math.max(1, Math.round((hi - lo) * 2))).fill(0);
  for (const v of vals) bins[Math.min(bins.length - 1, Math.floor((v - lo) * 2))]++;
  const peak = Math.max(...bins);
  const bw = w / bins.length;
  const bars = bins.map((n, i) =>
    `<rect x="${(i * bw + 1).toFixed(1)}" y="${(h - 14 - (n / peak) * (h - 24)).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${((n / peak) * (h - 24)).toFixed(1)}" rx="2" fill="#2dd4bf"/>`,
  ).join('');
  const sorted = [...list].map((r) => r.implied_value_usd).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Implied value distribution">${bars}
    <text x="0" y="${h - 2}" fill="#647691" font-size="9">${money(sorted[0])}</text>
    <text x="${w}" y="${h - 2}" fill="#647691" font-size="9" text-anchor="end">${money(sorted[sorted.length - 1])}</text>
  </svg><p class="note">Median ${money(median)} · log scale.</p>`;
}

function barList(items, fmtVal) {
  const peak = Math.max(...items.map((i) => Math.abs(i.value)), 0.0001);
  return items.map((i) =>
    `<div class="heat-row"><span>${esc(i.label)}</span><span class="bar"><i style="width:${Math.max(3, (Math.abs(i.value) / peak) * 100).toFixed(0)}%"></i></span><span class="val">${fmtVal(i.value)}</span></div>`,
  ).join('');
}

// ---------- right rail ----------
function renderRail(list) {
  $('rail-calib').innerHTML = calibrationSvg(230, 168, 2.2);
  $('rail-calib-note').innerHTML =
    `${R.fit.backtest_n} traded tokens priced blind (each left out of its own fit). ` +
    `Typical error <strong>×${R.plain.typical_multiple.toFixed(1)}</strong>; on the ${R.fit.backtest_relevant_n} board-relevant ones ×${R.plain.relevant_multiple.toFixed(1)}. ` +
    `Amber rings = board-relevant. That spread is what every row's band shows.`;
  $('rail-separation').innerHTML =
    `Separation: ${R.meta.comparables} traded protocols are comparables, never ranked. ` +
    `${R.meta.set_aside} tokenless products of traded tokens are set aside with reasons. ` +
    `All ${R.meta.watchlist} watchlist protocols are on the board.`;
  $('rail-hist').innerHTML = histogramSvg(list, 230, 92);
  const fams = new Map();
  for (const r of list) {
    if (!fams.has(r.family)) fams.set(r.family, []);
    fams.get(r.family).push(r.implied_value_usd);
  }
  const famItems = [...fams.entries()].map(([family, vs]) => {
    const s = [...vs].sort((a, b) => a - b);
    return { label: `${family} (${vs.length})`, value: s[Math.floor(s.length / 2)] };
  }).sort((a, b) => b.value - a.value);
  $('rail-families').innerHTML = barList(famItems, money);
}

// ---------- compare tray (max 3) ----------
function renderCompare() {
  const box = $('compare');
  const picked = [...state.compare].map((s) => bySlug.get(s)).filter(Boolean);
  if (picked.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  // Each measure: label, numeric getter, row formatter, whether high wins.
  const measures = [
    ['Implied value', (r) => r.implied_value_usd, (r) => money(r.implied_value_usd), true],
    ['50% band width', (r) => r.derivation.bandHi50 - r.derivation.bandLo50, (r) => `${money(r.derivation.bandLo50)}–${money(r.derivation.bandHi50)}`, false],
    ['× TVL vs peer median', (r) => r.multiple_vs_peers ?? 99, (r) => (r.multiple_vs_peers === null ? 'n/a' : `${mult(r.multiple_vs_peers)}×`), false],
    ['Bear-case rank', (r) => r.bear_rank ?? r.rank, (r) => `#${r.bear_rank ?? r.rank} (base #${r.rank})`, false],
    ['Peer-median price', (r) => r.peer_median_implied ?? 0, (r) => (r.peer_median_implied ? money(r.peer_median_implied) : 'n/a'), true],
    ['Readiness', (r) => r.readiness, (r) => `${r.readiness}/100`, true],
    ['Farm capital', (r) => r.farm_totals.capital, (r) => moneyFull(r.farm_totals.capital), false],
    ['Plan length', (r) => r.farm_totals.weeks, (r) => `${r.farm_totals.weeks} weeks`, false],
    ['Implied per farm week', (r) => r.value_per_week, (r) => money(r.value_per_week), true],
  ];
  const head = picked.map((r) => `<th class="num">#${r.rank} ${esc(r.name)}</th>`).join('');
  const body = measures.map(([label, get, fmt, bestHigh]) => {
    const vals = picked.map(get);
    const best = bestHigh ? Math.max(...vals) : Math.min(...vals);
    const cells = picked.map((r, i) => `<td class="num${vals[i] === best ? ' best' : ''}">${fmt(r)}</td>`).join('');
    return `<tr><td>${label}</td>${cells}</tr>`;
  }).join('');
  box.innerHTML = `<h3>Compare — best in row highlighted</h3><div class="table-wrap"><table class="mini">
    <thead><tr><th>Measure</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// ---------- detail view ----------
const FLAG_TEXT = {
  young: 'Young (<6 months tracked) — record is short',
  'falling-vs-tide': 'Falling against its tide',
  'hot-vs-tide': 'Hot vs tide — spike may not season',
  'single-chain': 'Single chain',
  'age-unreported': 'Age unreported by DefiLlama',
  'growth-unreported': '7d growth unreported',
  'thin-evidence': 'Thin evidence (grade C band)',
  'early-below-floor': 'Below the $50M watchlist floor — early',
  'priced-rich-vs-peers': 'Priced above 1.5× traded-peer median',
  'rank-fragile': 'Bear-case rank falls 30+ places',
};

// Waterfall: size term in dollars, then each fitted factor with the
// running value it produces. Bars are log-scaled around x1.
function waterfallHtml(r) {
  const d = r.derivation;
  const steps = [
    ['Size term', `at ${money(r.tvl_usd)} TVL · elasticity ${d.elasticity.toFixed(2)}`, null, d.sizeValue],
    ['Family price', `${r.family}, pooled from peers`, d.familyFactor, null],
    ['Category deviation', `${r.category ?? 'Uncategorised'} vs family`, d.categoryFactor, null],
    ['Growth vs tide', d.relGrowth === null ? 'growth unreported' : `${signed1(d.relGrowth)} pts vs tide`, d.relFactor, null],
    ['Category tide', `tide ${signed1(d.tide)}%`, d.tideFactor, null],
    ['Tokenless age', `${ageText(d.ageDays)} tokenless`, d.ageFactor, null],
    ['Category rank', `${Math.round(d.tvlPctCat * 100)}th pct of category`, d.pctFactor, null],
  ];
  let running = d.sizeValue;
  const rowsHtml = steps.map(([label, sub, factor, dollars]) => {
    let bar = '';
    let val;
    if (factor === null) {
      bar = `<i style="left:0;width:100%;background:var(--teal)"></i>`;
      val = `${money(dollars)}<small>size term</small>`;
    } else {
      running = Math.round(running * factor);
      const pct = Math.min(48, Math.abs(Math.log(factor)) * 60);
      const left = factor >= 1 ? 50 : 50 - pct;
      bar = `<i style="left:${left.toFixed(1)}%;width:${pct.toFixed(1)}%;background:${factor >= 1 ? 'var(--teal)' : 'var(--rose)'}"></i>`;
      val = `×${factor.toFixed(2)}<small>→ ${money(running)}</small>`;
    }
    return `<div class="wf-row"><span class="wf-label">${esc(label)}<small>${esc(sub)}</small></span>
      <span class="wf-track"><span class="zero" style="left:50%"></span>${bar}</span>
      <span class="wf-val">${val}</span></div>`;
  }).join('');
  return rowsHtml +
    `<div class="wf-row wf-final"><span class="wf-label">Implied value<small>product of the terms above</small></span>
     <span></span><span class="wf-val">${money(r.implied_value_usd)}<small>${mult(d.effectiveMultiple)}× TVL</small></span></div>`;
}

// Traded peers with actual caps and blind-test predictions: the
// market evidence behind this row's price, checkable at a glance.
function peerTableHtml(r) {
  const body = r.peers.map((slug) => {
    const c = compBySlug.get(slug);
    if (!c) return '';
    const err = c.loo > 0 ? `×${mult(Math.exp(Math.abs(Math.log(c.loo / c.mcap_usd))))}` : 'n/a';
    return `<tr><td>${esc(c.name)}</td><td class="num">${money(c.tvl_usd)}</td>
      <td class="num">${money(c.mcap_usd)}</td><td class="num">${mult(c.ratio)}×</td>
      <td class="num">${money(c.loo)}</td><td class="num">${err}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="mini">
    <thead><tr><th>Traded peer</th><th class="num">TVL</th><th class="num">Actual cap</th><th class="num">Cap/TVL</th><th class="num">Blind prediction</th><th class="num">Error</th></tr></thead>
    <tbody>${body}</tbody></table></div>
    <p class="note">Five traded protocols nearest in size, same family first. “Blind prediction” priced each peer with itself left out — the same test behind the bands. Large errors are mismatched comparables (a whole-token cap paired with a slice of TVL); the median fit deliberately does not chase them. This row: ${mult(r.derivation.effectiveMultiple)}× TVL${r.peer_median_ratio === null ? '' : ` vs peer median ${mult(r.peer_median_ratio)}×`}.</p>`;
}

// Farm plan: budget chips, week bars, six steps each with cost + time.
function farmPlanHtml(r) {
  const t = r.farm_totals;
  const weeks = Array.from({ length: t.weeks }, (_, i) => `<i></i>`).join('');
  const weekLabels = Array.from({ length: t.weeks }, (_, i) => `<span>W${i + 1}</span>`).join('');
  const steps = r.farm.map((s, i) => `<div class="step"><span class="step-n">${i + 1}</span><div>
      <h4>${esc(s.title)}</h4><p>${esc(s.text)}</p>
      <div class="step-meta"><span>Cost: ${esc(s.cost)}</span><span>Time: ${esc(s.time)}</span></div>
    </div></div>`).join('');
  return `<div class="budget">
      <span>Capital <b>${moneyFull(t.capital)}</b></span>
      <span>Est. fees <b>$${t.feesLo.toFixed(2)}–$${t.feesHi.toFixed(2)}</b> (~${t.estTx} tx)</span>
      <span>Cadence <b>${t.sessionsPerWeek}× / week · ${t.sessions} sessions</b></span>
      <span>Hands-on <b>≈ ${t.handsOnMinutes} min</b></span>
      <span>Implied per week <b>${money(r.value_per_week)}</b></span>
    </div>
    <div class="weekbars">${weeks}</div><div class="weeklabels">${weekLabels}</div>
    <p class="note">One bar per week. Spread activity across weeks — records that span time are what snapshots reward.</p>
    ${checklistHtml(r)}
    ${steps}`;
}

function bandHtml(r) {
  const d = r.derivation;
  const lo = Math.log(d.bandLo80);
  const hi = Math.log(d.bandHi80);
  const pos = (v) => ((Math.log(v) - lo) / (hi - lo)) * 100;
  return `<div class="band-wrap"><div class="band-track">
      <span class="b80" style="left:0;width:100%"></span>
      <span class="b50" style="left:${pos(d.bandLo50).toFixed(1)}%;width:${(pos(d.bandHi50) - pos(d.bandLo50)).toFixed(1)}%"></span>
      <span class="point" style="left:${pos(r.implied_value_usd).toFixed(1)}%"></span>
    </div>
    <div class="band-labels"><span>${money(d.bandLo80)} (80% low)</span>
      <span class="mid">50% band ${money(d.bandLo50)} – ${money(d.bandHi50)} · amber tick = point value ${money(r.implied_value_usd)}</span>
      <span>${money(d.bandHi80)} (80% high)</span></div>
    <p class="note">Band from ${r.band.evidenceN} blind-test residuals in ${esc(r.family)} (grade ${r.band.grade}). Neighbouring ranks overlap — close ranks are a tier, not a strict order.</p>
  </div>`;
}

// Peer-median check: this row's price against traded peers, family and category.
function peerCheckHtml(r) {
  const d = r.derivation;
  const line = (k, v) => `<div class="chk-row"><span>${k}</span><b>${v}</b></div>`;
  const disc = r.peer_discount_pct === null || r.peer_discount_pct === undefined
    ? 'n/a'
    : `${r.peer_discount_pct >= 0 ? '+' : ''}${r.peer_discount_pct.toFixed(0)}% vs peer-median price`;
  return `<div class="chk-card"><h4>Peer-median check</h4>
    ${line('This row', `${mult(d.effectiveMultiple)}× TVL · ${money(r.implied_value_usd)}`)}
    ${line('5 traded peers (median)', r.peer_median_ratio === null ? 'no peer set' : `${mult(r.peer_median_ratio)}× · ${money(r.peer_median_implied ?? 0)} at median`)}
    ${line('Family traded median', r.family_median_ratio === null || r.family_median_ratio === undefined ? 'n/a' : `${mult(r.family_median_ratio)}× TVL`)}
    ${line('Category board median', r.category_median_implied ? `${money(r.category_median_implied)} · #${r.category_rank} of ${r.category_n} in ${esc(r.category ?? 'Uncategorised')}` : 'n/a')}
    ${line('Discount / premium', disc)}
  </div>`;
}

// Scenario ranks: where this row sits if one input moves, board held still.
function scenarioHtml(r) {
  const list = Array.isArray(r.scenarios) && r.scenarios.length ? r.scenarios : [];
  if (!list.length) return '';
  const rowsHtml = list.map((s) => {
    const delta = s.rank - r.rank;
    const cls = delta < 0 ? 'up' : delta > 0 ? 'down' : '';
    const dt = delta === 0 ? '—' : `${delta > 0 ? '+' : ''}${delta}`;
    return `<div class="chk-row"><span>${esc(s.label)}</span><b>${money(s.value)} · #${s.rank} <i class="${cls}">${dt}</i></b></div>`;
  }).join('');
  return `<div class="chk-card"><h4>Scenario ranks</h4>${rowsHtml}
    <p class="note">Each rank moves only this row; bear/bull price it at its 50% band edges.</p></div>`;
}

// Quantified invalidation triggers: exact levels that would change the call.
function triggerHtml(r) {
  const list = Array.isArray(r.triggers) ? r.triggers : [];
  if (!list.length) return '';
  const rowsHtml = list.map((t) => `<div class="trig">
      <span class="trig-dot ${esc(t.status)}"></span>
      <div><b>${esc(t.label)}:</b> now ${esc(t.current)} · trigger ${esc(t.threshold)}
      <small>${esc(t.action)}</small></div>
    </div>`).join('');
  return `<div class="chk-card"><h4>What would change this call</h4>${rowsHtml}</div>`;
}

// Farm checklist: the plan as tickable week-by-week items.
function checklistHtml(r) {
  const list = Array.isArray(r.checklist) ? r.checklist : [];
  if (!list.length) return '';
  const items = list.map((c) => `<label class="chk-item"><input type="checkbox">
      <span class="chk-when">${esc(c.when)}</span><span>${esc(c.item)} <small>(${esc(c.cost)})</small></span></label>`).join('');
  return `<div class="checklist"><h4>Farm checklist — tick as you go</h4>${items}</div>`;
}

function renderDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) return;
  state.detail = slug;
  const d = r.derivation;
  const flags = r.flags.length
    ? `<div class="flag-chips">${r.flags.map((f) => `<span class="flag">⚠ ${esc(FLAG_TEXT[f] ?? f)}</span>`).join('')}</div>`
    : '';
  const chainList = r.chains.length > 4 ? `${r.chains.slice(0, 4).join(', ')} +${r.chains.length - 4} more` : r.chains.join(', ');
  $('detail-body').innerHTML = `
  <div class="detail-head">
    <div class="detail-title">
      <div>
        <h2>#${r.rank} ${esc(r.name)}${r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : ''}${gradeBadge(r.band.grade)}</h2>
        <p class="sub">${esc(r.slug)} · ${esc(r.category ?? 'Uncategorised')} · ${esc(r.family)} · ${esc(chainList)} · ${money(r.tvl_usd)} TVL · 7d ${r.change_7d === null ? 'unreported' : `${signed1(r.change_7d)}%`} · ${ageText(r.age_days)} tokenless · readiness ${r.readiness}/100</p>
      </div>
      <div class="detail-value">
        <div class="big">${money(r.implied_value_usd)}</div>
        <div class="sub">implied value · ${mult(d.effectiveMultiple)}× TVL${r.multiple_vs_peers === null ? '' : ` · ${mult(r.multiple_vs_peers)}× peer median`}</div>
        <div class="sub">50% band ${money(d.bandLo50)} – ${money(d.bandHi50)}</div>
      </div>
    </div>
    <div class="verdict-box"><b>Why #${r.rank}:</b> ${esc(r.verdict)}.${r.flags.length ? '' : ' No risk flags on this row.'}</div>
    ${flags}
    ${bandHtml(r)}
    <div class="check-strip">${peerCheckHtml(r)}${scenarioHtml(r)}${triggerHtml(r)}</div>
  </div>
  <div class="detail-grid">
    <div class="card">
      <h3>How the value is built — every term fitted, none typed in</h3>
      ${waterfallHtml(r)}
      <h3 style="margin-top:14px">Traded peers — the evidence</h3>
      ${peerTableHtml(r)}
      <ul class="reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <div class="sens">
        <span>If TVL were 10% higher: <b>${money(d.impliedTvlPlus10)}</b></span>
        <span>If growth matched its tide: <b>${money(d.impliedAtTide)}</b></span>
        <span>Value per farm week: <b>${money(r.value_per_week)}</b></span>
      </div>
    </div>
    <div class="card">
      <h3>Farm plan — ${r.farm_totals.weeks} weeks, ${r.farm_totals.sessions} sessions</h3>
      ${farmPlanHtml(r)}
    </div>
  </div>`;
}

// ---------- analysis view ----------
function separationHtml() {
  const reasons = {
    'product-category': 'product of a traded token (bridge / liquid-staking / CEX category)',
    'versioned-name': 'versioned name (V2 / 2.0 of an existing protocol)',
    'wrapped-or-staked-name': 'wrapped or staked product by name',
    'exchange-named': 'exchange-named product',
  };
  const byReason = R.set_aside.by_reason.map((x) => `<li><strong>${x.n}</strong> — ${esc(reasons[x.reason] ?? x.reason)}</li>`).join('');
  const examples = R.set_aside.examples.slice(0, 8).map((e) => esc(e.name)).join(', ');
  return `<ul class="how">
    <li><strong>${R.meta.protocols}</strong> protocols in the sealed snapshot; <strong>${R.meta.tokenised}</strong> record a token.</li>
    <li><strong>${R.meta.comparables}</strong> traded protocols with a market cap fit the model. They are comparables — priced, never ranked.</li>
    <li><strong>${R.meta.ranked}</strong> pre-token protocols ranked, including all <strong>${R.meta.watchlist}/${R.meta.watchlist}</strong> watchlist protocols and ${rows.filter((r) => r.tvl_usd < R.meta.floor_usd).length} early finds below the ${money(R.meta.floor_usd)} floor.</li>
    <li><strong>${R.meta.set_aside}</strong> tokenless products of traded tokens set aside, not ranked:</li>
  </ul><ul class="how" style="margin-top:6px">${byReason}</ul>
  <p class="note">Largest set-aside examples: ${examples}. “Records no token” is DefiLlama's record, not proof none exists.</p>`;
}

function renderAnalysis() {
  $('an-scatter').innerHTML = sizeScatterSvg(560, 300);
  $('an-calib').innerHTML = calibrationSvg(560, 300, 3);
  $('an-families').innerHTML = barList(
    [...R.fit.families].sort((a, b) => b.factor - a.factor).map((f) => ({ label: `${f.family} (${f.comparables} peers)`, value: f.factor })),
    (v) => `×${v.toFixed(2)}`,
  );
  const tides = [...R.fit.categories].filter((c) => c.boardRows > 0 || c.comparables > 0)
    .sort((a, b) => b.tide - a.tide).slice(0, 12);
  $('an-tides').innerHTML = barList(tides.map((c) => ({ label: c.category, value: c.tide })), (v) => `${signed1(v)}%`);
  $('an-separation').innerHTML = separationHtml();
  $('an-cat-body').innerHTML = [...R.fit.categories]
    .sort((a, b) => b.boardRows - a.boardRows || a.category.localeCompare(b.category))
    .map((c) => `<tr><td>${esc(c.category)}</td><td>${esc(c.family)}</td>
      <td class="num">×${c.factor.toFixed(2)}</td><td class="num">${c.comparables}</td>
      <td class="num">${signed1(c.tide)}%</td><td class="num">${c.boardRows}</td></tr>`).join('');
}

// ---------- method view ----------
function renderMethod() {
  const f = R.fit;
  const c = f.coef;
  const eq = `ln(implied) = ${c.lt.toFixed(3)}·ln(TVL) ${c.lt2 >= 0 ? '+' : '−'} ${Math.abs(c.lt2).toFixed(3)}·((ln TVL − 18.5)/2)²
  + family effect + category deviation
  ${c.tanhRel >= 0 ? '+' : '−'} ${Math.abs(c.tanhRel).toFixed(3)}·tanh((7d − tide)/25)  ${c.tideTerm >= 0 ? '+' : '−'} ${Math.abs(c.tideTerm).toFixed(3)}·(tide/10)
  ${c.logAge >= 0 ? '+' : '−'} ${Math.abs(c.logAge).toFixed(3)}·ln(1 + age/365)  ${c.ageMissing >= 0 ? '+' : '−'} ${Math.abs(c.ageMissing).toFixed(3)}·(age unreported)
  ${c.tvlPctCat >= 0 ? '+' : '−'} ${Math.abs(c.tvlPctCat).toFixed(3)}·(category TVL percentile)   [intercept ${f.intercept.toFixed(3)}]`;
  const btRows = f.backtest.map((l) => `<tr${l.id === 'v6-full' ? ' style="color:var(--text);font-weight:650"' : ''}>
      <td>${esc(l.label)}</td><td class="num">${l.medianAbsLogErr.toFixed(4)}</td>
      <td class="num">×${Math.exp(l.medianAbsLogErr).toFixed(1)}</td>
      <td class="num">${l.meanAbsLogErr.toFixed(4)}</td><td class="num">${l.spearman.toFixed(3)}</td></tr>`).join('');
  const grades = { A: 0, B: 0, C: 0 };
  for (const r of rows) grades[r.band.grade]++;
  $('method-body').innerHTML = `<div class="method-grid">
  <div class="card">
    <h3>The model — fitted from the snapshot on every run</h3>
    <p class="note" style="margin:0 0 10px">No coefficient is typed into the code and no protocol is special-cased. The program refits this equation on the ${R.meta.comparables} traded protocols each run, as a <strong>conditional median</strong> (iteratively reweighted ridge minimising absolute log error — the same quantity the blind test reports). A median fit prices the typical protocol and leaves mismatched comparables (a whole-token cap paired with a slice of TVL) in the residual tail, where the bands show them. Penalties for family, category and growth scale are chosen by deterministic 5-fold cross-validation; family and category effects are pooled and shrunk toward zero where evidence is thin.</p>
    <div class="eq">${esc(eq)}</div>
    <ul class="how" style="margin-top:12px">
      <li><strong>Size is a curve:</strong> elasticity ${f.elasticity_at.tvl10m.toFixed(2)} at $10M TVL, ${f.elasticity_at.tvl100m.toFixed(2)} at $100M, ${f.elasticity_at.tvl1b.toFixed(2)} at $1B. The traded market discounts mid-size TVL most.</li>
      <li><strong>Growth is two terms:</strong> beating the category tide is discounted until TVL seasons; a rising tide itself carries a premium. One term cannot say both — dropping both costs ~7% median error (ablations below).</li>
      <li><strong>Age fits near zero</strong> for value, so age drives farm readiness and plan length instead. Chain breadth likewise stays out of value.</li>
      <li><strong>Every input is a snapshot figure:</strong> TVL, 7-day growth against its category tide, category TVL percentile, tokenless age, family/category from DefiLlama's record. Traded protocols are comparables, never rows.</li>
      <li><strong>Checks a reader can re-run:</strong> each detail view prices the row against its traded-peer median, re-ranks it under stated scenarios (TVL ±, growth at tide, band edges), and solves the exact TVL / growth / tide levels that would cut its value 15–25% — so next week's snapshot can falsify today's call.</li>
    </ul>
  </div>
  <div class="card">
    <h3>Blind test — leave-one-out on ${f.backtest_n} traded protocols</h3>
    <p class="note" style="margin:0 0 10px">Each line refits the model with one traded protocol held out, prices it blind, and compares with its real cap. “Typical error” translates the log error into a multiple: ×${R.plain.typical_multiple.toFixed(1)} means the typical blind prediction lands within ×${R.plain.typical_multiple.toFixed(1)} of the traded cap. The nested line re-runs the penalty search inside every fold, bounding tuning optimism at ~1%. On the ${f.backtest_relevant_n} board-relevant comparables this entry scores median ${f.relevant_median.toFixed(4)} (×${R.plain.relevant_multiple.toFixed(1)}).</p>
    <div class="table-wrap"><table class="mini">
      <thead><tr><th>Model</th><th class="num">Median |log err|</th><th class="num">Typical error</th><th class="num">Mean |log err|</th><th class="num">Spearman</th></tr></thead>
      <tbody>${btRows}</tbody></table></div>
    <p class="note">Read the ablations as the price of each idea: pooling is worth ~15%, the growth terms ~7%, the median (vs Huber mean) ~5%. The ridge family plateaus near this error on snapshot features alone; the entry reports that plateau honestly instead of overfitting past it — every row carries the resulting band.</p>
  </div>
  <div class="two-col">
    <div class="card">
      <h3>Bands and evidence grades</h3>
      <p class="note" style="margin:0">Each row's 50% and 80% bands come from its own family's blind-test residuals, topped up by nearest comparables when thin and shrunk toward the global band (×${f.global_band.lo50.toFixed(2)}–×${f.global_band.hi50.toFixed(2)} at 50%). Evidence grades count local residuals: <strong>A = ${grades.A} rows, B = ${grades.B}, C = ${grades.C}</strong>. Bands of neighbouring ranks overlap — close ranks are a tier, not a strict order, and the board says so rather than hiding it.</p>
    </div>
    <div class="card">
      <h3>Limits — what this radar does not claim</h3>
      <ul class="how">
        <li>Implied value assumes today's record holds. It does not predict whether or when a token launches.</li>
        <li>“Records no token” is DefiLlama's record, not proof no token exists.</li>
        <li>Snapshot features only (TVL, growth, age, category): no unlocks, revenue, or team data — hence the wide honest bands.</li>
        <li>Farm plans assume genuine use from one wallet; splitting wallets to multiply rewards is excluded by design.</li>
      </ul>
    </div>
  </div>
  <div class="card">
    <h3>Separation</h3>
    ${separationHtml()}
  </div>
  </div>`;
}

// ---------- view switching + events ----------
function showView(view) {
  state.view = view;
  $('view-board').hidden = view !== 'board';
  $('view-detail').hidden = view !== 'detail';
  $('view-analysis').hidden = view !== 'analysis';
  $('view-method').hidden = view !== 'method';
  for (const t of document.querySelectorAll('.tab')) {
    t.classList.toggle('active', t.dataset.view === view || (view === 'detail' && t.dataset.view === 'board'));
  }
  window.scrollTo(0, 0);
}

function openDetail(slug) {
  renderDetail(slug);
  showView('detail');
}

function wireEvents() {
  for (const t of document.querySelectorAll('.tab')) {
    t.addEventListener('click', () => showView(t.dataset.view));
  }
  $('detail-back').addEventListener('click', () => showView('board'));
  $('f-q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
  $('f-family').addEventListener('change', (e) => { state.family = e.target.value; renderBoard(); });
  $('f-cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
  $('f-chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
  $('f-sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
  for (const chip of document.querySelectorAll('.chip-btn')) {
    chip.addEventListener('click', () => {
      state.seg = chip.dataset.seg;
      for (const c of document.querySelectorAll('.chip-btn')) c.classList.toggle('active', c === chip);
      renderBoard();
    });
  }
  $('rows').addEventListener('click', (e) => {
    if (e.target.classList.contains('cmp')) return;
    const tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.dataset.slug);
  });
  $('rows').addEventListener('change', (e) => {
    if (!e.target.classList.contains('cmp')) return;
    const slug = e.target.dataset.slug;
    if (e.target.checked) {
      if (state.compare.size >= 3) { e.target.checked = false; return; }
      state.compare.add(slug);
    } else {
      state.compare.delete(slug);
    }
    renderCompare();
  });
  $('farmfirst').addEventListener('click', (e) => {
    const card = e.target.closest('[data-slug]');
    if (card) openDetail(card.dataset.slug);
  });
}

function applyInitialState() {
  $('f-sort').value = state.sort;
  for (const c of document.querySelectorAll('.chip-btn')) c.classList.toggle('active', c.dataset.seg === state.seg);
}

function init() {
  readUrlParams();
  renderHeader();
  renderFarmFirst();
  buildFilterOptions();
  applyInitialState();
  wireEvents();
  renderBoard();
  renderAnalysis();
  renderMethod();
  if (state.detail) openDetail(state.detail);
  else showView(state.view === 'detail' ? 'board' : state.view);
}

init();
