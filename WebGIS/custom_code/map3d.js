/*
 * Peta 3D ZonaGerai (three.js).
 * Aktif otomatis ketika peta Leaflet diperbesar sampai tingkat jalan, lalu kembali
 * ke 2D ketika kamera dijauhkan. Data petak dibuat oleh scripts/build_3d_tiles.py.
 */
(function () {
    if (!window.ZG3D || !ZG3D.supported || !window._zgGerai) return;

    var $ = function (id) { return document.getElementById(id); };
    var IX = ZG3D_INDEX, CATS = ZG3D.CATS;
    var JENIS = ['WARUNG', 'ALFAMART', 'INDOMARET', 'MINIMARKET'];
    var LAYER_POINT = { WARUNG: 'layer_Tititk_Warung_10', ALFAMART: 'layer_Titik_Alfamart_13', INDOMARET: 'layer_Titik_Indomaret_12', MINIMARKET: 'layer_Titik_Minimarket_Alternatif_11' };
    var LAYER_BUFFER = { WARUNG: 'layer_Buffer_Warung_300m_6', ALFAMART: 'layer_Buffer_Alfamart_500m_9', INDOMARET: 'layer_Buffer_Indomaret_500m_8', MINIMARKET: 'layer_Buffer_Minimarket_Alternatif_500m_7' };

    var ENTER_ZOOM = 17;      /* satu-satunya batas 2D dan 3D, berlaku sama untuk masuk maupun keluar */
    var WARM_ZOOM = 15;       /* mulai zoom ini petak 3D di sekitar pusat peta dimuat lebih dulu */
    var FOV = 42;
    var FOCUS_TILT = 0.98, STREET_TILT = 0.95, RADIUS_TILT = 0.7;

    var THEME = {
        dark: { bg: 0x0b1320, bld: 0x34455e, water: 0x0f4c55, curb: 0x2b3c54, road: 0x475b76, mark: 0xa9bbd2, label: 0xc3d0e0, hemi: 0xbfd4ee, hemiG: 0x1b2738, hemiI: 1.9, sun: 0xffffff, sunI: 1.7 },
        light: { bg: 0xe3ecf4, bld: 0xf3f6fa, water: 0x8cc9cf, curb: 0xb9c6d3, road: 0x94a5b7, mark: 0xffffff, label: 0x1e2d42, hemi: 0xffffff, hemiG: 0xaebccb, hemiI: 1.75, sun: 0xffffff, sunI: 1.75 }
    };

    /* ---------- Data gerai dalam koordinat lokal (meter; x timur, z selatan) ---------- */
    function toLocal(ll) {
        return { x: (ll.lng - IX.lon0) * IX.mx, z: -(ll.lat - IX.lat0) * IX.my };
    }
    function toLatLng(x, z) {
        return L.latLng(IX.lat0 - z / IX.my, IX.lon0 + x / IX.mx);
    }
    var items = window._zgGerai;
    var byMarker = new Map();
    items.forEach(function (it) {
        var p = toLocal(it.marker.getLatLng());
        var g = IX.gerai[it.jenis][it.order];
        it.px = p.x;
        it.pz = p.z;
        it.place = g ? { x: g[0], z: g[1], rot: g[2], w: g[3], d: g[4] } : { x: p.x, z: p.z, rot: 0, w: 12, d: 10 };
        byMarker.set(it.marker, it);
    });

    var LAYER_STYLE = { WARUNG: 'style_Buffer_Warung_300m_6_0', ALFAMART: 'style_Buffer_Alfamart_500m_9_0', INDOMARET: 'style_Buffer_Indomaret_500m_8_0', MINIMARKET: 'style_Buffer_Minimarket_Alternatif_500m_7_0' };

    /*
     * mirror: 3D sudah tampil tetapi masih digerakkan peta 2D (gulir atau cubitan belum selesai).
     * active: 3D memegang kendali. wide: tampilan radius, yang boleh lebih jauh dari ENTER_ZOOM.
     */
    var mirror = false, wide = false, ghost = false, fresh = false, held = false, touches = 0, zPrev = 0, behind = null;
    var active = false, ready = false, starting = false, entering = false, leaving = false, selected = null;
    var host, renderer, scene, camera, controls, sun, hemi, models, ground;
    var mats = {}, tiles = {}, rawTiles = {}, loading = {}, buildQueue = [];
    var stores = {}, pins = {}, zones = {}, selGroup, selRing, selCone, selZone, zoneTag, zoneBorn = 0, zoneHalf = 0.003;
    var tween = null, glide = null, frameId = 0, dirty = false, shadowsOn = false, lastShadow = { x: 1e9, z: 1e9 };
    var tileSet = new Set(IX.tiles);

    /* ---------- Antarmuka ---------- */
    host = document.createElement('div');
    host.id = 'map3d';
    host.setAttribute('aria-hidden', 'true');
    host.innerHTML =
        '<div class="m3-zoom"><button type="button" data-m3="in" aria-label="Perbesar">+</button><button type="button" data-m3="out" aria-label="Perkecil">−</button></div>' +
        '<div class="m3-top"><button type="button" class="m3-back" data-m3="back"><svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg><span>Kembali ke peta 2D</span></button>' +
        '<span class="m3-hint" id="m3Hint"></span></div>' +
        '<section class="m3-detail" id="m3Detail" aria-label="Detail gerai" aria-live="polite"></section>' +
        '<div class="m3-bar" id="m3Bar"><div class="m3-bar-head"><strong>Kelompok gerai</strong><span>Klik untuk melompat ke gerai terdekat berikutnya</span></div>' +
        '<div class="m3-chips" id="m3Chips"></div>' +
        '<label class="m3-check"><input type="checkbox" id="m3Zone" checked>Zona layanan gerai terpilih</label></div>' +
        '<div class="m3-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>, <a href="https://overturemaps.org" target="_blank" rel="noopener noreferrer">Overture Maps</a>, Google, Microsoft</div>';
    document.body.appendChild(host);
    var elDetail = $('m3Detail'), elChips = $('m3Chips'), elHint = $('m3Hint'), elZone = $('m3Zone');

    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    elHint.textContent = coarse
        ? 'Dua jari untuk memutar dan memperbesar, ketuk toko terpilih untuk kembali'
        : 'Klik kanan + geser untuk memutar, klik toko terpilih untuk kembali';

    JENIS.forEach(function (j) {
        var b = document.createElement('button');
        b.type = 'button';
        b.dataset.jenis = j;
        b.innerHTML = '<span class="cat-dot is-' + CATS[j].dot + '"></span>' + CATS[j].short + '<b class="mono"></b>';
        b.querySelector('b').textContent = items.filter(function (it) { return it.jenis === j; }).length;
        b.onclick = function () { jumpNext(j); };
        elChips.appendChild(b);
    });

    function isNarrow() { return window.innerWidth <= 760; }

    /* Jarak kamera agar lingkaran berjari-jari R meter muat di area bebas panel */
    function fitDist(R) {
        var n = insets(true), W = window.innerWidth - n.left - n.right, H = window.innerHeight;
        return Math.max(300, Math.min(3300, R * 2 * 1.2 * H / (2 * Math.tan(FOV * Math.PI / 360) * Math.max(280, W))));
    }
    /* Jarak yang dianggap "sudah menjauh", selalu sedikit di luar jarak tampilan radius terbesar */
    function wideLimit() { return Math.max(1500, fitDist(500) * 1.16); }
    function setLimit() {
        controls.maxDistance = wide ? wideLimit() * 1.03 : distForZoom(map.getMinZoom(), IX.lat0);
    }

    /* Area layar yang tidak tertutup panel; kamera dipusatkan ke tengahnya */
    function insets(withDetail) {
        if (isNarrow()) {
            return { left: 0, right: 0, top: 0, bottom: withDetail ? Math.round(window.innerHeight * 0.42) : 190 };
        }
        var side = document.body.classList.contains('panel-closed') ? 0 : ($('rpanel') ? $('rpanel').offsetWidth : 320);
        return { left: side, right: withDetail ? 340 : 0, top: 0, bottom: 90 };
    }

    /* ---------- Dekode petak ---------- */
    window.ZG3D_TILE = function (key, b64, labels) {
        rawTiles[key] = { b64: b64, labels: labels };
    };
    function Reader(b64) {
        var s = atob(b64), n = s.length;
        this.b = new Uint8Array(n);
        for (var i = 0; i < n; i++) this.b[i] = s.charCodeAt(i);
        this.i = 0;
    }
    Reader.prototype.u = function () {
        var v = 0, sh = 0, c;
        do {
            c = this.b[this.i++];
            v |= (c & 127) << sh;
            sh += 7;
        } while (c & 128);
        return v;
    };
    /* Mengembalikan [x, utara, x, utara, ...] dalam meter relatif terhadap petak */
    Reader.prototype.path = function () {
        var n = this.u(), out = new Float32Array(n * 2), px = 0, py = 0;
        for (var i = 0; i < n; i++) {
            var a = this.u(), b = this.u();
            px += a & 1 ? -((a + 1) >> 1) : a >> 1;
            py += b & 1 ? -((b + 1) >> 1) : b >> 1;
            out[i * 2] = px / IX.q;
            out[i * 2 + 1] = py / IX.q;
        }
        return out;
    };

    function toVec2(p) {
        var v = [];
        for (var i = 0; i < p.length; i += 2) v.push(new THREE.Vector2(p[i], p[i + 1]));
        return v;
    }

    /* Bangunan sekitar digambar rebah sebagai tapak, supaya hanya gerai yang berdiri */
    function buildingGeometry(rd) {
        var n = rd.u(), out = new Flat(), col = [];
        for (var i = 0; i < n; i++) {
            var p = rd.path(), k = p.length / 2;
            if (k < 3) continue;
            /* Variasi kecil antar bangunan supaya blok padat tetap terbaca satu per satu */
            var tone = Math.round(255 * (0.74 + Math.abs(Math.sin(p[0] * 12.9 + p[1] * 78.2)) * 0.26));
            var base = out.pos.length / 3;
            THREE.ShapeUtils.triangulateShape(toVec2(p), []).forEach(function (f) { out.idx.push(base + f[0], base + f[1], base + f[2]); });
            for (var q = 0; q < k; q++) {
                out.v(p[q * 2], p[q * 2 + 1]);
                col.push(tone, tone, tone, 255);
            }
        }
        var g = out.build();
        if (g) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 4, true));
        return g;
    }

    /* Bidang datar di permukaan tanah; urutan gambar diatur renderOrder, bukan ketinggian */
    function Flat() { this.pos = []; this.idx = []; }
    Flat.prototype.v = function (x, y) { this.pos.push(x, 0, -y); return this.pos.length / 3 - 1; };
    Flat.prototype.quad = function (a, b, c, d) { this.idx.push(a, b, c, a, c, d); };
    Flat.prototype.disc = function (x, y, r) {
        var c = this.v(x, y), n = 10, first = 0;
        for (var i = 0; i < n; i++) {
            var a = i / n * Math.PI * 2, k = this.v(x + Math.cos(a) * r, y + Math.sin(a) * r);
            if (!i) first = k;
            this.idx.push(c, k, i === n - 1 ? first : k + 1);
        }
    };
    /* Pita selebar 2*half di sepanjang garis, boleh digeser ke samping sejauh off */
    Flat.prototype.ribbon = function (p, half, off) {
        var n = p.length / 2, prevL = -1, prevR = -1;
        off = off || 0;
        for (var i = 0; i < n; i++) {
            var x = p[i * 2], y = p[i * 2 + 1], ax = 0, ay = 0, bx = 0, by = 0, l;
            if (i > 0) { ax = x - p[i * 2 - 2]; ay = y - p[i * 2 - 1]; l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l; }
            if (i < n - 1) { bx = p[i * 2 + 2] - x; by = p[i * 2 + 3] - y; l = Math.hypot(bx, by) || 1; bx /= l; by /= l; }
            if (!i) { ax = bx; ay = by; }
            if (i === n - 1) { bx = ax; by = ay; }
            var tx = ax + bx, ty = ay + by, tl = Math.hypot(tx, ty);
            if (tl < 0.05) { tx = ax; ty = ay; tl = 1; }
            tx /= tl; ty /= tl;
            var miter = Math.min(2, 1 / Math.max(0.35, tx * ax + ty * ay));
            var nx = -ty * miter, ny = tx * miter;
            var lft = this.v(x + nx * (off + half), y + ny * (off + half));
            var rgt = this.v(x + nx * (off - half), y + ny * (off - half));
            if (i) this.quad(prevR, rgt, lft, prevL);
            prevL = lft; prevR = rgt;
        }
    };
    Flat.prototype.build = function () {
        if (!this.idx.length) return null;
        var g = new THREE.BufferGeometry(), n = this.pos.length / 3, nor = new Int8Array(n * 4);
        for (var i = 0; i < n; i++) nor[i * 4 + 1] = 127;
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
        g.computeBoundingSphere();
        return g;
    };

    /* Memanggil fn(x, y, arahX, arahY) setiap `step` meter di sepanjang garis */
    function walk(p, start, step, fn) {
        var next = start, run = 0;
        for (var i = 2; i < p.length; i += 2) {
            var dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], l = Math.hypot(dx, dy);
            if (!l) continue;
            while (next <= run + l) {
                var t = (next - run) / l;
                fn(p[i - 2] + dx * t, p[i - 1] + dy * t, dx / l, dy / l);
                next += step;
            }
            run += l;
        }
        return run;
    }

    function roadGeometry(rd) {
        var n = rd.u(), curb = new Flat(), road = new Flat(), mark = new Flat();
        for (var i = 0; i < n; i++) {
            var code = rd.u(), cls = code >> 1, oneway = code & 1, p = rd.path();
            if (p.length < 4) continue;
            var half = IX.roadWidth[cls] / 2, side = cls <= 3 ? 1.7 : (cls <= 5 ? 0.5 : 0.25), e = p.length - 2;
            curb.ribbon(p, half + side);
            curb.disc(p[0], p[1], half + side);
            curb.disc(p[e], p[e + 1], half + side);
            road.ribbon(p, half);
            road.disc(p[0], p[1], half);
            road.disc(p[e], p[e + 1], half);
            if (cls > 4) continue;
            if (cls <= 3) {
                mark.ribbon(p, 0.09, half - 0.4);
                mark.ribbon(p, 0.09, -half + 0.4);
            }
            walk(p, 3, 8, function (x, y, dx, dy) {
                var a = mark.v(x - dx * 1.7 + dy * 0.09, y - dy * 1.7 - dx * 0.09), b = mark.v(x + dx * 1.7 + dy * 0.09, y + dy * 1.7 - dx * 0.09);
                var c = mark.v(x + dx * 1.7 - dy * 0.09, y + dy * 1.7 + dx * 0.09), d = mark.v(x - dx * 1.7 - dy * 0.09, y - dy * 1.7 + dx * 0.09);
                mark.quad(a, b, c, d);
            });
            if (oneway && cls <= 3) {
                walk(p, 24, 64, function (x, y, dx, dy) {
                    [-half / 2, half / 2].forEach(function (o) {
                        var cx = x - dy * o, cy = y + dx * o;
                        var pt = function (f, s) { return mark.v(cx + dx * f - dy * s, cy + dy * f + dx * s); };
                        mark.quad(pt(-2.2, -0.13), pt(0.6, -0.13), pt(0.6, 0.13), pt(-2.2, 0.13));
                        mark.idx.push(pt(0.5, -0.6), pt(2.2, 0), pt(0.5, 0.6));
                    });
                });
            }
        }
        return { curb: curb.build(), road: road.build(), mark: mark.build() };
    }

    function waterGeometry(rd) {
        var n = rd.u(), out = new Flat();
        for (var i = 0; i < n; i++) {
            var rings = rd.u(), all = [];
            for (var r = 0; r < rings; r++) all.push(toVec2(rd.path()));
            if (all[0].length < 3) continue;
            var holes = all.slice(1).filter(function (h) { return h.length > 2; });
            var faces = THREE.ShapeUtils.triangulateShape(all[0], holes), base = out.pos.length / 3;
            [all[0]].concat(holes).forEach(function (h) { h.forEach(function (v) { out.v(v.x, v.y); }); });
            faces.forEach(function (f) { out.idx.push(base + f[0], base + f[1], base + f[2]); });
        }
        return out.build();
    }

    /* ---------- Label nama jalan, digambar rebah mengikuti arah jalan ---------- */
    var labelTex = {}, labelGeo = null;
    function labelMaterial(name) {
        if (labelTex[name]) return labelTex[name];
        var cv = document.createElement('canvas'), ctx = cv.getContext('2d');
        var font = '700 44px "Plus Jakarta Sans", Arial, sans-serif';
        ctx.font = font;
        cv.width = Math.ceil(ctx.measureText(name).width) + 16;
        cv.height = 60;
        ctx.font = font;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(name, 8, 31);
        var tex = new THREE.CanvasTexture(cv);
        tex.anisotropy = 8;
        var m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: palette().label });
        labelTex[name] = { mat: m, ratio: cv.width / cv.height };
        return labelTex[name];
    }

    function palette() { return THEME[isLightTheme() ? 'light' : 'dark']; }

    function buildTile(key) {
        var raw = rawTiles[key], rd = new Reader(raw.b64), c = key.split('_');
        var g = new THREE.Group();
        g.position.set(c[0] * IX.cell, 0, -c[1] * IX.cell);
        var t = { key: key, group: g, labels: [] };
        var bg = buildingGeometry(rd), r = roadGeometry(rd), w = waterGeometry(rd);
        function add(geo, mat, order) {
            if (!geo) return null;
            var m = new THREE.Mesh(geo, mat);
            m.renderOrder = order;
            m.receiveShadow = shadowsOn;
            m.matrixAutoUpdate = false;
            g.add(m);
            return m;
        }
        add(w, mats.water, -90);
        add(bg, mats.bld, -85);
        add(r.curb, mats.curb, -80);
        add(r.road, mats.road, -70);
        t.mark = add(r.mark, mats.mark, -60);
        raw.labels.forEach(function (l) {
            var lm = labelMaterial(l[4]), m = new THREE.Mesh(labelGeo, lm.mat);
            m.position.set(l[0], 0.12, l[1]);
            m.scale.set(l[3] * lm.ratio, 1, l[3]);
            m.renderOrder = 1;
            m.userData.ang = l[2];
            m.rotation.y = l[2];
            scene.add(m);
            t.labels.push(m);
        });
        g.updateMatrixWorld(true);
        scene.add(g);
        tiles[key] = t;
    }
    function dropTile(key) {
        var t = tiles[key];
        if (!t) return;
        t.group.children.forEach(function (m) { m.geometry.dispose(); });
        scene.remove(t.group);
        t.labels.forEach(function (m) { scene.remove(m); });
        delete tiles[key];
    }
    function requestTile(key) {
        if (tiles[key] || loading[key]) return;
        if (rawTiles[key]) {
            loading[key] = true;
            buildQueue.push(key);
            return;
        }
        loading[key] = true;
        var s = document.createElement('script');
        s.src = 'data/3d/' + key + '.js';
        s.onload = function () {
            s.remove();
            buildQueue.push(key);
            invalidate();
        };
        s.onerror = function () {
            s.remove();
            setTimeout(function () { delete loading[key]; invalidate(); }, 4000);
        };
        document.head.appendChild(s);
    }
    function viewRadius() {
        var d = camera.position.distanceTo(controls.target);
        var r = Math.max(560, Math.min(2000, d * 1.15 + 380));
        return coarse ? r * 0.8 : r;
    }
    function tileDistance(key, x, z) {
        var c = key.split('_'), x0 = c[0] * IX.cell, z1 = -c[1] * IX.cell, z0 = z1 - IX.cell;
        var dx = Math.max(x0 - x, 0, x - x0 - IX.cell), dz = Math.max(z0 - z, 0, z - z1);
        return Math.hypot(dx, dz);
    }
    function updateTiles() {
        var x = controls.target.x, z = controls.target.z, R = viewRadius(), want = [];
        var cx = Math.floor(x / IX.cell), cy = Math.floor(-z / IX.cell), k = Math.ceil(R / IX.cell);
        for (var i = cx - k; i <= cx + k; i++) {
            for (var j = cy - k; j <= cy + k; j++) {
                var key = i + '_' + j;
                if (tileSet.has(key) && tileDistance(key, x, z) < R) want.push(key);
            }
        }
        want.sort(function (a, b) { return tileDistance(a, x, z) - tileDistance(b, x, z); }).forEach(requestTile);
        Object.keys(tiles).forEach(function (key) {
            if (tileDistance(key, x, z) > R + 700) dropTile(key);
        });
    }

    /* ---------- Gerai, penanda, dan zona ---------- */
    /* Kartu ikon yang sama dengan _updateIconMarker di peta 2D (28 px, atau 41 x 22 px untuk logo lebar) */
    function cardTexture(jenis, wideLogo) {
        var w = wideLogo ? 41 : 28, h = wideLogo ? 22 : 28, k = 5, m = 1;
        var cv = document.createElement('canvas');
        cv.width = (w + m * 2) * k;
        cv.height = (h + m * 2) * k;
        var ctx = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        var im = new Image();
        im.onload = function () {
            ctx.scale(k, k);
            ctx.beginPath();
            ctx.roundRect(m, m, w, h, wideLogo ? 3 : 4);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
            ctx.stroke();
            var f = Math.min((w - 3) / im.naturalWidth, (h - 3) / im.naturalHeight), iw = im.naturalWidth * f, ih = im.naturalHeight * f;
            ctx.drawImage(im, m + (w - iw) / 2, m + (h - ih) / 2, iw, ih);
            tex.needsUpdate = true;
            invalidate();
        };
        im.src = IX.logo[jenis];
        return { tex: tex, w: w + m * 2, h: h + m * 2 };
    }

    /* Lingkaran putus-putus berjari-jari 1; `half` adalah setengah tebal garisnya */
    function dashRing(half) {
        var dash = new Flat(), N = 72;
        for (var i = 0; i < N; i++) {
            var a0 = i / N * Math.PI * 2, a1 = a0 + Math.PI * 2 / N * 0.62, pts = [];
            for (var s = 0; s <= 4; s++) {
                var a = a0 + (a1 - a0) * s / 4;
                pts.push(Math.cos(a), Math.sin(a));
            }
            dash.ribbon(pts, half);
        }
        return dash.build();
    }
    /* Label "500 m" di tepi zona */
    var tagTex = {};
    function tagTexture(jenis) {
        var key = CATS[jenis].radius + jenis + (isLightTheme() ? 'l' : 'd');
        if (tagTex[key]) return tagTex[key];
        var cv = document.createElement('canvas'), c = cv.getContext('2d');
        cv.width = 300;
        cv.height = 76;
        c.fillStyle = '#' + ('000000' + CATS[jenis].light.toString(16)).slice(-6);
        c.beginPath();
        c.roundRect(2, 2, 296, 72, 36);
        c.fill();
        c.fillStyle = '#fff';
        c.font = '700 36px "Plus Jakarta Sans", Arial, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('Radius ' + CATS[jenis].radius + ' m', 150, 39);
        tagTex[key] = new THREE.CanvasTexture(cv);
        tagTex[key].colorSpace = THREE.SRGBColorSpace;
        return tagTex[key];
    }

    function buildStores() {
        var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        var unit = new THREE.CircleGeometry(1, 72);
        unit.rotateX(-Math.PI / 2);
        var rim = new THREE.RingGeometry(0.994, 1, 96);
        rim.rotateX(-Math.PI / 2);
        JENIS.forEach(function (j) {
            var list = items.filter(function (it) { return it.jenis === j; }), kind = models.kinds[j], grp = new THREE.Group();
            [[kind.body, models.mats.body], [kind.glass, models.mats.glass], [kind.sign, kind.signMat]].forEach(function (part, pi) {
                var im = new THREE.InstancedMesh(part[0], part[1], list.length);
                list.forEach(function (it, i) {
                    var p = it.place;
                    q.setFromAxisAngle(up, p.rot);
                    m4.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.w / kind.w, 1, p.d / kind.d));
                    im.setMatrixAt(i, m4);
                });
                im.userData.list = list;
                im.castShadow = shadowsOn && pi === 0;
                im.receiveShadow = shadowsOn && pi === 0;
                im.computeBoundingSphere();
                grp.add(im);
            });
            scene.add(grp);
            stores[j] = { group: grp, list: list, h: kind.h, kind: kind };

            var card = cardTexture(j, list[0].marker.options.iconWide);
            card.mat = new THREE.SpriteMaterial({ map: card.tex, depthTest: false, transparent: true, fog: false });
            card.dim = new THREE.SpriteMaterial({ map: card.tex, depthTest: false, transparent: true, fog: false, opacity: 0.14 });
            var pg = new THREE.Group();
            pg.userData.card = card;
            list.forEach(function (it) {
                var s = new THREE.Sprite(card.mat);
                s.renderOrder = 20;
                s.userData.item = it;
                it.pin = s;
                pg.add(s);
            });
            scene.add(pg);
            pins[j] = pg;

            /* Zona layanan memakai titik koordinat asli, bukan posisi model */
            var zg = new THREE.Group(), R = CATS[j].radius;
            var fill = new THREE.InstancedMesh(unit, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.25, depthWrite: false }), list.length);
            var edge = new THREE.InstancedMesh(rim, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.7, depthWrite: false }), list.length);
            list.forEach(function (it, i) {
                m4.makeScale(R, 1, R).setPosition(it.px, 0.05, it.pz);
                fill.setMatrixAt(i, m4);
                edge.setMatrixAt(i, m4);
            });
            fill.computeBoundingSphere();
            edge.computeBoundingSphere();
            fill.renderOrder = -20;
            edge.renderOrder = -19;
            zg.add(fill, edge);
            scene.add(zg);
            zones[j] = zg;
        });

        selGroup = new THREE.Group();
        var ringGeo = new THREE.RingGeometry(0.86, 1, 64);
        ringGeo.rotateX(-Math.PI / 2);
        var amber = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
        selRing = new THREE.Mesh(ringGeo, amber);
        selRing.renderOrder = 2;
        selRing.position.y = 0.3;
        var cone = new THREE.ConeGeometry(1.5, 3.6, 4);
        cone.rotateX(Math.PI);
        selCone = new THREE.Mesh(cone, amber);
        selGroup.add(selRing, selCone);

        selZone = new THREE.Group();
        var zf = new THREE.Mesh(unit, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.17, depthWrite: false }));
        zf.renderOrder = -20;
        var ze = new THREE.Mesh(dashRing(0.003), new THREE.MeshBasicMaterial({ transparent: true, opacity: 1, depthWrite: false }));
        ze.renderOrder = -18;
        zoneTag = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true, fog: false }));
        zoneTag.renderOrder = 25;
        zoneTag.visible = false;
        scene.add(zoneTag);
        selZone.add(zf, ze);
        selZone.position.y = 0.06;
        selGroup.visible = selZone.visible = false;
        scene.add(selGroup, selZone);
    }

    function syncLayers() {
        if (!ready) return;
        JENIS.forEach(function (j) {
            var on = map.hasLayer(window[LAYER_POINT[j]]);
            stores[j].group.visible = pins[j].visible = on;
            zones[j].visible = map.hasLayer(window[LAYER_BUFFER[j]]);
            var chip = elChips.querySelector('[data-jenis="' + j + '"]');
            if (chip) chip.disabled = !on;
        });
        shadowDirty();
        invalidate();
    }

    /* ---------- Lokasi pengguna ---------- */
    var me = null;
    function meTexture() {
        var cv = document.createElement('canvas');
        cv.width = cv.height = 96;
        var c = cv.getContext('2d');
        [[46, 'rgba(37,99,235,0.28)'], [30, '#ffffff'], [22, '#2563eb']].forEach(function (r) {
            c.fillStyle = r[1];
            c.beginPath();
            c.arc(48, 48, r[0], 0, Math.PI * 2);
            c.fill();
        });
        var t = new THREE.CanvasTexture(cv);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }
    function syncMe() {
        if (!ready) return;
        var loc = window._zgMyLoc;
        if (!me) {
            if (!loc) return;
            me = new THREE.Group();
            var disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.16, depthWrite: false }));
            disc.renderOrder = -17;
            /* depthTest mati supaya titik tetap terlihat walau berada di balik bangunan */
            var dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: meTexture(), depthTest: false, transparent: true, fog: false }));
            dot.renderOrder = 30;
            me.add(disc, dot);
            me.userData = { disc: disc, dot: dot };
            scene.add(me);
        }
        me.visible = !!loc;
        if (loc) {
            var p = toLocal(loc.latlng), r = Math.max(4, Math.min(500, loc.accuracy));
            me.position.set(p.x, 0.07, p.z);
            me.userData.disc.scale.set(r, 1, r);
        }
        if (selected) renderDetail(selected);
        invalidate();
    }

    /* ---------- Tema ---------- */
    function applyTheme() {
        if (!ready) return;
        var p = palette();
        scene.background.set(p.bg);
        scene.fog.color.set(p.bg);
        mats.bld.color.set(p.bld);
        mats.water.color.set(p.water);
        mats.curb.color.set(p.curb);
        mats.road.color.set(p.road);
        mats.mark.color.set(p.mark);
        hemi.color.set(p.hemi);
        hemi.groundColor.set(p.hemiG);
        hemi.intensity = p.hemiI;
        sun.color.set(p.sun);
        sun.intensity = p.sunI;
        Object.keys(labelTex).forEach(function (n) { labelTex[n].mat.color.set(p.label); });
        JENIS.forEach(function (j) {
            var st = window[LAYER_STYLE[j]]();
            zones[j].children[0].material.color.set(st.fillColor);
            zones[j].children[1].material.color.set(st.color);
            zones[j].children[1].material.opacity = st.opacity;
        });
        paintArea();
        if (selected) selZone.children.forEach(function (m) { m.material.color.set(ZG3D.catColor(selected.jenis)); });
        models.applyTheme();
        invalidate();
    }
    new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    /* ---------- Wilayah: warna dan batas yang sama dengan peta 2D ---------- */
    var area = null;
    function rings(geom) {
        return geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    }
    function flatRing(ring) {
        var out = [];
        ring.forEach(function (c) { var q = toLocal({ lng: c[0], lat: c[1] }); out.push(q.x, -q.z); });
        return out;
    }
    function buildArea() {
        var fill = new Flat(), kel = new Flat(), kec = new Flat(), parts = [];
        KELURAHAN_LAYERS.forEach(function (grp) {
            grp.eachLayer(function (l) {
                var from = fill.pos.length / 3;
                rings(l.feature.geometry).forEach(function (poly) {
                    var flat = poly.map(flatRing), v = flat.map(toVec2), base = fill.pos.length / 3;
                    /* triangulateShape membuang titik penutup yang sama dengan titik awal */
                    var faces = THREE.ShapeUtils.triangulateShape(v[0], v.slice(1));
                    v.forEach(function (h) { h.forEach(function (q) { fill.v(q.x, q.y); }); });
                    faces.forEach(function (f) { fill.idx.push(base + f[0], base + f[1], base + f[2]); });
                    flat.forEach(function (f) { kel.ribbon(f, 0.45); });
                });
                parts.push({ layer: l, feature: l.feature, from: from, to: fill.pos.length / 3 });
            });
        });
        layer_Administrasi_Kecamatan_Banjarmasin_5.eachLayer(function (l) {
            rings(l.feature.geometry).forEach(function (poly) { poly.forEach(function (ring) { kec.ribbon(flatRing(ring), 1.05); }); });
        });
        function mesh(g, mat, order) {
            var m = new THREE.Mesh(g, mat);
            m.renderOrder = order;
            m.matrixAutoUpdate = false;
            scene.add(m);
            return m;
        }
        var g = fill.build();
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(fill.pos.length), 3));
        var line = function () { return new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }); };
        area = {
            parts: parts,
            fill: mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false }), -99),
            kel: mesh(kel.build(), line(), -31),
            kec: mesh(kec.build(), line(), -30),
            sel: null, selName: ''
        };
        area.fill.receiveShadow = shadowsOn;
    }
    /* Warna bahan Lambert supaya hasil setelah pencahayaan sama persis dengan warna layar yang diminta */
    function unlit(c) {
        var up = 330 / Math.hypot(210, 330, 160);
        ['r', 'g', 'b'].forEach(function (k) {
            c[k] = c[k] * Math.PI / (hemi.color[k] * hemi.intensity + sun.color[k] * sun.intensity * up);
        });
        return c;
    }
    /* Campuran warna dalam ruang sRGB, seperti kanvas 2D */
    function blend(under, over, a) {
        var u = new THREE.Color(under), o = new THREE.Color(over), x = u.getHex(), y = o.getHex(), out = 0;
        [16, 8, 0].forEach(function (sh) { out |= Math.round(((x >> sh) & 255) * (1 - a) + ((y >> sh) & 255) * a) << sh; });
        return out;
    }
    function paintArea() {
        if (!area) return;
        var bg = palette().bg, light = isLightTheme(), chosen = $('wilSelect') ? $('wilSelect').value : '';
        var hasKel = map.hasLayer(layer_Kelurahan_Banjarmasin), hasKec = map.hasLayer(layer_Administrasi_Kecamatan_Banjarmasin_5);
        var pal = light ? KEC_PALETTE.light : KEC_PALETTE.dark, col = area.fill.geometry.attributes.color;
        mats.ground.color.copy(unlit(new THREE.Color(chosen ? blend(bg, light ? '#e3ecf4' : '#0b1320', 0.74) : bg)));
        area.parts.forEach(function (p) {
            var props = p.feature.properties, st = style_Kelurahan_Banjarmasin_0(p.feature), hex = bg;
            /* Kelurahan terpilih disorot lebih pekat, sama seperti di peta 2D */
            if (chosen && props.kel_desa === chosen) st.fillOpacity = p.layer.options.fillOpacity;
            /* Alas buram di bawah warna kelurahan pada peta 2D */
            if (map.hasLayer(layer_basemap_surface)) hex = new THREE.Color(style_basemap_surface_0().fillColor).getHex();
            if (hasKel) hex = blend(hex, st.fillColor, st.fillOpacity);
            else if (hasKec) hex = blend(hex, pal[String(props.kecamata)] || pal._default, light ? 0.85 : 0.78);
            if (chosen && props.kel_desa !== chosen) hex = blend(hex, light ? '#e3ecf4' : '#0b1320', light ? 0.72 : 0.74);
            var c = unlit(new THREE.Color(hex));
            for (var i = p.from; i < p.to; i++) col.setXYZ(i, c.r, c.g, c.b);
        });
        col.needsUpdate = true;
        area.kel.visible = hasKel;
        area.kel.material.color.set(light ? '#232323' : '#ffffff');
        area.kel.material.opacity = light ? 0.55 : 0.32 * 0.45;
        area.kec.visible = hasKec;
        area.kec.material.color.set(light ? '#e31a1c' : '#f87171');
        area.kec.material.opacity = (light ? 0.92 : 0.88) * (chosen ? 0.27 : 1);
        if (area.selName !== chosen) {
            if (area.sel) { scene.remove(area.sel); area.sel.geometry.dispose(); area.sel = null; }
            area.selName = chosen;
            var hit = area.parts.filter(function (p) { return p.feature.properties.kel_desa === chosen; })[0];
            if (hit) {
                var edge = new Flat();
                rings(hit.feature.geometry).forEach(function (poly) { edge.ribbon(flatRing(poly[0]), 1.55); });
                area.sel = new THREE.Mesh(edge.build(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.96, depthWrite: false, side: THREE.DoubleSide }));
                area.sel.renderOrder = -29;
                scene.add(area.sel);
            }
        }
        if (area.sel) area.sel.material.color.set(light ? '#d97706' : '#f59e0b');
    }

    /* ---------- Penyiapan ---------- */
    function init() {
        if (ready) return Promise.resolve();
        return ZG3D.load().then(function () {
            /* Font label harus siap sebelum digambar ke tekstur */
            return document.fonts && document.fonts.load
                ? Promise.race([document.fonts.load('700 44px "Plus Jakarta Sans"'), new Promise(function (r) { setTimeout(r, 1200); })]).catch(function () {})
                : null;
        }).then(function () {
            renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.75 : 2));
            shadowsOn = !coarse;
            renderer.shadowMap.enabled = shadowsOn;
            renderer.shadowMap.type = THREE.PCFShadowMap;
            renderer.shadowMap.autoUpdate = false;
            renderer.domElement.className = 'm3-canvas';
            renderer.domElement.tabIndex = 0;
            renderer.domElement.setAttribute('aria-label', 'Peta 3D gerai Banjarmasin');
            host.insertBefore(renderer.domElement, host.firstChild);

            scene = new THREE.Scene();
            scene.background = new THREE.Color();
            scene.fog = new THREE.Fog(0, 500, 1500);
            camera = new THREE.PerspectiveCamera(FOV, 1, 3, 5000);
            hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.5);
            sun = new THREE.DirectionalLight(0xffffff, 1.5);
            sun.castShadow = shadowsOn;
            sun.shadow.mapSize.set(2048, 2048);
            sun.shadow.bias = -0.0006;
            sun.shadow.normalBias = 0.6;
            scene.add(hemi, sun, sun.target);

            var flat = { depthWrite: false };
            mats.ground = new THREE.MeshLambertMaterial(flat);
            mats.water = new THREE.MeshLambertMaterial(flat);
            mats.curb = new THREE.MeshLambertMaterial(flat);
            mats.road = new THREE.MeshLambertMaterial(flat);
            mats.mark = new THREE.MeshLambertMaterial(flat);
            mats.bld = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
            ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2), mats.ground);
            ground.renderOrder = -100;
            ground.receiveShadow = shadowsOn;
            scene.add(ground);
            labelGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

            controls = new THREE.MapControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.dampingFactor = 0.12;
            controls.screenSpacePanning = false;
            controls.zoomToCursor = !coarse;
            controls.minDistance = 32;
            setLimit();
            controls.maxPolarAngle = 1.42;
            controls.zoomSpeed = 2;
            controls.addEventListener('change', onControlChange);
            controls.addEventListener('end', function () { held = false; invalidate(); });
            controls.addEventListener('start', function () {
                held = true;
                /*
                 * MapControls mengirim 'start' lagi saat satu dari dua jari terangkat, walaupun sedang dikunci.
                 * Animasi masuk dan keluar tidak boleh batal karenanya, sebab penutupnya yang membuka kunci.
                 */
                if (entering || leaving) return;
                tween = null;
                stopGlide();
            });

            models = ZG3D.createModels(function () { invalidate(); });
            buildStores();
            buildArea();
            ready = true;
            applyTheme();
            syncLayers();
            syncMe();
            bindPointer();
            resize();
        });
    }

    var sizeW = 0, sizeH = 0;
    function resize() {
        if (!ready) return;
        /* setSize selalu mengalokasikan ulang kanvas, jadi lewati bila ukurannya tidak berubah */
        var W = window.innerWidth, H = window.innerHeight;
        if (sizeW !== W || sizeH !== H) renderer.setSize(sizeW = W, sizeH = H, false);
        applyOffset();
        if (!leaving) setLimit();
        invalidate();
    }
    /* Geser titik pusat kamera ke tengah area yang tidak tertutup panel */
    var off = { x: 0, y: 0 };
    function applyOffset() {
        var W = window.innerWidth, H = window.innerHeight, n = insets(!!selected);
        off.x = (n.left - n.right) / 2;
        off.y = (n.top - n.bottom) / 2;
        camera.aspect = W / H;
        camera.setViewOffset(W, H, -off.x, -off.y, W, H);
        camera.updateProjectionMatrix();
    }
    window.addEventListener('resize', function () { if (active || mirror) resize(); });

    function onControlChange() {
        /* Jangan biarkan kamera keluar jauh dari kota */
        var t = controls.target, bx = Math.max(-9000, Math.min(9000, t.x)), bz = Math.max(-7500, Math.min(7500, t.z));
        if (bx !== t.x || bz !== t.z || t.y) {
            camera.position.x += bx - t.x;
            camera.position.z += bz - t.z;
            t.set(bx, 0, bz);
        }
        if (active && wide && !tween && !glide && !leaving && camera.position.distanceTo(t) >= wideLimit()) {
            exit(true);
            return;
        }
        invalidate();
    }

    /* ---------- Loop gambar: hanya berjalan saat ada yang berubah ---------- */
    function invalidate() {
        dirty = true;
        if (!frameId && (active || mirror)) frameId = requestAnimationFrame(frame);
    }
    function shadowDirty() { lastShadow.x = 1e9; }

    var tmpR = null;
    function frame(now) {
        frameId = 0;
        dirty = false;
        if (mirror) {
            /* Gerakan peta sudah menggambar frame ini lewat onMapMove; jangan digambar dua kali */
            if (fresh) {
                fresh = false;
                invalidate();
                return;
            }
            poseFromMap();
            draw(now, false);
            return;
        }
        if (!active) return;
        var again = false;
        if (tween) again = stepTween(now) || again;
        if (!active) return;
        if (glide) again = stepGlide(now) || again;
        if (controls.enabled && !tween && !glide) controls.update();
        if (!active) return;
        flatten();
        var z = zoomNow();
        if (wide && !tween && !glide && z > ENTER_ZOOM + 0.6) { wide = false; setLimit(); }
        /* Di bawah batas, peta 2D yang tampil; kanvas 3D tetap menerima sentuhan sampai gerakannya selesai */
        setGhost(!wide && !leaving && z < ENTER_ZOOM - 0.003 && currentPose().tilt < 0.02);
        if (ghost || (!wide && !leaving && z < ENTER_ZOOM + 0.4)) syncBehind(z, now);
        else behind = null;
        if (ghost) {
            if (!tween && !glide && !held) leave();
            else if ((again || dirty) && !frameId) frameId = requestAnimationFrame(frame);
            return;
        }
        draw(now, again);
    }

    function draw(now, again) {
        if (area && $('wilSelect') && $('wilSelect').value !== area.selName) paintArea();

        updateTiles();
        if (buildQueue.length) {
            var key = buildQueue.shift();
            buildTile(key);
            delete loading[key];
            again = true;
        }

        var dist = camera.position.distanceTo(controls.target), R = viewRadius();
        scene.fog.near = dist + R * 0.3;
        scene.fog.far = dist + R * 0.95;
        ground.position.set(controls.target.x, 0, controls.target.z);

        Object.keys(tiles).forEach(function (k) {
            var t = tiles[k];
            if (t.mark) t.mark.visible = dist < 620;
        });

        tmpR = tmpR || new THREE.Vector3();
        tmpR.setFromMatrixColumn(camera.matrixWorld, 0);
        Object.keys(tiles).forEach(function (k) {
            tiles[k].labels.forEach(function (m) {
                var a = m.userData.ang;
                m.visible = dist < 640;
                m.rotation.y = Math.cos(a) * tmpR.x - Math.sin(a) * tmpR.z < 0 ? a + Math.PI : a;
            });
        });

        /* Penanda berukuran tetap di layar, menghilang saat terlalu jauh */
        var px = 2 * Math.tan(FOV * Math.PI / 360) / window.innerHeight;
        /*
         * lift 0: ikon rata di koordinat asli, persis seperti peta 2D. lift 1: ikon melayang di atas model toko.
         * Perpindahannya mengikuti zoom dan kemiringan kamera.
         */
        var cp = currentPose(), lift = Math.max(smooth((zoomNow() - ENTER_ZOOM - 0.3) / 1), smooth(cp.tilt / 0.5));
        var dir = new THREE.Vector3().subVectors(controls.target, camera.position).normalize(), rel = new THREE.Vector3();
        JENIS.forEach(function (j) {
            if (!pins[j].visible) return;
            var top = stores[j].h + 2.2;
            pins[j].children.forEach(function (s) {
                var it = s.userData.item, own = it === selected;
                s.position.set(it.px + (it.place.x - it.px) * lift, top * lift, it.pz + (it.place.z - it.pz) * lift);
                rel.subVectors(s.position, camera.position);
                var d = rel.length(), depth = rel.dot(dir);
                s.visible = depth > 1 && d < dist + R * 0.7 && !(own && isClose(dist));
                if (!s.visible) return;
                var far = Math.max(0, Math.min(1, (d - dist) / (R * 0.7))) * lift;
                var size = (own ? 1.5 : 1 - far * 0.4) * px * depth, card = pins[j].userData.card;
                s.center.y = 0.5 - 0.65 * lift;
                s.material = it.marker.options.opacity < 0.5 ? card.dim : card.mat;
                s.scale.set(card.w * size, card.h * size, 1);
            });
        });

        if (me && me.visible) me.userData.dot.scale.setScalar(34 * px * me.position.distanceTo(camera.position));

        if (selected) {
            var top = stores[selected.jenis].h, calm = ZG3D.reducedMotion();
            /* Dari jauh cincin dijaga minimal 24 piksel dan ikon gerai menggantikan panah */
            var close = isClose(dist), r = Math.max(selRing.userData.r, 24 * px * dist);
            selRing.scale.set(r, 1, r);
            selCone.visible = close;
            selCone.position.y = top + 3.4 + (calm ? 0 : Math.sin(now / 420) * 0.7);
            selCone.rotation.y = calm ? 0 : now / 900;

            var grow = calm ? 1 : Math.min(1, (now - zoneBorn) / 900), R0 = selZone.userData.R;
            var zr = R0 * (1 - Math.pow(1 - Math.max(0.02, grow), 3));
            selZone.scale.set(zr, 1, zr);
            /* Tebal garis tepi dijaga sekitar 4 piksel di segala jarak */
            var half = Math.max(0.0008, 2 * px * dist / R0);
            if (half > zoneHalf * 1.2 || half < zoneHalf / 1.2) {
                zoneHalf = half;
                selZone.children[1].geometry.dispose();
                selZone.children[1].geometry = dashRing(half);
            }
            var dx = selZone.position.x - camera.position.x, dz = selZone.position.z - camera.position.z, dl = Math.hypot(dx, dz) || 1;
            zoneTag.position.set(selZone.position.x + dx / dl * zr, 0, selZone.position.z + dz / dl * zr);
            var td = zoneTag.position.distanceTo(camera.position) * px * 27;
            zoneTag.scale.set(td * 300 / 76, td, 1);
            syncViewButton(dist);
            if (!calm) again = true;
        }

        if (shadowsOn) {
            var sr = Math.max(130, Math.min(420, dist * 0.95));
            if (Math.hypot(controls.target.x - lastShadow.x, controls.target.z - lastShadow.z) > sr * 0.12 || Math.abs(sr - lastShadow.r) > sr * 0.15) {
                var c = sun.shadow.camera, tx = controls.target.x, tz = controls.target.z;
                sun.target.position.set(tx, 0, tz);
                sun.position.set(tx - 210, 330, tz + 160);
                sun.target.updateMatrixWorld();
                c.left = c.bottom = -sr;
                c.right = c.top = sr;
                c.near = 1;
                c.far = 1100;
                c.updateProjectionMatrix();
                renderer.shadowMap.needsUpdate = true;
                lastShadow = { x: tx, z: tz, r: sr };
            }
        } else if (lastShadow.x === 1e9) {
            sun.position.set(controls.target.x - 210, 330, controls.target.z + 160);
            sun.target.position.copy(controls.target);
            sun.target.updateMatrixWorld();
            lastShadow.x = 0;
        }

        syncCompass();
        renderer.render(scene, camera);
        if ((again || dirty) && !frameId) frameId = requestAnimationFrame(frame);
    }

    var compassSvg = $('mapCompass') && $('mapCompass').querySelector('svg');
    function syncCompass() {
        if (compassSvg) compassSvg.style.transform = 'rotate(' + controls.getAzimuthalAngle().toFixed(3) + 'rad)';
    }

    /* ---------- Kamera ---------- */
    function pose(target, dist, tilt, az) {
        return { x: target.x, z: target.z, dist: dist, tilt: tilt, az: az };
    }
    function currentPose() {
        var t = controls.target, dx = camera.position.x - t.x, dy = camera.position.y, dz = camera.position.z - t.z, d = Math.hypot(dx, dy, dz);
        return pose(t, d, Math.acos(Math.min(1, dy / d)), Math.atan2(dx, dz));
    }
    function setPose(p) {
        var s = Math.sin(p.tilt) * p.dist;
        controls.target.set(p.x, 0, p.z);
        camera.position.set(p.x + Math.sin(p.az) * s, Math.cos(p.tilt) * p.dist, p.z + Math.cos(p.az) * s);
        camera.lookAt(controls.target);
        camera.updateMatrixWorld();
    }
    function flyTo(to, ms, done) {
        stopGlide();
        var from = currentPose();
        var da = to.az - from.az;
        to.az = from.az + Math.atan2(Math.sin(da), Math.cos(da));
        if (ZG3D.reducedMotion() || !ms) {
            tween = null;
            setPose(to);
            invalidate();
            if (done) done();
            return;
        }
        /* Untuk lompatan jauh, naikkan kamera di tengah jalan supaya arah perpindahan terbaca */
        var hop = Math.min(420, Math.hypot(to.x - from.x, to.z - from.z) * 0.32);
        tween = { from: from, to: to, t0: performance.now(), ms: ms, hop: hop, done: done };
        invalidate();
    }
    function stepTween(now) {
        var w = tween, u = Math.max(0, Math.min(1, (now - w.t0) / w.ms));
        var e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        var mix = function (a, b) { return a + (b - a) * e; };
        setPose({
            x: mix(w.from.x, w.to.x), z: mix(w.from.z, w.to.z),
            dist: Math.exp(mix(Math.log(w.from.dist), Math.log(w.to.dist))) + Math.sin(e * Math.PI) * w.hop,
            tilt: mix(w.from.tilt, w.to.tilt), az: mix(w.from.az, w.to.az)
        });
        if (u < 1) return true;
        tween = null;
        /* Selaraskan status internal MapControls dengan posisi akhir */
        controls.update();
        if (w.done) w.done();
        return false;
    }
    /* ---------- Zoom halus ---------- */
    /*
     * Dipakai roda mouse, trackpad, dan tombol zoom. Jarak kamera mengikuti sasarannya seperti
     * pegas teredam, jadi kecepatan tidak pernah berubah mendadak.
     * Titik tanah di bawah kursor (anchor) selalu dijaga tetap di bawah kursor.
     */
    var log2 = Math.log2, groundRay = null;
    function smooth(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
    function zoomNow() {
        return zoomForDist(camera.position.distanceTo(controls.target), toLatLng(controls.target.x, controls.target.z).lat);
    }
    function groundAt(cx, cy) {
        groundRay = groundRay || new THREE.Raycaster();
        groundRay.setFromCamera(new THREE.Vector2(cx / window.innerWidth * 2 - 1, 1 - cy / window.innerHeight * 2), camera);
        var o = groundRay.ray.origin, d = groundRay.ray.direction;
        if (d.y > -0.12) return null;   /* kursor di dekat cakrawala */
        return { x: o.x - d.x * o.y / d.y, z: o.z - d.z * o.y / d.y };
    }
    function spring(s, w, dt) {
        var d = s.x - s.goal, t = (s.v + w * d) * dt, e = Math.exp(-w * dt);
        s.v = (s.v - w * t) * e;
        s.x = s.goal + (d + t) * e;
        return Math.abs(s.x - s.goal) > 0.0015 || Math.abs(s.v) > 0.01;
    }
    function startGlide() {
        var p = currentPose(), L = log2(p.dist);
        glide = { dist: { x: L, v: 0, goal: L }, tilt: p.tilt, az: p.az, anchor: null, cx: 0, cy: 0, last: performance.now() };
        invalidate();
    }
    function stopGlide() { glide = null; }

    /*
     * Peta 2D tidak bisa miring atau berputar. Saat pengguna menjauh dari zoom 18 ke 17, kemiringan dan
     * arah yang ia pakai berkurang sebanding, sehingga tepat di batas tampilannya sudah sama dengan 2D.
     */
    function flatten() {
        var z = zoomNow(), was = zPrev;
        zPrev = z;
        if (wide || tween || leaving || z >= ENTER_ZOOM + 1 || z >= was - 1e-6) return;
        var k = z <= ENTER_ZOOM ? 0 : (z - ENTER_ZOOM) / (Math.min(ENTER_ZOOM + 1, was) - ENTER_ZOOM), p = currentPose();
        if (p.tilt <= 0.0011 && Math.abs(p.az) < 1e-4) return;
        p.tilt = Math.max(0.001, p.tilt * k);
        p.az *= k;
        setPose(p);
        if (glide) { glide.tilt = p.tilt; glide.az = p.az; }
        if (compassSvg) syncCompass();
    }
    /* Menjelang batas, peta 2D di belakang ikut digerakkan supaya sudah siap di posisi yang sama */
    function syncBehind(z, now) {
        var t = controls.target, ll = toLatLng(t.x, t.z), b = behind;
        z = Math.max(map.getMinZoom(), z);
        map._move(map.unproject(map.project(ll, z).subtract([off.x, off.y]), z), z, { pinch: true, round: false });
        /* Gambar ulang kanvas 2D hanya bila sudah bergeser cukup jauh dari gambar terakhir */
        if (!b || (now - b.t > 140 && (Math.abs(z - b.z) > 0.5 || Math.hypot(t.x - b.x, t.z - b.zz) > distForZoom(z, ll.lat) * 0.2))) {
            behind = { z: z, x: t.x, zz: t.z, t: now };
            map._moveEnd(true);
        }
    }
    function setGhost(on) {
        if (ghost === on) return;
        ghost = on;
        host.classList.toggle('is-ghost', on);
        document.body.classList.toggle('is-3d', !on);
    }
    function stepGlide(now) {
        var g = glide, dt = Math.min(0.1, Math.max(0.001, (now - g.last) / 1000)), t = controls.target;
        g.last = now;
        var more = spring(g.dist, 15, dt);
        var p = pose(t, Math.pow(2, g.dist.x), g.tilt, g.az);
        setPose(p);
        var hit = g.anchor && groundAt(g.cx, g.cy);
        if (hit) {
            p.x = Math.max(-9000, Math.min(9000, p.x + g.anchor.x - hit.x));
            p.z = Math.max(-7500, Math.min(7500, p.z + g.anchor.z - hit.z));
            setPose(p);
        }
        if (more) return true;
        glide = null;
        controls.update();
        return false;
    }
    /* dz: perubahan zoom dalam satuan yang sama dengan peta 2D; positif berarti mendekat */
    function zoomInput(dz, cx, cy) {
        tween = null;
        if (!glide) startGlide();
        var goal = glide.dist.goal - dz;
        if (dz < 0 && wide && goal >= log2(wideLimit())) { exit(true); return; }
        glide.dist.goal = Math.max(log2(controls.minDistance), Math.min(log2(distForZoom(map.getMinZoom(), IX.lat0)), goal));
        if (!glide.anchor || Math.hypot(cx - glide.cx, cy - glide.cy) > 2) {
            glide.anchor = groundAt(cx, cy);
            glide.cx = cx;
            glide.cy = cy;
        }
        if (ZG3D.reducedMotion()) {
            glide.dist.x = glide.dist.goal;
            glide.dist.v = 0;
        }
        invalidate();
    }

    /* Jarak kamera tegak lurus yang skalanya sama dengan peta Leaflet pada zoom z */
    function distForZoom(z, lat) {
        var mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
        return window.innerHeight * mpp / 2 / Math.tan(FOV * Math.PI / 360);
    }

    function zoomForDist(d, lat) {
        return Math.log2(156543.03392 * Math.cos(lat * Math.PI / 180) * window.innerHeight / (2 * d * Math.tan(FOV * Math.PI / 360)));
    }
    /* Tampilan kedua, dibuka lewat tombol di panel: seluruh lingkaran radius layanan masuk layar */
    function radiusPose(it) {
        return pose({ x: it.place.x, z: it.place.z }, fitDist(CATS[it.jenis].radius), RADIUS_TILT, it.place.rot + 0.42);
    }
    function isClose(dist) { return dist < 260; }
    function syncViewButton(dist) {
        var b = elDetail.querySelector('[data-m3="view"]'), t = isClose(dist) ? 'Lihat radius layanan' : 'Lihat toko dari dekat';
        if (b && b.textContent !== t) b.textContent = t;
    }

    /* Tampilan utama: kamera di depan toko, sedikit menyerong, sedekat yang diperlukan agar bangunannya besar di layar */
    function focusPose(it) {
        var p = it.place;
        var n = insets(true), H = window.innerHeight, want = Math.min(0.4 * H, 0.55 * (window.innerWidth - n.left - n.right));
        var d = Math.hypot(p.w, p.d) * H / (2 * Math.tan(FOV * Math.PI / 360) * want);
        return pose({ x: p.x, z: p.z }, Math.max(38, Math.min(130, d)), FOCUS_TILT, p.rot + 0.42);
    }

    /* Bolak-balik antara toko dari dekat dan tampilan radius */
    function toggleView() {
        if (!selected || leaving) return;
        var dist = tween ? tween.to.dist : camera.position.distanceTo(controls.target);
        entering = false;
        controls.enabled = true;
        if (isClose(dist)) { wide = true; setLimit(); }
        flyTo(isClose(dist) ? radiusPose(selected) : focusPose(selected), 1100);
    }

    /* ---------- Masuk dan keluar ---------- */
    /*
     * Satu gerakan roda mouse sering masih berlanjut saat mode berganti. Sisa putarannya
     * ditahan sampai transisi selesai dan roda diam sejenak, agar tidak ikut memperbesar
     * atau memperkecil tampilan yang baru.
     */
    var wheelHeld = false, lastWheel = 0;
    function overMap(e) { return e.target.closest && e.target.closest('#map, .m3-canvas'); }
    window.addEventListener('wheel', function (e) {
        if (!(wheelHeld || active) || !overMap(e)) return;
        if (wheelHeld) {
            var idle = e.timeStamp - lastWheel > 260;
            lastWheel = e.timeStamp;
            if (idle && !entering && !leaving) wheelHeld = false;
            if (wheelHeld || !active) {
                if (!wheelHeld) return;
                e.preventDefault();
                e.stopPropagation();
                return;
            }
        }
        e.preventDefault();
        e.stopPropagation();
        /* Safari mengirim gestur cubit trackpad lewat gesturechange di bawah */
        if (e.ctrlKey && map.smoothWheelZoom && map.smoothWheelZoom._inSafariGesture) return;
        var raw = e.deltaMode === 1 ? e.deltaY * 24 : (e.deltaMode === 2 ? e.deltaY * 180 : e.deltaY);
        var cap = e.ctrlKey ? 0.55 : 0.65;
        if (raw) zoomInput(Math.max(-cap, Math.min(cap, -raw / (e.ctrlKey ? 95 : 220))), e.clientX, e.clientY);
    }, { capture: true, passive: false });
    if (!coarse) ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) {
        window.addEventListener(type, function (e) {
            var w = map.smoothWheelZoom;
            if (!active || !w || !overMap(e)) return;
            e.preventDefault();
            e.stopPropagation();
            /* Skala dicatat di pengendali 2D supaya satu cubitan bisa berlanjut melewati pergantian mode */
            var ratio = type === 'gesturechange' ? e.scale / (w._lastGestureScale || 1) : 1;
            w._inSafariGesture = type !== 'gestureend';
            w._lastGestureScale = type === 'gestureend' ? 1 : e.scale || 1;
            if (ratio > 0 && isFinite(ratio) && ratio !== 1 && !entering && !leaving) zoomInput(log2(ratio), e.clientX, e.clientY);
        }, { capture: true, passive: false });
    });

    /*
     * Pergantian 2D dan 3D terjadi seketika tepat di ENTER_ZOOM: skala, posisi, dan arahnya sama,
     * tanpa animasi tambahan. Selama gulir atau cubitan belum selesai, peta 2D tetap memegang kendali
     * dan 3D menirukannya (mirror); setelah selesai barulah 3D mengambil alih.
     */
    function show() {
        ghost = false;
        host.classList.remove('is-ghost');
        document.body.classList.add('is-3d');
        host.setAttribute('aria-hidden', 'false');
        resize();
        paintArea();
        shadowDirty();
    }
    function hide() {
        mirror = ghost = false;
        if (frameId) { cancelAnimationFrame(frameId); frameId = 0; }
        document.body.classList.remove('is-3d');
        host.classList.remove('is-ghost', 'is-mirror');
        host.setAttribute('aria-hidden', 'true');
    }
    function poseFromMap() {
        var size = map.getSize(), ll = map.containerPointToLatLng([size.x / 2 + off.x, size.y / 2 + off.y]);
        setPose(pose(toLocal(ll), distForZoom(map.getZoom(), ll.lat), 0.001, 0));
    }
    var loadingZoom = false;
    function onMapMove() {
        if (active || broken || !document.body.classList.contains('in-map')) return;
        if (map.getZoom() < ENTER_ZOOM) {
            if (mirror) hide();
            return;
        }
        if (!ready) {
            if (loadingZoom) return;
            loadingZoom = true;
            init().then(function () {
                loadingZoom = false;
                onMapMove();
                tryTake();
            }).catch(loadFailed);
            return;
        }
        if (!mirror) {
            mirror = true;
            host.classList.add('is-mirror');
            show();
        }
        /* Digambar saat itu juga, bukan menunggu frame berikutnya, supaya tidak tertinggal dari peta 2D */
        poseFromMap();
        draw(performance.now(), false);
        fresh = true;
    }
    function busy2d() {
        var w = map.smoothWheelZoom, pan = map._panAnim;
        return touches > 0 || map._smoothZooming || map._animatingZoom || (w && w._zooming) || (pan && pan._inProgress) || (map.dragging && map.dragging.moving());
    }
    function tryTake() {
        if (!mirror || target || starting || busy2d()) return;
        prevView = null;
        takeOver(null);
    }
    function takeOver(item) {
        var w = map.smoothWheelZoom;
        if (w && w._zooming) {
            w._cancelTimers();
            w._zooming = map._smoothZooming = false;
        }
        map._stop();
        mirror = false;
        active = true;
        wide = false;
        behind = null;
        host.classList.remove('is-mirror');
        map.closePopup();
        if (isNarrow() && window._zgSetSheet) window._zgSetSheet('peek');
        if (item) setSelected(item);
        show();
        poseFromMap();
        zPrev = zoomNow();
        controls.enabled = true;
        invalidate();
    }

    /*
     * Siapkan 3D sebelum dibutuhkan supaya pergantiannya tanpa jeda. Saat peta diam, kode dan
     * shader disiapkan dengan beberapa petak saja; mulai WARM_ZOOM semua petak di sekitar dimuat.
     */
    var warmTimer = 0, warmDirty = true;
    function warm() {
        if (active || mirror || broken || !document.body.classList.contains('in-map')) return;
        if (map.getZoom() < WARM_ZOOM && (ready || map._smoothZooming)) return;
        init().then(function () {
            if (!warmTimer) warmTimer = setTimeout(warmStep, 30);
        }).catch(function () {});
    }
    function warmStep() {
        warmTimer = 0;
        if (active || mirror || starting) return;
        var ll = map.getCenter(), near = map.getZoom() >= WARM_ZOOM;
        setPose(pose(toLocal(ll), near ? distForZoom(ENTER_ZOOM, ll.lat) : 60, 0.001, 0));
        updateTiles();
        if (buildQueue.length) {
            var key = buildQueue.shift();
            buildTile(key);
            delete loading[key];
            warmDirty = true;
        } else if (!Object.keys(loading).length) {
            /* Jangan menggambar selagi pengguna menggulir; moveend berikutnya akan memanggil warm() lagi */
            if (!warmDirty || map._smoothZooming) return;
            renderer.compile(scene, camera);   /* termasuk objek di luar pandangan */
            renderer.shadowMap.needsUpdate = shadowsOn;
            renderer.render(scene, camera);
            warmDirty = false;
            return;
        }
        warmTimer = setTimeout(warmStep, 30);
    }

    function loadFailed(err) {
        starting = false;
        host.classList.remove('is-loading');
        broken = true;
        console.warn('Peta 3D tidak dapat dibuka:', err);
    }

    function enter(item) {
        if (active) {
            select(item);
            return;
        }
        if (starting) return;
        starting = true;
        host.classList.add('is-loading');
        init().then(function () {
            starting = false;
            host.classList.remove('is-loading');
            if (!document.body.classList.contains('in-map')) return;
            takeOver(item);
            /* Kunci kontrol sampai kamera selesai turun, supaya roda mouse yang masih berputar tidak memotongnya */
            controls.enabled = false;
            entering = wheelHeld = true;
            lastWheel = performance.now();
            flyTo(focusPose(item), 1700, function () {
                entering = false;
                controls.enabled = true;
            });
        }).catch(function (err) {
            loadFailed(err);
            focus2d(item.marker);
        });
    }

    function leave() {
        active = entering = leaving = wide = false;
        prevView = null;
        tween = glide = null;
        hide();
        setSelected(null);
        if (compassSvg) compassSvg.style.transform = '';
        controls.enabled = true;
        /* Gerakan roda yang masih berlanjut langsung diteruskan peta 2D */
        wheelHeld = false;
        if (behind) {
            behind = null;
            map._moveEnd(true);
        }
    }
    /* Klik kedua pada gerai terpilih: kembali ke tampilan 2D sebelum gerai itu dibuka, sama seperti klik kedua pada kelurahan */
    function goBack() {
        if (!active || leaving) return;
        var v = prevView;
        exit(true, function () {
            if (v && isNarrow() && v.sheet !== 'desktop') window._zgSetSheet(v.sheet);
            if (v) map.smoothFlyTo(v.center, v.zoom, { duration: 0.56 });
            else window._zgFitParent();
        });
    }
    function exit(animated, done) {
        if (!active || (leaving && animated && tween)) return;
        stopGlide();
        var t = controls.target, ll = toLatLng(t.x, t.z);
        behind = null;
        /* Pergeseran pusat (off) sengaja dibiarkan supaya gambar tidak meloncat saat panel detail tertutup */
        setSelected(null);
        var from = zoomNow(), z = Math.max(map.getMinZoom(), Math.min(ENTER_ZOOM - 0.01, from));
        var c = map.project(ll, z).subtract([off.x, off.y]);
        map.setView(map.unproject(c, z), z, { animate: false });
        if (!animated) { leave(); return; }
        leaving = wheelHeld = true;
        lastWheel = performance.now();
        controls.enabled = false;
        controls.maxDistance = 1e5;
        flyTo(pose({ x: t.x, z: t.z }, distForZoom(z, ll.lat), 0.001, 0), 380 + Math.min(420, (from - z) * 95), function () {
            leave();
            if (done) done();
        });
    }

    /* ---------- Pemilihan gerai ---------- */
    function distTo(a, b) { return Math.hypot(a.px - b.px, a.pz - b.pz); }
    function meters(d) { return d >= 1000 ? (d / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(d) + ' m'; }

    function setSelected(it) {
        var changed = it !== selected;
        selected = it;
        document.body.classList.toggle('m3-has-detail', !!it);
        if (!ready) return;
        if (changed) zoneBorn = performance.now();
        selGroup.visible = !!it;
        selZone.visible = zoneTag.visible = !!it && elZone.checked;
        if (!it) { elDetail.innerHTML = ''; return; }
        var p = it.place, r = Math.hypot(p.w, p.d) / 2 + 2.4, R = CATS[it.jenis].radius;
        selGroup.position.set(p.x, 0, p.z);
        selRing.userData.r = r;
        selZone.position.set(it.px, 0.06, it.pz);
        selZone.userData.R = R;
        zoneTag.material.map = tagTexture(it.jenis);
        zoneTag.material.needsUpdate = true;
        selZone.children.forEach(function (m) { m.material.color.set(ZG3D.catColor(it.jenis)); });
        renderDetail(it);
    }
    function select(it) {
        if (leaving) return;
        if (!map.hasLayer(window[LAYER_POINT[it.jenis]])) return;
        setSelected(it);
        applyOffset();
        var p = focusPose(it), hop = Math.hypot(p.x - controls.target.x, p.z - controls.target.z);
        entering = false;
        controls.enabled = true;
        flyTo(p, Math.min(2200, 800 + hop * 0.6));
    }
    function clearSelected() {
        setSelected(null);
        applyOffset();
        invalidate();
    }

    /* Lompat ke gerai terdekat dalam kategori yang belum dikunjungi pada putaran ini */
    var visited = {};
    function jumpNext(j) {
        var seen = visited[j] = visited[j] || new Set();
        var list = stores[j].list;
        if (selected && selected.jenis === j) seen.add(selected);
        if (seen.size >= list.length) { seen.clear(); if (selected && selected.jenis === j) seen.add(selected); }
        var from = selected ? { px: selected.px, pz: selected.pz } : { px: controls.target.x, pz: controls.target.z };
        var best = null, bd = Infinity;
        list.forEach(function (it) {
            var d = distTo(it, from);
            if (!seen.has(it) && d < bd) { bd = d; best = it; }
        });
        if (!best) return;
        seen.add(best);
        select(best);
    }

    function row(k, v) { return '<div class="m3-row"><dt>' + k + '</dt><dd>' + v + '</dd></div>'; }
    function renderDetail(it) {
        var cat = CATS[it.jenis], ll = it.marker.getLatLng();
        var near = items.filter(function (o) { return o !== it; }).map(function (o) { return { it: o, d: distTo(o, it) }; })
            .sort(function (a, b) { return a.d - b.d; });
        var inside = near.filter(function (n) { return n.d <= cat.radius; });
        var warung = inside.filter(function (n) { return n.it.jenis === 'WARUNG'; }).length;
        var same = near.filter(function (n) { return n.it.jenis === it.jenis; })[0];
        var link = function (n) {
            return '<button type="button" class="m3-near" data-near="' + items.indexOf(n.it) + '"><span class="cat-dot is-' + n.it.dot + '"></span><span class="m3-near-name">' + escHtml(n.it.title) + '</span><span class="mono">' + meters(n.d) + '</span></button>';
        };
        elDetail.innerHTML =
            '<div class="m3-d-head"><span class="kp-badge ' + cat.cls + '"><span class="cat-dot is-' + cat.dot + '"></span>' + cat.label + '</span>' +
            '<button type="button" class="m3-close" data-m3="close" aria-label="Tutup detail"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>' +
            '<h2>' + escHtml(it.title) + '</h2></div>' +
            '<div class="m3-d-body"><dl>' +
            row('Kelurahan', escHtml(it.kelurahan || '-')) +
            row('Kecamatan', escHtml(it.kecamatan || '-')) +
            (window._zgMyLoc ? row('Dari lokasimu', window._zgFmtDist(ll.distanceTo(window._zgMyLoc.latlng))) : '') +
            row('Radius layanan', cat.radius + ' m') +
            row('Gerai di radius ini', inside.length ? inside.length + ' <small>(' + warung + ' warung, ' + (inside.length - warung) + ' ritel modern)</small>' : 'Tidak ada gerai lain') +
            (same ? row(cat.short + ' terdekat', meters(same.d)) : '') +
            row('Koordinat', '<span class="mono">' + ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) + '</span>') +
            '</dl><a class="zg-gmaps-btn" href="https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(ll.lat.toFixed(6) + ',' + ll.lng.toFixed(6)) + '" target="_blank" rel="noopener noreferrer"><span>Buka Rute di Google Maps</span></a>' +
            '<button type="button" class="m3-view" data-m3="view">Lihat radius layanan</button>' +
            '<h3>Gerai terdekat</h3>' + near.slice(0, 5).map(link).join('') +
            '<p class="m3-note">Bentuk toko adalah ilustrasi per kategori. Posisinya disesuaikan ke tapak bangunan dan jalan terdekat; jarak dihitung dari koordinat asli.</p></div>';
    }

    /* ---------- Klik dan arahkan kursor ---------- */
    function bindPointer() {
        var el = renderer.domElement, ray = new THREE.Raycaster(), v = new THREE.Vector2(), down = null, hoverTs = 0;
        function pick(e) {
            v.set(e.clientX / window.innerWidth * 2 - 1, 1 - e.clientY / window.innerHeight * 2);
            ray.setFromCamera(v, camera);
            var best = null;
            JENIS.forEach(function (j) {
                if (!pins[j].visible) return;
                var shown = pins[j].children.filter(function (s) { return s.visible; });
                ray.intersectObjects(shown, false).forEach(function (h) {
                    if (!best || h.distance < best.d) best = { d: h.distance, it: h.object.userData.item };
                });
                ray.intersectObject(stores[j].group.children[0], false).forEach(function (h) {
                    if (!best || h.distance < best.d) best = { d: h.distance, it: stores[j].list[h.instanceId] };
                });
            });
            if (best) return best.it;
            /* Area di dalam cincin ikut dihitung sebagai gerai terpilih */
            if (selected && ray.ray.direction.y < 0) {
                var t = -ray.ray.origin.y / ray.ray.direction.y;
                var gx = ray.ray.origin.x + ray.ray.direction.x * t, gz = ray.ray.origin.z + ray.ray.direction.z * t;
                if (Math.hypot(gx - selected.place.x, gz - selected.place.z) < selRing.scale.x) return selected;
            }
            return null;
        }
        el.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY, b: e.button, t: Date.now() }; });
        el.addEventListener('pointerup', function (e) {
            if (!down || down.b !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || Date.now() - down.t > 600) return;
            var it = pick(e);
            /* Diabaikan selama kamera masih bergerak, supaya klik ganda dihitung satu kali */
            if (it && it === selected) { if (!tween && !glide) goBack(); }
            else if (it) select(it);
            else if (selected) clearSelected();
        });
        el.addEventListener('pointermove', function (e) {
            if (coarse || e.buttons || Date.now() - hoverTs < 40) return;
            hoverTs = Date.now();
            var it = pick(e);
            el.style.cursor = it ? 'pointer' : '';
            el.title = it ? it.title : '';
        });
    }

    function dolly(f) {
        if (!leaving && !entering) zoomInput(-log2(f), window.innerWidth / 2 + off.x, window.innerHeight / 2 + off.y);
    }
    host.addEventListener('click', function (e) {
        var near = e.target.closest('[data-near]');
        if (near) { select(items[Number(near.dataset.near)]); return; }
        var b = e.target.closest('[data-m3]');
        if (!b) return;
        if (b.dataset.m3 === 'in') dolly(0.62);
        else if (b.dataset.m3 === 'out') dolly(1.6);
        else if (b.dataset.m3 === 'back') exit(true);
        else if (b.dataset.m3 === 'close') clearSelected();
        else if (b.dataset.m3 === 'view') toggleView();
    });
    elZone.onchange = function () {
        if (selZone) selZone.visible = zoneTag.visible = !!selected && elZone.checked;
        invalidate();
    };
    document.addEventListener('keydown', function (e) {
        if (!active || e.key !== 'Escape') return;
        if (selected) clearSelected();
        else exit(true);
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) invalidate(); });

    /* ---------- Sambungan ke peta 2D ---------- */
    var target = null, broken = false;   /* target: gerai yang sedang dituju dari peta 2D */
    var prevView = null;                 /* tampilan 2D sebelum gerai diklik; kosong bila masuk dengan zoom manual */
    function maybeEnter() {
        if (active || starting || busy2d() || !document.body.classList.contains('in-map')) return;
        var goal = target;
        target = null;
        if (broken) return;
        if (map.getZoom() < ENTER_ZOOM) { warm(); return; }
        if (goal) { enter(goal); return; }
        onMapMove();
        tryTake();
    }
    map.on('zoomend', maybeEnter);
    map.on('move', onMapMove);
    map.on('zoom', function () { if (!active && !mirror && map.getZoom() >= WARM_ZOOM) warm(); });
    ['touchstart', 'touchend', 'touchcancel'].forEach(function (type) {
        window.addEventListener(type, function (e) {
            touches = e.touches.length;
            if (!touches && mirror) setTimeout(tryTake, 0);
        }, { capture: true, passive: true });
    });
    var idleTimer = 0;
    map.on('moveend', function () {
        if (active) return;
        tryTake();
        clearTimeout(idleTimer);
        idleTimer = setTimeout(warm, 500);
    });
    map.on('layeradd layerremove', function (e) {
        var hit = JENIS.some(function (j) { return e.layer === window[LAYER_POINT[j]] || e.layer === window[LAYER_BUFFER[j]]; });
        if (ready && (e.layer === window.layer_Kelurahan_Banjarmasin || e.layer === window.layer_Administrasi_Kecamatan_Banjarmasin_5)) {
            paintArea();
            invalidate();
        }
        if (!hit) return;
        syncLayers();
        if (active && selected && !map.hasLayer(window[LAYER_POINT[selected.jenis]])) clearSelected();
    });

    var focus2d = window._focusGeraiMarker;
    window._focusGeraiMarker = function (marker) {
        var it = byMarker.get(marker);
        if (!it || broken) { focus2d(marker); return; }
        if (mirror) takeOver(null);
        if (active) { select(it); return; }
        if (starting) return;
        /* Perbesar peta 2D ke gerai dulu; 3D melanjutkan dari skala yang sama sampai ke depan toko */
        prevView = !map._smoothZooming && map.getZoom() < ENTER_ZOOM - 0.1 ? { center: map.getCenter(), zoom: map.getZoom(), sheet: window._zgGetSheet() } : null;
        init().catch(function () {});
        map.closePopup();
        if (isNarrow() && window._zgSetSheet) window._zgSetSheet('peek');
        var ll = marker.getLatLng(), z = ENTER_ZOOM + 0.4;
        var n = insets(true), c = map.project(ll, z).subtract([(n.left - n.right) / 2, (n.top - n.bottom) / 2]);
        target = it;
        map.smoothFlyTo(map.unproject(c, z), z, {
            duration: 0.8,
            onEnd: function () {
                target = null;
                if (!active && !starting) enter(it);
            }
        });
    };
    var selectKel = window._onSelectKel;
    window._onSelectKel = function (feature, layer) {
        if (active) exit(false);
        selectKel(feature, layer);
    };
    /* Tombol peta 2D yang harus keluar dari 3D lebih dulu */
    ['btnResetMap', 'btnBackHome'].forEach(function (id) {
        if ($(id)) $(id).addEventListener('click', function () { if (active) exit(false); }, true);
    });
    if ($('mapCompass')) {
        $('mapCompass').addEventListener('click', function (e) {
            if (!active) return;
            e.stopImmediatePropagation();
            if (entering || leaving) return;
            var p = currentPose();
            p.az = 0;
            flyTo(p, 500);
        }, true);
    }
    ['btnCollapseDock', 'openDock'].forEach(function (id) {
        if ($(id)) $(id).addEventListener('click', function () { if (active) setTimeout(resize, 0); });
    });
    /* Dipakai landing page: buka peta lalu langsung ke satu gerai */
    window._zgOpen3D = function (jenis) {
        var pool = items.filter(function (it) { return it.jenis === jenis; });
        var best = null, bs = -1;
        pool.forEach(function (it) {
            var s = items.filter(function (o) { return distTo(o, it) < 250; }).length;
            if (s > bs) { bs = s; best = it; }
        });
        if (!best) return;
        window._zgEnterMap(function () {
            prevView = null;
            map.setView(best.marker.getLatLng(), ENTER_ZOOM + 0.4, { animate: false });
            enter(best);
        });
    };
    window._zgMaybeEnter3D = maybeEnter;
    window._zg3dMe = {
        sync: syncMe,
        /* Mengarahkan kamera ke pengguna; false bila peta sedang 2D */
        fly: function () {
            if (!active || leaving || !window._zgMyLoc) return false;
            clearSelected();
            entering = false;
            controls.enabled = true;
            flyTo(pose(toLocal(window._zgMyLoc.latlng), 260, STREET_TILT, controls.getAzimuthalAngle()), 1300);
            return true;
        }
    };
    /* Status ringkas untuk pengujian otomatis dan pelacakan masalah di konsol */
    window._zg3d = { ground: function (x, y) { var g = ready && groundAt(x, y), ll = g && toLatLng(g.x, g.z); return ll ? [ll.lat, ll.lng] : [0, 0]; }, state: function () { return { active: active, mirror: mirror, ghost: ghost, wide: wide, ready: ready, selected: selected && selected.title, tiles: ready ? Object.keys(tiles).length : 0, queue: buildQueue.length, tween: !!(tween || glide), pose: ready ? currentPose() : null, dist: ready ? camera.position.distanceTo(controls.target) : 0, info: ready ? renderer.info.render : null }; } };
})();
