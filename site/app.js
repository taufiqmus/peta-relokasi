/* Peta Relokasi: antarmuka utama. Data per wilayah ada di data/<slug>/ (lihat pipeline/build_region.py). */
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VEH = { motor: { kmpl: 45, mpk: 200, mass: 200, kcal: 170 }, mobil: { kmpl: 12, mpk: 800, mass: 1400, kcal: 120 } };
const POI_W = { hospital: 10, market: 5, clinic: 3, fuel: 2, worship: 2, school: 2 };
const STOPS_L = ['#f6f3e8', '#e9dca8', '#9fd3c1', '#2a9d8f', '#0b6e78', '#083a4a'];
const STOPS_D = ['#1a2026', '#2d3e45', '#2f6e6e', '#3aa59a', '#9fe0c8', '#f3f7d9'];
// harga BBM bawaan per kendaraan; meta.fuel_price boleh angka atau {motor, mobil}
const fuelFor = v => { const f = META.fuel_price; return (f && typeof f === 'object' ? f[v] ?? f.motor : f) || 10000; };
// tujuan antarkota lewat simpul (meta.hubs: [nama, jenis, node, lat, lng]); jalan ke simpul dirutekan worker
const MODES = { jalan: 'Jalan raya langsung', stasiun: 'Kereta (lewat stasiun)', bandara: 'Pesawat (lewat bandara)', terminal: 'Bus (lewat terminal)' };
const WAIT = { stasiun: 30, bandara: 90, terminal: 30 };
const hubsOf = kind => (META.hubs || []).filter(h => h[1] === kind);
const hubObj = h => ({ name: h[0], lat: h[3], lng: h[4] });
function findHub(kind, name) {
  const L = hubsOf(kind); if (!L.length) return null;
  const n = String(name || '').toLowerCase();
  const h = n && (L.find(x => x[0].toLowerCase() === n) || L.find(x => x[0].toLowerCase().includes(n)));
  if (h) return hubObj(h);
  const [w, s, e, nn] = META.bbox, cy = (s + nn) / 2, cx = (w + e) / 2; // bawaan: simpul terdekat ke tengah wilayah
  const d = x => (x[3] - cy) ** 2 + (x[4] - cx) ** 2;
  const pref = kind === 'terminal' ? L.filter(x => /terminal/i.test(x[0])) : []; // amenity=bus_station juga dipakai untuk halte dan pool
  return hubObj((pref.length ? pref : L).reduce((b, x) => d(x) < d(b) ? x : b));
}
const transit = a => !!(a.mode && a.mode !== 'jalan' && a.hub);
const leg = a => transit(a) ? { min: (+a.wait || 0) + (+a.legMin || 0), fare: +a.fare || 0 } : { min: 0, fare: 0 };
const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;

let REG = null, META = null, CELLS = null, FEATS = null, AREA = null, map = null, worker = null, pmProto = null;
let S = null, R = null, M = null, markers = [], homeMarker = null, adding = null, popup = null, basemapMode = 'auto';
let reqId = 0, pending = null, running = false;

// ---------- format
let fmtLocale = 'id-ID', cur = 'Rp';
const num = (v, d = 0) => Number(v).toLocaleString(fmtLocale, { maximumFractionDigits: d });
const money = v => cur + num(v);
const moneyK = v => Math.abs(v) >= 1e6 ? cur + num(v / 1e6, 1) + ' jt' : Math.abs(v) >= 1e3 ? cur + num(v / 1e3) + ' rb' : money(v);
function ramp(t) {
  const s = dark() ? STOPS_D : STOPS_L; t = Math.min(.999, Math.max(0, isFinite(t) ? t : 0)) * (s.length - 1);
  const i = Math.floor(t), f = t - i, a = s[i], b = s[i + 1];
  const c = k => Math.round(parseInt(a.substr(k, 2), 16) * (1 - f) + parseInt(b.substr(k, 2), 16) * f);
  return `rgb(${c(1)},${c(3)},${c(5)})`;
}
const pct = (arr, p) => { const s = Array.from(arr).filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(p * (s.length - 1))] : 0; };

// ---------- worker
function call(msg, transfer) {
  return new Promise((res, rej) => {
    const id = ++reqId;
    const h = ev => { if (ev.data.id !== id) return; worker.removeEventListener('message', h); ev.data.type === 'error' ? rej(new Error(ev.data.error)) : res(ev.data); };
    worker.addEventListener('message', h); worker.postMessage({ ...msg, id }, transfer || []);
  });
}

// ---------- factors
function factorList() {
  const f = [['cost', 'Biaya transport', 30], ['time', 'Waktu di jalan', 20]];
  for (const [k, p] of Object.entries(META.poi || {})) if (p.count) f.push(['poi:' + k, 'Dekat ' + p.label.toLowerCase(), POI_W[k] ?? 3]);
  f.push(['vibe', 'Suasana (sepi/ramai)', 5]);
  if (META.has_elev) f.push(['cool', 'Udara sejuk (lebih tinggi)', 5]);
  for (const L of META.layers || []) f.push(['layer:' + L.key, L.label + (L.note ? ` (${L.note})` : ''), L.key === 'sewa' ? 10 : 5]);
  return f;
}

function defaults() {
  const sc = META.scenario || {};
  const w = {}, on = {};
  for (const [k, , d] of factorList()) { w[k] = d; on[k] = true; }
  return {
    anchors: (sc.anchors || []).map(a => {
      const o = { name: a.name, lat: a.lat, lng: a.lng, freq: a.freq ?? 1 };
      if (a.mode && a.mode !== 'jalan') Object.assign(o, { mode: a.mode, hub: findHub(a.mode, a.hub), wait: a.wait_min ?? WAIT[a.mode], legMin: a.leg_min ?? 0, fare: a.fare ?? 0 });
      return o;
    }),
    home: sc.home ? { ...sc.home } : null, veh: 'motor', kmpl: 45, fuel: fuelFor('motor'), mpk: 200,
    vot: META.vot || 25000, maxmin: 60, tol: 8, vibe: 35, w, on,
  };
}
const key = s => `relokasi:${REG}:${s}`;
function save() { try { localStorage.setItem(key('state'), JSON.stringify(S)); } catch (e) {} }
function loadState() {
  let s = null; try { s = JSON.parse(localStorage.getItem(key('state'))); } catch (e) {}
  const d = defaults();
  if (!s) return d;
  s.w = { ...d.w, ...(s.w || {}) }; s.on = { ...d.on, ...(s.on || {}) };
  return { ...d, ...s };
}

// ---------- region loading
async function loadRegion(slug) {
  REG = slug; $('finding').textContent = 'Memuat data wilayah...';
  const base = `data/${slug}/`;
  const [meta, cells, graph] = await Promise.all([
    fetch(base + 'meta.json').then(r => r.json()), fetch(base + 'cells.json').then(r => r.json()),
    fetch(base + 'graph.bin').then(r => { if (!r.ok) throw new Error('graph.bin ' + r.status); return r.arrayBuffer(); })]);
  META = meta; CELLS = cells; cur = meta.currency?.symbol || 'Rp'; fmtLocale = meta.currency?.locale || 'id-ID';
  S = loadState(); M = null; R = null;
  const n = cells.h3.length;
  FEATS = { type: 'FeatureCollection', features: cells.h3.map((h, i) => ({ type: 'Feature', id: i, properties: { i, c: '#ccc', o: 0.8, z: 0 }, geometry: { type: 'Polygon', coordinates: [h3.cellToBoundary(h, true)] } })) };
  // nama area per sel: admin bila ada, kalau tidak nama tempat OSM terdekat
  AREA = new Array(n).fill('');
  if (cells.admin) for (let i = 0; i < n; i++) AREA[i] = cells.admin.cell[i] >= 0 ? cells.admin.names[cells.admin.cell[i]] : '';
  else if (meta.places?.length) {
    const big = meta.places.filter(p => p[3] <= 4), P = big.length ? big : meta.places;
    const ll = cells.h3.map(h => h3.cellToLatLng(h));
    for (let i = 0; i < n; i++) {
      let b = '', bd = Infinity; const [la, lo] = ll[i];
      for (const p of P) { const d = (p[1] - la) ** 2 + ((p[2] - lo) * 0.99) ** 2; if (d < bd) { bd = d; b = p[0]; } }
      AREA[i] = b;
    }
  }
  if (worker) worker.terminate();
  worker = new Worker('worker.js');
  const info = await call({ type: 'load', graph, cellNode: Int32Array.from(cells.node), cellSnap: Float32Array.from(cells.snap) }, [graph]);
  $('regioninfo').textContent = `${num(info.n)} simpul jalan, ${num(n)} sel H3 res ${cells.res}. Data dibangun ${meta.built}.`;
  renderAbout(); buildLayerSelect(); syncInputs(); renderAnchors();
  setupMap(true);
}

function renderAbout() {
  const L = (META.layers || []).map(l => `<li>${esc(l.label)}${l.note ? ' (' + esc(l.note) + ')' : ''}</li>`).join('');
  $('about').innerHTML = `<p>Rute dihitung di browser dengan algoritma Dijkstra di atas jaringan jalan OpenStreetMap. Kecepatan rata-rata per kelas jalan (km/jam) dapat diubah di config wilayah. Tidak memperhitungkan kemacetan real-time.</p>
  <p>Kepadatan: ${META.density_kind === 'pop' ? 'data penduduk' : 'perkiraan dari kerapatan persimpangan jalan (bukan jumlah penduduk)'}. Ketinggian: ${META.has_elev ? 'Copernicus DEM 30 m' : 'tidak tersedia'}.</p>
  <p>Bensin tanjakan = massa x g x tanjakan / (20% x 32 MJ/L). Energi tubuh sekitar 170 kkal/jam bermotor, 120 kkal/jam menyetir. Perjalanan berantai belum dimodelkan.</p>
  <p>Tujuan antarkota bisa lewat stasiun, bandara, atau terminal: jalan ke simpul dihitung di peta, lalu ditambah waktu tunggu, lama perjalanan, dan tarif yang kamu isi. Bensin dan energi tubuh hanya dihitung untuk bagian jalan.</p>
  ${L ? `<p>Layer tambahan:</p><ul>${L}</ul>` : ''}<p>${esc(META.attribution)}</p>`;
}

// ---------- map
function baseStyle() {
  const mode = basemapMode === 'auto' ? (META.basemap ? 'pm' : 'osm') : basemapMode;
  const bg = { id: 'bg', type: 'background', paint: { 'background-color': dark() ? '#0c1014' : '#eef1f3' } };
  if (mode === 'pm' && META.basemap && window.pmtiles && window.basemaps) {
    if (!pmProto) { pmProto = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', pmProto.tile); }
    const flavor = dark() ? 'dark' : 'light';
    const url = new URL(`data/${REG}/${META.basemap}`, location.href).href;
    return { version: 8, glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
      sprite: `https://protomaps.github.io/basemaps-assets/sprites/v4/${flavor}`,
      sources: { protomaps: { type: 'vector', url: 'pmtiles://' + url, attribution: '© OpenStreetMap · Protomaps' } },
      layers: basemaps.layers('protomaps', basemaps.namedFlavor(flavor), { lang: 'id' }) };
  }
  if (mode === 'osm') return { version: 8, sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
    layers: [bg, { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-opacity': 0.7, 'raster-saturation': -0.6 } }] };
  return { version: 8, sources: {}, layers: [bg] };
}

function setupMap(fit) {
  const st = baseStyle();
  if (!map) {
    map = new maplibregl.Map({ container: 'map', style: st, bounds: META.bbox, fitBoundsOptions: { padding: 30 }, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    map.on('style.load', addOverlay);
    map.on('click', onMapClick);
  } else { map.setStyle(st); if (fit) map.fitBounds(META.bbox, { padding: 30, duration: 0 }); }
}

function addOverlay() {
  const before = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
  map.addSource('cells', { type: 'geojson', data: FEATS });
  map.addSource('outline', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: META.outline } });
  map.addLayer({ id: 'cells-fill', type: 'fill', source: 'cells', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['get', 'o'], 'fill-outline-color': ['get', 'c'] } }, before);
  map.addLayer({ id: 'zone', type: 'line', source: 'cells', filter: ['==', ['get', 'z'], 1], paint: { 'line-color': '#ff3d2e', 'line-width': 1.4 } }, before);
  map.addLayer({ id: 'outline', type: 'line', source: 'outline', paint: { 'line-color': dark() ? '#e8ecef' : '#101418', 'line-width': 1.5, 'line-opacity': .7 } }, before);
  map.on('mouseenter', 'cells-fill', () => map.getCanvas().style.cursor = adding ? 'crosshair' : 'pointer');
  map.on('mouseleave', 'cells-fill', () => map.getCanvas().style.cursor = '');
  renderMarkers();
  if (M) draw(); else route();
}

function onMapClick(e) {
  if (adding) {
    const p = { lat: +e.lngLat.lat.toFixed(5), lng: +e.lngLat.lng.toFixed(5) };
    if (adding === 'home') S.home = { name: 'Rumah sekarang', ...p }; else S.anchors.push({ name: 'Titik ' + (S.anchors.length + 1), ...p, freq: 1 });
    adding = null; $('addhint').style.display = 'none'; renderAnchors(); route(); return;
  }
  const f = map.queryRenderedFeatures(e.point, { layers: ['cells-fill'] })[0];
  if (f) openPopup(f.properties.i, e.lngLat);
}

function pinEl(label, cls) { const d = document.createElement('div'); d.innerHTML = cls === 'home' ? '<div class="home"></div>' : `<div class="pin"><i>${esc(label)}</i></div>`; return d; }
function renderMarkers() {
  markers.forEach(m => m.remove()); markers = [];
  S.anchors.forEach((a, i) => {
    const m = new maplibregl.Marker({ element: pinEl(i + 1), draggable: true, anchor: 'bottom' }).setLngLat([a.lng, a.lat]).setPopup(new maplibregl.Popup({ offset: 24 }).setText(a.name)).addTo(map);
    m.on('dragend', () => { const p = m.getLngLat(); a.lat = +p.lat.toFixed(5); a.lng = +p.lng.toFixed(5); route(); });
    markers.push(m);
  });
  if (homeMarker) homeMarker.remove(); homeMarker = null;
  if (S.home) {
    homeMarker = new maplibregl.Marker({ element: pinEl('', 'home'), draggable: true }).setLngLat([S.home.lng, S.home.lat]).setPopup(new maplibregl.Popup({ offset: 14 }).setText(S.home.name)).addTo(map);
    homeMarker.on('dragend', () => { const p = homeMarker.getLngLat(); S.home.lat = +p.lat.toFixed(5); S.home.lng = +p.lng.toFixed(5); route(); });
  }
}

// ---------- routing + scoring
async function route() {
  save();
  if (running) { pending = true; return; }
  running = true; $('busy').style.display = 'block';
  try {
    const sp = META.speeds[S.veh]; const speeds = META.classes.map(c => sp[c] ?? 0);
    const poi = {}; for (const [k, p] of Object.entries(META.poi || {})) if (p.count) poi[k] = p.nodes;
    const anchors = S.anchors.map(a => transit(a) ? { lat: a.hub.lat, lng: a.hub.lng } : { lat: a.lat, lng: a.lng });
    R = await call({ type: 'route', speeds, anchors, poi, home: S.home, farSpeed: sp.trunk });
    computeMetrics(); draw(); renderAnchors();
  } catch (e) { console.error(e); $('finding').textContent = 'Gagal menghitung rute'; $('sub').textContent = String(e.message || e); }
  running = false; $('busy').style.display = 'none';
  if (pending) { pending = false; route(); }
}

function metricsAt(get) { // get(kind, anchorIdx) -> nilai untuk satu lokasi
  const V = VEH[S.veh]; let km = 0, h = 0, hRoad = 0, climb = 0, fare = 0;
  S.anchors.forEach((a, j) => {
    const x = leg(a), rt = get('tRT', j); // km, bensin, dan energi hanya bagian jalan; jam dan biaya ikut perjalanan utama
    km += a.freq * get('km', j); hRoad += a.freq * rt / 60; h += a.freq * (rt + 2 * x.min) / 60; fare += a.freq * 2 * x.fare; climb += a.freq * get('climb', j);
  });
  const climbL = climb * V.mass * 9.81 / (0.2 * 32e6), L = km / Math.max(1, S.kmpl) + climbL;
  const week = L * S.fuel + km * S.mpk + fare;
  return { km, h, climbL, L, fare, cost: week * 4.33, timeCost: h * 4.33 * S.vot, kcal: hRoad * V.kcal, t1: S.anchors.length ? get('tOut', 0) + leg(S.anchors[0]).min : 0 };
}

function computeMetrics() {
  const n = CELLS.h3.length; M = new Array(n);
  for (let i = 0; i < n; i++) {
    const m = metricsAt((k, j) => R.anchors[j][k][i]);
    m.poi = {}; for (const k in R.poi) m.poi[k] = R.poi[k][i];
    m.elev = CELLS.elev[i]; m.dens = CELLS.dens[i]; m.layers = {};
    for (const L of META.layers || []) m.layers[L.key] = CELLS.layers[L.key]?.[i];
    M[i] = m;
  }
  M.home = S.home && R.home ? { ...metricsAt((k, j) => R.home[j][k]), poi: R.homePoi || {} } : null;
}

function score() {
  const n = M.length;
  const norm = (vals, inv) => { const lo = pct(vals, .03), hi = pct(vals, .97), r = (hi - lo) || 1; return v => { if (v == null || !Number.isFinite(v)) return 0.5; const x = Math.min(1, Math.max(0, (v - lo) / r)); return inv ? 1 - x : x; }; };
  const col = f => M.map(f);
  const G = {}, ld = col(m => Math.log10(1 + m.dens));
  G.cost = norm(col(m => m.cost), 1); G.time = norm(col(m => m.h), 1);
  for (const k in R.poi) G['poi:' + k] = norm(col(m => m.poi[k]), 1);
  const dn = norm(ld, 0); G.vibe = m => 1 - Math.abs(dn(Math.log10(1 + m.dens)) - S.vibe / 100);
  G.cool = norm(col(m => m.elev), 0);
  for (const L of META.layers || []) G['layer:' + L.key] = norm(col(m => m.layers[L.key]), L.good !== 'high');
  const get = { cost: m => m.cost, time: m => m.h, vibe: m => m, cool: m => m.elev };
  let W = 0; for (const [k] of factorList()) if (S.on[k] && G[k]) W += S.w[k];
  const sc = m => {
    let s = 0;
    for (const [k] of factorList()) {
      if (!S.on[k] || !G[k]) continue;
      let v;
      if (k === 'vibe') v = G.vibe(m); else if (k.startsWith('poi:')) v = G[k](m.poi[k.slice(4)]); else if (k.startsWith('layer:')) v = G[k](m.layers[k.slice(6)]); else v = G[k](get[k](m));
      s += S.w[k] * v;
    }
    return W ? 100 * s / W : 0;
  };
  for (let i = 0; i < n; i++) { const m = M[i]; m.score = sc(m); m.ok = Number.isFinite(m.h) && (!S.anchors.length || m.t1 <= S.maxmin); }
  if (M.home) M.home.score = sc({ ...M.home, elev: 0, dens: 0, layers: {} });
}

function buildLayerSelect() {
  const o = [['score', 'Skor total'], ['cost', 'Biaya transport per bulan'], ['h', 'Jam di jalan per minggu'], ['t1', 'Menit ke titik 1']];
  for (const [k, p] of Object.entries(META.poi || {})) if (p.count) o.push(['poi:' + k, 'Menit ke ' + p.label.toLowerCase()]);
  o.push(['dens', META.density_kind === 'pop' ? 'Kepadatan penduduk' : 'Kerapatan jalan (proksi keramaian)']);
  if (META.has_elev) o.push(['elev', 'Ketinggian']);
  for (const L of META.layers || []) o.push(['layer:' + L.key, L.label]);
  $('layer').innerHTML = o.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
}
function layerVal(k, m) { return k.startsWith('poi:') ? m.poi[k.slice(4)] : k.startsWith('layer:') ? m.layers[k.slice(6)] : m[k]; }
const HIGH_GOOD = new Set(['score', 'elev']);
function layerFmt(k, v) {
  if (v == null || !Number.isFinite(v)) return '-';
  if (k === 'score') return Math.round(v); if (k === 'cost') return moneyK(v); if (k === 'h') return num(v, 1) + ' jam';
  if (k === 't1' || k.startsWith('poi:')) return Math.round(v) + ' mnt'; if (k === 'dens') return num(v) + '/km²'; if (k === 'elev') return num(v) + ' m';
  return num(v, 2);
}

function draw() {
  if (!M || !map || !map.getSource('cells')) return;
  score();
  const k = $('layer').value || 'score', vals = M.map(m => layerVal(k, m));
  const lo = pct(vals, .03), hi = pct(vals, .97);
  let good = HIGH_GOOD.has(k);
  if (k.startsWith('layer:')) good = (META.layers.find(l => 'layer:' + l.key === k) || {}).good === 'high';
  if (k === 'dens') good = true;
  const best = Math.max(0, ...M.filter(m => m.ok).map(m => m.score)), thr = best * (1 - S.tol / 100);
  FEATS.features.forEach((f, i) => {
    const m = M[i], v = vals[i]; let t = (v - lo) / ((hi - lo) || 1); if (!good) t = 1 - t;
    const p = f.properties; p.c = Number.isFinite(v) ? ramp(t) : '#999'; p.o = m.ok ? 0.82 : 0.28; p.z = m.ok && m.score >= thr ? 1 : 0;
  });
  map.getSource('cells').setData(FEATS);
  const opt = $('layer').selectedOptions[0];
  $('legend').innerHTML = `<b>${esc(opt ? opt.textContent : '')}</b><div class="bar" style="background:linear-gradient(90deg,${[0, .25, .5, .75, 1].map(ramp).join(',')})"></div>
   <div class="ends"><span>${esc(layerFmt(k, good ? lo : hi))}</span><span>${esc(layerFmt(k, good ? hi : lo))}</span></div>
   <div class="small"><span style="color:#ff3d2e">▬</span> zona ${S.tol}% teratas · pudar = lewat ${S.maxmin} mnt ke titik 1</div>`;
  // ranking per area
  const by = new Map();
  M.forEach((m, i) => { if (!m.ok) return; const a = AREA[i] || ('Sel ' + CELLS.h3[i].slice(-5)); const o = by.get(a); if (!o || m.score > o.m.score) by.set(a, { m, i }); });
  const top = [...by.entries()].sort((a, b) => b[1].m.score - a[1].m.score);
  $('rank').innerHTML = top.slice(0, 12).map(([a, o]) => `<tr data-i="${o.i}"><td>${esc(a)}</td><td class="n">${Math.round(o.m.score)}</td><td class="n">${esc(moneyK(o.m.cost))}</td><td class="n">${num(o.m.h, 1)}</td></tr>`).join('');
  const zone = top.filter(([, o]) => o.m.score >= thr).map(([a]) => a);
  if (!top.length) { $('finding').textContent = 'Tidak ada sel yang memenuhi batas waktu'; $('sub').textContent = 'Longgarkan batas menit ke titik 1, atau periksa titik tujuan.'; $('kpis').innerHTML = ''; return; }
  const b = top[0][1].m, H = M.home;
  $('finding').textContent = `Zona terbaik: ${zone.slice(0, 3).join(', ')}${zone.length > 3 ? ' dan sekitarnya' : ''}`;
  $('sub').textContent = `Skor tertinggi ${Math.round(b.score)} dari 100. ${zone.length} area masuk rentang ${S.tol}% teratas (garis merah).`;
  if (H) {
    const dc = H.cost - b.cost, dh = H.h - b.h;
    $('kpis').innerHTML = `<div class="kpi k"><b>${esc(moneyK(b.cost))}</b><span>transport/bln di sel terbaik (rumah sekarang ${esc(moneyK(H.cost))})</span></div>
     <div class="kpi"><b>${num(b.h, 1)} jam</b><span>di jalan/minggu (rumah sekarang ${num(H.h, 1)} jam)</span></div>
     <div class="kpi"><b>${dc >= 0 ? 'Hemat' : 'Tambah'} ${esc(moneyK(Math.abs(dc) * 12))}</b><span>per tahun, ${dh >= 0 ? 'hemat' : 'tambah'} ${Math.round(Math.abs(dh) * 52)} jam/tahun</span></div>`;
  } else {
    $('kpis').innerHTML = `<div class="kpi k"><b>${esc(moneyK(b.cost))}</b><span>transport/bln di sel terbaik</span></div><div class="kpi"><b>${num(b.h, 1)} jam</b><span>di jalan/minggu</span></div><div class="kpi"><b>${num(b.km)} km</b><span>per minggu</span></div>`;
  }
}

function openPopup(i, lngLat) {
  const m = M[i]; if (!m) return;
  const rows = S.anchors.map((a, j) => {
    const x = leg(a), via = transit(a) ? `<div style="font-size:12px;color:#5b6670">jalan ke ${esc(a.hub.name)}, lalu ${Math.round(x.min)} mnt${x.fare ? ', ' + esc(moneyK(x.fare)) : ''}</div>` : '';
    return `<tr><td>${j + 1}. ${esc(a.name)}${via}</td><td class="n">${num(R.anchors[j].km[i] / 2, 1)} km</td><td class="n">${R.anchors[j].snap > 2000 ? '±' : ''}${Math.round(R.anchors[j].tOut[i] + x.min)} mnt</td></tr>`;
  }).join('');
  const poi = Object.entries(META.poi || {}).filter(([, p]) => p.count).map(([k, p]) => `<tr><td>Ke ${esc(p.label.toLowerCase())}</td><td class="n" colspan="2">${Math.round(m.poi[k])} mnt</td></tr>`).join('');
  const lay = (META.layers || []).map(L => `<tr><td>${esc(L.label)}</td><td class="n" colspan="2">${m.layers[L.key] ?? '-'}${L.unit ? ' ' + esc(L.unit) : ''}</td></tr>`).join('');
  const html = `<b>${esc(AREA[i] || 'Sel')}</b> · skor <b>${Math.round(m.score)}</b>${m.ok ? '' : ' <span style="color:#c00">(lewat batas)</span>'}
   <table><tr><td><b>Tujuan</b></td><td class="n">sekali jalan</td><td class="n"></td></tr>${rows}</table>
   <table><tr><td>Jarak per minggu</td><td class="n" colspan="2">${num(m.km)} km</td></tr><tr><td>Bensin per minggu</td><td class="n" colspan="2">${num(m.L, 1)} L (tanjakan ${num(m.climbL, 2)} L)</td></tr>
   ${m.fare ? `<tr><td>Tiket per minggu</td><td class="n" colspan="2">${esc(money(m.fare))}</td></tr>` : ''}
   <tr><td>Transport per bulan</td><td class="n" colspan="2">${esc(money(m.cost))}</td></tr><tr><td>Nilai waktu per bulan</td><td class="n" colspan="2">${esc(money(m.timeCost))}</td></tr>
   <tr><td>Energi tubuh per minggu</td><td class="n" colspan="2">${num(m.kcal)} kkal</td></tr>${poi}
   <tr><td>${META.density_kind === 'pop' ? 'Kepadatan' : 'Kerapatan jalan'}</td><td class="n" colspan="2">${num(m.dens)}/km²</td></tr>
   ${META.has_elev ? `<tr><td>Ketinggian</td><td class="n" colspan="2">${num(m.elev)} m</td></tr>` : ''}${lay}</table>
   <div class="small" style="margin-top:6px">H3 ${esc(CELLS.h3[i])}</div>`;
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ maxWidth: '340px' }).setLngLat(lngLat).setHTML(html).addTo(map);
}

// ---------- side panel
function renderAnchors() {
  $('anchors').innerHTML = S.anchors.map((a, i) => {
    const far = R && R.anchors[i] && R.anchors[i].snap > 2000 ? `<div class="small" style="grid-column:2/5;color:#c2410c">Di luar jangkauan data jalan (${num(R.anchors[i].snap / 1000, 1)} km dari jalan terdekat). Sisa jarak diperkirakan dari garis lurus x 1,3 pada kecepatan jalan antarkota.</div>` : '';
    return `<div class="anc"><span class="no">${i + 1}</span><input aria-label="Nama titik ${i + 1}" data-a="${i}" data-k="name" value="${esc(a.name)}"><input aria-label="Perjalanan per minggu" type="number" min="0" max="21" step="0.5" data-a="${i}" data-k="freq" value="${a.freq}"><button aria-label="Hapus titik" data-del="${i}" type="button">✕</button>${viaHtml(a, i)}${transit(a) ? '' : far}</div>`;
  }).join('') || '<p class="small">Belum ada titik. Cari tempat atau tambah dari peta.</p>';
  $('homeinfo').textContent = S.home ? `Pembanding: ${S.home.name} (kotak hitam di peta).` : 'Belum ada rumah pembanding.';
  if (map && map.isStyleLoaded()) renderMarkers();
}
function viaHtml(a, i) {
  if (!(META.hubs || []).length) return '';
  const mode = transit(a) ? a.mode : 'jalan';
  const opt = Object.entries(MODES).map(([k, t]) => `<option value="${k}"${k === mode ? ' selected' : ''}${k !== 'jalan' && !hubsOf(k).length ? ' disabled' : ''}>${esc(t)}</option>`).join('');
  let h = `<div class="via"><select aria-label="Cara ke titik ${i + 1}" data-a="${i}" data-k="mode">${opt}</select>`;
  if (mode !== 'jalan') {
    h += `<select aria-label="Berangkat dari" data-a="${i}" data-k="hub">${hubsOf(mode).map(x => `<option${x[0] === a.hub.name ? ' selected' : ''}>${esc(x[0])}</option>`).join('')}</select>`
      + [['wait', 'Tunggu (mnt)', 5], ['legMin', 'Perjalanan (mnt)', 5], ['fare', 'Tarif sekali jalan', 1000]]
        .map(([k, t, st]) => `<label>${t}<input type="number" min="0" step="${st}" data-a="${i}" data-k="${k}" value="${+a[k] || 0}"></label>`).join('');
  }
  return h + '</div>';
}
function syncInputs() {
  for (const k of ['kmpl', 'fuel', 'mpk', 'vot', 'maxmin', 'tol', 'vibe']) $(k).value = S[k];
  $('tolv').textContent = S.tol + '%'; $('vibev').textContent = S.vibe < 30 ? 'sepi' : S.vibe < 65 ? 'sedang' : 'ramai';
  document.querySelectorAll('#veh button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.veh));
  $('facs').innerHTML = factorList().map(([k, n]) => `<div class="fac"><input type="checkbox" id="on-${esc(k)}" data-on="${esc(k)}" ${S.on[k] ? 'checked' : ''}><label for="on-${esc(k)}">${esc(n)}</label><input type="range" min="0" max="50" step="1" value="${S.w[k]}" data-w="${esc(k)}" aria-label="Bobot ${esc(n)}"><output>${S.w[k]}</output></div>`).join('');
  renderScenarios();
}

// scenarios
function scenarios() { try { return JSON.parse(localStorage.getItem(key('scen'))) || {}; } catch (e) { return {}; } }
function renderScenarios() {
  const sc = scenarios();
  $('sclist').innerHTML = Object.keys(sc).map(n => `<button class="btn" data-sc="${esc(n)}" type="button">${esc(n)}</button>`).join('') + `<button class="btn" data-sc="__default" type="button">Bawaan wilayah</button>`;
  $('scjson').value = JSON.stringify(S, null, 1);
}

// search (Photon, data OSM)
async function search(q) {
  $('results').innerHTML = '<p class="small">Mencari...</p>';
  const gb = META.graph_bbox || META.bbox;
  const u = b => `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6${b ? '&bbox=' + gb.join(',') : `&lat=${(gb[1] + gb[3]) / 2}&lon=${(gb[0] + gb[2]) / 2}`}`;
  try {
    let r = await fetch(u(true)).then(r => r.json());
    if (!r.features?.length) r = await fetch(u(false)).then(r => r.json());
    const fs = r.features || [];
    $('results').innerHTML = fs.map((f, i) => { const p = f.properties; const sub = [p.street, p.district, p.city || p.county, p.state].filter(Boolean).join(', ');
      return `<div class="res"><div><b>${esc(p.name || sub)}</b><div class="small">${esc(sub)}</div></div><button class="btn" data-r="${i}" data-as="anchor" type="button">+ Tujuan</button><button class="btn" data-r="${i}" data-as="home" type="button">Rumah</button></div>`; }).join('') || '<p class="small">Tidak ditemukan. Coba nama lain atau tambah dari peta.</p>';
    $('results')._f = fs;
  } catch (e) { $('results').innerHTML = '<p class="small">Pencarian gagal (perlu internet). Tambahkan titik langsung dari peta.</p>'; }
}

// ---------- events
$('searchf').onsubmit = e => { e.preventDefault(); const q = $('q').value.trim(); if (q) search(q); };
$('results').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const f = $('results')._f[+b.dataset.r]; const [lng, lat] = f.geometry.coordinates;
  const name = f.properties.name || 'Titik';
  if (b.dataset.as === 'home') S.home = { name, lat, lng }; else S.anchors.push({ name, lat, lng, freq: 1 });
  $('results').innerHTML = ''; renderAnchors(); route(); map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 10) });
};
$('anchors').addEventListener('input', e => {
  const a = e.target.dataset.a; if (a == null) return; const k = e.target.dataset.k;
  if (k === 'mode' || k === 'hub') return; // ditangani event change
  if (['freq', 'wait', 'legMin', 'fare'].includes(k)) { S.anchors[a][k] = Math.max(0, +e.target.value || 0); if (R) { computeMetrics(); draw(); } save(); }
  else { S.anchors[a].name = e.target.value; save(); }
});
$('anchors').addEventListener('change', e => {
  const i = e.target.dataset.a, k = e.target.dataset.k; if (i == null) return; const a = S.anchors[i];
  if (k === 'name') renderMarkers();
  else if (k === 'mode') { const m = e.target.value; Object.assign(a, m === 'jalan' ? { mode: 'jalan' } : { mode: m, hub: findHub(m), wait: WAIT[m], legMin: 0, fare: 0 }); renderAnchors(); route(); }
  else if (k === 'hub') { a.hub = findHub(a.mode, e.target.value); route(); }
});
$('anchors').addEventListener('click', e => { const d = e.target.dataset.del; if (d == null) return; S.anchors.splice(+d, 1); renderAnchors(); route(); });
$('addbtn').onclick = () => { adding = 'anchor'; $('addhint').textContent = 'Ketuk peta untuk menaruh titik tujuan'; $('addhint').style.display = 'block'; $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
$('homebtn').onclick = () => { adding = 'home'; $('addhint').textContent = 'Ketuk peta untuk menaruh rumah sekarang'; $('addhint').style.display = 'block'; $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
$('veh').onclick = e => { const v = e.target.dataset.v; if (!v) return; S.veh = v; S.kmpl = VEH[v].kmpl; S.mpk = VEH[v].mpk; S.fuel = fuelFor(v); syncInputs(); route(); };
for (const k of ['kmpl', 'fuel', 'mpk', 'vot', 'maxmin', 'tol', 'vibe']) $(k).addEventListener('input', e => {
  S[k] = +e.target.value || 0; $('tolv').textContent = S.tol + '%'; $('vibev').textContent = S.vibe < 30 ? 'sepi' : S.vibe < 65 ? 'sedang' : 'ramai';
  if (R) { computeMetrics(); draw(); } save();
});
$('facs').addEventListener('input', e => { const t = e.target; if (t.dataset.w) { S.w[t.dataset.w] = +t.value; t.nextElementSibling.textContent = t.value; } if (t.dataset.on) S.on[t.dataset.on] = t.checked; draw(); save(); });
$('layer').onchange = draw;
$('rank').onclick = e => { const tr = e.target.closest('tr'); if (!tr) return; const i = +tr.dataset.i; const [la, lo] = h3.cellToLatLng(CELLS.h3[i]); map.flyTo({ center: [lo, la], zoom: 12 }); openPopup(i, [lo, la]); $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
$('scsave').onclick = () => { const n = $('scname').value.trim(); if (!n) return; const sc = scenarios(); sc[n] = structuredClone(S); try { localStorage.setItem(key('scen'), JSON.stringify(sc)); } catch (e) {} $('scname').value = ''; renderScenarios(); };
$('sclist').onclick = e => { const n = e.target.dataset.sc; if (!n) return; S = n === '__default' ? defaults() : { ...defaults(), ...scenarios()[n] }; syncInputs(); renderAnchors(); route(); };
$('sccopy').onclick = async () => { try { await navigator.clipboard.writeText($('scjson').value); $('sccopy').textContent = 'Tersalin'; } catch (e) { $('scjson').select(); } setTimeout(() => $('sccopy').textContent = 'Salin', 1500); };
$('scimport').onclick = () => { try { const s = JSON.parse($('scjson').value); S = { ...defaults(), ...s }; syncInputs(); renderAnchors(); route(); } catch (e) { $('scimport').textContent = 'JSON tidak valid'; setTimeout(() => $('scimport').textContent = 'Impor', 1500); } };
$('region').onchange = e => { location.hash = e.target.value; };
window.addEventListener('hashchange', () => { const s = location.hash.slice(1); if (s && s !== REG) loadRegion(s).catch(err => { $('finding').textContent = 'Wilayah gagal dimuat'; $('sub').textContent = String(err); }); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => map && setupMap(false));

// basemap switcher
{
  const sel = document.createElement('select'); sel.id = 'basemap'; sel.setAttribute('aria-label', 'Peta dasar');
  sel.innerHTML = '<option value="auto">Peta dasar: otomatis</option><option value="pm">PMTiles wilayah</option><option value="osm">OSM online</option><option value="none">Tanpa peta dasar</option>';
  $('regioninfo').after(sel); sel.onchange = () => { basemapMode = sel.value; setupMap(false); };
}

// ---------- boot
fetch('data/regions.json').then(r => r.json()).then(list => {
  $('region').innerHTML = list.map(r => `<option value="${esc(r.slug)}">${esc(r.name)}</option>`).join('');
  const s = location.hash.slice(1); const first = list.find(r => r.slug === s) ? s : list[0]?.slug;
  if (!first) { $('finding').textContent = 'Belum ada wilayah. Jalankan pipeline dulu.'; return; }
  $('region').value = first; return loadRegion(first);
}).catch(err => { $('finding').textContent = 'Data wilayah gagal dimuat'; $('sub').textContent = String(err); });
}
