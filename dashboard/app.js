// Launch Radar v22 dashboard. Renders window.RADAR (written by
// main.ts from the same board as board.json) with no network:
// evidence cover, sortable/filterable board, per-protocol detail,
// blind-test analysis and the method statement. Every number here
// comes from the data file; this file only formats and charts it.
(function () {
  'use strict';
  var R = window.RADAR || { meta: {}, fit: {}, rows: [], comparables: [], categories: [] };
  var rows = R.rows || [];
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var state = { view: 'board', segment: 'all', selected: R.worked_slug || (rows[0] && rows[0].slug) || '' };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    n = Number(n) || 0;
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) { return '$' + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function pct(n, d) { return n === null || n === undefined ? 'n/a' : (Number(n) * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function fx(n, d) { return n === null || n === undefined ? 'n/a' : Number(n).toFixed(d === undefined ? 2 : d) + 'x'; }
  function chg(n) {
    if (n === null || n === undefined) return '<span class="psub">unreported</span>';
    var v = Number(n);
    return '<span class="' + (v >= 0 ? 'pos' : 'neg') + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function line(id) {
    var ls = (R.fit && R.fit.backtest) || [];
    for (var i = 0; i < ls.length; i++) if (ls[i].id === id) return ls[i];
    return null;
  }
  function holdout(id) {
    var hs = (R.fit && R.fit.holdouts) || [];
    for (var i = 0; i < hs.length; i++) if (hs[i].id === id) return hs[i];
    return null;
  }
  function chip(decision) {
    var cls = decision === 'Farm now' ? 'farm' : decision === 'Verify first' ? 'verify' : decision === 'Watch' ? 'watchc' : 'monitor';
    return '<span class="chip ' + cls + '">' + esc(decision) + '</span>';
  }
  function peerClass(dev) {
    if (dev >= 0.5 && dev <= 2) return 'peer-ok';
    if (dev > 2.5 || dev < 0.4) return 'peer-bad';
    return 'peer-warn';
  }
  function peerText(r) {
    var d = r.peer ? r.peer.deviation : 1;
    var t = d >= 0.5 && d <= 2 ? 'agrees' : d > 2.5 || d < 0.4 ? 'disagrees' : 'loose';
    return '<span class="' + peerClass(d) + '">' + fx(d) + ' ' + t + '</span>';
  }

  // ---------------- evidence cover ----------------
  function renderCover() {
    var m = R.meta || {};
    var fit = R.fit || {};
    var full = line('full');
    var nested = line('nested');
    var five = holdout('fivefold');
    var raw = line('raw');
    var notide = line('notide');
    var peerB = line('peer-median');
    var glob = line('global-ratio');
    var prob = fit.probability || {};
    var ed = fit.error_dist || {};
    var recal = fit.recal;
    var top10 = rows.slice(0, 10);
    var farmNow = rows.filter(function (r) { return r.decision === 'Farm now'; }).slice(0, 4);
    var h = '';
    h += '<div class="cover"><h2>Evidence first: does this radar price blind?</h2>';
    h += '<p class="lede">The model is fitted on the ' + esc(m.comparables) + ' protocols whose tokens already trade, then tested blind on them: each traded protocol is priced by a model that never saw it. ' +
      'Leave-one-out median error <strong>' + esc(full ? full.medianAbsLogErr : 'n/a') + '</strong> (typical miss x' + esc(full ? Math.exp(full.medianAbsLogErr).toFixed(2) : 'n/a') + ') against the global-ratio baseline ' + esc(glob ? glob.medianAbsLogErr : 'n/a') +
      ' and the seven-peer median ' + esc(peerB ? peerB.medianAbsLogErr : 'n/a') + '. The board then ranks ' + esc(m.rows) + ' pre-token protocols (watchlist ' + esc(m.watchlist_covered) + '/' + esc(m.watchlist_total) + ' covered) by implied value, each cross-checked against its seven nearest traded peers.</p>';
    h += '<div class="stats">';
    h += stat('Leave-one-out', full ? full.medianAbsLogErr : 'n/a', 'median |log err| · x' + (full ? Math.exp(full.medianAbsLogErr).toFixed(2) : 'n/a'), true);
    h += stat('Nested check', nested ? nested.medianAbsLogErr : 'n/a', 'selector re-run per fold', false);
    h += stat('5-fold', five ? five.medianAbsLogErr : 'n/a', 'blocks of 25-26 held out', false);
    h += stat('AUC / Brier', (prob.auc !== undefined ? prob.auc : 'n/a') + ' / ' + (prob.brier !== undefined ? prob.brier : 'n/a'), 'multiple above 1x · null ' + (prob.nullBrier !== undefined ? prob.nullBrier : 'n/a'), true);
    h += stat('Band coverage', pct(ed.famCover50, 1) + ' / ' + pct(ed.famCover80, 1), 'honest 50% / 80% bands', false);
    h += stat('Spearman', full ? full.spearman : 'n/a', 'blind rank correlation', false);
    h += '</div>';
    h += '<p class="note"><strong>What v22 does.</strong> Eleven-term median model (cubic size curve, growth vs category tide with tide level and interaction, tokenless age, category rank, size deviation, family slopes, joint pooling) with median recalibration fitted only on cross-fitted blind residuals' +
      (recal ? ' (a ' + esc(recal.a) + ', b ' + esc(recal.b) + ' about ' + esc(recal.center) + '; without it: ' + esc(raw ? raw.medianAbsLogErr : 'n/a') + ')' : '') +
      '. Dropping the tide terms (the 9-term variant) costs ' + esc(notide && raw ? (notide.medianAbsLogErr - raw.medianAbsLogErr).toFixed(4) : 'n/a') + ' of blind error, so they stay. Every row adds the evidence layer: 7-peer check with fake-trade peers filtered, TVL-path scenarios, four invalidation triggers, risk flags, readiness tiers and a dated farm checklist. Full blind-test comparison, calibration and LOO pricing are in Analysis; the formula and selector are in Method.</p>';
    h += '<div class="cover-grid"><div><h3>Top 10 by implied value</h3><table class="mini"><thead><tr><th class="num">#</th><th>Protocol</th><th>Decision</th><th class="num">Value</th><th class="num">Peer</th></tr></thead><tbody>';
    top10.forEach(function (r) {
      h += '<tr><td class="num">' + r.rank + '</td><td><strong>' + esc(r.name) + '</strong> <span class="psub">' + esc(r.family) + '</span></td><td>' + chip(r.decision) + '</td><td class="num">' + money(r.implied_value_usd) + '</td><td class="num">' + peerText(r) + '</td></tr>';
    });
    h += '</tbody></table></div><div><h3>Farm now — evidence and price agree</h3><div class="farm-cards">';
    if (farmNow.length === 0) h += '<p class="note">No row currently clears the Farm-now bar (top-30 value, readiness 55+, peers agreeing, no high risk flag).</p>';
    farmNow.forEach(function (r) {
      h += '<button type="button" class="fcard" data-open="' + esc(r.slug) + '"><span class="fn">#' + r.rank + ' ' + esc(r.name) + '</span> · <span class="fv">' + money(r.implied_value_usd) + '</span><div class="fm">' + esc(r.family) + ' · TVL ' + money(r.tvl_usd) + ' · readiness ' + esc(r.readiness ? r.readiness.score : 'n/a') + '/100 · peers ' + fx(r.peer ? r.peer.deviation : 1) + ' · farm ' + money(r.farm ? r.farm.total_usd : 0) + ' over 6 weeks</div></button>';
    });
    h += '</div><p class="note">Verify-first rows rank high on value but carry risk flags or a peer disagreement above 2.5x — the board flags them instead of silently trusting the price. Use the Decision filter to see them.</p></div></div>';
    h += '</div>';
    $('evidence-cover').innerHTML = h;
    bindOpeners($('evidence-cover'));
  }
  function stat(k, v, s, good) {
    return '<div class="stat' + (good ? ' good' : '') + '"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
  }
  function bindOpeners(root) {
    if (!root) return;
    var els = root.querySelectorAll('[data-open]');
    for (var i = 0; i < els.length; i++) {
      els[i].addEventListener('click', function () { openDetail(this.getAttribute('data-open')); });
    }
  }

  // ---------------- board ----------------
  function fillFilters() {
    function fill(id, vals) {
      var el = $(id);
      var seen = {};
      vals.forEach(function (v) {
        if (!v || seen[v]) return;
        seen[v] = 1;
        var o = document.createElement('option');
        o.value = v; o.textContent = v;
        el.appendChild(o);
      });
    }
    fill('f-family', rows.map(function (r) { return r.family; }).sort());
    fill('f-category', rows.map(function (r) { return r.category; }).sort());
    var chains = [];
    rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chains.push(c); }); });
    fill('f-chain', chains.sort());
  }
  function segments() {
    var defs = [
      ['all', 'All rows', rows.length],
      ['watchlist', 'Watchlist', rows.filter(function (r) { return r.watchlist; }).length],
      ['farm', 'Farm now', rows.filter(function (r) { return r.decision === 'Farm now'; }).length],
      ['verify', 'Verify first', rows.filter(function (r) { return r.decision === 'Verify first'; }).length],
      ['top40', 'Top 40', Math.min(40, rows.length)],
      ['early', 'Below $50M floor', rows.filter(function (r) { return r.tvl_usd < (R.meta ? R.meta.floor_usd : 50000000); }).length]
    ];
    var h = '';
    defs.forEach(function (d) {
      h += '<button type="button" class="seg' + (state.segment === d[0] ? ' active' : '') + '" data-seg="' + d[0] + '">' + esc(d[1]) + ' <span class="n">' + d[2] + '</span></button>';
    });
    $('segments').innerHTML = h;
    var els = $('segments').querySelectorAll('[data-seg]');
    for (var i = 0; i < els.length; i++) {
      els[i].addEventListener('click', function () {
        state.segment = this.getAttribute('data-seg');
        segments(); renderBoard();
      });
    }
  }
  function filteredRows() {
    var q = ($('f-search').value || '').trim().toLowerCase();
    var fam = $('f-family').value;
    var cat = $('f-category').value;
    var chain = $('f-chain').value;
    var dec = $('f-decision').value;
    var out = rows.filter(function (r) {
      if (state.segment === 'watchlist' && !r.watchlist) return false;
      if (state.segment === 'farm' && r.decision !== 'Farm now') return false;
      if (state.segment === 'verify' && r.decision !== 'Verify first') return false;
      if (state.segment === 'top40' && r.rank > 40) return false;
      if (state.segment === 'early' && !(r.tvl_usd < (R.meta ? R.meta.floor_usd : 50000000))) return false;
      if (fam && r.family !== fam) return false;
      if (cat && r.category !== cat) return false;
      if (chain && (r.chains || []).indexOf(chain) < 0) return false;
      if (dec && r.decision !== dec) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var sort = $('f-sort').value;
    var key = function (r) {
      switch (sort) {
        case 'value': return -r.implied_value_usd;
        case 'tvl': return -r.tvl_usd;
        case 'multiple': return -r.multiple;
        case 'readiness': return -(r.readiness ? r.readiness.score : 0);
        case 'peer': return Math.abs(Math.log(Math.max(r.peer ? r.peer.deviation : 1, 1e-9)));
        case 'farmcost': return r.farm ? r.farm.total_usd : 0;
        case 'bandwidth': return r.band_hi_usd / Math.max(1, r.band_lo_usd);
        default: return r.rank;
      }
    };
    out.sort(function (a, b) { return key(a) - key(b) || a.rank - b.rank; });
    return out;
  }
  function renderBoard() {
    var list = filteredRows();
    var m = R.meta || {};
    $('board-meta').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' ranked pre-token protocols · watchlist ' + (m.watchlist_covered || 0) + '/' + (m.watchlist_total || 0) + ' covered · total implied value ' + money(m.implied_total_usd || 0) + ' · snapshot ' + (m.as_of || '') + ' · sorted by ' + $('f-sort').options[$('f-sort').selectedIndex].text;
    var h = '';
    list.forEach(function (r) {
      var ready = r.readiness ? r.readiness.score : 0;
      h += '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === state.selected ? ' class="selected"' : '') + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span> <span class="grade ' + esc(r.grade) + '">' + esc(r.grade) + '</span>' + (r.watchlist ? ' <span class="watch">watchlist</span>' : '') + '<div class="psub">' + esc(r.category) + ' · ' + esc(r.family) + ' · ' + esc((r.chains || []).join(', ')) + '</div></td>' +
        '<td>' + chip(r.decision) + '</td>' +
        '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong><div class="psub">80%: ' + money(r.band_lo_usd) + '–' + money(r.band_hi_usd) + '</div></td>' +
        '<td class="num">' + fx(r.multiple) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + chg(r.change_7d) + '<div class="psub">tide ' + (Number(r.tide) >= 0 ? '+' : '') + Number(r.tide).toFixed(1) + '%</div></td>' +
        '<td><div class="bar" role="img" aria-label="readiness ' + ready + ' of 100"><i style="width:' + ready + '%"></i></div><span class="psub">' + ready + '/100 ' + esc(r.readiness ? r.readiness.band : '') + '</span></td>' +
        '<td>' + peerText(r) + '<div class="psub">peers ' + money(r.peer ? r.peer.value_usd : 0) + '</div></td>' +
        '<td>#' + r.boot_rank_lo + '–' + r.boot_rank_hi + '<div class="psub">full range #' + r.rank_lo + '–' + r.rank_hi + '</div></td>' +
        '<td class="num">' + money(r.farm ? r.farm.total_usd : 0) + '<div class="psub">' + (r.farm ? r.farm.weeks : 6) + ' wks · ' + (r.farm ? r.farm.minutes_per_week : 30) + ' min/wk</div></td></tr>';
    });
    if (list.length === 0) h = '<tr><td colspan="11">No protocols match these filters. Clear the search or pick another segment.</td></tr>';
    $('board-body').innerHTML = h;
    var trs = $('board-body').querySelectorAll('tr[data-slug]');
    for (var i = 0; i < trs.length; i++) {
      trs[i].addEventListener('click', function () { openDetail(this.getAttribute('data-slug')); });
    }
  }

  // ---------------- detail ----------------
  function openDetail(slug) {
    var r = bySlug[slug];
    if (!r) return;
    state.selected = slug;
    renderDetail(r);
    showView('detail');
    try { history.replaceState(null, '', '#detail/' + slug); } catch (e) { /* file context */ }
    window.scrollTo(0, 0);
  }
  function waterfallHtml(r) {
    var maxLog = 0.0001;
    r.waterfall.forEach(function (w, i) {
      if (i === 0) return;
      maxLog = Math.max(maxLog, Math.abs(Math.log(Math.max(w.factor, 1e-9))));
    });
    var h = '';
    r.waterfall.forEach(function (w, i) {
      var lg = i === 0 ? 0 : Math.log(Math.max(w.factor, 1e-9));
      var width = i === 0 ? 100 : Math.min(100, Math.abs(lg) / maxLog * 100);
      var cls = i === 0 ? 'base' : lg >= 0 ? 'up' : 'dn';
      var left = i === 0 ? 0 : lg >= 0 ? 50 : 50 - width / 2;
      h += '<div class="wf-row"><span>' + esc(w.label) + '</span><span class="wf-bar"><i class="' + cls + '" style="left:' + left + '%;width:' + (i === 0 ? 100 : width / 2) + '%"></i></span><span class="num">' + (i === 0 ? money(w.factor) : fx(w.factor)) + '</span></div>';
    });
    return h;
  }
  function renderDetail(r) {
    var scen = {};
    (r.scenarios || []).forEach(function (s) { scen[s.id] = s; });
    var h = '';
    h += '<div class="detail-head"><div><button type="button" class="backbtn" id="back-board">Back to board</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + ' ' + chip(r.decision) + ' <span class="grade ' + esc(r.grade) + '">' + esc(r.grade) + '</span></h2>' +
      '<p class="note">' + esc(r.category) + ' · ' + esc(r.family) + ' · ' + esc((r.chains || []).join(', ')) + (r.watchlist ? ' · <span class="watch">watchlist</span>' : '') + ' · records no token in the snapshot (DefiLlama record, not proof none exists)</p>' +
      '<p class="note"><strong>Decision:</strong> ' + esc(r.decision_why) + '</p></div>' +
      '<div class="stat good" style="min-width:220px"><div class="k">Implied value</div><div class="v">' + money(r.implied_value_usd) + '</div><div class="s">' + fx(r.multiple) + ' TVL · elasticity ' + esc(r.elasticity) + '</div></div></div>';
    h += '<div class="scen">';
    ['bear', 'base', 'bull'].forEach(function (id) {
      var s = scen[id];
      if (!s) return;
      h += '<div class="sc' + (id === 'base' ? ' base' : '') + '"><div class="sl">' + esc(s.label) + ' scenario</div><div class="sv">' + money(s.value_usd) + '</div><div class="sr">rank #' + s.rank + '</div><div class="sa">' + esc(s.assumption) + '</div></div>';
    });
    h += '</div>';
    h += '<div class="cols"><div class="card"><h3>Price: model, band and peers</h3><dl class="kv">' +
      '<dt>Implied value</dt><dd><strong>' + moneyFull(r.implied_value_usd) + '</strong> (' + fx(r.multiple) + ' TVL)</dd>' +
      '<dt>80% band</dt><dd>' + money(r.band_lo_usd) + ' – ' + money(r.band_hi_usd) + ' (family band, n=' + esc(r.band_n) + ')</dd>' +
      '<dt>50% band</dt><dd>' + money(r.band50_lo_usd) + ' – ' + money(r.band50_hi_usd) + ' (ratio ' + fx(r.band_ratio) + ')</dd>' +
      '<dt>TVL / 7d</dt><dd>' + moneyFull(r.tvl_usd) + ' · ' + (r.change_7d === null ? '7d unreported' : (Number(r.change_7d) >= 0 ? '+' : '') + Number(r.change_7d).toFixed(1) + '%') + ' · tide ' + (Number(r.tide) >= 0 ? '+' : '') + Number(r.tide).toFixed(1) + '% · vs tide ' + (r.rel_growth === null ? 'n/a' : (Number(r.rel_growth) >= 0 ? '+' : '') + Number(r.rel_growth).toFixed(1) + ' pts') + '</dd>' +
      '<dt>Tokenless age</dt><dd>' + (r.age_days === null ? 'unreported' : r.age_days + ' days (listed ' + esc(r.listed_at) + ')') + ' · category rank ' + pct(r.tvl_pct_cat, 0) + '</dd>' +
      '<dt>Rank ranges</dt><dd>bootstrap #' + r.boot_rank_lo + '–' + r.boot_rank_hi + ' · scenarios/bands #' + r.rank_lo + '–' + r.rank_hi + '</dd>' +
      '<dt>Sensitivity ±10</dt><dd>' + sensText(r) + '</dd></dl>' +
      '<h4>Seven-peer cross-check (fake trades filtered)</h4><p class="note">Peer-median price <strong>' + money(r.peer ? r.peer.value_usd : 0) + '</strong> at ' + fx(r.peer ? r.peer.multiple : 0) + ' TVL; model/peer deviation ' + peerText(r) + '. Peers trading below 0.005x or above 200x TVL are excluded as dead listings or artifacts. Blind miss is how far the model missed that peer when it was held out.</p>' +
      '<table class="mini"><thead><tr><th>Peer</th><th class="num">Multiple</th><th class="num">TVL</th><th class="num">Blind miss</th></tr></thead><tbody>';
    (r.peer && r.peer.peers ? r.peer.peers : []).forEach(function (p) {
      h += '<tr><td><strong>' + esc(p.name) + '</strong><div class="psub">distance ' + esc(p.distance) + '</div></td><td class="num">' + fx(p.multiple) + '</td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + (p.blind_miss_x === null ? 'n/a' : fx(p.blind_miss_x)) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="card"><h3>Why this value: waterfall</h3><p class="note">Each factor multiplies the running value; the product reproduces the implied value (rounding aside). Bars are log-scaled around 1.0x.</p>' + waterfallHtml(r) +
      '<h4>Biggest lifts / drags</h4><p class="note">' +
      (r.why_up.length ? 'Lifts: ' + r.why_up.map(function (w) { return esc(w.label) + ' ' + fx(w.factor); }).join(' · ') + '. ' : 'No material lifts. ') +
      (r.why_down.length ? 'Drags: ' + r.why_down.map(function (w) { return esc(w.label) + ' ' + fx(w.factor); }).join(' · ') + '.' : 'No material drags.') + '</p>' +
      '<h4>Readiness ' + esc(r.readiness ? r.readiness.score : 'n/a') + '/100 (' + esc(r.readiness ? r.readiness.band : '') + ')</h4><p class="note">Ripeness for a launch, separate from value. It does not predict whether or when a token comes.</p><div class="ready-parts">' +
      rp('Age', r.readiness && r.readiness.parts.age) + rp('Scale', r.readiness && r.readiness.parts.scale) + rp('Momentum', r.readiness && r.readiness.parts.momentum) + rp('Token norm', r.readiness && r.readiness.parts.tokenization) + rp('Breadth', r.readiness && r.readiness.parts.breadth) +
      '</div><h4>Risk flags (score ' + esc(r.risk_score) + ')</h4>' + flagsHtml(r) + '</div></div>';
    h += '<div class="cols"><div class="card"><h3>Invalidation triggers — when this claim breaks</h3>';
    (r.triggers || []).forEach(function (t) {
      h += '<div class="trig"><span class="tl">' + esc(t.label) + ':</span> ' + esc(t.level) + '<p>Distance: ' + esc(t.distance) + '</p><p>Action: ' + esc(t.action) + '</p></div>';
    });
    h += '<h4>Dated verification (off-snapshot risks live here)</h4><table class="check"><thead><tr><th>Date</th><th>Check</th></tr></thead><tbody>';
    (r.verify_items || []).forEach(function (v) { h += '<tr><td>' + esc(v.date) + '</td><td>' + esc(v.task) + '</td></tr>'; });
    h += '</tbody></table></div>';
    h += '<div class="card"><h3>Farm plan — 6 steps, costed</h3><dl class="kv">' +
      '<dt>Capital tier</dt><dd>' + money(r.farm ? r.farm.capital_usd : 0) + ' + ' + money(r.farm ? r.farm.gas_usd : 0) + ' gas = <strong>' + money(r.farm ? r.farm.total_usd : 0) + '</strong></dd>' +
      '<dt>Chain / gas</dt><dd>' + esc(r.farm ? r.farm.primary_chain : '') + ' · ' + esc(r.farm ? r.farm.gas_note : '') + '</dd>' +
      '<dt>Time</dt><dd>' + esc(r.farm ? r.farm.minutes_per_week : 30) + ' min/week · ' + esc(r.farm ? r.farm.tx_count : 26) + ' tx over ' + esc(r.farm ? r.farm.weeks : 6) + ' weeks · gate ' + esc(r.farm ? r.farm.gate_date : '') + '</dd></dl>' +
      '<ol class="steps">';
    (r.farm_steps || []).forEach(function (s) { h += '<li>' + esc(s) + '</li>'; });
    h += '</ol><h4>Dated farm checklist</h4><table class="check"><thead><tr><th>Date</th><th>Action</th><th class="num">Min</th></tr></thead><tbody>';
    (r.checklist || []).forEach(function (c) { h += '<tr><td>' + esc(c.date) + '</td><td>' + esc(c.label) + '</td><td class="num">' + esc(c.minutes) + '</td></tr>'; });
    h += '</tbody></table></div></div>';
    $('view-detail').innerHTML = h;
    $('back-board').addEventListener('click', function () { showView('board'); try { history.replaceState(null, '', '#board'); } catch (e) {} });
  }
  function rp(k, v) { return '<div class="rp"><div class="rk">' + esc(k) + '</div><div class="rv">' + pct(v, 0) + '</div></div>'; }
  function flagsHtml(r) {
    if (!r.risk_flags || r.risk_flags.length === 0) return '<p class="note">No snapshot-visible risk flags. Off-snapshot risks (holders, contracts, wash volume) are still checked on the dated verification list.</p>';
    var h = '';
    r.risk_flags.forEach(function (f) { h += '<div class="flag"><span class="fl">' + esc(f.label) + '</span> <span class="psub">weight ' + esc(f.weight) + '</span><p>' + esc(f.detail) + '</p></div>'; });
    return h;
  }
  function sensText(r) {
    var s = r.sensitivity || {};
    var parts = [];
    if (s.up_tvl_pct !== null && s.up_tvl_pct !== undefined) parts.push('TVL +' + Number(s.up_tvl_pct).toFixed(1) + '% gains 10 ranks');
    if (s.down_tvl_pct !== null && s.down_tvl_pct !== undefined) parts.push('TVL −' + Number(s.down_tvl_pct).toFixed(1) + '% loses 10');
    if (s.up_growth_pp !== null && s.up_growth_pp !== undefined) parts.push('7d change ' + (Number(s.up_growth_pp) >= 0 ? '+' : '') + Number(s.up_growth_pp).toFixed(1) + ' pts gains 10 (growth prices mean-reverting: a cooling can gain)');
    return parts.length ? parts.join(' · ') : 'No ±10 move inside the searched range';
  }

  // ---------------- analysis charts ----------------
  function svgBars(items, w, hgt, color) {
    // items: {label, value, highlight}
    var max = 0.0001;
    items.forEach(function (it) { max = Math.max(max, it.value); });
    var bw = w / Math.max(1, items.length);
    var s = '<svg class="chart" viewBox="0 0 ' + w + ' ' + hgt + '" role="img">';
    items.forEach(function (it, i) {
      var bh = (it.value / max) * (hgt - 34);
      var x = i * bw + 3;
      var y = hgt - 18 - bh;
      s += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(2, bw - 6).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + (it.highlight ? '#2dd4bf' : color) + '"><title>' + esc(it.label) + ': ' + esc(it.value) + '</title></rect>';
      s += '<text x="' + (x + (bw - 6) / 2).toFixed(1) + '" y="' + (hgt - 4) + '" font-size="9" fill="#9db1cf" text-anchor="middle">' + esc(it.short || '') + '</text>';
      s += '<text x="' + (x + (bw - 6) / 2).toFixed(1) + '" y="' + Math.max(10, y - 3).toFixed(1) + '" font-size="9" fill="#e8eef7" text-anchor="middle">' + esc(it.value) + '</text>';
    });
    s += '</svg>';
    return s;
  }
  function svgScatter() {
    var comps = R.comparables || [];
    var W = 640, H = 380, pad = 44;
    var pts = comps.filter(function (c) { return c.mcap_usd > 0 && c.loo_pred_usd > 0; }).map(function (c) {
      return { x: Math.log(c.loo_pred_usd), y: Math.log(c.mcap_usd), c: c };
    });
    if (pts.length === 0) return '<p class="note">No comparable pricing points.</p>';
    var lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) { lo = Math.min(lo, p.x, p.y); hi = Math.max(hi, p.x, p.y); });
    lo -= 0.3; hi += 0.3;
    function X(v) { return pad + (v - lo) / (hi - lo) * (W - pad - 12); }
    function Y(v) { return H - pad - (v - lo) / (hi - lo) * (H - pad - 12); }
    var s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img">';
    s += '<line x1="' + X(lo) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi) + '" stroke="#2dd4bf" stroke-width="1.5"/>';
    s += '<line x1="' + X(lo) + '" y1="' + Y(lo + Math.log(2)) + '" x2="' + X(hi - Math.log(2)) + '" y2="' + Y(hi) + '" stroke="#22345a" stroke-dasharray="4 4"/>';
    s += '<line x1="' + X(lo + Math.log(2)) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi - Math.log(2)) + '" stroke="#22345a" stroke-dasharray="4 4"/>';
    pts.forEach(function (p) {
      var col = p.c.miss_x <= 2 ? '#34d399' : p.c.miss_x <= 5 ? '#fbbf24' : '#fb7185';
      s += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="3.2" fill="' + col + '" fill-opacity="0.85"><title>' + esc(p.c.name) + ': actual ' + money(p.c.mcap_usd) + ', blind ' + money(p.c.loo_pred_usd) + ' (x' + esc(p.c.miss_x) + ')</title></circle>';
    });
    s += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" font-size="11" fill="#9db1cf" text-anchor="middle">Blind predicted value (log) →</text>';
    s += '<text x="12" y="' + (H / 2) + '" font-size="11" fill="#9db1cf" text-anchor="middle" transform="rotate(-90 12 ' + (H / 2) + ')">Actual traded mcap (log) →</text>';
    s += '<text x="' + (W - 10) + '" y="16" font-size="10" fill="#2dd4bf" text-anchor="end">perfect pricing</text>';
    s += '</svg><div class="legend"><span><b style="color:#34d399">●</b> within x2</span><span><b style="color:#fbbf24">●</b> x2–x5</span><span><b style="color:#fb7185">●</b> beyond x5</span><span>dashed: x2 corridor</span></div>';
    return s;
  }
  function svgCalibration() {
    var bins = (R.fit && R.fit.calibration) || [];
    if (bins.length === 0) return '<p class="note">No calibration bins.</p>';
    var W = 640, H = 320, pad = 44;
    var pts = bins.map(function (b) { return { x: Math.log(Math.max(1, b.medianPredicted)), y: Math.log(Math.max(1, b.medianActual)), b: b }; });
    var lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) { lo = Math.min(lo, p.x, p.y); hi = Math.max(hi, p.x, p.y); });
    lo -= 0.4; hi += 0.4;
    function X(v) { return pad + (v - lo) / (hi - lo) * (W - pad - 12); }
    function Y(v) { return H - pad - (v - lo) / (hi - lo) * (H - pad - 12); }
    var s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img">';
    s += '<line x1="' + X(lo) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi) + '" stroke="#2dd4bf" stroke-width="1.5"/>';
    var path = '';
    pts.forEach(function (p, i) { path += (i === 0 ? 'M' : 'L') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1) + ' '; });
    s += '<path d="' + path + '" fill="none" stroke="#60a5fa" stroke-width="2"/>';
    pts.forEach(function (p) {
      s += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="4" fill="#60a5fa"><title>Decile ' + p.b.bin + ' (n=' + p.b.n + '): predicted ' + money(p.b.medianPredicted) + ', actual ' + money(p.b.medianActual) + ', ratio ' + esc(p.b.ratio) + '</title></circle>';
      s += '<text x="' + X(p.x).toFixed(1) + '" y="' + (Y(p.y) - 8).toFixed(1) + '" font-size="9" fill="#9db1cf" text-anchor="middle">' + p.b.bin + '</text>';
    });
    s += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" font-size="11" fill="#9db1cf" text-anchor="middle">Median blind prediction per decile (log) →</text>';
    s += '<text x="12" y="' + (H / 2) + '" font-size="11" fill="#9db1cf" text-anchor="middle" transform="rotate(-90 12 ' + (H / 2) + ')">Median actual (log) →</text>';
    s += '</svg>';
    return s;
  }
  function renderAnalysis() {
    var fit = R.fit || {};
    var ed = fit.error_dist || {};
    var prob = fit.probability || {};
    var h = '<div class="card"><h3>Blind-test comparison — median |log error| (lower is better)</h3>' +
      '<p class="note">Every line prices the same ' + esc(R.meta ? R.meta.comparables : '') + ' traded comparables blind. This entry (teal) must beat the peer-median, category-multiple and global-ratio baselines to earn its complexity — and each ablation prices one ingredient by removing it.</p>';
    var items = (fit.backtest || []).map(function (l) {
      return { label: l.label, short: l.id, value: l.medianAbsLogErr, highlight: l.id === 'full' };
    });
    h += svgBars(items, 900, 228, '#3b5b8f');
    h += '<table class="mini"><thead><tr><th>Model</th><th class="num">Median</th><th class="num">Mean</th><th class="num">Spearman</th><th class="num">Typical miss</th></tr></thead><tbody>';
    (fit.backtest || []).forEach(function (l) {
      h += '<tr' + (l.id === 'full' ? ' style="color:#2dd4bf"' : '') + '><td>' + esc(l.label) + '</td><td class="num">' + esc(l.medianAbsLogErr) + '</td><td class="num">' + esc(l.meanAbsLogErr) + '</td><td class="num">' + esc(l.spearman) + '</td><td class="num">x' + Math.exp(l.medianAbsLogErr).toFixed(2) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="grid2" style="margin-top:16px"><div class="card"><h3>Calibration — blind deciles</h3><p class="note">Comparables grouped by blind prediction; each point is the decile median actual vs predicted. Points on the teal line price at the right level; the middle deciles swing most and are printed as-is.</p>' + svgCalibration() +
      '<table class="mini"><thead><tr><th class="num">Decile</th><th class="num">n</th><th class="num">Predicted</th><th class="num">Actual</th><th class="num">Ratio</th></tr></thead><tbody>';
    (fit.calibration || []).forEach(function (b) {
      h += '<tr><td class="num">' + b.bin + '</td><td class="num">' + b.n + '</td><td class="num">' + money(b.medianPredicted) + '</td><td class="num">' + money(b.medianActual) + '</td><td class="num">' + fx(b.ratio) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="card"><h3>Scatter — every blind price</h3><p class="note">Leave-one-out pricing of all traded comparables: ' + pct(ed.within2x, 1) + ' within x2, ' + pct(ed.within5x, 1) + ' within x5. Error percentiles p25 ' + esc(ed.p25) + ' · p50 ' + esc(ed.p50) + ' · p75 ' + esc(ed.p75) + ' · p90 ' + esc(ed.p90) + ' (log units).</p>' + svgScatter() +
      '<h4>Error distribution</h4>' + svgBars((ed.bins || []).map(function (b) { return { label: b.label, short: b.label.replace('within ', '≤'), value: b.n, highlight: false }; }), 640, 200, '#3b5b8f') +
      '<p class="note">Probability score for “' + esc(prob.event || 'multiple above 1x') + '”: AUC <strong>' + esc(prob.auc) + '</strong>, Brier <strong>' + esc(prob.brier) + '</strong> vs null ' + esc(prob.nullBrier) + ' (skill ' + esc(prob.brierSkill) + ', base rate ' + pct(prob.baseRate, 1) + ', n=' + esc(prob.n) + '). Platt calibration is cross-fitted, so no comparable calibrates itself.</p></div></div>';
    h += '<div class="grid2" style="margin-top:16px"><div class="card"><h3>Honest band coverage by family</h3><p class="note">Each comparable checked against bands built from the others only. Shipped family bands cover ' + pct(ed.famCover50, 1) + ' at the 50% label and ' + pct(ed.famCover80, 1) + ' at 80% (global band alone: ' + pct(ed.cover50, 1) + ' / ' + pct(ed.cover80, 1) + ').</p>' +
      svgBars((ed.famCoverByFamily || []).map(function (f) { return { label: f.family + ' 80% coverage', short: f.family.split(' ')[0], value: Math.round(f.cover80 * 100), highlight: false }; }), 640, 220, '#2563eb') +
      '<table class="mini"><thead><tr><th>Family</th><th class="num">n</th><th class="num">Blind miss</th><th class="num">Spearman</th><th class="num">Cover 50/80</th></tr></thead><tbody>';
    var covMap = {};
    (ed.famCoverByFamily || []).forEach(function (f) { covMap[f.family] = f; });
    (fit.family_blind || []).forEach(function (f) {
      var c = covMap[f.family] || {};
      h += '<tr><td>' + esc(f.family) + '</td><td class="num">' + f.n + '</td><td class="num">x' + esc(f.typicalMultiple) + '</td><td class="num">' + esc(f.spearman) + '</td><td class="num">' + pct(c.cover50, 0) + ' / ' + pct(c.cover80, 0) + '</td></tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="card"><h3>Term evidence — what each ingredient earns</h3><p class="note">Cost = blind median error rise when the term is dropped (recalibration priced against the recalibrated headline, the rest against the raw headline). Negative costs are flagged, not hidden: age is kept because the value model must use tokenless age, and its price is printed.</p>' +
      '<table class="mini"><thead><tr><th>Term</th><th class="num">Coef</th><th class="num">λ</th><th class="num">Without</th><th class="num">Cost</th><th>Verdict</th></tr></thead><tbody>';
    (fit.term_evidence || []).forEach(function (t) {
      h += '<tr><td>' + esc(t.label) + '</td><td class="num">' + (t.coef === null ? '—' : esc(t.coef)) + '</td><td class="num">' + esc(t.penalty) + '</td><td class="num">' + esc(t.looWithout) + '</td><td class="num">' + (Number(t.cost) >= 0 ? '+' : '') + esc(t.cost) + '</td><td>' + esc(t.verdict) + '</td></tr>';
    });
    h += '</tbody></table><h4>Holdouts</h4><table class="mini"><thead><tr><th>Holdout</th><th class="num">Median</th><th class="num">Typical</th><th>Note</th></tr></thead><tbody>';
    (fit.holdouts || []).forEach(function (ho) {
      h += '<tr><td>' + esc(ho.label) + '</td><td class="num">' + esc(ho.medianAbsLogErr) + '</td><td class="num">x' + esc(ho.typicalMultiple) + '</td><td>' + esc(ho.note) + '</td></tr>';
    });
    h += '</tbody></table><p class="note">Relevant subset (comparables passing the product rule, n=' + esc(R.meta ? R.meta.relevant_comparables : '') + '): median ' + esc(fit.relevant_median) + ', nested-relevant ' + esc(fit.nested_relevant_median) + '.</p></div></div>';
    var comps = (R.comparables || []).slice().sort(function (a, b) { return b.blind_err - a.blind_err; });
    h += '<div class="card" style="margin-top:16px"><h3>LOO pricing — worst blind misses first</h3><p class="note">The full leave-one-out pricing table behind the scatter. Large misses concentrate where traded multiples are extreme; the board bands widen for those families instead of pretending precision.</p>' +
      '<table class="mini"><thead><tr><th>Comparable</th><th>Family</th><th class="num">TVL</th><th class="num">Actual mcap</th><th class="num">Blind price</th><th class="num">Miss</th></tr></thead><tbody>';
    comps.slice(0, 20).forEach(function (c) {
      h += '<tr><td><strong>' + esc(c.name) + '</strong></td><td>' + esc(c.family) + '</td><td class="num">' + money(c.tvl_usd) + '</td><td class="num">' + money(c.mcap_usd) + '</td><td class="num">' + money(c.loo_pred_usd) + '</td><td class="num">x' + esc(c.miss_x) + '</td></tr>';
    });
    h += '</tbody></table><p class="note">Best-priced comparables miss by x' + (comps.length ? esc(comps[comps.length - 1].miss_x) : 'n/a') + ' or less; the median miss is x' + (fit.backtest && fit.backtest[0] ? Math.exp(fit.backtest[0].medianAbsLogErr).toFixed(2) : 'n/a') + '.</p></div>';
    $('view-analysis').innerHTML = h;
  }

  // ---------------- method ----------------
  function renderMethod() {
    var m = R.meta || {};
    var fit = R.fit || {};
    var coef = fit.coef || {};
    var pen = fit.penalties || {};
    var sel = fit.selector || {};
    var recal = fit.recal;
    var full = line('full');
    var raw = line('raw');
    var h = '<div class="card method"><h3>Method — how every number is produced</h3>' +
      '<p><strong>Question.</strong> What would a token be worth if the protocol record stayed as it is, and what should a reader do to farm it? The board never predicts whether or when a token is issued. “Records no token” means the DefiLlama record carries neither a CoinGecko id nor a symbol; it is not proof that no token exists.</p>' +
      '<p><strong>Snapshot.</strong> ' + esc(m.source) + ' · as of ' + esc(m.as_of) + ' · ' + esc(m.protocols) + ' protocols at or above $5M TVL · watchlist floor ' + money(m.floor_usd) + ' (' + esc(m.watchlist_total) + ' protocols). The watchlist is a floor, never a ceiling: the board ranks every rankable pre-token protocol (' + esc(m.rows) + ' rows), including ' + esc((m.rows || 0) - (m.watchlist_covered || 0)) + ' below or outside the list. Wrapped, staked, bridged and versioned products of tokens that already trade are set aside (' + esc(m.set_aside) + ' protocols: ' + esc(Object.keys(m.set_aside_by_reason || {}).map(function (k) { return k + ' ' + m.set_aside_by_reason[k]; }).join(', ')) + '), and traded protocols (' + esc(m.traded) + ') are separated as training data, never ranked.</p>' +
      '<p><strong>Value model.</strong> A median (L1) ridge regression of log market cap on the snapshot figures of the ' + esc(m.comparables) + ' traded comparables, fitted by IRLS (weights 1/max(|residual|, eps), eps annealed to 0.0002). The median loss matches the reported metric: half the blind prices miss by less than the headline.</p>' +
      '<div class="formula">ln(value) = ' + esc(fit.intercept) + ' + ' + esc(coef.lt) + '·lnTVL + ' + esc(coef.lt2) + '·z² + ' + esc(coef.lt3) + '·z³ + slope<sub>family</sub>·z + ' + esc(coef.tanhRel) + '·tanh(rel/35) + ' + esc(coef.relLog) + '·sgn·log1p(|rel|/10) + ' + esc(coef.relTide) + '·tanh·tide/10 + ' + esc(coef.tideTerm) + '·tide/10 + ' + esc(coef.logAge) + '·logAge + ' + esc(coef.ageMissing) + '·ageMissing + ' + esc(coef.tvlPctCat) + '·catRank + ' + esc(coef.ltDevCat) + '·sizeDev + family + category' +
      (recal ? '<br>then recalibrated: ln(value) += ' + esc(recal.a) + ' + ' + esc(recal.b) + '·(ln(raw) − ' + esc(recal.center) + ')' : '') + '</div>' +
      '<p>Here z = (lnTVL − 18.5)/2, rel = 7-day change minus the category tide (the category median 7-day change), logAge = log1p(tokenless days/365), catRank = TVL percentile inside the category, sizeDev = lnTVL minus the category median lnTVL. Growth coefficients are negative in this snapshot: traded data prices recent surges at lower multiples (incentive-inflated TVL mean-reverts), which is why scenarios move the TVL path and hold growth fixed, and why a growth-regime break is an invalidation trigger. TVL elasticity is ' + esc(fit.elasticity ? fit.elasticity.at_10m : 'n/a') + ' at $10M, ' + esc(fit.elasticity ? fit.elasticity.at_100m : 'n/a') + ' at $100M and ' + esc(fit.elasticity ? fit.elasticity.at_1b : 'n/a') + ' at $1B: value grows slower than TVL, then steepens for the largest protocols.</p>' +
      '<p><strong>Recalibration.</strong> A shrunk median fit compresses predictions toward the centre, so blind residuals still slope with the predicted value. The two-parameter correction above is fitted only on blind pairs — 10-fold cross-fitted predictions inside each training set for holdouts, leave-one-out pairs for the board — with the slope ridge-shrunk by 2 and clamped so the correction stays strictly increasing: it reprices without reordering. Without it the blind median is ' + esc(raw ? raw.medianAbsLogErr : 'n/a') + ' instead of ' + esc(full ? full.medianAbsLogErr : 'n/a') + '.</p>' +
      '<p><strong>Penalty selection.</strong> ' + esc(sel.name) + ': ' + esc(sel.gridSize) + ' grid points × ' + esc(sel.repeats) + ' repeats of stratified 5-fold CV (family × size tercile). Chosen: category λ=' + esc(pen.category) + ', category-rank λ=' + esc(pen.pct) + ', growth λ=' + esc(pen.growth) + ', slope λ=' + esc(pen.slope) + ' (fixed: size 10/200/200, shape 100, age 300, family 10, size-deviation 400); ' + esc(sel.tiedCandidates) + ' candidates tied within the guardrail (best CV mean ' + esc(sel.bestMean) + ', chosen median ' + esc(sel.chosenMedian) + '). The nested holdout re-runs this selector per fold on a reduced 16-point grid, bounding tuning optimism. Family effects and slopes:</p>' +
      '<table class="mini"><thead><tr><th>Family</th><th class="num">n</th><th class="num">Effect (log)</th><th class="num">Slope dev</th><th class="num">Elasticity @ $100M</th></tr></thead><tbody>';
    (fit.family_effects || []).forEach(function (f) {
      h += '<tr><td>' + esc(f.family) + '</td><td class="num">' + f.n + '</td><td class="num">' + esc(f.effect) + '</td><td class="num">' + esc(f.slope_dev) + '</td><td class="num">' + esc(f.elasticity_100m) + '</td></tr>';
    });
    h += '</tbody></table>' +
      '<p><strong>Bands.</strong> 50%/80% bands are leave-one-out residual quantiles: family quantiles mixed toward global quantiles with weight n/(n+2), widened 18%. Scored honestly (each comparable against bands built from the others) they cover ' + pct(fit.error_dist ? fit.error_dist.famCover50 : 0, 1) + ' / ' + pct(fit.error_dist ? fit.error_dist.famCover80 : 0, 1) + '. Bootstrap rank ranges refit the model on 16 resamples of the comparables and take the 10th–90th percentile rank.</p>' +
      '<p><strong>Peer check.</strong> Seven nearest traded peers by |ΔlnTVL| + |Δrel|/25 + 0.5·|ΔlogAge| with family/category affinity; peers trading below 0.005x or above 200x TVL are filtered as fake trades. Peer price = median peer multiple × TVL. Deviation beyond 2.5x (or below 0.4x) flags “model and peers disagree” and, inside the top 90, forces Verify first.</p>' +
      '<p><strong>Scenarios &amp; triggers.</strong> Bear/Bull reprice TVL ×0.7 / ×1.5 through the full model (percentile and size-deviation recomputed); ranks are read against the base board. The TVL invalidation level is solved by bisection: the TVL at which the row falls about 40 places. Sensitivity solves the TVL/growth move that gains or loses 10 ranks. All are the model arithmetic, never hand-written numbers.</p>' +
      '<p><strong>Readiness &amp; decisions.</strong> Readiness blends tokenless age (25%), scale among rankable protocols (25%), momentum vs tide (20%), the category tokenization share (20%) and chain breadth (10%). Farm now needs rank ≤30, readiness ≥55, risk score &lt;3 and peer deviation within 0.5–2x; Verify first fires on risk ≥3 or a peer gap inside the top 90; then Watch (rank ≤90 or readiness ≥50), else Monitor. Grades: A needs ≥12 family comparables, close peers and a reported 7-day change; B needs ≥6 family comparables; else C.</p>' +
      '<p><strong>Farm plans.</strong> Six steps sized by decision (Farm now $1,000, Watch $250, Verify first/Monitor $100) plus chain gas for ~26 transactions over six weeks, with a week-4 gate against the invalidation lines. Step 1 is always verification with no capital, including the impersonation check: anything already trading under a no-token protocol name is treated as a honeypot risk until official channels confirm it. Holder distribution, contract upgradeability and wash volume are not in the snapshot, so they appear as dated manual checks — any failure there overrides the rank.</p>' +
      '<p><strong>Limits, stated plainly.</strong> The age terms cost blind accuracy (see Term evidence) and are kept because tokenless age belongs in the model; the cost is printed. Calibration wobbles in the middle deciles. The weakest family prices widest — its bands say so. The snapshot is one frozen fetch: TVL, growth and token records move after it, which is exactly what the dated checklists re-verify. Implied values are this entry claim, never a prediction of issuance.</p>' +
      '<p><strong>Reproduce.</strong> Run <code>mkdir -p out &amp;&amp; MAKEFUN_OUTPUT_DIR=out node main.ts --input &lt;snapshot.json&gt;</code> (Node 22, standard library only). The program writes board.json, data.js, dashboard/, screenshots/ and dossier.json; two runs write identical bytes, and damaged snapshots degrade to repaired boards instead of crashing. Worked example on this page: open <button type="button" class="seg" data-open="' + esc(R.worked_slug || '') + '">' + esc(bySlug[R.worked_slug] ? bySlug[R.worked_slug].name : 'top row') + '</button> and follow its waterfall, peers and triggers.</p></div>';
    $('view-method').innerHTML = h;
    bindOpeners($('view-method'));
  }

  // ---------------- view switching / init ----------------
  function showView(name) {
    state.view = name;
    ['board', 'detail', 'analysis', 'method'].forEach(function (v) {
      $('view-' + v).classList.toggle('hidden', v !== name);
    });
    // The evidence cover is the board's first screen; detail,
    // analysis and method get the full viewport for their content.
    $('evidence-cover').classList.toggle('hidden', name !== 'board');
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      var tv = tabs[i].getAttribute('data-view');
      tabs[i].classList.toggle('active', tv === name || (name === 'detail' && tv === 'board'));
    }
    if (name === 'board') renderBoard();
  }
  function init() {
    renderCover();
    fillFilters();
    segments();
    renderAnalysis();
    renderMethod();
    ['f-search', 'f-family', 'f-category', 'f-chain', 'f-decision', 'f-sort'].forEach(function (id) {
      $(id).addEventListener('input', renderBoard);
      $(id).addEventListener('change', renderBoard);
    });
    var ths = document.querySelectorAll('th.sortable');
    for (var i = 0; i < ths.length; i++) {
      ths[i].addEventListener('click', function () {
        $('f-sort').value = this.getAttribute('data-sort');
        renderBoard();
      });
    }
    var tabs = document.querySelectorAll('.tab');
    for (var j = 0; j < tabs.length; j++) {
      tabs[j].addEventListener('click', function () { showView(this.getAttribute('data-view')); });
    }
    renderBoard();
    var hash = '';
    try { hash = window.location.hash || ''; } catch (e) { hash = ''; }
    if (hash.indexOf('#detail/') === 0) {
      var slug = hash.slice('#detail/'.length);
      if (bySlug[slug]) { openDetail(slug); return; }
    } else if (hash === '#analysis') { showView('analysis'); return; }
    else if (hash === '#method') { showView('method'); return; }
    else if (hash === '#filtered') {
      $('f-decision').value = 'Verify first';
      renderBoard();
      showView('board');
      return;
    }
    showView('board');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
