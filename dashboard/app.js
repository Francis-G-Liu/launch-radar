// Launch Radar v4 — dashboard logic.
//
// The page renders window.RADAR (written by main.ts from the sealed
// snapshot): the ranked board, the fitted model with its leave-one-out
// backtest, the tokenised comparables, and the set-aside accounting.
// No fetch, no framework, no network: open the file and it works.
//
// The value model in one paragraph (full evidence in Method &
// backtest): ln(implied) = A + b*ln(TVL) + family effect + category
// deviation + g*tanh(relative 7-day growth/25) + h*ln(1+age/365)
// + m*(age unreported). Coefficients come from a Huber-robust ridge
// fit on the 128 tokenised protocols that carry a market cap; ridge
// penalties are chosen by 5-fold cross-validation; every term is
// then ablated leave-one-out. The fitted size slope b is about 0.55,
// not 1 — large protocols trade at lower mcap/TVL, and freeing the
// slope is what separates this board from a TVL-times-multiple table.
// Growth is fitted negative (a TVL spike dilutes the multiple until
// it seasons); age is fitted small and shown separately as launch
// readiness; chain breadth was tested, raised out-of-sample error,
// and is kept out of value. Nothing on this page predicts a launch.

(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows;
  var fit = R.fit;
  var meta = R.meta;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var compBySlug = {};
  R.comparables.forEach(function (c) { compBySlug[c.slug] = c; });
  var maxImplied = rows.length ? rows[0].implied_value_usd : 1;

  // ---------- formatting (own code: deterministic, locale-free) ----------
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function commas(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function money(n) {
    if (n >= 1e9) return '$' + trim1(n / 1e9) + 'B';
    if (n >= 1e6) return '$' + trim1(n / 1e6) + 'M';
    if (n >= 1e3) return '$' + trim1(n / 1e3) + 'K';
    return '$' + commas(n);
  }
  function trim1(x) {
    var s = x.toFixed(2);
    return s.replace(/0$/, '').replace(/\.$/, '');
  }
  function moneyFull(n) { return '$' + commas(n); }
  function pct(x, digits) {
    if (x === null || x === undefined) return '—';
    var d = digits === undefined ? 1 : digits;
    return (x > 0 ? '+' : '') + x.toFixed(d) + '%';
  }
  function factor(x) { return '×' + x.toFixed(2); }
  function ageText(days) {
    if (days === null || days === undefined) return 'unreported';
    if (days < 30) return days + 'd';
    if (days < 365) return Math.round(days / 30.4) + ' mo';
    var y = Math.floor(days / 365);
    var m = Math.round((days - y * 365) / 30.4);
    return y + 'y' + (m > 0 ? ' ' + m + 'm' : '');
  }
  function medianOf(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  function $(id) { return document.getElementById(id); }

  // ---------- header & KPIs ----------
  var full = fit.backtest.filter(function (l) { return l.id === 'v4-full'; })[0];
  var prev = fit.backtest.filter(function (l) { return l.id === 'v3-style'; })[0];
  var improvement = prev ? Math.round((1 - full.medianAbsLogErr / prev.medianAbsLogErr) * 100) : 0;
  $('snapline').textContent =
    'Snapshot ' + meta.as_of + ' · ' + meta.source + ' · floor ' + money(meta.floor_usd);
  $('kpis').innerHTML = [
    [commas(meta.protocols), 'protocols scanned', meta.tokenised + ' record a token'],
    [commas(meta.ranked), 'pre-token protocols ranked', meta.pre_token + ' record no token'],
    [meta.watchlist + ' / ' + meta.watchlist, 'watchlist covered', 'every watchlist slug ranked'],
    [commas(meta.comparables), 'comparables fitted', 'tokenised, with market cap'],
    [full.medianAbsLogErr.toFixed(2), 'leave-one-out median |log err|', 'previous model ' + prev.medianAbsLogErr.toFixed(2) + ' · −' + improvement + '%'],
    [money(meta.board_implied_total), 'board implied total', 'sum over ' + meta.ranked + ' rows'],
  ].map(function (k, i) {
    return '<div class="kpi"><div class="v' + (i === 4 ? ' amber' : '') + '">' + k[0] + '</div><div class="l">' + k[1] + '</div><div class="s">' + k[2] + '</div></div>';
  }).join('');
  $('footline').textContent =
    'Model ' + meta.model_version + ' · fitted on ' + meta.comparables + ' comparables · deterministic build (Node standard library only) · snapshot ' + meta.as_of + '.';

  // ---------- board state ----------
  var state = { q: '', family: '', cat: '', chain: '', sort: 'rank', watch: false, early: false, hot: false, selected: null };

  function fillSelect(id, values) {
    var sel = $(id);
    values.forEach(function (v) {
      var opt = document.createElement('option');
      opt.value = v; opt.textContent = v;
      sel.appendChild(opt);
    });
  }
  fillSelect('f-family', uniqueSorted(rows.map(function (r) { return r.family; })));
  fillSelect('f-cat', uniqueSorted(rows.map(function (r) { return r.category || 'Uncategorised'; })));
  fillSelect('f-chain', uniqueSorted(flatten(rows.map(function (r) { return r.chains; }))));
  function uniqueSorted(list) {
    var seen = {}; var out = [];
    list.forEach(function (v) { if (!seen[v]) { seen[v] = 1; out.push(v); } });
    return out.sort();
  }
  function flatten(list) {
    var out = [];
    list.forEach(function (x) { out = out.concat(x); });
    return out;
  }

  function filteredRows() {
    var q = state.q.toLowerCase();
    var out = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (state.family && r.family !== state.family) return false;
      if (state.cat && (r.category || 'Uncategorised') !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.watch && !r.on_watchlist) return false;
      if (state.early && r.tvl_usd >= meta.floor_usd) return false;
      if (state.hot && !(r.derivation.relGrowth !== null && r.derivation.relGrowth > 0)) return false;
      return true;
    });
    var key = {
      rank: function (r) { return r.rank; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.derivation.relGrowth === null ? -999 : r.derivation.relGrowth); },
      age: function (r) { return -(r.age_days === null ? -1 : r.age_days); },
      readiness: function (r) { return -r.readiness; },
      multiple: function (r) { return -r.derivation.effectiveMultiple; },
    }[state.sort];
    return out.sort(function (a, b) { return key(a) - key(b) || a.rank - b.rank; });
  }

  function relChip(r) {
    var rel = r.derivation.relGrowth;
    if (r.change_7d === null) return '<span class="flat">—</span><div class="rel">no 7-day figure</div>';
    var cls = rel > 0.5 ? 'pos' : rel < -0.5 ? 'neg' : 'flat';
    return '<span class="' + cls + '">' + pct(r.change_7d) + '</span><div class="rel">' + pct(rel) + ' vs tide</div>';
  }
  function readyDots(score) {
    var on = Math.round(score / 20);
    var html = '<span class="ready"><span class="dots">';
    for (var i = 0; i < 5; i++) html += '<i class="' + (i < on ? 'on' : '') + '"></i>';
    return html + '</span>' + score + '</span>';
  }
  function badges(r) {
    var out = '';
    if (r.on_watchlist) out += ' <span class="chip watch">WATCHLIST</span>';
    else if (r.tvl_usd < meta.floor_usd) out += ' <span class="chip early">EARLY</span>';
    if (r.derivation.relGrowth !== null && r.derivation.relGrowth >= 15) out += ' <span class="chip hot">HOT</span>';
    return out;
  }

  function renderBoard() {
    var list = filteredRows();
    $('countline').innerHTML =
      'Showing <strong>' + list.length + '</strong> of ' + rows.length + ' ranked protocols' +
      (state.sort !== 'rank' ? ' · sorted by ' + $('f-sort').selectedOptions[0].textContent.toLowerCase() : '') +
      '. Click a row for its derivation and farm plan.';
    $('rows').innerHTML = list.map(function (r) {
      var d = r.derivation;
      var chains = r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') : '';
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="selected"' : '') + '>' +
        '<td class="num rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</td>' +
        '<td><div class="pname">' + esc(r.name) + '</div><div class="pslug">' + esc(r.slug) + badges(r) + '</div></td>' +
        '<td><div class="cat">' + esc(r.category || 'Uncategorised') + '</div><div class="fam">' + esc(r.family) + '</div></td>' +
        '<td class="chains">' + esc(chains || '—') + '</td>' +
        '<td class="num money">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + relChip(r) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num"><span class="money">' + money(r.implied_value_usd) + '</span> <span class="rel">' + d.effectiveMultiple.toFixed(2) + '×</span><div class="bar"><i style="width:' + Math.max(2, Math.round(100 * Math.log10(r.implied_value_usd) / Math.log10(maxImplied))) + '%"></i></div></td>' +
        '<td class="num">' + readyDots(r.readiness) + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call($('rows').querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
    });
    renderRail(list);
  }

  // ---------- rail: distribution, family heat, early finds, tide watch ----------
  function histogramSvg(values, w, h) {
    if (!values.length) return '<p class="note">No rows in this filter.</p>';
    var logs = values.map(function (v) { return Math.log10(v); });
    var lo = Math.min.apply(null, logs); var hi = Math.max.apply(null, logs);
    if (hi - lo < 0.5) { hi = lo + 0.5; }
    var bins = 12; var counts = new Array(bins).fill(0);
    logs.forEach(function (x) {
      var i = Math.min(bins - 1, Math.floor(((x - lo) / (hi - lo)) * bins));
      counts[i]++;
    });
    var peak = Math.max.apply(null, counts);
    var bw = w / bins;
    var rects = counts.map(function (c, i) {
      var bh = peak ? (c / peak) * (h - 22) : 0;
      return '<rect x="' + (i * bw + 1).toFixed(1) + '" y="' + (h - 16 - bh).toFixed(1) + '" width="' + (bw - 2).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="#2dd4bf" opacity="' + (0.35 + 0.65 * (c / peak)).toFixed(2) + '"><title>' + c + ' protocols</title></rect>';
    }).join('');
    return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img">' + rects +
      '<text x="0" y="' + (h - 3) + '" fill="#64769e" font-size="9">' + money(Math.pow(10, lo)) + '</text>' +
      '<text x="' + w + '" y="' + (h - 3) + '" fill="#64769e" font-size="9" text-anchor="end">' + money(Math.pow(10, hi)) + '</text></svg>';
  }
  function miniList(list, valueFn) {
    return list.map(function (r) {
      return '<div class="minirow" data-slug="' + esc(r.slug) + '"><span class="mn">#' + r.rank + ' ' + esc(r.name) + '</span><span class="mv">' + valueFn(r) + '</span></div>';
    }).join('');
  }
  function renderRail(list) {
    $('rail-hist').innerHTML = histogramSvg(list.map(function (r) { return r.implied_value_usd; }), 288, 104);
    $('rail-hist-note').textContent = list.length
      ? 'Median ' + money(medianOf(list.map(function (r) { return r.implied_value_usd; }))) + ' · range ' +
        money(Math.min.apply(null, list.map(function (r) { return r.implied_value_usd; }))) + '–' +
        money(Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; }))) + ' (log scale).'
      : '';
    var fams = {};
    list.forEach(function (r) { (fams[r.family] = fams[r.family] || []).push(r.implied_value_usd); });
    var famRows = Object.keys(fams).map(function (f) {
      return { f: f, med: medianOf(fams[f]), n: fams[f].length };
    }).sort(function (a, b) { return b.med - a.med; });
    var famMax = famRows.length ? famRows[0].med : 1;
    $('rail-families').innerHTML = famRows.map(function (x) {
      return '<div class="hbar"><span>' + esc(x.f) + ' (' + x.n + ')</span><span class="track"><i style="width:' + Math.max(3, Math.round(100 * x.med / famMax)) + '%"></i></span><span class="hv">' + money(x.med) + '</span></div>';
    }).join('');
    var early = rows.filter(function (r) { return r.tvl_usd < meta.floor_usd; }).slice(0, 5);
    $('rail-early').innerHTML = miniList(early, function (r) { return money(r.implied_value_usd) + ' · ' + r.derivation.effectiveMultiple.toFixed(2) + '× TVL'; });
    var tide = rows.filter(function (r) { return r.derivation.relGrowth !== null; })
      .slice().sort(function (a, b) { return b.derivation.relGrowth - a.derivation.relGrowth; }).slice(0, 5);
    $('rail-tide').innerHTML = miniList(tide, function (r) { return pct(r.derivation.relGrowth) + ' vs tide'; });
    ['rail-early', 'rail-tide'].forEach(function (id) {
      Array.prototype.forEach.call($(id).querySelectorAll('.minirow'), function (el) {
        el.addEventListener('click', function () { openDetail(el.getAttribute('data-slug')); });
      });
    });
  }

  // ---------- detail view ----------
  var FLAG_TEXT = {
    'young': ['Young — tracked under 6 months', 'warn'],
    'falling-vs-tide': ['TVL falling vs its tide', 'warn'],
    'hot-vs-tide': ['Beating its tide strongly', 'good'],
    'single-chain': ['Single chain', ''],
    'age-unreported': ['Listing date unreported', ''],
    'growth-unreported': ['No 7-day figure', 'warn'],
    'thin-comparables': ['Thin comparable evidence', 'warn'],
    'early-below-floor': ['Early — below $50M floor', 'good'],
  };
  function factorBar(label, f, note) {
    var dev = Math.max(-0.8, Math.min(0.8, Math.log(f)));
    var half = 50;
    var w = Math.abs(dev) / 0.8 * half;
    var left = dev >= 0 ? half : half - w;
    var color = f >= 1 ? '#2dd4bf' : '#fb7185';
    return '<div class="wrow"><span>' + label + '</span><span class="track"><i style="left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%;background:' + color + '"></i></span><span class="wv">' + factor(f) + '</span></div>' +
      (note ? '<div class="wrow" style="border:none;padding-top:0"><span></span><span class="rel">' + note + '</span><span></span></div>' : '');
  }
  function openDetail(slug) {
    var r = bySlug[slug];
    if (!r) return;
    state.selected = slug;
    showView('detail');
    var d = r.derivation;
    var peers = r.peers.map(function (s) { return compBySlug[s]; }).filter(Boolean);
    var peerRows = peers.map(function (c) {
      return '<tr><td><div class="pname">' + esc(c.name) + '</div><div class="pslug">' + esc(c.category || 'Uncategorised') + '</div></td>' +
        '<td class="num">' + money(c.tvl_usd) + '</td><td class="num">' + money(c.mcap_usd) + '</td>' +
        '<td class="num">' + c.ratio.toFixed(2) + '×</td><td class="num">' + money(c.loo) + '</td></tr>';
    }).join('');
    var flags = r.flags.map(function (f) {
      var t = FLAG_TEXT[f] || [f, ''];
      return '<span class="flag ' + t[1] + '">' + t[0] + '</span>';
    }).join('');
    var steps = r.farm.map(function (s, i) {
      return '<div class="step"><div class="n">' + (i + 1) + '</div><div><p>' + esc(s.text) + '</p>' +
        '<div class="meta"><span class="pill">Cost: <b>' + esc(s.cost) + '</b></span><span class="pill">Time: <b>' + esc(s.time) + '</b></span></div></div></div>';
    }).join('');
    var sessions = r.farm_weeks * r.sessions_per_week;
    var chainText = r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ' +' + (r.chains.length - 4) + ' more' : '');
    $('detail-body').innerHTML =
      '<div class="card"><div class="detail-head"><div>' +
        '<h2>#' + r.rank + ' ' + esc(r.name) + badges(r) + '</h2>' +
        '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.family) + ' · ' + esc(chainText || 'no chain listed') + '</p>' +
        '<div class="flags">' + flags + '</div></div>' +
        '<div class="valuebox"><div class="big">' + money(r.implied_value_usd) + '</div>' +
        '<div class="band">implied value · ' + d.effectiveMultiple.toFixed(2) + '× TVL</div>' +
        '<div class="band">honesty band ' + money(d.bandLo) + ' – ' + money(d.bandHi) + ' (leave-one-out 10–90%)</div></div></div></div>' +
      '<div class="detail-grid"><div>' +
        '<div class="card"><h3>How the value is built</h3><div class="waterfall">' +
          '<div class="wrow"><span>Size term — ' + money(r.tvl_usd) + '^' + fit.elasticity.toFixed(2) + '</span><span class="track"><i style="left:0;width:100%;background:#2dd4bf"></i></span><span class="wv">' + money(d.sizeValue) + '</span></div>' +
          factorBar('Family — ' + esc(r.family), d.familyFactor, 'pooled price of the family after size, growth and age') +
          factorBar('Category — ' + esc(r.category || 'Uncategorised'), d.categoryFactor, 'deviation from family, shrunk by comparable count') +
          factorBar('Growth — ' + pct(r.change_7d) + ' vs tide ' + pct(d.tide), d.growthFactor, 'relative growth ' + pct(d.relGrowth) + '; fitted sign is negative — spiked TVL is discounted until it seasons') +
          factorBar('Age — ' + ageText(r.age_days) + ' without a token', d.ageFactor, 'fitted small: tracking age barely prices tokenised protocols') +
          '<div class="wrow"><span><strong>Implied value</strong></span><span class="track"><i style="left:0;width:100%;background:#f5b544"></i></span><span class="wv">' + money(r.implied_value_usd) + '</span></div>' +
        '</div><p class="note">Size term = exp(' + fit.intercept.toFixed(2) + ') × TVL^' + fit.elasticity.toFixed(3) + '. The band multiplies the point value by the model\'s own leave-one-out residual quantiles (×' + fit.band_lo_factor.toFixed(2) + ' to ×' + fit.band_hi_factor.toFixed(2) + '): wide, because token values are genuinely hard to pin from TVL alone.</p></div>' +
        '<div class="card"><h3>Signals</h3><div class="siggrid">' +
          '<div class="sig"><div class="sl">TVL</div><div class="sv">' + money(r.tvl_usd) + '</div></div>' +
          '<div class="sig"><div class="sl">7-day change</div><div class="sv">' + pct(r.change_7d) + '</div></div>' +
          '<div class="sig"><div class="sl">vs category tide</div><div class="sv">' + pct(d.relGrowth) + '</div></div>' +
          '<div class="sig"><div class="sl">No-token age</div><div class="sv">' + ageText(r.age_days) + '</div></div>' +
          '<div class="sig"><div class="sl">Chains</div><div class="sv">' + r.chains.length + '</div></div>' +
          '<div class="sig"><div class="sl">Farm readiness</div><div class="sv">' + r.readiness + ' / 100</div></div>' +
        '</div><div class="meter"><i style="width:' + r.readiness + '%"></i></div>' +
        '<p class="note">Readiness blends survival without a token, momentum vs tide, size and chain breadth. It orders farm priority only; it never enters implied value.</p></div>' +
        '<div class="card"><h3>Market peers — traded protocols nearest in size</h3>' +
        '<div class="table-wrap"><table class="mini"><thead><tr><th>Comparable</th><th class="num">TVL</th><th class="num">Actual mcap</th><th class="num">Mcap/TVL</th><th class="num">Model LOO</th></tr></thead><tbody>' + peerRows + '</tbody></table></div>' +
        '<p class="note">Same family first, nearest TVL first. “Model LOO” is what this model predicted for the peer when the peer was left out of fitting — the calibration behind the band above.</p></div>' +
      '</div><div>' +
        '<div class="card"><h3>Farm plan — ' + r.farm_weeks + ' weeks, ' + sessions + ' sessions</h3><div class="steps">' + steps + '</div>' +
        '<div class="budget"><span class="pill">Capital committed: <b>' + moneyFull(r.capital_usd) + '</b></span>' +
        '<span class="pill">Cadence: <b>' + r.sessions_per_week + '× / week × ' + r.farm_weeks + ' weeks</b></span>' +
        '<span class="pill">Hands-on time: <b>≈ ' + (sessions * 10 + 25) + ' minutes total</b></span></div>' +
        '<p class="note">Scale capital down proportionally on a smaller budget; consistency across weeks matters more than size. One wallet, genuine use — splitting wallets to multiply rewards is the pattern past airdrops have filtered out.</p></div>' +
      '</div></div>';
    window.scrollTo(0, 0);
  }

  // ---------- views & tabs ----------
  var analysisDone = false;
  var methodDone = false;
  function showView(name) {
    ['board', 'detail', 'analysis', 'method'].forEach(function (v) {
      $('view-' + v).hidden = v !== name;
    });
    // The KPI strip belongs to the board; other views get the space.
    $('kpis').style.display = name === 'board' ? '' : 'none';
    ['board', 'analysis', 'method'].forEach(function (v) {
      $('tab-' + v).classList.toggle('active', v === name || (name === 'detail' && v === 'board'));
    });
    if (name === 'analysis' && !analysisDone) { renderAnalysis(); analysisDone = true; }
    if (name === 'method' && !methodDone) { renderMethod(); methodDone = true; }
  }
  $('tab-board').addEventListener('click', function () { showView('board'); renderBoard(); });
  $('tab-analysis').addEventListener('click', function () { showView('analysis'); });
  $('tab-method').addEventListener('click', function () { showView('method'); });
  $('detail-back').addEventListener('click', function () { showView('board'); renderBoard(); });

  ['f-q', 'f-family', 'f-cat', 'f-chain', 'f-sort', 'f-watch', 'f-early', 'f-hot'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      state.q = $('f-q').value;
      state.family = $('f-family').value;
      state.cat = $('f-cat').value;
      state.chain = $('f-chain').value;
      state.sort = $('f-sort').value;
      state.watch = $('f-watch').checked;
      state.early = $('f-early').checked;
      state.hot = $('f-hot').checked;
      renderBoard();
    });
  });

  // ---------- analysis ----------
  function scatterSvg() {
    var W = 920, H = 380, L = 64, B = 36, T = 12, Rr = 14;
    var pts = [];
    R.comparables.forEach(function (c) { pts.push({ x: Math.log10(c.tvl_usd), y: Math.log10(c.mcap_usd), k: 'c' }); });
    rows.forEach(function (r) { pts.push({ x: Math.log10(r.tvl_usd), y: Math.log10(r.implied_value_usd), k: 'b' }); });
    var xs = pts.map(function (p) { return p.x; }); var ys = pts.map(function (p) { return p.y; });
    var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
    var y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
    function X(x) { return L + ((x - x0) / (x1 - x0)) * (W - L - Rr); }
    function Y(y) { return H - B - ((y - y0) / (y1 - y0)) * (H - B - T); }
    var grid = '';
    for (var gx = x0; gx <= x1; gx++) {
      grid += '<line x1="' + X(gx) + '" y1="' + T + '" x2="' + X(gx) + '" y2="' + (H - B) + '" stroke="#1a2747"/>' +
        '<text x="' + X(gx) + '" y="' + (H - 12) + '" fill="#64769e" font-size="10" text-anchor="' + (gx === x1 ? 'end' : 'middle') + '">' + money(Math.pow(10, gx)) + '</text>';
    }
    for (var gy = y0; gy <= y1; gy++) {
      grid += '<line x1="' + L + '" y1="' + Y(gy) + '" x2="' + (W - Rr) + '" y2="' + Y(gy) + '" stroke="#1a2747"/>' +
        '<text x="' + (L - 6) + '" y="' + (Y(gy) + 3) + '" fill="#64769e" font-size="10" text-anchor="end">' + money(Math.pow(10, gy)) + '</text>';
    }
    var medFactor = medianOf(rows.map(function (r) { return r.implied_value_usd / r.derivation.sizeValue; }));
    var lx0 = x0, lx1 = x1;
    var ly0 = (fit.intercept + fit.elasticity * lx0 * Math.LN10 + Math.log(medFactor)) / Math.LN10;
    var ly1 = (fit.intercept + fit.elasticity * lx1 * Math.LN10 + Math.log(medFactor)) / Math.LN10;
    var line = '<line x1="' + X(lx0) + '" y1="' + Y(ly0) + '" x2="' + X(lx1) + '" y2="' + Y(ly1) + '" stroke="#e8eefc" stroke-width="1.6" stroke-dasharray="5 4" opacity=".75"/>' +
      '<text x="' + (W - Rr - 4) + '" y="' + (Y(ly1) - 8) + '" fill="#e8eefc" font-size="11" text-anchor="end">fitted size curve, slope ' + fit.elasticity.toFixed(2) + ' (median factors)</text>';
    var dots = pts.map(function (p) {
      return p.k === 'c'
        ? '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="3" fill="#f5b544" opacity=".65"/>'
        : '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="3" fill="#2dd4bf" opacity=".8"/>';
    }).join('');
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img">' + grid + line + dots +
      '<text x="' + ((W + L) / 2) + '" y="' + (H - 1) + '" fill="#64769e" font-size="10" text-anchor="middle"></text></svg>' +
      '<p class="note">x: TVL · y: value (actual mcap for amber, implied for teal). The amber cloud\'s own slope is the fitted elasticity — the board inherits the market\'s shape, not an assumed 1× multiple.</p>';
  }
  function renderAnalysis() {
    $('an-scatter').innerHTML = scatterSvg();
    var fams = fit.families.slice().sort(function (a, b) { return b.factor - a.factor; });
    $('an-families').innerHTML = fams.map(function (f) {
      var dev = Math.max(-1, Math.min(1, Math.log(f.factor)));
      var w = Math.abs(dev) * 50;
      var left = dev >= 0 ? 50 : 50 - w;
      return '<div class="hbar" style="grid-template-columns:150px 1fr 86px"><span>' + esc(f.family) + ' (' + f.comparables + ')</span>' +
        '<span class="track" style="position:relative"><i style="position:absolute;left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%;background:' + (f.factor >= 1 ? '#2dd4bf' : '#fb7185') + '"></i></span>' +
        '<span class="hv">' + factor(f.factor) + '</span></div>';
    }).join('');
    var tides = fit.categories.filter(function (c) { return c.boardRows > 0; }).slice().sort(function (a, b) { return b.tide - a.tide; }).slice(0, 14);
    var tideMax = Math.max.apply(null, tides.map(function (t) { return Math.abs(t.tide); }).concat([1]));
    $('an-tides').innerHTML = tides.map(function (t) {
      var w = Math.abs(t.tide) / tideMax * 50;
      var left = t.tide >= 0 ? 50 : 50 - w;
      return '<div class="hbar" style="grid-template-columns:150px 1fr 70px"><span>' + esc(t.category) + '</span>' +
        '<span class="track" style="position:relative"><i style="position:absolute;left:' + left.toFixed(1) + '%;width:' + w.toFixed(1) + '%;background:' + (t.tide >= 0 ? '#4ade80' : '#fb7185') + '"></i></span>' +
        '<span class="hv">' + pct(t.tide) + '</span></div>';
    }).join('') + '<p class="note">Global tide ' + pct(fit.global_tide) + ' — this snapshot was taken in a falling week, which is exactly why growth is measured against the tide.</p>';
    var beyondWatchlist = rows.filter(function (r) { return !r.on_watchlist; }).length;
    var belowFloor = rows.filter(function (r) { return r.tvl_usd < meta.floor_usd; }).length;
    var reasonLabel = {
      'product-category': 'Bridge / staking / exchange product category',
      'versioned-name': 'Versioned pool of another protocol',
      'wrapped-or-staked-name': 'Wrapped or staked product by name',
      'exchange-named': 'Named for an exchange',
    };
    var reasonRows = R.set_aside.by_reason.map(function (x) {
      return '<li>' + reasonLabel[x.reason] + ': <strong>' + x.n + '</strong></li>';
    }).join('');
    var examples = R.set_aside.examples.slice(0, 8).map(function (e) {
      return '<tr><td>' + esc(e.name) + '</td><td>' + esc(e.category || 'Uncategorised') + '</td><td class="num">' + money(e.tvl_usd) + '</td><td>' + reasonLabel[e.reason] + '</td></tr>';
    }).join('');
    $('an-separation').innerHTML =
      '<div class="sepgrid">' +
      '<div class="sep"><div class="sv" style="color:#2dd4bf">' + meta.ranked + ' ranked</div><div class="sl">Pre-token, passes the watchlist exclusion rule</div><ul><li>Watchlist: <strong>' + meta.watchlist + '</strong> (all covered)</li><li>Beyond the watchlist: <strong>' + beyondWatchlist + '</strong>, of which <strong>' + belowFloor + '</strong> sit below the ' + money(meta.floor_usd) + ' floor</li></ul></div>' +
      '<div class="sep"><div class="sv" style="color:#f5b544">' + meta.tokenised + ' already trading</div><div class="sl">Never ranked; shown at the market\'s own value</div><ul><li>With a market cap (fit comparables): <strong>' + meta.comparables + '</strong></li><li>Token recorded, no cap: <strong>' + (meta.tokenised - meta.comparables) + '</strong></li></ul></div>' +
      '<div class="sep"><div class="sv" style="color:#fb7185">' + meta.set_aside + ' set aside</div><div class="sl">Pre-token, but a product of a traded token</div><ul>' + reasonRows + '</ul></div>' +
      '</div><div class="table-wrap" style="margin-top:12px"><table class="mini"><thead><tr><th>Largest set-aside examples</th><th>Category</th><th class="num">TVL</th><th>Reason</th></tr></thead><tbody>' + examples + '</tbody></table></div>' +
      '<p class="note">A wrapped or staked product of a token that already trades is not a launch still to come, so it is neither ranked nor used to price the board\'s categories beyond its family effect.</p>';
    $('an-categories').querySelector('tbody').innerHTML = fit.categories
      .slice().sort(function (a, b) { return b.boardRows - a.boardRows || (a.category < b.category ? -1 : 1); })
      .map(function (c) {
        return '<tr><td>' + esc(c.category) + '</td><td>' + esc(c.family) + '</td><td class="num">' + factor(c.factor) + '</td><td class="num">' + c.comparables + '</td><td class="num">' + pct(c.tide) + '</td><td class="num">' + c.boardRows + '</td></tr>';
      }).join('');
  }

  // ---------- method & backtest ----------
  function lineById(id) { return fit.backtest.filter(function (l) { return l.id === id; })[0]; }
  function renderMethod() {
    var g = fit.growth_coef, h = fit.age_coef;
    var growth25 = Math.exp(g * Math.tanh(1));
    var age3y = Math.exp(h * Math.log1p(3));
    var btRows = fit.backtest.map(function (l) {
      return '<tr' + (l.id === 'v4-full' ? ' class="hl"' : '') + '><td>' + esc(l.label) + '</td><td class="num">' + l.medianAbsLogErr.toFixed(4) + '</td><td class="num">' + l.meanAbsLogErr.toFixed(4) + '</td><td class="num">' + l.spearman.toFixed(3) + '</td></tr>';
    }).join('');
    var noGrowth = lineById('v4-no-growth'), noAge = lineById('v4-no-age'), noPool = lineById('v4-no-pooling'), withBreadth = lineById('v4-with-breadth');
    function delta(line) {
      var dm = ((line.medianAbsLogErr / full.medianAbsLogErr) - 1) * 100;
      var dn = ((line.meanAbsLogErr / full.meanAbsLogErr) - 1) * 100;
      return 'median ' + (dm >= 0 ? '+' : '') + dm.toFixed(1) + '%, mean ' + (dn >= 0 ? '+' : '') + dn.toFixed(1) + '% vs full model';
    }
    var cvTop = fit.cv_grid.slice().sort(function (a, b) { return a.meanAbsErr - b.meanAbsErr; }).slice(0, 5);
    var cvRows = cvTop.map(function (c) {
      var chosen = c.terms === fit.penalties.terms && c.family === fit.penalties.family && c.category === fit.penalties.category;
      return '<tr' + (chosen ? ' class="hl"' : '') + '><td class="num">' + c.terms + '</td><td class="num">' + c.family + '</td><td class="num">' + c.category + '</td><td class="num">' + c.meanAbsErr.toFixed(4) + '</td><td>' + (chosen ? 'chosen' : '') + '</td></tr>';
    }).join('');
    $('method-body').innerHTML =
      '<div class="method-grid">' +
      '<div class="card wide"><h3>The fitted equation</h3>' +
        '<div class="equation">ln(implied) = <b>' + fit.intercept.toFixed(3) + '</b> + <b>' + fit.elasticity.toFixed(3) + '</b>·ln(TVL) + family + category + <b>' + g.toFixed(3) + '</b>·tanh(rel. growth/25) + <b>' + h.toFixed(3) + '</b>·ln(1+age/365) + <b>' + fit.age_missing_coef.toFixed(3) + '</b>·age-unreported</div>' +
        '<p style="margin-top:10px">Fitted by Huber-robust ridge regression on the ' + meta.comparables + ' tokenised protocols that carry a market cap. Continuous terms are standardised before penalising; family and category effects are ridge-shrunk toward zero (partial pooling), so a category prices itself only as far as its comparables support. Penalties were chosen by deterministic 5-fold cross-validation over a 27-point grid (size penalty fixed light at ' + fit.penalties.size + '). The whole fit — coefficients, penalties, backtest — is recomputed from the snapshot on every run; no protocol name is special-cased anywhere.</p></div>' +
      '<div class="card"><h3>Leave-one-out backtest — ' + fit.backtest_n + ' comparables</h3>' +
        '<div class="table-wrap"><table class="mini"><thead><tr><th>Model</th><th class="num">Median |log err|</th><th class="num">Mean |log err|</th><th class="num">Spearman</th></tr></thead><tbody>' + btRows + '</tbody></table></div>' +
        '<p>Each line refits without the held-out protocol, then predicts it. The full model cuts median error <strong>' + improvement + '%</strong> against the previous TVL×multiple model on the identical protocol. On the ' + fit.backtest_relevant_n + ' board-relevant comparables (not a product category, not versioned) the full model scores median ' + fit.backtest_relevant_median.toFixed(4) + ', mean ' + fit.backtest_relevant_mean.toFixed(4) + '.</p>' +
        '<p>A log error of 1.27 means the typical prediction lands within a factor of about e^1.27 ≈ 3.6 of the traded cap — honest for a one-snapshot yardstick, and the detail view shows that width as a band instead of hiding it.</p></div>' +
      '<div class="card"><h3>Penalty search (5-fold CV, best five of 27)</h3>' +
        '<div class="table-wrap"><table class="mini"><thead><tr><th class="num">λ terms</th><th class="num">λ family</th><th class="num">λ category</th><th class="num">CV mean |log err|</th><th></th></tr></thead><tbody>' + cvRows + '</tbody></table></div>' +
        '<p>Chosen penalties: terms ' + fit.penalties.terms + ', family ' + fit.penalties.family + ', category ' + fit.penalties.category + '. Strong category shrinkage is deliberate: ' + fit.categories.filter(function (c) { return c.comparables >= 1 && c.comparables < 3; }).length + ' categories have only one or two comparables and ' + fit.categories.filter(function (c) { return c.comparables === 0; }).length + ' have none, pricing from their family alone; an unshrunk category price is one outlier wearing a crown.</p>' +
        '<h3 style="margin-top:16px">Robust fitting</h3><p>Huber weights (δ = 1.345 robust scales, 10 reweighting rounds) cap the influence of mismatched comparables — a prediction market whose TVL is betting collateral, a versioned pool carrying its parent token\'s whole cap. They stay in the sample and in the backtest; they just cannot set the price.</p></div>' +
      '<div class="card wide"><h3>Term by term — fitted effect and leave-one-out evidence</h3>' +
        '<div class="table-wrap"><table class="mini evidence"><thead><tr><th>Term</th><th>Fitted effect</th><th>Evidence</th><th>Reading</th></tr></thead><tbody>' +
        '<tr><td><strong>Size</strong> — TVL^' + fit.elasticity.toFixed(3) + '</td><td>10× TVL → ×' + Math.pow(10, fit.elasticity).toFixed(2) + ' value</td><td>Previous model forced slope 1: median ' + prev.medianAbsLogErr.toFixed(4) + ' vs ' + full.medianAbsLogErr.toFixed(4) + ' here</td><td>The traded market pays less per TVL dollar as protocols grow. Freeing the slope is the largest single improvement in v4.</td></tr>' +
        '<tr><td><strong>Family + category pooling</strong></td><td>Family factors ' + Math.min.apply(null, fit.families.map(function (f) { return f.factor; })).toFixed(2) + '×–' + Math.max.apply(null, fit.families.map(function (f) { return f.factor; })).toFixed(2) + '×</td><td>Dropping pooling: ' + delta(noPool) + '</td><td>What a token governs prices it: staking TVL and trading TVL are different denominators. Two-level pooling keeps thin categories honest.</td></tr>' +
        '<tr><td><strong>Relative growth</strong> — tanh((7d − tide)/25)</td><td>Beating tide by 25 pts → ×' + growth25.toFixed(2) + '</td><td>Dropping growth: ' + delta(noGrowth) + '</td><td>The fitted sign is negative: a TVL spike inflates the denominator before token value can follow, so spiked TVL is discounted until it seasons. The previous model assumed the opposite sign.</td></tr>' +
        '<tr><td><strong>Age without a token</strong> — ln(1+age/365)</td><td>3 years vs new → ×' + age3y.toFixed(2) + '</td><td>Dropping age: ' + delta(noAge) + '</td><td>Tracking age barely prices tokenised protocols, so value weights it lightly. Age still drives farm readiness and plan length, where survival without a token genuinely matters.</td></tr>' +
        '<tr><td><strong>Chain breadth</strong> — tested, excluded</td><td>—</td><td>Adding ln(1+chains): ' + delta(withBreadth) + '</td><td>Breadth did not earn its place in value. It remains in readiness scoring and in the second-chain farm step.</td></tr>' +
        '</tbody></table></div></div>' +
      '<div class="card"><h3>What the board is</h3><ul>' +
        '<li>Every pre-token protocol passing the watchlist exclusion rule: <strong>' + meta.ranked + ' rows</strong>, watchlist ' + meta.watchlist + '/' + meta.watchlist + ' covered, plus ' + rows.filter(function (r) { return !r.on_watchlist; }).length + ' beyond it (' + rows.filter(function (r) { return r.tvl_usd < meta.floor_usd; }).length + ' below the ' + money(meta.floor_usd) + ' floor).</li>' +
        '<li>Ranked by implied value only. Readiness, filters and sorts are reader tools; rank never moves for them.</li>' +
        '<li>Tokenised protocols (' + meta.tokenised + ') are comparables and context, never rows. Set-aside products (' + meta.set_aside + ') are counted with reasons in Analysis.</li></ul></div>' +
      '<div class="card"><h3>Limits, stated plainly</h3><ul>' +
        '<li>One frozen DefiLlama snapshot (' + meta.as_of + '). TVL moves daily; this board does not.</li>' +
        '<li>“Records no token” is a statement about DefiLlama\'s record, not proof a protocol has no token.</li>' +
        '<li>Market cap also depends on supply, unlocks, revenue and demand — none in the snapshot. The model prices the TVL record, nothing else.</li>' +
        '<li>Age is DefiLlama\'s tracking start, not a protocol\'s birth; ' + rows.filter(function (r) { return r.age_days === null; }).length + ' board rows report no date and carry the fitted unreported-age offset.</li>' +
        '<li>One week of growth is noisy. The tanh squash and tide-relative form limit the damage; they do not remove it.</li>' +
        '<li>Farm plans assume a token may reward genuine use. Some protocols never issue one; farm only with funds you can leave at risk.</li></ul></div>' +
      '</div>';
  }

  renderBoard();
  window.__radarReady = true;
})();
