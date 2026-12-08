# Peta Relokasi: catatan untuk Claude Code

Baca README.md dulu. Ringkasan aturan dan jebakan yang sudah ditemui:

## Aturan proyek
- Gratis penuh, tanpa server: GitHub Pages + GitHub Actions. Pustaka JS di `site/vendor/`, tanpa CDN.
- General: wilayah baru cukup lewat `regions/<slug>.json`. Jangan menulis kode khusus satu wilayah.
- Teks UI, kode, dokumen, dan pesan commit berbahasa Indonesia. Jangan pakai em-dash.
- Sebelum mengubah struktur `graph.bin`, `cells.json`, atau `meta.json`, jelaskan rencananya ke pengguna dulu.
- Commit kecil-kecil. Akhir baris LF (di Windows, tulis file dengan `newline="\n"` bila memakai Python).

## Lingkungan lokal (Windows)
- Python: `.venv\Scripts\python.exe` (Python 3.12). Jangan pakai `python` dari PATH (3.8).
  Bila `.venv` hilang: `C:\Users\user\anaconda3\envs\AI_CLI\python.exe -m venv .venv` lalu `-m pip install -r pipeline/requirements.txt`.
- CLI pmtiles ada di `C:\Users\user\bin\pmtiles.exe`.
- Server lokal: `.venv\Scripts\python.exe tools/serve.py` (port 8000; ada di `.claude/launch.json`).

## Menambah wilayah baru
1. Buat `regions/<slug>.json` (lihat tabel kunci di README dan contoh `regions/contoh-bandung.json`).
2. Opsional, uji di laptop:
   `.venv\Scripts\python.exe pipeline/build_region.py regions/<slug>.json --overpass-url https://maps.mail.ru/osm/tools/overpass/api`
   Hasil lokal di `site/data/<slug>/` JANGAN di-commit (basemap besar akan masuk riwayat git dua kali). Kembalikan juga `site/data/regions.json` sebelum commit.
3. Commit config, push, lalu jalankan workflow:
   `gh workflow run "Bangun wilayah" -f region=<slug>`
   Workflow membangun data, meng-commit `site/data/`, lalu "Terbitkan ke GitHub Pages" berjalan otomatis.
4. Pantau dengan `gh run list` / `gh run watch <id>`, lalu `git pull`. Situs: https://taufiqmus.github.io/peta-relokasi/#<slug>

## Jebakan yang sudah ditemui
- overpass-api.de sering penuh (502) dan endpoint `/status`-nya menggantung. Pipeline sudah mematikan cek status osmnx; pakai `--overpass-url` atau env `OVERPASS_URL` (workflow memakai maps.mail.ru secara bawaan).
- Build pertama satu wilayah sekelas DIY sekitar 30 menit; berikutnya memakai cache `.cache/`.
- Peta dasar dibatasi di bawah 95 MB per file (batas GitHub 100 MB). Total situs Pages maksimal 1 GB.
- `speeds` di config dibaca saat build dan disalin ke `meta.json`. Setelah mengubah `speeds`, build ulang. Build lokal tanpa `--basemap` menulis `"basemap": null`.
- Kalibrasi kecepatan: `tools/kalibrasi.py regions/<slug>.json --fit` memakai kunci `calibration` di config.
- Push yang mengubah `.github/workflows/` butuh token gh ber-scope `workflow` (sudah diberikan).
- Area gabungan banyak kota (mis. `regions/jabodetabek.json`, `area.place` berupa list) membuat kueri fitur Overpass ditolak (413) bila poligon tidak disederhanakan; pipeline sudah menyederhanakannya.
- Beberapa wilayah boleh dibangun paralel lewat workflow: `site/data/regions.json` disusun ulang dari semua `meta.json`.
- Tujuan antarkota: `meta.hubs` (stasiun, bandara IATA, terminal). Wilayah lama perlu build ulang agar pilihan moda muncul.
