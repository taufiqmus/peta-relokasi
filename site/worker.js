// Routing di browser: Dijkstra maju (titik -> semua node) dan mundur (semua node -> titik)
// di atas graf CSR dari graph.bin. Dipanggil dari app.js.
let G = null; // {n,m,lat,lng,off,tgt,len,elev,cls, roff,rsrc,redge}
let cellNode, cellSnap, grid;

function parse(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'RGR1') throw new Error('graph.bin tidak dikenal');
  const n = dv.getUint32(4, true), m = dv.getUint32(8, true);
  let o = 16;
  const lat = new Int32Array(buf, o, n); o += 4 * n;
  const lng = new Int32Array(buf, o, n); o += 4 * n;
  const off = new Uint32Array(buf, o, n + 1); o += 4 * (n + 1);
  const tgt = new Uint32Array(buf, o, m); o += 4 * m;
  const len = new Float32Array(buf, o, m); o += 4 * m;
  const elev = new Int16Array(buf, o, n); o += 2 * n;
  const cls = new Uint8Array(buf, o, m);
  // graf terbalik: untuk tiap node v, daftar edge u->v
  const roff = new Uint32Array(n + 1);
  for (let e = 0; e < m; e++) roff[tgt[e] + 1]++;
  for (let i = 0; i < n; i++) roff[i + 1] += roff[i];
  const fill = roff.slice(0, n), rsrc = new Uint32Array(m), redge = new Uint32Array(m);
  for (let u = 0; u < n; u++) for (let e = off[u]; e < off[u + 1]; e++) { const p = fill[tgt[e]]++; rsrc[p] = u; redge[p] = e; }
  return { n, m, lat, lng, off, tgt, len, elev, cls, roff, rsrc, redge };
}

// indeks grid sederhana untuk mencari node terdekat
function buildGrid() {
  const cell = 0.01, map = new Map();
  for (let i = 0; i < G.n; i++) {
    const k = Math.floor(G.lat[i] / 1e6 / cell) + ':' + Math.floor(G.lng[i] / 1e6 / cell);
    let a = map.get(k); if (!a) map.set(k, a = []); a.push(i);
  }
  return { cell, map };
}
function nearest(la, ln) {
  const c = grid.cell, gy = Math.floor(la / c), gx = Math.floor(ln / c), k = Math.cos(la * Math.PI / 180);
  let best = -1, bd = Infinity;
  for (let r = 0; r < 60; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dy), Math.abs(dx)) !== r) continue;
      const a = grid.map.get((gy + dy) + ':' + (gx + dx)); if (!a) continue;
      for (const i of a) {
        const y = G.lat[i] / 1e6 - la, x = (G.lng[i] / 1e6 - ln) * k, d = y * y + x * x;
        if (d < bd) { bd = d; best = i; }
      }
    }
    if (best >= 0 && r * c * 111320 > Math.sqrt(bd) * 111320 + c * 111320) break;
  }
  if (best < 0) for (let i = 0; i < G.n; i++) { // tujuan sangat jauh dari graf: cari menyeluruh
    const y = G.lat[i] / 1e6 - la, x = (G.lng[i] / 1e6 - ln) * k, d = y * y + x * x;
    if (d < bd) { bd = d; best = i; }
  }
  return { node: best, dist: Math.sqrt(bd) * 111320 };
}

// binary heap (key Float64, val Int32)
class Heap {
  constructor(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.s = 0; }
  push(key, val) {
    if (this.s >= this.k.length) { const k = new Float64Array(this.k.length * 2), v = new Int32Array(this.k.length * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v; }
    let i = this.s++; const K = this.k, V = this.v;
    while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = key; V[i] = val;
  }
  pop() {
    const K = this.k, V = this.v, top = V[0], key = K[--this.s], val = V[this.s]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= this.s) break; if (c + 1 < this.s && K[c + 1] < K[c]) c++; if (K[c] >= key) break; K[i] = K[c]; V[i] = V[c]; i = c; }
    K[i] = key; V[i] = val; this.lastKey = K[0]; return top;
  }
}

// reverse=false: dari sumber ke semua node; reverse=true: dari semua node ke sumber
function dijkstra(sources, edgeT, reverse, withExtra) {
  const n = G.n, T = new Float64Array(n).fill(Infinity), done = new Uint8Array(n);
  const D = withExtra ? new Float32Array(n) : null, U = withExtra ? new Float32Array(n) : null;
  const h = new Heap(1024);
  for (const [s, t0] of sources) if (t0 < T[s]) { T[s] = t0; h.push(t0, s); }
  while (h.s) {
    const u = h.pop(); if (done[u]) continue; done[u] = 1; const tu = T[u];
    if (!reverse) {
      for (let e = G.off[u]; e < G.off[u + 1]; e++) {
        const te = edgeT[e]; if (te === Infinity) continue; const v = G.tgt[e], nt = tu + te;
        if (nt < T[v]) { T[v] = nt; if (withExtra) { D[v] = D[u] + G.len[e]; U[v] = U[u] + Math.max(0, G.elev[v] - G.elev[u]); } h.push(nt, v); }
      }
    } else {
      for (let p = G.roff[u]; p < G.roff[u + 1]; p++) {
        const e = G.redge[p], te = edgeT[e]; if (te === Infinity) continue; const v = G.rsrc[p], nt = tu + te;
        if (nt < T[v]) { T[v] = nt; if (withExtra) { D[v] = D[u] + G.len[e]; U[v] = U[u] + Math.max(0, G.elev[u] - G.elev[v]); } h.push(nt, v); }
      }
    }
  }
  return { T, D, U };
}

const SNAP_F = 1.3, SNAP_V = 15 / 3.6; // jalan kaki/gang ke node terdekat: faktor kelokan, m/s
const FAR_M = 2000; // titik tujuan lebih jauh dari ini dari graf dianggap di luar jangkauan data
// sisa jarak ke tujuan di luar graf: 2 km pertama sebagai jalan kecil, selebihnya garis lurus x 1,3 pada kecepatan antarkota
const anchorSnapT = (d, farV) => d <= FAR_M ? d * SNAP_F / SNAP_V : FAR_M * SNAP_F / SNAP_V + (d - FAR_M) * SNAP_F / farV;

function route(msg) {
  const sp = msg.speeds; // km/jam per kelas
  const farV = (msg.farSpeed > 0 ? msg.farSpeed : 40) / 3.6;
  const edgeT = new Float32Array(G.m);
  for (let e = 0; e < G.m; e++) { const v = sp[G.cls[e]]; edgeT[e] = v > 0 ? G.len[e] / (v / 3.6) : Infinity; }
  const nc = cellNode.length, out = { anchors: [], poi: {}, home: null };
  const homeSnap = msg.home ? nearest(msg.home.lat, msg.home.lng) : null;
  const homeA = [];
  for (const a of msg.anchors) {
    const s = nearest(a.lat, a.lng), st = anchorSnapT(s.dist, farV);
    const f = dijkstra([[s.node, st]], edgeT, false, true), b = dijkstra([[s.node, st]], edgeT, true, true);
    const tOut = new Float32Array(nc), tRT = new Float32Array(nc), km = new Float32Array(nc), climb = new Float32Array(nc);
    const add = (node, snap) => { const ct = snap * SNAP_F / SNAP_V; return [(f.T[node] + ct) / 60, (f.T[node] + b.T[node] + 2 * ct) / 60, (f.D[node] + b.D[node] + 2 * (snap + s.dist) * SNAP_F) / 1000, f.U[node] + b.U[node]]; };
    for (let i = 0; i < nc; i++) { const r = add(cellNode[i], cellSnap[i]); tOut[i] = r[0]; tRT[i] = r[1]; km[i] = r[2]; climb[i] = r[3]; }
    out.anchors.push({ tOut, tRT, km, climb, snap: s.dist });
    if (homeSnap) homeA.push(add(homeSnap.node, homeSnap.dist));
  }
  for (const [key, nodes] of Object.entries(msg.poi)) {
    const arr = new Float32Array(nc).fill(NaN);
    if (nodes.length) {
      const r = dijkstra(nodes.map(x => [x, 0]), edgeT, true, false);
      for (let i = 0; i < nc; i++) arr[i] = (r.T[cellNode[i]] + cellSnap[i] * SNAP_F / SNAP_V) / 60;
      if (homeSnap) (out.homePoi ||= {})[key] = (r.T[homeSnap.node] + homeSnap.dist * SNAP_F / SNAP_V) / 60;
    }
    out.poi[key] = arr;
  }
  if (homeSnap) out.home = homeA.map(r => ({ tOut: r[0], tRT: r[1], km: r[2], climb: r[3] }));
  return out;
}

self.onmessage = (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'load') {
      G = parse(msg.graph); cellNode = msg.cellNode; cellSnap = msg.cellSnap; grid = buildGrid();
      self.postMessage({ type: 'loaded', id: msg.id, n: G.n, m: G.m });
    } else if (msg.type === 'route') {
      const t0 = performance.now(); const r = route(msg);
      const transfer = [];
      r.anchors.forEach(a => transfer.push(a.tOut.buffer, a.tRT.buffer, a.km.buffer, a.climb.buffer));
      Object.values(r.poi).forEach(a => transfer.push(a.buffer));
      self.postMessage({ type: 'routed', id: msg.id, ms: performance.now() - t0, ...r }, transfer);
    } else if (msg.type === 'nodeAt') {
      self.postMessage({ type: 'nodeAt', id: msg.id, ...nearest(msg.lat, msg.lng) });
    }
  } catch (e) { self.postMessage({ type: 'error', id: msg.id, error: String(e && e.stack || e) }); }
};
