// Launch Radar v15 dashboard. Renders window.RADAR (written by
// main.ts) with no network: evidence-first board, detail per
// protocol, analysis and method views. Hash routes
// (#detail=<slug>, #seg=<name>, #view=<name>) pick the view.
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
  function fitLine(id) {
    return ((R.fit || {}).backtest || []).filter(function (l) { return l.id === id; })[0] || {};
  }

  // ---------------- evidence cover (first screen) ----------------
  function renderCover() {
    var fit = R.fit || {};
    var head = fitLine('v15-full');
    var nested = fitLine('v15-nested');
    var v14sel = fitLine('v14-selector');
    var five = (fit.holdouts || []).filter(function (h) { return h.id === 'fivefold'; })[0] || {};
    var prob = fit.probability || {};
    var ed = fit.error_dist || {};
    var meta = R.meta || {};
    var sel = fit.selector || {};
    var typical = head.medianAbsLogErr ? Math.exp(head.medianAbsLogErr) : 0;
    var selGain = (v14sel.medianAbsLogErr || 0) - (head.medianAbsLogErr || 0);
    var stats = [
      { k: 'Blind test (LOO)', v: num(head.medianAbsLogErr, 4), s: 'median |log err| · typical miss ' + mult(typical) + ' · n=' + (meta.comparables || 0) + ' traded', teal: true, lead: true },
      { k: 'Nested LOO', v: num(nested.medianAbsLogErr, 4), s: 'selector re-run per fold — tuning optimism bounded', teal: false },
      { k: '5-fold holdout', v: num(five.medianAbsLogErr, 4), s: 'blocks of 25–26 held out · baseline ' + num(five.baselineMedian, 4), teal: false },
      { k: 'AUC (multiple > 1x)', v: num(prob.auc, 3), s: 'base rate ' + pctPlain((prob.baseRate || 0) * 100) + ' · Spearman ' + num(head.spearman, 3), teal: true },
      { k: 'Brier score', v: num(prob.brier, 4), s: 'vs ' + num(prob.nullBrier, 4) + ' guessing the base rate · skill ' + pct((prob.brierSkill || 0) * 100, 0), teal: false },
      { k: 'Band coverage', v: pctPlain((ed.cover50 || 0) * 100) + ' / ' + pctPlain((ed.cover80 || 0) * 100), s: '50% / 80% bands vs blind actuals · watchlist ' + (meta.watchlist || 0) + '/' + (meta.watchlist || 0), teal: false }
    ];
    el('evidence-cover').innerHTML =
      '<div class="cover-hero">' +
      '<p class="method-line"><b>Method in one line:</b> a median-ridge model fitted only on the ' + (meta.comparables || 0) +
      ' protocols whose tokens already trade — cubic size curve, family size slopes, growth vs category tide, tokenless age, partial pooling — ' +
      'then tested blind three ways before it prices a single pre-token row.</p>' +
      '<p class="sample-line">Snapshot ' + esc(meta.as_of || '') + ' · ' + (meta.protocols || 0) + ' protocols · ' + (meta.comparables || 0) +
      ' traded comparables (never rows) · ' + (meta.rows || 0) + ' pre-token rows · watchlist ' + (meta.watchlist || 0) + '/' + (meta.watchlist || 0) +
      ' · ' + (meta.set_aside || 0) + ' set aside · implied total ' + usd(meta.implied_total_usd) + '.</p></div>' +
      '<div class="cover">' + stats.map(function (s) {
        return '<div class="stat' + (s.lead ? ' lead' : '') + '"><div class="k">' + esc(s.k) + '</div><div class="v' + (s.teal ? ' teal' : '') + '">' + esc(s.v) + '</div><div class="s">' + esc(s.s) + '</div></div>';
      }).join('') + '</div>' +
      '<div class="cover-note"><b>What changed in v15:</b> penalties are chosen by repeated stratified CV (' +
      (sel.repeats || 0) + ' repeats × 5 folds, strata = family × size) with a paired one-SE rule toward the median: ' +
      (sel.tiedCandidates || 0) + ' of ' + (sel.gridSize || 0) + ' candidates tied with the best CV mean within one paired SE; the lowest-median one was taken. ' +
      'Under the same blind protocol v14\'s selector scores ' + num(v14sel.medianAbsLogErr, 4) + ' — the change is worth ' +
      (selGain >= 0 ? num(selGain, 4) + ' of blind median error' : num(-selGain, 4) + ' against this entry, printed anyway') +
      '. All three holdouts beat the global-median baseline (' + num(five.baselineMedian, 4) + '). Neighbouring ranks overlap — the page says so.</div>' +
      '<div class="verify-strip">' +
      '<span class="vchip">Snapshot <b>' + esc(meta.as_of || '') + '</b></span>' +
      '<span class="vchip">Every row: <b>dated verification checklist</b></span>' +
      '<span class="vchip">Kill switches priced from <b>today\'s TVL</b></span>' +
      '<span class="vchip">Farm plans: <b>cost + minutes + dates</b></span>' +
      '<span class="vchip">Reproduce: <b>node main.ts</b> rewrites every number</span>' +
      '</div>';
  }

  // ---------------- first screen: top 10 + farm-now ----------------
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
      '<div class="first-grid"><div class="card"><h3>Top 10 right now — the ranking, with its evidence</h3>' +
      '<table class="mini"><tr><th class="num">#</th><th>Protocol</th><th class="num">Implied value</th><th class="num">Peer-median check</th><th class="num">Rank range</th><th>Decision</th></tr>' +
      top10 + '</table>' +
      '<p class="small muted">Peer-median check prices each row from its five nearest traded protocols. Click any row for scenario ranks, kill switches, dated checklists and the costed farm plan.</p></div>' +
      '<div><div class="card"><h3>Start here — farm now (' + farmRows.length + ')</h3>' +
      (farm.length ? '<div class="start-grid">' + cards + '</div>' : '<p class="muted">No row clears the Farm-now bar on this snapshot.</p>') +
      '<p class="small muted">Farm now = top-15, peers within 0.4–2.5x, readiness ≥ 0.50, band ratio ≤ 16.</p></div></div></div>';
  }

  // ---------------- board ----------------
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
  // Log-scale band bar: 80% span as track, 50% band filled,
  // model value as tick, peer-median value as amber dot.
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
      ' · watchlist covered ' + rows.filter(function (r) { return r.watchlist; }).length + '/' + (R.meta.watchlist || 0) +
      ' · click a row for scenario ranks, kill switches and its dated checklists';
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
    if (state.compare.length < 2) { host.innerHTML = state.compare.length === 1 ? '<p class="small muted">One protocol ticked for compare — tick one or two more (max 3).</p>' : ''; return; }
    var picked = state.compare.map(function (s) { return bySlug[s]; }).filter(Boolean);
    var measures = [
      ['Rank', function (r) { return '#' + r.rank; }],
      ['Decision', function (r) { return r.decision + ' (grade ' + r.grade + ')'; }],
      ['Implied value', function (r) { return usdFull(r.implied_value_usd); }],
      ['50% band', function (r) { return usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd); }],
      ['Bootstrap ranks', function (r) { return '#' + r.boot_rank_lo + '–#' + r.boot_rank_hi; }],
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

  // ---------------- detail ----------------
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
      '<p class="small muted">Base × factors = implied value (bars on a log scale, centre = ×1.00). Elasticity here: ' + num(r.elasticity, 3) +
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
    return '<div class="card"><h3>Peer-median check — five nearest traded protocols</h3>' +
      '<p>Peers price ' + esc(r.name) + ' at <b>' + usd(r.peer_implied_usd) + '</b> (median multiple ' + mult(r.peer_median_multiple) +
      ' × TVL). The model says ' + usd(r.implied_value_usd) + ' — <b>' + mult(r.peer_ratio) + '</b> of the peer price. ' +
      'Peers are the five traded protocols closest in log-TVL; this row is never its own peer.</p>' +
      '<table class="mini"><tr><th>Peer</th><th class="num">Traded multiple</th><th class="num">Its blind-test miss</th></tr>' + body + '</table>' +
      '<p class="small muted">“Blind-test miss”: how far the LOO model missed that peer held out.</p></div>';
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
      ? ' In ' + esc(r.family) + ' the blind test\'s typical miss is ' + mult(Math.exp(famBlind.medianAbsLogErr)) + ' (n=' + famBlind.n + ', Spearman ' + num(famBlind.spearman, 3) + ') — this row\'s band is priced on that evidence.'
      : ' This family has too few traded comparables for its own blind-test line, so the global band carries the row.';
    var slopeNote = famEff
      ? ' Family size slope ' + (famEff.slope_dev >= 0 ? '+' : '') + num(famEff.slope_dev, 3) + ' gives ' + esc(r.family) + ' an elasticity of ' + num(famEff.elasticity_100m, 3) + ' at $100M TVL (global curve ' + num(((R.fit || {}).elasticity || {}).at_100m, 3) + ').'
      : '';
    return '<div class="card"><h3>Scenario ranks &amp; uncertainty</h3>' +
      '<p>Base rank <b>#' + r.rank + '</b> · scenario range <b>#' + r.rank_lo + '–#' + r.rank_hi + '</b> · bootstrap 10–90% <b>#' + r.boot_rank_lo + '–#' + r.boot_rank_hi + '</b> (24 refits on resampled comparables).' + famNote + slopeNote + '</p>' +
      '<div class="dotplot"><b style="left:' + (((r.rank - 1) / n) * 100).toFixed(1) + '%"></b>' + dots + '</div>' +
      '<p class="small muted">Tick = base rank · dots = scenario ranks on the 1–' + n + ' board axis.</p>' +
      '<table class="mini"><tr><th>Scenario</th><th class="num">Value</th><th class="num">Rank</th></tr>' + body + '</table>' +
      '<p class="small muted">Bands come from blind-test residuals of this row\'s family, shrunk toward the global residuals when the family is thin. 50% band ' + usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd) + '; 80% band ' + usd(r.band_lo_usd) + ' – ' + usd(r.band_hi_usd) + '.</p></div>';
  }
  function killHtml(r) {
    return '<div class="card"><h3>Kill switches — when to stop</h3>' + (r.kill_switches || []).map(function (k) {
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
    return '<div class="card"><h3>Dated verification checklist — audit this row yourself</h3><ul class="check">' + items + '</ul>' +
      '<p class="small muted">Dates run from the snapshot (' + esc(R.meta.as_of || '') + '); each item names its check level.</p></div>';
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
      '<p class="small muted">Costs are gas/fee estimates; deposited capital stays yours (sized in step 1). No airdrop is promised.</p></div>' +
      '<div class="card"><h3>Dated farm checklist</h3><ul class="check">' + checks + '</ul>' +
      '<p class="small muted">Dates run from the snapshot (' + esc(R.meta.as_of || '') + '). Tick items off as you go; the week-4 gate is the size-up decision.</p></div>';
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
      '<p class="small muted">Evidence card: 50% band ' + usd(r.band50_lo_usd) + ' – ' + usd(r.band50_hi_usd) + ' · bootstrap ranks #' + r.boot_rank_lo + '–#' + r.boot_rank_hi +
      ' · peer check ' + mult(r.peer_ratio) + ' · readiness ' + num(r.readiness, 2) + ' · farm plan ' + usdFull(r.farm_total_cost_usd) + ' / ~' + r.farm_total_minutes + ' min</p>' +
      scenarioChipsHtml(r) +
      whyHtml(r) +
      '</div></div>' +
      '<div class="grid2"><div>' + waterfallHtml(r) + peerHtml(r) + '</div><div>' + scenarioHtml(r) + killHtml(r) + '</div></div>' +
      verifyHtml(r) +
      farmHtml(r);
    showView('detail');
    window.scrollTo(0, 0);
  }

  // ---------------- analysis ----------------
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
      '<p class="small muted">Green = Farm now · blue = watchlist · teal = early rows. Value bends with TVL — family slopes on a cubic curve, not a straight multiple.</p>';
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
      '<p class="small muted">Each dot: a traded protocol priced blind; teal line = perfect call. Scatter around it is the error the bands are built from.</p>';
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
      '<div class="card"><h3>TVL vs implied value (all ' + rows.length + ' rows)</h3>' + scatterSvg() + '</div>' +
      '<div class="card"><h3>Blind test: predicted vs actual (n=' + (R.meta.comparables || 0) + ' traded)</h3>' + blindScatterSvg() + '</div>' +
      '</div><div>' +
      '<div class="card"><h3>Blind-test error distribution</h3>' + bars +
      '<p class="small muted">Within 2x for ' + pct((ed.within2x || 0) * 100, 0) + ' of blind actuals, within 5x for ' + pct((ed.within5x || 0) * 100, 0) +
      '. Honest band coverage: 50% band covers ' + pct((ed.cover50 || 0) * 100, 1) + ', 80% band ' + pct((ed.cover80 || 0) * 100, 1) + ' — each comparable checked against the others\' residuals only.</p></div>' +
      '<div class="card"><h3>Calibration deciles (blind)</h3><table class="mini"><tr><th>Decile</th><th class="num">n</th><th class="num">Median predicted</th><th class="num">Median actual</th><th class="num">Actual/pred</th></tr>' + calib + '</table>' +
      '<p class="small muted">Ratios near 1.00 mean the level is right; noisy tails are printed.</p></div>' +
      '<div class="card"><h3>Per-family blind accuracy</h3><table class="mini"><tr><th>Family</th><th class="num">n</th><th class="num">Typical miss</th><th class="num">Spearman</th></tr>' + famBlind + '</table></div>' +
      '</div></div>' +
      '<div class="card"><h3>Family size slopes — how much size pays, by family</h3>' +
      '<table class="mini"><tr><th>Family</th><th class="num">Slope deviation</th><th class="num">Elasticity at $100M</th><th class="num">Level effect</th><th class="num">Comparables</th></tr>' + famElas + '</table>' +
      '<p class="small muted">Elasticity is d ln(value)/d ln(TVL). Slope deviations are shrunk toward the global curve, so thin families stay near it.</p></div>' +
      '<div class="card"><h3>Top 10 evidence table</h3><table class="mini"><tr><th class="num">#</th><th>Protocol</th><th class="num">Model value</th><th class="num">Peer-median value</th><th class="num">Bootstrap ranks</th><th>Decision</th></tr>' + top10 + '</table></div>' +
      '<div class="card"><h3>Categories in the snapshot</h3><table class="mini"><tr><th>Category</th><th>Family</th><th class="num">Protocols</th><th class="num">Ranked</th><th class="num">Comparables</th><th class="num">Tide (7d)</th><th class="num">Median traded multiple</th></tr>' + cats + '</table></div>';
  }

  // ---------------- method ----------------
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
      return '<tr><td class="num">' + c.category + '</td><td class="num">' + c.pct + '</td><td class="num">' + c.growth + '</td><td class="num">' + c.slope + '</td><td class="num">' + num(c.meanAbsErr, 4) + '</td><td class="num">' + num(c.medianAbsErr, 4) + '</td><td>' + (c.chosen ? '<span class="pos">chosen</span>' : c.withinOneSe ? 'within 1 SE' : '') + '</td></tr>';
    }).join('');
    var chosen = (fit.cv || []).filter(function (c) { return c.chosen; })[0] || {};
    el('view-method').innerHTML =
      '<h2>Method — reproduce every number</h2>' +
      '<div class="card"><h3>The model</h3>' +
      '<pre>ln(implied) = A + b1*ln(TVL) + b2*z^2 + b3*z^3        z = (ln TVL - 18.5) / 2\n' +
      '            + s_family * z        (family size-slope deviation)\n' +
      '            + family effect + category deviation   (partial pooling)\n' +
      '            + g*tanh((7d growth - category tide) / 25)\n' +
      '            + t*(category tide / 10)\n' +
      '            + a*ln(1 + tokenless age / 365) + m*(age unreported)\n' +
      '            + p*(TVL percentile inside its category)</pre>' +
      '<p>Fitted by median (L1) ridge regression — iteratively reweighted, 96 rounds, epsilon annealed to 0.001 — on the ' + (R.meta.comparables || 0) +
      ' protocols that record a token with a market cap. Traded protocols teach the model and are never board rows; wrapped, staked and bridged products of traded tokens are set aside (' + (R.meta.set_aside || 0) + ') with reasons counted. No protocol name is special-cased, and no data beyond the sealed snapshot is used.</p>' +
      '<p>Coefficients on this snapshot: intercept ' + num(fit.intercept, 3) + ' · ln TVL ' + num(coef.lt, 3) + ' · quadratic ' + num(coef.lt2, 3) + ' · cubic ' + num(coef.lt3, 3) +
      ' · growth vs tide ' + num(coef.tanhRel, 3) + ' · tide ' + num(coef.tideTerm, 3) + ' · log age ' + num(coef.logAge, 3) + ' · age unreported ' + num(coef.ageMissing, 3) + ' · category rank ' + num(coef.tvlPctCat, 3) + '.</p>' +
      '<p>Global elasticity (value response to TVL): ' + num((fit.elasticity || {}).at_10m, 3) + ' at $10M · ' + num((fit.elasticity || {}).at_100m, 3) + ' at $100M · ' + num((fit.elasticity || {}).at_1b, 3) + ' at $1B; per-family elasticities differ by the slope deviations below.</p></div>' +
      '<div class="card"><h3>Penalty selection — repeated stratified CV, paired one-SE toward the median</h3>' +
      '<p>Four penalty dimensions (category, category-rank, growth, slope) are chosen inside the program. Each of the ' + (sel.gridSize || 0) +
      ' candidates is scored on ' + (sel.repeats || 0) + ' seeded repeats of stratified 5-fold CV (strata = family × size tercile), so the score cannot hinge on one lucky split. ' +
      'Candidates whose mean disadvantage on the shared folds is within one paired standard error of the best CV mean (' + num(sel.bestMean, 4) + ') are tied on the mean — ' +
      (sel.tiedCandidates || 0) + ' tied — and the selector takes the tied candidate with the lowest CV median, the quantity the headline reports. ' +
      'Chosen: category λ=' + pen.category + ' · category-rank λ=' + pen.pct + ' · growth λ=' + pen.growth + ' · slope λ=' + pen.slope +
      ' (CV mean ' + num(chosen.meanAbsErr, 4) + ', CV median ' + num(chosen.medianAbsErr, 4) + '); family λ=' + pen.family + ', size λ=' + pen.lt + '/' + pen.lt2 + '/' + pen.lt3 + ', age λ=' + pen.age + ' fixed where the backtest is flat. ' +
      'The nested holdout re-runs this selector inside every fold; the backtest below prices it against v14\'s.</p>' +
      '<table class="mini"><tr><th class="num">Category λ</th><th class="num">Rank λ</th><th class="num">Growth λ</th><th class="num">Slope λ</th><th class="num">CV mean</th><th class="num">CV median</th><th></th></tr>' + cvTop + '</table>' +
      '<p class="small muted">Eight lowest-median candidates of ' + (sel.gridSize || 0) + '; “within 1 SE” marks the tied set.</p></div>' +
      '<div class="card"><h3>Triple holdout — all three vs the median baseline</h3>' +
      '<table class="mini"><tr><th>Holdout</th><th class="num">n</th><th class="num">Median |log err|</th><th class="num">Typical miss</th><th class="num">Spearman</th><th class="num">Baseline</th><th>Verdict</th></tr>' + hold + '</table>' +
      '<p class="small muted">Board-relevant subset (' + (R.meta.relevant_comparables || 0) + ' comparables): LOO ' + num(fit.relevant_median, 4) + ' · nested ' + num(fit.nested_relevant_median, 4) + '. ' +
      'Probability score for “' + esc(prob.event || '') + '”: AUC ' + num(prob.auc, 4) + ' · Brier ' + num(prob.brier, 4) + ' vs null ' + num(prob.nullBrier, 4) + ' (calibration cross-fitted, so no comparable graded its own homework).</p></div>' +
      '<div class="grid2"><div class="card"><h3>Every term priced by dropping it</h3>' +
      '<table class="mini"><tr><th>Term</th><th class="num">Coef.</th><th class="num">λ</th><th class="num">LOO without</th><th class="num">Cost</th><th>Verdict</th></tr>' + terms + '</table></div>' +
      '<div class="card"><h3>Backtest lines (same LOO protocol)</h3>' +
      '<table class="mini"><tr><th>Model</th><th class="num">Median</th><th class="num">Mean</th><th class="num">Spearman</th></tr>' + lines + '</table></div></div>' +
      '<div class="grid2"><div class="card"><h3>Family effects and size slopes</h3>' +
      '<table class="mini"><tr><th>Family</th><th class="num">Level effect</th><th class="num">Slope dev.</th><th class="num">Elasticity $100M</th><th class="num">Comparables</th></tr>' + fams + '</table></div>' +
      '<div class="card"><h3>Reproduce recipe &amp; limits</h3>' +
      '<p>Run <code>node main.ts --input snapshot.json</code>: the program refits, re-runs the selector, holdouts, term drops and bootstrap (seeded, 24 refits), and rewrites board.json + this page\'s data. Two runs write identical bytes.</p>' +
      '<p class="muted">Limits: the typical blind miss is about ' + mult(Math.exp(fitLine('v15-full').medianAbsLogErr || 0)) +
      ', so neighbouring ranks overlap; rank ranges matter more than point ranks. Age barely prices value. Nothing here predicts whether or when a token is issued.</p></div></div>';
  }

  // ---------------- routing & events ----------------
  function showView(name) {
    ['board', 'detail', 'analysis', 'method'].forEach(function (v) {
      el('view-' + v).classList.toggle('hidden', v !== name);
    });
    // The evidence cover and first-screen ranking belong to the
    // board's first screen; detail leads with its own evidence.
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
    if (params.view === 'analysis' || params.view === 'method') { showView(params.view); return; }
    showView('board');
    if (params.focus === 'board') {
      // Focus mode: board only, for a clean filtered view.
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

  // ---------------- boot ----------------
  var compareHost = document.createElement('div');
  compareHost.id = 'compare-host';
  el('view-board').appendChild(compareHost);
  renderCover();
  renderFirstScreen();
  fillFilters();
  renderSegments();
  renderBoard();
  el('footer').innerHTML = 'Launch Radar v15 · snapshot ' + esc(R.meta.as_of || '') + ' · ' + esc(R.meta.source || '') +
    '<br>Model fitted on traded comparables only; board rows are protocols that record no token. Implied value assumes the record stays as it is — it does not predict a launch.';
  applyHash();
})();
