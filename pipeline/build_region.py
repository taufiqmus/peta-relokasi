"""Bangun data statis satu wilayah untuk Peta Relokasi.

Contoh:
  python pipeline/build_region.py regions/diy.json
  python pipeline/build_region.py regions/diy.json --osm-file data/diy.osm --skip-dem

Keluaran (default site/data/<slug>/):
  meta.json   info wilayah, kecepatan per kelas jalan, POI, nama tempat, layer
  graph.bin   graf jalan berarah (CSR) untuk routing di browser
  cells.json  sel H3: node terdekat, ketinggian, kepadatan, layer kustom
  basemap.pmtiles  (opsional, --basemap) peta dasar Protomaps
"""
import argparse, datetime as dt, json, math, os, shutil, struct, subprocess, sys
from pathlib import Path

import numpy as np
import networkx as nx
import osmnx as ox
import h3
import geopandas as gpd
from shapely.geometry import box, shape, Point, mapping
from shapely.ops import unary_union
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
           "residential", "service", "living_street", "track", "other"]
DEFAULT_SPEEDS = {  # km/jam efektif (termasuk persimpangan); 0 = tidak boleh lewat
    "motor": dict(motorway=0, trunk=50, primary=45, secondary=38, tertiary=32, unclassified=26,
                  residential=20, service=15, living_street=10, track=12, other=18),
    "mobil": dict(motorway=80, trunk=50, primary=44, secondary=36, tertiary=30, unclassified=24,
                  residential=18, service=12, living_street=8, track=8, other=15),
}
DEFAULT_POI = {
    "hospital": {"label": "Rumah sakit", "tags": {"amenity": ["hospital"]}},
    "clinic": {"label": "Klinik/puskesmas", "tags": {"amenity": ["clinic", "doctors"]}},
    "market": {"label": "Pasar/swalayan", "tags": {"amenity": ["marketplace"], "shop": ["supermarket", "convenience"]}},
    "fuel": {"label": "SPBU", "tags": {"amenity": ["fuel"]}},
    "worship": {"label": "Tempat ibadah", "tags": {"amenity": ["place_of_worship"]}},
    "school": {"label": "Sekolah", "tags": {"amenity": ["school"]}},
}
# simpul perjalanan antarkota: jenis -> tag OSM
HUB_TAGS = {
    "stasiun": {"railway": ["station", "halt"]},
    "bandara": {"aeroway": ["aerodrome"]},
    "terminal": {"amenity": ["bus_station"]},
}
NOT_RAIL = {"subway", "light_rail", "monorail", "funicular", "miniature"}  # bukan kereta antarkota/komuter
PLACE_RANK = {"city": 1, "town": 2, "suburb": 3, "village": 4, "quarter": 5, "neighbourhood": 6, "hamlet": 7}
MAIN_FILTER = '["highway"~"motorway|trunk|primary|secondary|tertiary"]'


def log(*a):
    print("[build]", *a, flush=True)


def km_to_deg(km, lat):
    return km / (111.32 * max(0.2, math.cos(math.radians(lat))))


# ---------------------------------------------------------------- area
def load_area(cfg, base):
    a = cfg["area"]
    if "bbox" in a:
        w, s, e, n = a["bbox"]
        return box(w, s, e, n)
    if "geojson" in a:
        g = gpd.read_file(base / a["geojson"]).to_crs(4326)
        # tutup celah tipis antar poligon admin
        return unary_union(g.geometry.values).buffer(0.0008).buffer(-0.0008)
    if "place" in a:
        log("geocode area:", a["place"])
        return ox.geocode_to_gdf(a["place"]).to_crs(4326).union_all()
    raise ValueError("area perlu salah satu: bbox, geojson, place")


# ---------------------------------------------------------------- roads
def load_graph(region, cfg, osm_file):
    lat = region.centroid.y
    net_poly = region.buffer(km_to_deg(cfg.get("buffer_km", 5), lat))
    ctx_km = cfg.get("context_km", 0)
    if osm_file:
        log("baca OSM lokal:", osm_file)
        G = ox.graph_from_xml(osm_file, simplify=True, retain_all=True)
    else:
        log("unduh jalan (Overpass), wilayah + buffer", cfg.get("buffer_km", 5), "km")
        G = ox.graph_from_polygon(net_poly, network_type="drive", simplify=True, retain_all=True)
        if ctx_km > cfg.get("buffer_km", 5):
            log("unduh jalan utama sampai", ctx_km, "km di luar wilayah")
            ctx_poly = region.buffer(km_to_deg(ctx_km, lat))
            G2 = ox.graph_from_polygon(ctx_poly, custom_filter=MAIN_FILTER, simplify=True, retain_all=True)
            G = nx.compose(G, G2)
    G = ox.truncate.largest_component(G, strongly=True)
    log("graf:", G.number_of_nodes(), "node,", G.number_of_edges(), "edge")
    return G, net_poly


def road_class(hw):
    if isinstance(hw, list):
        hw = hw[0]
    hw = str(hw or "").replace("_link", "")
    return CLASSES.index(hw) if hw in CLASSES else CLASSES.index("other")


# ---------------------------------------------------------------- DEM
def copernicus_urls(w, s, e, n):
    out = []
    for la in range(math.floor(s), math.ceil(n)):
        for lo in range(math.floor(w), math.ceil(e)):
            ns = ("N" if la >= 0 else "S") + f"{abs(la):02d}"
            ew = ("E" if lo >= 0 else "W") + f"{abs(lo):03d}"
            name = f"Copernicus_DSM_COG_10_{ns}_00_{ew}_00_DEM"
            out.append((name, f"https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif"))
    return out


def fetch_dem(bounds, dem_dir):
    import requests
    dem_dir.mkdir(parents=True, exist_ok=True)
    files = []
    for name, url in copernicus_urls(*bounds):
        f = dem_dir / f"{name}.tif"
        if not f.exists():
            log("unduh DEM", name)
            try:
                r = requests.get(url, timeout=300)
                if r.status_code == 404:  # ubin laut, memang tidak ada
                    continue
                r.raise_for_status()
                f.write_bytes(r.content)
            except Exception as e:
                log("  gagal, dilewati:", e)
                continue
        files.append(f)
    return files


class Raster:
    """Mosaik raster sederhana dengan sampling titik."""

    def __init__(self, files):
        import rasterio
        from rasterio.merge import merge
        srcs = [rasterio.open(f) for f in files]
        self.arr, self.tf = merge(srcs)
        self.arr = self.arr[0].astype("float32")
        self.nodata = srcs[0].nodata
        for s in srcs:
            s.close()

    def sample(self, lons, lats):
        from rasterio.transform import rowcol
        r, c = rowcol(self.tf, np.asarray(lons), np.asarray(lats))
        r, c = np.asarray(r), np.asarray(c)
        ok = (r >= 0) & (r < self.arr.shape[0]) & (c >= 0) & (c < self.arr.shape[1])
        out = np.zeros(len(r), dtype="float32")
        out[ok] = self.arr[r[ok], c[ok]]
        if self.nodata is not None:
            out[out == self.nodata] = 0
        return np.nan_to_num(out)


# ---------------------------------------------------------------- POI + places
def load_features(net_poly, cats, osm_file):
    tags = {}
    for c in cats.values():
        for k, vs in c["tags"].items():
            tags.setdefault(k, set()).update(vs)
    tags.setdefault("place", set()).update(PLACE_RANK)
    for t in HUB_TAGS.values():
        for k, vs in t.items():
            tags.setdefault(k, set()).update(vs)
    tags = {k: sorted(v) for k, v in tags.items()}
    # poligon disederhanakan (~200 m): poligon admin rinci membuat kueri Overpass ditolak (413)
    poly = net_poly.simplify(0.002)
    try:
        if osm_file:
            f = ox.features_from_xml(osm_file, polygon=poly, tags=tags)
        else:
            f = ox.features_from_polygon(poly, tags=tags)
    except ox._errors.InsufficientResponseError as e:  # tidak ada fitur sama sekali
        log("fitur kosong:", e)
        return gpd.GeoDataFrame(geometry=[], crs=4326)
    return f


# ---------------------------------------------------------------- helpers
def snap_tree(lat, lng):
    k = math.cos(math.radians(float(np.mean(lat))))
    return cKDTree(np.c_[lat, np.asarray(lng) * k]), k


def write_graph(path, lat, lng, elev, src, dst, length, cls):
    n, m = len(lat), len(src)
    order = np.lexsort((dst, src))
    src, dst, length, cls = src[order], dst[order], length[order], cls[order]
    offs = np.zeros(n + 1, dtype="<u4")
    np.add.at(offs, src + 1, 1)
    offs = np.cumsum(offs).astype("<u4")
    with open(path, "wb") as f:
        f.write(b"RGR1" + struct.pack("<III", n, m, 0))
        f.write(np.round(np.asarray(lat) * 1e6).astype("<i4").tobytes())
        f.write(np.round(np.asarray(lng) * 1e6).astype("<i4").tobytes())
        f.write(offs.tobytes())
        f.write(dst.astype("<u4").tobytes())
        f.write(length.astype("<f4").tobytes())
        f.write(np.clip(np.round(elev), -32000, 32000).astype("<i2").tobytes())
        f.write(cls.astype("u1").tobytes())


def outline(region):
    from shapely.geometry import Polygon, MultiPolygon
    g = region.simplify(0.002)
    polys = [g] if g.geom_type == "Polygon" else list(g.geoms)
    return MultiPolygon([Polygon(p.exterior) for p in polys if p.area > 1e-6])


def area_km2(res):
    return h3.average_hexagon_area(res, unit="km^2")


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("config")
    ap.add_argument("--out", help="folder keluaran (default site/data/<slug>)")
    ap.add_argument("--osm-file", help="file .osm (XML) lokal, mis. hasil osmium extract")
    ap.add_argument("--skip-dem", action="store_true")
    ap.add_argument("--dem-dir", default=str(ROOT / ".cache" / "dem"))
    ap.add_argument("--basemap", action="store_true", help="ekstrak peta dasar PMTiles (butuh CLI pmtiles)")
    ap.add_argument("--basemap-source", help="URL/path PMTiles sumber (default: build Protomaps terbaru)")
    ap.add_argument("--name", help="ganti nama wilayah (mis. untuk uji)")
    ap.add_argument("--overpass-url", default=os.environ.get("OVERPASS_URL"),
                    help="endpoint Overpass lain bila server utama penuh, mis. https://maps.mail.ru/osm/tools/overpass/api")
    args = ap.parse_args()

    cfg_path = Path(args.config).resolve()
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    base = cfg_path.parent
    out = Path(args.out) if args.out else ROOT / "site" / "data" / cfg["slug"]
    slug = out.name
    if args.name:
        cfg["name"] = args.name
    out.mkdir(parents=True, exist_ok=True)
    ox.settings.use_cache = True
    ox.settings.cache_folder = str(ROOT / ".cache" / "osmnx")
    ox.settings.requests_timeout = 600
    # endpoint /status Overpass sering menggantung; tanpa ini osmnx menunggu requests_timeout per sub-kueri
    ox.settings.overpass_rate_limit = False
    if args.overpass_url:
        ox.settings.overpass_url = args.overpass_url.rstrip("/")
    ox.settings.log_console = False

    region = load_area(cfg, base)
    G, net_poly = load_graph(region, cfg, args.osm_file)

    # nodes
    ids = list(G.nodes)
    idx = {nid: i for i, nid in enumerate(ids)}
    lat = np.array([G.nodes[n]["y"] for n in ids])
    lng = np.array([G.nodes[n]["x"] for n in ids])
    gw, gs, ge, gn = lng.min(), lat.min(), lng.max(), lat.max()

    dem = None
    if not args.skip_dem:
        try:
            files = fetch_dem((gw, gs, ge, gn), Path(args.dem_dir))
            if files:
                dem = Raster(files)
        except Exception as e:
            log("DEM dilewati:", e)
    elev = dem.sample(lng, lat) if dem else np.zeros(len(ids), dtype="float32")

    # edges
    src, dst, length, cls = [], [], [], []
    for u, v, d in G.edges(data=True):
        src.append(idx[u]); dst.append(idx[v])
        length.append(float(d.get("length", 0)) or 1.0)
        cls.append(road_class(d.get("highway")))
    src, dst = np.array(src), np.array(dst)
    length, cls = np.array(length), np.array(cls)
    write_graph(out / "graph.bin", lat, lng, elev, src, dst, length, cls)
    tree, kx = snap_tree(lat, lng)

    def snap(la, lo):
        d, j = tree.query(np.c_[la, np.asarray(lo) * kx])
        return j, d * 111320.0

    # cells
    res = cfg.get("h3_res", 8)
    cells = sorted(h3.geo_to_cells(mapping(region), res))
    clat, clng = np.array([h3.cell_to_latlng(c) for c in cells]).T
    cnode, csnap = snap(clat, clng)
    log("sel H3 res", res, ":", len(cells))
    cell_index = {c: i for i, c in enumerate(cells)}
    celev = dem.sample(clng, clat) if dem else np.zeros(len(cells), dtype="float32")

    # density
    dens_cfg = cfg.get("density") or {}
    dens_kind = "proxy"
    if dens_cfg.get("raster"):
        log("kepadatan dari raster", dens_cfg["raster"])
        import rasterio
        with rasterio.open(dens_cfg["raster"]) as rs:
            win = rasterio.windows.from_bounds(*region.bounds, transform=rs.transform)
            arr = rs.read(1, window=win).astype("float64")
            tf = rs.window_transform(win)
            nod = rs.nodata
        rows, cols = np.nonzero(np.isfinite(arr) & (arr > 0) & (arr != (nod if nod is not None else -1e30)))
        xs, ys = rasterio.transform.xy(tf, rows, cols)
        acc = np.zeros(len(cells))
        for x, y, v in zip(xs, ys, arr[rows, cols]):
            i = cell_index.get(h3.latlng_to_cell(y, x, res))
            if i is not None:
                acc[i] += v
        dens = acc / area_km2(res); dens_kind = "pop"
    elif dens_cfg.get("geojson"):
        g = gpd.read_file(base / dens_cfg["geojson"]).to_crs(4326)
        pts = gpd.GeoDataFrame(geometry=gpd.points_from_xy(clng, clat), crs=4326)
        j = gpd.sjoin(pts, g[[dens_cfg["property"], "geometry"]], how="left", predicate="within")
        j = j[~j.index.duplicated()]
        dens = j[dens_cfg["property"]].fillna(0).to_numpy(); dens_kind = "pop"
    else:  # proxy: jumlah persimpangan per km2 di sekitar sel
        cnt = np.zeros(len(cells))
        for la, lo in zip(lat, lng):
            i = cell_index.get(h3.latlng_to_cell(la, lo, res))
            if i is not None:
                cnt[i] += 1
        sm = np.array([np.mean([cnt[cell_index[n]] for n in h3.grid_disk(c, 1) if n in cell_index]) for c in cells])
        dens = sm / area_km2(res)

    # custom layers (GeoJSON poligon dengan properti angka)
    layers_meta, layer_vals = [], {}
    for L in cfg.get("layers", []):
        g = gpd.read_file(base / L["geojson"]).to_crs(4326)
        pts = gpd.GeoDataFrame(geometry=gpd.points_from_xy(clng, clat), crs=4326)
        j = gpd.sjoin(pts, g[[L["property"], "geometry"]], how="left", predicate="within")
        j = j[~j.index.duplicated()]
        vals = j[L["property"]].to_numpy(dtype="float64")
        layer_vals[L["key"]] = [None if not np.isfinite(v) else round(float(v), 3) for v in vals]
        layers_meta.append({k: L[k] for k in ("key", "label", "good", "unit", "note", "target") if k in L})
        log("layer", L["key"], "terisi", int(np.isfinite(vals).sum()), "sel")
    # nama wilayah admin opsional untuk label
    admin = None
    if cfg.get("admin_names"):
        A = cfg["admin_names"]
        g = gpd.read_file(base / A["geojson"]).to_crs(4326)
        pts = gpd.GeoDataFrame(geometry=gpd.points_from_xy(clng, clat), crs=4326)
        j = gpd.sjoin(pts, g[[A["property"], "geometry"]], how="left", predicate="within")
        j = j[~j.index.duplicated()]
        names = sorted(set(j[A["property"]].dropna()))
        admin = {"names": names, "cell": [names.index(v) if isinstance(v, str) else -1 for v in j[A["property"]]]}

    # POI & places
    cats = cfg.get("poi") or DEFAULT_POI
    feats = load_features(net_poly, cats, args.osm_file)
    poi_meta, places = {}, []
    if len(feats):
        cent = feats.geometry.representative_point()
        for key, c in cats.items():
            m = np.zeros(len(feats), dtype=bool)
            for k, vs in c["tags"].items():
                if k in feats.columns:
                    m |= feats[k].isin(vs).to_numpy()
            if m.any():
                j, _ = snap(cent[m].y.to_numpy(), cent[m].x.to_numpy())
                poi_meta[key] = {"label": c["label"], "nodes": sorted(set(int(x) for x in j)), "count": int(m.sum())}
            else:
                poi_meta[key] = {"label": c["label"], "nodes": [], "count": 0}
            log("POI", key, poi_meta[key]["count"])
        if "place" in feats.columns:
            pm = feats["place"].isin(PLACE_RANK) & feats.get("name", gpd.pd.Series(index=feats.index)).notna()
            for (_, r), pt in zip(feats[pm].iterrows(), cent[pm]):
                places.append([str(r["name"]), round(pt.y, 5), round(pt.x, 5), PLACE_RANK[r["place"]]])
    log("nama tempat:", len(places))
    hubs = load_hubs(feats, snap) if len(feats) else []

    # cells.json
    cells_out = {
        "res": res, "h3": cells, "node": [int(x) for x in cnode], "snap": [int(round(x)) for x in csnap],
        "elev": [int(round(x)) for x in celev], "dens": [round(float(x), 1) for x in dens],
        "layers": layer_vals,
    }
    if admin:
        cells_out["admin"] = admin
    (out / "cells.json").write_text(json.dumps(cells_out, separators=(",", ":")), encoding="utf-8")

    # basemap
    basemap = None
    if args.basemap:
        basemap = build_basemap(out, (gw, gs, ge, gn), args.basemap_source, cfg.get("basemap_maxzoom", 14))

    w, s, e, n = region.bounds
    meta = {
        "slug": slug, "name": cfg["name"], "bbox": [round(w, 5), round(s, 5), round(e, 5), round(n, 5)],
        "graph_bbox": [round(gw, 5), round(gs, 5), round(ge, 5), round(gn, 5)],
        "outline": mapping(outline(region)),
        "h3_res": res, "classes": CLASSES,
        "speeds": {p: {**DEFAULT_SPEEDS[p], **cfg.get("speeds", {}).get(p, {})} for p in DEFAULT_SPEEDS},
        "currency": cfg.get("currency", {"symbol": "Rp", "locale": "id-ID"}),
        "fuel_price": cfg.get("fuel_price", 10000),  # angka, atau {"motor": .., "mobil": ..}
        "vot": cfg.get("vot", 25000),
        "poi": poi_meta, "places": places, "hubs": hubs, "layers": layers_meta,
        "density_kind": dens_kind, "has_elev": dem is not None,
        "scenario": cfg.get("scenario"), "basemap": basemap,
        "counts": {"nodes": len(ids), "edges": int(len(src)), "cells": len(cells)},
        "built": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"),
        "attribution": "© OpenStreetMap contributors" + (" · Copernicus DEM GLO-30" if dem else ""),
    }
    (out / "meta.json").write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    update_index(out.parent)
    log("selesai ->", out)


def load_hubs(feats, snap):
    """Simpul antarkota bernama: [nama, jenis, node, lat, lng], satu per nama per jenis."""
    col = lambda k: feats[k] if k in feats.columns else gpd.pd.Series(None, index=feats.index, dtype=object)
    name, cent = col("name"), feats.geometry.representative_point()
    out, seen = [], set()
    for kind, t in HUB_TAGS.items():
        m = np.zeros(len(feats), dtype=bool)
        for k, vs in t.items():
            m |= col(k).isin(vs).to_numpy()
        m &= name.notna().to_numpy()
        if kind == "stasiun":
            m &= ~col("station").isin(NOT_RAIL).to_numpy()
        if kind == "bandara":  # hanya bandara berkode IATA (penerbangan komersial)
            m &= col("iata").notna().to_numpy()
        if not m.any():
            log("simpul", kind, 0)
            continue
        j, _ = snap(cent[m].y.to_numpy(), cent[m].x.to_numpy())
        iata = col("iata")[m].tolist()
        n0 = len(out)
        for nm, code, node, pt in zip(name[m].tolist(), iata, j, cent[m]):
            label = f"{nm} ({code})" if kind == "bandara" and isinstance(code, str) else str(nm)
            if (kind, label) in seen:
                continue
            seen.add((kind, label))
            out.append([label, kind, int(node), round(pt.y, 5), round(pt.x, 5)])
        log("simpul", kind, len(out) - n0)
    return sorted(out, key=lambda h: (h[1], h[0]))


def build_basemap(out, bounds, source, maxzoom=14):
    exe = shutil.which("pmtiles")
    if not exe:
        log("CLI pmtiles tidak ada, peta dasar dilewati")
        return None
    if not source:
        import requests
        today = dt.date.today()
        for d in range(0, 10):
            day = (today - dt.timedelta(days=d)).strftime("%Y%m%d")
            url = f"https://build.protomaps.com/{day}.pmtiles"
            if requests.head(url, timeout=30).status_code == 200:
                source = url
                break
    if not source:
        log("build Protomaps tidak ditemukan")
        return None
    w, s, e, n = bounds
    dest = out / "basemap.pmtiles"
    for z in range(maxzoom, 9, -1):  # GitHub menolak file > 100 MB
        log("ekstrak peta dasar zoom maks", z, "dari", source)
        subprocess.run([exe, "extract", source, str(dest), f"--bbox={w},{s},{e},{n}", f"--maxzoom={z}"], check=True)
        mb = dest.stat().st_size / 1e6
        log(f"  ukuran {mb:.1f} MB")
        if mb < 95:
            return "basemap.pmtiles"
    dest.unlink()
    log("peta dasar terlalu besar, dilewati")
    return None


def update_index(data_dir):
    """Bangun ulang regions.json dari semua <slug>/meta.json, supaya build paralel tidak saling menimpa."""
    idx = []
    for f in sorted(Path(data_dir).glob("*/meta.json")):
        m = json.loads(f.read_text(encoding="utf-8"))
        idx.append({"slug": m["slug"], "name": m["name"], "bbox": m["bbox"], "built": m["built"]})
    (Path(data_dir) / "regions.json").write_text(
        json.dumps(sorted(idx, key=lambda r: r["name"]), ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
