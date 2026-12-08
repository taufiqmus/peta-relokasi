# Peta Relokasi

Alat untuk mencari lokasi tinggal terbaik di suatu wilayah berdasarkan titik-titik yang sering kamu tuju (kantor, kampus, rumah keluarga), frekuensinya, kendaraan, biaya bensin, waktu tempuh, energi, fasilitas sekitar, dan risiko lingkungan.

- **Gratis penuh.** Data dari OpenStreetMap dan Copernicus DEM, dihosting di GitHub Pages.
- **Tanpa server.** Rute dihitung di browser (Dijkstra di Web Worker) di atas jaringan jalan OSM.
- **General.** Wilayah mana pun cukup didefinisikan lewat satu file config.

## Cara kerja

```
regions/<wilayah>.json  ->  pipeline/build_region.py  ->  site/data/<wilayah>/  ->  GitHub Pages
  (config)                  (sekali per wilayah,           meta.json, graph.bin,      (situs statis)
                             lokal atau GitHub Actions)     cells.json, basemap.pmtiles
```

Di browser:

1. Kamu menentukan titik tujuan, lewat pencarian (Photon/OSM), klik di peta, atau geser pin.
2. Worker menghitung waktu dan jarak pulang-pergi dari setiap sel heksagon (H3, sekitar 0,7 km²) ke setiap titik tujuan, termasuk tanjakan.
3. Skor tiap sel adalah gabungan berbobot dari faktor-faktor yang bisa kamu atur:
   - biaya transport
   - jam di jalan
   - akses ke rumah sakit, pasar, SPBU, dan fasilitas lain
   - suasana (sepi atau ramai)
   - ketinggian
   - layer tambahan dari config (risiko bencana, harga sewa, dan sebagainya)
4. Zona dengan skor dalam X% dari sel terbaik diberi garis merah.

## Mulai cepat (lokal)

```bash
pip install -r pipeline/requirements.txt
python pipeline/build_region.py regions/diy.json --basemap   # --basemap butuh CLI pmtiles, opsional
python tools/serve.py                                       # buka http://localhost:8000
```

Proses pertama untuk DIY butuh sekitar 30 menit. Data jalan diunduh dari Overpass dan DEM dari AWS (keduanya gratis), lalu disimpan di `.cache/`. Proses berikutnya memakai cache dan jauh lebih cepat.

Server Overpass utama (overpass-api.de) sering penuh. Bila build tertahan atau gagal dengan 502/504, pakai server lain:

```bash
python pipeline/build_region.py regions/diy.json --overpass-url https://maps.mail.ru/osm/tools/overpass/api
```

Bisa juga lewat variabel lingkungan `OVERPASS_URL`. Workflow "Bangun wilayah" memakai server ini secara bawaan.

**Uji tanpa internet** (data jalan sintetis berbentuk grid, hanya untuk memastikan semuanya jalan):

```bash
python tools/make_synthetic.py
python pipeline/build_region.py regions/diy.json --osm-file .cache/synth.osm --out site/data/uji --name "Uji sintetis"
```

## Terbitkan ke GitHub Pages

1. Buat repo baru di GitHub, lalu push isi folder ini.
2. Buka **Settings → Pages → Source: GitHub Actions**.
3. Buka **Actions → "Bangun wilayah" → Run workflow**, isi `diy`.
   - Workflow ini membangun data, meng-commit-nya ke `site/data/`, lalu workflow "Terbitkan ke GitHub Pages" berjalan otomatis.
4. Situs tersedia di `https://<username>.github.io/<repo>/`. Wilayah lain bisa dibuka lewat `#<slug>` di URL atau menu Wilayah.

GitHub Actions gratis tanpa batas untuk repo publik. Untuk repo privat, kuota gratisnya 2.000 menit per bulan.

## Menambah wilayah

Buat `regions/<nama>.json`. Contoh minimal (lihat juga `regions/contoh-bandung.json`):

```json
{
  "slug": "bandung",
  "name": "Bandung Raya",
  "area": { "place": "Kota Bandung, Jawa Barat, Indonesia" },
  "context_km": 25
}
```

| Kunci | Arti |
|---|---|
| `area` | Batas wilayah. Pilih salah satu: `place` (nama untuk Nominatim), `bbox` `[barat, selatan, timur, utara]`, atau `geojson` (path file poligon). |
| `h3_res` | Resolusi sel. 8 ≈ 0,74 km² (default), 7 ≈ 5 km² untuk wilayah sangat luas, 9 ≈ 0,1 km² untuk kota kecil. |
| `buffer_km` | Jalan lengkap diambil sampai sejauh ini di luar batas wilayah (default 5). |
| `context_km` | Jalan utama diambil sampai sejauh ini. Isi ini supaya titik tujuan di luar wilayah tetap terjangkau (DIY memakai 45 km agar Solo masuk). |
| `speeds` | Ganti kecepatan rata-rata per kelas jalan, mis. `{"motor": {"primary": 40}}`. Untuk motor, `motorway: 0` artinya dilarang masuk tol. |
| `calibration` | Rute dengan waktu nyata untuk kalibrasi: `[{"name","from":[lat,lng],"to":[lat,lng],"minutes","vehicle"}]`. Dipakai `tools/kalibrasi.py`, tidak memengaruhi build. |
| `poi` | Ganti kategori fasilitas beserta tag OSM-nya. Default: rumah sakit, klinik, pasar/swalayan, SPBU, tempat ibadah, sekolah. |
| `density` | Sumber kepadatan penduduk: `{"raster": "path/worldpop.tif"}` atau `{"geojson": ..., "property": ...}`. Tanpa ini dipakai proksi kerapatan persimpangan. |
| `layers` | Layer tambahan dari GeoJSON poligon: `{"key","label","geojson","property","good":"low"/"high","note"}`. |
| `admin_names` | GeoJSON berisi nama wilayah administratif, untuk label peringkat. |
| `scenario` | Titik tujuan dan rumah pembanding bawaan. Titik antarkota boleh diberi `"mode": "stasiun" / "bandara" / "terminal"`, `"hub"` (sebagian nama simpul, mis. `"Gambir"`), `"wait_min"`, `"leg_min"`, dan `"fare"` (tarif sekali jalan). Contoh: `regions/jabodetabek.json`. |
| `currency`, `fuel_price` | Simbol mata uang, locale, dan harga BBM per liter. `fuel_price` boleh satu angka atau per kendaraan, mis. `{"motor": 10000, "mobil": 15950}`. |
| `vot` | Nilai waktu bawaan per jam (default 25000). DIY memakai 16000, sekitar UMK 2026 Kota Yogyakarta dibagi 173 jam kerja per bulan. |
| `basemap_maxzoom` | Zoom maksimum peta dasar (default 14, otomatis diturunkan bila file > 95 MB). |

**Wilayah besar** (satu pulau atau negara): Overpass bisa menolak permintaan yang terlalu besar. Unduh ekstrak dari Geofabrik, potong dengan osmium, lalu pakai `--osm-file`:

```bash
osmium extract -b 109.9,-8.3,111.0,-7.4 java-latest.osm.pbf -o .cache/region.osm
python pipeline/build_region.py regions/x.json --osm-file .cache/region.osm
```

## Kalibrasi kecepatan

```bash
python tools/kalibrasi.py regions/diy.json --fit
```

Skrip ini merutekan setiap pasangan di `calibration` persis seperti worker di browser, lalu menampilkan waktu model, waktu nyata, km per kelas jalan, dan total tanjakan. `--fit` mengusulkan satu faktor pengali untuk semua kecepatan. Satu faktor dipilih karena rute antarkota hampir seluruhnya lewat trunk dan primary, jadi beberapa rute saja tidak cukup untuk menaksir kecepatan tiap kelas secara terpisah. Kecepatan dibaca dari config, jadi hasilnya bisa dicek tanpa build ulang. Setelah config diubah, build ulang (dengan `--basemap` bila peta dasar dipakai) supaya `meta.json` ikut berubah.

Kalibrasi DIY (motor, 3 rute dari Jl. Kaliurang km 5,5, faktor 0,843 dari kecepatan bawaan):

| Rute | Nyata | Sebelum | Sesudah |
|---|---|---|---|
| Kampus UNY Semanu | 80 mnt | 61 mnt (-24%) | 72 mnt (-10%) |
| Kartasura | 85 mnt | 73 mnt (-15%) | 86 mnt (+1%) |
| Wates | 50 mnt | 45 mnt (-9%) | 54 mnt (+8%) |

Rute Semanu menanjak sekitar 530 m (rute lain sekitar 150 m), jadi sisa galatnya kemungkinan dari tanjakan Patuk, yang tidak bisa diwakili kecepatan per kelas jalan. Kecepatan mobil diskalakan dengan faktor yang sama tetapi belum diverifikasi dengan waktu nyata.

## Format data

| File | Isi |
|---|---|
| `graph.bin` | Header `RGR1`, n, m. Lalu lat/lng ×1e6 (int32), offset CSR (uint32 n+1), target (uint32 m), panjang meter (float32 m), ketinggian (int16 n), kelas jalan (uint8 m). Berarah, jalan satu arah dihormati. |
| `cells.json` | Per sel H3: node terdekat, jarak snap, ketinggian, kepadatan, nilai layer. |
| `meta.json` | Kecepatan per kelas, node POI per kategori, nama tempat, simpul antarkota (`hubs`: nama, jenis, node, lat, lng), layer, skenario, atribusi. |

## Model dan batasan

- **Kecepatan:** rata-rata per kelas jalan, tanpa kemacetan real-time. Kalibrasi lewat `speeds`.
- **Tujuan di luar jangkauan data** (lebih dari 2 km dari jalan di graf, mis. Semarang untuk DIY): sisa jarak dihitung garis lurus × 1,3 pada kecepatan trunk, ditandai ± di popup. Untuk hasil lebih akurat, naikkan `context_km`.
- **Bensin:** jarak ÷ konsumsi km/L, ditambah bensin tanjakan = massa × g × total tanjakan ÷ (20% × 32 MJ/L).
- **Energi tubuh:** sekitar 170 kkal/jam naik motor, 120 kkal/jam menyetir.
- **Tujuan antarkota lewat simpul:** stasiun kereta (`railway=station/halt`, tanpa MRT/LRT), bandara berkode IATA, dan terminal bus (`amenity=bus_station`) dari OSM. Jalan dari rumah ke simpul dirutekan di peta; waktu tunggu, lama perjalanan, dan tarif diisi pengguna. Bensin, servis, dan energi tubuh hanya dihitung untuk bagian jalan.
- **Perjalanan berantai** (kampus lalu Jogja) belum dimodelkan. Setiap titik dihitung pulang-pergi dari rumah.
- **Layer DIY** (`regions/diy/kapanewon_diy.geojson`):
  - batas wilayah dan kepadatan penduduk 2022: data BPS
  - risiko (kekeringan, longsor, Merapi, pesisir, gempa) dan harga sewa: **estimasi kualitatif**. Ganti dengan data InaRISK/BNPB untuk analisis serius.
- **Pencarian** memakai layanan publik photon.komoot.io (wajar pakai, tanpa kunci API).
- **Peta dasar OSM online** (opsi cadangan bila belum ada PMTiles) tunduk pada kebijakan pemakaian tile OSM. Untuk pemakaian rutin, pakai PMTiles.

## Atribusi dan lisensi pustaka

- Data peta © OpenStreetMap contributors (ODbL).
- Ketinggian: Copernicus DEM GLO-30 © ESA/DLR.
- Peta dasar: Protomaps.
- Pustaka di `site/vendor/`: MapLibre GL JS (BSD-3), pmtiles (BSD-3), @protomaps/basemaps (BSD-3), h3-js (Apache-2.0).
