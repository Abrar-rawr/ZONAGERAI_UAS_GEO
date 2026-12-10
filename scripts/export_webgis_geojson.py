#!/usr/bin/env python3
"""
Ekspor GeoJSON Layer WebGIS ZonaGerai
-------------------------------------
Mengambil seluruh layer yang tampil di WebGIS (`WebGIS/data/*.js`, hasil ekspor
qgis2web dari `Proyek UAS.qgz`) lalu menyimpannya sebagai berkas `.geojson`
murni di folder `GeoJSON/` agar dapat dibuka langsung di QGIS, geojson.io,
atau aplikasi GIS lain.

Cara menjalankan:
    python3 scripts/export_webgis_geojson.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SOURCE_DIR = ROOT_DIR / "WebGIS" / "data"
OUTPUT_DIR = ROOT_DIR / "GeoJSON"

# Nama berkas sumber qgis2web -> nama berkas GeoJSON yang lebih rapi
LAYERS = {
    "Tititk_Warung_10": "Titik_Warung",
    "Titik_Alfamart_13": "Titik_Alfamart",
    "Titik_Indomaret_12": "Titik_Indomaret",
    "Titik_Minimarket_Alternatif_11": "Titik_Minimarket_Alternatif",
    "Buffer_Warung_300m_6": "Buffer_Warung_300m",
    "Buffer_Alfamart_500m_9": "Buffer_Alfamart_500m",
    "Buffer_Indomaret_500m_8": "Buffer_Indomaret_500m",
    "Buffer_Minimarket_Alternatif_500m_7": "Buffer_Minimarket_Alternatif_500m",
    "Administrasi_Kecamatan_Banjarmasin_5": "Batas_Kecamatan_Banjarmasin",
    "Kelurahan_Banjarmasin_Barat_3": "Kelurahan_Banjarmasin_Barat",
    "Kelurahan_Banjarmasin_Selatan_0": "Kelurahan_Banjarmasin_Selatan",
    "Kelurahan_Banjarmasin_Tengah_2": "Kelurahan_Banjarmasin_Tengah",
    "Kelurahan_Banjarmasin_Timur_1": "Kelurahan_Banjarmasin_Timur",
    "Kelurahan_Banjarmasin_Utara_4": "Kelurahan_Banjarmasin_Utara",
}

JS_PREFIX = re.compile(r"^\s*var\s+json_\w+\s*=\s*")


def load_qgis2web_layer(path: Path) -> dict:
    """Membuang pembungkus `var json_X = ...;` lalu mem-parse isi GeoJSON."""
    text = JS_PREFIX.sub("", path.read_text(encoding="utf-8"), count=1).strip()
    if text.endswith(";"):
        text = text[:-1]
    return json.loads(text)


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for src_name, out_name in LAYERS.items():
        data = load_qgis2web_layer(SOURCE_DIR / f"{src_name}.js")
        data["name"] = out_name
        out_path = OUTPUT_DIR / f"{out_name}.geojson"
        out_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"[OK] {out_name:36s}: {len(data['features']):3d} fitur -> {out_path.relative_to(ROOT_DIR)}")


if __name__ == "__main__":
    main()
