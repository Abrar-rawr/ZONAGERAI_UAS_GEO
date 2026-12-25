/* Pemuat three.js dan model 3D gerai, dipakai bersama oleh landing page dan peta 3D */
window.ZG3D = (function () {
    var THREE_URL = 'js/three.zonagerai.min.js';
    var pending = null;

    var CATS = {
        WARUNG: { label: 'Warung tradisional', short: 'Warung', dot: 'warung', cls: 'warung', radius: 300, dark: 0xd98a45, light: 0x9a5b25 },
        ALFAMART: { label: 'Alfamart', short: 'Alfamart', dot: 'alfa', cls: 'alfamart', radius: 500, dark: 0xf87171, light: 0xdc2626 },
        INDOMARET: { label: 'Indomaret', short: 'Indomaret', dot: 'indo', cls: 'indomaret', radius: 500, dark: 0x38bdf8, light: 0x0284c7 },
        MINIMARKET: { label: 'Minimarket alternatif', short: 'Minimarket', dot: 'mini', cls: 'minimarket', radius: 500, dark: 0x4ade80, light: 0x16a34a }
    };

    var supported = (function () {
        try {
            var gl = document.createElement('canvas').getContext('webgl2');
            if (!gl) return false;
            var lose = gl.getExtension('WEBGL_lose_context');
            if (lose) lose.loseContext();
            return typeof ZG3D_INDEX !== 'undefined';
        } catch (e) {
            return false;
        }
    })();
    if (supported) document.documentElement.classList.add('has-3d');

    function load() {
        if (pending) return pending;
        pending = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = THREE_URL;
            s.onload = function () { resolve(window.THREE); };
            s.onerror = function () { pending = null; reject(new Error('three.js gagal dimuat')); };
            document.head.appendChild(s);
        });
        return pending;
    }

    function reducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function catColor(jenis) {
        return CATS[jenis][isLightTheme() ? 'light' : 'dark'];
    }

    /* ---------- Perakit geometri: semua bagian satu model digabung agar cukup satu draw call ---------- */
    function Builder() {
        this.pos = [];
        this.nor = [];
        this.col = [];
        this.uv = [];
        this._c = new THREE.Color();
    }
    Builder.prototype.quad = function (a, b, c, d, color, uv) {
        var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        var vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        var u = uv || [0, 0, 1, 1];
        var pts = [[a, u[0], u[1]], [b, u[2], u[1]], [c, u[2], u[3]], [a, u[0], u[1]], [c, u[2], u[3]], [d, u[0], u[3]]];
        this._c.set(color == null ? 0xffffff : color);
        for (var i = 0; i < 6; i++) {
            var p = pts[i];
            this.pos.push(p[0][0], p[0][1], p[0][2]);
            this.nor.push(nx / l, ny / l, nz / l);
            this.col.push(this._c.r, this._c.g, this._c.b);
            this.uv.push(p[1], p[2]);
        }
        return this;
    };
    /* x dan z di tengah kotak, y di alasnya */
    Builder.prototype.box = function (x, y, z, w, h, d, color) {
        var x0 = x - w / 2, x1 = x + w / 2, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
        this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], color);
        this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], color);
        this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], color);
        this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], color);
        this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
        return this;
    };
    Builder.prototype.tank = function (x, y, z, r, h, color) {
        var n = 10;
        for (var i = 0; i < n; i++) {
            var a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2;
            var ax = x + Math.cos(a) * r, az = z - Math.sin(a) * r;
            var bx = x + Math.cos(b) * r, bz = z - Math.sin(b) * r;
            this.quad([ax, y, az], [bx, y, bz], [bx, y + h, bz], [ax, y + h, az], color);
            this.quad([ax, y + h, az], [bx, y + h, bz], [x, y + h + r * 0.3, z], [x, y + h + r * 0.3, z], color);
        }
        return this;
    };
    Builder.prototype.build = function () {
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
        g.computeBoundingSphere();
        return g;
    };

    /* ---------- Papan nama ---------- */
    var STYLE = {
        ALFAMART: { stripes: [0xd71920, 0xffd200, 0x0b4ea2], split: [0.62, 0.19, 0.19], wall: 0xf7f5f0, skirt: 0xd71920 },
        INDOMARET: { stripes: [0x0a5cad, 0xffd800, 0xdb1f26], split: [0.44, 0.28, 0.28], wall: 0xf6f7f9, skirt: 0x0a5cad },
        MINIMARKET: { stripes: [0x15803d, 0xf4f4f5, 0x15803d], split: [0.74, 0.1, 0.16], wall: 0xf1f1ea, skirt: 0x166534 },
        WARUNG: { wall: 0xcfa878, wood: 0x7a4a24, roof: 0xa8654a, tarp: 0x1f7fb8 }
    };
    var hex = function (n) { return '#' + ('000000' + n.toString(16)).slice(-6); };

    /* Atlas 1024x256: kiri papan muka toko, kanan papan tiang (logo saja) */
    function signTexture(jenis, onReady) {
        var cv = document.createElement('canvas');
        cv.width = 1024;
        cv.height = 256;
        var tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        var ctx = cv.getContext('2d');
        var st = STYLE[jenis];
        function contain(img, x, y, w, h) {
            var k = Math.min(w / img.naturalWidth, h / img.naturalHeight);
            ctx.drawImage(img, x + (w - img.naturalWidth * k) / 2, y + (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
        }
        function paint(img) {
            ctx.clearRect(0, 0, 1024, 256);
            if (jenis === 'WARUNG') {
                ctx.fillStyle = '#f6ead2';
                ctx.fillRect(0, 0, 768, 256);
                ctx.strokeStyle = '#7a4a24';
                ctx.lineWidth = 16;
                ctx.strokeRect(8, 8, 752, 240);
                ctx.fillStyle = '#6b3d1b';
                ctx.font = '800 150px "Plus Jakarta Sans", Arial, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('WARUNG', 384, 136, 680);
            } else {
                var y = 0;
                st.stripes.forEach(function (c, i) {
                    ctx.fillStyle = hex(c);
                    ctx.fillRect(0, y, 768, 256 * st.split[i] + 1);
                    y += 256 * st.split[i];
                });
                if (jenis === 'MINIMARKET') {
                    ctx.fillStyle = '#ffffff';
                    ctx.font = '800 118px "Plus Jakarta Sans", Arial, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText('MINIMARKET', 384, 100, 700);
                } else if (img) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(198, 22, 372, 212);
                    contain(img, 206, 28, 356, 200);
                }
            }
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(768, 0, 256, 256);
            if (img) contain(img, 780, 12, 232, 232);
            tex.needsUpdate = true;
        }
        paint(null);
        var im = new Image();
        im.onload = function () { paint(im); if (onReady) onReady(); };
        im.src = ZG3D_INDEX.logo[jenis];
        return tex;
    }

    var FRONT_UV = [0.004, 0.02, 0.746, 0.98];
    var LOGO_UV = [0.754, 0.02, 0.996, 0.98];
    function signQuad(b, x, y, z, w, h, uv, back) {
        var a = [x - w / 2, y, z], c = [x + w / 2, y, z], d = [x + w / 2, y + h, z], e = [x - w / 2, y + h, z];
        if (back) b.quad(c, a, e, d, 0xffffff, uv);
        else b.quad(a, c, d, e, 0xffffff, uv);
    }

    /* Minimarket modern: kotak kaca dengan lisplang tiga garis, tandon air, dan papan tiang */
    function retail(jenis) {
        var W = 14, D = 11, st = STYLE[jenis];
        var body = new Builder(), glass = new Builder(), sign = new Builder();
        var F = D / 2, top = 4.7;

        body.box(0, 0, 0.6, W + 0.4, 0.22, D + 1.2, 0xb9bcc0);
        body.box(0, 0.22, 0, W, 4.3, D, st.wall);
        body.box(0, 4.52, 0, W - 0.7, 0.05, D - 0.7, 0x8d949c);
        body.box(0, 4.52, -F + 0.15, W, 0.55, 0.3, st.wall);
        body.box(-W / 2 + 0.15, 4.52, 0, 0.3, 0.55, D, st.wall);
        body.box(W / 2 - 0.15, 4.52, 0, 0.3, 0.55, D, st.wall);

        var y = top + 0.55, fh = 1.5;
        st.stripes.forEach(function (c, i) {
            var h = fh * st.split[i];
            y -= h;
            body.box(0, y, F + 0.25, W + 0.5, h, 0.9, c);
            body.box(-W / 2 - 0.12, y, -0.1, 0.24, h, D - 0.2, c);
            body.box(W / 2 + 0.12, y, -0.1, 0.24, h, D - 0.2, c);
        });
        signQuad(sign, 0, top + 0.55 - fh, F + 0.73, W * 0.62, fh, FRONT_UV);
        body.box(0, 3.62, F + 0.65, W + 0.5, 0.1, 1.7, 0xe7e9ec);

        var bays = 5, bw = (W - 1) / bays;
        for (var i = 0; i < bays; i++) {
            var bx = -W / 2 + 0.5 + bw * (i + 0.5);
            var door = i === 2;
            signQuad(glass, bx, door ? 0.3 : 0.95, F + 0.04, bw - 0.18, door ? 3.1 : 2.45);
            if (!door) body.box(bx, 0.3, F + 0.05, bw - 0.18, 0.6, 0.1, st.skirt);
        }
        for (var m = 0; m <= bays; m++) body.box(-W / 2 + 0.5 + bw * m, 0.25, F + 0.05, 0.14, 3.3, 0.16, 0x3b444f);
        body.box(0, 0.3, F + 0.07, 0.07, 3.1, 0.12, 0x3b444f);

        body.box(1.2, 4.57, -2.4, 1.5, 0.95, 0.9, 0xd4d8dc);
        body.box(3.3, 4.57, -2.4, 1.5, 0.95, 0.9, 0xd4d8dc);
        body.box(-4, 4.57, -2.2, 1.8, 0.5, 1.8, 0x7b828a);
        body.tank(-4, 5.07, -2.2, 0.85, 1.6, 0xe8792b);

        var px = W / 2 - 0.5, pz = F + 0.95;
        body.box(px, 0.2, pz, 0.22, 5.6, 0.22, 0x5b6570);
        body.box(px, 5.8, pz, 2.3, 1.9, 0.34, st.stripes[0]);
        signQuad(sign, px, 5.93, pz + 0.18, 2.04, 1.64, LOGO_UV);
        signQuad(sign, px, 5.93, pz - 0.18, 2.04, 1.64, LOGO_UV, true);
        return { body: body.build(), glass: glass.build(), sign: sign.build(), w: W, d: D, h: 7.7 };
    }

    /* Warung: bangunan kayu beratap seng, etalase terbuka, terpal, dan renceng jajanan */
    function warung() {
        var W = 7, D = 6, st = STYLE.WARUNG;
        var body = new Builder(), glass = new Builder(), sign = new Builder();
        var F = D / 2;
        body.box(0, 0, 0.3, W + 0.3, 0.2, D + 0.6, 0xa9a59b);
        body.box(0, 0.2, -0.9, W, 2.7, D - 1.8, st.wall);
        for (var s = 0; s < 5; s++) {
            var sy = 0.6 + s * 0.52;
            body.box(-W / 2 - 0.02, sy, -0.9, 0.06, 0.06, D - 1.8, st.wood);
            body.box(W / 2 + 0.02, sy, -0.9, 0.06, 0.06, D - 1.8, st.wood);
        }
        signQuad(glass, 0, 1.15, F - 1.77, W - 0.8, 1.55);

        body.box(0, 0.2, F - 0.95, W - 0.5, 0.95, 0.9, st.wood);
        body.box(0, 1.15, F - 0.95, W - 0.3, 0.08, 1.1, 0xe0c49a);
        [-1, 1].forEach(function (k) {
            body.box(k * (W / 2 - 0.12), 0.2, F - 0.2, 0.16, 2.6, 0.16, st.wood);
        });
        var goods = [0xe23b3b, 0xf4b400, 0x2e9e5b, 0x2b7de0, 0xf07d2e, 0xd94c9b];
        for (var g = 0; g < 12; g++) {
            body.box(-W / 2 + 0.75 + g * 0.5, 1.23, F - 1.05 + (g % 2) * 0.25, 0.32, 0.28 + (g * 7 % 4) * 0.09, 0.3, goods[g % 6]);
        }
        for (var r = 0; r < 9; r++) {
            for (var q = 0; q < 3; q++) {
                body.box(-W / 2 + 0.7 + r * 0.7, 2.42 - q * 0.24, F - 0.35, 0.22, 0.19, 0.05, goods[(r + q) % 6]);
            }
        }

        var ov = 0.45, ry = 4.25, ey = 2.85, x0 = -W / 2 - ov, x1 = W / 2 + ov, zb = -F - ov, zf = F - 0.35, zm = -0.7;
        var ribs = 14, rw = (x1 - x0) / ribs;
        for (var n = 0; n < ribs; n++) {
            var a = x0 + n * rw, b = a + rw, c = n % 2 ? st.roof : 0x96583f;
            body.quad([a, ey, zf], [b, ey, zf], [b, ry, zm], [a, ry, zm], c);
            body.quad([b, ey, zb], [a, ey, zb], [a, ry, zm], [b, ry, zm], c);
        }
        [-1, 1].forEach(function (k) {
            var gx = k * W / 2, p0 = [gx, 2.9, -F], p1 = [gx, 2.9, F - 0.7], p2 = [gx, ry - 0.1, zm];
            if (k > 0) body.quad(p1, p0, p2, p2, st.wall);
            else body.quad(p0, p1, p2, p2, st.wall);
        });
        for (var t = 0; t < 8; t++) {
            var ta = -W / 2 + t * W / 8, tb = ta + W / 8;
            body.quad([ta, 2.3, F + 0.6], [tb, 2.3, F + 0.6], [tb, 2.85, F - 0.4], [ta, 2.85, F - 0.4], t % 2 ? 0xf2efe6 : st.tarp);
        }
        body.box(0, 3.0, F - 0.42, 3.5, 1.02, 0.1, st.wood);
        signQuad(sign, 0, 3.03, F - 0.35, 3.4, 0.96, FRONT_UV);
        body.box(-W / 2 + 1.3, 0.55, F + 0.25, 1.9, 0.08, 0.4, st.wood);
        body.box(-W / 2 + 0.5, 0.2, F + 0.25, 0.1, 0.35, 0.34, st.wood);
        body.box(-W / 2 + 2.1, 0.2, F + 0.25, 0.1, 0.35, 0.34, st.wood);
        return { body: body.build(), glass: glass.build(), sign: sign.build(), w: W, d: D, h: 4.4 };
    }

    /* Satu set model beserta materialnya untuk satu renderer */
    function createModels(onReady) {
        var mats = {
            body: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
            glass: new THREE.MeshBasicMaterial({ color: 0xffffff })
        };
        var out = { mats: mats, kinds: {} };
        Object.keys(CATS).forEach(function (jenis) {
            var m = jenis === 'WARUNG' ? warung() : retail(jenis);
            m.signMat = new THREE.MeshBasicMaterial({ map: signTexture(jenis, onReady) });
            out.kinds[jenis] = m;
        });
        /* Malam: etalase menyala. Siang: kaca memantulkan langit. */
        out.applyTheme = function () {
            var light = isLightTheme();
            mats.glass.color.set(light ? 0x8fb6c9 : 0xffe2a6);
            Object.keys(out.kinds).forEach(function (k) {
                out.kinds[k].signMat.color.set(light ? 0xffffff : 0xe8e8e8);
            });
        };
        out.applyTheme();
        return out;
    }

    return {
        CATS: CATS,
        supported: supported,
        load: load,
        reducedMotion: reducedMotion,
        catColor: catColor,
        createModels: createModels
    };
})();
