"""Bandingkan waktu tempuh model dengan waktu nyata, lalu usulkan kecepatan per kelas jalan.

Pasangan rute diambil dari kunci "calibration" di config wilayah:
  "calibration": [{"name": "...", "from": [lat, lng], "to": [lat, lng], "minutes": 80, "vehicle": "motor"}]

Pakai:
  python tools/kalibrasi.py regions/diy.json          # tabel model vs nyata + rincian km per kelas
  python tools/kalibrasi.py regions/diy.json --fit    # juga usulkan faktor pengali kecepatan

Routing meniru site/worker.js: Dijkstra di graph.bin, waktu snap ke node terdekat
= jarak x 1,3 / 15 km/jam. Kecepatan = DEFAULT_SPEEDS ditimpa "speeds" di config,
jadi hasil config baru bisa dicek tanpa membangun ulang data.
"""
import argparse, heapq, json, math, struct, sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
from build_region import CLASSES, DEFAULT_SPEEDS  # noqa: E402

SNAP_F, SNAP_V = 1.3, 15 / 3.6


def read_graph(path):
    b = Path(path).read_bytes()
    assert b[:4] == b"RGR1", "graph.bin tidak dikenal"
    n, m, _ = struct.unpack_from("<III", b, 4)
    o = 16

    def take(dt, count):
        nonlocal o
        a = np.frombuffer(b, dtype=dt, count=count, offset=o)
        o += a.nbytes
        return a
    lat, lng = take("<i4", n) / 1e6, take("<i4", n) / 1e6
    off, tgt, length = take("<u4", n + 1), take("<u4", m), take("<f4", m)
    elev = take("<i2", n)
    cls = take("u1", m)
    return dict(n=n, lat=lat, lng=lng, off=off, tgt=tgt, len=length, elev=elev, cls=cls)


def nearest(G, la, lo):
    k = math.cos(math.radians(la))
    d2 = (G["lat"] - la) ** 2 + ((G["lng"] - lo) * k) ** 2
    i = int(np.argmin(d2))
    return i, math.sqrt(d2[i]) * 111320


def route(G, edge_t, a, b):
    """Waktu (detik) dan km per kelas jalan dari a ke b, termasuk snap."""
    s, ds = nearest(G, *a)
    t, dt_ = nearest(G, *b)
    off, tgt = G["off"], G["tgt"]
    T = {s: 0.0}
    pred = {}
    done = set()
    h = [(0.0, s)]
    while h:
        tu, u = heapq.heappop(h)
        if u in done:
            continue
        done.add(u)
        if u == t:
            break
        for e in range(off[u], off[u + 1]):
            te = edge_t[e]
            if te == math.inf:
                continue
            v = int(tgt[e])
            nt = tu + te
            if nt < T.get(v, math.inf):
                T[v] = nt
                pred[v] = (u, e)
                heapq.heappush(h, (nt, v))
    if t not in T:
        return None
    km = np.zeros(len(CLASSES))
    climb = 0
    v = t
    while v != s:
        u, e = pred[v]
        km[G["cls"][e]] += G["len"][e] / 1000
        climb += max(0, int(G["elev"][v]) - int(G["elev"][u]))
        v = u
    snap_s = (ds + dt_) * SNAP_F / SNAP_V
    return dict(sec=T[t] + snap_s, snap_s=snap_s, km=km, climb=climb, snap_m=(ds, dt_))


def edge_times(G, speeds):
    v = np.array([speeds[c] for c in CLASSES], dtype="float64")[G["cls"]]
    with np.errstate(divide="ignore"):
        return np.where(v > 0, G["len"] / (v / 3.6), math.inf)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("config")
    ap.add_argument("--data", help="folder data wilayah (default site/data/<slug>)")
    ap.add_argument("--fit", action="store_true", help="usulkan satu faktor pengali kecepatan per kendaraan")
    args = ap.parse_args()
    cfg = json.loads(Path(args.config).read_text(encoding="utf-8"))
    data = Path(args.data) if args.data else ROOT / "site" / "data" / cfg["slug"]
    G = read_graph(data / "graph.bin")
    pairs = cfg.get("calibration") or []
    if not pairs:
        sys.exit('config belum punya kunci "calibration"')
    by_veh = {}
    for p in pairs:
        by_veh.setdefault(p.get("vehicle", "motor"), []).append(p)
    for veh, ps in by_veh.items():
        speeds = {**DEFAULT_SPEEDS[veh], **cfg.get("speeds", {}).get(veh, {})}
        et = edge_times(G, speeds)
        print(f"\n== {veh}: kecepatan {speeds}")
        rows = []
        for p in ps:
            r = route(G, et, p["from"], p["to"])
            if r is None:
                print(f"  {p['name']}: tidak terhubung")
                continue
            mod = r["sec"] / 60
            tot = r["km"].sum()
            mix = ", ".join(f"{CLASSES[i]} {k:.1f}" for i, k in enumerate(r["km"]) if k >= 0.5)
            print(f"  {p['name']}: model {mod:5.1f} mnt, nyata {p['minutes']} mnt, selisih {100 * (mod / p['minutes'] - 1):+5.1f}%,"
                  f" {tot:.1f} km ({tot / (r['sec'] / 3600):.1f} km/jam rata-rata), snap {r['snap_m'][0]:.0f}+{r['snap_m'][1]:.0f} m")
            print(f"     km per kelas: {mix}; total tanjakan {r['climb']} m")
            rows.append((r, p["minutes"] * 60))
        if args.fit and rows:
            # waktu = snap + jalan/k; cari u = 1/k yang meminimalkan galat relatif kuadrat
            a = np.array([(r["sec"] - r["snap_s"]) / real for r, real in rows])
            y = np.array([1 - r["snap_s"] / real for r, real in rows])
            u = float(a @ y / (a @ a))
            k = 1 / u
            print(f"  faktor pengali kecepatan terbaik: {k:.3f}")
            print("  usulan speeds:", json.dumps({c: (round(v * k) if v else 0) for c, v in speeds.items()}))


if __name__ == "__main__":
    main()
