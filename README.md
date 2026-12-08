# ZonaGerai — WebGIS Sebaran Ritel Modern & Warung Kota Banjarmasin

WebGIS interaktif dan peta tematik untuk memetakan sebaran **ritel modern** (Alfamart, Indomaret, dan minimarket alternatif dengan radius layanan **500 m**) serta **warung tradisional** (radius layanan **300 m**) di lima kecamatan (52 kelurahan) **Kota Banjarmasin, Kalimantan Selatan**.

Proyek ini disusun untuk memenuhi **Ujian Akhir Semester (UAS) Mata Kuliah Geoinformatika**, Fakultas Teknik, Universitas Lambung Mangkurat (ULM).

**Live WebGIS (Vercel):** https://zonagerai.vercel.app/

<img src="Peta%20Tematik/Peta_Overlay.png" alt="Peta Overlay Jangkauan Layanan ZonaGerai" width="100%">

## Fitur Utama WebGIS

- **Landing Page & Pratinjau Peta Live SVG**: Pratinjau sebaran gerai di atas 52 kelurahan berwarna peta tematik beserta ringkasan proporsi ritel modern vs. warung.
- **Mode Gelap & Mode Terang**: Transisi tema melingkar (*View Transitions API*) dengan basemap batas kecamatan berbayang 3D.
- **Zonasi & Spotlight Kecamatan**: Klik kecamatan pada peta atau pilih lewat dropdown untuk memusatkan tampilan dan menyaring daftar gerai.
- **Filter Kategori & Pencarian Cepat**: Saring gerai berdasarkan kategori maupun kata kunci nama/kecamatan.
- **Kontrol Layer Interaktif**: Nyalakan/matikan titik gerai (logo asli peta tematik), 4 layer buffer (300 m & 500 m), batas kecamatan, dan warna 52 kelurahan.

## Cakupan Data & Skema Atribut

Total titik gerai yang tampil di WebGIS berjumlah **359 titik** (dari 362 baris CSV mentah sebelum pembersihan/impor) di 5 kecamatan dan 52 kelurahan Kota Banjarmasin:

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

## Struktur Repositori

- `WebGIS/` — Source code utama aplikasi WebGIS (`index.html`, `custom_code/`, `data/`, `markers/`, `css/`, `js/`).
- `scripts/clean_and_convert_dataset.py` — Script Python pembersihan koordinat CSV, validasi, dan konversi GeoJSON.
- `DataSet/` — Dataset koordinat mentah (CSV).
- `Koordinat DataSet/` & `Data Poligon/` — Shapefile titik gerai, batas kecamatan, dan 52 kelurahan.
- `Buffer/` — GeoPackage buffer 300 m dan 500 m.
- `Peta Tematik/` — 5 peta tematik hasil layout QGIS (PNG).
- `Proyek UAS.qgz` — File proyek utama QGIS.
- `vercel.json`, `requirements.txt`, `.env.example`, `.gitignore` — File konfigurasi dan dependensi.

## Dependensi & Perangkat Lunak

- **Frontend WebGIS**: HTML5, CSS3, JavaScript, Leaflet, qgis2web (seluruh library dibundel lokal di `WebGIS/js/` dan `WebGIS/css/`).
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

### 4. Membuka Proyek QGIS
Buka `Proyek UAS.qgz` menggunakan QGIS 3.x.

## Keamanan & Konfigurasi
WebGIS berjalan 100% statis di sisi klien tanpa API key atau password. File `.env.example` disediakan sebagai template standar apabila ke depannya ditambahkan layanan peta eksternal.
