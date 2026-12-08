'use strict';
/* Launch Radar dashboard. Reads window.RADAR (written by main.ts
   into ../data.js) and renders four views with hash routing:
   the ranked board, one protocol's detail, the blind-test
   analysis, and the method. No network, no libraries. */
var R = window.RADAR || { meta: {}, fit: {}, rows: [], comparables: [], categories: [] };
var app = document.getElementById('app');

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function money(n) {
  if (n == null || !isFinite(n)) return '—';
  var neg = n < 0; n = Math.abs(n);
  var out;
  if (n >= 1e9) out = '$' + (n / 1e9).toFixed(2) + 'B';
  else if (n >= 1e6) out = '$' + (n / 1e6).toFixed(1) + 'M';
  else if (n >= 1e3) out = '$' + (n / 1e3).toFixed(1) + 'K';
  else out = '$' + Math.round(n);
  return (neg ? '-' : '') + out;
}
function moneyFull(n) {
  if (n == null || !isFinite(n)) return '—';
  return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function pct1(n) { return n == null ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; }
function x2(n) { return n == null ? '—' : 'x' + n.toFixed(2); }
function decisionBadge(d) {
  var cls = d === 'Farm now' ? 'farm' : d === 'Verify first' ? 'verify' : d === 'Watch' ? 'watch' : '';
  return '<span class="badge ' + cls + '">' + esc(d) + '</span>';
}
function bySlug(slug) {
  for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) return R.rows[i];
  return null;
}
function headline() {
  var lines = (R.fit && R.fit.backtest) || [];
  for (var i = 0; i < lines.length; i++) if (lines[i].id === 'full') return lines[i];
  return null;
}
function lineById(id) {
  var lines = (R.fit && R.fit.backtest) || [];
  for (var i = 0; i < lines.length; i++) if (lines[i].id === id) return lines[i];
  return null;
}

/* ---------------- board view ---------------- */
var boardState = { q: '', family: '', decision: '', watchOnly: false, sort: 'rank', dir: 1 };

function bandBar(r) {
  var lo = Math.log(Math.max(1, r.band_lo_usd)), hi = Math.log(Math.max(2, r.band_hi_usd));
  var v = Math.log(Math.max(1, r.implied_value_usd));
  var lo50 = Math.log(Math.max(1, r.band50_lo_usd)), hi50 = Math.log(Math.max(2, r.band50_hi_usd));
  var span = Math.max(hi - lo, 0.01);
  function pc(x) { return Math.max(0, Math.min(100, ((x - lo) / span) * 100)).toFixed(1); }
  return '<div class="bandbar" title="50% band ' + money(r.band50_lo_usd) + ' – ' + money(r.band50_hi_usd) +
    '; 80% band ' + money(r.band_lo_usd) + ' – ' + money(r.band_hi_usd) + '">' +
    '<div class="b80" style="left:0;width:100%"></div>' +
    '<div class="b50" style="left:' + pc(lo50) + '%;width:' + Math.max(2, pc(hi50) - pc(lo50)) + '%"></div>' +
    '<div class="pt" style="left:' + pc(v) + '%"></div></div>';
}

function filteredRows() {
  var rows = R.rows.filter(function (r) {
    if (boardState.watchOnly && !r.watchlist) return false;
    if (boardState.family && r.family !== boardState.family) return false;
    if (boardState.decision && r.decision !== boardState.decision) return false;
    if (boardState.q) {
      var hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.family + ' ' + r.chains.join(' ')).toLowerCase();
      if (hay.indexOf(boardState.q.toLowerCase()) < 0) return false;
    }
    return true;
  });
  var key = boardState.sort, dir = boardState.dir;
  rows.sort(function (a, b) {
    var va, vb;
    if (key === 'value') { va = a.implied_value_usd; vb = b.implied_value_usd; }
    else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
    else if (key === 'ready') { va = a.readiness.score; vb = b.readiness.score; }
    else if (key === 'mult') { va = a.multiple; vb = b.multiple; }
    else { va = a.rank; vb = b.rank; }
    return (va - vb) * dir || a.rank - b.rank;
  });
  return rows;
}

function renderBoard() {
  var m = R.meta || {}, h = headline(), prob = (R.fit && R.fit.probability) || {};
  var fams = [];
  R.rows.forEach(function (r) { if (fams.indexOf(r.family) < 0) fams.push(r.family); });
  fams.sort();
  var famOpts = '<option value="">All families</option>' + fams.map(function (f) {
    return '<option' + (boardState.family === f ? ' selected' : '') + '>' + esc(f) + '</option>';
  }).join('');
  var decs = ['Farm now', 'Verify first', 'Watch', 'Monitor'];
  var decOpts = '<option value="">All decisions</option>' + decs.map(function (d) {
    return '<option' + (boardState.decision === d ? ' selected' : '') + '>' + d + '</option>';
  }).join('');
  var html = '';
  html += '<section class="hero"><h1>Which pre-token protocols are worth farming?</h1>' +
    '<p>Launch Radar prices every protocol that records no token the way the market prices the ' +
    esc(m.comparables) + ' protocols whose tokens already trade, then ranks them by implied launch value. ' +
    'Each row carries a peer cross-check, bear/base/bull scenarios, invalidation triggers and a costed six-step farm plan. ' +
    'Snapshot ' + esc(m.as_of) + ' · ' + esc(m.protocols) + ' protocols · watchlist ' + esc(m.watchlist_covered) + '/' + esc(m.watchlist_total) + ' covered.</p>';
  html += '<div class="stats">' +
    stat('Ranked rows', m.rows, m.set_aside + ' wrapped/staked products set aside') +
    stat('Total implied value', money(m.implied_total_usd), 'across the board') +
    stat('Blind median miss', h ? 'x' + Math.exp(h.medianAbsLogErr).toFixed(2) : '—', h ? 'leave-one-out |log err| ' + h.medianAbsLogErr : '') +
    stat('Spearman', h ? h.spearman.toFixed(4) : '—', 'blind rank agreement') +
    stat('AUC >1x TVL', prob.auc != null ? prob.auc.toFixed(4) : '—', 'Brier ' + (prob.brier != null ? prob.brier : '—') + ' vs null ' + (prob.nullBrier != null ? prob.nullBrier : '—')) +
    stat('Farm now', (m.decisions && m.decisions['Farm now']) || 0, 'rows where price and evidence agree') +
    '</div></section>';
  html += '<div class="toolbar">' +
    '<input type="search" id="q" placeholder="Search name, category, chain…" value="' + esc(boardState.q) + '">' +
    '<select id="fam">' + famOpts + '</select>' +
    '<select id="dec">' + decOpts + '</select>' +
    '<label class="chk"><input type="checkbox" id="wl"' + (boardState.watchOnly ? ' checked' : '') + '> Watchlist only</label>' +
    '<span class="count" id="count"></span></div>';
  html += '<div id="board-table"></div>';
  html += '<p class="note">Implied value is the model\'s claim for a token issued against the record as it stands. ' +
    'The band bar shows the family-recalibrated 50% (bright) and 80% (pale) blind-error bands around each price; ' +
    'click a row for peers, scenarios, triggers and the full farm plan.</p>';
  app.innerHTML = html;
  drawBoardTable();
  document.getElementById('q').addEventListener('input', function (e) { boardState.q = e.target.value; drawBoardTable(); });
  document.getElementById('fam').addEventListener('change', function (e) { boardState.family = e.target.value; drawBoardTable(); });
  document.getElementById('dec').addEventListener('change', function (e) { boardState.decision = e.target.value; drawBoardTable(); });
  document.getElementById('wl').addEventListener('change', function (e) { boardState.watchOnly = e.target.checked; drawBoardTable(); });
}

function stat(k, v, s) {
  return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
}

function drawBoardTable() {
  var rows = filteredRows();
  var cnt = document.getElementById('count');
  if (cnt) cnt.textContent = rows.length + ' of ' + R.rows.length + ' rows';
  function th(key, label, num) {
    var arrow = boardState.sort === key ? (boardState.dir === 1 ? ' ↑' : ' ↓') : '';
    return '<th class="sortable' + (num ? ' num' : '') + '" data-sort="' + key + '">' + label + arrow + '</th>';
  }
  var html = '<table><thead><tr>' +
    th('rank', '#') + '<th>Protocol</th>' + th('value', 'Implied value', 1) + '<th>Band (50% / 80%)</th>' +
    th('mult', 'x TVL', 1) + th('tvl', 'TVL', 1) + '<th class="num">7d vs tide</th>' + th('ready', 'Ready', 1) +
    '<th>Decision</th><th>Peer check</th></tr></thead><tbody>';
  rows.forEach(function (r) {
    var relCls = r.rel_growth == null ? 'dim' : r.rel_growth >= 0 ? 'pos' : 'neg';
    html += '<tr class="rowlink" data-slug="' + esc(r.slug) + '">' +
      '<td class="rank">' + r.rank + '</td>' +
      '<td><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? ' <span class="badge wl">watchlist</span>' : '') +
      '<div class="psub">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + (r.age_days != null ? ' · ' + r.age_days + 'd tracked' : '') + '</div></td>' +
      '<td class="num"><b>' + money(r.implied_value_usd) + '</b><div class="psub">rank ' + r.boot_rank_lo + '–' + r.boot_rank_hi + ' (bootstrap)</div></td>' +
      '<td>' + bandBar(r) + '<div class="psub">' + money(r.band50_lo_usd) + ' – ' + money(r.band50_hi_usd) + '</div></td>' +
      '<td class="num">' + x2(r.multiple) + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num ' + relCls + '">' + (r.rel_growth == null ? 'unreported' : pct1(r.rel_growth)) + '</td>' +
      '<td class="num">' + r.readiness.score + '<div class="psub">' + esc(r.readiness.band) + '</div></td>' +
      '<td>' + decisionBadge(r.decision) + '<div class="psub">grade ' + esc(r.grade) + '</div></td>' +
      '<td>' + x2(r.peer.deviation) + ' vs peers<div class="psub">' + money(r.peer.value_usd) + ' peer value</div></td>' +
      '</tr>';
  });
  html += '</tbody></table>';
  if (rows.length === 0) html = '<div class="card"><p>No rows match these filters. Clear the search or pick another family.</p></div>';
  var host = document.getElementById('board-table');
  if (!host) return;
  host.innerHTML = html;
  var ths = host.querySelectorAll('th.sortable');
  ths.forEach(function (t) {
    t.addEventListener('click', function () {
      var k = t.getAttribute('data-sort');
      if (boardState.sort === k) boardState.dir *= -1; else { boardState.sort = k; boardState.dir = k === 'rank' ? 1 : -1; }
      drawBoardTable();
    });
  });
  var trs = host.querySelectorAll('tr.rowlink');
  trs.forEach(function (tr) {
    tr.addEventListener('click', function () { location.hash = '#/row/' + tr.getAttribute('data-slug'); });
  });
}

/* ---------------- detail view ---------------- */
function renderDetail(slug) {
  var r = bySlug(slug);
  if (!r) { app.innerHTML = '<div class="card"><p>Unknown protocol. <a href="#/board">Back to the board</a></p></div>'; return; }
  var html = '<a class="backlink" href="#/board">← Board</a>';
  html += '<div class="detail-head"><div><h1>#' + r.rank + ' · ' + esc(r.name) + '</h1>' +
    '<div class="chips"><span class="badge">' + esc(r.category) + '</span><span class="badge">' + esc(r.family) + '</span>' +
    r.chains.map(function (c) { return '<span class="badge">' + esc(c) + '</span>'; }).join('') +
    (r.watchlist ? '<span class="badge wl">watchlist</span>' : '') + decisionBadge(r.decision) +
    '<span class="badge">evidence grade ' + esc(r.grade) + '</span></div></div>' +
    '<div><div class="bigval">' + moneyFull(r.implied_value_usd) + '</div>' +
    '<div class="psub">implied launch value · ' + x2(r.multiple) + ' TVL · bootstrap rank ' + r.boot_rank_lo + '–' + r.boot_rank_hi + '</div></div></div>';
  html += '<div class="card"><h2>Decision: ' + esc(r.decision) + '</h2><p>' + esc(r.decision_why) + '</p>' +
    '<dl class="kv">' +
    kv('TVL', moneyFull(r.tvl_usd)) + kv('7-day change', r.change_7d == null ? 'unreported' : pct1(r.change_7d)) +
    kv('Category tide (median 7d)', pct1(r.tide)) + kv('Growth vs tide', r.rel_growth == null ? '—' : pct1(r.rel_growth)) +
    kv('Tracked since', r.listed_at || 'unreported') + kv('Tokenless age', r.age_days == null ? 'unreported' : r.age_days + ' days') +
    kv('Category TVL percentile', (r.tvl_pct_cat * 100).toFixed(0) + '%') +
    kv('TVL elasticity', r.elasticity.toFixed(2) + ' (a 10% TVL rise moves value ~' + (r.elasticity * 10).toFixed(1) + '%)') +
    kv('50% band', money(r.band50_lo_usd) + ' – ' + money(r.band50_hi_usd)) +
    kv('80% band', money(r.band_lo_usd) + ' – ' + money(r.band_hi_usd)) +
    kv('Rank range (scenarios + band)', r.rank_lo + ' – ' + r.rank_hi) +
    '</dl></div>';

  html += '<div class="grid2"><div class="card"><h2>Why this price</h2>' + waterfallHtml(r) +
    '<h3>Pushing up</h3>' + factorList(r.why_up) + '<h3>Pulling down</h3>' + factorList(r.why_down) + '</div>';
  html += '<div class="card"><h2>Peer cross-check</h2><p>Seven nearest traded peers price this protocol at <b>' +
    moneyFull(r.peer.value_usd) + '</b> (' + x2(r.peer.multiple) + ' TVL); the model sits at <b>' + x2(r.peer.deviation) +
    '</b> of that. Peers trading below 0.005x or above 200x TVL are filtered as fake trades before the median.</p>' +
    peerTable(r) + '</div></div>';

  html += '<div class="card"><h2>Scenarios (TVL path)</h2><div class="scen">' +
    r.scenarios.map(function (s) {
      return '<div class="s"><h4>' + esc(s.label) + '</h4><div class="sv">' + money(s.value_usd) + '</div>' +
        '<div class="psub">rank ' + s.rank + '</div><p>' + esc(s.assumption) + '</p></div>';
    }).join('') + '</div>' +
    '<p class="note">Scenarios move TVL and hold the 7-day change: the traded data prices recent surges at lower multiples, ' +
    'so a growth-push scenario would price down through this model. A growth-regime break is an invalidation trigger instead.</p>' +
    sensitivityHtml(r) + '</div>';

  html += '<div class="grid2"><div class="card"><h2>Invalidation triggers</h2>' +
    r.triggers.map(function (t) {
      return '<div class="flag"><b>' + esc(t.label) + '</b><p><b>Level:</b> ' + esc(t.level) + '</p><p><b>Distance:</b> ' +
        esc(t.distance) + '</p><p><b>Action:</b> ' + esc(t.action) + '</p></div>';
    }).join('') + '</div>';
  html += '<div class="card"><h2>Launch readiness ' + r.readiness.score + '/100 (' + esc(r.readiness.band) + ')</h2>' +
    '<div class="meter"><i style="width:' + r.readiness.score + '%"></i></div>' +
    '<dl class="kv">' + kv('Tokenless age', pc(r.readiness.parts.age)) + kv('Scale among rankable', pc(r.readiness.parts.scale)) +
    kv('Momentum vs tide', pc(r.readiness.parts.momentum)) + kv('Category tokenization norm', pc(r.readiness.parts.tokenization)) +
    kv('Chain breadth', pc(r.readiness.parts.breadth)) + '</dl>' +
    '<p class="note">Readiness scores how ripe a protocol looks for a launch. It is not a prediction that a token comes, and it never moves the price.</p>' +
    (r.risk_flags.length ? '<h3>Risk flags (score ' + r.risk_score + ')</h3>' + r.risk_flags.map(function (f) {
      return '<div class="flag"><b>' + esc(f.label) + '</b><p>' + esc(f.detail) + '</p></div>';
    }).join('') : '<p>No snapshot-visible risk flags on this row.</p>') + '</div></div>';

  html += '<div class="card"><h2>Farm plan — ' + money(r.farm.total_usd) + ' all-in over ' + r.farm.weeks + ' weeks</h2>' +
    '<dl class="kv">' + kv('Capital tier', moneyFull(r.farm.capital_usd)) + kv('Gas budget', moneyFull(r.farm.gas_usd) + ' (~' + r.farm.tx_count + ' tx)') +
    kv('Primary chain', esc(r.farm.primary_chain)) + kv('Time', r.farm.minutes_per_week + ' min/week') +
    kv('Week-4 gate', r.farm.gate_date) + '</dl><p class="note">' + esc(r.farm.gas_note) + '.</p>' +
    '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
    '<h3>Dated checklist</h3><table class="mini"><tr><th>Date</th><th>Task</th><th class="num">Minutes</th></tr>' +
    r.checklist.map(function (c) { return '<tr><td>' + c.date + '</td><td>' + esc(c.label) + '</td><td class="num">' + c.minutes + '</td></tr>'; }).join('') +
    '</table><h3>Verification the snapshot cannot do</h3>' +
    r.verify_items.map(function (v) { return '<div class="flag"><b>' + v.date + '</b><p>' + esc(v.task) + '</p></div>'; }).join('') +
    '</div>';
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

function kv(k, v) { return '<dt>' + esc(k) + '</dt><dd>' + v + '</dd>'; }
function pc(x) { return Math.round(x * 100) + '%'; }
function factorList(list) {
  if (!list || list.length === 0) return '<p class="note">Nothing material.</p>';
  return '<ul class="plain">' + list.map(function (w) {
    return '<li>' + esc(w.label) + ' — ' + x2(w.factor) + '</li>';
  }).join('') + '</ul>';
}
function waterfallHtml(r) {
  var logs = r.waterfall.slice(1).map(function (w) { return Math.log(Math.max(w.factor, 1e-9)); });
  var maxAbs = Math.max.apply(null, logs.map(Math.abs).concat([0.05]));
  var html = '<div class="wf"><div class="wrow"><span class="wlab">Size power base</span>' +
    '<span class="wval">' + money(r.waterfall[0].factor) + '</span></div>';
  r.waterfall.slice(1).forEach(function (w, i) {
    var lg = logs[i];
    var width = Math.abs(lg) / maxAbs * 50;
    var left = lg >= 0 ? 50 : 50 - width;
    var color = lg >= 0 ? 'var(--accent2)' : 'var(--bad)';
    html += '<div class="wrow"><span class="wlab">' + esc(w.label) + '</span>' +
      '<span class="wbar"><span class="wfill" style="left:' + left + '%;width:' + width + '%;background:' + color + '"></span></span>' +
      '<span class="wval">' + x2(w.factor) + '</span></div>';
  });
  return html + '</div><p class="note">Each factor multiplies the running value; the chain ends at the implied value above.</p>';
}
function peerTable(r) {
  if (!r.peer.peers.length) return '<p class="note">No usable peers.</p>';
  var html = '<table class="mini"><tr><th>Peer</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">x TVL</th><th class="num">Blind miss</th></tr>';
  r.peer.peers.forEach(function (p) {
    html += '<tr><td>' + esc(p.name) + '</td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) +
      '</td><td class="num">' + x2(p.multiple) + '</td><td class="num">' + (p.blind_miss_x == null ? '—' : 'x' + p.blind_miss_x.toFixed(2)) + '</td></tr>';
  });
  return html + '</table><p class="note">Blind miss is how far this entry\'s own leave-one-out price landed from that peer\'s traded cap.</p>';
}
function sensitivityHtml(r) {
  var s = r.sensitivity, parts = [];
  if (s.up_tvl_pct != null) parts.push('TVL +' + s.up_tvl_pct.toFixed(1) + '% gains ten ranks');
  if (s.down_tvl_pct != null) parts.push('TVL −' + s.down_tvl_pct.toFixed(1) + '% loses ten ranks');
  if (s.up_growth_pp != null) parts.push('a 7-day change shift of ' + (s.up_growth_pp >= 0 ? '+' : '') + s.up_growth_pp.toFixed(1) + ' points gains ten ranks');
  if (!parts.length) return '';
  return '<h3>Sensitivity (±10 ranks)</h3><p>' + parts.join(' · ') + '.</p>';
}

/* ---------------- analysis view ---------------- */
function renderAnalysis() {
  var f = R.fit || {}, h = headline(), ed = f.error_dist || {}, prob = f.probability || {};
  var html = '<section class="hero"><h1>Blind tests: does the price hold up?</h1><p>Every traded protocol is priced by a model that never saw it. ' +
    'The headline line is leave-one-out with the recalibration refitted inside each fold on cross-fitted pairs; ' +
    'a leave-one-family-out line prices each family with a model that never saw it; ' +
    'baselines and ablations sit underneath so the reader can see what each part of the model earns.</p></section>';
  html += '<div class="card"><h2>Holdouts</h2><table class="mini"><tr><th>Check</th><th class="num">n</th><th class="num">Median |log err|</th><th class="num">Typical miss</th><th class="num">Mean</th><th class="num">Spearman</th><th>Note</th></tr>' +
    (f.holdouts || []).map(function (x) {
      return '<tr><td>' + esc(x.label) + '</td><td class="num">' + x.n + '</td><td class="num">' + x.medianAbsLogErr +
        '</td><td class="num">x' + x.typicalMultiple.toFixed(2) + '</td><td class="num">' + x.meanAbsLogErr + '</td><td class="num">' +
        x.spearman + '</td><td>' + esc(x.note) + '</td></tr>';
    }).join('') + '</table>' +
    '<p>Relevant-subset median ' + f.relevant_median + ' (mean ' + f.relevant_mean + '). Probability score for "' + esc(prob.event) +
    '": AUC ' + prob.auc + ', Brier ' + prob.brier + ' against a null of ' + prob.nullBrier + ' (skill ' + prob.brierSkill + ', base rate ' + prob.baseRate + ').</p></div>';

  html += '<div class="card"><h2>Every backtest line</h2><table class="mini"><tr><th>Variant</th><th class="num">Median |log err|</th><th class="num">Mean</th><th class="num">Spearman</th></tr>' +
    (f.backtest || []).map(function (l) {
      var strong = l.id === 'full';
      return '<tr' + (strong ? ' style="color:var(--accent)"' : '') + '><td>' + esc(l.label) + '</td><td class="num">' +
        l.medianAbsLogErr + '</td><td class="num">' + l.meanAbsLogErr + '</td><td class="num">' + l.spearman + '</td></tr>';
    }).join('') + '</table><p class="note">Sensitivity lines double or halve one penalty group: the shipped point should sit on a plateau, not a spike.</p></div>';

  html += '<div class="grid2"><div class="card"><h2>What each term earns (drop-one)</h2><table class="mini"><tr><th>Term</th><th class="num">Coef</th><th class="num">LOO without</th><th class="num">Cost</th><th>Verdict</th></tr>' +
    (f.term_evidence || []).map(function (t) {
      return '<tr><td>' + esc(t.label) + '</td><td class="num">' + (t.coef == null ? '—' : t.coef) + '</td><td class="num">' + t.looWithout +
        '</td><td class="num">' + (t.cost >= 0 ? '+' : '') + t.cost + '</td><td>' + esc(t.verdict) + '</td></tr>';
    }).join('') + '</table></div>';
  html += '<div class="card"><h2>Error distribution &amp; band coverage</h2>' +
    '<table class="mini"><tr><th>Blind miss</th><th class="num">Protocols</th></tr>' +
    (ed.bins || []).map(function (b) { return '<tr><td>' + esc(b.label) + '</td><td class="num">' + b.n + '</td></tr>'; }).join('') +
    '</table><dl class="kv">' + kv('Within x2', pc(ed.within2x || 0)) + kv('Within x5', pc(ed.within5x || 0)) +
    kv('50% band coverage (honest)', pc(ed.famCover50 || 0)) + kv('80% band coverage (honest)', pc(ed.famCover80 || 0)) +
    kv('Global band alone 50% / 80%', pc(ed.cover50 || 0) + ' / ' + pc(ed.cover80 || 0)) + '</dl>' +
    '<p class="note">Coverage is scored honestly: each blind residual is tested against a band built without it. Bands are family residual quantiles mixed toward the global ones and widened 18%.</p></div></div>';

  html += '<div class="grid2"><div class="card"><h2>Calibration by predicted decile</h2><table class="mini"><tr><th>Decile</th><th class="num">n</th><th class="num">Median predicted</th><th class="num">Median actual</th><th class="num">Ratio</th></tr>' +
    (f.calibration || []).map(function (c) {
      return '<tr><td>' + c.bin + '</td><td class="num">' + c.n + '</td><td class="num">' + money(c.medianPredicted) +
        '</td><td class="num">' + money(c.medianActual) + '</td><td class="num">' + x2(c.ratio) + '</td></tr>';
    }).join('') + '</table><p class="note">Ratios away from x1.00 are printed as measured, not smoothed over.</p></div>';
  html += '<div class="card"><h2>Blind accuracy by family</h2><table class="mini"><tr><th>Family</th><th class="num">n</th><th class="num">Median |log err|</th><th class="num">Typical miss</th><th class="num">Spearman</th></tr>' +
    (f.family_blind || []).map(function (x) {
      return '<tr><td>' + esc(x.family) + '</td><td class="num">' + x.n + '</td><td class="num">' + x.medianAbsLogErr +
        '</td><td class="num">x' + x.typicalMultiple.toFixed(2) + '</td><td class="num">' + x.spearman + '</td></tr>';
    }).join('') + '</table></div></div>';

  html += '<div class="card"><h2>Worked example</h2>' + workedHtml() + '</div>';
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

function workedHtml() {
  var r = bySlug(R.worked_slug);
  if (!r) return '<p>No worked example available.</p>';
  var base = r.waterfall[0];
  var html = '<p><a href="#/row/' + esc(r.slug) + '"><b>' + esc(r.name) + '</b></a> (rank ' + r.rank + '): TVL ' + money(r.tvl_usd) +
    ', 7-day change ' + (r.change_7d == null ? 'unreported' : pct1(r.change_7d)) + ' against a ' + esc(r.category) +
    ' tide of ' + pct1(r.tide) + ', tracked ' + (r.age_days == null ? 'for an unreported span' : r.age_days + ' days') + '.</p>';
  html += '<p>Size power base (intercept + ln TVL): <b>' + money(base.factor) + '</b>. Then, multiplicatively:</p><ul class="plain">' +
    r.waterfall.slice(1).map(function (w) { return '<li>' + esc(w.label) + ' — ' + x2(w.factor) + '</li>'; }).join('') +
    '</ul><p>Implied value: <b>' + moneyFull(r.implied_value_usd) + '</b> (' + x2(r.multiple) + ' TVL), 50% band ' +
    money(r.band50_lo_usd) + ' – ' + money(r.band50_hi_usd) + '. Peers say ' + money(r.peer.value_usd) + ' (' + x2(r.peer.deviation) +
    ' deviation). Decision: <b>' + esc(r.decision) + '</b> — ' + esc(r.decision_why) + '</p>';
  return html;
}

/* ---------------- method view ---------------- */
function renderMethod() {
  var f = R.fit || {}, pen = f.penalties || {}, rec = f.recal;
  var coefRows = Object.keys(f.coef || {}).map(function (k) {
    return '<tr><td><code>' + esc(k) + '</code></td><td class="num">' + f.coef[k] + '</td></tr>';
  }).join('');
  var html = '<section class="hero"><h1>Method</h1><p>The model, its blind tests, and exactly where the snapshot runs out.</p></section>';
  html += '<div class="card"><h2>The pricing model</h2>' +
    '<p>For each of the ' + esc(R.meta.comparables) + ' protocols whose token already trades, the target is log market cap. ' +
    'A median (L1) ridge regression fits thirteen terms: a cubic size curve in centred log-TVL; seven-day growth measured against the ' +
    'category tide (the category median 7-day change) as tanh(rel/35), a signed-log shape, and their interaction with the tide; the tide ' +
    'level itself; log tokenless age plus a missing-age indicator; the protocol\'s TVL percentile inside its category; its log-TVL ' +
    'deviation from the category median; an age-by-growth-shape interaction; and the log-TVL deviation from the family median. Family size slopes and joint family + category partial pooling (ridge-shrunk intercepts) let ' +
    'small categories borrow strength. Continuous terms are standardised on the comparables; the fit is IRLS with annealed median weights.</p>' +
    '<p>A median recalibration then corrects the shrinkage compression: residuals are regressed on predictions ' +
    '(intercept + slope about the median prediction, slope ridge-shrunk by ' + esc(f.recal_ridge) + ' and clamped so the map stays increasing, ' +
    'plus one offset per family ridge-shrunk by ' + esc(f.recal_family_lam) + ' toward zero). ' +
    'It is only ever fitted on blind pairs — 5-fold cross-fitted predictions inside each training set. Board recalibration: ' +
    (rec ? 'a ' + (rec.a >= 0 ? '+' : '') + rec.a + ', b ' + (rec.b >= 0 ? '+' : '') + rec.b + ' about ' + rec.center +
      '; family offsets ' + Object.keys(rec.familyOffset || {}).sort().map(function (k) { return esc(k) + ' ' + (rec.familyOffset[k] >= 0 ? '+' : '') + rec.familyOffset[k]; }).join(', ') : 'none (too few comparables)') +
    '. Least-squares blend weight: ' + esc(f.l2_blend_weight) + '.</p>' +
    '<h3>Penalties (fixed, screened by strict leave-one-out)</h3><pre>' + esc(JSON.stringify(pen, null, 1)) + '</pre>' +
    '<h3>Fitted coefficients (raw scale)</h3><table class="mini"><tr><th>Term</th><th class="num">Coef</th></tr>' +
    '<tr><td><code>intercept</code></td><td class="num">' + f.intercept + '</td></tr>' + coefRows + '</table>' +
    '<p>TVL elasticity: ' + f.elasticity.at_10m + ' at $10M, ' + f.elasticity.at_100m + ' at $100M, ' + f.elasticity.at_1b + ' at $1B.</p></div>';

  html += '<div class="card"><h2>Family effects</h2><table class="mini"><tr><th>Family</th><th class="num">Effect (log)</th><th class="num">Slope dev</th><th class="num">Elasticity @ $100M</th><th class="num">Comparables</th></tr>' +
    (f.family_effects || []).map(function (x) {
      return '<tr><td>' + esc(x.family) + '</td><td class="num">' + x.effect + '</td><td class="num">' + x.slope_dev +
        '</td><td class="num">' + x.elasticity_100m + '</td><td class="num">' + x.n + '</td></tr>';
    }).join('') + '</table></div>';

  html += '<div class="card"><h2>Who is ranked, who is set aside</h2><p>Comparables record a token and a market cap: they are training data. ' +
    'The board ranks protocols that record no token, minus wrapped/staked/bridged products of traded tokens (the watchlist\'s own exclusion rule): ' +
    'product categories (Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX), versioned names, names carrying ' +
    'wrapped/staked/staking, and exchange-named rows. ' + esc(R.meta.set_aside) + ' protocols are set aside by that rule; the watchlist is a floor, ' +
    'never a ceiling, so the board also ranks pre-token protocols below the $50M floor.</p>' +
    '<h3>Categories</h3><table class="mini"><tr><th>Category</th><th>Family</th><th class="num">Protocols</th><th class="num">Rankable</th><th class="num">Traded</th><th class="num">Tide</th><th class="num">Median x TVL</th></tr>' +
    (R.categories || []).slice(0, 24).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td>' + esc(c.family) + '</td><td class="num">' + c.protocols + '</td><td class="num">' +
        c.rankable + '</td><td class="num">' + c.comparables + '</td><td class="num">' + pct1(c.tide) + '</td><td class="num">' + x2(c.median_multiple) + '</td></tr>';
    }).join('') + '</table></div>';

  html += '<div class="card"><h2>Evidence layer (never feeds back into price)</h2><ul class="plain">' +
    '<li><b>Peers:</b> seven nearest traded protocols by size, growth-vs-tide and age; multiples below 0.005x or above 200x TVL are filtered as fake trades. Deviation beyond 2.5x flags the row Verify first.</li>' +
    '<li><b>Scenarios:</b> TVL x0.7 / x1.5 with the 7-day change held, repriced through the model and re-ranked against the board.</li>' +
    '<li><b>Triggers:</b> a TVL kill level solved by bisection (the level that drops the row ~40 places), a growth-regime band, a peer-deviation band, and a token-record trigger.</li>' +
    '<li><b>Bands:</b> family blind-residual quantiles mixed toward global quantiles (weight n/(n+2)), widened 18%; coverage scored honestly.</li>' +
    '<li><b>Rank intervals:</b> 16 seeded bootstrap refits over resampled comparables.</li>' +
    '<li><b>Readiness &amp; decisions:</b> age, scale, momentum, tokenization norm and chain breadth score ripeness; Farm now needs top-30 value, readiness 55+, low risk and peer agreement.</li>' +
    '<li><b>Farm plans:</b> family playbooks with capital tiers ($1,000 / $250 / $100), gas and time budgets, stop conditions and a week-4 gate. One wallet, real use — sybil patterns are what launches filter.</li></ul>' +
    '<h3>What the snapshot cannot see</h3><p>Holder distribution, contract upgradeability, wash volume and whether growth is incentive-bought are not in the snapshot. ' +
    'The entry does not invent numbers for them: each row carries dated verification steps (token record, TVL/tide, explorer and holder checks, week-4 gate), ' +
    'and the first farm step treats any token already trading under a pre-token protocol\'s name as an impersonation risk until official channels confirm it.</p></div>';

  html += '<div class="card"><h2>Reproducibility</h2><p>The program is deterministic: seeded randomness only, explicit tie-breaks on every sort, no clock, no locale formatting. ' +
    'Two runs write identical bytes. Damaged snapshots are coerced field by field; if comparables run too few, a size-power fallback prices the board and the repair path ' +
    'still emits a gate-legal board. Snapshot: ' + esc(R.meta.source) + ' (' + esc(R.meta.as_of) + ').</p></div>';
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

/* ---------------- router ---------------- */
function setNav(name) {
  var links = document.querySelectorAll('[data-nav]');
  links.forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-nav') === name); });
}
function route() {
  var hash = location.hash || '#/board';
  if (hash.indexOf('#/row/') === 0) { setNav('board'); renderDetail(decodeURIComponent(hash.slice(6))); }
  else if (hash === '#/analysis') { setNav('analysis'); renderAnalysis(); }
  else if (hash === '#/method') { setNav('method'); renderMethod(); }
  else {
    setNav('board');
    var q = hash.indexOf('?');
    if (q >= 0) {
      var params = new URLSearchParams(hash.slice(q + 1));
      if (params.get('q')) boardState.q = params.get('q');
      if (params.get('family')) boardState.family = params.get('family');
      if (params.get('dec')) boardState.decision = params.get('dec');
      if (params.get('wl')) boardState.watchOnly = true;
    }
    renderBoard();
  }
}
window.addEventListener('hashchange', route);
route();
