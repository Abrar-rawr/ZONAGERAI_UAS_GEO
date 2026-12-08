#!/usr/bin/env python3
"""
Script Pengolahan & Validasi Dataset ZonaGerai (Kota Banjarmasin)
-----------------------------------------------------------------
Membaca 4 file CSV sumber di folder `DataSet/`, membersihkan anomali format
koordinat (spasi berlebih, tanda minus ganda, koma nyasar), memvalidasi rentang
koordinat wilayah Kota Banjarmasin, menghasilkan ringkasan statistik per
kecamatan, dan mengekspor berkas GeoJSON bersih ke `scripts/output/`.

Cara menjalankan:
    python3 scripts/clean_and_convert_dataset.py
"""

from __future__ import annotations

import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATASET_DIR = ROOT_DIR / "DataSet"
OUTPUT_DIR = Path(__file__).resolve().parent / "output"

# Rentang koordinat wajar Kota Banjarmasin (WGS 84 / EPSG:4326)
LAT_MIN, LAT_MAX = -3.45, -3.20
LON_MIN, LON_MAX = 114.50, 114.70

DATASETS = [
    ("Data Geoinformasi - Warung.csv", "warung", "Warung Tradisional", 300),
    ("Data Geoinformasi - Alfamart.csv", "alfamart", "Alfamart", 500),
    ("Data Geoinformasi - Indomaret.csv", "indomaret", "Indomaret", 500),
    ("Data Geoinformasi - Minimarket Alternatif.csv", "minimarket_alternatif", "Minimarket Alternatif", 500),
]


def parse_coordinate(raw: str | None) -> float | None:
    """Membersihkan typo umum pada nilai koordinat CSV (minus ganda, spasi, koma)."""
    if raw is None:
        return None
    cleaned = raw.strip().replace(",", "").replace(" ", "")
    cleaned = re.sub(r"^-+", "-", cleaned)
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def process_csv(filename: str, slug: str, label: str, radius_m: int) -> dict:
    src_path = DATASET_DIR / filename
    if not src_path.exists():
        raise FileNotFoundError(f"File dataset tidak ditemukan: {src_path}")

    features = []
    invalid_rows = []
    per_kecamatan: Counter[str] = Counter()

    with src_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row_num, row in enumerate(reader, start=2):
            norm = {k.strip().upper(): (v.strip() if isinstance(v, str) else "") for k, v in row.items() if k}
            kec = norm.get("KECAMATAN", "")
            nama = norm.get("NAMA", "")
            lat = parse_coordinate(norm.get("LATITUDE"))
            lon = parse_coordinate(norm.get("LONGITUDE"))

            if lat is None or lon is None or not (LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX):
                invalid_rows.append({"row": row_num, "nama": nama, "lat": norm.get("LATITUDE"), "lon": norm.get("LONGITUDE")})
                continue

            per_kecamatan[kec or "Tidak Diketahui"] += 1
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "KECAMATAN": kec,
                        "NAMA": nama,
                        "KATEGORI": label,
                        "RADIUS_BUFFER_M": radius_m,
                        "LATITUDE": lat,
                        "LONGITUDE": lon,
                    },
                    "geometry": {
                        "type": "Point",
                        "coordinates": [lon, lat],
                    },
                }
            )

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_geojson = OUTPUT_DIR / f"{slug}_clean.geojson"
    payload = {
        "type": "FeatureCollection",
        "name": slug,
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
        "features": features,
    }
    out_geojson.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    return {
        "kategori": label,
        "radius_m": radius_m,
        "valid_count": len(features),
        "invalid_count": len(invalid_rows),
        "per_kecamatan": dict(sorted(per_kecamatan.items())),
        "output_file": str(out_geojson.relative_to(ROOT_DIR)),
        "invalid_rows": invalid_rows,
    }


def main() -> None:
    summary = []
    kec_totals: defaultdict[str, int] = defaultdict(int)
    grand_total = 0

    for filename, slug, label, radius_m in DATASETS:
        res = process_csv(filename, slug, label, radius_m)
        summary.append(res)
        grand_total += res["valid_count"]
        for kec, cnt in res["per_kecamatan"].items():
            kec_totals[kec] += cnt
        print(f"[OK] {label:22s}: {res['valid_count']:3d} valid, {res['invalid_count']} invalid -> {res['output_file']}")

    summary_path = OUTPUT_DIR / "ringkasan_statistik.json"
    summary_payload = {
        "total_titik_valid": grand_total,
        "total_per_kecamatan": dict(sorted(kec_totals.items())),
        "detail_kategori": summary,
    }
    summary_path.write_text(json.dumps(summary_payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nTotal titik gerai valid : {grand_total}")
    print(f"Ringkasan statistik     : {summary_path.relative_to(ROOT_DIR)}")


if __name__ == "__main__":
    main()
