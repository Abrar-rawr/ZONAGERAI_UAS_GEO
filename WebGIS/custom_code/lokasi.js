/*
 * Lokasi saya: membaca posisi perangkat lewat Geolocation API, menampilkannya di peta
 * 2D dan 3D, lalu mengurutkan daftar gerai dari yang terdekat. Posisi hanya disimpan
 * di memori halaman dan tidak dikirim ke server mana pun.
 */
(function () {
    var $ = function (id) { return document.getElementById(id); };
    var btn = $('btnLocate'), card = $('locCard');
    if (!btn || !card || !window._zgGerai) return;

    var NEAR = 5;            /* jumlah gerai terdekat yang diberi garis dan dimuat dalam layar */
    var MAX_ZOOM = 16.4;     /* sedikit di bawah pemicu 3D (zoom 17) */
    var REDRAW_M = 15;       /* pergeseran minimum sebelum daftar diurutkan ulang */
    var CITY = L.latLngBounds(DEFAULT_BOUNDS).pad(0.08);

    var watchId = null, first = true, drawn = null, layer = null;
    var dot = null, halo = null, links = null;

    window._zgMyLoc = null;
    window._zgFmtDist = function (d) {
        return d >= 1000 ? (d / 1000).toFixed(d >= 10000 ? 0 : 1).replace('.', ',') + ' km' : Math.round(d) + ' m';
    };

    map.createPane('pane_me');
    map.getPane('pane_me').style.zIndex = 640;
    map.getPane('pane_me').style.pointerEvents = 'none';

    function setState(s) {
        btn.classList.toggle('is-busy', s === 'busy');
        btn.classList.toggle('is-on', s === 'on');
        btn.setAttribute('aria-pressed', s === 'on' ? 'true' : 'false');
    }

    function show(title, text, kind) {
        card.hidden = false;
        card.className = 'loc-card' + (kind ? ' is-' + kind : '');
        card.innerHTML = '<div><strong></strong><span></span></div><button type="button" aria-label="Matikan lokasi" title="Matikan lokasi"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>';
        card.querySelector('strong').textContent = title;
        card.querySelector('span').textContent = text;
        card.querySelector('button').onclick = stop;
    }

    /* Gerai yang layernya sedang tampil, terdekat lebih dulu */
    function nearest(ll) {
        return window._zgGerai.filter(function (it) { return map.hasLayer(it.marker); })
            .map(function (it) { return { it: it, d: it.marker.getLatLng().distanceTo(ll) }; })
            .sort(function (a, b) { return a.d - b.d; });
    }

    function draw() {
        var loc = window._zgMyLoc;
        if (!layer) {
            layer = L.layerGroup();
            links = L.layerGroup();
            halo = L.circle(loc.latlng, { pane: 'pane_me', renderer: L.svg({ pane: 'pane_me' }), radius: 1, interactive: false, color: '#3b82f6', weight: 1, opacity: 0.6, fillColor: '#3b82f6', fillOpacity: 0.14 });
            dot = L.marker(loc.latlng, { pane: 'pane_me', interactive: false, keyboard: false, icon: L.divIcon({ className: 'me-dot', iconSize: [20, 20] }) });
            layer.addLayer(links).addLayer(halo).addLayer(dot);
        }
        if (!map.hasLayer(layer)) layer.addTo(map);
        dot.setLatLng(loc.latlng);
        halo.setLatLng(loc.latlng).setRadius(loc.accuracy);
        drawLinks();
        if (window._zg3dMe) window._zg3dMe.sync();
    }
    function drawLinks() {
        var loc = window._zgMyLoc;
        if (!links) return;
        links.clearLayers();
        if (!loc || !loc.inCity) return;
        nearest(loc.latlng).slice(0, NEAR).forEach(function (n) {
            links.addLayer(L.polyline([loc.latlng, n.it.marker.getLatLng()], { pane: 'pane_me', renderer: halo.options.renderer, interactive: false, color: '#60a5fa', weight: 2, opacity: 0.85, dashArray: '2 7', lineCap: 'round' }));
        });
    }

    function describe() {
        var loc = window._zgMyLoc, near = nearest(loc.latlng), top = near[0];
        var closest = top ? 'Terdekat: ' + top.it.title + ', ' + window._zgFmtDist(top.d) + '. ' : 'Semua layer gerai sedang dimatikan. ';
        if (!loc.inCity) {
            show('Kamu di luar Kota Banjarmasin', closest + 'Peta ini hanya memuat gerai di Banjarmasin.', 'warn');
            return;
        }
        var kel = window._zgKelAt(loc.latlng), in500 = near.filter(function (n) { return n.d <= 500; }).length;
        show(kel ? 'Kamu di Kel. ' + kel.kel : 'Lokasimu saat ini',
            closest + in500 + ' gerai dalam 500 m, dihitung garis lurus. Akurasi sekitar ' + window._zgFmtDist(loc.accuracy) + '.',
            loc.accuracy > 500 ? 'warn' : '');
    }

    function goTo() {
        var loc = window._zgMyLoc;
        if (!loc || !loc.inCity) return;
        if (window._zg3dMe && window._zg3dMe.fly()) return;
        var b = L.latLngBounds([loc.latlng]);
        nearest(loc.latlng).slice(0, NEAR).forEach(function (n) { b.extend(n.it.marker.getLatLng()); });
        var o = window._zgFitInsets();
        o.maxZoom = MAX_ZOOM;
        map.closePopup();
        map.smoothFlyToBounds(b, o);
    }

    function onFix(pos) {
        if (watchId === null) return;
        var ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
        window._zgMyLoc = { latlng: ll, accuracy: pos.coords.accuracy || 0, inCity: CITY.contains(ll) };
        setState('on');
        var moved = !drawn || drawn.latlng.distanceTo(ll) > REDRAW_M || Math.abs(drawn.accuracy - window._zgMyLoc.accuracy) > REDRAW_M;
        if (!first && !moved) return;
        drawn = window._zgMyLoc;
        if (first) window._zgClearKel();
        draw();
        describe();
        window._zgRefreshList();
        if (first) {
            first = false;
            window._zgOpenTab('jelajah');
            var sc = card.closest('.rp-scroll');
            if (sc) sc.scrollTop = Math.max(0, card.offsetTop - 12);
            goTo();
        }
    }

    function onError(err) {
        /* Gangguan sesaat sesudah posisi didapat tidak perlu menghapus titik yang sudah tampil */
        if (window._zgMyLoc && err.code !== 1) return;
        stop();
        if (err.code === 1) fail('Izin lokasi belum diberikan', 'Buka pengaturan situs lewat ikon di samping alamat web, izinkan Lokasi, lalu tekan Lokasi saya lagi.');
        else if (err.code === 3) fail('Lokasi terlalu lama terbaca', 'Pastikan GPS aktif, kalau bisa di dekat jendela, lalu tekan Lokasi saya lagi.');
        else fail('Lokasi tidak tersedia', 'Nyalakan layanan lokasi di perangkatmu, lalu tekan Lokasi saya lagi.');
    }
    function fail(title, text) {
        window._zgOpenTab('jelajah');
        show(title, text, 'warn');
        var sc = card.closest('.rp-scroll');
        if (sc) sc.scrollTop = Math.max(0, card.offsetTop - 12);
    }

    function start() {
        if (!('geolocation' in navigator) || !window.isSecureContext && location.protocol !== 'file:') {
            fail('Lokasi tidak bisa dibaca', 'Peramban hanya mengizinkan lokasi di situs https. Buka ZonaGerai lewat alamat https.');
            return;
        }
        first = true;
        drawn = null;
        setState('busy');
        show('Mencari lokasimu', 'Izinkan akses lokasi bila peramban memintanya.', '');
        watchId = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    }

    function stop() {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
        setState('');
        card.hidden = true;
        if (layer) map.removeLayer(layer);
        if (!window._zgMyLoc) return;
        window._zgMyLoc = null;
        if (window._zg3dMe) window._zg3dMe.sync();
        window._zgRefreshList();
    }

    btn.addEventListener('click', function () {
        if (watchId === null) { start(); return; }
        if (!window._zgMyLoc) return;
        window._zgOpenTab('jelajah');
        goTo();
    });
    /* Reset dan kembali ke beranda juga mematikan pembacaan lokasi */
    ['btnResetMap', 'btnBackHome'].forEach(function (id) {
        if ($(id)) $(id).addEventListener('click', stop);
    });
    /* Filter kategori mengubah gerai mana yang dihitung sebagai terdekat */
    var syncTimer = 0;
    map.on('layeradd layerremove', function (e) {
        if (!window._zgMyLoc || !window._zgGerai.some(function (it) { return it.marker === e.layer; })) return;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(function () {
            if (!window._zgMyLoc) return;
            drawLinks();
            describe();
        }, 60);
    });
})();
