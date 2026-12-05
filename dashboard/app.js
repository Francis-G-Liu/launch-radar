// Launch Radar v5 — dashboard logic. Renders window.RADAR (written
// by main.ts from the sealed snapshot). No fetch, no framework.
//
// Model: ln(implied) = A + b1·ln(TVL) + b2·((ln TVL − 18.5)/2)²
// + family + category + g·tanh((7d − tide)/25) + t·(tide/10)
// + a·ln(1 + age/365) + m·(age unreported) + p·(category TVL pct).
// Conditional MEDIAN (L1 reweighted ridge) on the 128 tokenised
// protocols with a cap, penalties by 5-fold CV. LOO median
// |log err| 1.19 vs 1.27 for the previous Huber-mean model (same
// protocol); nested re-tuning check 1.20. Bands are local (own
// family's LOO residuals). Age fits near zero for value and
// drives readiness instead. Nothing here predicts a launch.
(function () {
'use strict';
var R = window.RADAR;
if (!R) return;
var rows = R.rows, fit = R.fit, meta = R.meta;
var bySlug = {}, compBySlug = {};
rows.forEach(function (r) { bySlug[r.slug] = r; });
R.comparables.forEach(function (c) { compBySlug[c.slug] = c; });
var maxImplied = rows.length ? rows[0].implied_value_usd : 1;
// formatting (own code: deterministic, locale-free)
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function commas(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function trim1(x) { return x.toFixed(2).replace(/0$/, '').replace(/\.$/, ''); }
function money(n) {
  if (n >= 1e9) return '$' + trim1(n / 1e9) + 'B';
  if (n >= 1e6) return '$' + trim1(n / 1e6) + 'M';
  if (n >= 1e3) return '$' + trim1(n / 1e3) + 'K';
  return '$' + commas(n);
}
function pct(x) { return x === null || x === undefined ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%'; }
function factor(x) { return '×' + x.toFixed(2); }
function ageText(days) {
  if (days === null || days === undefined) return 'unreported';
  if (days < 30) return days + 'd';
  if (days < 365) return Math.round(days / 30.4) + ' mo';
  var y = Math.floor(days / 365), m = Math.round((days - y * 365) / 30.4);
  return y + 'y' + (m > 0 ? ' ' + m + 'm' : '');
}
function medianOf(v) { var s = v.slice().sort((a, b) => a - b); var m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function $(id) { return document.getElementById(id); }
function each(list, fn) { Array.prototype.forEach.call(list, fn); }
function lineById(id) { return fit.backtest.filter((l) => l.id === id)[0]; }
function reasonLabel(code) {
  return { 'product-category': 'Product of a traded token (category)', 'versioned-name': 'Versioned product of a traded token', 'wrapped-or-staked-name': 'Wrapped/staked product name', 'exchange-named': 'Exchange-named product' }[code] || code;
}
function catName(r) { return r.category || 'Uncategorised'; }
function mn(a) { return Math.min.apply(null, a); }
function mx(a) { return Math.max.apply(null, a); }
function tw() { return '<div class="table-wrap"><table class="mini">'; }
// header, KPIs, picks
var full = lineById('v5-full'), nested = lineById('v5-nested'), v4line = lineById('v4-model');
var improvement = Math.round((1 - full.medianAbsLogErr / v4line.medianAbsLogErr) * 100);
$('snapline').textContent = 'Snapshot ' + meta.as_of + ' · ' + meta.source + ' · floor ' + money(meta.floor_usd);
$('kpis').innerHTML = [
  [commas(meta.protocols), 'protocols scanned', meta.tokenised + ' record a token'], [commas(meta.ranked), 'pre-token ranked', meta.pre_token + ' record no token'],
  [meta.watchlist + ' / ' + meta.watchlist, 'watchlist covered', 'all covered'], [commas(meta.comparables), 'comparables', 'with market cap'],
  [full.medianAbsLogErr.toFixed(2), 'LOO median |log err|', 'v4 model ' + v4line.medianAbsLogErr.toFixed(2) + ' · −' + improvement + '% · nested ' + nested.medianAbsLogErr.toFixed(2)],
  [money(meta.board_implied_total), 'implied total', 'sum over ' + meta.ranked + ' rows'], ].map(function (k, i) {
  return '<div class="kpi"><div class="v' + (i === 4 ? ' amber' : '') + '">' + k[0] + '</div><div class="l">' + k[1] + '</div><div class="s">' + k[2] + '</div></div>';
}).join('');
$('footline').textContent = 'Model ' + meta.model_version + ' · median-fitted on ' + meta.comparables + ' comparables · deterministic build (Node standard library only) · snapshot ' + meta.as_of + '.';
function pickCard(kicker, r, why) {
  return '<button type="button" class="pick" data-slug="' + esc(r.slug) + '"><div class="pk">' + kicker + '</div>' + '<div class="pn">#' + r.rank + ' ' + esc(r.name) + '</div>' + '<div class="pv">' + money(r.implied_value_usd) + ' implied · ' + r.derivation.effectiveMultiple.toFixed(2) + '× TVL · grade ' + r.band.grade + '</div>' + '<div class="pw">' + why + '</div></button>';
}
function renderPicks() {
  var top = rows[0];
  var farmNow = rows.filter((r) => r.readiness >= 70).sort((a, b) => b.implied_value_usd - a.implied_value_usd)[0] || rows[0];
  var early = rows.filter((r) => r.tvl_usd < meta.floor_usd)[0];
  var oldest = rows.filter((r) => r.on_watchlist && r.age_days !== null).sort((a, b) => b.age_days - a.age_days)[0];
  var cards = [
    pickCard('Highest implied value', top, money(top.tvl_usd) + ' TVL · ' + esc(top.category || 'Uncategorised') + '.'),
    pickCard('Farm now — value × readiness', farmNow, 'Readiness ' + farmNow.readiness + '/100 at top-tier value.'), ];
  if (early) cards.push(pickCard('Top early find', early, 'Below the ' + money(meta.floor_usd) + ' floor at ' + money(early.tvl_usd) + ' TVL.'));
  if (oldest) cards.push(pickCard('Longest-running watchlist', oldest, ageText(oldest.age_days) + ' tokenless — survival is the timing signal.'));
  $('picks').innerHTML = cards.join('');
  each($('picks').querySelectorAll('.pick'), function (el) {
    el.addEventListener('click', function () { openDetail(el.getAttribute('data-slug')); });
  });
}
// board: filters, segments, sorts
var state = { q: '', family: '', cat: '', chain: '', sort: 'rank', seg: '', selected: null, compare: [] };
function uniqueSorted(list) {
  var seen = {}, out = [];
  list.forEach(function (v) { if (!seen[v]) { seen[v] = 1; out.push(v); } });
  return out.sort();
}
function fillSelect(id, values) {
  values.forEach(function (v) {
    var opt = document.createElement('option');
    opt.value = v; opt.textContent = v;
    $(id).appendChild(opt);
  });
}
fillSelect('f-family', uniqueSorted(rows.map((r) => r.family)));
fillSelect('f-cat', uniqueSorted(rows.map((r) => r.category || 'Uncategorised')));
fillSelect('f-chain', uniqueSorted(rows.reduce((a, r) => a.concat(r.chains), [])));
function inSegment(r) {
  if (state.seg === 'watch') return r.on_watchlist;
  if (state.seg === 'early') return r.tvl_usd < meta.floor_usd;
  if (state.seg === 'hot') return r.derivation.relGrowth !== null && r.derivation.relGrowth > 0;
  if (state.seg === 'old') return r.age_days !== null && r.age_days >= 730;
  if (state.seg === 'solid') return r.band.grade !== 'C';
  return true;
}
function filteredRows() {
  var q = state.q.toLowerCase();
  var out = rows.filter(function (r) {
    if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
    if (state.family && r.family !== state.family) return false;
    if (state.cat && catName(r) !== state.cat) return false;
    if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
    return inSegment(r);
  });
  var key = {
    rank: (r) => r.rank, tvl: (r) => -r.tvl_usd, growth: (r) => -(r.derivation.relGrowth === null ? -999 : r.derivation.relGrowth),
    age: (r) => -(r.age_days === null ? -1 : r.age_days), readiness: (r) => -r.readiness, multiple: (r) => -r.derivation.effectiveMultiple,
    valuePerWeek: (r) => -(r.implied_value_usd / r.farm_totals.weeks), }[state.sort];
  return out.sort((a, b) => key(a) - key(b) || a.rank - b.rank);
}
function relChip(r) {
  var rel = r.derivation.relGrowth;
  if (r.change_7d === null) return '<span class="flat">—</span><div class="rel">no 7d data</div>';
  var cls = rel > 0.5 ? 'pos' : rel < -0.5 ? 'neg' : 'flat';
  return '<span class="' + cls + '">' + pct(r.change_7d) + '</span><div class="rel">' + pct(rel) + ' vs tide</div>';
}
function readyDots(score) {
  var on = Math.round(score / 20), html = '<span class="ready"><span class="dots">';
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
function gradeBadge(r) {
  return '<span class="grade ' + r.band.grade + '" title="Grade ' + r.band.grade + ' — ' + r.band.evidenceN + ' residuals">' + r.band.grade + '</span>';
}
function renderBoard() {
  var list = filteredRows();
  var segLabel = { '': '', watch: ' · watchlist only', early: ' · early < ' + money(meta.floor_usd), hot: ' · beating tide', old: ' · 2y+ tokenless', solid: ' · grade A/B' }[state.seg];
  $('countline').innerHTML = 'Showing <strong>' + list.length + '</strong> of ' + rows.length + ' ranked protocols' + segLabel + (state.sort !== 'rank' ? ' · sorted by ' + $('f-sort').selectedOptions[0].textContent.toLowerCase() : '') + '. Click a row for detail.';
  $('rows').innerHTML = list.map(function (r) {
    var d = r.derivation;
    var chains = r.chains.length ? r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') : '—';
    var checked = state.compare.indexOf(r.slug) >= 0 ? ' checked' : '';
    return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="selected"' : '') + '>' + '<td class="num rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</td>' + '<td><input type="checkbox" class="cmp" data-slug="' + esc(r.slug) + '"' + checked + ' aria-label="Compare ' + esc(r.name) + '"></td>' + '<td><div class="pname">' + esc(r.name) + '</div><div class="pslug">' + esc(r.slug) + badges(r) + '</div></td>' +
    '<td><div class="cat">' + esc(catName(r)) + '</div><div class="fam">' + esc(r.family) + '</div></td>' + '<td class="chains">' + esc(chains) + '</td>' + '<td class="num money">' + money(r.tvl_usd) + '</td>' + '<td class="num">' + relChip(r) + '</td>' +
    '<td class="num">' + ageText(r.age_days) + '</td>' + '<td class="num"><span class="money">' + money(r.implied_value_usd) + '</span>' + gradeBadge(r) + '<div class="rel">' + d.effectiveMultiple.toFixed(2) + '× TVL · ' + money(d.bandLo50) + '–' + money(d.bandHi50) + '</div>' + '<div class="bar"><i style="width:' + Math.max(2, Math.round(100 * Math.log10(r.implied_value_usd) / Math.log10(maxImplied))) + '%"></i></div></td>' +
    '<td class="num">' + readyDots(r.readiness) + '</td></tr>';
  }).join('');
  each($('rows').querySelectorAll('tr'), function (tr) {
    tr.addEventListener('click', function (ev) {
    if (ev.target.classList.contains('cmp')) return;
    openDetail(tr.getAttribute('data-slug'));
    });
  });
  each($('rows').querySelectorAll('.cmp'), function (box) {
    box.addEventListener('change', function () { toggleCompare(box.getAttribute('data-slug'), box.checked); });
  });
  renderRail(list);
  renderCompare();
}
// compare tray (up to three protocols side by side)
function toggleCompare(slug, on) {
  var i = state.compare.indexOf(slug);
  if (on && i < 0) { if (state.compare.length >= 3) { renderBoard(); return; } state.compare.push(slug); }
  else if (!on && i >= 0) state.compare.splice(i, 1);
  renderCompare();
}
function renderCompare() {
  var box = $('compare');
  if (!state.compare.length) { box.hidden = true; box.innerHTML = ''; return; }
  var sel = state.compare.map((s) => bySlug[s]).filter(Boolean);
  function bestIdx(fn, higher) {
    if (sel.length < 2) return -1;
    var bi = 0;
    sel.forEach(function (r, i) { if (higher ? fn(r) > fn(sel[bi]) : fn(r) < fn(sel[bi])) bi = i; });
    return bi;
  }
  var fields = [
    ['Implied value', (r) => money(r.implied_value_usd), (r) => r.implied_value_usd, true],
    ['50% band', (r) => money(r.derivation.bandLo50) + ' – ' + money(r.derivation.bandHi50), (r) => r.band.hi50 / r.band.lo50, false],
    ['Grade', (r) => r.band.grade + ' (' + r.band.evidenceN + ' residuals)', (r) => r.band.grade === 'A' ? 3 : r.band.grade === 'B' ? 2 : 1, true],
    ['TVL', (r) => money(r.tvl_usd), (r) => r.tvl_usd, true], ['7d vs tide', (r) => pct(r.derivation.relGrowth), (r) => r.derivation.relGrowth === null ? -999 : r.derivation.relGrowth, true],
    ['Age', (r) => ageText(r.age_days), (r) => r.age_days === null ? -1 : r.age_days, true], ['Readiness', (r) => r.readiness + ' / 100', (r) => r.readiness, true],
    ['Capital', (r) => '$' + commas(r.farm_totals.capital), (r) => r.farm_totals.capital, false],
    ['Est. fees', (r) => '$' + r.farm_totals.feesLo.toFixed(2) + '–$' + r.farm_totals.feesHi.toFixed(2), (r) => r.farm_totals.feesHi, false], ];
  var head = '<th></th>' + sel.map(function (r) {
    return '<th>#' + r.rank + ' ' + esc(r.name) + ' <button type="button" class="rm" data-slug="' + esc(r.slug) + '" title="Remove">×</button><div class="rel">' + esc(catName(r)) + ' · ' + esc(r.family) + '</div></th>';
  }).join('');
  var body = fields.map(function (f) {
    var bi = bestIdx(f[2], f[3]);
    return '<tr><th>' + f[0] + '</th>' + sel.map(function (r, i) {
    return '<td' + (i === bi ? ' class="best"' : '') + '>' + f[1](r) + '</td>';
    }).join('') + '</tr>';
  }).join('');
  box.hidden = false;
  box.innerHTML = '<div class="compare-card"><h3>Side-by-side — best highlighted</h3>' + '<div class="table-wrap" style="border:none"><table class="compare"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>' + '<p class="note">Bands overlap for most pairs — that is the honest answer. When close, prefer the narrower band.</p></div>';
  each(box.querySelectorAll('.rm'), function (btn) {
    btn.addEventListener('click', function () { toggleCompare(btn.getAttribute('data-slug'), false); renderBoard(); });
  });
}
// rail: distribution, family heat, early finds, tide watch
function histogramSvg(values, w, h) {
  if (!values.length) return '<p class="note">No rows in this filter.</p>';
  var logs = values.map((v) => Math.log10(v));
  var lo = mn(logs), hi = mx(logs);
  if (hi - lo < 0.5) hi = lo + 0.5;
  var bins = 12, counts = new Array(bins).fill(0);
  logs.forEach(function (x) { counts[Math.min(bins - 1, Math.floor(((x - lo) / (hi - lo)) * bins))]++; });
  var peak = mx(counts), bw = w / bins;
  var rects = counts.map(function (c, i) {
    var bh = peak ? (c / peak) * (h - 22) : 0;
    return '<rect x="' + (i * bw + 1).toFixed(1) + '" y="' + (h - 16 - bh).toFixed(1) + '" width="' + (bw - 2).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="#2dd4bf" opacity="' + (0.35 + 0.65 * (c / peak)).toFixed(2) + '"><title>' + c + ' protocols</title></rect>';
  }).join('');
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img">' + rects + '<text x="0" y="' + (h - 3) + '">' + money(Math.pow(10, lo)) + '</text>' + '<text x="' + w + '" y="' + (h - 3) + '" text-anchor="end">' + money(Math.pow(10, hi)) + '</text></svg>';
}
function miniList(list, valueFn) {
  return list.map(function (r) {
    return '<div class="minirow" data-slug="' + esc(r.slug) + '"><span class="mn">#' + r.rank + ' ' + esc(r.name) + '</span><span class="mv">' + valueFn(r) + '</span></div>';
  }).join('');
}
function renderRail(list) {
  $('rail-hist').innerHTML = histogramSvg(list.map((r) => r.implied_value_usd), 288, 104);
  $('rail-hist-note').textContent = list.length
    ? 'Median ' + money(medianOf(list.map((r) => r.implied_value_usd))) + ' · range ' + money(mn(list.map((r) => r.implied_value_usd))) + '–' + money(mx(list.map((r) => r.implied_value_usd))) + ' (log scale).'
    : '';
  var fams = {};
  list.forEach(function (r) { (fams[r.family] = fams[r.family] || []).push(r.implied_value_usd); });
  var famRows = Object.keys(fams).map(function (f) { return { f: f, med: medianOf(fams[f]), n: fams[f].length }; }) .sort((a, b) => b.med - a.med);
  var famMax = famRows.length ? famRows[0].med : 1;
  $('rail-families').innerHTML = famRows.map(function (x) {
    return '<div class="hbar"><span>' + esc(x.f) + ' (' + x.n + ')</span><span class="track"><i style="width:' + Math.max(3, Math.round(100 * x.med / famMax)) + '%"></i></span><span class="hv">' + money(x.med) + '</span></div>';
  }).join('');
  $('rail-early').innerHTML = miniList(rows.filter((r) => r.tvl_usd < meta.floor_usd).slice(0, 5), (r) => money(r.implied_value_usd) + ' · ' + r.derivation.effectiveMultiple.toFixed(2) + '× TVL');
  $('rail-tide').innerHTML = miniList(rows.filter((r) => r.derivation.relGrowth !== null)
    .slice().sort((a, b) => b.derivation.relGrowth - a.derivation.relGrowth).slice(0, 5), (r) => pct(r.derivation.relGrowth) + ' vs tide');
  $('rail-band-note').textContent = 'Range = local 50% band (middle half of family\'s LOO errors). Global ×' + fit.global_band.lo50.toFixed(2) + '–×' + fit.global_band.hi50.toFixed(2) + '.';
  ['rail-early', 'rail-tide'].forEach(function (id) {
    each($(id).querySelectorAll('.minirow'), function (el) {
    el.addEventListener('click', function () { openDetail(el.getAttribute('data-slug')); });
    });
  });
}
// detail view
function bandBar(r) {
  var d = r.derivation;
  var lo = Math.log10(Math.max(d.bandLo80, 1)), hi = Math.log10(Math.max(d.bandHi80, 2));
  var span = Math.max(hi - lo, 0.1);
  function pos(v) { return (((Math.log10(Math.max(v, 1)) - lo) / span) * 100).toFixed(1); }
  return '<div class="bandbar">' + '<span class="b80" style="left:' + pos(d.bandLo80) + '%;width:' + (pos(d.bandHi80) - pos(d.bandLo80)).toFixed(1) + '%"></span>' + '<span class="b50" style="left:' + pos(d.bandLo50) + '%;width:' + (pos(d.bandHi50) - pos(d.bandLo50)).toFixed(1) + '%"></span>' + '<span class="pt" style="left:' + pos(r.implied_value_usd) + '%"></span></div>' +
    '<div class="bandlabels"><span>' + money(d.bandLo80) + '</span><span>50% band ' + money(d.bandLo50) + '–' + money(d.bandHi50) + '</span><span>' + money(d.bandHi80) + '</span></div>' + '<p class="note">Amber: point value · teal: 50% · blue: 80%. From ' + r.band.evidenceN + ' LOO residuals in ' + esc(r.family) + ' (grade ' + r.band.grade + ').</p>';
}
function factorBar(label, f, note) {
  var up = f >= 1;
  var w = Math.min(100, Math.abs(Math.log(f)) / Math.log(3) * 100);
  return '<div class="wrow"><span>' + label + '<span class="wnote">' + note + '</span></span>' + '<span class="track"><i style="' + (up ? 'left:50%;background:#2dd4bf' : 'right:50%;background:#fb7185') + ';width:' + (w / 2).toFixed(1) + '%"></i></span>' + '<span class="wv">' + factor(f) + '</span></div>';
}
// Rank reasons from the row's fitted factors, caveat last.
function whyBullets(r) {
  var d = r.derivation;
  var items = [
    [Math.abs(Math.log(d.sizeValue / r.implied_value_usd)), 'Size anchors it: ' + money(r.tvl_usd) + ' TVL fits a ' + money(d.sizeValue) + ' base.'],
    [Math.abs(Math.log(d.familyFactor)), d.familyFactor >= 1
    ? 'Family (' + esc(r.family) + ') premium after size: ' + factor(d.familyFactor) + '.'
    : 'Family (' + esc(r.family) + ') discount after size: ' + factor(d.familyFactor) + '.'], [Math.abs(Math.log(d.relFactor)), d.relGrowth === null ? null
    : d.relFactor < 0.98 ? '7-day spike ' + pct(d.relGrowth) + ' above tide discounted (' + factor(d.relFactor) + ') until seasoned.'
    : d.relFactor > 1.02 ? 'Trailing tide (' + pct(d.relGrowth) + ') counts for it (' + factor(d.relFactor) + '): steady TVL is paid for.'
    : 'Growth near its tide (' + pct(d.relGrowth) + '): neutral.'],
    [Math.abs(Math.log(d.tideFactor)), d.tideFactor > 1.02 ? 'Rising tide (' + pct(d.tide) + ') premium (' + factor(d.tideFactor) + ').'
    : d.tideFactor < 0.98 ? 'Falling tide (' + pct(d.tide) + ') drags it (' + factor(d.tideFactor) + ').' : null],
    [Math.abs(Math.log(d.pctFactor)), d.tvlPctCat >= 0.9 ? 'Category leader (' + Math.round(d.tvlPctCat * 100) + 'th pct of TVL): premium ' + factor(d.pctFactor) + '.' : null],
    [Math.abs(Math.log(d.ageFactor)), r.age_days !== null && r.age_days >= 730 ? ageText(r.age_days) + ' tokenless value ≈ unchanged (age ≈ 0); readiness ' + r.readiness + '/100.' : null],
  ].filter((x) => x[1]).sort((a, b) => b[0] - a[0]).slice(0, 3);
  var caveat = r.band.grade === 'C'
    ? 'Caveat: grade C — only ' + r.band.evidenceN + ' residuals; 50% band ' + money(d.bandLo50) + '–' + money(d.bandHi50) + '. Rough claim.'
    : 'Local 50% band ' + money(d.bandLo50) + '–' + money(d.bandHi50) + ' (grade ' + r.band.grade + ', ' + r.band.evidenceN + ' residuals).';
  return items.map((x) => '<li>' + x[1] + '</li>').join('') + '<li>' + caveat + '</li>';
}
// Decade gridlines + axis labels shared by the three scatters.
function logGrid(x0, x1, y0, y1, X, Y, w, h, padL, padB, padT, padR) {
  var lines = '', labels = '';
  var d;
  for (d = Math.ceil(x0); d <= Math.floor(x1); d++) {
    lines += '<line x1="' + X(d) + '" y1="' + padT + '" x2="' + X(d) + '" y2="' + (h - padB) + '"/>';
    labels += '<text x="' + X(d) + '" y="' + (h - 6) + '" text-anchor="middle">' + money(Math.pow(10, d)) + '</text>';
  }
  for (d = Math.ceil(y0); d <= Math.floor(y1); d++) {
    lines += '<line x1="' + padL + '" y1="' + Y(d) + '" x2="' + (w - padR) + '" y2="' + Y(d) + '"/>';
    labels += '<text x="' + (padL - 5) + '" y="' + Y(d) + '" text-anchor="end" dy="3">' + money(Math.pow(10, d)) + '</text>';
  }
  return { lines: lines, labels: labels };
}
function openDetail(slug) {
  var r = bySlug[slug];
  if (!r) return;
  state.selected = slug;
  var d = r.derivation, ft = r.farm_totals;
  var peers = r.peers.map((s) => compBySlug[s]).filter(Boolean);
  var peerRows = peers.map(function (p) {
    return '<tr><td>' + esc(p.name) + '<div class="rel">' + esc(p.family) + '</div></td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + (p.mcap_usd / p.tvl_usd).toFixed(2) + '×</td><td class="num">' + money(p.loo) + '</td></tr>';
  }).join('');
  var steps = r.farm.map(function (s, i) {
      return '<div class="step"><span class="n">' + (i + 1) + '</span><div>' + esc(s.text) + '<div class="stepmeta">Cost: ' + esc(s.cost) + ' · Time: ' + esc(s.time) + '</div></div></div>';
    }).join('');
  var hot = d.relGrowth !== null && d.relGrowth >= 15;
  var perWeek = [];
    for (var w2 = 1; w2 <= ft.weeks; w2++) perWeek.push(Math.round(ft.sessions * w2 / ft.weeks) - Math.round(ft.sessions * (w2 - 1) / ft.weeks));
    var peakWk = mx(perWeek.concat([1]));
    var timeline = '';
  for (var wk = 1; wk <= ft.weeks; wk++) {
    var frac = ft.sessions ? perWeek[wk - 1] / peakWk : 0;
    timeline += '<div class="wk' + (hot && wk <= 2 ? ' now' : '') + '"><i style="height:' + Math.max(6, Math.round(frac * 100)) + '%"></i><span>W' + wk + '</span></div>';
  }
  var flags = '';
  if (r.on_watchlist) flags += '<span class="chip watch">WATCHLIST</span>';
  else if (r.tvl_usd < meta.floor_usd) flags += '<span class="chip early">EARLY</span>';
  if (hot) flags += '<span class="chip hot">HOT</span>';
  if (r.age_days !== null && r.age_days >= 730) flags += '<span class="chip solid">2Y+ TOKENLESS</span>';
  if (r.change_7d === null) flags += '<span class="chip warn">NO 7D DATA</span>';
  if (r.age_days === null) flags += '<span class="chip warn">NO AGE</span>';
  
  
  $('detail-body').innerHTML =
    '<div class="card"><div class="detail-head"><div>' + '<h2>#' + r.rank + ' ' + esc(r.name) + badges(r) + '</h2>' + '<p class="sub">' + esc(r.slug) + ' · ' + esc(catName(r)) + ' · ' + esc(r.family) + ' · ' + esc(r.chains.length ? r.chains.join(', ') : 'no chain listed') + '</p>' + '<div class="flags">' + flags + '</div></div>' +
    '<div class="valuebox"><div class="big">' + money(r.implied_value_usd) + '</div>' + '<div class="band">implied value · ' + d.effectiveMultiple.toFixed(2) + '× TVL · evidence grade ' + r.band.grade + '</div>' + '<div class="band">50% band ' + money(d.bandLo50) + ' – ' + money(d.bandHi50) + '</div></div></div>' + bandBar(r) + '</div>' +
    '<div class="detail-grid"><div>' + '<div class="card"><h3>How the value is built</h3><div class="waterfall">' + '<div class="wrow"><span>Size term — ' + 'at ' + money(r.tvl_usd) + ' TVL' + '</span><span class="track"><i style="left:0;width:100%;background:#2dd4bf"></i></span><span class="wv">' + money(d.sizeValue) + '</span></div>' + [['Family — ' + esc(r.family), d.familyFactor, 'pooled median price'],
     ['Category — ' + esc(catName(r)), d.categoryFactor, 'shrunk deviation from family'], ['Excess growth — ' + pct(d.relGrowth) + ' vs tide', d.relFactor, 'spiked TVL discounted'],
     ['Category tide — ' + pct(d.tide), d.tideFactor, 'tide premium (fitted +)'], ['Category rank — ' + Math.round(d.tvlPctCat * 100) + 'th pct of category TVL', d.pctFactor, 'leader premium'],
     ['Age — ' + ageText(r.age_days) + ' tokenless', d.ageFactor, 'age barely prices tokens']]
    .map((x) => factorBar(x[0], x[1], x[2])).join('') + '<div class="wrow"><span><strong>Implied value</strong></span><span class="track"><i style="left:0;width:100%;background:#f5b544"></i></span><span class="wv">' + money(r.implied_value_usd) + '</span></div>' + '</div><p class="note">Sensitivity: TVL +10% → ' + money(d.impliedTvlPlus10) + '; growth at tide → ' + money(d.impliedAtTide) + '.\'s own leave-one-out error for its family.</p></div>' + '<div class="card"><h3>Why this rank</h3><ul class="whylist">' + whyBullets(r) + '</ul></div>' +
    '<div class="card"><h3>Signals</h3><div class="siggrid">' + [['TVL', money(r.tvl_usd)], ['7-day change', pct(r.change_7d)], ['vs tide', pct(d.relGrowth)],
     ['No-token age', ageText(r.age_days)], ['Chains', r.chains.length], ['Farm readiness', r.readiness + ' / 100']]
    .map((x) => '<div class="sig"><div class="sl">' + x[0] + '</div><div class="sv">' + x[1] + '</div></div>').join('') + '</div><div class="meter"><i style="width:' + r.readiness + '%"></i></div>' + '<p class="note">Readiness: survival 35%, momentum vs tide 25%, size 20%, breadth 20%. Farm priority only.</p></div>' + '<div class="card"><h3>Market peers — nearest traded protocols</h3>'  +
    tw() + '<thead><tr><th>Comparable</th><th class="num">TVL</th><th class="num">Actual mcap</th><th class="num">Mcap/TVL</th><th class="num">Model LOO</th></tr></thead><tbody>' + peerRows + '</tbody></table></div>' + '<p class="note">Same family first, nearest TVL first. LOO excludes that peer.</p></div>' + '</div><div>' + '<div class="card"><h3>Farm plan — ' + ft.weeks + ' weeks, ' + ft.sessions + ' sessions</h3>' +
    '<div class="budget"><span class="pill">Capital: <b>$' + commas(ft.capital) + '</b></span>' + '<span class="pill">Est. fees: <b>$' + ft.feesLo.toFixed(2) + '–$' + ft.feesHi.toFixed(2) + '</b> (~' + ft.estTx + ' tx)</span>' + '<span class="pill">Cadence: <b>' + ft.sessionsPerWeek + '× / week</b></span>' + '<span class="pill">Hands-on: <b>≈ ' + ft.handsOnMinutes + ' min</b></span></div>' +
    '<div class="timeline">' + timeline + '</div><p class="note">One bar per week' + (hot ? '; amber = start now (beating its tide)' : '') + '. Spread activity is rewarded.</p>' + '<div class="steps">' + steps + '</div>' + '<p class="note">Scale down on a smaller budget; consistency beats size. One wallet, genuine use. Stop: step 6.</p></div>' + '</div></div>';
  showView('detail');
  renderBoard();
}
// Analysis
function sizeScatter() {
  var w = 560, h = 300, padL = 46, padB = 24, padT = 10, padR = 10;
  var all = R.comparables.concat(rows);
  var x0 = mn(all.map((r) => Math.log10(r.tvl_usd)));
  var x1 = mx(all.map((r) => Math.log10(r.tvl_usd)));
  var y0 = mn(R.comparables.map((c) => Math.log10(c.mcap_usd)).concat(rows.map((r) => Math.log10(r.implied_value_usd))));
  var y1 = mx(R.comparables.map((c) => Math.log10(c.mcap_usd)).concat(rows.map((r) => Math.log10(r.implied_value_usd))));
  function X(v) { return (padL + ((v - x0) / (x1 - x0)) * (w - padL - padR)).toFixed(1); }
  function Y(v) { return (h - padB - ((v - y0) / (y1 - y0)) * (h - padB - padT)).toFixed(1); }
  var path = '';
  for (var i = 0; i <= 40; i++) {
    var lt = x0 + ((x1 - x0) * i) / 40;
    var q = (lt * Math.LN10 - 18.5) / 2;
    var ly = (fit.intercept + fit.coef.lt * lt * Math.LN10 + fit.coef.lt2 * q * q) / Math.LN10;
    path += (i === 0 ? 'M' : 'L') + X(lt) + ' ' + Y(ly) + ' ';
  }
  var amber = R.comparables.map(function (c) {
    return '<circle cx="' + X(Math.log10(c.tvl_usd)) + '" cy="' + Y(Math.log10(c.mcap_usd)) + '" r="3" fill="#f5b544" opacity="0.75"><title>' + esc(c.category) + ' — actual ' + money(c.mcap_usd) + ' at ' + money(c.tvl_usd) + ' TVL</title></circle>';
  }).join('');
  var teal = rows.map(function (r) {
    return '<circle cx="' + X(Math.log10(r.tvl_usd)) + '" cy="' + Y(Math.log10(r.implied_value_usd)) + '" r="2.6" fill="#2dd4bf" opacity="0.7"><title>#' + r.rank + ' ' + esc(r.name) + ' — implied ' + money(r.implied_value_usd) + '</title></circle>';
  }).join('');
  var grid = logGrid(x0, x1, y0, y1, X, Y, w, h, padL, padB, padT, padR);
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img">' + grid.lines + '<path d="' + path + '" fill="none" stroke="#2dd4bf" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.8"/>' + amber + teal + grid.labels + '</svg>';
}
// Calibration: actual vs LOO predicted; ringed = board-relevant.
function calibChart() {
  var w = 560, h = 300, padL = 46, padB = 24, padT = 10, padR = 10;
  var lo = mn(R.comparables.map((c) => Math.min(Math.log10(c.mcap_usd), Math.log10(c.loo))));
  var hi = mx(R.comparables.map((c) => Math.max(Math.log10(c.mcap_usd), Math.log10(c.loo))));
  function X(v) { return (padL + ((v - lo) / (hi - lo)) * (w - padL - padR)).toFixed(1); }
  function Y(v) { return (h - padB - ((v - lo) / (hi - lo)) * (h - padB - padT)).toFixed(1); }
  function band(f) {
    return '<path d="M' + X(lo) + ' ' + Y(lo + f) + ' L' + X(hi) + ' ' + Y(hi + f) + '" stroke="#2dd4bf" stroke-width="1" opacity="0.35" stroke-dasharray="3 3"/>' + '<path d="M' + X(lo) + ' ' + Y(lo - f) + ' L' + X(hi) + ' ' + Y(hi - f) + '" stroke="#2dd4bf" stroke-width="1" opacity="0.35" stroke-dasharray="3 3"/>';
  }
  var dots = R.comparables.map(function (c) {
    var ring = c.relevant ? ' stroke="#e7edff" stroke-width="1.2"' : '';
    return '<circle cx="' + X(Math.log10(c.loo)) + '" cy="' + Y(Math.log10(c.mcap_usd)) + '" r="3.2" fill="#f5b544" opacity="0.8"' + ring + '><title>' + esc(c.category) + ' — predicted ' + money(c.loo) + ', actual ' + money(c.mcap_usd) + ' (×' + (c.mcap_usd / c.loo).toFixed(2) + ')</title></circle>';
  }).join('');
  var grid = logGrid(lo, hi, lo, hi, X, Y, w, h, padL, padB, padT, padR);
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img">' + grid.lines + '<path d="M' + X(lo) + ' ' + Y(lo) + ' L' + X(hi) + ' ' + Y(hi) + '" stroke="#8fa0c9" stroke-width="1.2"/>' + band(Math.log10(Math.exp(full.medianAbsLogErr))) + band(Math.log10(Math.exp(fit.global_band.hi80))) + dots + grid.labels +
    '<text x="' + (w - padR) + '" y="' + (h - 8) + '" text-anchor="end">predicted (LOO) →</text>' + '<text x="' + (padL - 6) + '" y="' + (padT + 4) + '" text-anchor="end">actual ↑</text></svg>';
}
function renderAnalysis() {
  $('an-scatter').innerHTML = sizeScatter();
  $('an-calib').innerHTML = calibChart();
  var famMax = mx(fit.families.map((f) => f.factor));
  $('an-families').innerHTML = fit.families.map(function (f) {
    return '<div class="hbar"><span>' + esc(f.family) + ' (' + f.comparables + ')</span><span class="track"><i style="width:' + Math.max(3, Math.round(100 * f.factor / famMax)) + '%"></i></span><span class="hv">×' + f.factor.toFixed(2) + '</span></div>';
  }).join('');
  var tides = fit.categories.filter((c) => c.tide !== null).sort((a, b) => b.tide - a.tide);
  var tideMax = mx(tides.map((c) => Math.abs(c.tide)).concat([1]));
  $('an-tides').innerHTML = tides.map(function (c) {
    var wdt = Math.min(50, Math.abs(c.tide) / tideMax * 50);
    var style = c.tide >= 0 ? 'left:50%;background:#2dd4bf;width:' + wdt.toFixed(1) + '%' : 'right:50%;background:#fb7185;width:' + wdt.toFixed(1) + '%';
    return '<div class="hbar"><span>' + esc(c.category) + '</span><span class="track"><i style="' + style + '"></i></span><span class="hv">' + pct(c.tide) + '</span></div>';
  }).join('');
  var beyondWatchlist = rows.filter((r) => !r.on_watchlist).length;
  var belowFloor = rows.filter((r) => r.tvl_usd < meta.floor_usd).length;
  var reasonRows = R.set_aside.by_reason.filter((x) => x.n > 0).map(function (x) {
      return '<li>' + esc(reasonLabel(x.reason)) + ': <strong>' + x.n + '</strong></li>';
    }).join('');
  var examples = R.set_aside.examples.map(function (e) {
    return '<tr><td>' + esc(e.name) + '</td><td>' + esc(e.category || '—') + '</td><td class="num">' + money(e.tvl_usd) + '</td><td>' + esc(reasonLabel(e.reason)) + '</td></tr>';
  }).join('');
  $('an-separation').innerHTML =
    '<div class="sepgrid">' + '<div class="sep"><div class="sv" style="color:#2dd4bf">' + meta.ranked + ' ranked</div><div class="sl">Pre-token, passes exclusion rule</div><ul>' + '<li>Watchlist: <strong>' + meta.watchlist + '</strong> (all covered)</li>' + '<li>Beyond the watchlist: <strong>' + beyondWatchlist + '</strong> (<strong>' + belowFloor + '</strong> below ' + money(meta.floor_usd) + ' floor)</li></ul></div>' +
    '<div class="sep"><div class="sv" style="color:#f5b544">' + meta.tokenised + ' already trading</div><div class="sl">Never ranked; market value shown</div><ul>' + '<li>With market cap (comparables): <strong>' + meta.comparables + '</strong></li>' + '<li>Token recorded, no cap: <strong>' + (meta.tokenised - meta.comparables) + '</strong></li></ul></div>' + '<div class="sep"><div class="sv" style="color:#fb7185">' + meta.set_aside + ' set aside</div><div class="sl">Pre-token, but a product of a traded token</div><ul>' + reasonRows + '</ul></div>' +
    '</div><div class="table-wrap" style="margin-top:12px"><table class="mini"><thead><tr><th>Largest set-aside</th><th>Category</th><th class="num">TVL</th><th>Reason</th></tr></thead><tbody>' + examples + '</tbody></table></div>' + '<p class="note">A product of a traded token is not a launch to come: neither ranked nor pricing the board.</p>';
  $('an-cat-body').innerHTML = fit.categories.map(function (c) {
    var board = c.boardRows;
    return '<tr><td>' + esc(c.category) + '</td><td>' + esc(c.family) + '</td><td class="num">' + '×' + c.factor.toFixed(2) + '</td><td class="num">' + c.comparables + '</td><td class="num">' + pct(c.tide) + '</td><td class="num">' + board + '</td></tr>';
  }).join('');
}
// Method
function renderMethod() {
  var c = fit.coef;
  var btRows = fit.backtest.map(function (l) {
    var cls = l.id === 'v5-full' ? ' class="hl"' : '';
    return '<tr' + cls + '><td>' + esc(l.label) + '</td><td class="num">' + l.medianAbsLogErr.toFixed(4) + '</td><td class="num">' + l.meanAbsLogErr.toFixed(4) + '</td><td class="num">' + l.spearman.toFixed(4) + '</td></tr>';
  }).join('');
  var cvRows = fit.cv.slice().sort((a, b) => a.meanAbsErr - b.meanAbsErr).slice(0, 5).map(function (x, i) {
    return '<tr' + (i === 0 ? ' class="hl"' : '') + '><td class="num">' + x.family + '</td><td class="num">' + x.category + '</td><td class="num">' + x.growthScale + '</td><td class="num">' + x.meanAbsErr.toFixed(4) + '</td><td>' + (i === 0 ? 'chosen' : '') + '</td></tr>';
  }).join('');
  function delta(l) { var m = l.medianAbsLogErr; return m.toFixed(4) + ' (' + (m >= full.medianAbsLogErr ? '+' : '') + Math.round((m / full.medianAbsLogErr - 1) * 100) + '% vs full)'; }
    var D = {}; fit.backtest.forEach((l) => { D[l.id] = delta(l); });
  var rel25 = Math.exp(c.tanhRel * Math.tanh(1));
  var tide10 = Math.exp(c.tideTerm);
  var age3y = Math.exp(c.logAge * Math.log(4));
  var gradeCounts = { A: 0, B: 0, C: 0 };
  rows.forEach(function (r) { gradeCounts[r.band.grade]++; });
  var thinCats = fit.categories.filter((x) => x.comparables >= 1 && x.comparables <= 2).length;
  var emptyCats = fit.categories.filter((x) => x.comparables === 0).length;
  $('method-body').innerHTML =
    '<div class="method-grid">' + '<div class="card wide"><h3>The fitted equation</h3>' + '<div class="equation">ln(implied) = <b>' + fit.intercept.toFixed(3) + '</b> + <b>' + c.lt.toFixed(3) + '</b>·ln(TVL) + <b>' + c.lt2.toFixed(3) + '</b>·((ln TVL − 18.5)/2)² + family + category + <b>' + c.tanhRel.toFixed(3) + '</b>·tanh((7d − tide)/25) + <b>' + c.tideTerm.toFixed(3) + '</b>·(tide/10) + <b>' + c.logAge.toFixed(3) + '</b>·ln(1+age/365) + <b>' + c.ageMissing.toFixed(3) + '</b>·age-unreported + <b>' + c.tvlPctCat.toFixed(3) + '</b>·category-TVL-percentile</div>' + '<p style="margin-top:10px"><strong>Conditional median</strong> fit — reweighted ridge minimising absolute log error on the ' + meta.comparables + ' tokenised protocols with a market cap. Family/category effects are ridge-shrunk (partial pooling); penalties per-term, chosen by 5-fold CV (27 grid points). Recomputed every run; no name special-cased.</p></div>' +
    '<div class="card"><h3>LOO backtest — ' + fit.backtest_n + ' comparables</h3>' + tw() + '<thead><tr><th>Model</th><th class="num">Median |log err|</th><th class="num">Mean |log err|</th><th class="num">Spearman</th></tr></thead><tbody>' + btRows + '</tbody></table></div>' + '<p>Each line refits without the held-out protocol. Headline picks penalties by 5-fold CV on all comparables (v4\'s protocol — apples-to-apples: v5 cuts median error <strong>' + improvement + '%</strong>. The nested line re-runs search per fold (' + nested.medianAbsLogErr.toFixed(4) + '), tuning optimism ~' + Math.round((nested.medianAbsLogErr / full.medianAbsLogErr - 1) * 100) + '%. On the ' + fit.backtest_relevant_n + ' board-relevant comparables v5 scores ' + fit.relevant_median.toFixed(4) + ' (nested ' + fit.nested_relevant_median.toFixed(4) + '). A log error of ' + full.medianAbsLogErr.toFixed(2) + ' ≈ typical prediction within ×' + Math.exp(full.medianAbsLogErr).toFixed(1) + ' of actual cap.</p></div>' + '<div class="card"><h3>Penalty search (5-fold CV, top 5 of 27)</h3>' +
    tw() + '<thead><tr><th class="num">λ family</th><th class="num">λ category</th><th class="num">growth ×</th><th class="num">CV mean |log err|</th><th></th></tr></thead><tbody>' + cvRows + '</tbody></table></div>' + '<p>Chosen: family ' + fit.penalties.family + ', category ' + fit.penalties.category + ', growth ' + fit.penalties.growth + ' (size/curve/age/pct fixed ' + fit.penalties.lt + '/' + fit.penalties.lt2 + '/' + fit.penalties.age + '/' + fit.penalties.pct + '). Category shrinkage is deliberate: ' + thinCats + ' categories have 1–2 comparables, ' + emptyCats + ' none.</p>' + '<h3 style="margin-top:16px">Why a median fit</h3><p>Some comparables pair a whole-token cap with a TVL slice (versioned pools, bridge collateral). A mean fit compromises with them; a median fit prices the typical protocol, leaving mismatches in the tail the bands show.</p></div>' + '<div class="card wide"><h3>Term by term — effect and evidence</h3>' +
    '<div class="table-wrap"><table class="mini evidence"><thead><tr><th>Term</th><th>Fitted effect</th><th>Evidence</th><th>Reading</th></tr></thead><tbody>' + '<tr><td><strong>Size curve</strong></td><td>elasticity ' + fit.elasticity_at.tvl10m.toFixed(2) + ' at $10M → ' + fit.elasticity_at.tvl1b.toFixed(2) + ' at $1B</td><td>Linear: ' + D['v5-linear-size'] + '</td><td>Mid-size TVL discounted most; elasticity rises with size.</td></tr>' + '<tr><td><strong>Family + category pooling</strong></td><td>family ' + mn(fit.families.map((f) => f.factor)).toFixed(2) + '×–' + mx(fit.families.map((f) => f.factor)).toFixed(2) + '×</td><td>No pooling: ' + D['v5-no-pooling'] + '</td><td>Governance scope prices it; pooling keeps thin categories honest.</td></tr>' + '<tr><td><strong>Growth, two terms</strong></td><td>beat tide by 25 → ×' + rel25.toFixed(2) + '; tide +10 → ×' + tide10.toFixed(2) + '</td><td>No growth: ' + D['v5-no-growth'] + '</td><td>Excess growth discounted; tide premium (fitted +). One term cannot say both.</td></tr>' +
    '<tr><td><strong>Category rank</strong></td><td>leader vs median → ×' + Math.exp(c.tvlPctCat * 0.5).toFixed(2) + '</td><td>Part of the gain over v4</td><td>Category leader premium raw size misses.</td></tr>' + '<tr><td><strong>Age without a token</strong></td><td>3y vs new → ×' + age3y.toFixed(2) + '</td><td>No age: ' + D['v5-no-age'] + '</td><td>Age barely prices value; drives readiness instead.</td></tr>' + '<tr><td><strong>Median vs mean</strong></td><td>—</td><td>Huber mean: ' + D['v5-huber'] + '</td><td>Median optimises the reported metric; no compromise with mismatches.</td></tr>' + '</tbody></table></div></div>' +
    '<div class="card"><h3>Bands &amp; evidence grades</h3><p>Bands come from each family\'s LOO residuals, topped up by nearest comparables, shrunk toward the global band (×' + fit.global_band.lo50.toFixed(2) + '–×' + fit.global_band.hi50.toFixed(2) + ' at 50%). <strong>A</strong>: 10+ comparables, band ≤×8 (' + gradeCounts.A + ' rows). <strong>B</strong>: 4+, ≤×12 (' + gradeCounts.B + '). <strong>C</strong>: thin/wide (' + gradeCounts.C + '). C-grade values are rough claims; the band is the honest part.</p></div>' + '<div class="card"><h3>What the board is</h3><ul>' + '<li>Every pre-token protocol passing the exclusion rule: <strong>' + meta.ranked + ' rows</strong>, watchlist ' + meta.watchlist + '/' + meta.watchlist + ', plus ' + rows.filter((r) => !r.on_watchlist).length + ' beyond it (' + rows.filter((r) => r.tvl_usd < meta.floor_usd).length + ' below the ' + money(meta.floor_usd) + ' floor).</li>' + '<li>Ranked by implied value only; readiness/segments/sorts/compare are reader tools.</li>' +
    '<li>Tokenised (' + meta.tokenised + ') comparables, never rows; set-aside (' + meta.set_aside + ') see Analysis.</li></ul></div>' + '<div class="card wide"><h3>Limits, stated plainly</h3><ul>' + '<li>One frozen snapshot (' + meta.as_of + '); TVL moves daily.</li>' + '<li>“Records no token” describes DefiLlama\'s record, not proof none exists.</li>' +
    '<li>Supply, unlocks, revenue, demand not in snapshot; bands show the cost.</li>' + '<li>Age = DefiLlama tracking start; ' + rows.filter((r) => r.age_days === null).length + ' rows undated.</li>' + '<li>One week of growth is noisy; tanh limits the damage.</li>' + '<li>Some never issue a token; farm only with funds you can leave at risk.</li></ul></div>' +
    '</div>';
}
// tabs & wiring
function showView(name) {
  ['board', 'detail', 'analysis', 'method'].forEach(function (v) {
    $('view-' + v).hidden = v !== name;
  });
each(tabs, function (t) {
    t.classList.toggle('active', t.getAttribute('data-view') === name);
  });
  
  window.scrollTo(0, 0);
}
var tabs = document.querySelectorAll('.tab');
each(tabs, function (t) {
  t.addEventListener('click', function () {
    var v = t.getAttribute('data-view');
    if (v === 'detail' && !state.selected) v = 'board';
    showView(v);
  });
});
$('detail-back').addEventListener('click', function () { showView('board'); });
$('f-q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
$('f-family').addEventListener('change', function (e) { state.family = e.target.value; renderBoard(); });
$('f-cat').addEventListener('change', function (e) { state.cat = e.target.value; renderBoard(); });
$('f-chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
$('f-sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
var segs = document.querySelectorAll('.chip-btn');
each(segs, function (btn) {
  btn.addEventListener('click', function () {
    state.seg = btn.getAttribute('data-seg');
    each(segs, function (b) { b.classList.toggle('active', b === btn); });
    renderBoard();
  });
});
renderPicks();
renderBoard();
renderAnalysis();
renderMethod();
})();


