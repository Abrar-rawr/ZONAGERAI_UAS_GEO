/*
 * Landing page 3D:
 *  1. Hero: peta 52 kelurahan yang ditimbulkan, tinggi tiap kelurahan = jumlah gerainya.
 *  2. Deretan empat model gerai yang membuka peta 3D langsung di lokasi contohnya.
 * Tanpa WebGL, pratinjau SVG lama tetap tampil.
 */
(function () {
    if (!window.ZG3D || !ZG3D.supported || !window._zgGerai) return;
    var $ = function (id) { return document.getElementById(id); };
    var landing = $('landing'), stage = $('heroStage'), label = $('mpHoverLabel'), shop = $('shop3d');
    var calm = ZG3D.reducedMotion();
    var REST = 'Makin tinggi wilayahnya, makin banyak gerainya';

    function onVisible(el, fn) {
        var io = new IntersectionObserver(function (en) { fn(en[en.length - 1].isIntersecting); }, { root: landing, rootMargin: '80px' });
        io.observe(el);
    }
    function inMap() { return document.body.classList.contains('in-map'); }
    function onTheme(fn) {
        new MutationObserver(fn).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    /* ============================ HERO ============================ */
    function hero() {
        var LAT = Math.cos(-3.32 * Math.PI / 180), K = 80;   /* 1 derajat = 80 satuan adegan */
        var CX = 114.592, CY = -3.325;
        var sx = function (lng) { return (lng - CX) * LAT * K; };
        var sy = function (lat) { return (lat - CY) * K; };
        var M = K / 111320;                                  /* meter -> satuan adegan */

        var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        stage.appendChild(renderer.domElement);
        var scene = new THREE.Scene();
        var camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
        var hemi = new THREE.HemisphereLight(0xffffff, 0x445066, 1.7);
        var sun = new THREE.DirectionalLight(0xffffff, 2.1);
        sun.position.set(-6, 10, 5);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.normalBias = 0.02;
        var sc = sun.shadow.camera;
        sc.left = sc.bottom = -8;
        sc.right = sc.top = 8;
        sc.near = 1;
        sc.far = 30;
        scene.add(hemi, sun);
        var world = new THREE.Group();
        scene.add(world);

        /* Kelurahan */
        var kels = [], maxN = 1;
        KELURAHAN_DATA.forEach(function (fc) {
            fc.features.forEach(function (f) {
                var name = String((f.properties && f.properties.kel_desa) || '');
                kels.push({ name: name, geom: f.geometry, n: window._zgGeraiForKel(name).length });
            });
        });
        kels.forEach(function (k) { maxN = Math.max(maxN, k.n); });
        var edgeMat = new THREE.LineBasicMaterial({ transparent: true });
        kels.forEach(function (k) {
            var polys = k.geom.type === 'Polygon' ? [k.geom.coordinates] : k.geom.coordinates;
            var shapes = [], line = [], cx = 0, cy = 0, cn = 0;
            polys.forEach(function (poly) {
                var ring = poly[0], step = ring.length > 200 ? 3 : 1, pts = [];
                for (var i = 0; i < ring.length - 1; i += step) pts.push(new THREE.Vector2(sx(ring[i][0]), sy(ring[i][1])));
                if (pts.length < 3) return;
                shapes.push(new THREE.Shape(pts));
                pts.forEach(function (p, i) {
                    var q = pts[(i + 1) % pts.length];
                    line.push(p.x, 1.002, -p.y, q.x, 1.002, -q.y);
                    cx += p.x; cy += p.y; cn++;
                });
            });
            /* Tinggi dasar 1 lalu diskalakan, jadi animasi naik cukup mengubah scale.y */
            var g = new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false });
            g.rotateX(-Math.PI / 2);
            k.top = new THREE.MeshLambertMaterial();
            k.side = new THREE.MeshLambertMaterial();
            k.mesh = new THREE.Mesh(g, [k.top, k.side]);
            k.mesh.castShadow = k.mesh.receiveShadow = true;
            k.mesh.userData.kel = k;
            var lg = new THREE.BufferGeometry();
            lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(line), 3));
            k.mesh.add(new THREE.LineSegments(lg, edgeMat));
            k.h = 0.14 + 1.5 * k.n / maxN;
            k.delay = Math.hypot(cx / cn, cy / cn) * 0.085;
            k.lift = 0;
            k.cur = 0.02;
            k.pins = [];
            world.add(k.mesh);
        });
        var kelByName = {};
        kels.forEach(function (k) { kelByName[k.name] = k; });

        /* Titik gerai: kerucut terbalik yang ujungnya menyentuh permukaan wilayah */
        var items = window._zgGerai, cone = new THREE.ConeGeometry(0.062, 0.24, 8);
        cone.rotateX(Math.PI);
        cone.translate(0, 0.12, 0);
        var pins = new THREE.InstancedMesh(cone, new THREE.MeshLambertMaterial(), items.length);
        pins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        pins.frustumCulled = false;
        world.add(pins);
        var spots = items.map(function (it) {
            var ll = it.marker.getLatLng();
            return { x: sx(ll.lng), z: -sy(ll.lat), kel: kelByName[it.kelurahan] || null, jenis: it.jenis };
        });

        /* Gelombang radius layanan, skalanya sama dengan peta */
        var waveGeo = new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2);
        var waves = [], nextWave = 1.6;
        for (var w = 0; w < 5; w++) {
            var wm = new THREE.Mesh(waveGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false }));
            wm.visible = false;
            wm.renderOrder = 5;
            world.add(wm);
            waves.push({ mesh: wm, t: 9, spot: null });
        }

        var tint = new THREE.Color(), base = new THREE.Color();
        function paint() {
            var light = isLightTheme();
            base.set(light ? 0xffffff : 0x1a2940);
            kels.forEach(function (k) {
                tint.set(KEL_PALETTE[k.name] || '#94a3b8');
                k.top.color.copy(base).lerp(tint, light ? 0.56 : 0.36);
                k.side.color.copy(k.top.color).multiplyScalar(light ? 0.74 : 0.55);
            });
            edgeMat.color.set(light ? 0x334155 : 0xe2e8f0);
            edgeMat.opacity = light ? 0.4 : 0.34;
            hemi.intensity = light ? 1.45 : 1.5;
            sun.intensity = 1.8;
            hemi.groundColor.set(light ? 0xb8c4d2 : 0x2a3850);
            spots.forEach(function (s, i) { pins.setColorAt(i, tint.set(ZG3D.catColor(s.jenis))); });
            pins.instanceColor.needsUpdate = true;
            wake();
        }

        var yaw = 0.12, sway = 0, vel = 0, drag = null, hover = null, visible = true, raf = 0, last = 0, clock = calm ? 99 : 0, idle = 0;
        var ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), m4 = new THREE.Matrix4();
        var needle = stage.parentNode.querySelector('.mp-compass svg');

        function resize() {
            var w = stage.clientWidth, h = stage.clientHeight;
            if (!w || !h) return;
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            /* Setengah lebar peta sesudah diputar ~7 satuan; harus muat di kanvas potret maupun lanskap */
            var d = Math.max(17.8, 7.3 / camera.aspect / Math.tan(15 * Math.PI / 180));
            camera.position.set(0, d * 0.7, d * 0.715);
            camera.lookAt(0, 0, 0.35);
            camera.updateProjectionMatrix();
            wake();
        }

        function frame(now) {
            raf = 0;
            if (!visible || inMap() || document.hidden) { last = 0; return; }
            var dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
            last = now;
            clock += dt;
            var moving = clock < 3.2;

            kels.forEach(function (k) {
                var u = Math.max(0, Math.min(1, (clock - 0.15 - k.delay) / 1.15));
                var rise = 1 - Math.pow(1 - u, 4);
                var want = k === hover ? 0.32 : 0;
                k.lift += (want - k.lift) * Math.min(1, dt * 12);
                if (Math.abs(want - k.lift) > 0.002) moving = true;
                k.cur = Math.max(0.02, k.h * rise + k.lift);
                k.mesh.scale.y = k.cur;
            });
            spots.forEach(function (s, i) {
                var u = Math.max(0, Math.min(1, (clock - 1.0 - (i % 40) * 0.018) / 0.5));
                var e = 1 - Math.pow(1 - u, 3);
                m4.makeScale(e || 0.001, e || 0.001, e || 0.001).setPosition(s.x, (s.kel ? s.kel.cur : 0.14) + (1 - e) * 0.9, s.z);
                pins.setMatrixAt(i, m4);
            });
            pins.instanceMatrix.needsUpdate = true;

            if (!calm) {
                nextWave -= dt;
                if (nextWave <= 0) {
                    nextWave = 0.7;
                    var free = waves.filter(function (v) { return v.t > 2; })[0];
                    if (free) {
                        free.t = 0;
                        free.spot = spots[Math.floor(Math.random() * spots.length)];
                        free.mesh.material.color.set(ZG3D.catColor(free.spot.jenis));
                    }
                }
                waves.forEach(function (v) {
                    v.t += dt;
                    v.mesh.visible = v.t < 2;
                    if (!v.mesh.visible) return;
                    var e = 1 - Math.pow(1 - v.t / 2, 3), r = ZG3D.CATS[v.spot.jenis].radius * M * e;
                    v.mesh.scale.set(r, 1, r);
                    v.mesh.position.set(v.spot.x, (v.spot.kel ? v.spot.kel.cur : 0.14) + 0.02, v.spot.z);
                    v.mesh.material.opacity = 0.9 * (1 - v.t / 2);
                });
                /* Ayunan pelan; berhenti ketika pengunjung sedang menyentuh peta */
                idle = drag || hover ? 0 : Math.min(1, idle + dt * 0.5);
                sway += dt * 0.22 * idle;
                moving = true;
            }
            if (!drag && Math.abs(vel) > 0.0005) { yaw += vel; vel *= Math.pow(0.03, dt); moving = true; }
            world.rotation.y = yaw + Math.sin(sway) * 0.26;
            if (needle) needle.style.transform = 'rotate(' + (-world.rotation.y).toFixed(3) + 'rad)';
            renderer.render(scene, camera);
            if (moving || drag) raf = requestAnimationFrame(frame);
        }
        function wake() { if (!raf && visible && !inMap()) raf = requestAnimationFrame(frame); }

        function pick(e) {
            var r = renderer.domElement.getBoundingClientRect();
            ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
            ray.setFromCamera(ndc, camera);
            var h = ray.intersectObjects(kels.map(function (k) { return k.mesh; }), false)[0];
            return h ? h.object.userData.kel : null;
        }
        function setHover(k) {
            if (k === hover) return;
            hover = k;
            label.textContent = k ? 'Kel. ' + k.name + ', ' + k.n + ' gerai' : REST;
            stage.style.cursor = k ? 'pointer' : 'grab';
            wake();
        }
        stage.addEventListener('pointerdown', function (e) {
            if (e.button) return;
            drag = { x: e.clientX, x0: e.clientX, y0: e.clientY };
            vel = 0;
            stage.setPointerCapture(e.pointerId);
            wake();
        });
        stage.addEventListener('pointermove', function (e) {
            if (drag) {
                vel = (e.clientX - drag.x) * 0.006;
                yaw += vel;
                drag.x = e.clientX;
                wake();
            } else if (e.pointerType === 'mouse') {
                setHover(pick(e));
            }
        });
        stage.addEventListener('pointerup', function (e) {
            var tap = drag && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6;
            drag = null;
            if (!tap) return;
            var k = pick(e);
            if (!k) { setHover(null); return; }
            /* Sentuhan pertama menampilkan nama, sentuhan kedua membuka wilayahnya */
            if (e.pointerType !== 'mouse' && hover !== k) { setHover(k); return; }
            window._zgEnterMap(function () { window._zgSelectKelByName(k.name); });
        });
        stage.addEventListener('pointercancel', function () { drag = null; });
        stage.addEventListener('pointerleave', function () { if (!drag) setHover(null); });

        window._zgHero3D = true;
        window._zgStopHeroWaves();
        document.documentElement.classList.add('hero-3d');
        label.textContent = REST;
        new ResizeObserver(resize).observe(stage);
        onVisible(stage, function (v) { visible = v; wake(); });
        onTheme(paint);
        document.addEventListener('visibilitychange', wake);
        new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        paint();
        resize();
    }

    /* ============================ DERETAN GERAI ============================ */
    function shops() {
        var cells = Array.prototype.slice.call(shop.querySelectorAll('[data-jenis]'));
        var cv = document.createElement('canvas');
        cv.className = 'shop3d-canvas';
        cv.setAttribute('aria-hidden', 'true');
        var grid = $('shop3dGrid');
        grid.appendChild(cv);
        var renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setScissorTest(true);
        var models = ZG3D.createModels(function () { wake(); });
        var scenes = cells.map(function (el, i) {
            var kind = models.kinds[el.dataset.jenis], s = new THREE.Scene(), g = new THREE.Group();
            g.add(new THREE.Mesh(kind.body, models.mats.body), new THREE.Mesh(kind.glass, models.mats.glass), new THREE.Mesh(kind.sign, kind.signMat));
            var sun = new THREE.DirectionalLight(0xffffff, 2.2);
            sun.position.set(-8, 14, 12);
            s.add(g, sun, new THREE.HemisphereLight(0xffffff, 0x8090a4, 1.7));
            var cam = new THREE.PerspectiveCamera(26, 1, 1, 200), d = kind.w * 3.15;
            cam.position.set(0, kind.h * 0.5 + d * 0.3, d);
            cam.lookAt(0, kind.h * 0.42, 0);
            var o = { el: el, view: el.querySelector('.shop3d-view'), scene: s, group: g, cam: cam, yaw: -0.5, spin: 0 };
            el.addEventListener('pointerenter', function () { o.spin = 1; wake(); });
            el.addEventListener('pointerleave', function () { o.spin = 0; wake(); });
            el.addEventListener('focus', function () { o.spin = 1; wake(); });
            el.addEventListener('blur', function () { o.spin = 0; wake(); });
            el.addEventListener('click', function () { window._zgOpen3D(el.dataset.jenis); });
            return o;
        });
        var visible = false, raf = 0, last = 0;
        function resize() { renderer.setSize(grid.clientWidth, grid.clientHeight, false); wake(); }
        function frame(now) {
            raf = 0;
            if (!visible || inMap()) { last = 0; return; }
            var dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016), more = false, H = grid.clientHeight;
            last = now;
            var gr = grid.getBoundingClientRect();
            scenes.forEach(function (o) {
                /* Diam menyerong; berputar ke depan saat ditunjuk */
                var to = o.spin && !calm ? 0.45 : -0.5;
                o.yaw += (to - o.yaw) * Math.min(1, dt * 4);
                if (Math.abs(to - o.yaw) > 0.003) more = true;
                o.group.rotation.y = o.yaw;
                var r = o.view.getBoundingClientRect(), x = r.left - gr.left, y = H - (r.bottom - gr.top);
                o.cam.aspect = r.width / r.height;
                o.cam.updateProjectionMatrix();
                renderer.setViewport(x, y, r.width, r.height);
                renderer.setScissor(x, y, r.width, r.height);
                renderer.render(o.scene, o.cam);
            });
            if (more) raf = requestAnimationFrame(frame);
            else last = 0;
        }
        function wake() { if (!raf && visible && !inMap()) raf = requestAnimationFrame(frame); }
        new ResizeObserver(resize).observe(grid);
        onVisible(grid, function (v) { visible = v; wake(); });
        onTheme(function () { models.applyTheme(); wake(); });
        new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    Array.prototype.forEach.call(shop.querySelectorAll('[data-jenis]'), function (el) {
        var n = window._zgGerai.filter(function (it) { return it.jenis === el.dataset.jenis; }).length;
        el.querySelector('.shop3d-n').textContent = n + ' titik, radius ' + ZG3D.CATS[el.dataset.jenis].radius + ' m';
    });

    function start() {
        ZG3D.load().then(function () {
            hero();
            onVisible(shop, (function () {
                var done = false;
                return function (v) { if (v && !done) { done = true; shops(); } };
            })());
        }).catch(function (err) { console.warn('Landing 3D tidak dimuat:', err); });
    }
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start);
})();
