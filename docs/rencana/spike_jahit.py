"""Spike: apakah node dua graf yang dibangun terpisah bisa dicocokkan lewat koordinat bulat 1e-6?"""
import sys, time, math
from pathlib import Path
import numpy as np, networkx as nx, osmnx as ox
from shapely.geometry import box
ROOT = Path(sys.argv[1])
sys.path.insert(0, str(ROOT / "tools")); sys.path.insert(0, str(ROOT / "pipeline"))
from kalibrasi import read_graph
from build_region import MAIN_FILTER, road_class, DEFAULT_SPEEDS, CLASSES
ox.settings.use_cache = True; ox.settings.cache_folder = str(ROOT / ".cache" / "osmnx")
ox.settings.requests_timeout = 600; ox.settings.overpass_rate_limit = False
ox.settings.overpass_url = "https://maps.mail.ru/osm/tools/overpass/api"

D = read_graph(ROOT / "site/data/diy/graph.bin")
dkey = {(int(round(a * 1e6)), int(round(b * 1e6))): i for i, (a, b) in enumerate(zip(D["lat"], D["lng"]))}
print("DIY node", D["n"], "kunci unik", len(dkey))

def fetch(name, poly, **kw):
    t = time.time()
    G = ox.graph_from_polygon(poly, simplify=True, retain_all=True, **kw)
    G = ox.truncate.largest_component(G, strongly=True)
    print(f"{name}: {G.number_of_nodes()} node, {G.number_of_edges()} edge, {time.time()-t:.0f} dtk")
    return G

def match(name, G, inner):
    """inner: poligon tempat DIY seharusnya punya node yang sama (di luar pinggiran graf baru)."""
    tot = hit = 0
    for n, d in G.nodes(data=True):
        if not inner.contains(box(d["x"], d["y"], d["x"], d["y"]).centroid):
            continue
        tot += 1
        hit += (int(round(d["y"] * 1e6)), int(round(d["x"] * 1e6))) in dkey
    print(f"  {name}: {hit}/{tot} node cocok ({100*hit/max(1,tot):.1f}%)")

# A. jalan utama saja, melintasi batas timur DIY sampai Solo (mirip "penghubung")
A_box = box(110.40, -7.95, 110.90, -7.50)
GA = fetch("A jalan utama", A_box, custom_filter=MAIN_FILTER)
match("A, bagian dalam (pinggir 3 km dibuang)", GA, box(110.43, -7.92, 110.87, -7.53))
# B. jalan lengkap, wilayah kecil di Klaten yang menempel batas DIY (mirip wilayah tetangga)
B_box = box(110.48, -7.80, 110.66, -7.66)
GB = fetch("B jalan lengkap", B_box, network_type="drive")
match("B, semua", GB, B_box)
match("B, hanya zona buffer DIY (jalan lengkap di kedua graf)", GB, box(110.48, -7.80, 110.53, -7.70))

# gabung DIY + B lewat kunci koordinat, lalu rute dari Tugu Jogja ke node yang hanya ada di B
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
sp = DEFAULT_SPEEDS["motor"]
n = D["n"]; gid = {}; extra = []
for nd, d in GB.nodes(data=True):
    k = (int(round(d["y"] * 1e6)), int(round(d["x"] * 1e6)))
    if k in dkey: gid[nd] = dkey[k]
    else: gid[nd] = n; n += 1; extra.append((d["y"], d["x"]))
print("gabungan:", n, "node; simpul bersama", GB.number_of_nodes() - len(extra), "; node baru", len(extra))
src = np.repeat(np.arange(D["n"]), np.diff(D["off"]).astype(int)); dst = D["tgt"].astype(int)
v = np.array([sp[c] for c in CLASSES])[D["cls"]]; w = np.where(v > 0, D["len"] / np.maximum(v, 1e-9) * 3.6, np.inf)
s2, d2, w2 = [], [], []
for u, vv, d in GB.edges(data=True):
    c = sp[CLASSES[road_class(d.get("highway"))]]
    if c > 0: s2.append(gid[u]); d2.append(gid[vv]); w2.append(float(d["length"]) / c * 3.6)
ok = np.isfinite(w)
M = csr_matrix((np.r_[w[ok], w2], (np.r_[src[ok], s2], np.r_[dst[ok], d2])), shape=(n, n))
def near(la, lo, lat, lng): return int(np.argmin((lat - la) ** 2 + (lng - lo) ** 2))
lat = np.r_[D["lat"], [e[0] for e in extra]]; lng = np.r_[D["lng"], [e[1] for e in extra]]
tugu = near(-7.78297, 110.36708, D["lat"], D["lng"])
only = D["n"] + near(-7.72, 110.62, lat[D["n"]:], lng[D["n"]:])  # node baru terdekat ke tengah Klaten barat
t = time.time(); T = dijkstra(M, indices=tugu, min_only=False); el = time.time() - t
print(f"Tugu -> node khusus B ({lat[only]:.4f},{lng[only]:.4f}): {T[only]/60:.1f} mnt; node baru terjangkau {np.isfinite(T[D['n']:]).sum()}/{len(extra)}")
# pembanding: DIY saja ke node DIY terdekat dari titik yang sama
M0 = csr_matrix((w[ok], (src[ok], dst[ok])), shape=(D["n"], D["n"]))
T0 = dijkstra(M0, indices=tugu); j = near(lat[only], lng[only], D["lat"], D["lng"])
dd = math.hypot(D["lat"][j] - lat[only], (D["lng"][j] - lng[only]) * math.cos(math.radians(7.7))) * 111320
print(f"DIY saja: node terdekat {dd:.0f} m dari titik itu, {T0[j]/60:.1f} mnt + snap {dd*1.3/(15/3.6)/60:.1f} mnt")
