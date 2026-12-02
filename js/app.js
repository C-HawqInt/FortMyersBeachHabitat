/* Fort Myers Beach habitat change dashboard (C-HAWQ).
   Everything on the page is drawn from the JSON files in data/, which pipeline/build.py writes.
   Adding a survey year means rerunning the pipeline: years, periods, tables and map options update on their own. */
{
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (v, d = 0) => Number(v).toLocaleString('en-US', {maximumFractionDigits: d, minimumFractionDigits: d});
const sgn = v => (v > 0 ? '+' : '') + fmt(v);

const C = {Continuous:'#3f886c', Patchy:'#a4cfbc', Gain:'#3f886c', Loss:'#b4331f', Stable:'#8edcee',
  'Thinned (Continuous to Patchy)':'#d98e1a', 'Thickened (Patchy to Continuous)':'#255241'};
const PER = ['#eff6f2','#a4cfbc','#5ba988','#3f886c','#255241','#163a2c','#0d241b'];
const TR = {'Strong loss':'#b4331f', 'Loss':'#e8a596', 'Little change':'#d9dde6', 'Gain':'#a4cfbc', 'Strong gain':'#255241'};
const OY = {'Mapped both years':'#1f396d', '1999 only':'#b4331f', '2021 only':'#48c5e3'};

const D = {};
let YEARS = [], PERIODS = [];
const st = {mode:'year', view:'single', year:null, left:null, right:null, period:null, frac:0.5};
const files = ['stats','land','sav','change','persist','grid','oyster'];
let done = 0;
const load = f => fetch('data/' + f + '.json').then(r => { if (!r.ok) throw new Error(f); return r.json(); })
  .then(j => { D[f] = j; $('#status').textContent = 'Loading map layers… ' + (++done) + ' of ' + files.length; });
Promise.all(files.map(load)).then(init).catch(e => {
  $('#status').textContent = 'A map layer did not load (' + e.message + '). Refresh the page to try again.';
});

/* ---------- summary, charts and tables ---------- */
function init() {
  const S = D.stats;
  YEARS = [...new Set(S.areas.map(r => +r.YEAR))].sort((a, b) => a - b);
  PERIODS = S.change.map(r => r.PERIOD);
  const first = YEARS[0], last = YEARS[YEARS.length - 1];
  st.year = last; st.left = YEARS[YEARS.length - 2]; st.right = last;
  st.period = PERIODS[PERIODS.length - 2] || PERIODS[0];
  const ch = Object.fromEntries(S.change.map(r => [r.PERIOD, r]));
  const sg = y => S.areas.filter(r => r.YEAR == y && r.HABITAT_DE.startsWith('Seagrass')).reduce((a, r) => a + r.ACRES, 0);
  const cont = y => (S.areas.find(r => r.YEAR == y && r.HABITAT_DE === 'Seagrass - Continuous') || {ACRES:0}).ACRES;
  D.sg = sg;
  const persAll = S.persist.find(r => r.YEARS_PRESENT == YEARS.length);
  const oy = Object.fromEntries(S.oysters.map(r => [r.METRIC, r.VALUE]));
  const whole = ch[first + '-' + last], latest = ch[PERIODS[PERIODS.length - 2]];
  const k = [[fmt(sg(last)), 'acres of seagrass mapped in ' + last],
    [sgn(whole.NET_PCT) + '%', 'net change since ' + first],
    [fmt(latest.NET_AC), 'acres net change, ' + latest.PERIOD.replace('-', ' to ')],
    [fmt(persAll ? persAll.ACRES : 0), 'acres present in all ' + YEARS.length + ' surveys'],
    [fmt(oy['Oyster area mapped, 2021 (FWC oysters_estero_2021)']) + ' ac', 'oyster reef mapped in 2021']];
  $('#kpis').innerHTML = k.map(([v, l]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('#cs99').textContent = fmt(cont(first) / sg(first) * 100) + '%';
  $('#cs21').textContent = fmt(cont(last) / sg(last) * 100) + '%';

  const mx = Math.max(...YEARS.map(sg));
  $('#bars').innerHTML = YEARS.map(y => `<div class="row"><span>${y}</span><div class="trk" title="${y}: ${fmt(sg(y))} acres"><i style="width:${cont(y) / mx * 100}%;background:var(--green)"></i><i style="width:${(sg(y) - cont(y)) / mx * 100}%;background:var(--green3)"></i></div><span>${fmt(sg(y))} ac</span></div>`).join('');
  const gm = Math.max(...S.change.map(r => Math.max(r.GAIN_AC, r.LOSS_AC)));
  $('#gl').innerHTML = S.change.map(r => `<div class="row" title="${r.PERIOD}: lost ${fmt(r.LOSS_AC)} ac, gained ${fmt(r.GAIN_AC)} ac"><span>${r.PERIOD}</span><div class="l"><i style="width:${r.LOSS_AC / gm * 100}%"></i></div><div class="r"><i style="width:${r.GAIN_AC / gm * 100}%"></i></div><span>${sgn(r.NET_AC)}</span></div>`).join('');

  const t = Object.fromEntries(S.trend.map(r => [r.TEST.split(' ')[0], r]));
  const ts = t['Theil-Sen'], mk = S.trend.find(r => r.TEST.startsWith('Mann'));
  $('#trendtxt').textContent = `Across the ${YEARS.length} surveys, seagrass changed by about ${fmt(ts.SLOPE_AC_PER_YR)} acres a year on the median (Theil-Sen) slope, but the range of plausible slopes runs from ${fmt(ts.CI_LOW)} to ${sgn(ts.CI_HIGH)} acres a year. The record shows a rise to 2014 and a drop to 2021, not a steady trend. ${YEARS.length} data points cannot confirm a trend statistically; more frequent surveys would.`;
  $('#trendtab tbody').innerHTML = [['Linear regression', fmt(t.OLS.SLOPE_AC_PER_YR, 1) + ' ac/yr, R² ' + fmt(t.OLS.R2, 2), t.OLS.P],
    ['Theil-Sen slope', fmt(ts.SLOPE_AC_PER_YR, 1) + ' ac/yr', ''], ['Mann-Kendall', 'tau ' + fmt(mk.R2, 2), mk.P]]
    .map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${r[2] === '' ? '–' : fmt(r[2], 2)}</td></tr>`).join('');
  $('#gridtab tbody').innerHTML = S.grid.map(r => `<tr><td>${esc(r.PERIOD)}</td><td>${r.CELLS_GAINED}</td><td>${r.CELLS_LOST}</td><td>${fmt(r.MEAN_COVER_START_PCT)}% → ${fmt(r.MEAN_COVER_END_PCT)}%</td><td>${fmt(r.EFFECT_r, 2)}</td><td>${r.WILCOXON_P < 0.001 ? '&lt;0.001' : fmt(r.WILCOXON_P, 3)}</td></tr>`).join('');

  const o99 = oy['Oyster area mapped, 1999 (SFWMD land cover)'], o21 = oy['Oyster area mapped, 2021 (FWC oysters_estero_2021)'];
  $('#oytxt').textContent = `Surveyors mapped ${fmt(o99)} acres of oyster reef in 1999 and ${fmt(o21)} acres in 2021. ${fmt(oy['1999 beds with a 2021 bed within 10 m'])}% of the 1999 beds still have a mapped bed within 10 m, so most reefs seen in 1999 were still there in 2021.`;
  const rows = [['Reef mapped in 1999', fmt(o99, 1) + ' ac'], ['Reef mapped in 2021', fmt(o21, 1) + ' ac'],
    ['Beds, 1999 / 2021', fmt(oy['Number of beds 1999']) + ' / ' + fmt(oy['Number of beds 2021'])],
    ['Mapped in both years', fmt(oy['Area mapped in both years (persistent)'], 1) + ' ac'],
    ['1999 only (check for loss)', fmt(oy['Area mapped in 1999 only (not in 2021)'], 1) + ' ac'],
    ['2021 only (mostly new detail)', fmt(oy['Area mapped in 2021 only (not in 1999)'], 1) + ' ac'],
    ['1999 beds with a 2021 bed within 10 m', fmt(oy['1999 beds with a 2021 bed within 10 m']) + '%']];
  $('#oytab tbody').innerHTML = rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('');

  buildMap(S);
  $('#status').textContent = 'Drag to pan, scroll or use + and − to zoom, and select an area for its details.';
}

/* ---------- map ---------- */
let map, lay, layL, layR, rendL, rendR, divider, tagL, tagR;
function home() { const b = D.stats.bounds; map.fitBounds([[b[1], b[0]], [b[3], b[2]]]); }
function buildMap() {
  map = L.map('map', {preferCanvas:true, zoomAnimation:false, markerZoomAnimation:false, fadeAnimation:false,
    attributionControl:false, zoomSnap:0.25, minZoom:10, maxZoom:18});
  home();
  L.control.scale({imperial:true, metric:false}).addTo(map);
  const N = L.control({position:'topright'});
  N.onAdd = () => { const d = L.DomUtil.create('div', 'compass'); d.textContent = 'N ↑'; return d; };
  N.addTo(map);
  const dark = document.documentElement.dataset.theme === 'dark' ||
    (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  L.geoJSON(D.land, {interactive:false, style:{fillColor: dark ? '#24314d' : '#e3e6ec', fillOpacity:1, color:'#b7bfcf', weight:0.8}}).addTo(map);

  // Swipe: two panes, each with its own canvas, clipped at the divider.
  map.createPane('swL').style.zIndex = 410; map.createPane('swR').style.zIndex = 411;
  rendL = L.canvas({pane:'swL'}); rendR = L.canvas({pane:'swR'});
  divider = L.DomUtil.create('div', 'swipe', map.getContainer());
  divider.innerHTML = '<button type="button" aria-label="Drag to compare years. Use the left and right arrow keys to move.">‹›</button>';
  tagL = L.DomUtil.create('div', 'swtag l', map.getContainer());
  tagR = L.DomUtil.create('div', 'swtag r', map.getContainer());
  const handle = divider.querySelector('button');
  L.DomEvent.disableClickPropagation(divider);
  let dragging = false;
  const moveTo = clientX => {
    const r = map.getContainer().getBoundingClientRect();
    st.frac = Math.min(0.98, Math.max(0.02, (clientX - r.left) / r.width)); clip();
  };
  handle.addEventListener('pointerdown', e => { dragging = true; handle.setPointerCapture(e.pointerId); map.dragging.disable(); e.preventDefault(); });
  handle.addEventListener('pointermove', e => { if (dragging) moveTo(e.clientX); });
  const stop = () => { dragging = false; map.dragging.enable(); };
  handle.addEventListener('pointerup', stop); handle.addEventListener('pointercancel', stop);
  handle.addEventListener('keydown', e => {
    const step = e.shiftKey ? 0.1 : 0.03;
    if (e.key === 'ArrowLeft') { st.frac = Math.max(0.02, st.frac - step); clip(); e.preventDefault(); }
    if (e.key === 'ArrowRight') { st.frac = Math.min(0.98, st.frac + step); clip(); e.preventDefault(); }
  });
  map.on('move zoom resize viewreset', clip);

  document.querySelectorAll('#tabs button').forEach(bt => bt.addEventListener('click', () => {
    st.mode = bt.dataset.m;
    document.querySelectorAll('#tabs button').forEach(x => x.setAttribute('aria-pressed', x === bt));
    render(true);
  }));
  render(false);
}
function clip() {
  const on = st.mode === 'year' && st.view === 'swipe';
  divider.style.display = tagL.style.display = tagR.style.display = on ? '' : 'none';
  if (!on) return;
  const size = map.getSize(), nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
  const x = nw.x + size.x * st.frac;
  map.getPane('swL').style.clip = `rect(${nw.y}px, ${x}px, ${se.y}px, ${nw.x}px)`;
  map.getPane('swR').style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${x}px)`;
  divider.style.left = (size.x * st.frac) + 'px';
}

const pop = (title, lines) => `<div class="tip"><b>${esc(title)}</b><br>${lines.map(esc).join('<br>')}</div>`;
function seg(el, items, cur, on, label) {
  el.innerHTML = (label ? `<p class="seglabel">${esc(label)}</p>` : '') + '<div class="seg">' +
    items.map(v => `<button type="button" aria-pressed="${v == cur}" data-v="${esc(v)}">${esc(v)}</button>`).join('') + '</div>';
  el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { on(b.dataset.v); render(false); }));
}
function legend(items) {
  $('#legend').innerHTML = items.map(([c, l, v]) => `<li><i style="background:${c}"></i>${esc(l)}${v != null ? `<em>${esc(v)}</em>` : ''}</li>`).join('');
}
const savYear = y => ({type:'FeatureCollection', features: D.sav.features.filter(f => f.properties.year == y)});
const savStyle = f => ({fillColor:C[f.properties.cls], fillOpacity:.9, color:C[f.properties.cls], weight:.5});
const savTip = p => pop(p.cls + ' seagrass, ' + p.year, [fmt(p.ac) + ' acres in the study area']);
const acOf = (fc, cls) => (fc.features.find(f => f.properties.cls === cls) || {properties:{ac:0}}).properties.ac;

function render(refit) {
  [lay, layL, layR].forEach(l => l && map.removeLayer(l)); lay = layL = layR = null;
  const S = D.stats, ctl = $('#seg'), ctl2 = $('#seg2');
  ctl.innerHTML = ''; ctl2.innerHTML = ''; $('#legend').innerHTML = '';
  let fc, style, tip;
  if (st.mode === 'year') {
    ctl.innerHTML = `<div class="mode" role="group" aria-label="Map type"><button type="button" data-v="single" aria-pressed="${st.view === 'single'}">One year</button><button type="button" data-v="swipe" aria-pressed="${st.view === 'swipe'}">Swipe to compare</button></div><div id="segA"></div><div id="segB"></div>`;
    ctl.querySelectorAll('.mode button').forEach(b => b.addEventListener('click', () => { st.view = b.dataset.v; render(false); }));
    if (st.view === 'single') {
      $('#ptitle').textContent = 'Seagrass in ' + st.year;
      seg($('#segA'), YEARS, st.year, v => st.year = +v);
      $('#pdesc').textContent = 'Continuous beds cover most of the bottom; patchy beds are scattered shoots with bare sand between. Switch years to watch beds shift across the Estero Bay flats.';
      fc = savYear(st.year); style = savStyle; tip = savTip;
      legend(['Continuous', 'Patchy'].map(c => [C[c], c, fmt(acOf(fc, c)) + ' ac']));
    } else {
      $('#ptitle').textContent = `Compare ${st.left} and ${st.right}`;
      seg($('#segA'), YEARS, st.left, v => st.left = +v, 'Left side');
      seg($('#segB'), YEARS, st.right, v => st.right = +v, 'Right side');
      const a = D.sg(st.left), b = D.sg(st.right);
      $('#pdesc').textContent = `Drag the round handle across the map to wipe between surveys, as with the Swipe tool in ArcGIS Pro. Total seagrass went from ${fmt(a)} acres in ${st.left} to ${fmt(b)} acres in ${st.right} (${sgn(b - a)} acres).`;
      const fa = savYear(st.left), fb = savYear(st.right);
      layL = L.geoJSON(fa, {style:savStyle, renderer:rendL, pane:'swL'}).bindPopup(l => savTip(l.feature.properties)).addTo(map);
      layR = L.geoJSON(fb, {style:savStyle, renderer:rendR, pane:'swR'}).bindPopup(l => savTip(l.feature.properties)).addTo(map);
      tagL.textContent = '◀ ' + st.left; tagR.textContent = st.right + ' ▶';
      legend([[C.Continuous, 'Continuous'], [C.Patchy, 'Patchy']]);
      ctl2.innerHTML = `<table class="cmp"><thead><tr><th>Acres</th><th>${st.left}</th><th>${st.right}</th><th>Change</th></tr></thead><tbody>` +
        ['Continuous', 'Patchy'].map(c => `<tr><td>${c}</td><td>${fmt(acOf(fa, c))}</td><td>${fmt(acOf(fb, c))}</td><td>${sgn(acOf(fb, c) - acOf(fa, c))}</td></tr>`).join('') +
        `<tr><td><b>Total</b></td><td><b>${fmt(a)}</b></td><td><b>${fmt(b)}</b></td><td><b>${sgn(b - a)}</b></td></tr></tbody></table>`;
      if (refit) home();
      clip(); return;
    }
  } else if (st.mode === 'change') {
    $('#ptitle').textContent = 'Gain and loss, ' + st.period.replace('-', ' to ');
    seg(ctl, PERIODS, st.period, v => st.period = v);
    const r = S.change.find(x => x.PERIOD === st.period);
    $('#pdesc').textContent = `${fmt(r.GAIN_AC)} acres gained and ${fmt(r.LOSS_AC)} acres lost, for a net change of ${sgn(r.NET_AC)} acres (${r.NET_PCT > 0 ? '+' : ''}${fmt(r.NET_PCT, 1)}%). ${fmt(r.PCT_OF_START_RETAINED)}% of the starting seagrass was still mapped at the end.`;
    fc = {type:'FeatureCollection', features: D.change.features.filter(f => f.properties.p === st.period)};
    style = f => ({fillColor:C[f.properties.c], fillOpacity: f.properties.c === 'Stable' ? .55 : .9, color:C[f.properties.c], weight:.4});
    tip = p => pop(p.c, [p.p.replace('-', ' to '), fmt(p.ac) + ' acres in this class']);
    const sum = c => fc.features.filter(f => f.properties.c === c).reduce((a, f) => a + f.properties.ac, 0);
    legend(['Gain', 'Loss', 'Stable', 'Thinned (Continuous to Patchy)', 'Thickened (Patchy to Continuous)'].map(c => [C[c], c, fmt(sum(c)) + ' ac']));
  } else if (st.mode === 'persist') {
    $('#ptitle').textContent = 'How many surveys found seagrass';
    $('#pdesc').textContent = `Darker green marks the most reliable beds: seagrass mapped in every survey from ${YEARS[0]} to ${YEARS[YEARS.length - 1]}. These are the best candidates for protection, while beds seen only once or twice are the most changeable.`;
    fc = D.persist; style = f => ({fillColor:PER[f.properties.n - 1], fillOpacity:.95, color:PER[f.properties.n - 1], weight:.4});
    tip = p => pop(`Seagrass in ${p.n} of ${YEARS.length} surveys`, [fmt(p.ac) + ' acres in this class']);
    legend(D.persist.features.map(f => [PER[f.properties.n - 1], f.properties.n + (f.properties.n > 1 ? ' surveys' : ' survey'), fmt(f.properties.ac) + ' ac']));
  } else if (st.mode === 'grid') {
    $('#ptitle').textContent = 'Seagrass trend by 250 m square';
    $('#pdesc').textContent = 'Each square shows the trend in seagrass cover across all surveys (median Theil-Sen slope). "Strong" means a change of 25 percentage points or more over the record. Select a square to see its cover in each survey.';
    fc = D.grid; style = f => ({fillColor:TR[f.properties.t], fillOpacity:.8, color:'#ffffff', weight:.4});
    tip = p => pop(p.t, [YEARS.map(y => y + ': ' + fmt(p['COVER_' + y]) + '%').join(' · '), `Change ${YEARS[0]} to ${YEARS[YEARS.length - 1]}: ${sgn(p.net)} points`]);
    const cnt = c => D.grid.features.filter(f => f.properties.t === c).length;
    legend(Object.keys(TR).map(c => [TR[c], c, cnt(c) + ' squares']));
  } else {
    $('#ptitle').textContent = 'Oyster reef, 1999 and 2021';
    $('#pdesc').textContent = 'Beds are small, so zoom in along the mangrove shorelines of Estero Bay. Red marks reef mapped in 1999 that the 2021 survey did not find.';
    fc = D.oyster; style = f => ({fillColor:OY[f.properties.c], fillOpacity:.95, color:OY[f.properties.c], weight:1.2});
    tip = p => pop(p.c, [fmt(p.ac, 1) + ' acres in this class']);
    legend(D.oyster.features.map(f => [OY[f.properties.c], f.properties.c, fmt(f.properties.ac, 1) + ' ac']));
  }
  clip();
  lay = L.geoJSON(fc, {style}).bindPopup(l => tip(l.feature.properties)).addTo(map);
  if (refit && st.mode === 'oyster') map.fitBounds(lay.getBounds(), {padding:[10, 10]});
  else if (refit) home();
}
}
