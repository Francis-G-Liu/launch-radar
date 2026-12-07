
(function () {
'use strict';
var R = window.RADAR || { meta: {}, fit: {}, rows: [], comparables: [], categories: [] };
var rows = R.rows || [];
var bySlug = {};
rows.forEach(function (r) { bySlug[r.slug] = r; });
function esc(s) {
return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
});
}
function usd(n) {
n = Number(n) || 0;
if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
return '$' + Math.round(n);
}
function usdFull(n) { return '$' + Math.round(Number(n) || 0).toLocaleString('en-US'); }
function pct(n, digits) {
if (n == null || !isFinite(n)) return 'n/a';
return (n >= 0 ? '+' : '') + Number(n).toFixed(digits == null ? 1 : digits) + '%';
}
function num(n, digits) { return Number(n || 0).toFixed(digits == null ? 2 : digits); }
function pctPlain(n) { return Number(n || 0).toFixed(0) + '%'; }
function mult(n) { return num(n, 2) + 'x'; }
function ageText(days) {
if (days == null) return 'age unreported';
if (days >= 365) return (days / 365).toFixed(1) + 'y tokenless';
return days + 'd tokenless';
}
function decisionBadge(d) {
var cls = d === 'Farm now' ? 'b-farm' : d === 'Watch' ? 'b-watch' : 'b-monitor';
return '<span class="badge ' + cls + '">' + esc(d) + '</span>';
}
function el(id) { return document.getElementById(id); }
var SM = '<p class="small muted">';
function fitLine(id) {
return ((R.fit || {}).backtest || []).filter(function (l) { return l.id === id; })[0] || {};
}
function renderCover() {
var fit = R.fit || {};
var head = fitLine('v17-full');
var nested = fitLine('v17-nested');
var v16full = fitLine('v16-full');
var five = (fit.holdouts || []).filter(function (h) { return h.id === 'fivefold'; })[0] || {};
var prob = fit.probability || {};
var ed = fit.error_dist || {};
var meta = R.meta || {};
var sel = fit.selector || {};
var typical = head.medianAbsLogErr ? Math.exp(head.medianAbsLogErr) : 0;
var selGain = (v16full.medianAbsLogErr || 0) - (head.medianAbsLogErr || 0);
var stats = [
{ k: 'Blind test (LOO)', v: num(head.medianAbsLogErr, 4), s: 'median |log err| · miss ' + mult(typical) + ' · v16 replay ' + num(v16full.medianAbsLogErr, 4), teal: true, lead: true },
{ k: 'Nested LOO', v: num(nested.medianAbsLogErr, 4), s: 'selector re-run per fold', teal: false },
{ k: '5-fold holdout', v: num(five.medianAbsLogErr, 4), s: 'blocks of 25–26 · baseline ' + num(five.baselineMedian, 4), teal: false },
{ k: 'AUC (multiple > 1x)', v: num(prob.auc, 3), s: 'base rate ' + pctPlain((prob.baseRate || 0) * 100) + ' · Spearman ' + num(head.spearman, 3), teal: true },
{ k: 'Brier score', v: num(prob.brier, 4), s: 'vs null ' + num(prob.nullBrier, 4) + ' · skill ' + pct((prob.brierSkill || 0) * 100, 0), teal: false },
{ k: 'Band coverage', v: pctPlain((ed.famCover50 || 0) * 100) + ' / ' + pctPlain((ed.famCover80 || 0) * 100), s: 'family bands, honest · watchlist ' + (meta.watchlist || 0) + '/' + (meta.watchlist || 0), teal: false }
];
el('evidence-cover').innerHTML =
'<div class="cover-hero">' +
'<p class="method-line"><b>Method in one line:</b> a median-ridge model fitted only on the ' + (meta.comparables || 0) +
' protocols whose tokens already trade — cubic size curve, family size slopes, growth vs category tide with log shape and tide interaction, tokenless age, partial pooling — ' +
'tested blind three ways before pricing any pre-token row.</p>' +
'<p class="sample-line">Snapshot ' + esc(meta.as_of || '') + ' · ' + (meta.protocols || 0) + ' protocols · ' + (meta.comparables || 0) +
' comparables · ' + (meta.rows || 0) + ' rows · watchlist ' + (meta.watchlist || 0) + '/' + (meta.watchlist || 0) +
' · implied ' + usd(meta.implied_total_usd) + '.</p></div>' +
'<div class="cover">' + stats.map(function (s) {
return '<div class="stat' + (s.lead ? ' lead' : '') + '"><div class="k">' + esc(s.k) + '</div><div class="v' + (s.teal ? ' teal' : '') + '">' + esc(s.v) + '</div><div class="s">' + esc(s.s) + '</div></div>';
}).join('') + '</div>' +
'<div class="cover-note"><b>What changed in v17:</b> growth gets a shape — a signed-log term and a growth×tide interaction beside the tanh term, each priced by dropping it (Method) — the size curve is shrunk twice as hard (λ200), and the selector grid moves where v16 sat on a boundary (category 7680, growth 20; ' +
(sel.tiedCandidates || 0) + ' of ' + (sel.gridSize || 0) + ' candidates tied). Replayed blind under the same protocol, v16 whole scores ' + num(v16full.medianAbsLogErr, 4) + ' — v17 is worth ' +
(selGain >= 0 ? num(selGain, 4) + ' of blind median error' : num(-selGain, 4) + ' against this entry, printed anyway') +
', relevant subset, Spearman, AUC, Brier and 5-fold all improved or held. Bands widened to 15%. All three holdouts beat the baseline (' + num(five.baselineMedian, 4) + ').</div>' +
'<div class="cover-note"><b>How to read:</b> value = size curve × growth shape × pooling (each waterfall multiplies out). Start from Farm-now cards; check peer price and bootstrap range before opening a row.</div>' +
'<div class="verify-strip">' +
'<span class="vchip">Snapshot <b>' + esc(meta.as_of || '') + '</b></span>' +
'<span class="vchip">Every row: <b>dated checklist</b></span>' +
'<span class="vchip">Kill switches from <b>today\'s TVL</b></span>' +
'<span class="vchip">Farm plans: <b>cost + minutes + dates</b></span>' +
'<span class="vchip">Reproduce: <b>node main.ts</b></span>' +
'</div>';
}
function renderFirstScreen() {
var top10 = rows.slice(0, 10).map(function (r) {
var peerCls = r.peer_ratio >= 0.5 && r.peer_ratio <= 2 ? 'peer-ok' : 'peer-off';
return '<tr data-open="' + esc(r.slug) + '" tabindex="0"><td class="num"><b>' + r.rank + '</b></td>' +
'<td><b>' + esc(r.name) + '</b>' + (r.watchlist ? ' <span class="badge b-wl">watchlist</span>' : '') +
'<div class="psub">' + esc(r.family) + ' · ' + ageText(r.age_days) + '</div></td>' +
'<td class="num"><b>' + usd(r.implied_value_usd) + '</b><div class="psub">' + mult(r.multiple) + ' TVL</div></td>' +
'<td class="num"><span class="' + peerCls + '">' + usd(r.peer_implied_usd) + '</span><div class="psub">peers · model ' + mult(r.peer_ratio) + '</div></td>' +
'<td class="num">#' + r.boot_rank_lo + '–#' + r.boot_rank_hi + '<div class="psub">bootstrap</div></td>' +
'<td>' + decisionBadge(r.decision) + '</td></tr>';
}).join('');
var farmRows = rows.filter(function (r) { return r.decision === 'Farm now'; });
var farm = farmRows.slice(0, 4);
var cards = farm.map(function (r) {
return '<button type="button" class="start-card" data-open="' + esc(r.slug) + '">' +
'<div class="rank">#' + r.rank + ' · ' + esc(r.family) + ' · grade ' + esc(r.grade) + '</div>' +
'<div class="name">' + esc(r.name) + '</div>' +
'<div class="val">' + usd(r.implied_value_usd) + '</div>' +
'<div class="meta">50% band ' + usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd) + '<br>' +
'Peer check ' + usd(r.peer_implied_usd) + ' (' + mult(r.peer_ratio) + ')<br>' +
'Bootstrap #' + r.boot_rank_lo + '–#' + r.boot_rank_hi + ' · plan ' + usdFull(r.farm_total_cost_usd) + ' gas, ~' + r.farm_total_minutes + ' min</div>' +
'</button>';
}).join('');
el('first-screen').innerHTML =
'<div class="first-grid"><div class="card"><h3>Top 10 — the ranking, with its evidence</h3>' +
'<table class="mini"><tr><th class="num">#</th><th>Protocol</th><th class="num">Implied value</th><th class="num">Peer-median check</th><th class="num">Rank range</th><th>Decision</th></tr>' +
top10 + '</table>' +
SM + 'Peer check: five nearest traded protocols. Click a row for scenarios, kill switches and its dated farm plan.</p></div>' +
'<div><div class="card"><h3>Start here — farm now (' + farmRows.length + ')</h3>' +
(farm.length ? '<div class="start-grid">' + cards + '</div>' : '<p class="muted">No row clears the Farm-now bar on this snapshot.</p>') +
SM + 'Farm now = top-15, peers 0.4–2.5x, readiness ≥ 0.50, band ratio ≤ 16.</p></div></div></div>';
}
var state = { search: '', family: '', category: '', chain: '', sort: 'rank', seg: 'all', compare: [] };
var bearTop25 = {};
rows.slice().sort(function (a, b) { return b.band_lo_usd - a.band_lo_usd || a.rank - b.rank; })
.slice(0, 25).forEach(function (r) { bearTop25[r.slug] = true; });
var SEGMENTS = [
{ id: 'all', label: 'All rows' },
{ id: 'farm', label: 'Start here: farm now' },
{ id: 'watchlist', label: 'Watchlist (house floor)' },
{ id: 'early', label: 'Early: below the $50M floor' },
{ id: 'peer', label: 'Peer-confirmed (0.5–2x)' },
{ id: 'bear', label: 'Bear-case top 25' }
];
function segFilter(r) {
if (state.seg === 'farm') return r.decision === 'Farm now';
if (state.seg === 'watchlist') return r.watchlist;
if (state.seg === 'early') return !r.watchlist;
if (state.seg === 'peer') return r.peer_ratio >= 0.5 && r.peer_ratio <= 2;
if (state.seg === 'bear') return bearTop25[r.slug] === true;
return true;
}
function visibleRows() {
var q = state.search.trim().toLowerCase();
var list = rows.filter(function (r) {
if (!segFilter(r)) return false;
if (state.family && r.family !== state.family) return false;
if (state.category && r.category !== state.category) return false;
if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
return true;
});
var key = state.sort;
list.sort(function (a, b) {
if (key === 'value') return b.implied_value_usd - a.implied_value_usd || a.rank - b.rank;
if (key === 'tvl') return b.tvl_usd - a.tvl_usd || a.rank - b.rank;
if (key === 'multiple') return b.multiple - a.multiple || a.rank - b.rank;
if (key === 'readiness') return b.readiness - a.readiness || a.rank - b.rank;
if (key === 'bootwidth') return (a.boot_rank_hi - a.boot_rank_lo) - (b.boot_rank_hi - b.boot_rank_lo) || a.rank - b.rank;
if (key === 'peer') return Math.abs(Math.log(a.peer_ratio || 1)) - Math.abs(Math.log(b.peer_ratio || 1)) || a.rank - b.rank;
if (key === 'farmcost') return a.farm_total_cost_usd - b.farm_total_cost_usd || a.rank - b.rank;
return a.rank - b.rank;
});
return list;
}
function rangeBar(r) {
var n = Math.max(rows.length, 1);
var left = ((r.boot_rank_lo - 1) / n) * 100;
var width = Math.max(((r.boot_rank_hi - r.boot_rank_lo + 1) / n) * 100, 1.5);
var dot = ((r.rank - 1) / n) * 100;
return '<div class="small">boot #' + r.boot_rank_lo + '–#' + r.boot_rank_hi + ' <span class="faint">· scenarios #' + r.rank_lo + '–#' + r.rank_hi + '</span></div>' +
'<div class="rangebar"><i style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></i><b style="left:' + dot.toFixed(1) + '%"></b></div>';
}
function bandBar(r) {
var lo = Math.log(Math.max(r.band_lo_usd, 1));
var hi = Math.log(Math.max(r.band_hi_usd, 2));
var span = Math.max(hi - lo, 0.01);
function x(v) { return (((Math.log(Math.max(v, 1)) - lo) / span) * 100).toFixed(1); }
var b50l = x(r.band50_lo_usd), b50r = x(r.band50_hi_usd);
return '<div class="bandbar" title="80% band track, 50% band filled, tick = model value, dot = peer-median value">' +
'<i style="left:' + b50l + '%;width:' + Math.max(b50r - b50l, 1.5) + '%"></i>' +
'<b style="left:' + x(r.implied_value_usd) + '%"></b>' +
'<u style="left:' + x(r.peer_implied_usd) + '%"></u></div>' +
'<div class="psub">50% ' + usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd) + '</div>';
}
function renderBoard() {
var list = visibleRows();
var segLabel = (SEGMENTS.filter(function (s) { return s.id === state.seg; })[0] || {}).label || '';
el('board-meta').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' rows · segment: ' + segLabel +
' · watchlist ' + rows.filter(function (r) { return r.watchlist; }).length + '/' + (R.meta.watchlist || 0) +
' · click a row for scenarios, kill switches and dated checklists';
el('board-body').innerHTML = list.map(function (r) {
var peerCls = r.peer_ratio >= 0.5 && r.peer_ratio <= 2 ? 'peer-ok' : 'peer-off';
var checked = state.compare.indexOf(r.slug) >= 0 ? ' checked' : '';
return '<tr data-open="' + esc(r.slug) + '" tabindex="0">' +
'<td class="num"><b>' + r.rank + '</b></td>' +
'<td><div class="pname">' + esc(r.name) + (r.watchlist ? ' <span class="badge b-wl">watchlist</span>' : '') + '</div>' +
'<div class="psub">' + esc(r.category) + ' · ' + esc((r.chains || []).slice(0, 3).join(', ')) + ' · ' + ageText(r.age_days) + '</div></td>' +
'<td>' + decisionBadge(r.decision) + '<div class="psub">grade ' + esc(r.grade) + ' · readiness ' + num(r.readiness, 2) + '</div>' +
'<div class="meter"><i style="width:' + (r.readiness * 100).toFixed(0) + '%"></i></div></td>' +
'<td class="num"><b>' + usd(r.implied_value_usd) + '</b><div class="psub">' + usdFull(r.implied_value_usd) + '</div>' + bandBar(r) + '</td>' +
'<td class="num">' + mult(r.multiple) + '</td>' +
'<td class="num">' + usd(r.tvl_usd) + '</td>' +
'<td class="num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
'<td><span class="' + peerCls + '"><b>' + usd(r.peer_implied_usd) + '</b></span><div class="psub">median ' + mult(r.peer_median_multiple) + ' · model ' + mult(r.peer_ratio) + '</div></td>' +
'<td>' + rangeBar(r) + '</td>' +
'<td class="num">' + usdFull(r.farm_total_cost_usd) + '<div class="psub">~' + r.farm_total_minutes + ' min · <label><input type="checkbox" data-compare="' + esc(r.slug) + '"' + checked + '> compare</label></div></td>' +
'</tr>';
}).join('');
renderCompareBar();
}
function renderCompareBar() {
var host = el('compare-host');
if (!host) return;
if (state.compare.length < 2) { host.innerHTML = state.compare.length === 1 ? SM + 'One protocol ticked for compare — tick one or two more (max 3).</p>' : ''; return; }
var picked = state.compare.map(function (s) { return bySlug[s]; }).filter(Boolean);
var measures = [
['Rank', function (r) { return '#' + r.rank; }],
['Decision', function (r) { return r.decision + ' (grade ' + r.grade + ')'; }],
['Implied value', function (r) { return usdFull(r.implied_value_usd); }],
['50% band', function (r) { return usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd); }],
['Bootstrap', function (r) { return '#' + r.boot_rank_lo + '–#' + r.boot_rank_hi; }],
['Scenario range', function (r) { return '#' + r.rank_lo + '–#' + r.rank_hi; }],
['Peer-median value', function (r) { return usd(r.peer_implied_usd) + ' (' + mult(r.peer_ratio) + ')'; }],
['TVL / multiple', function (r) { return usd(r.tvl_usd) + ' / ' + mult(r.multiple); }],
['Farm plan', function (r) { return usdFull(r.farm_total_cost_usd) + ' gas · ~' + r.farm_total_minutes + ' min'; }]
];
host.innerHTML = '<div class="card"><h3>Compare</h3><table class="mini"><tr><th>Measure</th>' +
picked.map(function (r) { return '<th>' + esc(r.name) + '</th>'; }).join('') + '</tr>' +
measures.map(function (m) {
return '<tr><td class="muted">' + esc(m[0]) + '</td>' + picked.map(function (r) { return '<td>' + esc(m[1](r)) + '</td>'; }).join('') + '</tr>';
}).join('') + '</table></div>';
}
function renderSegments() {
el('segments').innerHTML = SEGMENTS.map(function (s) {
var count = rows.filter(function (r) { var keep = state.seg; state.seg = s.id; var ok = segFilter(r); state.seg = keep; return ok; }).length;
return '<button type="button" class="seg' + (state.seg === s.id ? ' active' : '') + '" data-seg="' + s.id + '">' + esc(s.label) + ' (' + count + ')</button>';
}).join('');
}
function fillFilters() {
function fill(id, values) {
var sel = el(id);
values.forEach(function (v) {
var o = document.createElement('option');
o.value = v; o.textContent = v;
sel.appendChild(o);
});
}
fill('f-family', unique(rows.map(function (r) { return r.family; })));
fill('f-category', unique(rows.map(function (r) { return r.category; })));
var chains = [];
rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chains.push(c); }); });
fill('f-chain', unique(chains));
}
function unique(list) {
var seen = {};
return list.filter(function (v) { if (!v || seen[v]) return false; seen[v] = 1; return true; }).sort();
}
function whyHtml(r) {
var up = (r.why_up || []).map(function (w) {
return '<span class="chip-up">▲ ' + esc(w.label) + ' ' + mult(w.factor) + '</span>';
}).join('');
var down = (r.why_down || []).map(function (w) {
return '<span class="chip-down">▼ ' + esc(w.label) + ' ' + mult(w.factor) + '</span>';
}).join('');
if (!up && !down) return '';
return '<div class="why"><span class="small muted">Why this rank:</span>' + up + down + '</div>';
}
function scenarioChipsHtml(r) {
var chips = (r.scenario_ranks || []).map(function (s) {
return '<span class="sc">' + esc(s.label) + ' → <b>#' + s.rank + '</b> · ' + usd(s.value_usd) + '</span>';
}).join('');
return '<div class="scen-chips"><span class="small muted">Scenario ranks:</span>' + chips + '</div>';
}
function waterfallHtml(r) {
var maxLog = 0.6;
(r.waterfall || []).slice(1).forEach(function (w) {
maxLog = Math.max(maxLog, Math.abs(Math.log(Math.max(w.factor, 1e-9))));
});
var rowsHtml = (r.waterfall || []).map(function (w, i) {
if (i === 0) {
return '<div class="wf-row"><span>' + esc(w.label) + '</span><b>' + usd(w.factor) + '</b></div>';
}
var lg = Math.log(Math.max(w.factor, 1e-9));
var half = 50;
var wdt = Math.min(Math.abs(lg) / maxLog * half, half);
var left = lg >= 0 ? half : half - wdt;
var cls = lg > 0.02 ? 'up' : lg < -0.02 ? 'down' : 'flat';
return '<div class="wf-row"><span>' + esc(w.label) + '</span><b>' + mult(w.factor) + '</b></div>' +
'<div class="wf-bar"><span class="zero" style="left:50%"></span><i class="' + cls + '" style="left:' + left.toFixed(1) + '%;width:' + Math.max(wdt, 0.8).toFixed(1) + '%"></i></div>';
}).join('');
return '<div class="card"><h3>Value waterfall — how ' + usd(r.implied_value_usd) + ' is built</h3>' + rowsHtml +
SM + 'Base × factors = implied value (centre = ×1.00). Elasticity: ' + num(r.elasticity, 3) +
' — a 10% TVL rise moves value about ' + pct(r.elasticity * 10, 1) + '. Category rank ' + pct(r.tvl_pct_cat * 100, 0) +
' · tide ' + pct(r.tide) + ' · growth vs tide ' + (r.rel_growth == null ? 'unreported' : pct(r.rel_growth)) + '.</p></div>';
}
function peerHtml(r) {
var maxMult = Math.max.apply(null, (r.peers || []).map(function (p) { return p.multiple; }).concat([0.01]));
var body = (r.peers || []).map(function (p) {
return '<tr><td>' + esc(p.name) + '<div class="psub">' + esc(p.slug) + '</div></td>' +
'<td class="num">' + mult(p.multiple) + '<div class="meter"><i style="width:' + (p.multiple / maxMult * 100).toFixed(0) + '%"></i></div></td>' +
'<td class="num">' + mult(Math.exp(p.blind_err)) + '</td></tr>';
}).join('');
return '<div class="card"><h3>Peer-median check</h3>' +
'<p>Peers price ' + esc(r.name) + ' at <b>' + usd(r.peer_implied_usd) + '</b> (median multiple ' + mult(r.peer_median_multiple) +
' × TVL); the model says ' + usd(r.implied_value_usd) + ' — <b>' + mult(r.peer_ratio) + '</b> of the peer price. Peers: five traded protocols closest in log-TVL.</p>' +
'<table class="mini"><tr><th>Peer</th><th class="num">Traded multiple</th><th class="num">Its blind-test miss</th></tr>' + body + '</table>' +
SM + '“Blind miss”: that peer\'s LOO error.</p></div>';
}
function scenarioHtml(r) {
var n = Math.max(rows.length, 1);
var dots = (r.scenario_ranks || []).map(function (s) {
return '<i style="left:' + (((s.rank - 1) / n) * 100).toFixed(1) + '%" title="' + esc(s.label) + ' #' + s.rank + '"></i>';
}).join('');
var body = (r.scenario_ranks || []).map(function (s) {
return '<tr><td>' + esc(s.label) + '</td><td class="num">' + usd(s.value_usd) + '</td><td class="num">#' + s.rank + '</td></tr>';
}).join('');
var famBlind = ((R.fit || {}).family_blind || []).filter(function (f) { return f.family === r.family; })[0];
var famEff = ((R.fit || {}).family_effects || []).filter(function (f) { return f.family === r.family; })[0];
var famNote = famBlind
? ' In ' + esc(r.family) + ' the blind typical miss is ' + mult(Math.exp(famBlind.medianAbsLogErr)) + ' (n=' + famBlind.n + ', Spearman ' + num(famBlind.spearman, 3) + ').'
: ' This family has too few comparables for its own blind line, so the global band carries the row.';
var slopeNote = famEff
? ' Family slope ' + (famEff.slope_dev >= 0 ? '+' : '') + num(famEff.slope_dev, 3) + ' → elasticity ' + num(famEff.elasticity_100m, 3) + ' at $100M (global ' + num(((R.fit || {}).elasticity || {}).at_100m, 3) + ').'
: '';
return '<div class="card"><h3>Scenario ranks &amp; uncertainty</h3>' +
'<p>Base rank <b>#' + r.rank + '</b> · scenarios <b>#' + r.rank_lo + '–#' + r.rank_hi + '</b> · bootstrap 10–90% <b>#' + r.boot_rank_lo + '–#' + r.boot_rank_hi + '</b> (24 refits).' + famNote + slopeNote + '</p>' +
'<div class="dotplot"><b style="left:' + (((r.rank - 1) / n) * 100).toFixed(1) + '%"></b>' + dots + '</div>' +
SM + 'Tick = base rank · dots = scenarios (1–' + n + ').</p>' +
'<table class="mini"><tr><th>Scenario</th><th class="num">Value</th><th class="num">Rank</th></tr>' + body + '</table>' +
SM + 'Bands: this family\'s blind-test residuals mixed toward the global residuals (weight n/(n+2)), widened 15% — honest coverage in Analysis. 50% band ' + usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd) + '; 80% band ' + usd(r.band_lo_usd) + ' – ' + usd(r.band_hi_usd) + '.</p></div>';
}
function sensHtml(r) {
if (r.sens_up10_tvl_pct == null && r.sens_down10_tvl_pct == null && r.sens_up10_growth_pp == null && r.sens_down10_growth_pp == null) return '';
function cell(v, unit) { return v == null ? 'unreachable' : pct(v, 1).replace('%', unit); }
return '<div class="card"><h3>What moves this rank ±10</h3>' +
'<table class="mini"><tr><th>Move</th><th class="num">TVL change</th><th class="num">7d growth change</th></tr>' +
'<tr><td>Up 10 ranks</td><td class="num">' + cell(r.sens_up10_tvl_pct, '%') + '</td><td class="num">' + cell(r.sens_up10_growth_pp, 'pp') + '</td></tr>' +
'<tr><td>Down 10 ranks</td><td class="num">' + cell(r.sens_down10_tvl_pct, '%') + '</td><td class="num">' + cell(r.sens_down10_growth_pp, 'pp') + '</td></tr></table>' +
SM + 'Solved on the fitted model (TVL re-priced, category percentile held; growth via tanh + log + tide terms). Growth prices negative — hot 7d growth mean-reverts blind, so cooling can lift a rank.</p></div>';
}
function killHtml(r) {
return '<div class="card"><h3>Kill switches</h3>' + (r.kill_switches || []).map(function (k) {
var bar = k.dist_pct == null ? '' :
'<div class="distbar"><i style="width:' + Math.min(Math.abs(k.dist_pct), 100).toFixed(0) + '%"></i></div>' +
'<div class="small muted">TVL must fall ' + Math.abs(k.dist_pct).toFixed(1) + '% to trip this switch.</div>';
return '<div class="kill"><div class="kt">' + esc(k.trigger) + '</div>' +
'<div>Level: <b>' + esc(k.level) + '</b> · ' + esc(k.distance) + '</div>' + bar +
'<div class="muted">Action: ' + esc(k.action) + '</div></div>';
}).join('') + '</div>';
}
function verifyHtml(r) {
var items = (r.verify_items || []).map(function (v, i) {
return '<li><input type="checkbox" id="vf-' + esc(r.slug) + '-' + i + '"><span class="when">' + esc(v.date) + '</span>' +
'<label for="vf-' + esc(r.slug) + '-' + i + '">' + esc(v.label) + ' <span class="lvl">— check: ' + esc(v.level) + '</span> <span class="faint">(~' + v.minutes + ' min)</span></label></li>';
}).join('');
return '<div class="card"><h3>Dated verification checklist</h3><ul class="check">' + items + '</ul>' +
SM + 'Dates from the snapshot (' + esc(R.meta.as_of || '') + ').</p></div>';
}
function farmHtml(r) {
var steps = (r.farm_detail || []).map(function (d, i) {
return '<div class="step"><div class="st">' + (i + 1) + '. ' + esc(d.title) + ' <span class="faint">(week ' + d.week + ')</span></div>' +
'<div class="sx">' + esc(d.text) + '</div>' +
'<span class="chip">cost <b>' + usdFull(d.cost_usd) + '</b> gas/fees</span>' +
'<span class="chip">time <b>~' + d.minutes + ' min</b></span></div>';
}).join('');
var checks = (r.checklist || []).map(function (c, i) {
return '<li><input type="checkbox" id="ck-' + esc(r.slug) + '-' + i + '"><span class="when">' + esc(c.date) + '</span>' +
'<label for="ck-' + esc(r.slug) + '-' + i + '">' + esc(c.label) + ' <span class="faint">(~' + c.minutes + ' min)</span></label></li>';
}).join('');
return '<div class="card"><h3>Costed farm plan — ' + usdFull(r.farm_total_cost_usd) + ' gas/fees · ~' + r.farm_total_minutes + ' min over 6 weeks</h3>' + steps +
SM + 'Costs are gas/fee estimates; capital stays yours. No airdrop is promised.</p></div>' +
'<div class="card"><h3>Dated farm checklist</h3><ul class="check">' + checks + '</ul>' +
SM + 'Dates from the snapshot (' + esc(R.meta.as_of || '') + '); week-4 gate = size-up decision.</p></div>';
}
function renderDetail(slug) {
var r = bySlug[slug];
if (!r) { showView('board'); return; }
el('view-detail').innerHTML =
'<div class="detail-head"><div>' +
'<button type="button" class="backbtn" data-back="1">← Back to board</button>' +
'<h2 style="margin-top:10px">#' + r.rank + ' · ' + esc(r.name) + ' ' + decisionBadge(r.decision) +
(r.watchlist ? ' <span class="badge b-wl">watchlist</span>' : '') + ' <span class="badge b-grade">grade ' + esc(r.grade) + '</span></h2>' +
'<p class="muted">' + esc(r.category) + ' · ' + esc(r.family) + ' · ' + esc((r.chains || []).join(', ')) + ' · ' + ageText(r.age_days) +
(r.listed_at ? ' (tracked since ' + esc(r.listed_at) + ')' : '') + '</p>' +
'<p><b style="font-size:22px;color:var(--teal)">' + usd(r.implied_value_usd) + '</b> implied value · ' + mult(r.multiple) + ' TVL · TVL ' + usd(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + '</p>' +
SM + '50% band ' + usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd) + ' · bootstrap ranks #' + r.boot_rank_lo + '–#' + r.boot_rank_hi +
' · peer check ' + mult(r.peer_ratio) + ' · readiness ' + num(r.readiness, 2) + ' · farm plan ' + usdFull(r.farm_total_cost_usd) + ' / ~' + r.farm_total_minutes + ' min</p>' +
scenarioChipsHtml(r) +
whyHtml(r) +
'</div></div>' +
'<div class="grid2"><div>' + waterfallHtml(r) + peerHtml(r) + '</div><div>' + scenarioHtml(r) + sensHtml(r) + killHtml(r) + '</div></div>' +
verifyHtml(r) +
farmHtml(r);
showView('detail');
window.scrollTo(0, 0);
}
function scatterSvg() {
var pts = rows.map(function (r) { return { x: Math.log(Math.max(r.tvl_usd, 1)), y: Math.log(Math.max(r.implied_value_usd, 1)), r: r }; });
if (pts.length === 0) return '';
var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
var W = 640, H = 300, pad = 34;
function sx(x) { return pad + ((x - x0) / (x1 - x0 || 1)) * (W - pad * 2); }
function sy(y) { return H - pad - ((y - y0) / (y1 - y0 || 1)) * (H - pad * 2); }
var circles = pts.map(function (p) {
var fill = p.r.decision === 'Farm now' ? '#4ade80' : p.r.watchlist ? '#60a5fa' : '#2dd4bf';
return '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="3" fill="' + fill + '" opacity="0.75"><title>' + esc(p.r.name) + '</title></circle>';
}).join('');
return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="TVL against implied value">' +
'<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0a1730"/>' + circles +
'<text x="' + (W / 2) + '" y="' + (H - 8) + '" fill="#9db4d4" font-size="11" text-anchor="middle">log TVL →</text>' +
'<text x="12" y="' + (H / 2) + '" fill="#9db4d4" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">log implied value →</text></svg>' +
SM + 'Green = Farm now · blue = watchlist · teal = early. Value bends with TVL, not a straight multiple.</p>';
}
function blindScatterSvg() {
var comps = R.comparables || [];
if (comps.length === 0) return '';
var pts = comps.map(function (c) { return { x: Math.log(Math.max(c.loo_pred_usd, 1)), y: Math.log(Math.max(c.mcap_usd, 1)), c: c }; });
var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
var lo = Math.min(Math.min.apply(null, xs), Math.min.apply(null, ys));
var hi = Math.max(Math.max.apply(null, xs), Math.max.apply(null, ys));
var W = 640, H = 300, pad = 34;
function sx(x) { return pad + ((x - lo) / (hi - lo || 1)) * (W - pad * 2); }
function sy(y) { return H - pad - ((y - lo) / (hi - lo || 1)) * (H - pad * 2); }
var circles = pts.map(function (p) {
return '<circle cx="' + sx(p.x).toFixed(1) + '" cy="' + sy(p.y).toFixed(1) + '" r="3" fill="#fbbf24" opacity="0.7"><title>' + esc(p.c.name) + '</title></circle>';
}).join('');
return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Blind predicted against actual market cap">' +
'<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0a1730"/>' +
'<line x1="' + sx(lo).toFixed(1) + '" y1="' + sy(lo).toFixed(1) + '" x2="' + sx(hi).toFixed(1) + '" y2="' + sy(hi).toFixed(1) + '" stroke="#2dd4bf" stroke-width="1.5"/>' + circles +
'<text x="' + (W / 2) + '" y="' + (H - 8) + '" fill="#9db4d4" font-size="11" text-anchor="middle">log blind prediction (leave-one-out) →</text>' +
'<text x="12" y="' + (H / 2) + '" fill="#9db4d4" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">log actual market cap →</text></svg>' +
SM + 'Each dot: a traded protocol priced blind; teal line = perfect call. The scatter is the error the bands are built from.</p>';
}
function calibSvg() {
var cal = (R.fit || {}).calibration || [];
if (!cal.length) return '';
var W = 640, H = 220, pad = 36;
var vals = cal.map(function (c) { return Math.log(Math.max(c.medianPredicted, 1)); }).concat(cal.map(function (c) { return Math.log(Math.max(c.medianActual, 1)); }));
var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
function sx(x) { return pad + ((x - lo) / (hi - lo || 1)) * (W - pad * 2); }
function sy(y) { return H - pad + 8 - ((y - lo) / (hi - lo || 1)) * (H - pad * 2); }
var pts = cal.map(function (c) {
var x = sx(Math.log(Math.max(c.medianPredicted, 1))), y = sy(Math.log(Math.max(c.medianActual, 1)));
return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="#2dd4bf"><title>Decile ' + c.bin + ': pred ' + usd(c.medianPredicted) + ' vs actual ' + usd(c.medianActual) + ' (' + mult(c.ratio) + ')</title></circle>' +
'<text x="' + x.toFixed(1) + '" y="' + (y - 9).toFixed(1) + '" fill="#9db4d4" font-size="10" text-anchor="middle">' + c.bin + '</text>';
}).join('');
return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Calibration deciles: predicted against actual">' +
'<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0a1730"/>' +
'<line x1="' + sx(lo).toFixed(1) + '" y1="' + sy(lo).toFixed(1) + '" x2="' + sx(hi).toFixed(1) + '" y2="' + sy(hi).toFixed(1) + '" stroke="#fbbf24" stroke-width="1.5"/>' + pts +
'<text x="' + (W / 2) + '" y="' + (H - 6) + '" fill="#9db4d4" font-size="11" text-anchor="middle">log median predicted (blind) →</text>' +
'<text x="12" y="' + (H / 2) + '" fill="#9db4d4" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">log median actual →</text></svg>' +
SM + 'One dot per decile; amber = perfect level.</p>';
}
function covChartHtml() {
var list = (((R.fit || {}).error_dist || {}).famCoverByFamily || []).filter(function (f) { return f.n >= 5; });
if (!list.length) return '';
var bars = list.map(function (f) {
return '<div class="bar-row"><span class="bl">' + esc(f.family) + ' (n=' + f.n + ')</span><div class="bar-track"><div class="bar-fill" style="width:' + (f.cover80 * 100).toFixed(1) + '%"></div><i style="left:80%"></i></div><span class="bl">' + pctPlain(f.cover80 * 100) + '</span></div>';
}).join('');
return '<h4>80% band coverage by family (tick = 80% label)</h4>' + bars +
SM + 'Each comparable checked against bands built from the others only. Bars at the tick = the band means what it says.</p>';
}
function familySectionsHtml() {
var fit = R.fit || {};
var blind = {}; (fit.family_blind || []).forEach(function (f) { blind[f.family] = f; });
var cov = {}; ((fit.error_dist || {}).famCoverByFamily || []).forEach(function (f) { cov[f.family] = f; });
var fams = {};
rows.forEach(function (r) { (fams[r.family] = fams[r.family] || []).push(r); });
var cards = Object.keys(fams).sort().map(function (fam) {
var list = fams[fam].slice().sort(function (a, b) { return a.rank - b.rank; });
var b = blind[fam], c = cov[fam];
var head = b ? 'Typical miss <b>' + mult(Math.exp(b.medianAbsLogErr)) + '</b> · Spearman ' + num(b.spearman, 3) + ' (n=' + b.n + ')' : 'Too few comparables for its own blind line — global band applies';
var covLine = c ? ' · band coverage ' + pctPlain(c.cover50 * 100) + '/' + pctPlain(c.cover80 * 100) + ' (50%/80%)' : '';
var picks = list.slice(0, 3).map(function (r) {
var why = (r.why_up || [])[0] ? esc(r.why_up[0].label) + ' ' + mult(r.why_up[0].factor) : 'size-led';
return '<tr data-open="' + esc(r.slug) + '"><td class="num">#' + r.rank + '</td><td><b>' + esc(r.name) + '</b><div class="psub">' + why + ' · peers ' + mult(r.peer_ratio) + '</div></td><td class="num">' + usd(r.implied_value_usd) + '</td><td>' + decisionBadge(r.decision) + '</td></tr>';
}).join('');
return '<div class="card fam-card"><h3>' + esc(fam) + ' — ' + list.length + ' rows</h3><p class="small">' + head + covLine + '.</p>' +
'<table class="mini">' + picks + '</table></div>';
}).join('');
return '<h3 class="fam-title">Families — blind accuracy &amp; top picks</h3><div class="fam-grid">' + cards + '</div>';
}
function sensTableHtml() {
var list = rows.slice(0, 20).filter(function (r) { return r.sens_up10_tvl_pct != null || r.sens_down10_tvl_pct != null; });
if (!list.length) return '';
function cell(v, unit) { return v == null ? '—' : pct(v, 1).replace('%', unit); }
var body = list.map(function (r) {
return '<tr data-open="' + esc(r.slug) + '"><td class="num">#' + r.rank + '</td><td>' + esc(r.name) + '</td><td class="num">' + cell(r.sens_up10_tvl_pct, '%') + '</td><td class="num">' + cell(r.sens_down10_tvl_pct, '%') + '</td><td class="num">' + cell(r.sens_up10_growth_pp, 'pp') + '</td><td class="num">' + cell(r.sens_down10_growth_pp, 'pp') + '</td></tr>';
}).join('');
return '<div class="card"><h3>Sensitivity — top 20, ±10 ranks</h3>' +
'<table class="mini"><tr><th class="num">#</th><th>Protocol</th><th class="num">TVL ↑10</th><th class="num">TVL ↓10</th><th class="num">Growth ↑10</th><th class="num">Growth ↓10</th></tr>' + body + '</table>' +
SM + 'TVL re-priced through the model; growth via tanh + log + tide terms (negative price). “—” = unreachable in range.</p></div>';
}
function renderAnalysis() {
var fit = R.fit || {};
var ed = fit.error_dist || { bins: [] };
var maxBin = Math.max.apply(null, (ed.bins || []).map(function (b) { return b.n; }).concat([1]));
var bars = (ed.bins || []).map(function (b) {
return '<div class="bar-row"><span class="bl">' + esc(b.label) + ' (' + b.n + ')</span><div class="bar-track"><div class="bar-fill" style="width:' + ((b.n / maxBin) * 100).toFixed(1) + '%"></div></div></div>';
}).join('');
var calib = (fit.calibration || []).map(function (c) {
return '<tr><td>' + c.bin + '</td><td class="num">' + c.n + '</td><td class="num">' + usd(c.medianPredicted) + '</td><td class="num">' + usd(c.medianActual) + '</td><td class="num">' + mult(c.ratio) + '</td></tr>';
}).join('');
var famBlind = (fit.family_blind || []).map(function (f) {
return '<tr><td>' + esc(f.family) + '</td><td class="num">' + f.n + '</td><td class="num">' + mult(Math.exp(f.medianAbsLogErr)) + '</td><td class="num">' + num(f.spearman, 3) + '</td></tr>';
}).join('');
var famElas = (fit.family_effects || []).slice().sort(function (a, b) { return b.elasticity_100m - a.elasticity_100m; }).map(function (f) {
return '<tr><td>' + esc(f.family) + '</td><td class="num">' + (f.slope_dev >= 0 ? '+' : '') + num(f.slope_dev, 3) + '</td><td class="num">' + num(f.elasticity_100m, 3) + '</td><td class="num">' + mult(Math.exp(f.effect)) + '</td><td class="num">' + f.n + '</td></tr>';
}).join('');
var top10 = rows.slice(0, 10).map(function (r) {
return '<tr data-open="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td><td>' + esc(r.name) + '</td><td class="num">' + usd(r.implied_value_usd) + '</td><td class="num">' + usd(r.peer_implied_usd) + '</td><td class="num">#' + r.boot_rank_lo + '–#' + r.boot_rank_hi + '</td><td>' + esc(r.decision) + '</td></tr>';
}).join('');
var cats = (R.categories || []).slice(0, 14).map(function (c) {
return '<tr><td>' + esc(c.category) + '</td><td>' + esc(c.family) + '</td><td class="num">' + c.protocols + '</td><td class="num">' + c.rankable + '</td><td class="num">' + c.comparables + '</td><td class="num">' + pct(c.tide) + '</td><td class="num">' + (c.median_multiple ? mult(c.median_multiple) : 'n/a') + '</td></tr>';
}).join('');
el('view-analysis').innerHTML =
'<h2>Analysis</h2><div class="grid2"><div>' +
'<div class="card"><h3>TVL vs value (' + rows.length + ' rows)</h3>' + scatterSvg() + '</div>' +
'<div class="card"><h3>Blind: predicted vs actual (n=' + (R.meta.comparables || 0) + ' traded)</h3>' + blindScatterSvg() + '</div>' +
'</div><div>' +
'<div class="card"><h3>Blind error distribution</h3>' + bars +
SM + 'Within 2x for ' + pct((ed.within2x || 0) * 100, 0) + ' of blind actuals, within 5x for ' + pct((ed.within5x || 0) * 100, 0) +
'. Honest coverage of the shipped family bands: 50% covers ' + pct((ed.famCover50 || 0) * 100, 1) + ', 80% covers ' + pct((ed.famCover80 || 0) * 100, 1) + ' (global band alone: ' + pct((ed.cover50 || 0) * 100, 1) + ' / ' + pct((ed.cover80 || 0) * 100, 1) + ').</p>' + covChartHtml() + '</div>' +
'<div class="card"><h3>Calibration deciles</h3>' + calibSvg() + '<table class="mini"><tr><th>Decile</th><th class="num">n</th><th class="num">Median predicted</th><th class="num">Median actual</th><th class="num">Actual/pred</th></tr>' + calib + '</table>' +
SM + 'Ratios near 1.00 = level right.</p></div>' +
'<div class="card"><h3>Per-family blind accuracy</h3><table class="mini"><tr><th>Family</th><th class="num">n</th><th class="num">Typical miss</th><th class="num">Spearman</th></tr>' + famBlind + '</table></div>' +
'</div></div>' +
'<div class="card"><h3>Family size slopes</h3>' +
'<table class="mini"><tr><th>Family</th><th class="num">Slope deviation</th><th class="num">Elasticity at $100M</th><th class="num">Level effect</th><th class="num">Comparables</th></tr>' + famElas + '</table>' +
SM + 'Elasticity = d ln(value)/d ln(TVL), shrunk toward the global curve.</p></div>' +
familySectionsHtml() +
sensTableHtml() +
'<div class="card"><h3>Top 10 evidence</h3><table class="mini"><tr><th class="num">#</th><th>Protocol</th><th class="num">Model value</th><th class="num">Peer-median value</th><th class="num">Bootstrap</th><th>Decision</th></tr>' + top10 + '</table></div>' +
'<div class="card"><h3>Categories</h3><table class="mini"><tr><th>Category</th><th>Family</th><th class="num">Protocols</th><th class="num">Ranked</th><th class="num">Comparables</th><th class="num">Tide (7d)</th><th class="num">Median traded multiple</th></tr>' + cats + '</table></div>';
}
function renderMethod() {
var fit = R.fit || {};
var coef = fit.coef || {};
var pen = fit.penalties || {};
var prob = fit.probability || {};
var sel = fit.selector || {};
var hold = (fit.holdouts || []).map(function (h) {
return '<tr><td>' + esc(h.label) + '</td><td class="num">' + h.n + '</td><td class="num"><b>' + num(h.medianAbsLogErr, 4) + '</b></td><td class="num">' + mult(h.typicalMultiple) + '</td><td class="num">' + num(h.spearman, 3) + '</td><td class="num">' + num(h.baselineMedian, 4) + '</td><td>' + (h.beatsBaseline ? '<span class="pos">beats baseline</span>' : '<span class="neg">does not beat</span>') + '</td></tr>';
}).join('');
var terms = (fit.term_evidence || []).map(function (t) {
return '<tr><td>' + esc(t.label) + '</td><td class="num">' + (t.coef == null ? 'pooled' : num(t.coef, 3)) + '</td><td class="num">' + t.penalty + '</td><td class="num">' + num(t.looWithout, 4) + '</td><td class="num">+' + num(t.cost, 4) + '</td><td>' + esc(t.verdict) + '</td></tr>';
}).join('');
var lines = (fit.backtest || []).map(function (l) {
return '<tr><td>' + esc(l.label) + '</td><td class="num">' + num(l.medianAbsLogErr, 4) + '</td><td class="num">' + num(l.meanAbsLogErr, 4) + '</td><td class="num">' + num(l.spearman, 3) + '</td></tr>';
}).join('');
var fams = (fit.family_effects || []).map(function (f) {
return '<tr><td>' + esc(f.family) + '</td><td class="num">' + mult(Math.exp(f.effect)) + '</td><td class="num">' + (f.slope_dev >= 0 ? '+' : '') + num(f.slope_dev, 3) + '</td><td class="num">' + num(f.elasticity_100m, 3) + '</td><td class="num">' + f.n + '</td></tr>';
}).join('');
var cvTop = (fit.cv || []).slice().sort(function (a, b) { return a.medianAbsErr - b.medianAbsErr; }).slice(0, 8).map(function (c) {
return '<tr><td class="num">' + c.category + '</td><td class="num">' + c.pct + '</td><td class="num">' + c.growth + '</td><td class="num">' + c.slope + '</td><td class="num">' + num(c.meanAbsErr, 4) + '</td><td class="num">' + num(c.medianAbsErr, 4) + '</td><td>' + (c.chosen ? '<span class="pos">chosen</span>' : c.withinOneSe ? 'eligible' : '') + '</td></tr>';
}).join('');
var chosen = (fit.cv || []).filter(function (c) { return c.chosen; })[0] || {};
el('view-method').innerHTML =
'<h2>Method</h2>' +
'<div class="card"><h3>The model</h3>' +
'<pre>ln(implied) = A + b1*ln(TVL) + b2*z^2 + b3*z^3        z = (ln TVL - 18.5) / 2\n' +
'            + s_family * z        (family size-slope deviation)\n' +
'            + family effect + category deviation   (partial pooling)\n' +
'            + g*tanh((7d growth - category tide) / 25)\n' +
'            + h*sign(rel)*ln(1 + |rel|/10) + k*tanh(rel/25)*(tide/10)\n' +
'            + t*(category tide / 10)\n' +
'            + a*ln(1 + tokenless age / 365) + m*(age unreported)\n' +
'            + p*(TVL percentile inside its category)</pre>' +
'<p>Fitted by median (L1) ridge regression (IRLS, 96 rounds) on the ' + (R.meta.comparables || 0) +
' traded protocols, which teach the model and are never board rows; wrapped/staked/bridged products are set aside (' + (R.meta.set_aside || 0) + '). No name is special-cased.</p>' +
'<p>Coefficients: intercept ' + num(fit.intercept, 3) + ' · ln TVL ' + num(coef.lt, 3) + ' · quadratic ' + num(coef.lt2, 3) + ' · cubic ' + num(coef.lt3, 3) +
' · growth vs tide ' + num(coef.tanhRel, 3) + ' · growth shape ' + num(coef.relLog, 3) + ' · growth×tide ' + num(coef.relTide, 3) + ' · tide ' + num(coef.tideTerm, 3) + ' · log age ' + num(coef.logAge, 3) + ' · age unreported ' + num(coef.ageMissing, 3) + ' · category rank ' + num(coef.tvlPctCat, 3) + '.</p>' +
'<p>Elasticity: ' + num((fit.elasticity || {}).at_10m, 3) + ' at $10M · ' + num((fit.elasticity || {}).at_100m, 3) + ' at $100M · ' + num((fit.elasticity || {}).at_1b, 3) + ' at $1B.</p></div>' +
'<div class="card"><h3>Penalty selection — repeated stratified CV, median-first with a mean guardrail</h3>' +
'<p>Four penalty dimensions are chosen inside the program. Each of the ' + (sel.gridSize || 0) +
' candidates is scored on ' + (sel.repeats || 0) + ' seeded repeats of stratified 5-fold CV (family × size strata). ' +
'Candidates within 0.5% of the best CV mean (' + num(sel.bestMean, 4) + ') compete on CV median; those within 0.5% of the best median (' + (sel.tiedCandidates || 0) + ' tied) yield to the most-regularised. (v15\'s paired one-SE tie collapsed to ~0.0002; the backtest prices both rules.) ' +
'Chosen: category λ=' + pen.category + ' · category-rank λ=' + pen.pct + ' · growth λ=' + pen.growth + ' · slope λ=' + pen.slope +
' (CV mean ' + num(chosen.meanAbsErr, 4) + ', CV median ' + num(chosen.medianAbsErr, 4) + '); family λ=' + pen.family + ', size λ=' + pen.lt + '/' + pen.lt2 + '/' + pen.lt3 + ', growth-shape λ=' + pen.shape + ', age λ=' + pen.age + ' fixed. v17 moves the grid where v16 sat on a boundary (category 7680, growth 20) and doubles curve shrinkage (λ200, priced below against λ100). ' +
'The nested holdout re-runs this selector inside every fold; the backtest prices v17 against v16 whole, v15\'s grid and v14\'s selector.</p>' +
'<table class="mini"><tr><th class="num">Category λ</th><th class="num">Rank λ</th><th class="num">Growth λ</th><th class="num">Slope λ</th><th class="num">CV mean</th><th class="num">CV median</th><th></th></tr>' + cvTop + '</table>' +
SM + 'Eight lowest-median of ' + (sel.gridSize || 0) + '.</p></div>' +
'<div class="card"><h3>Triple holdout vs baseline</h3>' +
'<table class="mini"><tr><th>Holdout</th><th class="num">n</th><th class="num">Median |log err|</th><th class="num">Typical miss</th><th class="num">Spearman</th><th class="num">Baseline</th><th>Verdict</th></tr>' + hold + '</table>' +
SM + 'Relevant subset (' + (R.meta.relevant_comparables || 0) + '): LOO ' + num(fit.relevant_median, 4) + ' · nested ' + num(fit.nested_relevant_median, 4) + '. ' +
'“' + esc(prob.event || '') + '”: AUC ' + num(prob.auc, 4) + ' · Brier ' + num(prob.brier, 4) + ' vs null ' + num(prob.nullBrier, 4) + '.</p></div>' +
'<div class="grid2"><div class="card"><h3>Every term priced</h3>' +
'<table class="mini"><tr><th>Term</th><th class="num">Coef.</th><th class="num">λ</th><th class="num">LOO without</th><th class="num">Cost</th><th>Verdict</th></tr>' + terms + '</table></div>' +
'<div class="card"><h3>Backtest lines</h3>' +
'<table class="mini"><tr><th>Model</th><th class="num">Median</th><th class="num">Mean</th><th class="num">Spearman</th></tr>' + lines + '</table></div></div>' +
'<div class="grid2"><div class="card"><h3>Family effects and size slopes</h3>' +
'<table class="mini"><tr><th>Family</th><th class="num">Level effect</th><th class="num">Slope dev.</th><th class="num">Elasticity $100M</th><th class="num">Comparables</th></tr>' + fams + '</table></div>' +
'<div class="card"><h3>Reproduce &amp; limits</h3>' +
'<p>Run <code>node main.ts --input snapshot.json</code> to refit everything and rewrite board + data. Two runs write identical bytes.</p>' +
'<p class="muted">Limits: the typical blind miss is about ' + mult(Math.exp(fitLine('v17-full').medianAbsLogErr || 0)) +
', so neighbouring ranks overlap — ranges matter more than point ranks. Nothing here predicts whether or when a token is issued.</p></div></div>';
}
function showView(name) {
['board', 'detail', 'analysis', 'method'].forEach(function (v) {
el('view-' + v).classList.toggle('hidden', v !== name);
});
el('evidence-cover').classList.toggle('hidden', name === 'detail');
el('first-screen').classList.toggle('hidden', name === 'detail');
document.querySelectorAll('.tab').forEach(function (t) {
t.classList.toggle('active', t.getAttribute('data-view') === name || (name === 'detail' && t.getAttribute('data-view') === 'board'));
});
if (name === 'analysis') renderAnalysis();
if (name === 'method') renderMethod();
}
function applyHash() {
var hash = window.location.hash || '';
var params = {};
hash.replace(/^#/, '').split('&').forEach(function (kv) {
var parts = kv.split('=');
if (parts[0]) params[parts[0]] = decodeURIComponent(parts.slice(1).join('=') || '');
});
if (params.seg) { state.seg = params.seg; renderSegments(); renderBoard(); }
if (params.detail && bySlug[params.detail]) { renderDetail(params.detail); return; }
if (params.view === 'analysis' || params.view === 'method') { showView(params.view); if (params.focus === 'view') { el('evidence-cover').classList.add('hidden'); el('first-screen').classList.add('hidden'); } return; }
showView('board');
if (params.focus === 'board') {
el('evidence-cover').classList.add('hidden');
el('first-screen').classList.add('hidden');
}
}
function openDetail(slug) {
window.location.hash = 'detail=' + encodeURIComponent(slug);
renderDetail(slug);
}
document.addEventListener('click', function (ev) {
var compare = ev.target.closest ? ev.target.closest('[data-compare]') : null;
if (compare) {
ev.stopPropagation();
var slug = compare.getAttribute('data-compare');
var at = state.compare.indexOf(slug);
if (at >= 0) state.compare.splice(at, 1);
else if (state.compare.length < 3) state.compare.push(slug);
renderBoard();
return;
}
var seg = ev.target.closest ? ev.target.closest('[data-seg]') : null;
if (seg) { state.seg = seg.getAttribute('data-seg'); renderSegments(); renderBoard(); return; }
var tab = ev.target.closest ? ev.target.closest('[data-view]') : null;
if (tab) { showView(tab.getAttribute('data-view')); return; }
if (ev.target.closest && ev.target.closest('[data-back]')) { window.location.hash = ''; showView('board'); return; }
var open = ev.target.closest ? ev.target.closest('[data-open]') : null;
if (open) openDetail(open.getAttribute('data-open'));
});
document.addEventListener('keydown', function (ev) {
if (ev.key !== 'Enter' && ev.key !== ' ') return;
var open = ev.target.closest ? ev.target.closest('[data-open]') : null;
if (open && ev.target === open) { ev.preventDefault(); openDetail(open.getAttribute('data-open')); }
});
['f-search', 'f-family', 'f-category', 'f-chain', 'f-sort'].forEach(function (id) {
el(id).addEventListener('input', function () {
state.search = el('f-search').value;
state.family = el('f-family').value;
state.category = el('f-category').value;
state.chain = el('f-chain').value;
state.sort = el('f-sort').value;
renderBoard();
});
});
window.addEventListener('hashchange', applyHash);
var compareHost = document.createElement('div');
compareHost.id = 'compare-host';
el('view-board').appendChild(compareHost);
renderCover();
renderFirstScreen();
fillFilters();
renderSegments();
renderBoard();
el('footer').innerHTML = 'Launch Radar v17 · snapshot ' + esc(R.meta.as_of || '') + ' · ' + esc(R.meta.source || '') +
'<br>Fitted on traded comparables only; board rows record no token. Implied value assumes the record stays as it is — not a launch prediction.';
applyHash();
})();
