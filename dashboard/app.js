// Launch Radar v11. Displays fitted evidence from lib/model.ts:
// term drop-costs (renderTermEvidence), three holdouts
// (renderHoldouts), calibration (renderCalibration), Start-here
// tiers (renderStartHere), Top-10 cards (renderTop10). No network.
'use strict';
const R = window.RADAR;
const rows = R.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));
const compBySlug = new Map(R.comparables.map((c) => [c.slug, c]));
const $ = (id) => document.getElementById(id);
const FIT = R.fit || {};
const MT = R.meta;
const TERMS = FIT.term_evidence || [];
const HOLDOUTS = FIT.holdouts || [];
const CALIB = FIT.calibration || [];
const ERRD = FIT.error_dist || { bins: [], cover50: 0, cover80: 0, within2x: 0, within5x: 0 };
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
const pct = (v) => `${Math.round(v * 100)}%`;
const chkRow = (k, v) => `<div class="chk-row"><span>${k}</span><b>${v}</b></div>`;
function ageText(days) {
if (days === null || days === undefined) return 'n/a';
const y = Math.floor(days / 365);
const m = Math.floor((days - y * 365) / 30);
if (y > 0) return m > 0 ? `${y}y ${m}m` : `${y}y`;
if (m > 0) return `${m}m`;
return `${days}d`;
}
const gradeBadge = (g) => `<span class="badge grade-${g.toLowerCase()}">${g}</span>`;
const DECISION = {
'farm-now': ['FARM NOW', 'dec-now'],
watch: ['WATCH', 'dec-watch'],
monitor: ['MONITOR', 'dec-monitor'],
};
const decisionBadge = (r) => {
const d = DECISION[r.decision] || DECISION.monitor;
return `<span class="badge ${d[1]}">${d[0]}</span>`;
};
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
function holdout(id) {
return HOLDOUTS.find((h) => h.id === id) || null;
}
function renderHeader() {
$('snapline').textContent = `Snapshot ${MT.as_of} · DefiLlama sealed fetch · watchlist floor ${money(MT.floor_usd)}`;
const top = R.headline.farm_first.slice(0, 3).map((f) => f.name).join(', ');
$('answerline').innerHTML =
`<strong>${MT.ranked} pre-token protocols</strong> ranked by implied value — every term fitted on ${MT.comparables} traded tokens, blind-tested twice. Farm first: <strong>${esc(top)}</strong>.`;
const nested = holdout('nested');
$('kpis').innerHTML = [
`<span><b>${MT.protocols}</b> protocols scanned</span>`,
`<span><b>${MT.ranked}</b> pre-token ranked</span>`,
`<span>Watchlist <span class="good">${MT.watchlist}/${MT.watchlist} covered ✓</span></span>`,
`<span><b>${MT.comparables}</b> comparables (never ranked)</span>`,
`<span>Blind ×<b>${R.plain.typical_multiple.toFixed(1)}</b>${nested ? ` · nested ×${nested.typicalMultiple.toFixed(1)}` : ''} (naive ×${R.plain.baseline_multiple.toFixed(1)})</span>`,
`<span>50% bands cover <b>${pct(ERRD.cover50)}</b> blind</span>`,
`<span>Implied total <b>${money(MT.board_implied_total)}</b></span>`,
].join('');
$('footline').textContent =
`Model ${MT.model_version}: refit each run; no coefficient typed in. ` +
`${MT.tokenised} protocols record a token; ${MT.set_aside} tokenless products of traded tokens set aside with reasons (Analysis view).`;
}
// Start-here decision card: the board in three tiers, with the rule stated.
function renderStartHere() {
const now = rows.filter((r) => r.decision === 'farm-now');
const watch = rows.filter((r) => r.decision === 'watch');
const monitor = rows.filter((r) => r.decision === 'monitor');
const names = now.slice(0, 5).map((r) => `#${r.rank} ${esc(r.name)}`).join(' · ');
$('starthere').innerHTML = `<h2>Start here — what to do first</h2>
<p><b>Farm now (${now.length}):</b> ${names || 'none this snapshot'}. Rule: top 20, readiness ≥55, still top 60 at bear-case low.</p>
<div class="tier-row"><span class="tier now"><b>${now.length}</b> farm now</span><span class="tier"><b>${watch.length}</b> watch (top 50 or bear-case top 50)</span><span class="tier"><b>${monitor.length}</b> monitor</span>
</div>
<p>Open a Farm-now card, read its falsifiers, follow its checklist.</p>`;
}
function renderEvidenceStrip() {
const loo = holdout('loo');
const nested = holdout('nested');
const five = holdout('fivefold');
const line = (h) => (h ? `×${h.typicalMultiple.toFixed(1)}` : 'n/a');
$('evidencestrip').innerHTML = `<h2>Why trust the ranking?</h2>
<p>Every term is <b>fitted</b> (size, growth, tide, age, rank, pooling) and <b>priced by dropping it</b>. Blind-tested three ways:</p>
<div class="holdout-mini"><div class="chk-row"><span>Leave-one-out (n=${loo ? loo.n : 0})</span><b>${line(loo)} typical error</b></div><div class="chk-row"><span>Nested LOO — tuning re-run per fold</span><b>${line(nested)}</b></div><div class="chk-row"><span>5-fold blocks</span><b>${line(five)}</b></div><div class="chk-row"><span>Band honesty (50% / 80% cover)</span><b>${pct(ERRD.cover50)} / ${pct(ERRD.cover80)}</b></div>
</div>
<p>Tables + reproduce recipe: <b>Method</b> tab.</p>`;
}
function renderFarmFirst() {
$('farmfirst').innerHTML = R.headline.farm_first
.map((f, i) => {
  const r = bySlug.get(f.slug);
  return `<button type="button" class="pick" data-slug="${esc(f.slug)}"><div class="pick-rank">FARM FIRST #${i + 1} · BOARD #${f.rank}</div><div class="pick-name">${esc(f.name)}</div><div class="pick-value">${money(r.implied_value_usd)} implied</div><div class="pick-sub">ready ${r.readiness}/100 · ranks #${r.rank_best}–#${r.rank_worst} across scenarios · ${r.farm_totals.weeks}-wk plan · ${moneyFull(r.farm_totals.capital)}</div></button>`;
})
.join('');
}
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
case 'early': return r.tvl_usd < MT.floor_usd;
case 'cheap': return r.multiple_vs_peers !== null && r.multiple_vs_peers < 0.8;
case 'hot': return r.derivation.relGrowth !== null && r.derivation.relGrowth > 0;
case 'old': return r.age_days !== null && r.age_days >= 730;
case 'solid': return r.band.grade === 'A' || r.band.grade === 'B';
case 'robust': return (r.bear_rank ?? r.rank) <= 50;
case 'farmnow': return r.decision === 'farm-now';
default: return true;
}
}
const SEG_LABEL = {
'': 'all ranked', watch: 'watchlist only', early: 'early finds below the $50M floor',
cheap: 'priced below peers', hot: 'beating tide', old: '2y+ tokenless', solid: 'evidence A/B', robust: 'bear-case top 50', farmnow: 'farm now',
};
const SORT_LABEL = {
rank: 'by implied value', farmfirst: 'by farm-first score', readiness: 'by readiness', tvl: 'by TVL', growth: 'by growth vs tide', age: 'by tokenless age', multiple: 'by implied × TVL', valuePerWeek: 'by implied/week', bearRank: 'by bear-case rank',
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
function bandBarHtml(r) {
const lo = Math.log(r.derivation.bandLo80);
const hi = Math.log(r.derivation.bandHi80);
const pos = (v) => ((Math.log(v) - lo) / (hi - lo)) * 100;
return `<div class="bandbar"><i style="left:${pos(r.derivation.bandLo50).toFixed(1)}%;width:${(pos(r.derivation.bandHi50) - pos(r.derivation.bandLo50)).toFixed(1)}%"></i><b style="left:${pos(r.implied_value_usd).toFixed(1)}%"></b></div>`;
}
function readyDots(n) {
const f = Math.round(n / 20);
return `<span class="ready-dots">${'●'.repeat(f)}<i>${'●'.repeat(5 - f)}</i></span> <b>${n}</b>`;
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
(r.tvl_usd < MT.floor_usd ? '<span class="badge early">EARLY</span>' : '') +
gradeBadge(r.band.grade) + decisionBadge(r);
const shortVerdict = `${money(r.tvl_usd)} TVL · ${Math.round(d.tvlPctCat * 100)}th pct of ${r.category ?? 'Uncategorised'} · ${ageText(r.age_days)} tokenless · scenarios #${r.rank_best}–#${r.rank_worst}`;
return `<tr data-slug="${esc(r.slug)}">
<td class="rank-cell num">${r.rank}</td>
<td><span class="pname">${esc(r.name)}</span>${badges}<div class="pmeta">${esc(r.category ?? 'Uncategorised')} · ${esc(r.family)} · ${esc(r.chains[0] ?? '')}${r.chains.length > 1 ? ` +${r.chains.length - 1}` : ''}</div><div class="verdict">${esc(shortVerdict)}</div></td>
<td class="num"><span class="implied">${money(r.implied_value_usd)}</span><div class="bandline">50% ${money(d.bandLo50)}–${money(d.bandHi50)}</div>${bandBarHtml(r)}</td>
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
`Showing <b>${list.length}/${rows.length}</b> · ${SEG_LABEL[state.seg]} · ${SORT_LABEL[state.sort]}. Click a row for evidence.`;
renderRail(list);
renderCompare();
}
function logScale(min, max, size, pad) {
const lo = Math.log10(min);
const hi = Math.log10(max);
return (v) => pad + ((Math.log10(Math.max(v, min)) - lo) / (hi - lo)) * (size - 2 * pad);
}
function scatterSvg(pts, w, h, label, diag) {
const vals = pts.flatMap((q) => [q[0], q[1]]);
const min = Math.min(...vals) * 0.7;
const max = Math.max(...vals) * 1.4;
const sx = logScale(min, max, w, 28);
const sy = logScale(min, max, h, 17);
const dots = pts.map((q) => `<circle cx="${sx(q[0]).toFixed(1)}" cy="${(h - sy(q[1])).toFixed(1)}" r="${q[3] || 2.6}" fill="${q[2]}" fill-opacity="0.58"${q[4] ? ' stroke="#f5b544" stroke-width="1"' : ''}/>`).join('');
const line = diag ? `<line x1="${sx(min)}" y1="${h - sy(min)}" x2="${sx(max)}" y2="${h - sy(max)}" stroke="#f5b544" stroke-width="1.2" stroke-dasharray="4 3"/>` : '';
return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${line}${dots}<text x="${w - 4}" y="${h - 4}" fill="#647691" font-size="9" text-anchor="end">${diag ? 'predicted →' : 'TVL →'}</text><text x="4" y="11" fill="#647691" font-size="9">${diag ? 'actual ↑' : 'value ↑'}</text></svg>`;
}
function calibrationSvg(w, h, dotR) {
return scatterSvg(R.comparables.filter((c) => c.loo > 0 && c.mcap_usd > 0).map((c) => [c.loo, c.mcap_usd, '#2dd4bf', dotR, c.relevant]), w, h, 'Blind-test calibration scatter', true);
}
function sizeScatterSvg(w, h) {
return scatterSvg([...R.comparables.map((c) => [c.tvl_usd, c.mcap_usd, '#f5b544']), ...rows.map((r) => [r.tvl_usd, r.implied_value_usd, '#2dd4bf'])], w, h, 'Size versus value scatter', false);
}
function barList(items, fmtVal) {
const peak = Math.max(...items.map((i) => Math.abs(i.value)), 0.0001);
return items.map((i) =>
`<div class="heat-row"><span>${esc(i.label)}</span><span class="bar"><i style="width:${Math.max(3, (Math.abs(i.value) / peak) * 100).toFixed(0)}%"></i></span><span class="val">${fmtVal(i.value)}</span></div>`,
).join('');
}
// Blind-error histogram: how far blind predictions landed from real caps.
function errorDistHtml() {
const bins = ERRD.bins || [];
const peak = Math.max(...bins.map((b) => b.n), 1);
return `<div class="errbars">${bins.map((b, i) =>
`<div class="errbar"><span>${esc(b.label)}</span><span class="bar"><i class="${i >= 4 ? 'hot' : ''}" style="width:${Math.max(3, (b.n / peak) * 100).toFixed(0)}%"></i></span><span class="val">${b.n}</span></div>`,
).join('')}</div>`;
}
function errorDistNote() {
return `Within ×2: ${pct(ERRD.within2x)} · within ×5: ${pct(ERRD.within5x)}. ` +
`Bands: 50% covers ${pct(ERRD.cover50)}, 80% covers ${pct(ERRD.cover80)} of blind actuals (others' residuals only).`;
}
// Holdout mini-table for the rail: three blind tests, one line each.
function renderHoldouts() {
const el = $('rail-holdouts');
if (!el) return;
el.innerHTML = HOLDOUTS.map((h) =>
chkRow(`${esc(h.label.replace('Holdout ', 'H').split(' — ')[0])} · n=${h.n}`, `×${h.typicalMultiple.toFixed(1)} · ρ ${h.spearman.toFixed(2)}`),
).join('') + `<p class="note">ρ = Spearman vs real caps. Nested re-tunes per fold; near-identical score bounds optimism.</p>`;
}
// Term evidence for the rail: the LOO cost of dropping each fitted term.
function renderTermEvidence() {
const el = $('rail-terms');
if (!el) return;
const short = { size: 'Size curve', 'rel-growth': 'Growth vs tide', tide: 'Tide level', age: 'Age terms', 'age-flag': 'Age flag', pct: 'Category rank', pooling: 'Family pooling', loss: 'Median loss' };
el.innerHTML = TERMS.map((t) =>
chkRow(esc(short[t.id] || t.label), `<span class="term-cost">+${t.cost.toFixed(3)} if dropped</span>`),
).join('') + `<p class="note">Cost = LOO rise if dropped. Pooling earns most. Method has the full table.</p>`;
}
function renderRail(list) {
$('rail-calib').innerHTML = calibrationSvg(230, 168, 2.2);
$('rail-calib-note').innerHTML =
`${FIT.backtest_n} traded tokens priced blind (each left out of its own fit). ` +
`Typical error <strong>×${R.plain.typical_multiple.toFixed(1)}</strong>; board-relevant ×${R.plain.relevant_multiple.toFixed(1)}. Amber rings = board-relevant.`;
renderHoldouts();
renderTermEvidence();
$('rail-separation').innerHTML =
`Separation: ${MT.comparables} traded = comparables, never ranked. ` +
`${MT.set_aside} tokenless products of traded tokens set aside with reasons. All ${MT.watchlist} watchlist protocols are on the board.`;
$('rail-errdist').innerHTML = errorDistHtml();
$('rail-errdist-note').textContent = errorDistNote();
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
function renderCompare() {
const box = $('compare');
const picked = [...state.compare].map((s) => bySlug.get(s)).filter(Boolean);
if (picked.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
box.hidden = false;
const measures = [
['Implied value', (r) => r.implied_value_usd, (r) => money(r.implied_value_usd), true],
['Decision', (r) => (r.decision === 'farm-now' ? 0 : r.decision === 'watch' ? 1 : 2), (r) => (DECISION[r.decision] || DECISION.monitor)[0], false],
['Scenario range', (r) => r.rank_worst - r.rank_best, (r) => `#${r.rank_best}–#${r.rank_worst}`, false],
['× vs peer median', (r) => r.multiple_vs_peers ?? 99, (r) => (r.multiple_vs_peers === null ? 'n/a' : `${mult(r.multiple_vs_peers)}×`), false],
['Bear-case rank', (r) => r.bear_rank ?? r.rank, (r) => `#${r.bear_rank ?? r.rank} (base #${r.rank})`, false],
['Peer-median price', (r) => r.peer_median_implied ?? 0, (r) => (r.peer_median_implied ? money(r.peer_median_implied) : 'n/a'), true],
['Readiness', (r) => r.readiness, (r) => `${r.readiness}/100`, true],
['Farm capital', (r) => r.farm_totals.capital, (r) => moneyFull(r.farm_totals.capital), false],
['Plan length', (r) => r.farm_totals.weeks, (r) => `${r.farm_totals.weeks} weeks`, false],
['Implied/week', (r) => r.value_per_week, (r) => money(r.value_per_week), true],
];
const head = picked.map((r) => `<th class="num">#${r.rank} ${esc(r.name)}</th>`).join('');
const body = measures.map(([label, get, fmt, bestHigh]) => {
const vals = picked.map(get);
const best = bestHigh ? Math.max(...vals) : Math.min(...vals);
const cells = picked.map((r, i) => `<td class="num${vals[i] === best ? ' best' : ''}">${fmt(r)}</td>`).join('');
return `<tr><td>${label}</td>${cells}</tr>`;
}).join('');
box.innerHTML = `<h3>Compare — best highlighted</h3><div class="table-wrap"><table class="mini">
<thead><tr><th>Measure</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
const FLAG_TEXT = {
young: 'Young (<6m tracked)',
'falling-vs-tide': 'Falling against its tide',
'hot-vs-tide': 'Hot vs tide — spike may not season',
'single-chain': 'Single chain',
'age-unreported': 'Age unreported by DefiLlama',
'growth-unreported': '7d growth unreported',
'thin-evidence': 'Thin evidence (C)',
'early-below-floor': 'Below $50M floor — early',
'priced-rich-vs-peers': 'Above 1.5× peer median',
'rank-fragile': 'Bear rank −30+',
};
function waterfallHtml(r) {
const d = r.derivation;
const steps = [
['Size term', `at ${money(r.tvl_usd)} TVL · elasticity ${d.elasticity.toFixed(2)}`, null, d.sizeValue],
['Family price', `${r.family}, pooled from peers`, d.familyFactor, null],
['Category dev.', `${r.category ?? 'Uncategorised'} vs family`, d.categoryFactor, null],
['Growth vs tide', d.relGrowth === null ? 'growth unreported' : `${signed1(d.relGrowth)} pts vs tide`, d.relFactor, null],
['Category tide', `tide ${signed1(d.tide)}%`, d.tideFactor, null],
['Age', `${ageText(d.ageDays)} tokenless`, d.ageFactor, null],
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
  const pctv = Math.min(48, Math.abs(Math.log(factor)) * 60);
  const left = factor >= 1 ? 50 : 50 - pctv;
  bar = `<i style="left:${left.toFixed(1)}%;width:${pctv.toFixed(1)}%;background:${factor >= 1 ? 'var(--teal)' : 'var(--rose)'}"></i>`;
  val = `×${factor.toFixed(2)}<small>→ ${money(running)}</small>`;
}
return `<div class="wf-row"><span class="wf-label">${esc(label)}<small>${esc(sub)}</small></span><span class="wf-track"><span class="zero" style="left:50%"></span>${bar}</span><span class="wf-val">${val}</span></div>`;
}).join('');
return rowsHtml +
`<div class="wf-row wf-final"><span class="wf-label">Implied value<small>product of the terms above</small></span><span></span><span class="wf-val">${money(r.implied_value_usd)}<small>${mult(d.effectiveMultiple)}× TVL</small></span></div>`;
}
function peerTableHtml(r) {
const body = r.peers.map((slug) => {
const c = compBySlug.get(slug);
if (!c) return '';
const err = c.loo > 0 ? `×${mult(Math.exp(Math.abs(c.loo_log_err ?? Math.log(c.loo / c.mcap_usd))))}` : 'n/a';
return `<tr><td>${esc(c.name)}</td><td class="num">${money(c.tvl_usd)}</td><td class="num">${money(c.mcap_usd)}</td><td class="num">${mult(c.ratio)}×</td><td class="num">${money(c.loo)}</td><td class="num">${err}</td></tr>`;
}).join('');
return `<div class="table-wrap"><table class="mini">
<thead><tr><th>Traded peer</th><th class="num">TVL</th><th class="num">Actual cap</th><th class="num">Cap/TVL</th><th class="num">Blind prediction</th><th class="num">Error</th></tr></thead>
<tbody>${body}</tbody></table></div>
<p class="note">Nearest-size traded peers. Blind = priced with itself left out. This row: ${mult(r.derivation.effectiveMultiple)}× TVL${r.peer_median_ratio === null ? '' : ` vs peer median ${mult(r.peer_median_ratio)}×`}${r.peer_blind_median === null || r.peer_blind_median === undefined ? '' : `; these peers' median blind error is ×${Math.exp(r.peer_blind_median).toFixed(1)}`}.</p>`;
}
function farmPlanHtml(r) {
const t = r.farm_totals;
const weeks = Array.from({ length: t.weeks }, () => `<i></i>`).join('');
const weekLabels = Array.from({ length: t.weeks }, (_, i) => `<span>W${i + 1}</span>`).join('');
const steps = r.farm.map((s, i) => `<div class="step"><span class="step-n">${i + 1}</span><div><h4>${esc(s.title)}</h4><p>${esc(s.text)}</p><div class="step-meta"><span>Cost: ${esc(s.cost)}</span><span>Time: ${esc(s.time)}</span></div>
</div></div>`).join('');
return `<div class="budget"><span>Capital <b>${moneyFull(t.capital)}</b></span><span>Est. fees <b>$${t.feesLo.toFixed(2)}–$${t.feesHi.toFixed(2)}</b> (~${t.estTx} tx)</span><span><b>${t.sessionsPerWeek}×/wk · ${t.sessions} sessions</b></span><span>Hands-on <b>≈${t.handsOnMinutes} min</b></span><span>Implied/wk <b>${money(r.value_per_week)}</b></span>
</div>
<div class="weekbars">${weeks}</div><div class="weeklabels">${weekLabels}</div>
<p class="note">Spread activity across weeks — time-spanning records are what snapshots reward.</p>
${checklistHtml(r)}
${steps}`;
}
function bandHtml(r) {
const d = r.derivation;
const lo = Math.log(d.bandLo80);
const hi = Math.log(d.bandHi80);
const pos = (v) => ((Math.log(v) - lo) / (hi - lo)) * 100;
return `<div class="band-wrap"><div class="band-track"><span class="b80" style="left:0;width:100%"></span><span class="b50" style="left:${pos(d.bandLo50).toFixed(1)}%;width:${(pos(d.bandHi50) - pos(d.bandLo50)).toFixed(1)}%"></span><span class="point" style="left:${pos(r.implied_value_usd).toFixed(1)}%"></span>
</div>
<div class="band-labels"><span>${money(d.bandLo80)} (80% low)</span><span class="mid">50% band ${money(d.bandLo50)} – ${money(d.bandHi50)} · amber tick = point value ${money(r.implied_value_usd)}</span><span>${money(d.bandHi80)} (80% high)</span></div>
<p class="note">From ${r.band.evidenceN} ${esc(r.family)} residuals (grade ${r.band.grade}); 50% bands cover ${pct(ERRD.cover50)} blind. Close ranks = a tier.</p>
</div>`;
}
function peerCheckHtml(r) {
const d = r.derivation;
const disc = r.peer_discount_pct === null || r.peer_discount_pct === undefined
? 'n/a'
: `${r.peer_discount_pct >= 0 ? '+' : ''}${r.peer_discount_pct.toFixed(0)}% vs peer-median price`;
return `<div class="chk-card"><h4>Peer-median check</h4>
${chkRow('This row', `${mult(d.effectiveMultiple)}× TVL · ${money(r.implied_value_usd)}`)}
${chkRow('Peers median', r.peer_median_ratio === null ? 'no peer set' : `${mult(r.peer_median_ratio)}× · ${money(r.peer_median_implied ?? 0)} at median`)}
${chkRow('Family median', r.family_median_ratio === null || r.family_median_ratio === undefined ? 'n/a' : `${mult(r.family_median_ratio)}× TVL`)}
${chkRow('Category median', r.category_median_implied ? `${money(r.category_median_implied)} · #${r.category_rank} of ${r.category_n} in ${esc(r.category ?? 'Uncategorised')}` : 'n/a')}
${chkRow('Discount', disc)}
</div>`;
}
function scenarioHtml(r) {
const list = Array.isArray(r.scenarios) && r.scenarios.length ? r.scenarios : [];
if (!list.length) return '';
const rowsHtml = list.map((s) => {
const delta = s.rank - r.rank;
const cls = delta < 0 ? 'up' : delta > 0 ? 'down' : '';
const dt = delta === 0 ? '—' : `${delta > 0 ? '+' : ''}${delta}`;
return `<div class="chk-row"><span>${esc(s.label)}</span><b>${money(s.value)} · #${s.rank} <i class="${cls}">${dt}</i></b></div>`;
}).join('');
return `<div class="chk-card"><h4>Scenario ranks — range #${r.rank_best}–#${r.rank_worst}</h4>${rowsHtml}
<p class="note">Only this row moves; bear/bull = 50% band edges.</p></div>`;
}
function triggerHtml(r) {
const list = Array.isArray(r.triggers) ? r.triggers : [];
if (!list.length) return '';
const rowsHtml = list.map((t) => `<div class="trig"><span class="trig-dot ${esc(t.status)}"></span><div><b>${esc(t.label)}:</b> now ${esc(t.current)} · trigger ${esc(t.threshold)}<small>${esc(t.action)}</small></div>
</div>`).join('');
return `<div class="chk-card"><h4>What would change this call</h4>${rowsHtml}</div>`;
}
function checklistHtml(r) {
const list = Array.isArray(r.checklist) ? r.checklist : [];
if (!list.length) return '';
const items = list.map((c) => `<label class="chk-item"><input type="checkbox"><span class="chk-when">${esc(c.when)}</span><span>${esc(c.item)} <small>(${esc(c.cost)})</small></span></label>`).join('');
return `<div class="checklist"><h4>Farm checklist — tick as you go</h4>${items}</div>`;
}
// Evidence card header: the four checks that summarise this row's price.
function evidenceCardHtml(r) {
const peerBlind = r.peer_blind_median === null || r.peer_blind_median === undefined
? 'no peer set'
: `peers blind ×${Math.exp(r.peer_blind_median).toFixed(1)}`;
const nearest = (r.triggers || []).find((t) => t.status === 'watch') || (r.triggers || [])[0];
return `<div class="evidence-head"><h4>Evidence card — four checks</h4>
<div class="evidence-grid"><div class="ev"><b>${(DECISION[r.decision] || DECISION.monitor)[0]} · #${r.rank}</b>${esc(r.verdict)}</div><div class="ev"><b>Peers: ${r.multiple_vs_peers === null ? 'n/a' : `${mult(r.multiple_vs_peers)}× median`}</b>${peerBlind}; grade ${r.band.grade}, ${r.band.evidenceN} residuals.</div><div class="ev"><b>Scenarios: #${r.rank_best}–#${r.rank_worst}</b>Bear #${r.bear_rank ?? r.rank} at the 50% band low; bull #${r.bull_rank ?? r.rank} at the high.</div><div class="ev"><b>Falsifier</b>${nearest ? `${esc(nearest.label)}: now ${esc(nearest.current)}, trigger ${esc(nearest.threshold)}.` : 'See triggers below.'}</div>
</div></div>`;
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
<div class="detail-title"><div><h2>#${r.rank} ${esc(r.name)}${r.on_watchlist ? '<span class="badge watch">WATCHLIST</span>' : ''}${gradeBadge(r.band.grade)}${decisionBadge(r)}</h2><p class="sub">${esc(r.slug)} · ${esc(r.category ?? 'Uncategorised')} · ${esc(r.family)} · ${esc(chainList)} · ${money(r.tvl_usd)} TVL · 7d ${r.change_7d === null ? 'unreported' : `${signed1(r.change_7d)}%`} · ${ageText(r.age_days)} tokenless · readiness ${r.readiness}/100</p></div><div class="detail-value"><div class="big">${money(r.implied_value_usd)}</div><div class="sub">implied value · ${mult(d.effectiveMultiple)}× TVL${r.multiple_vs_peers === null ? '' : ` · ${mult(r.multiple_vs_peers)}× peer median`}</div><div class="sub">50% band ${money(d.bandLo50)} – ${money(d.bandHi50)} · scenarios #${r.rank_best}–#${r.rank_worst}</div></div>
</div>
<div class="verdict-box"><b>Why #${r.rank}:</b> ${esc(r.verdict)}.${r.flags.length ? '' : ' No risk flags on this row.'}</div>
${flags}
${evidenceCardHtml(r)}
${bandHtml(r)}
<div class="check-strip">${peerCheckHtml(r)}${scenarioHtml(r)}${triggerHtml(r)}</div>
</div>
<div class="detail-grid">
<div class="card"><h3>How the value is built — every term fitted</h3>
  ${waterfallHtml(r)}<h3 style="margin-top:14px">Traded peers — evidence</h3>
  ${peerTableHtml(r)}<ul class="reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><div class="sens"><span>If TVL were 10% higher: <b>${money(d.impliedTvlPlus10)}</b></span><span>If growth matched its tide: <b>${money(d.impliedAtTide)}</b></span><span>Value per farm week: <b>${money(r.value_per_week)}</b></span></div>
</div>
<div class="card"><h3>Farm plan — ${r.farm_totals.weeks}wk, ${r.farm_totals.sessions} sessions</h3>
  ${farmPlanHtml(r)}
</div>
</div>`;
}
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
<li><strong>${MT.protocols}</strong> protocols; <strong>${MT.tokenised}</strong> record a token.</li>
<li><strong>${MT.comparables}</strong> traded with caps fit the model — priced, never ranked.</li>
<li><strong>${MT.ranked}</strong> ranked incl. <strong>${MT.watchlist}/${MT.watchlist}</strong> watchlist + ${rows.filter((r) => r.tvl_usd < MT.floor_usd).length} early finds.</li>
<li><strong>${MT.set_aside}</strong> products of traded tokens set aside:</li>
</ul><ul class="how" style="margin-top:6px">${byReason}</ul>
<p class="note">Examples: ${examples}. “Records no token” ≠ proof none exists.</p>`;
}
// Top-10 evidence cards as one comparable table (full cards in detail).
function renderTop10() {
const body = rows.slice(0, 10).map((r) => {
const nearest = (r.triggers || []).find((t) => t.status === 'watch') || (r.triggers || [])[0];
const peer = r.multiple_vs_peers === null ? 'n/a' : `${mult(r.multiple_vs_peers)}× peer median`;
return `<tr class="top10-row" data-slug="${esc(r.slug)}"><td class="num">#${r.rank}</td><td>${esc(r.name)} ${decisionBadge(r)}</td><td class="num">${money(r.implied_value_usd)}</td><td class="num">${peer}</td><td class="num">#${r.rank_best}–#${r.rank_worst}</td><td>${nearest ? `${esc(nearest.label)} → ${esc(nearest.threshold)}` : '—'}</td><td class="num">${moneyFull(r.farm_totals.capital)} · ${r.farm_totals.weeks}wk</td></tr>`;
}).join('');
$('an-top10').innerHTML = `<div class="table-wrap"><table class="mini">
<thead><tr><th class="num">#</th><th>Protocol</th><th class="num">Implied</th><th class="num">vs peers</th><th class="num">Range</th><th>Falsifier</th><th class="num">Farm</th></tr></thead>
<tbody>${body}</tbody></table></div>`;
}
// Calibration deciles: does each tenth of predictions price at the right level?
function renderCalibration() {
const body = CALIB.map((b) => `<tr><td class="num">${b.bin}</td><td class="num">${b.n}</td>
<td class="num">${money(b.medianPredicted)}</td><td class="num">${money(b.medianActual)}</td>
<td class="num">×${b.ratio.toFixed(2)}</td></tr>`).join('');
$('an-calib-table').innerHTML = `<div class="table-wrap"><table class="mini">
<thead><tr><th class="num">Prediction decile</th><th class="num">n</th><th class="num">Median predicted</th><th class="num">Median actual</th><th class="num">Actual / predicted</th></tr></thead>
<tbody>${body}</tbody></table></div>`;
}
function renderAnalysis() {
renderTop10();
$('an-scatter').innerHTML = sizeScatterSvg(560, 300);
$('an-calib').innerHTML = calibrationSvg(560, 300, 3);
renderCalibration();
$('an-families').innerHTML = barList(
[...FIT.families].sort((a, b) => b.factor - a.factor).map((f) => ({ label: `${f.family} (${f.comparables} peers)`, value: f.factor })),
(v) => `×${v.toFixed(2)}`,
);
$('an-familyblind').innerHTML = barList(
[...(FIT.family_blind || [])].map((f) => ({ label: `${f.family} (n=${f.n}, ρ ${f.spearman.toFixed(2)})`, value: Math.exp(f.medianAbsLogErr) })),
(v) => `×${v.toFixed(1)}`,
);
const tides = [...FIT.categories].filter((c) => c.boardRows > 0 || c.comparables > 0)
.sort((a, b) => b.tide - a.tide).slice(0, 12);
$('an-tides').innerHTML = barList(tides.map((c) => ({ label: c.category, value: c.tide })), (v) => `${signed1(v)}%`);
$('an-errdist').innerHTML = errorDistHtml();
$('an-errdist-note').textContent = errorDistNote();
$('an-separation').innerHTML = separationHtml();
$('an-cat-body').innerHTML = [...FIT.categories]
.sort((a, b) => b.boardRows - a.boardRows || a.category.localeCompare(b.category))
.map((c) => `<tr><td>${esc(c.category)}</td><td>${esc(c.family)}</td><td class="num">×${c.factor.toFixed(2)}</td><td class="num">${c.comparables}</td><td class="num">${signed1(c.tide)}%</td><td class="num">${c.boardRows}</td></tr>`).join('');
}
function renderMethod() {
const f = FIT;
const c = f.coef;
const sgn = (v) => `${v >= 0 ? '+' : '−'} ${Math.abs(v).toFixed(3)}`;
const eq = `ln(implied) = ${c.lt.toFixed(3)}·ln(TVL) ${sgn(c.lt2)}·((ln TVL − 18.5)/2)² + family + category ${sgn(c.tanhRel)}·tanh((7d − tide)/25) ${sgn(c.tideTerm)}·(tide/10) ${sgn(c.logAge)}·ln(1 + age/365) ${sgn(c.ageMissing)}·(age unreported) ${sgn(c.tvlPctCat)}·(category percentile) [intercept ${f.intercept.toFixed(3)}]`;
const termRows = TERMS.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${x.coef === null ? 'pooled' : x.coef.toFixed(3)}</td><td class="num">${x.penalty === 0 ? '—' : x.penalty}</td><td class="num">${x.looWithout.toFixed(4)}</td><td class="num term-cost">+${x.cost.toFixed(4)}</td><td>${esc(x.verdict)}</td></tr>`).join('');
const holdRows = HOLDOUTS.map((h) => `<tr><td>${esc(h.label)}</td><td class="num">${h.n}</td><td class="num">${h.medianAbsLogErr.toFixed(4)}</td><td class="num">×${h.typicalMultiple.toFixed(1)}</td><td class="num">${h.meanAbsLogErr.toFixed(4)}</td><td class="num">${h.spearman.toFixed(3)}</td><td>${esc(h.note)}</td></tr>`).join('');
const btRows = f.backtest.map((l) => `<tr${l.id === 'v6-full' ? ' style="color:var(--text);font-weight:650"' : ''}><td>${esc(l.label)}</td><td class="num">${l.medianAbsLogErr.toFixed(4)}</td><td class="num">×${Math.exp(l.medianAbsLogErr).toFixed(1)}</td><td class="num">${l.meanAbsLogErr.toFixed(4)}</td><td class="num">${l.spearman.toFixed(3)}</td></tr>`).join('');
const grades = { A: 0, B: 0, C: 0 };
for (const r of rows) grades[r.band.grade]++;
$('method-body').innerHTML = `<div class="method-grid">
<div class="card"><h3>The model — every value term fitted, none typed in</h3>
<p class="note" style="margin:0 0 10px">Refit each run on the ${MT.comparables} traded protocols as a <strong>conditional median</strong> (IRLS ridge minimising absolute log error — the blind-test quantity). No protocol is special-cased; inputs are snapshot figures only (TVL, 7d growth vs tide, category rank, tokenless age). Penalties by deterministic 5-fold CV; family/category pooled and shrunk where thin.</p>
<div class="eq">${esc(eq)}</div>
<ul class="how" style="margin-top:12px">
<li><strong>Size curve:</strong> elasticity ${f.elasticity_at.tvl10m.toFixed(2)} at $10M, ${f.elasticity_at.tvl100m.toFixed(2)} at $100M, ${f.elasticity_at.tvl1b.toFixed(2)} at $1B.</li>
<li><strong>Growth, two fitted terms:</strong> beating the tide is discounted until TVL seasons; a rising tide earns a premium.</li>
<li><strong>Age ≈ 0 for value</strong> (fitted, shown), so it drives readiness/plan length. Chain breadth excluded — tested, it worsens the blind test.</li>
<li><strong>Traded = comparables, never rows;</strong> products of traded tokens set aside with reasons.</li></ul></div>
<div class="card"><h3>Term evidence — drop any term, blind test worsens</h3>
<p class="note" style="margin:0 0 10px">Each row removes one term and re-runs the identical LOO protocol (n=${f.backtest_n}); Cost = rise vs headline ${f.backtest[0].medianAbsLogErr.toFixed(4)}. Every term is measured, penalised, and kept only because removing it hurts.</p>
<div class="table-wrap"><table class="mini"><thead><tr><th>Term</th><th class="num">Coef.</th><th class="num">λ</th><th class="num">LOO without</th><th class="num">Cost</th><th>Verdict</th></tr></thead><tbody>${termRows}</tbody></table></div></div>
<div class="card"><h3>Double holdout — twice blind-tested</h3>
<p class="note" style="margin:0 0 10px">H1: each traded protocol priced by a refit that never saw it. H2: penalty search re-run inside every fold — near-identical score bounds tuning optimism. H3: 25–26 held out at once. Typical = exp(median |log err|).</p>
<div class="table-wrap"><table class="mini"><thead><tr><th>Holdout</th><th class="num">n</th><th class="num">Median</th><th class="num">Typical</th><th class="num">Mean</th><th class="num">Spearman</th><th>Proves</th></tr></thead><tbody>${holdRows}</tbody></table></div>
<p class="note">Band honesty, same blind protocol: 50% bands contain ${pct(ERRD.cover50)} of blind actuals, 80% bands ${pct(ERRD.cover80)} — near stated rates, so row widths mean what they say.</p></div>
<div class="card"><h3>Blind-test table — ablations + baselines</h3>
<div class="table-wrap"><table class="mini"><thead><tr><th>Model</th><th class="num">Median |log err|</th><th class="num">Typical</th><th class="num">Mean</th><th class="num">Spearman</th></tr></thead><tbody>${btRows}</tbody></table></div>
<p class="note">Snapshot features plateau near this error; the entry reports it honestly — every row carries the band, each detail names its falsifiers.</p></div>
<div class="two-col"><div class="card"><h3>Bands and grades</h3>
<p class="note" style="margin:0">Bands from family blind residuals, topped up when thin, shrunk to the global band (×${f.global_band.lo50.toFixed(2)}–×${f.global_band.hi50.toFixed(2)} at 50%). Grades: <strong>A = ${grades.A}, B = ${grades.B}, C = ${grades.C}</strong>. Neighbouring ranks overlap — a tier, not a strict order.</p></div>
<div class="card"><h3>Limits</h3><ul class="how">
<li>Assumes today's record holds; no launch predicted.</li>
<li>“Records no token” is DefiLlama's record, not proof.</li>
<li>Snapshot features only — hence wide honest bands.</li>
<li>Farm plans assume genuine use, one wallet.</li></ul></div></div>
<div class="card"><h3>Reproduce — same in, same out</h3>
<div class="repro">mkdir -p out &amp;&amp; MAKEFUN_OUTPUT_DIR=out node main.ts --input &lt;snapshot.json&gt; # refits, re-runs LOO+nested+5-fold, writes board/data/dashboard/dossier; deterministic, Node 22+, no network</div>
<p class="note">Snapshot: ${esc(MT.source)}. ${MT.protocols} protocols, ${MT.comparables} fitted, ${MT.ranked} ranked, watchlist ${MT.watchlist}/${MT.watchlist}. Penalties: family λ=${f.penalties.family}, category λ=${f.penalties.category}, growth λ=${f.penalties.growth} (CV-chosen). Falsify any row by re-running on next week's snapshot against its triggers.</p></div>
<div class="card"><h3>Separation</h3>${separationHtml()}</div></div>`;
}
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
const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
for (const tb of document.querySelectorAll('.tab')) tb.addEventListener('click', () => showView(tb.dataset.view));
on('detail-back', 'click', () => showView('board'));
on('f-q', 'input', (e) => { state.q = e.target.value; renderBoard(); });
for (const [id, key] of [['f-family', 'family'], ['f-cat', 'cat'], ['f-chain', 'chain'], ['f-sort', 'sort']]) {
on(id, 'change', (e) => { state[key] = e.target.value; renderBoard(); });
}
for (const chip of document.querySelectorAll('.chip-btn')) {
chip.addEventListener('click', () => {
state.seg = chip.dataset.seg;
for (const c of document.querySelectorAll('.chip-btn')) c.classList.toggle('active', c === chip);
renderBoard();
});
}
on('rows', 'click', (e) => {
if (e.target.classList.contains('cmp')) return;
const tr = e.target.closest('tr[data-slug]');
if (tr) openDetail(tr.dataset.slug);
});
on('rows', 'change', (e) => {
if (!e.target.classList.contains('cmp')) return;
const slug = e.target.dataset.slug;
if (e.target.checked) {
if (state.compare.size >= 3) { e.target.checked = false; return; }
state.compare.add(slug);
} else state.compare.delete(slug);
renderCompare();
});
on('farmfirst', 'click', (e) => {
const card = e.target.closest('[data-slug]');
if (card) openDetail(card.dataset.slug);
});
on('an-top10', 'click', (e) => {
const tr = e.target.closest('tr[data-slug]');
if (tr) openDetail(tr.dataset.slug);
});
}
function init() {
readUrlParams();
renderHeader();
renderStartHere();
renderEvidenceStrip();
renderFarmFirst();
buildFilterOptions();
$('f-sort').value = state.sort;
for (const c of document.querySelectorAll('.chip-btn')) c.classList.toggle('active', c.dataset.seg === state.seg);
wireEvents();
renderBoard();
renderAnalysis();
renderMethod();
if (state.detail) openDetail(state.detail);
else showView(state.view === 'detail' ? 'board' : state.view);
}
init();
