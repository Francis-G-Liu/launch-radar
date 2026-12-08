// Launch Radar v21 dashboard: board with evidence cover, protocol
// detail, farm checklist, Analysis and Method views. Reads
// window.RADAR (data.js) only; no network.
(function () {
'use strict';
var R = window.RADAR || { meta: {}, fit: {}, rows: [] };
var ROWS = R.rows || [];
var META = R.meta || {};
var FIT = R.fit || {};
var bySlug = {};
ROWS.forEach(function (r) { bySlug[r.slug] = r; });

var state = {
  view: 'board',
  search: '',
  family: '',
  category: '',
  chain: '',
  decision: '',
  sort: 'rank',
  segment: 'all',
  showAll: false,
  detailSlug: null,
  checklistSlug: null,
  checked: {}
};

var SEGMENTS = [
  { id: 'all', label: 'All protocols' },
  { id: 'watchlist', label: 'Watchlist (40)' },
  { id: 'farm', label: 'Farm now' },
  { id: 'verify', label: 'Verify first' },
  { id: 'early', label: 'Early: below $50M floor' },
  { id: 'ready', label: 'High readiness' },
  { id: 'peer', label: 'Peer agreement' }
];

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function money(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  var a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
}
function moneyFull(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  return '$' + Math.round(n).toLocaleString('en-US');
}
function pct1(n) { return (n >= 0 ? '+' : '') + Number(n).toFixed(1) + '%'; }
function num2(n) { return Number(n).toFixed(2); }
function num4(n) { return Number(n).toFixed(4); }
function el(id) { return document.getElementById(id); }
function decisionPill(d) {
  var cls = d === 'Farm now' ? 'farm' : d === 'Verify first' ? 'verify' : d === 'Watch' ? 'watch' : 'monitor';
  return '<span class="pill ' + cls + '">' + esc(d) + '</span>';
}
function riskPill(level) {
  var cls = level === 'High' ? 'risk-high' : level === 'Medium' ? 'risk-med' : 'risk-low';
  return '<span class="pill ' + cls + '">' + esc(level) + ' risk</span>';
}
function readinessMeter(score) {
  var cls = score >= 65 ? '' : score >= 45 ? ' mid' : ' low';
  return '<div class="meter"><div class="meter-track"><div class="meter-fill' + cls + '" style="width:' + Math.max(2, Math.min(100, score)) + '%"></div></div><span>' + score + '</span></div>';
}
function peerCell(peer) {
  if (!peer) return '<span class="peer-warn">no peers</span>';
  var d = peer.deviation;
  var cls = d >= 0.6 && d <= 1.7 ? 'peer-ok' : d >= 0.4 && d <= 2.5 ? 'peer-warn' : 'peer-bad';
  var word = cls === 'peer-ok' ? 'agrees' : cls === 'peer-warn' ? 'watch' : 'disagrees';
  return '<span class="' + cls + '">' + num2(d) + 'x ' + word + '</span><div class="psub">peer ' + money(peer.valueUsd) + '</div>';
}
function backtestLine(id) {
  var lines = FIT.backtest || [];
  for (var i = 0; i < lines.length; i++) if (lines[i].id === id) return lines[i];
  return null;
}
function missX(medianAbsLogErr) {
  return 'x' + Math.exp(medianAbsLogErr || 0).toFixed(2);
}

// ---
// Evidence cover: the first screen states the method, the blind
// evidence and the top of the board before any table row.
// ---
function renderEvidenceCover() {
  var loo = backtestLine('v21-loo');
  var fold = backtestLine('v21-5fold');
  var globalLine = backtestLine('global-ratio');
  var peerLine = backtestLine('peer-median');
  var prob = FIT.probability || {};
  var dist = FIT.errorDist || {};
  var decisions = {};
  (META.decisions || []).forEach(function (d) { decisions[d.decision] = d.count; });
  var top = ROWS.slice(0, 10);
  var maxVal = top.length ? top[0].implied_value_usd : 1;
  var bars = top.map(function (r) {
    return '<div class="top-bar-row"><span>#' + r.rank + ' ' + esc(r.name) + '</span>' +
      '<div class="top-bar-track"><div class="top-bar-fill" style="width:' + Math.max(2, (r.implied_value_usd / maxVal) * 100) + '%"></div></div>' +
      '<span class="num">' + money(r.implied_value_usd) + '</span></div>';
  }).join('');
  var farmNow = ROWS.filter(function (r) { return r.decision === 'Farm now'; }).slice(0, 6);
  var cards = farmNow.map(function (r) {
    return '<button type="button" class="farm-card" data-open="' + esc(r.slug) + '">' +
      '<div class="fc-name">#' + r.rank + ' ' + esc(r.name) + '</div>' +
      '<div class="fc-meta">' + esc(r.category) + ' · readiness ' + r.readiness.score + '/100 · peer ' + num2(r.peer.deviation) + 'x</div>' +
      '<div class="fc-val">' + money(r.implied_value_usd) + ' implied · farm ' + money(r.farm.totalUsd) + ' over ' + r.farm.weeks + ' weeks</div></button>';
  }).join('');
  var html =
    '<h2>Priced like traded tokens, tested blind, cross-checked against peers</h2>' +
    '<p class="method-line">A median ridge regression fitted on the ' + (META.comparables || 0) + ' protocols whose tokens already trade — cubic size curve, growth vs category tide, tokenless age, family effects with shrunk category offsets — recalibrated on cross-fitted blind residuals. Every price is cross-checked against its seven nearest traded peers; disagreement beyond 2.5x flags <strong>Verify first</strong> instead of trusting the model. Implied value is what the token would be worth if the record stayed as it is, not a prediction of issuance.</p>' +
    '<div class="stat-grid">' +
    stat('Board rows', META.board_rows || ROWS.length, 'watchlist ' + (META.watchlist_covered || 0) + '/' + (META.watchlist_total || 0) + ' covered') +
    stat('Blind LOO miss', loo ? missX(loo.medianAbsLogErr) : 'n/a', 'median |log err| ' + (loo ? num4(loo.medianAbsLogErr) : 'n/a') + ' · 5-fold ' + (fold ? num4(fold.medianAbsLogErr) : 'n/a')) +
    stat('vs global ratio', globalLine ? missX(globalLine.medianAbsLogErr) : 'n/a', 'peer-median alone ' + (peerLine ? missX(peerLine.medianAbsLogErr) : 'n/a')) +
    stat('AUC / Brier', num4(prob.auc || 0), 'multiple above 1x TVL · Brier ' + num4(prob.brier || 0) + ' vs null ' + num4(prob.nullBrier || 0)) +
    stat('Band coverage', Math.round((dist.cover80 || 0) * 100) + '% at 80%', 'honest: ' + Math.round((dist.cover50 || 0) * 100) + '% at 50% · global band ' + Math.round((dist.cover80Global || 0) * 100) + '%') +
    stat('Farm now', decisions['Farm now'] || 0, 'Verify first ' + (decisions['Verify first'] || 0) + ' · Watch ' + (decisions.Watch || 0) + ' · Monitor ' + (decisions.Monitor || 0)) +
    '</div>' +
    '<div class="cover-cols"><div><h3>Top 10 by implied value</h3><div class="top-bars">' + bars + '</div></div>' +
    '<div><h3>Blind backtest (median |log err|, lower is better)</h3>' + backtestTable(true) + '</div></div>' +
    (cards ? '<h3 style="margin-top:14px">Farm now — evidence and price agree</h3><div class="farm-cards">' + cards + '</div>' : '');
  el('evidence-cover').innerHTML = '<div class="cover">' + html + '</div>';
  bindOpenButtons(el('evidence-cover'));
}
function stat(k, v, s) {
  return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
}
function backtestTable(compact) {
  var lines = FIT.backtest || [];
  var rowsHtml = lines.map(function (l) {
    var hl = l.id.indexOf('v21') === 0 ? ' class="hl"' : '';
    return '<tr' + hl + '><td>' + esc(l.label) + '</td><td class="num">' + num4(l.medianAbsLogErr) + '</td><td class="num">' + missX(l.medianAbsLogErr) + '</td>' + (compact ? '' : '<td class="num">' + num4(l.meanAbsLogErr) + '</td><td class="num">' + l.n + '</td>') + '</tr>';
  }).join('');
  return '<table class="mini-table"><thead><tr><th>Procedure</th><th class="num">Median</th><th class="num">Typical miss</th>' + (compact ? '' : '<th class="num">Mean</th><th class="num">n</th>') + '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
}
function bindOpenButtons(root) {
  if (!root) return;
  var btns = root.querySelectorAll('[data-open]');
  btns.forEach(function (b) {
    b.addEventListener('click', function () { location.hash = '#detail/' + b.getAttribute('data-open'); });
  });
}

// ---
// Board: filters, segments and sorting over the full ranked list.
// ---
function fillFilterOptions() {
  function fill(id, values) {
    var sel = el(id);
    var seen = {};
    values.forEach(function (v) {
      if (!v || seen[v]) return;
      seen[v] = 1;
      var opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    });
  }
  fill('f-family', ROWS.map(function (r) { return r.family; }).sort());
  fill('f-category', ROWS.map(function (r) { return r.category; }).sort());
  var chains = [];
  ROWS.forEach(function (r) { (r.chains || []).forEach(function (c) { chains.push(c); }); });
  fill('f-chain', chains.sort());
  el('segments').innerHTML = SEGMENTS.map(function (s) {
    return '<button type="button" class="seg' + (state.segment === s.id ? ' active' : '') + '" data-seg="' + s.id + '">' + esc(s.label) + '</button>';
  }).join('');
  el('segments').querySelectorAll('[data-seg]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.segment = b.getAttribute('data-seg');
      state.showAll = false;
      renderSegments();
      renderBoard();
    });
  });
}
function renderSegments() {
  el('segments').querySelectorAll('[data-seg]').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-seg') === state.segment);
  });
}
function segmentMatch(r) {
  switch (state.segment) {
    case 'watchlist': return r.watchlist;
    case 'farm': return r.decision === 'Farm now';
    case 'verify': return r.decision === 'Verify first';
    case 'early': return r.early;
    case 'ready': return r.readiness && r.readiness.score >= 65;
    case 'peer': return r.peer && r.peer.deviation >= 0.6 && r.peer.deviation <= 1.7;
    default: return true;
  }
}
function filteredRows() {
  var q = state.search.trim().toLowerCase();
  var rows = ROWS.filter(function (r) {
    if (!segmentMatch(r)) return false;
    if (state.family && r.family !== state.family) return false;
    if (state.category && r.category !== state.category) return false;
    if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
    if (state.decision && r.decision !== state.decision) return false;
    if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  return sortRows(rows, state.sort);
}
function sortRows(rows, key) {
  var out = rows.slice();
  var by = {
    rank: function (a, b) { return a.rank - b.rank; },
    value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    multiple: function (a, b) { return b.multiple - a.multiple; },
    readiness: function (a, b) { return b.readiness.score - a.readiness.score; },
    peer: function (a, b) { return Math.abs(Math.log(a.peer.deviation)) - Math.abs(Math.log(b.peer.deviation)); },
    farmcost: function (a, b) { return a.farm.totalUsd - b.farm.totalUsd; },
    bandwidth: function (a, b) { return (a.band80[1] / a.band80[0]) - (b.band80[1] / b.band80[0]); }
  };
  out.sort(function (a, b) {
    var d = (by[key] || by.rank)(a, b);
    return d !== 0 ? d : a.rank - b.rank;
  });
  return out;
}
function renderBoard() {
  var rows = filteredRows();
  var limit = state.showAll ? rows.length : Math.min(50, rows.length);
  var shown = rows.slice(0, limit);
  el('board-meta').textContent = 'Showing ' + shown.length + ' of ' + rows.length +
    (rows.length !== ROWS.length ? ' (filtered from ' + ROWS.length + ')' : '') +
    ' · snapshot as of ' + (META.as_of || 'n/a') + ' · total implied ' + money(META.total_implied_usd || 0) +
    ' · set aside as wrapped/staked products: ' + ((META.set_aside || []).reduce(function (s, x) { return s + x.count; }, 0)) +
    ' · traded protocols teach the model, unranked';
  el('board-body').innerHTML = shown.map(boardRowHtml).join('');
  el('board-body').querySelectorAll('tr[data-slug]').forEach(function (tr) {
    tr.addEventListener('click', function () { location.hash = '#detail/' + tr.getAttribute('data-slug'); });
  });
  var btn = el('show-all');
  btn.style.display = rows.length > 50 && !state.showAll ? 'block' : 'none';
  btn.textContent = 'Show all ' + rows.length + ' rows';
}
function boardRowHtml(r) {
  var chg = r.change_7d == null ? '<span class="flat">n/a</span>' : '<span class="' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : 'flat') + '">' + pct1(r.change_7d) + '</span>';
  var sub = esc(r.category) + ' · ' + esc((r.chains || []).slice(0, 2).join(', ')) + ((r.chains || []).length > 2 ? ' +' + (r.chains.length - 2) : '') + (r.watchlist ? ' · watchlist' : r.early ? ' · early' : '');
  return '<tr data-slug="' + esc(r.slug) + '">' +
    '<td class="num">' + r.rank + '</td>' +
    '<td><div class="pname">' + esc(r.name) + '</div><div class="psub">' + sub + '</div></td>' +
    '<td>' + decisionPill(r.decision) + '<div class="psub">grade ' + esc(r.grade) + ' · ' + esc(r.riskLevel) + ' risk</div></td>' +
    '<td class="num val">' + money(r.implied_value_usd) + '<div class="psub">80% ' + money(r.band80[0]) + '–' + money(r.band80[1]) + '</div></td>' +
    '<td class="num">' + num2(r.multiple) + 'x</td>' +
    '<td class="num">' + money(r.tvl_usd) + '</td>' +
    '<td class="num">' + chg + '</td>' +
    '<td>' + readinessMeter(r.readiness.score) + '</td>' +
    '<td>' + peerCell(r.peer) + '</td>' +
    '<td>' + r.rankRange[0] + '–' + r.rankRange[1] + '</td>' +
    '<td class="num">' + money(r.farm.totalUsd) + '<div class="psub">' + r.farm.weeks + ' wks · ' + r.farm.minutesPerWeek + ' min/wk</div></td>' +
    '</tr>';
}

// ---
// Detail view: scenarios, waterfall, peers, readiness, risk flags,
// invalidation triggers, sensitivity and the farm plan.
// ---
function renderDetail(slug) {
  var r = bySlug[slug] || ROWS[0];
  if (!r) { el('view-detail').innerHTML = '<p>No protocols on this board.</p>'; return; }
  var scen = r.scenarios.map(function (s) {
    return '<div class="scen' + (s.id === 'base' ? ' base' : '') + '"><div class="sc-label">' + esc(s.label) + ' scenario</div>' +
      '<div class="sc-val">' + money(s.valueUsd) + '</div><div class="sc-rank">rank ' + s.rank + '</div>' +
      '<div class="sc-why">' + esc(s.assumption) + '</div></div>';
  }).join('');
  var sens = r.sensitivity
    ? '<div class="card"><h3>Rank sensitivity (repriced through the model)</h3><dl class="kv">' +
      '<dt>TVL rise to gain 10 ranks</dt><dd>' + (r.sensitivity.upTvlPct == null ? 'not reachable within 40x TVL' : '+' + r.sensitivity.upTvlPct + '%') + '</dd>' +
      '<dt>TVL fall to lose 10 ranks</dt><dd>' + (r.sensitivity.downTvlPct == null ? 'n/a' : '−' + r.sensitivity.downTvlPct + '%') + '</dd>' +
      '<dt>7-day growth move to gain 10 ranks</dt><dd>' + (r.sensitivity.upGrowthPp == null ? 'not reachable within ±160 points' : (r.sensitivity.upGrowthPp >= 0 ? '+' : '') + r.sensitivity.upGrowthPp + ' points vs tide (signed: the model prices surges mean-reverting)') + '</dd></dl>' +
      '<p>Solved by bisection on the fitted model.</p></div>'
    : '';
  el('view-detail').innerHTML =
    '<button type="button" class="back-btn" data-back>← Back to board</button>' +
    '<div class="detail-head"><div><h2>#' + r.rank + ' ' + esc(r.name) + '</h2>' +
    '<div class="detail-sub">' + esc(r.category) + ' · ' + esc(r.family) + ' · ' + esc((r.chains || []).join(', ')) + ' · records no token in the snapshot' + (r.watchlist ? ' · watchlist' : '') + '</div>' +
    '<div style="margin-top:8px">' + decisionPill(r.decision) + ' ' + riskPill(r.riskLevel) + ' <span class="pill monitor">evidence grade ' + esc(r.grade) + '</span></div>' +
    '<p style="color:var(--muted);max-width:640px;margin:9px 0 0">' + esc(r.decisionWhy) + '</p></div>' +
    '<div class="detail-stats">' +
    dstat('Implied value', money(r.implied_value_usd), num2(r.multiple) + 'x TVL') +
    dstat('80% band', money(r.band80[0]) + '–' + money(r.band80[1]), '50% ' + money(r.band50[0]) + '–' + money(r.band50[1])) +
    dstat('TVL', money(r.tvl_usd), '7d ' + (r.change_7d == null ? 'unreported' : pct1(r.change_7d))) +
    dstat('Rank range', r.rankRange[0] + '–' + r.rankRange[1], 'bootstrap refits') +
    dstat('Readiness', r.readiness.score + '/100', r.readiness.band + ' · not a launch odds') +
    '</div></div>' +
    '<div class="card" style="margin-top:14px"><h3>Scenario ranks — bear / base / bull repriced</h3><div class="scen-row">' + scen + '</div></div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>Value waterfall — how the price is built</h3>' + waterfallHtml(r) +
    '<p>Multipliers multiply to the implied value (rounding aside); the last row is the blind-residual recalibration.</p></div>' +
    '<div class="card"><h3>Peer-median cross-check — seven traded peers</h3>' + peerTableHtml(r) + '</div>' +
    '</div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>Launch readiness — separate from value</h3>' + readinessHtml(r) +
    '<p>Readiness blends age, scale, momentum, token norm and breadth. It ranks ripeness, never launch odds.</p></div>' +
    '<div class="card"><h3>Risk flags — what the snapshot can see</h3>' + riskHtml(r) + '</div>' +
    '</div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>Invalidation triggers — thesis breakers</h3>' + triggersHtml(r) + '</div>' +
    (sens || '<div class="card"><h3>Rank sensitivity</h3><p>Computed for the top 40 rows; below that cut the invalidation triggers carry the same information in level form.</p></div>') +
    '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Farm plan — six costed steps</h3>' + costStripHtml(r) + checklistHtml(r, 'detail') +
    '<p style="margin-top:10px"><button type="button" class="back-btn" data-checklist="' + esc(r.slug) + '">Open the dated checklist view →</button></p></div>' +
    '<div class="card" style="margin-top:14px"><h3>Dated verification — incl. off-snapshot checks</h3>' + verifyHtml(r) + '</div>';
  bindDetailButtons(el('view-detail'));
}
function dstat(k, v, s) {
  return '<div class="dstat"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
}
function multText(mult) {
  if (mult >= 1e6) return 'x' + (mult / 1e6).toFixed(2) + 'M';
  if (mult >= 1e3) return 'x' + (mult / 1e3).toFixed(1) + 'K';
  return 'x' + mult.toFixed(3);
}
function waterfallHtml(r) {
  var maxAbs = 0;
  r.waterfall.forEach(function (w) { maxAbs = Math.max(maxAbs, Math.abs(w.log)); });
  if (maxAbs === 0) maxAbs = 1;
  return r.waterfall.map(function (w) {
    var mult = Math.exp(w.log);
    var width = Math.max(2, (Math.abs(w.log) / maxAbs) * 100);
    var neg = w.log < 0;
    return '<div class="wf-row"><span>' + esc(w.label) + '</span>' +
      '<div class="wf-track"><div class="wf-fill' + (neg ? ' neg' : '') + '" style="left:' + (neg ? 100 - width : 0) + '%;width:' + width + '%"></div></div>' +
      '<span class="wf-mult">' + multText(mult) + '</span></div>';
  }).join('');
}
function peerTableHtml(r) {
  var peer = r.peer;
  var head = '<p>Model <strong>' + money(r.implied_value_usd) + '</strong> vs peer-median <strong>' + money(peer.valueUsd) + '</strong> (' + num2(peer.multiple) + 'x TVL): deviation <strong>' + num2(peer.deviation) + 'x</strong>. ' +
    (peer.deviation > 2.5 || peer.deviation < 0.4
      ? 'The two prices disagree beyond the 2.5x flag line — one of them is missing something the snapshot does not carry.'
      : 'The two independent prices agree within tolerance.') + '</p>';
  var rows = (peer.peers || []).map(function (p) {
    return '<tr><td>' + esc(p.name) + '</td><td class="num">' + money(p.tvlUsd) + '</td><td class="num">' + money(p.mcapUsd) + '</td><td class="num">' + num2(p.multiple) + 'x</td><td class="num">' + (p.blindMissX == null ? 'n/a' : 'x' + num2(p.blindMissX)) + '</td></tr>';
  }).join('');
  return head + '<table class="mini-table"><thead><tr><th>Traded peer</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Multiple</th><th class="num">Blind miss</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p>Peers are nearest by size, growth surprise and age, preferring the same family; blind miss is the model\'s leave-one-out error on that peer.</p>';
}
function readinessHtml(r) {
  var parts = [
    ['Tokenless age', r.readiness.parts.age, r.age_days == null ? 'unreported' : r.age_days + ' days tracked'],
    ['Scale percentile', r.readiness.parts.scale, money(r.tvl_usd) + ' TVL'],
    ['Momentum vs tide', r.readiness.parts.momentum, r.change_7d == null ? 'priced at tide' : pct1(r.change_7d) + ' in 7 days'],
    ['Category token norm', r.readiness.parts.tokenization, 'share of category recording a token'],
    ['Chain breadth', r.readiness.parts.breadth, (r.chains || []).length + ' chains']
  ];
  return parts.map(function (p) {
    return '<div class="part-row"><span>' + esc(p[0]) + '</span><div class="meter-track"><div class="meter-fill" style="width:' + Math.max(2, p[1] * 100) + '%"></div></div><span class="num">' + Math.round(p[1] * 100) + '</span></div>' +
      '<div class="psub" style="margin:-2px 0 5px 159px">' + esc(p[2]) + '</div>';
  }).join('') + '<p><strong>' + r.readiness.score + '/100 — ' + esc(r.readiness.band) + '.</strong> Weights: age 25%, scale 25%, momentum 20%, token norm 20%, breadth 10%.</p>';
}
function riskHtml(r) {
  var tail = '<p>Holder distribution, contract risk and wash volume are not in the snapshot: dated verification steps below, not invented scores.</p>';
  if (!r.riskFlags || r.riskFlags.length === 0) {
    return '<p class="no-flags">No snapshot-visible risk flags fire for this row.</p>' + tail;
  }
  return r.riskFlags.map(function (f) {
    return '<div class="flag' + (f.weight >= 2 ? ' severe' : '') + '"><div class="fl-label">' + esc(f.label) + '</div><div class="fl-detail">' + esc(f.detail) + '</div></div>';
  }).join('') + tail;
}
function triggersHtml(r) {
  return r.triggers.map(function (t) {
    return '<div class="trigger"><div><div class="t-label">' + esc(t.label) + '</div><div class="t-level">' + esc(t.level) + '</div></div><div class="t-dist">' + esc(t.distance) + '</div></div>';
  }).join('');
}
function costStripHtml(r) {
  var f = r.farm;
  return '<div class="cost-strip">' +
    '<div class="cstat"><div class="k">Capital</div><div class="v">' + money(f.capitalUsd) + '</div></div>' +
    '<div class="cstat"><div class="k">Gas budget</div><div class="v">' + money(f.gasUsd) + '</div></div>' +
    '<div class="cstat"><div class="k">All-in</div><div class="v">' + money(f.totalUsd) + '</div></div>' +
    '<div class="cstat"><div class="k">Time</div><div class="v">' + f.minutesPerWeek + ' min/week</div></div>' +
    '<div class="cstat"><div class="k">Window</div><div class="v">' + f.weeks + ' weeks</div></div>' +
    '<div class="cstat"><div class="k">Chain</div><div class="v">' + esc(f.primaryChain) + '</div></div>' +
    '<div class="cstat"><div class="k">Week-4 gate</div><div class="v">' + esc(f.gateDate) + '</div></div>' +
    '</div><p>' + esc(f.gasNote) + '. Tiers: Farm now $1,000, Watch $250, Verify first / Monitor $100 test — size up only after the week-4 gate.</p>';
}
function checklistHtml(r, scope) {
  var key = scope + ':' + r.slug;
  var done = state.checked[key] || {};
  var items = r.farm_steps.map(function (step, i) {
    var isDone = !!done[i];
    return '<li class="' + (isDone ? 'done' : '') + '"><input type="checkbox" data-check="' + key + ':' + i + '"' + (isDone ? ' checked' : '') + '><span class="step-text"><strong>Step ' + (i + 1) + '.</strong> ' + esc(step) + '</span></li>';
  }).join('');
  var doneCount = Object.keys(done).filter(function (k) { return done[k]; }).length;
  return '<div class="check-progress"><div class="check-progress-fill" style="width:' + (r.farm_steps.length ? (doneCount / r.farm_steps.length) * 100 : 0) + '%"></div></div>' +
    '<p>' + doneCount + ' of ' + r.farm_steps.length + ' steps checked (a local reading aid; the farm happens on-chain from your own wallet).</p>' +
    '<ul class="checklist">' + items + '</ul>';
}
function verifyHtml(r) {
  return r.verify.map(function (v) {
    return '<div class="verify-item"><span class="verify-date">' + esc(v.date) + '</span><span class="verify-task">' + esc(v.task) + '</span></div>';
  }).join('');
}
function bindDetailButtons(root) {
  var back = root.querySelector('[data-back]');
  if (back) back.addEventListener('click', function () { location.hash = '#board'; });
  var cl = root.querySelector('[data-checklist]');
  if (cl) cl.addEventListener('click', function () { location.hash = '#checklist/' + cl.getAttribute('data-checklist'); });
  root.querySelectorAll('[data-check]').forEach(function (box) {
    box.addEventListener('change', function () {
      var parts = box.getAttribute('data-check').split(':');
      var key = parts[0] + ':' + parts[1];
      var idx = parts[2];
      state.checked[key] = state.checked[key] || {};
      state.checked[key][idx] = box.checked;
      if (state.view === 'checklist') renderChecklist(state.checklistSlug);
      else renderDetail(state.detailSlug);
    });
  });
}

// ---
// Checklist view: the farm plan as a dated, costed checklist with
// the invalidation triggers and verification dates beside it.
// ---
function renderChecklist(slug) {
  var r = bySlug[slug] || ROWS[0];
  if (!r) { el('view-checklist').innerHTML = '<p>No protocols on this board.</p>'; return; }
  el('view-checklist').innerHTML =
    '<button type="button" class="back-btn" data-back>← Back to board</button>' +
    '<div class="detail-head"><div><h2>Farm checklist — #' + r.rank + ' ' + esc(r.name) + '</h2>' +
    '<div class="detail-sub">' + esc(r.category) + ' on ' + esc(r.farm.primaryChain) + ' · implied ' + money(r.implied_value_usd) + ' (' + num2(r.multiple) + 'x TVL) · readiness ' + r.readiness.score + '/100</div>' +
    '<div style="margin-top:8px">' + decisionPill(r.decision) + ' ' + riskPill(r.riskLevel) + '</div>' +
    '<p style="color:var(--muted);max-width:680px;margin:9px 0 0">' + esc(r.decisionWhy) + ' Work the steps in order; the week-4 gate (' + esc(r.farm.gateDate) + ') decides continuation.</p></div>' +
    '<div class="detail-stats">' +
    dstat('All-in cost', money(r.farm.totalUsd), money(r.farm.capitalUsd) + ' capital + ' + money(r.farm.gasUsd) + ' gas') +
    dstat('Time', r.farm.minutesPerWeek + ' min/week', r.farm.txCount + ' transactions over ' + r.farm.weeks + ' weeks') +
    dstat('80% band', money(r.band80[0]) + '–' + money(r.band80[1]), 'peer check ' + num2(r.peer.deviation) + 'x') +
    '</div></div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>Six steps, in order</h3>' + costStripHtml(r) + checklistHtml(r, 'checklist') + '</div>' +
    '<div><div class="card"><h3>Invalidation triggers — stop conditions</h3>' + triggersHtml(r) + '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Dated verification</h3>' + verifyHtml(r) + '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Scenario ranks</h3><div class="scen-row">' + r.scenarios.map(function (s) {
      return '<div class="scen' + (s.id === 'base' ? ' base' : '') + '"><div class="sc-label">' + esc(s.label) + '</div><div class="sc-val">' + money(s.valueUsd) + '</div><div class="sc-rank">rank ' + s.rank + '</div></div>';
    }).join('') + '</div><p>The bear scenario is the sizing case: if the farm only makes sense at the bull value, it does not make sense.</p></div></div>' +
    '</div>' +
    '<p style="margin-top:12px"><button type="button" class="back-btn" data-detail="' + esc(r.slug) + '">Full detail: waterfall, peers, sensitivity →</button></p>';
  bindDetailButtons(el('view-checklist'));
  var det = el('view-checklist').querySelector('[data-detail]');
  if (det) det.addEventListener('click', function () { location.hash = '#detail/' + det.getAttribute('data-detail'); });
}

// ---
// Analysis: calibration, coverage by family, the size/multiple
// scatter, term prices and elasticities — all blind numbers.
// ---
function calibrationChart() {
  var bins = FIT.calibration || [];
  if (!bins.length) return '<p>No calibration data on this snapshot.</p>';
  var maxRatio = 1;
  bins.forEach(function (b) { maxRatio = Math.max(maxRatio, b.ratio, 1 / Math.max(0.05, b.ratio)); });
  var w = 560, h = 210, padL = 44, padB = 26, padT = 12;
  var bw = (w - padL - 10) / bins.length;
  var y = function (ratio) {
    var t = Math.log(Math.max(0.05, ratio)) / Math.log(maxRatio);
    return padT + (1 - (t + 1) / 2) * (h - padB - padT);
  };
  var midY = y(1);
  var bars = bins.map(function (b, i) {
    var top = Math.min(midY, y(b.ratio));
    var height = Math.max(2, Math.abs(y(b.ratio) - midY));
    var fill = b.ratio >= 0.8 && b.ratio <= 1.25 ? '#2dd4bf' : '#fbbf24';
    return '<rect x="' + (padL + i * bw + 3) + '" y="' + top + '" width="' + (bw - 6) + '" height="' + height + '" fill="' + fill + '" rx="2"></rect>' +
      '<text x="' + (padL + i * bw + bw / 2) + '" y="' + (h - 8) + '" fill="#64769a" font-size="10" text-anchor="middle">' + b.bin + '</text>' +
      '<text x="' + (padL + i * bw + bw / 2) + '" y="' + (top - 3) + '" fill="#93a5c4" font-size="9.5" text-anchor="middle">' + b.ratio.toFixed(2) + '</text>';
  }).join('');
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" role="img" aria-label="Calibration deciles">' +
    '<line x1="' + padL + '" y1="' + midY + '" x2="' + (w - 6) + '" y2="' + midY + '" stroke="#2a3d63" stroke-dasharray="4 3"></line>' +
    '<text x="6" y="' + (midY + 3) + '" fill="#64769a" font-size="10">1.0</text>' + bars + '</svg>' +
    '<div class="chart-note">Blind calibration: comparables sorted by leave-one-out prediction into ten bins; bars are median predicted / median actual market cap. 1.0 is perfect level calibration.</div>';
}
function scatterChart() {
  var pts = FIT.scatter || [];
  if (!pts.length) return '<p>No scatter data on this snapshot.</p>';
  var w = 560, h = 250, padL = 46, padB = 30, padT = 12, padR = 10;
  var ltMin = 15, ltMax = 24, lmMin = -3.5, lmMax = 3.5;
  var x = function (lt) { return padL + ((lt - ltMin) / (ltMax - ltMin)) * (w - padL - padR); };
  var y = function (lm) { return padT + (1 - (lm - lmMin) / (lmMax - lmMin)) * (h - padB - padT); };
  var dots = pts.map(function (p) {
    return '<circle cx="' + x(p.lt).toFixed(1) + '" cy="' + y(p.logMultiple).toFixed(1) + '" r="2.6" fill="#5eead4" fill-opacity="0.55"></circle>';
  }).join('');
  var boardDots = ROWS.slice(0, 60).map(function (r) {
    return '<circle cx="' + x(Math.log(Math.max(1, r.tvl_usd))).toFixed(1) + '" cy="' + y(Math.log(Math.max(0.01, r.multiple))).toFixed(1) + '" r="3" fill="#fbbf24" fill-opacity="0.85"></circle>';
  }).join('');
  var grid = [16, 18, 20, 22].map(function (lt) {
    return '<line x1="' + x(lt) + '" y1="' + padT + '" x2="' + x(lt) + '" y2="' + (h - padB) + '" stroke="#1e2c47"></line><text x="' + x(lt) + '" y="' + (h - 10) + '" fill="#64769a" font-size="10" text-anchor="middle">' + money(Math.exp(lt)) + '</text>';
  }).join('') + [-2, 0, 2].map(function (lm) {
    return '<line x1="' + padL + '" y1="' + y(lm) + '" x2="' + (w - padR) + '" y2="' + y(lm) + '" stroke="#1e2c47"></line><text x="8" y="' + (y(lm) + 3) + '" fill="#64769a" font-size="10">' + Math.exp(lm).toFixed(1) + 'x</text>';
  }).join('');
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" role="img" aria-label="Size against multiple scatter">' + grid +
    '<line x1="' + padL + '" y1="' + y(0) + '" x2="' + (w - padR) + '" y2="' + y(0) + '" stroke="#2a3d63" stroke-dasharray="4 3"></line>' + dots + boardDots + '</svg>' +
    '<div class="chart-note">Teal: traded comparables (actual multiple vs TVL). Amber: the board\'s top 60 implied multiples, priced inside the traded cloud.</div>';
}
function familyTable() {
  var fams = FIT.families || [];
  var rows = fams.map(function (f) {
    return '<tr><td>' + esc(f.family) + '</td><td class="num">' + f.comparables + '</td><td class="num">x' + num2(f.blindMissX) + '</td><td class="num">' + Math.round(f.cover80 * 100) + '%</td><td class="num">' + f.boardRows + '</td><td class="num">' + money(f.totalImpliedUsd) + '</td><td>' + (f.topSlug ? '<a href="#detail/' + esc(f.topSlug) + '">' + esc(f.topName) + '</a>' : '—') + '</td></tr>';
  }).join('');
  return '<table class="mini-table"><thead><tr><th>Family</th><th class="num">Traded peers</th><th class="num">Blind miss</th><th class="num">80% cover</th><th class="num">Board rows</th><th class="num">Implied total</th><th>Top pick</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p>Blind miss is the typical factor off for that family in leave-one-out tests; coverage is honest (each comparable held out of its own band).</p>';
}
function termTable() {
  var terms = (FIT.terms || []).slice().sort(function (a, b) { return b.delta - a.delta; });
  var maxD = 0.0001;
  terms.forEach(function (t) { maxD = Math.max(maxD, Math.abs(t.delta)); });
  return terms.map(function (t) {
    var w = Math.max(2, (Math.abs(t.delta) / maxD) * 100);
    return '<div class="term-row"><span>' + esc(t.label) + '</span><div class="wf-track"><div class="wf-fill' + (t.delta < 0 ? ' neg' : '') + '" style="left:0;width:' + w + '%"></div></div><span class="num">' + (t.delta >= 0 ? '+' : '') + num4(t.delta) + '</span></div>';
  }).join('') + '<p>Each bar is the rise in leave-one-out median |log err| when that term is dropped and the procedure refits blind. A negative bar would mean dropping helps; such terms stay only where the value-model criterion expects them.</p>';
}
function renderAnalysis() {
  var dist = FIT.errorDist || {};
  var prob = FIT.probability || {};
  var elas = (FIT.elasticities || []).map(function (e) {
    return '<tr><td>' + money(e.tvlUsd) + ' TVL</td><td class="num">' + num4(e.elasticity) + '</td><td>A 10% TVL rise reprices the token about ' + (e.elasticity * 10).toFixed(1) + '%</td></tr>';
  }).join('');
  el('view-analysis').innerHTML =
    '<div class="card"><h3>Blind evidence — all out-of-sample</h3>' +
    '<div class="stat-grid">' +
    stat('Spearman (LOO)', num4(FIT.spearman || 0), 'rank agreement, blind') +
    stat('Relevant subset', num4(FIT.relevantMedian || 0), (FIT.relevantComparables || 0) + ' non-product comparables') +
    stat('Within 2x / 5x', Math.round((dist.within2x || 0) * 100) + '% / ' + Math.round((dist.within5x || 0) * 100) + '%', 'of blind actuals') +
    stat('Error p25–p90', num4(dist.p25 || 0) + ' – ' + num4(dist.p90 || 0), 'median ' + num4(dist.p50 || 0)) +
    stat('AUC', num4(prob.auc || 0), 'multiple above 1x, base rate ' + Math.round((prob.baseRate || 0) * 100) + '%') +
    stat('Brier', num4(prob.brier || 0), 'null ' + num4(prob.nullBrier || 0)) +
    '</div>' + backtestTable(false) + '</div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>Calibration deciles (blind)</h3><div class="chart-wrap">' + calibrationChart() + '</div></div>' +
    '<div class="card"><h3>Size vs multiple — traded cloud vs board</h3><div class="chart-wrap">' + scatterChart() + '</div></div>' +
    '</div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>What each term earns (drop-one, blind)</h3>' + termTable() + '</div>' +
    '<div class="card"><h3>Size elasticity through the model</h3><table class="mini-table"><thead><tr><th>At</th><th class="num">Elasticity</th><th>Reading</th></tr></thead><tbody>' + elas + '</tbody></table>' +
    '<p>Elasticities are finite differences through the fitted model, for the median traded comparable.</p>' +
    '<h3 style="margin-top:14px">Band honesty</h3><p>Family bands cover <strong>' + Math.round((dist.cover50 || 0) * 100) + '%</strong> at the 50% label and <strong>' + Math.round((dist.cover80 || 0) * 100) + '%</strong> at 80%, each comparable held out of its own band. The global band alone covers ' + Math.round((dist.cover50Global || 0) * 100) + '% / ' + Math.round((dist.cover80Global || 0) * 100) + '%.</p></div>' +
    '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Families — strengths and weak spots</h3>' + familyTable() + '</div>';
}

// ---
// Method: formula, coefficients, selector, worked example, limits.
// ---
var TERM_LABELS = {
  intercept: 'Market base (intercept)',
  lt: 'Size: log TVL',
  lt2: 'Size curve: quadratic z^2',
  lt3: 'Size curve: cubic z^3',
  tanhRel: 'Growth vs tide: tanh(rel/35)',
  relLog: 'Growth shape: sign(rel)·ln(1+|rel|/10)',
  logAge: 'Tokenless age: ln(1+age/365)',
  ageMissing: 'Age unreported flag',
  tvlPctCat: 'Category rank (TVL percentile)',
  ltDevCat: 'Within-category size deviation'
};
function coefTable() {
  var rows = (FIT.coefficients || []).map(function (c) {
    return '<tr><td>' + esc(TERM_LABELS[c.key] || c.key) + '</td><td class="num">' + num4(c.coef) + '</td></tr>';
  }).join('');
  var fams = (FIT.familyEffects || []).map(function (f) {
    return '<tr><td>Family: ' + esc(f.family) + ' (' + f.comparables + ' peers)</td><td class="num">' + num4(f.logEffect) + '</td></tr>';
  }).join('');
  return '<table class="mini-table"><thead><tr><th>Term</th><th class="num">Coefficient</th></tr></thead><tbody>' + rows + fams + '</tbody></table>' +
    '<p>Coefficients in original units (standardised fit divided back by scale). Slopes and category offsets are per-family/category; the worked example shows them in action.</p>';
}
function cvTable() {
  var sel = FIT.selector || {};
  var rows = (FIT.cv || []).map(function (c) {
    return '<tr' + (c.chosen ? ' class="hl"' : '') + '><td class="num">' + c.family + '</td><td class="num">' + c.curve + '</td><td class="num">' + c.catShrink + '</td><td class="num">' + c.growth + '</td><td class="num">' + c.pct + '</td><td class="num">' + (c.slope || '') + '</td><td class="num">' + num4(c.medianAbsErr) + '</td><td>' + (c.chosen ? 'chosen' : '') + '</td></tr>';
  }).join('');
  return '<p>' + esc(sel.name || '') + '. Grid of ' + (sel.gridSize || 0) + ' penalty sets, ' + (sel.repeats || 0) + ' repeats of stratified 5-fold CV; chosen median ' + num4(sel.chosenMedian || 0) + ' against a best of ' + num4(sel.bestMedian || 0) + '.</p>' +
    '<table class="mini-table"><thead><tr><th class="num">Family pen.</th><th class="num">Curve pen.</th><th class="num">Category k</th><th class="num">Growth pen.</th><th class="num">Rank pen.</th><th class="num">Slope pen.</th><th class="num">CV median</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
}
function workedExample() {
  var r = bySlug[R.workedSlug] || ROWS[0];
  if (!r) return '<p>No worked example on this snapshot.</p>';
  var running = 1;
  var lines = r.waterfall.map(function (w) {
    var mult = Math.exp(w.log);
    running *= mult;
    return '  ' + multText(mult) + '  ' + w.label + '  ->  ' + moneyFull(running);
  }).join('\n');
  var peerLines = (r.peer.peers || []).map(function (p) {
    return '  ' + p.name + ': ' + money(p.mcapUsd) + ' / ' + money(p.tvlUsd) + ' = ' + num2(p.multiple) + 'x';
  }).join('\n');
  var scenLines = r.scenarios.map(function (s) {
    return '  ' + s.label + ': ' + moneyFull(s.valueUsd) + ' (rank ' + s.rank + ') — ' + s.assumption;
  }).join('\n');
  var text =
    'Worked example: #' + r.rank + ' ' + r.name + ' (' + r.category + ', ' + r.family + ')\n' +
    'Inputs from the snapshot: TVL ' + moneyFull(r.tvl_usd) + ', 7-day change ' + (r.change_7d == null ? 'unreported' : pct1(r.change_7d)) +
    ', tracked ' + (r.age_days == null ? 'age unreported' : r.age_days + ' days') + ', chains ' + (r.chains || []).join(', ') + '.\n\n' +
    'Model arithmetic (each multiplier is exp of that term\'s log contribution):\n' + lines + '\n' +
    '  = ' + moneyFull(r.implied_value_usd) + ' implied value (' + num2(r.multiple) + 'x TVL), 80% band ' + money(r.band80[0]) + '–' + money(r.band80[1]) + '.\n\n' +
    'Peer-median cross-check (seven nearest traded peers):\n' + peerLines + '\n' +
    '  Median multiple ' + num2(r.peer.multiple) + 'x  ->  peer value ' + moneyFull(r.peer.valueUsd) + '; model/peer deviation ' + num2(r.peer.deviation) + 'x.\n\n' +
    'Scenarios repriced through the same model:\n' + scenLines + '\n\n' +
    'Decision: ' + r.decision + ' — ' + r.decisionWhy + '\n' +
    'Farm: ' + money(r.farm.capitalUsd) + ' capital + ' + money(r.farm.gasUsd) + ' gas on ' + r.farm.primaryChain + ', ' + r.farm.minutesPerWeek + ' min/week for ' + r.farm.weeks + ' weeks, week-4 gate ' + r.farm.gateDate + '.';
  return '<div class="worked-steps">' + esc(text) + '</div>' +
    '<p>Recomputed by the shipped program from the snapshot; see <a href="#detail/' + esc(r.slug) + '">' + esc(r.name) + '\'s detail view</a> for the same arithmetic as charts.</p>';
}
function renderMethod() {
  var recal = FIT.recal || {};
  el('view-method').innerHTML =
    '<div class="card"><h3>The value model</h3>' +
    '<div class="formula">ln(raw)     = A + b1·ln(TVL) + b2·z² + b3·z³        z = (ln TVL − 18.5) / 2\n' +
    '            + s_family·z                              (family size slope)\n' +
    '            + family effect + category offset         (partial pooling)\n' +
    '            + g·tanh((7d growth − category tide)/35)\n' +
    '            + h·sign(rel)·ln(1 + |rel|/10)            rel = growth − tide\n' +
    '            + a·ln(1 + tokenless age/365) + m·(age unreported)\n' +
    '            + p·(TVL percentile in category) + d·(ln TVL − category median ln TVL)\n' +
    'ln(implied) = ln(raw) + a_r + b_r·(ln(raw) − centre)   (median recalibration)</div>' +
    '<p>The tide is the benchmark growth is measured against, not a priced level: blind drop-one tests priced a tide-level term negative, so it stays only inside rel. The fit is a median (L1) ridge regression by IRLS on the ' + (META.comparables || 0) + ' traded comparables. Category pooling is a shrunk median residual offset, n/(n+k), over three offset/refit cycles. The recalibration (a ' + num4(recal.a || 0) + ', b ' + num4(recal.b || 0) + ' about ' + num4(recal.centre || 0) + ') is fitted only on cross-fitted blind predictions and is strictly increasing. Traded protocols teach the model and are never ranked; wrapped, staked, versioned and exchange-named products are set aside with reasons counted on the board.</p>' +
    '<div class="grid2"><div>' + coefTable() + '</div><div>' + cvTable() + '</div></div></div>' +
    '<div class="card" style="margin-top:14px"><h3>Worked example — top row, step by step</h3>' + workedExample() + '</div>' +
    '<div class="grid2">' +
    '<div class="card"><h3>Peer-median cross-check</h3><p>Each row is also priced by its seven nearest traded peers (size, growth surprise, age; same family preferred, tokens trading below 0.005x TVL excluded as effectively untraded) at their median multiple. The model never sees the peer price. Agreement within 0.6–1.7x is evidence both read the same record; disagreement beyond 2.5x fires a risk flag and, for highly ranked rows, <strong>Verify first</strong>. The peer-median alone is backtested as a baseline, so the cross-check carries its own blind price.</p>' +
    '<h3 style="margin-top:14px">Readiness is not a launch odds</h3><p>Readiness blends tokenless age (25%), scale (25%), momentum vs tide (20%), the share of the category already recording a token (20%) and chain breadth (10%). It answers “how ripe”, never “will it launch”. Momentum raises readiness while the value model prices surges mean-reverting: different questions, kept separate so neither contaminates the other.</p></div>' +
    '<div class="card"><h3>Risk: what the snapshot can and cannot see</h3><p>The snapshot carries TVL, 7-day change, age, category and chains — nothing else. Flags cover what those fields show: thin TVL near the $5M floor, anomalous surges or bleeds vs tide (the snapshot cannot separate organic growth from incentive or wash flows, so the flag demands verification rather than asserting wash), stale records, single-chain concentration, peer disagreement and weak-evidence families.</p>' +
    '<div class="callout"><strong>Not in the snapshot, never invented:</strong> holder distribution, contract upgradeability, liquidity locks, wash volume. Those become dated manual verification steps on every row, plus the impersonation check: a protocol recording no token has no token to buy, so anything trading under its name is a honeypot risk until official channels confirm it.</div>' +
    '<p>Edge cases handled explicitly: missing 7-day change prices at the tide with a stale flag; missing listing date prices age at one year with an unreported flag; floor-level TVL carries the thin-base flag and widest relative bands; categories with few traded peers fall back toward the global band and a C grade.</p></div>' +
    '</div>' +
    '<div class="card" style="margin-top:14px"><h3>Limits and reproduction</h3>' +
    '<p>Limits: one frozen DefiLlama fetch (' + esc(META.source || '') + '); TVL is the only size signal, so revenue and users enter only through pooling. Blind misses are wide — read the 80% band, not the point value — and neighbouring ranks overlap, hence the bootstrap rank range. Nothing here predicts whether or when a token is issued.</p>' +
    '<p>Reproduce: <span style="font-family:var(--mono)">MAKEFUN_OUTPUT_DIR=out node main.ts --input &lt;snapshot.json&gt;</span> refits the model, re-runs every holdout and rewrites board.json, data.js and dossier.json byte-identically. Farm plans are information, not financial advice; every plan carries its own stop conditions.</p></div>';
}

// ---
// Routing and init
// ---
function showView(view) {
  state.view = view;
  ['board', 'detail', 'checklist', 'analysis', 'method'].forEach(function (v) {
    el('view-' + v).classList.toggle('hidden', v !== view);
  });
  var onBoard = view === 'board';
  el('evidence-cover').classList.toggle('hidden', !onBoard);
  document.querySelectorAll('.tab').forEach(function (t) {
    var tv = t.getAttribute('data-view');
    t.classList.toggle('active', tv === view || (onBoard && tv === 'board') || ((view === 'detail' || view === 'checklist') && tv === 'board'));
  });
  window.scrollTo(0, 0);
}
function route() {
  var hash = location.hash || '#board';
  if (hash.indexOf('#detail/') === 0) {
    state.detailSlug = decodeURIComponent(hash.slice('#detail/'.length));
    renderDetail(state.detailSlug);
    showView('detail');
  } else if (hash.indexOf('#checklist/') === 0) {
    state.checklistSlug = decodeURIComponent(hash.slice('#checklist/'.length));
    renderChecklist(state.checklistSlug);
    showView('checklist');
  } else if (hash === '#analysis') {
    renderAnalysis();
    showView('analysis');
  } else if (hash === '#method') {
    renderMethod();
    showView('method');
  } else if (hash === '#filtered') {
    state.segment = 'farm';
    state.sort = 'readiness';
    el('f-sort').value = 'readiness';
    renderSegments();
    renderBoard();
    showView('board');
    el('evidence-cover').classList.add('hidden');
  } else {
    renderBoard();
    showView('board');
  }
}
function init() {
  el('footer').textContent = 'Launch Radar v21 · snapshot ' + (META.source || '') + ' · implied values are this entry\'s own claims, not predictions of issuance · farm plans are information, not financial advice.';
  renderEvidenceCover();
  fillFilterOptions();
  el('f-search').addEventListener('input', function () { state.search = el('f-search').value; state.showAll = false; renderBoard(); });
  el('f-family').addEventListener('change', function () { state.family = el('f-family').value; state.showAll = false; renderBoard(); });
  el('f-category').addEventListener('change', function () { state.category = el('f-category').value; state.showAll = false; renderBoard(); });
  el('f-chain').addEventListener('change', function () { state.chain = el('f-chain').value; state.showAll = false; renderBoard(); });
  el('f-decision').addEventListener('change', function () { state.decision = el('f-decision').value; state.showAll = false; renderBoard(); });
  el('f-sort').addEventListener('change', function () { state.sort = el('f-sort').value; renderBoard(); });
  el('show-all').addEventListener('click', function () { state.showAll = true; renderBoard(); });
  document.querySelectorAll('.board th.sortable').forEach(function (th) {
    th.addEventListener('click', function () {
      state.sort = th.getAttribute('data-sort');
      el('f-sort').value = state.sort;
      renderBoard();
    });
  });
  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () { location.hash = '#' + t.getAttribute('data-view'); });
  });
  window.addEventListener('hashchange', route);
  route();
}
init();
})();
