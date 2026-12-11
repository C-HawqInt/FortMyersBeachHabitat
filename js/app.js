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
const st = {mode:'year', view:'single', year:null, left:null, right:null, period:null, frac:0.5,
  mview:'single', myear:null, mleft:null, mright:null, mperiod:null, mcmp:null};
let MYEARS = [], MPERIODS = [], MCMPS = [];
const files = ['stats','land','sav','change','persist','grid','oyster'];
let done = 0;
const load = f => fetch('data/' + f + '.json').then(r => { if (!r.ok) throw new Error(f); return r.json(); })
  .then(j => { D[f] = j; $('#status').textContent = 'Loading map layers… ' + (++done) + ' of ' + files.length; });
const ensure = names => Promise.all(names.filter(n => !D[n]).map(n => fetch('data/' + n + '.json').then(r => { if (!r.ok) throw new Error(n); return r.json(); }).then(j => { D[n] = j; })));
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

  if (S.mangroves) initMangroves(S.mangroves);
  buildMap(S);
  $('#status').textContent = HINT;
}


/* ---------- mangrove summary ---------- */
function initMangroves(M) {
  MYEARS = M.areas.map(r => +r.YEAR);
  MPERIODS = M.change.map(r => r.PERIOD);
  MCMPS = [...new Set(M.condition.map(r => r.COMPARISON))];
  st.myear = MYEARS[MYEARS.length - 1]; st.mleft = MYEARS[MYEARS.length - 2]; st.mright = st.myear;
  st.mperiod = MPERIODS[MPERIODS.length - 2]; st.mcmp = MCMPS[0];
  const lab = Object.fromEntries(M.areas.map(r => [r.YEAR, r.LABEL]));
  D.mlab = lab;
  const cls = (cmp, c) => (M.condition.find(r => r.COMPARISON === cmp && r.CLASS === c) || {PCT_OF_FOOTPRINT:0, ACRES:0});
  const first = MCMPS[0], last = MCMPS[MCMPS.length - 1];
  const hit = cls(first, 'Severe decline').PCT_OF_FOOTPRINT + cls(first, 'Moderate decline').PCT_OF_FOOTPRINT;
  const still = cls(last, 'Severe decline').PCT_OF_FOOTPRINT + cls(last, 'Moderate decline').PCT_OF_FOOTPRINT;
  const a0 = M.areas.find(r => r.YEAR == 1999) || M.areas[0], a1 = M.areas[M.areas.length - 1];
  const nd = Object.fromEntries(M.ndvi.map(r => [r.YEAR, r]));
  const [pre, post] = first.split('-'), lastYr = last.split('-')[1];
  $('#mhead').textContent = `Mangrove area held steady; the canopy took the storm damage and is recovering`;
  $('#mlead').textContent = `Mapped mangroves covered ${fmt(a0.ACRES)} acres in ${a0.LABEL} and ${fmt(a1.ACRES)} acres in ${a1.YEAR}. After Hurricane Ian, ${fmt(hit)}% of that canopy lost greenness between the ${pre} and ${post} dry seasons. By ${lastYr}, ${fmt(still)}% remained below its pre-storm greenness, which marks the stands worth checking in the field.`;
  document.querySelector('#kpis').insertAdjacentHTML('beforeend', `<div class="kpi"><b>${esc(fmt(hit))}%</b><span>of mangrove canopy browned after Ian; ${esc(fmt(still))}% still below normal in ${esc(lastYr)}</span></div>`);
  $('#condtab tbody').innerHTML = MCMPS.map(c => `<tr><td>${esc(c.split('-')[1])} dry season</td><td>${fmt(cls(c, 'Severe decline').PCT_OF_FOOTPRINT, 1)}% (${fmt(cls(c, 'Severe decline').ACRES)} ac)</td><td>${fmt(cls(c, 'Moderate decline').PCT_OF_FOOTPRINT, 1)}% (${fmt(cls(c, 'Moderate decline').ACRES)} ac)</td><td>${fmt(cls(c, 'Little change').PCT_OF_FOOTPRINT + cls(c, 'Greener').PCT_OF_FOOTPRINT, 1)}%</td></tr>`).join('');
  const mn = Math.min(...M.areas.map(r => r.ACRES)) * 0.97, mx = Math.max(...M.areas.map(r => r.ACRES));
  $('#mbars').innerHTML = M.areas.map(r => `<div class="row"><span>${r.YEAR}</span><div class="trk" title="${esc(r.LABEL)}: ${fmt(r.ACRES)} acres"><i style="width:${(r.ACRES - mn) / (mx - mn) * 100}%;background:#255241"></i></div><span>${fmt(r.ACRES)} ac</span></div>`).join('') +
    `<p class="note">Bars start at ${fmt(mn)} acres so year-to-year differences are visible.</p>`;
  // NDVI line chart
  const fig = $('#ndvifig'); fig.innerHTML = '<svg></svg><div class="ftip" hidden></div>';
  const sv = fig.querySelector('svg'), tipEl = fig.querySelector('.ftip');
  const draw = () => {
    const W = sv.clientWidth, H = sv.clientHeight, m = {l:44, r:24, t:16, b:34};
    const ys = M.ndvi.map(r => r.YEAR), lo = Math.min(...M.ndvi.map(r => r.P25)) - 0.03, hi = Math.max(...M.ndvi.map(r => r.P75)) + 0.02;
    const x = y => m.l + (y - ys[0]) / (ys[ys.length - 1] - ys[0]) * (W - m.l - m.r), yv = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    const band = M.ndvi.map(r => `${x(r.YEAR)},${yv(r.P75)}`).join(' ') + ' ' + M.ndvi.slice().reverse().map(r => `${x(r.YEAR)},${yv(r.P25)}`).join(' ');
    const ticks = [lo, (lo + hi) / 2, hi].map(v => Math.round(v * 100) / 100);
    const storms = [[2022.75, 'Ian'], [2024.75, 'Helene, Milton']].filter(([y]) => y > ys[0] && y < ys[ys.length - 1]);
    const narrow = W < 520;
    sv.innerHTML = ticks.map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${yv(t)}" y2="${yv(t)}" stroke="currentColor" opacity=".12"/><text x="${m.l - 6}" y="${yv(t) + 5}" text-anchor="end">${t.toFixed(2)}</text>`).join('') +
      storms.map(([y, n]) => `<line x1="${x(y)}" x2="${x(y)}" y1="${m.t}" y2="${H - m.b}" stroke="#b4331f" stroke-dasharray="4 4"/><text x="${x(y) - 5}" y="${H - m.b - 8}" text-anchor="end" style="fill:#b4331f">${narrow && n.includes(',') ? 'Helene' : n}</text>`).join('') +
      `<polygon points="${band}" fill="#a4cfbc" opacity=".55"/><polyline points="${M.ndvi.map(r => `${x(r.YEAR)},${yv(r.MEDIAN_NDVI)}`).join(' ')}" fill="none" stroke="#255241" stroke-width="3"/>` +
      M.ndvi.map(r => `<circle cx="${x(r.YEAR)}" cy="${yv(r.MEDIAN_NDVI)}" r="5" fill="#255241" data-y="${r.YEAR}"/>`).join('') +
      ys.filter((y, i) => !narrow || i % 3 === 0 || i === ys.length - 1).map(y => `<text x="${x(y)}" y="${H - 10}" text-anchor="middle">${y}</text>`).join('');
    sv.querySelectorAll('circle').forEach(c => {
      const r = nd[c.dataset.y];
      const show = () => { tipEl.hidden = false; tipEl.textContent = `${r.YEAR}: median NDVI ${r.MEDIAN_NDVI.toFixed(3)}`; tipEl.style.left = c.getAttribute('cx') + 'px'; tipEl.style.top = c.getAttribute('cy') + 'px'; };
      c.addEventListener('mouseenter', show); c.addEventListener('click', show); c.addEventListener('mouseleave', () => tipEl.hidden = true);
    });
  };
  const ro = new ResizeObserver(draw); ro.observe(sv);
}

/* ---------- map ---------- */
let map, lay, layL, layR, layB, rendL, rendR, divider, tagL, tagR;
function home() { const b = D.stats.bounds; map.fitBounds([[b[1], b[0]], [b[3], b[2]]]); if (map.options.zoomSnap === 1) map.setZoom(Math.round(map.getZoom())); }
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
  // Basemaps: the gray land layer drawn from the survey maps, or Esri World Imagery.
  map.createPane('base').style.zIndex = 350;
  const landStyle = {fillColor: dark ? '#24314d' : '#e3e6ec', fillOpacity:1, color:'#b7bfcf', weight:0.8};
  const land = L.geoJSON(D.land, {interactive:false, pane:'base', renderer:L.canvas({pane:'base'}), style:landStyle}).addTo(map);
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {maxNativeZoom:19, maxZoom:18, attribution:'Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community'});
  L.control.attribution({prefix:false, position:'bottomright'}).addTo(map);
  const BM = L.control({position:'bottomright'});
  BM.onAdd = () => {
    const d = L.DomUtil.create('div', 'basemap');
    d.innerHTML = '<div class="bmseg" role="group" aria-label="Basemap"><button type="button" data-b="map" aria-pressed="true">Map</button><button type="button" data-b="sat" aria-pressed="false">Satellite</button></div>' +
      '<label class="bmop">Layer opacity <input type="range" min="15" max="100" step="5" value="100" aria-label="Habitat layer opacity"></label>';
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    const setBase = b => {
      d.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.b === b));
      // Imagery tiles show hairline seams at fractional zooms, so satellite view snaps to whole zoom levels.
      if (b === 'sat') { map.options.zoomSnap = 1; map.setZoom(Math.round(map.getZoom())); map.addLayer(sat); map.removeLayer(land); map.getContainer().classList.add('sat'); }
      else { map.options.zoomSnap = 0.25; map.removeLayer(sat); map.addLayer(land); map.getContainer().classList.remove('sat'); }
      try { localStorage.setItem('fmb-basemap', b); } catch (e) {}
    };
    const setOp = v => ['overlayPane', 'swL', 'swR'].forEach(p => map.getPane(p).style.opacity = v / 100);
    d.querySelectorAll('button').forEach(x => x.addEventListener('click', () => setBase(x.dataset.b)));
    const rng = d.querySelector('input'); rng.addEventListener('input', () => setOp(+rng.value));
    let saved = null; try { saved = localStorage.getItem('fmb-basemap'); } catch (e) {}
    setTimeout(() => { if (saved === 'sat') setBase('sat'); }, 0);
    return d;
  };
  BM.addTo(map);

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
  const on = (st.mode === 'year' && st.view === 'swipe') || (st.mode === 'myear' && st.mview === 'swipe');
  divider.style.display = tagL.style.display = tagR.style.display = on ? '' : 'none';
  if (!on) return;
  const size = map.getSize(), nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
  const x = nw.x + size.x * st.frac;
  map.getPane('swL').style.clip = `rect(${nw.y}px, ${x}px, ${se.y}px, ${nw.x}px)`;
  map.getPane('swR').style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${x}px)`;
  divider.style.left = (size.x * st.frac) + 'px';
}

/* Area of the single polygon that was clicked. Exact areas ("pa", acres, measured by the pipeline before
   simplification) are used when the data has them; otherwise the area is computed on the sphere from the
   simplified web geometry and marked as approximate. */
let CUR = null;
const D2R = Math.PI / 180, RE = 6378137;
const ringArea = c => { let a = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += (q[0] - p[0]) * D2R * (2 + Math.sin(p[1] * D2R) + Math.sin(q[1] * D2R)); } return Math.abs(a * RE * RE / 2); };
const inRing = (x, y, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) o = !o; } return o; };
function partArea(f, ll) {
  const g = f.geometry, parts = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let i = parts.findIndex(p => inRing(ll.lng, ll.lat, p[0]) && !p.slice(1).some(h => inRing(ll.lng, ll.lat, h)));
  if (i < 0) i = parts.findIndex(p => inRing(ll.lng, ll.lat, p[0]));
  if (i < 0 && parts.length === 1) i = 0;
  if (i < 0) {  // clicked on an outline just outside a small polygon: use the nearest one
    const segD = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
    let best = Infinity;
    parts.forEach((p, k) => { const r = p[0]; for (let j = 0; j < r.length - 1; j++) { const d = segD(ll.lng, ll.lat, r[j], r[j + 1]); if (d < best) { best = d; i = k; } } });
  }
  if (i < 0) return null;
  const pa = f.properties.pa;
  if (pa && pa[i] != null) return {ac: pa[i], exact: true};
  const p = parts[i];
  return {ac: (ringArea(p[0]) - p.slice(1).reduce((a, h) => a + ringArea(h), 0)) / 4046.8564224, exact: false};
}
const fmtArea = a => (a.exact ? '' : '≈ ') + (a.ac >= 1 ? fmt(a.ac, 2) + ' acres' : fmt(a.ac, 2) + ' acres (' + fmt(a.ac * 43560) + ' sq ft)');
const pop = (title, lines) => {
  if (CUR) {
    const line = 'This polygon: ' + fmtArea(CUR);
    const k = lines.findIndex(l => /acres/.test(l));
    lines = k < 0 ? [...lines, line] : [...lines.slice(0, k), line, ...lines.slice(k)];
  }
  return `<div class="tip"><b>${esc(title)}</b><br>${lines.map(esc).join('<br>')}</div>`;
};
const bindTip = (layer, fn) => layer.on('click', e => {
  CUR = partArea(e.layer.feature, e.latlng);
  L.popup().setLatLng(e.latlng).setContent(fn(e.layer.feature.properties)).openOn(map);
  CUR = null;
});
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
const savTip = p => pop(p.cls + ' seagrass, ' + p.year, ['Total for ' + p.year + ': ' + fmt(p.ac) + ' acres in the study area']);
const acOf = (fc, cls) => (fc.features.find(f => f.properties.cls === cls) || {properties:{ac:0}}).properties.ac;

const MFILES = {myear:['mangrove'], mchange:['mangrove', 'mchange'], mcond:['mangrove', 'mcond'], mpersist:['mpersist']};
const HINT = 'Drag to pan, scroll or use + and − to zoom, and select an area for its details. Switch to Satellite in the map corner to see aerial imagery.';
const MC = {Gain:'#3f886c', Loss:'#b4331f', 'Severe decline':'#b4331f', 'Moderate decline':'#d98e1a', 'Greener':'#48c5e3'};
const MANG = '#255241', MANG_BASE = '#a4cfbc';
const mangYear = y => ({type:'FeatureCollection', features: D.mangrove.features.filter(f => f.properties.year == y)});
const mangStyle = () => ({fillColor:MANG, fillOpacity:.85, color:MANG, weight:.4});
const mangTip = p => pop('Mangroves, ' + p.label, ['Total for ' + p.label + ': ' + fmt(p.ac) + ' acres in the study area']);
function render(refit) {
  const need = MFILES[st.mode];
  if (need && need.some(n => !D[n])) {
    $('#status').textContent = 'Loading mangrove layers…';
    ensure(need).then(() => { $('#status').textContent = HINT; render(refit); })
      .catch(e => { $('#status').textContent = 'A mangrove layer did not load (' + e.message + '). Refresh the page to try again.'; });
    return;
  }
  [lay, layL, layR, layB].forEach(l => l && map.removeLayer(l)); lay = layL = layR = layB = null;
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
      layL = bindTip(L.geoJSON(fa, {style:savStyle, renderer:rendL, pane:'swL'}), savTip).addTo(map);
      layR = bindTip(L.geoJSON(fb, {style:savStyle, renderer:rendR, pane:'swR'}), savTip).addTo(map);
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
    tip = p => pop(p.c, [p.p.replace('-', ' to '), fmt(p.ac) + ' acres of this class in the study area']);
    const sum = c => fc.features.filter(f => f.properties.c === c).reduce((a, f) => a + f.properties.ac, 0);
    legend(['Gain', 'Loss', 'Stable', 'Thinned (Continuous to Patchy)', 'Thickened (Patchy to Continuous)'].map(c => [C[c], c, fmt(sum(c)) + ' ac']));
  } else if (st.mode === 'persist') {
    $('#ptitle').textContent = 'How many surveys found seagrass';
    $('#pdesc').textContent = `Darker green marks the most reliable beds: seagrass mapped in every survey from ${YEARS[0]} to ${YEARS[YEARS.length - 1]}. These are the best candidates for protection, while beds seen only once or twice are the most changeable.`;
    fc = D.persist; style = f => ({fillColor:PER[f.properties.n - 1], fillOpacity:.95, color:PER[f.properties.n - 1], weight:.4});
    tip = p => pop(`Seagrass in ${p.n} of ${YEARS.length} surveys`, [fmt(p.ac) + ' acres of this class in the study area']);
    legend(D.persist.features.map(f => [PER[f.properties.n - 1], f.properties.n + (f.properties.n > 1 ? ' surveys' : ' survey'), fmt(f.properties.ac) + ' ac']));
  } else if (st.mode === 'grid') {
    $('#ptitle').textContent = 'Seagrass trend by 250 m square';
    $('#pdesc').textContent = 'Each square shows the trend in seagrass cover across all surveys (median Theil-Sen slope). "Strong" means a change of 25 percentage points or more over the record. Select a square to see its cover in each survey.';
    fc = D.grid; style = f => ({fillColor:TR[f.properties.t], fillOpacity:.8, color:'#ffffff', weight:.4});
    tip = p => pop(p.t, [YEARS.map(y => y + ': ' + fmt(p['COVER_' + y]) + '%').join(' · '), `Change ${YEARS[0]} to ${YEARS[YEARS.length - 1]}: ${sgn(p.net)} points`]);
    const cnt = c => D.grid.features.filter(f => f.properties.t === c).length;
    legend(Object.keys(TR).map(c => [TR[c], c, cnt(c) + ' squares']));
  } else if (st.mode === 'myear') {
    const M = D.stats.mangroves, area = y => M.areas.find(r => r.YEAR == y).ACRES, lab = y => D.mlab[y];
    ctl.innerHTML = `<div class="mode" role="group" aria-label="Map type"><button type="button" data-v="single" aria-pressed="${st.mview === 'single'}">One year</button><button type="button" data-v="swipe" aria-pressed="${st.mview === 'swipe'}">Swipe to compare</button></div><div id="segA"></div><div id="segB"></div>`;
    ctl.querySelectorAll('.mode button').forEach(b => b.addEventListener('click', () => { st.mview = b.dataset.v; render(false); }));
    if (st.mview === 'single') {
      $('#ptitle').textContent = 'Mangroves, ' + lab(st.myear);
      seg($('#segA'), MYEARS, st.myear, v => st.myear = +v);
      $('#pdesc').textContent = 'Mangrove swamp as mapped in each South Florida Water Management District land cover edition. Mangroves line the Estero Bay shoreline, the bay islands and the back side of Estero Island.';
      fc = mangYear(st.myear); style = mangStyle; tip = mangTip;
      legend([[MANG, 'Mangrove swamp', fmt(area(st.myear)) + ' ac']]);
    } else {
      $('#ptitle').textContent = `Compare ${st.mleft} and ${st.mright}`;
      seg($('#segA'), MYEARS, st.mleft, v => st.mleft = +v, 'Left side');
      seg($('#segB'), MYEARS, st.mright, v => st.mright = +v, 'Right side');
      const a = area(st.mleft), b = area(st.mright);
      $('#pdesc').textContent = `Drag the round handle across the map to wipe between editions. Mapped mangroves went from ${fmt(a)} acres (${lab(st.mleft)}) to ${fmt(b)} acres (${lab(st.mright)}), ${sgn(b - a)} acres. Mangrove change is slow and mostly along edges, so zoom in to see it.`;
      layL = bindTip(L.geoJSON(mangYear(st.mleft), {style:mangStyle, renderer:rendL, pane:'swL'}), mangTip).addTo(map);
      layR = bindTip(L.geoJSON(mangYear(st.mright), {style:mangStyle, renderer:rendR, pane:'swR'}), mangTip).addTo(map);
      tagL.textContent = '◀ ' + st.mleft; tagR.textContent = st.mright + ' ▶';
      legend([[MANG, 'Mangrove swamp']]);
      if (refit) home();
      clip(); return;
    }
  } else if (st.mode === 'mchange') {
    const M = D.stats.mangroves, r = M.change.find(x => x.PERIOD === st.mperiod);
    $('#ptitle').textContent = `Mangrove gain and loss, ${r.FROM_LABEL.split(' ')[0]} to ${r.TO_LABEL.split(' ')[0]}`;
    seg(ctl, MPERIODS, st.mperiod, v => st.mperiod = v);
    const ctx = M.context.filter(c => c.PERIOD === st.mperiod && c.DIRECTION.startsWith('Loss')).sort((a, b) => b.ACRES - a.ACRES).slice(0, 2);
    $('#pdesc').textContent = `${fmt(r.GAIN_AC, 1)} acres gained and ${fmt(r.LOSS_AC, 1)} acres lost (net ${sgn(r.NET_AC)} acres); ${fmt(r.PCT_OF_START_RETAINED, 1)}% of the starting mangroves were still mapped.` +
      (ctx.length ? ` Lost mangrove is now mapped mostly as ${ctx.map(c => c.CLASS.toLowerCase() + ' (' + fmt(c.ACRES, 1) + ' ac)').join(' and ')}.` : '') +
      (st.mperiod.startsWith('1995') ? ' The 1995 map was drawn at a coarser scale, so much of this change is edges not lining up.' : '');
    const y0 = +st.mperiod.split('-')[0];
    layB = L.geoJSON(mangYear(y0), {interactive:false, style:{fillColor:MANG_BASE, fillOpacity:.7, color:MANG_BASE, weight:.3}}).addTo(map);
    fc = {type:'FeatureCollection', features: D.mchange.features.filter(f => f.properties.p === st.mperiod)};
    style = f => ({fillColor:MC[f.properties.c], fillOpacity:.95, color:MC[f.properties.c], weight:.5});
    tip = p => pop('Mangrove ' + p.c.toLowerCase(), [p.p.replace('-', ' to '), fmt(p.ac, 1) + ' acres of this class in the study area']);
    legend([[MC.Gain, 'Gained', fmt(r.GAIN_AC, 1) + ' ac'], [MC.Loss, 'Lost', fmt(r.LOSS_AC, 1) + ' ac'], [MANG_BASE, 'Mangroves at start', fmt(r.START_AC) + ' ac']]);
  } else if (st.mode === 'mcond') {
    const M = D.stats.mangroves, get = (c) => M.condition.find(r => r.COMPARISON === st.mcmp && r.CLASS === c) || {ACRES:0, PCT_OF_FOOTPRINT:0};
    const [pre, post] = st.mcmp.split('-');
    $('#ptitle').textContent = `Canopy greenness, ${post} compared with ${pre}`;
    seg(ctl, MCMPS, st.mcmp, v => st.mcmp = v);
    $('#pdesc').textContent = `Change in satellite greenness (NDVI) between the ${pre} dry season, before Hurricane Ian, and the ${post} dry season, inside the pre-storm mangrove footprint. ` +
      (post === '2023' ? 'This shows the first season after Ian.' : 'Orange and red areas had not regained their pre-storm greenness; these are the stands worth checking in the field.');
    layB = L.geoJSON(mangYear(MYEARS.filter(y => y <= +pre).pop()), {interactive:false, style:{fillColor:MANG_BASE, fillOpacity:.6, color:MANG_BASE, weight:.3}}).addTo(map);
    fc = {type:'FeatureCollection', features: D.mcond.features.filter(f => f.properties.p === st.mcmp)};
    style = f => ({fillColor:MC[f.properties.c], fillOpacity:.95, color:MC[f.properties.c], weight:.6});
    tip = p => pop(p.c, [`NDVI change, ${pre} to ${post}`, fmt(p.ac) + ' acres of this class in the study area']);
    legend([[MC['Severe decline'], 'Severe decline (0.20 or more)', fmt(get('Severe decline').ACRES) + ' ac'], [MC['Moderate decline'], 'Moderate decline (0.10–0.20)', fmt(get('Moderate decline').ACRES) + ' ac'],
      [MANG_BASE, 'Little change', fmt(get('Little change').ACRES) + ' ac'], [MC.Greener, 'Greener', fmt(get('Greener').ACRES) + ' ac']]);
  } else if (st.mode === 'mpersist') {
    const n = MYEARS.length;
    $('#ptitle').textContent = 'How many mangrove maps show mangroves';
    $('#pdesc').textContent = `Out of ${n} land cover editions. The darkest areas were mapped as mangrove every time; pale edges come and go between editions, often because boundaries were redrawn rather than because trees changed.`;
    fc = D.mpersist; style = f => ({fillColor:PER[Math.min(PER.length - 1, Math.round((f.properties.n - 1) / (n - 1) * (PER.length - 1)))], fillOpacity:.95, color:'transparent', weight:0});
    tip = p => pop(`Mangroves in ${p.n} of ${n} maps`, [fmt(p.ac) + ' acres of this class in the study area']);
    legend(D.mpersist.features.map(f => [style(f).fillColor, f.properties.n + ' of ' + n + ' maps', fmt(f.properties.ac) + ' ac']));
  } else {
    $('#ptitle').textContent = 'Oyster reef, 1999 and 2021';
    $('#pdesc').textContent = 'Beds are small, so zoom in along the mangrove shorelines of Estero Bay. Red marks reef mapped in 1999 that the 2021 survey did not find.';
    fc = D.oyster; style = f => ({fillColor:OY[f.properties.c], fillOpacity:.95, color:OY[f.properties.c], weight:1.2});
    tip = p => pop(p.c, [fmt(p.ac, 1) + ' acres of this class in the study area']);
    legend(D.oyster.features.map(f => [OY[f.properties.c], f.properties.c, fmt(f.properties.ac, 1) + ' ac']));
  }
  clip();
  lay = bindTip(L.geoJSON(fc, {style}), tip).addTo(map);
  if (refit && st.mode === 'oyster') map.fitBounds(lay.getBounds(), {padding:[10, 10]});
  else if (refit) home();
}
}
