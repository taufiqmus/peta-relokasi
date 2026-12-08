# Rencana: gabungan banyak wilayah

Status: usulan, menunggu persetujuan. Belum ada kode yang diubah.

## 1. Masalah

Sekarang satu wilayah adalah satu pulau. Kandidat rumah hanya dinilai di dalam wilayah yang sedang dibuka. Tujuan di luar wilayah sudah bisa diperkirakan, tetapi rumahnya sendiri tidak pernah bisa jatuh di luar batas wilayah itu.

Kalau titik tujuan seseorang tersebar di beberapa wilayah, jawaban terbaik bisa ada di wilayah tetangga atau di antara keduanya. Peta sekarang tidak pernah menilai tempat itu.

## 2. Yang dilihat pengguna

Pengguna memilih **beberapa wilayah sekaligus**, berapa pun jumlahnya. Semua wilayah yang dibuka menjadi satu peta, satu jaringan jalan, dan satu daftar peringkat.

### Bagian "Wilayah" di panel samping

```
Wilayah pencarian rumah
  [utama] DI Yogyakarta                 ✕
          Klaten                        ✕
  [ + Tambah wilayah ▾ ]

  Saran: titik 4 "Rumah keluarga" ada di Solo Raya.   [Buka juga]

  DI Yogyakarta dan Klaten tersambung lewat 15.262 simpul jalan.
  Kecepatan memakai kalibrasi DI Yogyakarta.
```

- Daftar "Tambah wilayah" berisi semua wilayah yang sudah dibangun. Yang paling dekat dengan titik-titik tujuan ditaruh di atas.
- Di peta, wilayah yang sudah dibangun tetapi belum dibuka tampil sebagai garis putus-putus. Klik garis itu untuk menambahkannya.
- Saran muncul bila ada titik tujuan di dalam wilayah yang belum dibuka, atau bila wilayah itu terletak di antara titik-titik tujuan. Saran tidak pernah membuka wilayah sendiri, karena tiap wilayah berarti unduhan 7 sampai 12 MB.
- Wilayah pertama adalah wilayah utama. Dari sana diambil nilai bawaan: harga BBM, nilai waktu, mata uang, dan kecepatan.

### Alamat

`#diy+klaten+solo-raya`. Alamat lama `#diy` tetap berlaku. Alamat ini bisa dibagikan.

### Tiga tingkat ketelitian

| Asal dan tujuan | Cara hitung | Tanda |
|---|---|---|
| Sama-sama di wilayah yang dibuka, atau wilayahnya bersambung | Rute lewat semua jalan | tanpa tanda |
| Tersambung hanya lewat penghubung (lihat tahap 2) | Rute lewat jalan utama | tanpa tanda |
| Tidak ada jalan yang menyambungkan | Garis lurus × 1,3 pada kecepatan jalan antarkota | ± |

Tidak ada kombinasi wilayah yang gagal dihitung. Semakin banyak wilayah dan penghubung yang dibangun, semakin sedikit tanda ±.

### Hal lain yang berubah di layar

- Tabel "Area teratas" menampilkan nama area beserta wilayahnya bila lebih dari satu wilayah dibuka.
- Faktor yang datanya tidak ada di semua wilayah yang dibuka (mis. risiko bencana dan harga sewa yang hanya ada di DIY) dimatikan secara bawaan dan diberi catatan "hanya di DI Yogyakarta". Pengguna boleh menyalakannya lagi.
- Bila tidak ada wilayah terbangun di sekitar sebuah titik tujuan, panel menulis: "Belum ada data jalan di sekitar titik ini. Waktunya diperkirakan (±)."

## 3. Tujuan, bukan tujuan, dan yang harus dihindari

**Tujuan**
- Jumlah wilayah yang digabung bebas. Tidak ada asumsi "wilayah utama dan satu tetangga".
- Tidak ada kode khusus satu wilayah atau satu kombinasi. Wilayah tetap cukup didefinisikan lewat `regions/<slug>.json`.
- Wilayah yang sudah dibangun tidak perlu dibangun ulang.
- Membuka satu wilayah saja, dengan semua tujuan di dalam data jalannya, memberi hasil yang sama persis dengan sekarang. Bila ada tujuan di luar data, tahap 2 mengganti perkiraan ± dengan rute sungguhan.
- Tetap gratis dan tanpa server.

**Bukan tujuan (tidak dikerjakan di rencana ini)**
- Membangun wilayah baru langsung dari browser. Wilayah tetap dibangun lewat workflow.
- Rute kereta, pesawat, dan bus yang dihitung otomatis. Lama perjalanan dan tarif tetap diisi pengguna.
- Perjalanan berantai.
- Mata uang campuran dalam satu gabungan.
- Kecepatan berbeda per wilayah di dalam satu gabungan (lihat 5.3).

**Yang harus dihindari**
- Perbandingan antarwilayah yang berat sebelah karena beda kalibrasi atau beda kelengkapan data. Kalau wilayah tetangga terlihat lebih baik, itu harus karena letaknya, bukan karena datanya.
- Unduhan besar tanpa sepengetahuan pengguna.

## 4. Pendekatan

### A. Satu config per kombinasi

Membuat `regions/jogja-solo.json` yang berisi daftar beberapa daerah, seperti `regions/jabodetabek.json` sekarang. Tanpa kode baru.

Ditolak. Setiap kombinasi harus dibangun sendiri (sekitar 30 menit) dan menyimpan ulang peta dasar 30 sampai 50 MB. Jumlah kombinasi meledak, dan batas 1 GB GitHub Pages cepat habis. Pengguna juga tidak bisa menggabungkan sendiri.

### B. Gabung di browser, ditambah penghubung (dipilih)

Tiap wilayah tetap dibangun sendiri. Browser memuat N `graph.bin` dan menggabungkannya menjadi satu graf. Wilayah yang berjauhan disambung oleh "penghubung", yaitu wilayah khusus berisi jalan utama saja.

Dipilih karena:
- Wilayah dibangun sekali, lalu bisa dipakai di kombinasi apa pun.
- Format `graph.bin` dan `cells.json` tidak berubah.
- Cara menambah wilayah tetap sama.

### C. Ubin jalan global

Jaringan jalan dipecah menjadi ubin tetap. Wilayah hanya menjadi daftar ubin.

Ditolak untuk sekarang. Ini yang paling bersih bila jumlah wilayah sudah puluhan, tetapi berarti menulis ulang pipeline, format data, dan workflow. Aturan "satu wilayah, satu config" juga hilang. Layak ditinjau lagi bila batas 1 GB mulai terasa.

### D. Layanan rute publik (mis. OSRM)

Ditolak. Melanggar aturan tanpa server, dan ribuan sel dikali banyak tujuan melampaui batas pakai wajar layanan gratis.

## 5. Rancangan

### 5.1 Menjahit graf

Dua graf yang dibangun terpisah memuat node OSM yang sama di area yang dicakup keduanya. Node itu dikenali dari koordinatnya: `graph.bin` menyimpan lat dan lng sebagai bilangan bulat (× 1e6), dan nilainya identik di kedua graf.

Langkah gabung, di dalam worker:
1. Untuk tiap graf, petakan node ke nomor global. Node dengan koordinat yang sudah ada memakai nomor yang sama.
2. Sambung semua ruas dengan nomor global, lalu susun ulang CSR.
3. Ruas kembar di area tumpang tindih dibiarkan. Dijkstra memilih yang tercepat, dan keduanya mewakili jalan yang sama.
4. Laporkan jumlah simpul bersama per pasangan graf, dan kelompok graf yang saling tersambung.

**Sudah diuji (8 Desember 2026)** dengan `graph.bin` DIY yang ada dan dua graf baru di sebelah timurnya:

| Uji | Hasil |
|---|---|
| Graf jalan utama Sleman sampai Solo, node di bagian dalam | 2.044 dari 2.044 cocok |
| Graf jalan lengkap di Klaten barat, node di zona yang jalannya lengkap di kedua graf | 6.357 dari 6.360 cocok |
| Gabungan DIY dan graf Klaten | tersambung lewat 15.262 simpul, semua 17.571 node baru terjangkau |
| Rute Tugu Yogyakarta ke node yang hanya ada di graf Klaten | 46,0 menit. Dengan DIY saja: 40,8 menit ke jalan utama terdekat, ditambah perkiraan 388 m terakhir |

Batas yang diketahui: ketiga graf diambil pada hari yang sama. Bila dua wilayah dibangun berjauhan waktunya dan node OSM di antaranya sempat digeser, node itu tidak cocok. Dampaknya kecil, karena penyambungan memakai ribuan simpul dan rute cukup lewat simpul berikutnya. Jumlah simpul bersama ditampilkan di panel supaya kasus buruk terlihat. Bila suatu saat jumlahnya anjlok, jalan keluarnya adalah berkas tambahan berisi ID node OSM per wilayah (butuh bangun ulang, tidak dikerjakan sekarang).

Wilayah bertetangga otomatis tumpang tindih, karena tiap wilayah mengambil jalan lengkap sampai `buffer_km` di luar batasnya dan jalan utama sampai `context_km`.

### 5.2 Sel kandidat

Sel = gabungan sel semua wilayah yang dibuka. Tiap sel menyimpan wilayah asalnya untuk nama area, layer, dan jenis kepadatan.

Bila dua wilayah yang dibuka tumpang tindih, wilayah yang lebih dulu di daftar menang:
- Resolusi sama: sel dengan ID H3 yang sama hanya dipakai sekali.
- Resolusi beda (README mengizinkan 7, 8, dan 9): sel wilayah yang belakangan dibuang bila induknya, atau anak tengahnya, pada resolusi wilayah yang lebih dulu sudah ada di sana. Pustaka h3-js sudah menyediakan fungsinya.

Skor dihitung per sel, jadi campuran resolusi tidak mengubah cara menilai.

### 5.3 Kecepatan: satu tabel untuk seluruh gabungan

Seluruh graf gabungan memakai tabel kecepatan wilayah utama. Panel menuliskannya.

Alasannya keadilan. DIY sudah dikalibrasi (faktor 0,843), sedangkan wilayah yang baru dibangun memakai kecepatan bawaan. Kalau tiap wilayah memakai tabelnya sendiri, wilayah yang belum dikalibrasi terlihat 16% lebih cepat, dan di area tumpang tindih Dijkstra selalu memilih salinan jalan yang lebih cepat. Hasil "tetangga lebih baik" bisa jadi cuma efek data.

Yang dikorbankan: beda kondisi lalu lintas antarwilayah (Jakarta dan Yogyakarta dalam satu gabungan) tidak terwakili. Ini catatan batasan. Ditingkatkan nanti bila ada dua wilayah yang sama-sama sudah dikalibrasi dan sering digabung.

### 5.4 Faktor yang tidak merata

| Faktor | Aturan saat wilayah digabung |
|---|---|
| Layer tambahan (risiko, sewa) | Daftar layer = gabungan semua wilayah. Layer yang tidak ada di semua wilayah yang dibuka: mati secara bawaan, diberi catatan. Bila dinyalakan, sel tanpa data bernilai netral. |
| Suasana (kepadatan) | DIY memakai data penduduk, wilayah lain memakai kerapatan persimpangan. Satuannya beda. Nilai dinormalkan per jenis data, lalu baru digabung. |
| Fasilitas (rumah sakit, pasar, dan lain-lain) | Node fasilitas semua wilayah digabung. Waktu ke fasilitas terdekat otomatis lintas wilayah. |
| Udara sejuk | Sel tanpa data ketinggian bernilai netral. Faktor mati secara bawaan bila ada wilayah tanpa data ketinggian. |
| Nama area | Tetap per wilayah asal sel (nama administratif bila ada, kalau tidak nama tempat OSM terdekat). |
| Stasiun, bandara, terminal | Daftar digabung. Tiap titik tujuan tetap punya satu simpul pilihan pengguna, seperti sekarang. Pilihan bawaan: yang terdekat ke tengah gabungan wilayah. Simpul milik wilayah yang ditutup tetap dipakai (yang disimpan adalah nama dan koordinatnya) dan diberi catatan. Lihat batasan di bagian 10. |

### 5.5 Tujuan dan sel yang tidak tersambung

Bila tidak ada jalan dari sebuah sel ke sebuah titik tujuan, waktu dan jaraknya dihitung dari garis lurus × 1,3 pada kecepatan `trunk`, dan pasangan itu ditandai ±. Ini perluasan dari aturan "tujuan di luar jangkauan data" yang sudah ada.

### 5.6 Penghubung (tahap 2)

Penghubung adalah config wilayah biasa dengan `"kind": "penghubung"`. Isinya jaringan jalan utama (tol, arteri, kolektor) untuk area luas, mis. satu pulau. Tanpa sel, tanpa fasilitas.

- Dibangun sekali lewat workflow yang sama.
- Dimuat otomatis hanya bila dibutuhkan. Urutannya: gabung dulu wilayah yang dibuka, lalu periksa. Penghubung dimuat bila areanya memuat wilayah yang dibuka, dan salah satu berlaku: wilayah yang dibuka terbagi menjadi lebih dari satu kelompok yang tidak tersambung, atau ada titik tujuan jalan raya yang lebih dari 2 km dari graf gabungan. Dua wilayah bertetangga yang sudah tersambung, dengan semua tujuan di dalamnya, tidak mengunduh apa pun tambahan.
- Kelas jalannya harus mencakup jalan non-tol, karena motor tidak boleh masuk tol.
- Boleh ada beberapa penghubung (satu per pulau).

Uji 5.1 menunjukkan Overpass terlalu lambat untuk area sebesar pulau (237 detik untuk jalan utama area 55 × 50 km). Sumber datanya ekstrak Geofabrik yang disaring dengan osmium di workflow, lalu masuk lewat `--osm-file` yang sudah ada.

Gerbang sebelum penghubung dipakai: `graph.bin` paling besar 15 MB dan paling banyak 400 ribu node. Bila lewat, kelas jalan terendah dibuang atau areanya dipecah.

### 5.7 Peta dasar (tahap 3)

Tiap wilayah punya `basemap.pmtiles` sendiri. Untuk gabungan, dipakai satu sumber peta yang mengambil ubin dari arsip mana pun yang memilikinya. Pustaka `pmtiles.js` di `site/vendor/` sudah punya yang dibutuhkan (`getZxy`, `errorOnMissingTile`).

Sebelum tahap ini selesai, dan sebagai cadangan bila gagal: saat lebih dari satu wilayah dibuka, peta dasar memakai pilihan "OSM online" yang sudah ada.

Penghubung boleh membawa peta dasar ringkas (zoom rendah) supaya area di antara wilayah tidak kosong.

### 5.8 Penyimpanan dan skenario

- Titik tujuan dan pengaturan disimpan sekali untuk seluruh situs, bukan per wilayah, karena titik tujuan adalah koordinat dan tidak terikat wilayah.
- Nilai yang tersimpan (titik tujuan, harga BBM, nilai waktu, bobot, faktor hidup atau mati) tidak berubah saat wilayah ditambah, dibuang, atau wilayah utama diganti. Nilai bawaan wilayah utama hanya dipakai bila belum ada yang tersimpan, atau saat tombol contoh ditekan.
- Pengunjung baru yang membuka `#diy` tetap mendapat skenario contoh wilayah itu, seperti sekarang.
- Aturan "mati secara bawaan" di 5.4 tidak menimpa pilihan tersimpan. Faktor yang datanya tidak merata dihitung mati selama keadaan itu berlangsung, kecuali pengguna menyalakannya saat itu (disimpan sebagai tanda terpisah). Kembali ke satu wilayah mengembalikan keadaan semula.
- Migrasi: saat belum ada simpanan global, kunci lama `relokasi:<slug>:state` dan `relokasi:<slug>:scen` milik wilayah utama dibaca sekali. Kunci lama wilayah lain dibiarkan.
- Tombol "Bawaan wilayah" menjadi satu tombol contoh per wilayah yang dibuka. Tombol itu mengisi titik tujuan dan rumah contoh, tanpa mengubah daftar wilayah.
- JSON skenario ikut menyimpan daftar wilayah.

### 5.9 Anggaran kinerja

Terukur sekarang: Jabodetabek, 333 ribu node, hitung ulang 0,92 detik untuk 4 titik tujuan dan 6 kategori fasilitas (14 pencarian).

| Gabungan | Perkiraan node | Perkiraan hitung ulang |
|---|---|---|
| DIY + satu tetangga | 0,4 juta | 1 detik |
| Tiga wilayah + penghubung | 1 juta | 3 detik |
| Lima wilayah + penghubung | 1,6 juta | 5 detik |

Penghematan yang masuk rencana: hasil pencarian fasilitas disimpan dan hanya dihitung ulang bila kendaraan atau daftar wilayah berubah, bukan tiap kali titik tujuan digeser. Itu memangkas kira-kira separuh waktu.

Di atas 1,5 juta node, panel memberi peringatan bahwa hitung ulang akan lambat. Tidak ada batas keras.

Waktu gabung graf belum diukur di browser. Sasaran: di bawah 2 detik per 1 juta node. Diukur di tahap 1.

## 6. Perubahan struktur data

Sesuai aturan proyek, ini daftar lengkapnya. Semuanya tambahan, tidak ada yang diubah atau dihapus.

| Berkas | Perubahan | Tahap | Wilayah lama perlu dibangun ulang? |
|---|---|---|---|
| `graph.bin` | Tidak berubah | | Tidak |
| `cells.json` | Tidak berubah. Penghubung tidak punya berkas ini. | 2 | Tidak |
| `meta.json` | Kunci baru `kind`: `"wilayah"` (bawaan bila tidak ada) atau `"penghubung"` | 2 | Tidak |
| `regions.json` | Kunci baru per wilayah: `kind`, `graph_bbox`, dan `outline` (garis batas yang disederhanakan, untuk garis putus-putus di peta) | 1 | Tidak. Indeks disusun ulang dari `meta.json` yang ada. |
| Pesan worker | `load` menerima daftar graf dan daftar sel per wilayah. `route` mengembalikan tanda perkiraan per sel. | 1 | |
| Penyimpanan browser | Kunci global menggantikan kunci per wilayah | 1 | |

## 7. Bagian kode yang berasumsi satu wilayah

Semua ini harus disentuh di tahap 1.

`site/worker.js`
- Satu graf global `G`, satu `cellNode` dan `cellSnap` (baris 3, 4, 136).
- `route()` tidak punya jalur untuk sel yang tak terjangkau (baris 102 sampai 130).

`site/app.js`
- Satu `REG`, `META`, `CELLS` (baris 30) dan `loadRegion()` yang memuat tepat satu wilayah (91 sampai 119).
- Nomor node yang harus dipetakan ulang setelah gabung: `cells.node` (115) dan `META.poi[*].nodes` (203).
- Bacaan `META` tunggal: `fuel_price` (10), `hubs` (14), `bbox` di `findHub` (21) dan `setupMap` (151, 155), `poi` dan `layers` di `factorList` (59 sampai 62), `scenario` dan `vot` (67, 77), `speeds` dan `classes` (202), `layers` (229, 244), kepadatan dan ketinggian (239 sampai 243, 264, 330), `outline` (161), `basemap` (132 sampai 141), `graph_bbox` di pencarian (377).
- `AREA` dan `cells.admin` (102 sampai 111, 298).
- Kunci penyimpanan per wilayah (80, 367) dan tombol "Bawaan wilayah" (370, 421).
- Hash dan pemilih wilayah (424, 425, 436 sampai 441).

`site/index.html`
- `<select id="region">` tunggal (baris 31).

`pipeline/build_region.py`
- `update_index()` (476 sampai 483): tambah `kind`, `graph_bbox`, `outline`.
- Tahap 2: cabang `kind: penghubung` di `main()` yang melewati sel, kepadatan, layer, dan fasilitas.

`.github/workflows/build-region.yml`
- Tahap 2: langkah unduh dan saring ekstrak Geofabrik untuk penghubung.

Tidak tersentuh: `tools/kalibrasi.py` (tetap bekerja per wilayah).

## 8. Tahapan

Tiap tahap bisa dirilis sendiri. Tahap 1 sudah menjawab masalah di bagian 1 untuk wilayah yang bertetangga.

**Tahap 1: gabung wilayah**
1. Worker: gabung N graf lewat koordinat, laporan simpul bersama, perkiraan untuk pasangan tak tersambung, simpan hasil fasilitas.
2. Uji otomatis kecil untuk fungsi gabung: dua graf sintetis yang tumpang tindih (`tools/make_synthetic.py` sudah ada), hasil rute lintas graf harus sama dengan graf yang dibangun utuh.
3. Indeks `regions.json` diperkaya.
4. Frontend: daftar wilayah, hash `a+b+c`, gabungan sel dan meta, aturan 5.3 dan 5.4, penyimpanan global dengan migrasi.
5. Peta: garis wilayah yang belum dibuka, saran wilayah.
6. Satu atau dua config wilayah baru yang bertetangga dengan wilayah yang ada, dibangun lewat workflow, untuk uji nyata.
7. README dan CLAUDE.md.

**Tahap 2: penghubung**
1. Pipeline: `kind: penghubung`.
2. Workflow: sumber Geofabrik.
3. Config penghubung pertama, dibangun, diperiksa terhadap gerbang ukuran.
4. Frontend: muat otomatis.

**Tahap 3: peta dasar gabungan**
1. Sumber peta multi-arsip.
2. Peta dasar ringkas untuk penghubung.

## 9. Ukuran selesai

Tahap 1:
- `#diy` memberi "Area teratas" yang sama persis dengan sebelum perubahan.
- Uji otomatis: rute lintas dua graf sintetis yang digabung sama dengan rute di graf yang dibangun utuh.
- `#diy+<tetangga>`: sel di wilayah tetangga ikut diperingkat. Popup sel tetangga menampilkan waktu ke titik tujuan di DIY tanpa tanda ±.
- Angka pembanding dari uji 5.1: Tugu Yogyakarta (-7.78297, 110.36708) ke titik (-7.7200, 110.6200) di Klaten, motor. Dengan tabel kecepatan bawaan pipeline: 46,0 menit. Dengan tabel DIY yang dikalibrasi (yang dipakai situs menurut 5.3): sekitar 55 menit (46,0 dibagi 0,843). Skrip ujinya ada di `docs/rencana/spike_jahit.py`; di tahap 1 dirapikan ke `tools/` supaya bisa diulang.
- `#diy+jabodetabek` (belum tersambung): tetap terhitung, pasangan lintas wilayah bertanda ±, panel menyebut keduanya belum tersambung.
- Membuang wilayah dari daftar tidak mengubah titik tujuan.
- Teks UI berbahasa Indonesia, tanpa em-dash, tanpa kode khusus satu wilayah.

Tahap 2:
- `#diy+jabodetabek` tersambung, tanda ± hilang untuk tujuan jalan raya.
- Ukuran penghubung di bawah gerbang 5.6.

Tahap 3:
- Peta dasar tampil di semua wilayah yang dibuka tanpa label ganda.

## 10. Batasan yang perlu diketahui

- **Batas GitHub Pages 1 GB.** Satu wilayah dengan peta dasar memakan 40 sampai 60 MB. Jadi "jumlah wilayah bebas" berlaku untuk yang digabung dalam satu sesi, tetapi jumlah wilayah yang bisa disimpan di situs kira-kira 15 sampai 20. Untuk lebih dari itu, peta dasar wilayah besar perlu diturunkan zoom-nya atau dimatikan.
- **Memori dan unduhan.** Lima wilayah berarti unduhan sekitar 50 MB dan graf 1,6 juta node. Berat di ponsel.
- **Satu simpul per tujuan antarkota.** Tujuan lewat stasiun, bandara, atau terminal memakai satu simpul untuk semua sel. Di gabungan yang lebar, sel yang jauh dari simpul itu dirugikan walau ada simpul lain yang lebih dekat. Memilih simpul terdekat secara otomatis tidak benar, karena lama perjalanan dan tarif diisi untuk satu simpul, dan banyak stasiun kecil tidak disinggahi kereta antarkota. Kandidat lanjutan: boleh memilih beberapa simpul untuk satu tujuan.
- **Pinggiran gabungan.** Fasilitas hanya terdata di dalam wilayah yang dibangun, jadi sel di tepi luar gabungan bisa tampak lebih jauh dari fasilitas daripada kenyataannya. Ini sudah terjadi sekarang di tepi tiap wilayah.

## 11. Keputusan yang kuambil sendiri

Silakan dibantah.

1. Node dicocokkan lewat koordinat, bukan ID OSM (5.1). Tanpa perubahan format, tanpa bangun ulang.
2. Satu tabel kecepatan dari wilayah utama (5.3).
3. Faktor yang datanya tidak merata mati secara bawaan (5.4).
4. Wilayah disarankan, tidak dibuka otomatis (bagian 2). Penghubung dimuat otomatis.
5. Titik tujuan disimpan global, bukan per wilayah (5.8).
6. Penghubung dibangun dari ekstrak Geofabrik, bukan Overpass (5.6).
7. Tujuan antarkota tetap satu simpul per titik (5.4 dan bagian 10).
8. Wilayah yang tumpang tindih: yang lebih dulu di daftar menang, termasuk untuk resolusi sel yang berbeda (5.2).
9. Nilai tersimpan tidak pernah ditimpa oleh pergantian wilayah (5.8).
10. Dokumen ini ditaruh di `docs/rencana/`.
