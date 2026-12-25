# ZonaGerai — WebGIS Sebaran Ritel Modern & Warung Kota Banjarmasin

WebGIS interaktif dan peta tematik untuk memetakan sebaran **ritel modern** (Alfamart, Indomaret, dan minimarket alternatif dengan radius layanan **500 m**) serta **warung tradisional** (radius layanan **300 m**) di lima kecamatan (52 kelurahan) **Kota Banjarmasin, Kalimantan Selatan**.

Proyek ini disusun untuk memenuhi **Ujian Akhir Semester (UAS) Mata Kuliah Geoinformatika**, Fakultas Teknik, Universitas Lambung Mangkurat (ULM).

**Live WebGIS (Vercel):** https://zonagerai.vercel.app/

<img src="Peta%20Tematik/Peta_Overlay.png" alt="Peta Overlay Jangkauan Layanan ZonaGerai" width="100%">

<details>
<summary><strong>Lihat 4 Peta Tematik per Kategori</strong></summary>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="Peta%20Tematik/Peta_Sebaran_Warung_300m_Banjarmasin.png" alt="Peta Sebaran Warung Tradisional 300m Kota Banjarmasin" width="100%">
      <br><sub><strong>Warung Tradisional · Buffer 300 m</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="Peta%20Tematik/Peta_Sebaran_Alfamart_500m_Banjarmasin.png" alt="Peta Sebaran Alfamart 500m Kota Banjarmasin" width="100%">
      <br><sub><strong>Alfamart · Buffer 500 m</strong></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="Peta%20Tematik/Peta_Sebaran_Indomaret_500m_Banjarmasin.png" alt="Peta Sebaran Indomaret 500m Kota Banjarmasin" width="100%">
      <br><sub><strong>Indomaret · Buffer 500 m</strong></sub>
    </td>
    <td width="50%" align="center">
      <img src="Peta%20Tematik/Peta_Sebaran_Minimarket_Alternatif_500m_Banjarmasin.png" alt="Peta Sebaran Minimarket Alternatif 500m Kota Banjarmasin" width="100%">
      <br><sub><strong>Minimarket Alternatif · Buffer 500 m</strong></sub>
    </td>
  </tr>
</table>

</details>

## Fitur Utama WebGIS

- **Landing Page 3D**: Peta timbul 52 kelurahan (three.js) dengan tinggi sesuai jumlah gerai, dapat diputar dan diklik untuk membuka kelurahannya, dilengkapi gelombang radius 300 m & 500 m, model 3D tiap kategori gerai, ringkasan distribusi 5 kecamatan, dan peringkat 5 kelurahan terpadat.
- **Peta 3D Tingkat Jalan**: Mengklik titik gerai (di peta atau di daftar) memperbesar peta lalu beralih mulus ke tampilan 3D; memperbesar sendiri sampai zoom 17 juga membukanya. Peta 2D dan 3D berganti seketika di zoom 17, baik saat masuk maupun keluar, dengan posisi, skala, arah, dan warna wilayah yang sama; kamera baru miring kalau pengguna memiringkannya. Gerai tampil sebagai bangunan 3D di antara jalan, sungai, dan denah bangunan sekitar, lengkap dengan panel detail dan gerai terdekat. Kamera berhenti dekat di depan toko; tombol **Lihat radius layanan** menjauhkannya sampai seluruh lingkaran 300 m atau 500 m terlihat. Mengklik toko itu lagi mengembalikan peta 2D ke tampilan sebelumnya, sama seperti mengklik ulang kelurahan. Menjauhkan kamera sampai di bawah zoom 17 mengembalikan peta 2D. Pada peramban tanpa WebGL, klik gerai menampilkan popup 2D seperti biasa.
- **Lokasi Saya & Gerai Terdekat**: Tombol **Lokasi saya** menampilkan posisi pengguna di peta 2D dan 3D, menarik garis ke lima gerai terdekat, dan mengurutkan daftar gerai berdasarkan jarak garis lurus. Posisi ikut diperbarui saat pengguna berpindah, hanya diproses di perangkat, dan membutuhkan izin lokasi serta alamat https.
- **Zonasi & Spotlight per Kelurahan**: Klik langsung kelurahan pada peta atau pilih lewat dropdown terkelompok per kecamatan untuk menyorot batas wilayah dan memfokuskan daftar serta komposisi gerai.
- **Filter Kategori Multi-Select & Sinkronisasi Buffer Otomatis**: Memilih satu atau lebih kategori (`Warung`, `Alfamart`, `Indomaret`, `Minimarket`) otomatis mengaktifkan titik lokasi beserta radius buffernya secara bersamaan; pada mode `Semua`, buffer mengikuti toggle manual pengguna di tab Layer.
- **Pencarian Cepat & Rute Google Maps**: Saring gerai berdasarkan nama atau kelurahan, lihat detail koordinat dan zona layanan di popup, lalu klik **Buka Rute di Google Maps** untuk navigasi langsung dari lokasi pengguna.
- **Tema River-Teal & Atlas Slate (Mode Gelap & Terang)**: Transisi tema melingkar (*View Transitions API*) lengkap dengan instrumen kartografi (kompas, skala dinamis, koordinat & level zoom).
- **Performa & Responsivitas Desktop + Mobile**: Kanvas marker dan poligon berakselerasi GPU dengan zoom wheel/trackpad kontinu di desktop serta panel *bottom sheet* 3 tahap (*Peek / Half / Full*) yang ramah jempol di perangkat mobile.

## Cakupan Data & Skema Atribut

Total titik gerai yang tampil di WebGIS berjumlah **359 titik** di 5 kecamatan dan 52 kelurahan Kota Banjarmasin:

| Kategori Gerai | Titik WebGIS | Radius Buffer | Sumber Data |
| --- | ---: | ---: | --- |
| Warung Tradisional | 146 | 300 m | Google Maps & Survei Lapangan (2026) |
| Alfamart | 84 | 500 m | Alfagift, Google Maps & Survei Lapangan (2026) |
| Indomaret | 75 | 500 m | Klik Indomaret, Google Maps & Survei Lapangan (2026) |
| Minimarket Alternatif | 54 | 500 m | Google Maps & Survei Lapangan (2026) |
| **Total** | **359** | — | **5 Kecamatan · 52 Kelurahan** |

### Skema Data Spasial
Proyek menggunakan berkas geospasial statis (tanpa RDBMS eksternal) dengan proyeksi **WGS 84 (EPSG:4326)** untuk WebGIS dan **UTM Zone 50S (EPSG:32750)** untuk *Euclidean Buffer* di QGIS:
- **Titik Gerai** (`DataSet/*.csv`, `Koordinat DataSet/*.shp`, `WebGIS/data/Titik_*.js`): `KECAMATAN` (string), `NAMA` (string), `LATITUDE` (float), `LONGITUDE` (float).
- **Batas Kecamatan** (`Data Poligon/Batas_Administrasi_Kecamatan_Banjarmasin/`): `kecamata` (string).
- **Batas Kelurahan** (`Data Poligon/Poligon_Kelurahan_*`): `kel_desa` (string), `kecamata` (string).
- **Buffer** (`Buffer/Range_300m/`, `Buffer/Range_500m/`): poligon *Euclidean Buffer* 300 m dan 500 m.

### Data Peta 3D
Bangunan, jalan, dan sungai berasal dari [Overture Maps](https://overturemaps.org) rilis `2026-12-16.0` (© kontributor OpenStreetMap, Google Open Buildings, Microsoft; lisensi ODbL). Hal yang perlu diketahui saat membacanya:
- **Bangunan selain gerai digambar datar** sebagai denah tapaknya.
- **Bentuk toko adalah ilustrasi per kategori**, bukan bentuk asli tiap toko.
- **Posisi model digeser** dari titik koordinat ke tapak bangunan atau tepi jalan terdekat (median 7,5 m, terjauh sekitar 32 m). Jarak dan zona layanan tetap dihitung dari koordinat asli.

## Struktur Repositori

- `WebGIS/` — Source code utama aplikasi WebGIS (`index.html`, `custom_code/`, `data/`, `markers/`, `css/`, `js/`).
- `scripts/clean_and_convert_dataset.py` — Script Python pembersihan koordinat CSV, validasi, dan konversi GeoJSON.
- `scripts/export_webgis_geojson.py` — Script Python untuk mengekspor ulang layer WebGIS (`WebGIS/data/*.js`) menjadi berkas `.geojson` murni di folder `GeoJSON/`.
- `scripts/build_3d_tiles.py` — Script Python pembuat data peta 3D (`WebGIS/data/3d/`): mengunduh bangunan, jalan, dan sungai dari Overture Maps, lalu menempatkan model gerai pada tapak bangunan dan arah jalan terdekat.
- `scripts/three_bundle.js` — Daftar bagian three.js yang dibundel ke `WebGIS/js/three.zonagerai.min.js`.
- `DataSet/` — Dataset koordinat mentah (CSV).
- `GeoJSON/` — Berkas GeoJSON murni (EPSG:4326) dari seluruh layer WebGIS: 4 layer titik gerai, 4 layer buffer, batas kecamatan, dan kelurahan per kecamatan. Dapat dibuka langsung di QGIS atau geojson.io.
- `Koordinat DataSet/` & `Data Poligon/` — Shapefile titik gerai, batas kecamatan, dan 52 kelurahan.
- `Buffer/` — GeoPackage buffer 300 m dan 500 m.
- `Peta Tematik/` — 5 peta tematik hasil layout QGIS (PNG).
- `Aset Visual Peta/` — Gambar bintang kompas (arah mata angin) untuk layout peta QGIS.
- `Logo/` — Logo Alfamart, Indomaret, minimarket alternatif, dan warung sebagai simbol titik gerai di QGIS.
- `Proyek UAS.qgz` — File proyek utama QGIS.
- `Cadangan QGIS/` — Salinan cadangan proyek QGIS versi sebelumnya.
- `Pengujian_BlackBox_ZonaGerai.xlsx` — Dokumen pengujian fungsional metode Black-Box (32 skenario pada 8 modul, desktop & mobile).
- `vercel.json`, `requirements.txt`, `.env.example`, `.gitignore` — File konfigurasi dan dependensi.

## Dependensi & Perangkat Lunak

- **Frontend WebGIS**: HTML5, CSS3, JavaScript, Leaflet, three.js, qgis2web (seluruh library dibundel lokal di `WebGIS/js/` dan `WebGIS/css/`).
- **Pengolahan Spasial**: QGIS 3.x.
- **Script Pengolahan Data**: Python 3.9+ (lihat `requirements.txt`).

## Cara Menjalankan Project

### 1. Akses Langsung via Web Hosting (Vercel)
Buka langsung di browser tanpa instalasi:
- https://zonagerai.vercel.app/

### 2. Menjalankan WebGIS secara Lokal
```bash
git clone https://github.com/Abrar-rawr/ZONAGERAI_UAS_GEO.git
cd ZONAGERAI_UAS_GEO
python3 -m http.server 8000
```
Buka `http://localhost:8000/WebGIS/` di browser (atau buka `WebGIS/index.html` dengan VS Code Live Server).

### 3. Menjalankan Script Pengolahan Data
```bash
python3 scripts/clean_and_convert_dataset.py
```
Hasil GeoJSON bersih dan ringkasan statistik akan tersimpan di `scripts/output/`.

Untuk membuat ulang berkas di folder `GeoJSON/` dari layer WebGIS (misalnya setelah ekspor ulang qgis2web):
```bash
python3 scripts/export_webgis_geojson.py
```

Untuk membuat ulang data peta 3D setelah titik gerai berubah (perlu internet):
```bash
pip install -r requirements.txt
python3 scripts/build_3d_tiles.py
```

### 4. Membuka Proyek QGIS
Buka `Proyek UAS.qgz` menggunakan QGIS 3.x.

## Pengujian (Black-Box Testing)

Dokumentasi dan hasil pengujian fungsional WebGIS tersedia pada [Pengujian_BlackBox_ZonaGerai.xlsx](Pengujian_BlackBox_ZonaGerai.xlsx):
- **Cakupan:** 32 skenario uji (`BB-01` – `BB-32`) yang mencakup 8 modul (Landing Page, Navigasi & Interaksi Peta, Zonasi & Spotlight Kelurahan, Filter Kategori & Sinkronisasi Buffer, Pencarian & Daftar Gerai, Popup Detail & Rute Google Maps, Kontrol Layer & Legenda, serta Tema & Responsivitas Desktop/Mobile).
- **Ringkasan hasil uji browser langsung** (9 Desember 2026, Desktop `1440×900` & Mobile `375×812`): `29` skenario **Sesuai** (`90.6%`) dan `3` temuan **Tidak Sesuai** (`BB-13` popup tetap terbuka saat `#btnResetMap`, `BB-25` tombol tutup popup mobile tertindih `#toppills`, dan `BB-30` chip `Minimarket` terpotong tanpa indikator scroll horizontal di `375px`), lengkap dengan rekap otomatis berbasis rumus di sheet `Ringkasan`.
- **Status tindak lanjut (Solved):** Ketiga temuan `Tidak Sesuai` di atas (`BB-13`, `BB-25`, dan `BB-30`) sudah diperbaiki pada kode WebGIS ([custom.js](WebGIS/custom_code/custom.js), [index.html](WebGIS/index.html), [custom.css](WebGIS/custom_code/custom.css)) dan lulus verifikasi ulang di browser desktop maupun mobile; status pada [Pengujian_BlackBox_ZonaGerai.xlsx](Pengujian_BlackBox_ZonaGerai.xlsx) tetap dipertahankan sebagai arsip hasil pengujian.

## Keamanan & Konfigurasi
WebGIS berjalan 100% statis di sisi klien tanpa API key atau password. File `.env.example` disediakan sebagai template standar apabila ke depannya ditambahkan layanan peta eksternal.
