"""
Membuat data peta 3D WebGIS (WebGIS/data/3d/) dari Overture Maps.

Bangunan, jalan, dan sungai Banjarmasin diunduh dari bucket publik Overture Maps,
dipotong menjadi petak 800 m di sekitar titik gerai, lalu ditulis sebagai berkas .js
agar dapat dimuat lewat <script> seperti layer qgis2web lainnya.

Setiap gerai juga dipasangkan dengan tapak bangunan terdekat dan arah jalan di
depannya, sehingga model 3D-nya berdiri di posisi dan menghadap arah yang masuk akal.

Jalankan ulang setiap kali titik gerai (WebGIS/data/Titik_*.js) berubah:
    pip install -r requirements.txt
    python3 scripts/build_3d_tiles.py
"""

import base64
import io
import json
import math
import re
import shutil
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import requests
import shapely
from shapely import affinity
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, shape
from shapely.ops import linemerge, nearest_points, unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "WebGIS" / "data"
OUT = DATA / "3d"
CACHE = ROOT / "scripts" / "output" / "overture"

RELEASE = "2026-12-16.0"
S3 = "https://overturemaps-us-west-2.s3.amazonaws.com/"
BBOX = (114.52, -3.386, 114.665, -3.262)
THEMES = {
    "building": "buildings",
    "segment": "transportation",
    "water": "base",
}

LON0, LAT0 = 114.59, -3.32
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0

CELL = 800
GERAI_REACH = 700
Q = 10

GERAI_FILES = [
    ("WARUNG", "Tititk_Warung_10.js"),
    ("ALFAMART", "Titik_Alfamart_13.js"),
    ("INDOMARET", "Titik_Indomaret_12.js"),
    ("MINIMARKET", "Titik_Minimarket_Alternatif_11.js"),
]

ROADS = {
    "trunk": (0, 10.0),
    "primary": (1, 9.0),
    "secondary": (2, 8.0),
    "tertiary": (3, 7.0),
    "unclassified": (4, 5.5),
    "residential": (5, 4.6),
    "living_street": (6, 3.6),
    "service": (6, 3.6),
    "unknown": (6, 3.6),
    "track": (7, 2.4),
    "pedestrian": (7, 2.8),
    "path": (7, 1.8),
    "footway": (7, 1.8),
    "cycleway": (7, 1.8),
}
LOGOS = {
    "WARUNG": "logo_warung.jpg",
    "ALFAMART": "logo_alfamart.png",
    "INDOMARET": "logo_indomaret.png",
    "MINIMARKET": "logo_minimarket.png",
}
WATER_LINE_HALF = {"river": 5.0, "canal": 3.0, "stream": 2.0, "drain": 1.0, "ditch": 0.8}


# ---------------------------------------------------------------- unduhan

class RangeFile(io.RawIOBase):
    """Membaca berkas S3 per potongan supaya tidak perlu mengunduh seluruh dunia."""

    def __init__(self, session, key, size):
        self.session, self.key, self.size_, self.pos = session, key, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = (0, self.pos, self.size_)[whence] + offset
        return self.pos

    def readinto(self, buf):
        if not len(buf) or self.pos >= self.size_:
            return 0
        end = min(self.size_, self.pos + len(buf)) - 1
        r = self.session.get(S3 + self.key, headers={"Range": f"bytes={self.pos}-{end}"}, timeout=120)
        r.raise_for_status()
        buf[: len(r.content)] = r.content
        self.pos += len(r.content)
        return len(r.content)


def list_keys(session, prefix):
    keys, token = [], None
    while True:
        params = {"list-type": 2, "prefix": prefix}
        if token:
            params["continuation-token"] = token
        r = session.get(S3, params=params, timeout=60)
        r.raise_for_status()
        keys += [
            (k, int(n))
            for k, n in re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", r.text, re.S)
            if k.endswith(".parquet")
        ]
        m = re.search(r"<NextContinuationToken>([^<]+)", r.text)
        if not m:
            return keys
        token = m[1]


def fetch(kind):
    target = CACHE / f"{RELEASE}-{kind}.parquet"
    if target.exists():
        return pq.read_table(target).to_pylist()

    session = requests.Session()
    session.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=24, max_retries=5))
    keys = list_keys(session, f"release/{RELEASE}/theme={THEMES[kind]}/type={kind}/")
    if not keys:
        raise SystemExit(f"Rilis Overture {RELEASE} sudah tidak tersedia; perbarui RELEASE.")
    x0, y0, x1, y1 = BBOX

    def open_file(key):
        raw = io.BufferedReader(RangeFile(session, *key), 1 << 20)
        return pq.ParquetFile(raw, pre_buffer=False)

    def scan(key):
        md = open_file(key).metadata
        col = {md.schema.column(i).path: i for i in range(md.num_columns)}
        hit = []
        for g in range(md.num_row_groups):
            s = {c: md.row_group(g).column(col[f"bbox.{c}"]).statistics for c in ("xmin", "xmax", "ymin", "ymax")}
            if s["xmin"].min <= x1 and s["xmax"].max >= x0 and s["ymin"].min <= y1 and s["ymax"].max >= y0:
                hit.append(g)
        return key, hit

    with ThreadPoolExecutor(20) as pool:
        hits = [h for h in pool.map(scan, keys) if h[1]]
    parts = []
    for key, groups in hits:
        f = open_file(key)
        for g in groups:
            t = f.read_row_group(g)
            b = t["bbox"].combine_chunks()
            inside = pc.and_(
                pc.and_(pc.less_equal(b.field("xmin"), x1), pc.greater_equal(b.field("xmax"), x0)),
                pc.and_(pc.less_equal(b.field("ymin"), y1), pc.greater_equal(b.field("ymax"), y0)),
            )
            parts.append(t.filter(inside))
    table = pa.concat_tables(parts)
    CACHE.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, target)
    return table.to_pylist()


# ---------------------------------------------------------------- geometri

def to_m(geom):
    """Lon/lat -> meter lokal, x ke timur dan y ke utara."""
    return shapely.transform(geom, lambda c: (c - (LON0, LAT0)) * (MX, MY))


def polygons(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [p for g in getattr(geom, "geoms", []) for p in polygons(g)]


def lines(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom]
    return [p for g in getattr(geom, "geoms", []) for p in lines(g)]


def read_js_geojson(path):
    text = path.read_text(encoding="utf-8")
    return json.loads(text[text.index("{"): text.rindex("}") + 1])


def estimate_height(row, area, seed):
    """Overture hampir tidak punya tinggi untuk Banjarmasin, jadi diperkirakan dari luas tapak."""
    if row["height"]:
        return float(row["height"])
    if row["num_floors"]:
        return row["num_floors"] * 3.3 + 0.6
    jitter = (seed % 997) / 997
    if row["class"] == "mosque":
        return 8 + 3 * jitter
    if area < 45:
        return 2.8 + 1.0 * jitter
    if area < 160:
        return 3.2 + 1.6 * jitter
    if area < 600:
        return 3.8 + 2.8 * jitter
    return 5.5 + 3.5 * jitter


def is_oneway(row):
    for r in row["access_restrictions"] or []:
        when = r.get("when") or {}
        if r.get("access_type") == "denied" and when.get("heading") == "backward" and not when.get("mode"):
            return True
    return False


def load_buildings():
    out = []
    for row in fetch("building"):
        if row["is_underground"]:
            continue
        for p in polygons(to_m(shapely.from_wkb(row["geometry"]))):
            p = Polygon(p.exterior).simplify(0.35)
            if not p.is_valid:
                p = p.buffer(0)
            for q in polygons(p):
                if q.area >= 8:
                    h = estimate_height(row, q.area, zlib.crc32(row["id"].encode()))
                    out.append({"geom": Polygon(q.exterior), "h": h})
    return out


def load_roads():
    out = []
    for row in fetch("segment"):
        if row["subtype"] != "road" or row["class"] not in ROADS:
            continue
        cls, width = ROADS[row["class"]]
        name = ((row["names"] or {}).get("primary") or "").strip()
        geom = to_m(shapely.from_wkb(row["geometry"])).simplify(0.25)
        out.append({"geom": geom, "cls": cls, "w": width, "name": name, "oneway": is_oneway(row)})
    return out


def load_water():
    areas, streams = [], []
    for row in fetch("water"):
        g = to_m(shapely.from_wkb(row["geometry"]))
        if g.geom_type in ("Polygon", "MultiPolygon"):
            if row["class"] != "swimming_pool":
                areas.append(g.buffer(0))
        elif g.geom_type in ("LineString", "MultiLineString"):
            streams.append(g.buffer(WATER_LINE_HALF.get(row["class"], 1.5), cap_style="flat"))
    return unary_union(areas + streams).simplify(0.4)


# ---------------------------------------------------------------- penempatan gerai

def rect(cx, cy, w, d, ang):
    """Persegi dengan lebar w sejajar sudut ang (radian) dan kedalaman d."""
    return affinity.translate(affinity.rotate(box(-w / 2, -d / 2, w / 2, d / 2), ang, (0, 0), use_radians=True), cx, cy)


def blocked(line, skip, blds, bld_tree):
    """Panjang garis yang tertutup bangunan lain."""
    return sum(blds[i]["geom"].intersection(line).length for i in bld_tree.query(line) if i != skip)


def on_building(g, pt, rp, w_lim, d_lim):
    """Pasang model pada tapak g dengan muka ke sisi yang paling menghadap titik jalan rp."""
    mrr = g.minimum_rotated_rectangle
    c, ctr = list(mrr.exterior.coords), mrr.centroid
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1])
    e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    to_road = math.atan2(rp.y - ctr.y, rp.x - ctr.x)
    best = None
    for front, side in ((e1, e2), (e2, e1)):
        for s in (0, math.pi):
            normal = math.atan2(side[1], side[0]) + s
            score = math.cos(normal - to_road)
            if best is None or score > best[0]:
                best = (score, normal, math.hypot(*front), math.hypot(*side))
    score, ang, fw, fd = best
    w, d = min(max(fw, w_lim[0]), w_lim[1]), min(max(fd, d_lim[0]), d_lim[1])
    # Untuk tapak panjang (deretan ruko), geser ke bagian yang paling dekat dengan titik gerai.
    ux, uy, nx, ny = -math.sin(ang), math.cos(ang), math.cos(ang), math.sin(ang)
    slack = max(0, (fw - w) / 2)
    along = min(max((pt.x - ctr.x) * ux + (pt.y - ctr.y) * uy, -slack), slack)
    fwd = max(0, (fd - d) / 2)
    return score, {"x": ctr.x + ux * along + nx * fwd, "y": ctr.y + uy * along + ny * fwd, "w": w, "d": d, "ang": ang}


def footprint(g):
    return rect(g["x"], g["y"], g["w"], g["d"], g["ang"] + math.pi / 2)


def off_road(g, roads, road_tree):
    """Dorong mundur sampai tidak menutupi badan jalan."""
    nx, ny = math.cos(g["ang"]), math.sin(g["ang"])
    for _ in range(40):
        foot = footprint(g)
        hit = [
            roads[i] for i in road_tree.query(foot.buffer(8))
            if roads[i]["cls"] <= 6 and roads[i]["geom"].distance(foot) < roads[i]["w"] / 2 + 0.8
        ]
        if not hit:
            return True
        rp = nearest_points(hit[0]["geom"], Point(g["x"], g["y"]))[0]
        ox, oy = g["x"] - rp.x, g["y"] - rp.y
        n = math.hypot(ox, oy)
        if n < 0.3:
            ox, oy, n = -nx, -ny, 1
        g["x"] += ox / n * 0.8
        g["y"] += oy / n * 0.8
    return False


def view_angle(g, blds, bld_tree):
    """Simpangan arah kamera yang pandangannya ke muka toko paling sedikit terhalang."""
    x = g["x"] + math.cos(g["ang"]) * g["d"] / 2
    y = g["y"] + math.sin(g["ang"]) * g["d"] / 2
    foot = footprint(g)
    best = None
    for k, off in enumerate((0.42, -0.42, 0.1, 0.8, -0.8, 1.15, -1.15)):
        a, cost = g["ang"] + off, k * 0.4
        for side in (-0.35, 0, 0.35):
            sx, sy = x - math.sin(g["ang"]) * g["w"] * side, y + math.cos(g["ang"]) * g["w"] * side
            ray = LineString([(sx, sy), (sx + math.cos(a) * 26, sy + math.sin(a) * 26)])
            for i in bld_tree.query(ray):
                if blds[i]["geom"].intersection(foot).area > 1:
                    continue
                part = blds[i]["geom"].intersection(ray)
                if part.is_empty:
                    continue
                # Garis pandang naik ~0,65 m tiap meter dari dasar etalase.
                over = blds[i]["h"] - 0.65 * Point(sx, sy).distance(part)
                cost += max(0, over)
        if best is None or cost < best[0]:
            best = (cost, off)
    return best[1]


def place_gerai(pt, jenis, roads, road_tree, blds, bld_tree, taken):
    """
    Mencari pasangan bangunan dan jalan dengan biaya terkecil: dekat dengan titik asli,
    menghadap jalan, dan tidak tertutup bangunan lain. `taken` berisi tapak gerai yang
    sudah ditempatkan supaya dua gerai tidak menempati bangunan yang sama.
    """
    warung = jenis == "WARUNG"
    w_lim, d_lim = ((5, 9), (4.5, 8)) if warung else ((11, 19), (9, 16))
    lo, hi = (15, 260) if warung else (55, 1500)

    near = [roads[i] for i in road_tree.query(pt.buffer(60)) if roads[i]["cls"] <= 6]
    near = sorted(near, key=lambda r: r["geom"].distance(pt))[:7] or [roads[road_tree.nearest(pt)]]
    houses = [i for i in bld_tree.query(pt.buffer(16)) if lo <= blds[i]["geom"].area <= hi and blds[i]["geom"].distance(pt) <= 16]

    options = []
    for r in near:
        # Minimarket hampir selalu menghadap jalan besar; warung bisa di gang mana pun.
        bonus = 9 if (not warung and r["cls"] <= 4) else 0
        for i in houses:
            rp = nearest_points(r["geom"], blds[i]["geom"].centroid)[0]
            score, g = on_building(blds[i]["geom"], pt, rp, w_lim, d_lim)
            front = Point(g["x"] + math.cos(g["ang"]) * g["d"] / 2, g["y"] + math.sin(g["ang"]) * g["d"] / 2)
            gap = LineString([front, nearest_points(r["geom"], front)[0]])
            cost = (
                blds[i]["geom"].distance(pt) + 0.3 * math.hypot(g["x"] - pt.x, g["y"] - pt.y)
                + 2.5 * blocked(gap, i, blds, bld_tree) + 0.35 * gap.length + 16 * (1 - score) - bonus
            )
            options.append((cost, len(options), g, True))
        rp = nearest_points(r["geom"], pt)[0]
        if rp.distance(pt) > 0.5:
            ang = math.atan2(rp.y - pt.y, rp.x - pt.x)
        else:
            s = r["geom"].project(pt)
            a, b = r["geom"].interpolate(max(0, s - 2)), r["geom"].interpolate(s + 2)
            ang = math.atan2(b.y - a.y, b.x - a.x) + math.pi / 2
        g = {"x": pt.x, "y": pt.y, "w": sum(w_lim) / 2, "d": sum(d_lim) / 2, "ang": ang}
        cost = 14 + 2.5 * blocked(LineString([pt, rp]), -1, blds, bld_tree) + 0.35 * rp.distance(pt) - bonus
        options.append((cost, len(options), g, False))

    options.sort(key=lambda o: o[:2])
    def free(g):
        foot = footprint(g).buffer(0.6)
        return not any(foot.intersects(t) for t in taken)

    for _, _, g, matched in options:
        g = dict(g)
        if off_road(g, roads, road_tree) and free(g):
            return {**g, "matched": matched}
    # Semua pilihan terpakai atau terjepit jalan: geser menyusuri muka jalan, kecilkan bila perlu,
    # dan sebagai pilihan terakhir terima posisi yang sedikit menyentuh jalan.
    for must_clear in (True, False):
        for size in (1, 0.75):
            for step in range(0, 26):
                for sgn in (1, -1):
                    g = dict(options[0][2])
                    g["w"], g["d"] = g["w"] * size, g["d"] * size
                    g["x"] -= math.sin(g["ang"]) * step * sgn
                    g["y"] += math.cos(g["ang"]) * step * sgn
                    if (off_road(g, roads, road_tree) or not must_clear) and free(g):
                        return {**g, "matched": False}
    raise SystemExit(f"Tidak ada tempat untuk gerai {jenis} di {pt}")


# ---------------------------------------------------------------- penulisan petak

class Packer:
    def __init__(self, ox, oy):
        self.buf, self.ox, self.oy = bytearray(), ox, oy

    def u(self, v):
        v = int(v)
        while v > 127:
            self.buf.append(v & 127 | 128)
            v >>= 7
        self.buf.append(v)

    def path(self, coords):
        """Titik desimeter relatif terhadap pojok barat daya petak, disimpan sebagai selisih."""
        pts, last = [], None
        for x, y in coords:
            p = (round((x - self.ox) * Q), round((y - self.oy) * Q))
            if p != last:
                pts.append(p)
            last = p
        self.u(len(pts))
        px = py = 0
        for x, y in pts:
            for v in (x - px, y - py):
                self.u(v << 1 if v >= 0 else (-v << 1) - 1)
            px, py = x, y


def ring(poly_ring, ccw):
    c = list(poly_ring.coords)[:-1]
    if poly_ring.is_ccw != ccw:
        c.reverse()
    return c


def road_labels(cell_roads):
    """Titik label nama jalan pada bagian yang cukup lurus."""
    groups = {}
    for r in cell_roads:
        if r["name"] and r["cls"] <= 6:
            groups.setdefault(r["name"], []).append(r)
    out = []
    for name, rs in groups.items():
        merged = linemerge(MultiLineString([p for r in rs for p in lines(r["geom"])]))
        width = max(r["w"] for r in rs)
        size = 3.8 if width >= 7 else 2.8
        need = len(name) * size * 0.62
        placed = []
        for ln in sorted(lines(merged), key=lambda g: -g.length):
            if ln.length < need * 1.15:
                continue
            step = 260 if width >= 7 else 320
            n = max(1, int(ln.length // step))
            for k in range(n):
                s = ln.length * (k + 0.5) / n
                a, b = ln.interpolate(max(0, s - need / 2)), ln.interpolate(min(ln.length, s + need / 2))
                m = ln.interpolate(s)
                if a.distance(b) < need * 0.96 or any(m.distance(p) < 90 for p in placed):
                    continue
                placed.append(m)
                out.append([round(m.x, 1), round(-m.y, 1), round(math.atan2(b.y - a.y, b.x - a.x), 3), size, name])
    return out


def main():
    kec = read_js_geojson(DATA / "Administrasi_Kecamatan_Banjarmasin_5.js")
    city = unary_union([to_m(shape(f["geometry"])).buffer(0) for f in kec["features"]])

    print("Membaca Overture Maps ...")
    blds, roads, water = load_buildings(), load_roads(), load_water()
    print(f"  {len(blds)} bangunan, {len(roads)} ruas jalan")
    bld_tree = STRtree([b["geom"] for b in blds])
    road_tree = STRtree([r["geom"] for r in roads])

    gerai, feet, placed, points, shifts = {}, [], [], [], []
    for jenis, fname in GERAI_FILES:
        rows = []
        for f in read_js_geojson(DATA / fname)["features"]:
            pt = to_m(Point(f["geometry"]["coordinates"][:2]))
            g = place_gerai(pt, jenis, roads, road_tree, blds, bld_tree, feet)
            points.append(pt)
            placed.append(g)
            feet.append(footprint(g))
            shifts.append((math.hypot(g["x"] - pt.x, g["y"] - pt.y), g["matched"], jenis, f["properties"].get("NAMA")))
            # Sumbu z three.js mengarah ke selatan; muka model menghadap +z.
            rows.append([round(g["x"], 1), round(-g["y"], 1), round(g["ang"] + math.pi / 2, 3), round(g["w"], 1), round(g["d"], 1),
                         view_angle(g, blds, bld_tree)])
        gerai[jenis] = rows

    # Lubangi bangunan yang ditempati model gerai. Bangunan milik gerai itu sendiri juga
    # dipangkas di sisi muka, dan gubuk kecil tepat di depan etalase dihilangkan.
    for g, foot in zip(placed, feet):
        clear = foot.buffer(0.4, join_style="mitre")
        nx, ny = math.cos(g["ang"]), math.sin(g["ang"])
        reach = g["d"] / 2 + 4
        apron = rect(g["x"] + nx * reach, g["y"] + ny * reach, g["w"] + 1, 8, g["ang"] + math.pi / 2)
        for i in bld_tree.query(unary_union([clear, apron])):
            b = blds[i]
            cur = b.get("split", b["geom"])
            if b["geom"].intersection(foot).area > 0.2 * foot.area:
                cur = cur.difference(clear).difference(apron)
            elif b["geom"].area < 45 and b["geom"].intersection(apron).area > 3:
                cur = Polygon()
            else:
                cur = cur.difference(clear)
            b["split"] = cur
    final = []
    for b in blds:
        for p in (polygons(b["split"]) if b.get("split") is not None else [b["geom"]]):
            if b.get("split") is None or p.area >= 20:
                final.append({"geom": Polygon(p.exterior), "h": b["h"]})

    reach = unary_union([p.buffer(GERAI_REACH) for p in points]).intersection(city.buffer(250))
    x0, y0, x1, y1 = reach.bounds
    fin_pts = [b["geom"].representative_point() for b in final]
    fin_tree = STRtree(fin_pts)

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    tiles, total, n_bld = [], 0, 0
    for cx in range(math.floor(x0 / CELL), math.floor(x1 / CELL) + 1):
        for cy in range(math.floor(y0 / CELL), math.floor(y1 / CELL) + 1):
            ox, oy = cx * CELL, cy * CELL
            cell = box(ox, oy, ox + CELL, oy + CELL)
            if not reach.intersects(cell):
                continue
            pk = Packer(ox, oy)

            inside = [i for i in fin_tree.query(cell) if ox <= fin_pts[i].x < ox + CELL and oy <= fin_pts[i].y < oy + CELL]
            pk.u(len(inside))
            for i in inside:
                pk.u(min(255, round(final[i]["h"] * 4)))
                pk.path(ring(final[i]["geom"].exterior, True))
            n_bld += len(inside)

            cell_roads = []
            for i in road_tree.query(cell):
                r = roads[i]
                for ln in lines(r["geom"].intersection(cell)):
                    if ln.length > 0.5:
                        cell_roads.append({**r, "geom": ln})
            pk.u(len(cell_roads))
            for r in cell_roads:
                pk.u(r["cls"] * 2 + r["oneway"])
                pk.path(r["geom"].coords)

            pools = [p for p in polygons(water.intersection(cell)) if p.area > 6]
            pk.u(len(pools))
            for p in pools:
                pk.u(1 + len(p.interiors))
                pk.path(ring(p.exterior, True))
                for h in p.interiors:
                    pk.path(ring(h, False))

            key = f"{cx}_{cy}"
            js = "ZG3D_TILE(%s,%s,%s);\n" % (
                json.dumps(key),
                json.dumps(base64.b64encode(bytes(pk.buf)).decode()),
                json.dumps(road_labels(cell_roads), ensure_ascii=False, separators=(",", ":")),
            )
            (OUT / f"{key}.js").write_text(js, encoding="utf-8")
            tiles.append(key)
            total += len(js)

    # Logo disisipkan sebagai data URI: tekstur WebGL menolak gambar dari file:// .
    logos = {}
    for jenis, fname in LOGOS.items():
        raw = (ROOT / "WebGIS" / "markers" / fname).read_bytes()
        mime = "image/png" if fname.endswith("png") else "image/jpeg"
        logos[jenis] = f"data:{mime};base64,{base64.b64encode(raw).decode()}"

    index = {
        "release": RELEASE,
        "lon0": LON0, "lat0": LAT0, "mx": round(MX, 3), "my": MY,
        "cell": CELL, "q": Q,
        "roadWidth": [10, 9, 8, 7, 5.5, 4.6, 3.6, 2],
        "tiles": tiles,
        "gerai": gerai,
        "logo": logos,
    }
    (OUT / "index.js").write_text(
        "var ZG3D_INDEX = " + json.dumps(index, separators=(",", ":")) + ";\n", encoding="utf-8"
    )

    shifts.sort(key=lambda s: -s[0])
    matched = sum(s[1] for s in shifts)
    print(f"  {len(tiles)} petak, {n_bld} bangunan, {total / 1e6:.1f} MB")
    print(f"  {matched}/{len(shifts)} gerai cocok dengan tapak bangunan")
    print(f"  geseran model dari titik asli: median {shifts[len(shifts) // 2][0]:.1f} m, terjauh:")
    for s in shifts[:5]:
        print(f"    {s[0]:.1f} m  {s[2]}  {s[3]}")


if __name__ == "__main__":
    main()
