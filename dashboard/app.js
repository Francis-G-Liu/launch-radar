// Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the board, the filters and one protocol's detail
// view. No network: every byte it shows is in data.js.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) { document.getElementById('meta').textContent = 'No radar data found.'; return; }
  var rows = DATA.rows;

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function ageText(days) {
    if (days === null || days === undefined) return '—';
    if (days < 30) return days + 'd';
    var y = Math.floor(days / 365), m = Math.floor((days % 365) / 30);
    return y > 0 ? y + 'y ' + m + 'm' : m + 'mo';
  }
  function growthCell(v) {
    if (v === null || v === undefined) return '<td class="num">—</td>';
    var cls = v >= 0 ? 'up' : 'down';
    return '<td class="num ' + cls + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</td>';
  }

  // Header, stats, filter options.
  var meta = DATA.meta;
  $('meta').textContent = 'Snapshot: ' + meta.as_of + ' · ' + meta.source.replace('DefiLlama ', '') +
    ' · ' + meta.protocols + ' protocols scanned · ' + meta.pre_token + ' record no token · watchlist floor $' +
    (meta.floor_usd / 1e6) + 'M';
  $('global-mult').textContent = meta.global_multiple.toFixed(2);
  var watchCount = rows.filter(function (r) { return r.on_watchlist; }).length;
  $('stats').innerHTML = [
    ['<b>' + meta.protocols + '</b><span>protocols in the snapshot</span>'],
    ['<b>' + meta.pre_token + '</b><span>record no token</span>'],
    ['<b>' + watchCount + ' / ' + meta.watchlist + '</b><span>watchlist covered</span>'],
    ['<b>' + rows.length + '</b><span>rows on this board</span>'],
  ].map(function (c) { return '<div class="stat">' + c[0] + '</div>'; }).join('');

  var cats = [], chains = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  cats.forEach(function (c) { $('cat').appendChild(new Option(c, c)); });
  chains.forEach(function (c) { $('chain').appendChild(new Option(c, c)); });

  // Multiples and live comparables.
  $('multiples').querySelector('tbody').innerHTML = DATA.multiples.map(function (m) {
    return '<tr><td>' + esc(m.category) + '</td><td class="num">' + m.multiple.toFixed(2) + '×</td><td class="num">' + m.n + '</td><td class="num">' + Math.round(m.credibility * 100) + '%</td></tr>';
  }).join('');
  $('live').querySelector('tbody').innerHTML = DATA.live.map(function (p) {
    return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category || '—') + '</td><td class="num">' + money(p.tvl_usd) +
      '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + p.ratio.toFixed(2) + '×</td></tr>';
  }).join('');

  // Board: filter, sort, render.
  var selected = null;
  function filtered() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('cat').value, chain = $('chain').value, watch = $('watch').checked;
    var list = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      if (cat && r.category !== cat) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (watch && !r.on_watchlist) return false;
      return true;
    });
    var sort = $('sort').value;
    if (sort === 'tvl') list.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    else if (sort === 'growth') list.sort(function (a, b) { return (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d); });
    else if (sort === 'age') list.sort(function (a, b) { return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days); });
    else list.sort(function (a, b) { return a.rank - b.rank; });
    return list;
  }
  function render() {
    var list = filtered();
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols shown' +
      ($('watch').checked ? ' (watchlist only)' : '') + '. Click a row for its detail and farm plan.';
    $('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td>' + esc(r.name) + (r.on_watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<span class="sub">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        growthCell(r.change_7d) +
        '<td class="num">' + money(r.implied_value_usd) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td></tr>';
    }).join('');
  }
  function showDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var box = $('detail');
    if (!r) { box.hidden = true; selected = null; render(); return; }
    selected = slug;
    var d = r.derivation;
    box.innerHTML =
      '<button class="close" id="close-detail">Close ×</button>' +
      '<h2>' + esc(r.name) + (r.on_watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="sub2">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) +
      ' · tracked since ' + (r.listed_at || 'unknown') + ' · rank #' + r.rank + ' of ' + rows.length + '</p>' +
      '<div class="figs">' +
      '<div class="fig"><b>' + moneyFull(r.implied_value_usd) + '</b><span>implied value</span></div>' +
      '<div class="fig"><b>' + moneyFull(r.tvl_usd) + '</b><span>TVL</span></div>' +
      '<div class="fig"><b>' + (r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</b><span>TVL change, 7 days (category ' + (d.tidePct >= 0 ? '+' : '') + d.tidePct.toFixed(1) + '%)</span></div>' +
      '<div class="fig"><b>' + ageText(r.age_days) + '</b><span>tracked, no token recorded</span></div>' +
      '</div>' +
      '<h3>How the implied value was worked out</h3>' +
      '<p class="deriv">' + moneyFull(d.tvl) + ' TVL × ' + d.multiple.toFixed(2) + '× ' + esc(d.multipleCategory) +
      ' multiple' + (d.multipleN ? ' (' + d.multipleN + (d.multipleN === 1 ? ' comparable' : ' comparables') + ', credibility ' + Math.round(d.multipleZ * 100) + '%)' : ' (global median)') +
      ' × ' + d.growthFactor.toFixed(2) + ' growth' + (d.relativeGrowthPct === null ? '' : ' (' + (d.relativeGrowthPct >= 0 ? '+' : '') + d.relativeGrowthPct.toFixed(1) + 'pts vs the category tide ' + (d.tidePct >= 0 ? '+' : '') + d.tidePct.toFixed(1) + '%)') +
      ' × ' + d.ageFactor.toFixed(2) + ' age × ' + d.breadthFactor.toFixed(2) +
      ' breadth = <strong>' + moneyFull(d.implied) + '</strong></p>' +
      '<h3>Farm plan — what to do about it</h3>' +
      '<ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="sub2">Steps are a starting plan, not financial advice. ' + esc(r.name) +
      ' records no token in the snapshot — that is not a promise it will issue one.</p>';
    box.hidden = false;
    $('close-detail').addEventListener('click', function () { location.hash = ''; });
    render();
    box.scrollIntoView({ block: 'nearest' });
  }
  function route() {
    var m = window.location.hash.match(/^#\/p\/(.+)$/);
    showDetail(m ? decodeURIComponent(m[1]) : null);
  }
  $('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) location.hash = '#/p/' + encodeURIComponent(tr.getAttribute('data-slug'));
  });
  ['q', 'cat', 'chain', 'sort', 'watch'].forEach(function (id) {
    $(id).addEventListener('input', render);
    $(id).addEventListener('change', render);
  });
  window.addEventListener('hashchange', route);
  render();
  route();
})();
