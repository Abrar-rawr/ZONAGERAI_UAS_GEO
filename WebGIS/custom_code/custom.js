/* ZonaGerai Interactive UI, Live GeoJSON Preview, Animations & Optimized Map Controller */
(function () {
    var $ = function (id) { return document.getElementById(id); };
    var refresh = function () {};

    var root = document.documentElement;
    var themeBtn = $('themeToggle');
    var mapThemeBtn = $('btnThemeMap');

    var _resizeTimer = 0;
    window.addEventListener('resize', function () {
        if (!document.body.classList.contains('in-map')) return;
        clearTimeout(_resizeTimer);
        _resizeTimer = setTimeout(function () {
            if (window.innerWidth > 760) {
                setMobileSheet('desktop');
                map.invalidateSize();
            } else if (document.body.classList.contains('panel-closed') || !rpanelEl || (!rpanelEl.classList.contains('is-peek') && !rpanelEl.classList.contains('sheet-tall'))) {
                setMobileSheet('peek');
            }
            var opts = getDefaultFitOpts();
            var z = map.getBoundsZoom(DEFAULT_BOUNDS, false, L.point(
                opts.paddingTopLeft[0] + opts.paddingBottomRight[0],
                opts.paddingTopLeft[1] + opts.paddingBottomRight[1]
            ));
            map.setMinZoom(Math.max(10, z - 0.5));
        }, 150);
    });

    function updateBufferStyles() {
        if (map.hasLayer(layer_Buffer_Alfamart_500m_9)) layer_Buffer_Alfamart_500m_9.setStyle(style_Buffer_Alfamart_500m_9_0);
        if (map.hasLayer(layer_Buffer_Indomaret_500m_8)) layer_Buffer_Indomaret_500m_8.setStyle(style_Buffer_Indomaret_500m_8_0);
        if (map.hasLayer(layer_Buffer_Minimarket_Alternatif_500m_7)) layer_Buffer_Minimarket_Alternatif_500m_7.setStyle(style_Buffer_Minimarket_Alternatif_500m_7_0);
        if (map.hasLayer(layer_Buffer_Warung_300m_6)) layer_Buffer_Warung_300m_6.setStyle(style_Buffer_Warung_300m_6_0);
    }

    function updateKelurahanStyles() {
        if (typeof KELURAHAN_LAYERS === 'undefined' || !map.hasLayer(layer_Kelurahan_Banjarmasin)) return;
        KELURAHAN_LAYERS.forEach(function (l) {
            if (l && l.setStyle) l.setStyle(style_Kelurahan_Banjarmasin_0);
        });
    }

    /* Spotlight mask & border Kelurahan terpilih (Canvas renderer) */
    var kelMaskLayer = null;
    var kelBorderLayer = null;
    function updateKelSpotlight() {
        if (kelMaskLayer) { map.removeLayer(kelMaskLayer); kelMaskLayer = null; }
        if (kelBorderLayer) { map.removeLayer(kelBorderLayer); kelBorderLayer = null; }
        if (!selectedKel || !selectedKel.feature || !selectedKel.feature.geometry) return;
        var light = isLightTheme();
        var geom = selectedKel.feature.geometry;
        var holes = [];
        if (geom.type === 'Polygon') {
            holes.push(geom.coordinates[0]);
        } else if (geom.type === 'MultiPolygon') {
            geom.coordinates.forEach(function (poly) { holes.push(poly[0]); });
        }
        var worldRing = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]];
        var maskGeo = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [worldRing].concat(holes) } };
        kelMaskLayer = L.geoJSON(maskGeo, {
            pane: 'pane_kabMask',
            renderer: typeof renderer_kabMask !== 'undefined' ? renderer_kabMask : undefined,
            interactive: false,
            style: {
                stroke: false,
                fill: true,
                fillColor: light ? '#e3ecf4' : '#0b1320',
                fillOpacity: light ? 0.72 : 0.74,
                fillRule: 'evenodd',
                smoothFactor: 2.2
            }
        }).addTo(map);
        kelBorderLayer = L.geoJSON(selectedKel.feature, {
            pane: 'pane_kabBorder',
            renderer: typeof renderer_kabBorder !== 'undefined' ? renderer_kabBorder : undefined,
            interactive: false,
            style: {
                fill: false,
                color: light ? '#d97706' : '#f59e0b',
                weight: 2.6,
                opacity: 0.96,
                lineJoin: 'round',
                lineCap: 'round',
                smoothFactor: 2.2
            }
        }).addTo(map);
    }

    function kelStyle() {
        layer_Administrasi_Kecamatan_Banjarmasin_5.setStyle(style_Administrasi_Kecamatan_Banjarmasin_5_0);
        updateKelurahanStyles();
        if (hoveredKel && hoveredKel !== selectedKel) applyKelHover(hoveredKel);
        if (selectedKel) applyKelHighlight(selectedKel);
        updateKelSpotlight();
    }
    window._refreshKelStyle = kelStyle;

    /* ============================================================
       INDEX GERAI & DATA UTILS (PEMETAAN PER KELURAHAN)
       ============================================================ */
    function ptInRing(x, y, ring) {
        var inside = false;
        for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            var xi = ring[i][0], yi = ring[i][1];
            var xj = ring[j][0], yj = ring[j][1];
            if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
        }
        return inside;
    }
    function ptInPoly(x, y, poly) {
        if (!ptInRing(x, y, poly[0])) return false;
        for (var i = 1; i < poly.length; i++) if (ptInRing(x, y, poly[i])) return false;
        return true;
    }
    function ptInGeom(x, y, geom) {
        if (!geom) return false;
        if (geom.type === 'Polygon') return ptInPoly(x, y, geom.coordinates);
        if (geom.type === 'MultiPolygon') {
            for (var i = 0; i < geom.coordinates.length; i++) if (ptInPoly(x, y, geom.coordinates[i])) return true;
        }
        return false;
    }
    function computeBbox(coords, b) {
        if (typeof coords[0] === 'number') {
            if (coords[0] < b[0]) b[0] = coords[0];
            if (coords[1] < b[1]) b[1] = coords[1];
            if (coords[0] > b[2]) b[2] = coords[0];
            if (coords[1] > b[3]) b[3] = coords[1];
            return;
        }
        for (var i = 0; i < coords.length; i++) computeBbox(coords[i], b);
    }

    var kelGeoms = [];
    if (typeof KELURAHAN_DATA !== 'undefined') {
        KELURAHAN_DATA.forEach(function (fc) {
            if (!fc || !fc.features) return;
            fc.features.forEach(function (ft) {
                var p = ft.properties || {};
                var kelName = p.kel_desa ? String(p.kel_desa) : '';
                if (!kelName || !ft.geometry) return;
                var b = [Infinity, Infinity, -Infinity, -Infinity];
                computeBbox(ft.geometry.coordinates, b);
                kelGeoms.push({
                    kel: kelName,
                    kec: p.kecamata ? String(p.kecamata) : '',
                    geom: ft.geometry,
                    bbox: b
                });
            });
        });
    }

    function findKelForPoint(lng, lat) {
        for (var i = 0; i < kelGeoms.length; i++) {
            var k = kelGeoms[i];
            if (lng < k.bbox[0] || lng > k.bbox[2] || lat < k.bbox[1] || lat > k.bbox[3]) continue;
            if (ptInGeom(lng, lat, k.geom)) return k;
        }
        return null;
    }

    var sources = [
        { layer: layer_Tititk_Warung_10, jenis: 'WARUNG', label: 'Warung', dot: 'warung' },
        { layer: layer_Titik_Alfamart_13, jenis: 'ALFAMART', label: 'Alfamart', dot: 'alfa' },
        { layer: layer_Titik_Indomaret_12, jenis: 'INDOMARET', label: 'Indomaret', dot: 'indo' },
        { layer: layer_Titik_Minimarket_Alternatif_11, jenis: 'MINIMARKET', label: 'Minimarket alt.', dot: 'mini' }
    ];
    var ORDER = { WARUNG: 0, ALFAMART: 1, INDOMARET: 2, MINIMARKET: 3 };
    var index = [];
    sources.forEach(function (s) {
        var order = 0;
        s.layer.eachLayer(function (m) {
            var p = (m.feature && m.feature.properties) || {};
            var nama = p.NAMA || '(tanpa nama)';
            var kec = p.KECAMATAN || '';
            var ll = m.getLatLng();
            var matchKel = findKelForPoint(ll.lng, ll.lat);
            var kelName = matchKel ? matchKel.kel : '';
            if (m.feature && m.feature.properties) m.feature.properties._KELURAHAN = kelName;
            index.push({
                marker: m,
                order: order++,
                jenis: s.jenis,
                label: s.label,
                dot: s.dot,
                kecamatan: kec,
                kelurahan: kelName,
                title: nama,
                text: [nama, kelName, kec, s.label, s.jenis].join(' ').toLowerCase()
            });
        });
    });
    index.sort(function (a, b) {
        if (a.jenis !== b.jenis) return ORDER[a.jenis] - ORDER[b.jenis];
        return a.title.localeCompare(b.title);
    });
    window._zgGerai = index;
    window._zgGeraiForKel = function (nama) { return getGeraiForWil(nama); };

    var kelLayers = {};
    var kelGeraiCache = {};
    var wilSelect = $('wilSelect');
    window._zgSelectKelByName = function (nama) {
        var l = kelLayers[nama];
        if (l && selectedKel !== l) window._onSelectKel(l.feature, l);
    };
    window._zgStopHeroWaves = function () { stopHeroWaves(); };
    var kelByKec = {};
    if (typeof KELURAHAN_LAYERS !== 'undefined') {
        KELURAHAN_LAYERS.forEach(function (grp) {
            grp.eachLayer(function (l) {
                var p = (l.feature && l.feature.properties) || {};
                var kn = p.kel_desa ? String(p.kel_desa) : '';
                var kc = p.kecamata ? String(p.kecamata) : 'Lainnya';
                if (!kn) return;
                kelLayers[kn] = l;
                if (!kelByKec[kc]) kelByKec[kc] = [];
                if (kelByKec[kc].indexOf(kn) === -1) kelByKec[kc].push(kn);
            });
        });
    }
    Object.keys(kelByKec).sort().forEach(function (kc) {
        var grpEl = document.createElement('optgroup');
        grpEl.label = 'Kec. ' + kc;
        kelByKec[kc].sort().forEach(function (kn) {
            var opt = document.createElement('option');
            opt.value = kn;
            opt.textContent = kn;
            grpEl.appendChild(opt);
        });
        wilSelect.appendChild(grpEl);
    });

    function getGeraiForWil(nama) {
        if (!nama) return index;
        if (kelGeraiCache[nama]) return kelGeraiCache[nama];
        var res = index.filter(function (it) {
            return it.kelurahan === nama;
        });
        kelGeraiCache[nama] = res;
        return res;
    }

    /* ============================================================
       HERO LIVE VECTOR MAP PREVIEW (from actual GeoJSON data)
       ============================================================ */
    var heroSvg = $('heroMapSvg');
    var mpHoverLabel = $('mpHoverLabel');
    var defaultHoverText = '52 kelurahan · Kota Banjarmasin';

    function renderMixBar(container, counts) {
        if (!container) return;
        var total = counts.warung + counts.alfa + counts.indo + counts.mini;
        container.innerHTML = '';
        if (!total) return;
        var segs = [
            { val: counts.warung, color: 'var(--cat-warung)' },
            { val: counts.alfa, color: 'var(--cat-alfa)' },
            { val: counts.indo, color: 'var(--cat-indo)' },
            { val: counts.mini, color: 'var(--cat-mini)' }
        ];
        segs.forEach(function (seg) {
            if (!seg.val) return;
            var el = document.createElement('span');
            el.style.width = ((seg.val / total) * 100).toFixed(2) + '%';
            el.style.backgroundColor = seg.color;
            container.appendChild(el);
        });
    }

    function computeTotals() {
        var t = { warung: 0, alfa: 0, indo: 0, mini: 0 };
        index.forEach(function (it) {
            if (it.jenis === 'WARUNG') t.warung++;
            else if (it.jenis === 'ALFAMART') t.alfa++;
            else if (it.jenis === 'INDOMARET') t.indo++;
            else if (it.jenis === 'MINIMARKET') t.mini++;
        });
        return t;
    }

    var totals = computeTotals();
    var modernTotal = totals.alfa + totals.indo + totals.mini;
    if ($('heroTotal')) $('heroTotal').textContent = index.length;
    if ($('stGerai')) $('stGerai').textContent = index.length;
    if ($('stSplitMeta')) $('stSplitMeta').textContent = totals.warung + ' warung · ' + modernTotal + ' ritel modern';
    if ($('pvWarung')) $('pvWarung').textContent = totals.warung;
    if ($('pvAlfa')) $('pvAlfa').textContent = totals.alfa;
    if ($('pvIndo')) $('pvIndo').textContent = totals.indo;
    if ($('pvMini')) $('pvMini').textContent = totals.mini;
    renderMixBar($('heroMixBar'), totals);

    var _heroWaveTimer = 0;
    var _heroWaveBootTimer = 0;
    var _heroWaveRecent = [];
    var _heroWaveStart = null;
    function stopHeroWaves() {
        if (_heroWaveTimer) { clearTimeout(_heroWaveTimer); _heroWaveTimer = 0; }
        if (_heroWaveBootTimer) { clearTimeout(_heroWaveBootTimer); _heroWaveBootTimer = 0; }
    }
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            stopHeroWaves();
        } else if (_heroWaveStart && !window._zgHero3D && !document.body.classList.contains('in-map')) {
            _heroWaveStart();
        }
    });

    function renderHeroPreview() {
        if (!heroSvg || typeof json_Administrasi_Kecamatan_Banjarmasin_5 === 'undefined') return;
        stopHeroWaves();
        var W = 560, H = 420, PAD = 24;
        var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        var cosLat = Math.cos(-3.32 * Math.PI / 180);

        function scanCoords(coords) {
            if (typeof coords[0] === 'number') {
                var x = coords[0] * cosLat;
                var y = coords[1];
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                return;
            }
            for (var i = 0; i < coords.length; i++) scanCoords(coords[i]);
        }
        json_Administrasi_Kecamatan_Banjarmasin_5.features.forEach(function (f) {
            scanCoords(f.geometry.coordinates);
        });

        var spanX = maxX - minX || 1;
        var spanY = maxY - minY || 1;
        var scale = Math.min((W - PAD * 2) / spanX, (H - PAD * 2) / spanY);
        var ox = (W - spanX * scale) / 2;
        var oy = (H - spanY * scale) / 2;

        function proj(lng, lat) {
            return [
                ox + (lng * cosLat - minX) * scale,
                H - (oy + (lat - minY) * scale)
            ];
        }

        /* Step sampling ringan untuk pratinjau SVG hero agar tetap cepat */
        function ringToPath(ring) {
            var d = '';
            var step = ring.length > 200 ? 3 : 1;
            for (var i = 0; i < ring.length; i += step) {
                var pt = proj(ring[i][0], ring[i][1]);
                d += (i === 0 ? 'M' : 'L') + pt[0].toFixed(1) + ',' + pt[1].toFixed(1);
            }
            return d + 'Z';
        }

        function geomToPath(geom) {
            var d = '';
            if (geom.type === 'Polygon') {
                geom.coordinates.forEach(function (r) { d += ringToPath(r); });
            } else if (geom.type === 'MultiPolygon') {
                geom.coordinates.forEach(function (p) {
                    p.forEach(function (r) { d += ringToPath(r); });
                });
            }
            return d;
        }

        var light = isLightTheme();
        var strokeCol = light ? '#e31a1c' : '#f87171';
        var kelStroke = light ? 'rgba(35,35,35,0.45)' : 'rgba(255,255,255,0.22)';
        var dotHalo = light ? '#ffffff' : '#0b111d';
        var ns = 'http://www.w3.org/2000/svg';

        heroSvg.innerHTML = '';

        var gGrid = document.createElementNS(ns, 'g');
        gGrid.setAttribute('stroke', light ? 'rgba(15,23,42,0.06)' : 'rgba(148,163,184,0.08)');
        gGrid.setAttribute('stroke-width', '1');
        for (var gx = 70; gx < W; gx += 70) {
            var lv = document.createElementNS(ns, 'line');
            lv.setAttribute('x1', gx); lv.setAttribute('y1', 0);
            lv.setAttribute('x2', gx); lv.setAttribute('y2', H);
            gGrid.appendChild(lv);
        }
        for (var gy = 70; gy < H; gy += 70) {
            var lh = document.createElementNS(ns, 'line');
            lh.setAttribute('x1', 0); lh.setAttribute('y1', gy);
            lh.setAttribute('x2', W); lh.setAttribute('y2', gy);
            gGrid.appendChild(lh);
        }
        heroSvg.appendChild(gGrid);

        /* Bayangan 3D siluet basemap Kecamatan pada pratinjau landing page */
        var gShadow = document.createElementNS(ns, 'g');
        gShadow.setAttribute('pointer-events', 'none');
        gShadow.setAttribute('transform', 'translate(5, 7)');
        gShadow.style.filter = light
            ? 'blur(3px) drop-shadow(0 4px 10px rgba(15,23,42,0.18))'
            : 'blur(3px) drop-shadow(0 0 10px rgba(45,212,191,0.18)) drop-shadow(0 8px 16px rgba(2,6,23,0.85))';
        json_Administrasi_Kecamatan_Banjarmasin_5.features.forEach(function (f) {
            var sp = document.createElementNS(ns, 'path');
            sp.setAttribute('d', geomToPath(f.geometry));
            sp.setAttribute('fill', light ? 'rgba(51,65,85,0.24)' : 'rgba(6,12,22,0.88)');
            gShadow.appendChild(sp);
        });
        heroSvg.appendChild(gShadow);

        /* Dasar siluet kota agar warna kelurahan alpha 0.42 tampil lembut seperti Peta Tematik */
        var gBase = document.createElementNS(ns, 'g');
        gBase.setAttribute('pointer-events', 'none');
        json_Administrasi_Kecamatan_Banjarmasin_5.features.forEach(function (f) {
            var bp = document.createElementNS(ns, 'path');
            bp.setAttribute('d', geomToPath(f.geometry));
            bp.setAttribute('fill', light ? '#ffffff' : '#152032');
            gBase.appendChild(bp);
        });
        heroSvg.appendChild(gBase);

        /* 52 Kelurahan berwarna eksak Peta Tematik + hover interaktif per kelurahan */
        if (typeof KELURAHAN_DATA !== 'undefined' && typeof KEL_PALETTE !== 'undefined') {
            var gKel = document.createElementNS(ns, 'g');
            KELURAHAN_DATA.forEach(function (fc) {
                if (!fc || !fc.features) return;
                fc.features.forEach(function (f) {
                    var kel = (f.properties && f.properties.kel_desa) ? String(f.properties.kel_desa) : '';
                    var kp = document.createElementNS(ns, 'path');
                    kp.setAttribute('d', geomToPath(f.geometry));
                    kp.setAttribute('class', 'mp-kec');
                    kp.setAttribute('fill', KEL_PALETTE[kel] || '#cbd5e1');
                    kp.setAttribute('fill-opacity', light ? '0.42' : '0.38');
                    kp.setAttribute('stroke', kelStroke);
                    kp.setAttribute('stroke-width', '0.6');
                    kp.addEventListener('mouseenter', function () {
                        if (mpHoverLabel && kel) {
                            var count = getGeraiForWil(kel).length;
                            mpHoverLabel.textContent = 'Kel. ' + kel + ' · ' + count + ' gerai';
                        }
                    });
                    kp.addEventListener('mouseleave', function () {
                        if (mpHoverLabel) mpHoverLabel.textContent = defaultHoverText;
                    });
                    gKel.appendChild(kp);
                });
            });
            heroSvg.appendChild(gKel);
        }

        /* Garis batas kecamatan merah (#e31a1c) non-interaktif */
        var gPoly = document.createElementNS(ns, 'g');
        gPoly.setAttribute('pointer-events', 'none');
        json_Administrasi_Kecamatan_Banjarmasin_5.features.forEach(function (f) {
            var path = document.createElementNS(ns, 'path');
            path.setAttribute('d', geomToPath(f.geometry));
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', strokeCol);
            path.setAttribute('stroke-width', '1.4');
            gPoly.appendChild(path);
        });
        heroSvg.appendChild(gPoly);

        var r500 = 0.0045 * scale;
        var r300 = 0.0027 * scale;
        var gRings = document.createElementNS(ns, 'g');
        gRings.setAttribute('pointer-events', 'none');

        var ringSpecs = [
            { jenis: 'ALFAMART', r: r500, color: light ? '#dc2626' : '#f87171', dash: '', step: 5 },
            { jenis: 'INDOMARET', r: r500, color: light ? '#0284c7' : '#38bdf8', dash: '', step: 5 },
            { jenis: 'MINIMARKET', r: r500, color: light ? '#16a34a' : '#4ade80', dash: '', step: 4 },
            { jenis: 'WARUNG', r: r300, color: light ? '#9a5b25' : '#d98a45', dash: '', step: 6 }
        ];
        ringSpecs.forEach(function (spec) {
            var items = index.filter(function (it) { return it.jenis === spec.jenis; });
            for (var i = 0; i < items.length; i += spec.step) {
                var ll = items[i].marker.getLatLng();
                var pt = proj(ll.lng, ll.lat);
                var c = document.createElementNS(ns, 'circle');
                c.setAttribute('cx', pt[0].toFixed(1));
                c.setAttribute('cy', pt[1].toFixed(1));
                c.setAttribute('r', spec.r.toFixed(1));
                c.setAttribute('fill', spec.color);
                c.setAttribute('fill-opacity', '0.16');
                c.setAttribute('stroke', spec.color);
                c.setAttribute('stroke-opacity', '0.45');
                c.setAttribute('stroke-width', '0.85');
                if (spec.dash) c.setAttribute('stroke-dasharray', spec.dash);
                gRings.appendChild(c);
            }
        });
        heroSvg.appendChild(gRings);

        var gWaves = document.createElementNS(ns, 'g');
        gWaves.setAttribute('class', 'mp-waves');
        gWaves.setAttribute('pointer-events', 'none');
        heroSvg.appendChild(gWaves);

        var gDots = document.createElementNS(ns, 'g');
        gDots.setAttribute('pointer-events', 'none');
        var catColor = {
            WARUNG: light ? '#9a5b25' : '#d98a45',
            ALFAMART: light ? '#dc2626' : '#f87171',
            INDOMARET: light ? '#0284c7' : '#38bdf8',
            MINIMARKET: light ? '#16a34a' : '#4ade80'
        };

        var catRadius = {
            WARUNG: r300,
            ALFAMART: r500,
            INDOMARET: r500,
            MINIMARKET: r500
        };

        var wavePts = [];
        index.forEach(function (it) {
            var ll = it.marker.getLatLng();
            var pt = proj(ll.lng, ll.lat);
            var col = catColor[it.jenis];
            wavePts.push({
                x: pt[0],
                y: pt[1],
                r: catRadius[it.jenis] || r500,
                color: col
            });
            var dot = document.createElementNS(ns, 'circle');
            dot.setAttribute('cx', pt[0].toFixed(1));
            dot.setAttribute('cy', pt[1].toFixed(1));
            dot.setAttribute('r', '3.3');
            dot.setAttribute('fill', col);
            dot.setAttribute('stroke', dotHalo);
            dot.setAttribute('stroke-width', '0.9');
            gDots.appendChild(dot);
        });
        heroSvg.appendChild(gDots);

        function spawnHeroWave(scheduleNext) {
            if (document.hidden || document.body.classList.contains('in-map') || !gWaves.isConnected) {
                if (scheduleNext) _heroWaveTimer = 0;
                return;
            }
            if (!wavePts.length) return;
            var pick = Math.floor(Math.random() * wavePts.length);
            for (var tries = 0; tries < 8 && _heroWaveRecent.indexOf(pick) !== -1; tries++) {
                pick = Math.floor(Math.random() * wavePts.length);
            }
            _heroWaveRecent.push(pick);
            if (_heroWaveRecent.length > 6) _heroWaveRecent.shift();

            var wp = wavePts[pick];
            var wg = document.createElementNS(ns, 'g');
            wg.setAttribute('transform', 'translate(' + wp.x.toFixed(1) + ',' + wp.y.toFixed(1) + ')');

            var ring1 = document.createElementNS(ns, 'circle');
            ring1.setAttribute('cx', '0');
            ring1.setAttribute('cy', '0');
            ring1.setAttribute('r', wp.r.toFixed(1));
            ring1.setAttribute('class', 'mp-wave-ring');
            ring1.setAttribute('fill', wp.color);
            ring1.setAttribute('fill-opacity', '0.18');
            ring1.setAttribute('stroke', wp.color);
            ring1.setAttribute('stroke-opacity', '0.85');
            ring1.setAttribute('stroke-width', '1.35');
            wg.appendChild(ring1);

            var ring2 = document.createElementNS(ns, 'circle');
            ring2.setAttribute('cx', '0');
            ring2.setAttribute('cy', '0');
            ring2.setAttribute('r', wp.r.toFixed(1));
            ring2.setAttribute('class', 'mp-wave-ring is-echo');
            ring2.setAttribute('fill', 'none');
            ring2.setAttribute('stroke', wp.color);
            ring2.setAttribute('stroke-opacity', '0.68');
            ring2.setAttribute('stroke-width', '1');
            wg.appendChild(ring2);

            gWaves.appendChild(wg);
            setTimeout(function () {
                if (wg.parentNode) wg.parentNode.removeChild(wg);
            }, 2350);

            if (scheduleNext) {
                _heroWaveTimer = setTimeout(function () {
                    spawnHeroWave(true);
                }, 650 + Math.random() * 450);
            }
        }

        _heroWaveStart = function () {
            var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            if (reduceMotion || document.hidden || document.body.classList.contains('in-map')) return;
            stopHeroWaves();
            _heroWaveTimer = setTimeout(function () { spawnHeroWave(true); }, 260);
            _heroWaveBootTimer = setTimeout(function () { spawnHeroWave(false); }, 780);
        };
        _heroWaveStart();
    }

    function renderLandingInsights() {
        var kecWrap = $('landKecBars');
        var kelWrap = $('landTopKel');
        if (kecWrap) {
            var kecMap = {};
            index.forEach(function (it) {
                var kc = it.kecamatan || 'Lainnya';
                if (!kecMap[kc]) kecMap[kc] = { name: kc, warung: 0, modern: 0, total: 0 };
                if (it.jenis === 'WARUNG') kecMap[kc].warung++;
                else kecMap[kc].modern++;
                kecMap[kc].total++;
            });
            var kecList = Object.keys(kecMap).map(function (k) { return kecMap[k]; }).sort(function (a, b) {
                return b.total - a.total;
            });
            var maxTotal = kecList.length ? kecList[0].total : 1;
            kecWrap.innerHTML = '';
            kecList.forEach(function (row) {
                var el = document.createElement('div');
                el.className = 'ins-row';
                var wPct = ((row.warung / maxTotal) * 100).toFixed(1);
                var mPct = ((row.modern / maxTotal) * 100).toFixed(1);
                el.innerHTML = '<div class="ins-row-top"><span class="ins-row-name">Kec. ' + row.name + '</span><span class="ins-row-val mono">' + row.warung + ' / ' + row.modern + ' (' + row.total + ')</span></div>' +
                    '<div class="ins-bar" aria-hidden="true"><span class="ins-bar-seg" style="width:' + wPct + '%;background-color:var(--cat-warung)"></span><span class="ins-bar-seg" style="width:' + mPct + '%;background-color:var(--cat-indo)"></span></div>';
                kecWrap.appendChild(el);
            });
        }
        if (kelWrap) {
            var kelMap = {};
            index.forEach(function (it) {
                if (!it.kelurahan) return;
                if (!kelMap[it.kelurahan]) kelMap[it.kelurahan] = { kel: it.kelurahan, kec: it.kecamatan || '', total: 0 };
                kelMap[it.kelurahan].total++;
            });
            var topKel = Object.keys(kelMap).map(function (k) { return kelMap[k]; }).sort(function (a, b) {
                return b.total - a.total;
            }).slice(0, 5);
            kelWrap.innerHTML = '';
            topKel.forEach(function (item, idx) {
                var rowEl = document.createElement('div');
                rowEl.className = 'ins-kel-row';
                var num = '0' + (idx + 1);
                rowEl.innerHTML = '<span class="ins-rank-num mono">' + num + '</span>' +
                    '<span class="ins-kel-info"><span class="ins-kel-name">' + item.kel + '</span><span class="ins-kel-kec">Kec. ' + item.kec + '</span></span>' +
                    '<span class="ins-kel-count mono">' + item.total + ' gerai</span>';
                kelWrap.appendChild(rowEl);
            });
        }
    }

    function paintTheme() {
        var dark = !isLightTheme();
        var ttl = dark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap';
        var mt = document.getElementById('metaThemeColor');
        if (mt) mt.setAttribute('content', dark ? '#0b111d' : '#f6f9fc');
        if (themeBtn) { themeBtn.title = ttl; themeBtn.setAttribute('aria-label', ttl); }
        if (mapThemeBtn) { mapThemeBtn.title = ttl; mapThemeBtn.setAttribute('aria-label', ttl); }
        if (typeof layer_basemap_bjm !== 'undefined') layer_basemap_bjm.setStyle(style_basemap_bjm_0);
        if (typeof layer_basemap_surface !== 'undefined') layer_basemap_surface.setStyle(style_basemap_surface_0);
        kelStyle();
        updateBufferStyles();
        if (!document.body.classList.contains('in-map') && !window._zgHero3D) renderHeroPreview();
    }

    function toggleTheme(ev) {
        var next = isLightTheme() ? 'dark' : 'light';
        var btn = (ev && ev.currentTarget) || themeBtn;
        if (btn) {
            btn.classList.remove('theme-spin');
            void btn.offsetWidth;
            btn.classList.add('theme-spin');
        }
        var applyChange = function () {
            root.setAttribute('data-theme', next);
            try { localStorage.setItem('zg-theme-v3', next); } catch (e) {}
            paintTheme();
        };
        if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            var rect = btn ? btn.getBoundingClientRect() : { left: window.innerWidth - 36, top: 30, width: 0, height: 0 };
            var x = rect.left + rect.width / 2;
            var y = rect.top + rect.height / 2;
            var endR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
            var vt = document.startViewTransition(applyChange);
            vt.ready.then(function () {
                document.documentElement.animate(
                    { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + endR + 'px at ' + x + 'px ' + y + 'px)'] },
                    { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' }
                );
            }).catch(function () {});
        } else {
            root.classList.add('theme-fading');
            applyChange();
            setTimeout(function () { root.classList.remove('theme-fading'); }, 420);
        }
    }

    if (themeBtn) themeBtn.onclick = toggleTheme;
    if (mapThemeBtn) mapThemeBtn.onclick = toggleTheme;

    /* Scroll reveal animation untuk landing overview */
    var landing = $('landing');
    var reveals = landing.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (e) {
                if (e.isIntersecting) {
                    e.target.classList.add('in');
                    io.unobserve(e.target);
                }
            });
        }, { root: landing, threshold: 0.12 });
        reveals.forEach(function (el) { io.observe(el); });
    } else {
        reveals.forEach(function (el) { el.classList.add('in'); });
    }

    /* Transisi sinematik masuk ke peta interaktif */
    var enterVeil = $('enterVeil');
    var enteredMap = false;
    /* `after` dipakai pratinjau 3D untuk langsung menuju wilayah atau gerai tertentu */
    function enterInteractiveMap(after) {
        var next = typeof after === 'function' ? after : null;
        if (enteredMap) return;
        enteredMap = true;
        stopHeroWaves();
        if (enterVeil) {
            enterVeil.classList.remove('run');
            void enterVeil.offsetWidth;
            enterVeil.classList.add('run');
        }
        landing.classList.add('gone');
        setTimeout(function () {
            document.body.classList.add('in-map');
            map.invalidateSize();
            if (!location.hash && !next) {
                if (window.innerWidth > 760 && typeof getDefaultDesktopView === 'function') {
                    var dv = getDefaultDesktopView();
                    map.setMinZoom(Math.max(10, Math.min(dv.zoom - 1.4, 12)));
                    map.setView(dv.center, Math.max(10, dv.zoom - 0.55), { animate: false });
                    setTimeout(function () {
                        map.smoothFlyTo(dv.center, dv.zoom, { duration: 0.72 });
                    }, 60);
                } else {
                    var opts = getDefaultFitOpts();
                    var z = map.getBoundsZoom(DEFAULT_BOUNDS, false, L.point(
                        opts.paddingTopLeft[0] + opts.paddingBottomRight[0],
                        opts.paddingTopLeft[1] + opts.paddingBottomRight[1]
                    ));
                    map.setMinZoom(Math.max(10, z - 0.5));
                    map.setView([-3.324, 114.59], Math.max(10, z - 0.8), { animate: false });
                    setTimeout(function () {
                        opts.duration = 0.72;
                        map.smoothFlyToBounds(DEFAULT_BOUNDS, opts);
                    }, 60);
                }
            }
            updateMapHud();
            if (next) next();
            else if (location.hash && window._zgMaybeEnter3D) setTimeout(window._zgMaybeEnter3D, 900);
        }, 200);
        setTimeout(function () {
            document.body.classList.add('map-ready');
            landing.classList.add('hidden');
            if (enterVeil) enterVeil.classList.remove('run');
        }, 1100);
    }

    window._zgEnterMap = enterInteractiveMap;

    var btnBackHome = $('btnBackHome');
    if (btnBackHome) {
        btnBackHome.onclick = function () {
            enteredMap = false;
            document.body.classList.remove('in-map', 'map-ready');
            landing.classList.remove('hidden', 'gone');
            landing.scrollTop = 0;
            if (!window._zgHero3D) renderHeroPreview();
        };
    }

    var mapCompass = $('mapCompass');
    if (mapCompass) {
        mapCompass.onclick = function () { fitDefaultView(true); };
    }

    landing.querySelectorAll('.enter').forEach(function (btn) {
        btn.onclick = enterInteractiveMap;
    });

    /* Smooth scroll for landing anchor links */
    landing.querySelectorAll('a[href^="#"]').forEach(function (a) {
        a.addEventListener('click', function (ev) {
            var target = document.querySelector(a.getAttribute('href'));
            if (target) {
                ev.preventDefault();
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    });

    /* Legenda collapse toggle */
    var legendBox = $('legendbox');
    var lgToggle = $('lgToggle');
    lgToggle.onclick = function () {
        var collapsed = legendBox.classList.toggle('collapsed');
        lgToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    };
    /* Segmented tab switching + 3-State Mobile Bottom Sheet (PEEK / HALF / TALL) */
    var rpanelEl = $('rpanel');
    var sheetHandle = $('sheetHandle');
    var sheetPeek = $('sheetPeek');
    var sheetPeekInfo = $('sheetPeekInfo');
    var spTitle = $('spTitle'), spSub = $('spSub');
    var spLayerBtn = $('spLayerBtn'), spListBtn = $('spListBtn');

    function getSheetMode() {
        if (window.innerWidth > 760 || !rpanelEl) return 'desktop';
        if (rpanelEl.classList.contains('is-peek')) return 'peek';
        if (rpanelEl.classList.contains('sheet-tall')) return 'tall';
        return 'half';
    }

    function setMobileSheet(mode) {
        if (!rpanelEl) return;
        if (window.innerWidth > 760 || mode === 'desktop') {
            rpanelEl.classList.remove('is-peek', 'sheet-tall');
            document.body.classList.remove('sheet-peek', 'sheet-expanded');
            return;
        }
        document.body.classList.remove('panel-closed');
        if (mode === 'peek') {
            rpanelEl.classList.add('is-peek');
            rpanelEl.classList.remove('sheet-tall');
            document.body.classList.add('sheet-peek');
            document.body.classList.remove('sheet-expanded');
        } else if (mode === 'tall') {
            rpanelEl.classList.remove('is-peek');
            rpanelEl.classList.add('sheet-tall');
            document.body.classList.remove('sheet-peek');
            document.body.classList.add('sheet-expanded');
        } else {
            rpanelEl.classList.remove('is-peek', 'sheet-tall');
            document.body.classList.remove('sheet-peek', 'sheet-expanded');
        }
    }

    if (window.innerWidth <= 760) {
        setMobileSheet('peek');
        legendBox.classList.add('collapsed');
        lgToggle.setAttribute('aria-expanded', 'false');
    }

    var _didDrag = false;
    window._zgSetSheet = setMobileSheet;
    window._zgGetSheet = getSheetMode;
    function attachSheetSwipe(el) {
        if (!el) return;
        var dragY = null;
        el.addEventListener('touchstart', function (e) {
            if (e.touches && e.touches[0]) dragY = e.touches[0].clientY;
        }, { passive: true });
        el.addEventListener('touchend', function (e) {
            if (dragY === null || !e.changedTouches || !e.changedTouches[0]) return;
            var dy = e.changedTouches[0].clientY - dragY;
            dragY = null;
            var cur = getSheetMode();
            if (dy < -28) {
                _didDrag = true;
                setMobileSheet(cur === 'peek' ? 'half' : 'tall');
            } else if (dy > 32) {
                _didDrag = true;
                setMobileSheet(cur === 'tall' ? 'half' : 'peek');
            }
            if (_didDrag) setTimeout(function () { _didDrag = false; }, 350);
        }, { passive: true });
    }
    attachSheetSwipe(sheetHandle);
    attachSheetSwipe(sheetPeek);
    attachSheetSwipe(document.querySelector('#rpanel .dock-top'));

    if (sheetHandle) {
        sheetHandle.onclick = function () {
            if (_didDrag) { _didDrag = false; return; }
            var cur = getSheetMode();
            setMobileSheet(cur === 'peek' ? 'half' : (cur === 'half' ? 'tall' : 'half'));
        };
    }

    var openDockLabel = $('openDock') && $('openDock').querySelector('span');
    function openTab(tabName, keepState) {
        if (!keepState) {
            if (window.innerWidth <= 760) setMobileSheet('half');
            else document.body.classList.remove('panel-closed');
        }
        document.querySelectorAll('#rpanel .segtab').forEach(function (b) {
            var isAct = b.dataset.tab === tabName;
            b.classList.toggle('active', isAct);
            b.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });
        document.querySelectorAll('#rpanel .rview').forEach(function (v) {
            v.classList.toggle('active', v.dataset.view === tabName);
        });
        refresh();
    }
    document.querySelectorAll('#rpanel .segtab').forEach(function (btn) {
        btn.onclick = function () { openTab(btn.dataset.tab); };
    });
    if (sheetPeekInfo) {
        sheetPeekInfo.onclick = function () {
            if (_didDrag) { _didDrag = false; return; }
            openTab('jelajah');
        };
        sheetPeekInfo.onkeydown = function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openTab('jelajah');
            }
        };
    }
    if (spListBtn) {
        spListBtn.onclick = function () {
            if (_didDrag) { _didDrag = false; return; }
            openTab('jelajah');
        };
    }
    if (spLayerBtn) {
        spLayerBtn.onclick = function () {
            if (_didDrag) { _didDrag = false; return; }
            openTab('layer');
        };
    }
    $('btnCollapseDock').onclick = function () {
        if (window.innerWidth <= 760) {
            setMobileSheet('peek');
            return;
        }
        document.body.classList.add('panel-closed');
        refresh();
    };
    $('openDock').onclick = function () {
        document.body.classList.remove('panel-closed');
        refresh();
    };
    var mobileScrim = $('mobileScrim');
    if (mobileScrim) {
        mobileScrim.onclick = function () {
            setMobileSheet('half');
        };
    }

    /* Filter state & sidebar list rendering */
    var filterWil = '', filterJenisSet = new Set(), filterQuery = '';
    var kpList = $('kpList'), kpCount = $('kpCount');
    var rpMixBar = $('rpMixBar'), rpMixWarung = $('rpMixWarung'), rpMixModern = $('rpMixModern');
    var mapActivePill = $('mapActivePill'), mapPillName = $('mapPillName'), mapPillCount = $('mapPillCount');
    var mapPillClear = $('mapPillClear');
    if (mapPillClear) {
        mapPillClear.onclick = function () { resetSelection(true); };
    }

    var hudScaleBar = $('hudScaleBar'), hudScaleLbl = $('hudScaleLbl');
    var hudCoords = $('hudCoords'), hudZoom = $('hudZoom');
    var HUD_STEPS = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
    function updateMapHud(latlng) {
        if (window.innerWidth <= 760) return;
        var c = latlng || map.getCenter();
        if (hudCoords && c) {
            var latStr = Math.abs(c.lat).toFixed(4) + '° ' + (c.lat < 0 ? 'S' : 'N');
            var lngStr = Math.abs(c.lng).toFixed(4) + '° ' + (c.lng >= 0 ? 'E' : 'W');
            hudCoords.textContent = (c.lat < 0 ? '-' : '') + latStr + ', ' + lngStr;
        }
        if (hudZoom) hudZoom.textContent = 'Z ' + map.getZoom().toFixed(1);
        if (hudScaleBar && hudScaleLbl) {
            var size = map.getSize();
            var y = Math.round(size.y / 2);
            var p1 = map.containerPointToLatLng([Math.round(size.x / 2), y]);
            var p2 = map.containerPointToLatLng([Math.round(size.x / 2) + 80, y]);
            var dist = map.distance(p1, p2);
            if (dist > 0 && isFinite(dist)) {
                var nice = HUD_STEPS[0];
                for (var i = 0; i < HUD_STEPS.length; i++) {
                    if (HUD_STEPS[i] <= dist * 1.1) nice = HUD_STEPS[i];
                }
                var px = Math.max(28, Math.min(84, Math.round(80 * (nice / dist))));
                hudScaleBar.style.width = px + 'px';
                hudScaleLbl.textContent = nice >= 1000 ? ((nice / 1000) + ' km') : (nice + ' m');
            }
        }
    }
    map.on('moveend zoomend', function () { updateMapHud(); });
    if (window.innerWidth > 760) {
        var _hudHoverTs = 0;
        map.on('mousemove', function (e) {
            if (map._smoothZooming || map._animatingZoom) return;
            var now = Date.now();
            if (now - _hudHoverTs < 60) return;
            _hudHoverTs = now;
            if (e && e.latlng) updateMapHud(e.latlng);
        });
    }
    window._focusGeraiMarker = function (marker) {
        if (!marker) return;
        var ll = marker.getLatLng();
        var targetZoom = Math.max(map.getZoom(), 16);
        function openFocusedPopup() {
            var pop = marker.getPopup && marker.getPopup();
            if (pop && pop.options) {
                var mobileNow = window.innerWidth <= 760;
                pop.options.autoPanPaddingTopLeft = mobileNow ? L.point(14, 70) : L.point(340, 24);
                pop.options.autoPanPaddingBottomRight = mobileNow ? L.point(14, 86) : L.point(24, 60);
            }
            marker.openPopup();
        }
        if (window.innerWidth <= 760) {
            var mode = getSheetMode();
            if (mode === 'tall') {
                setMobileSheet('half');
                mode = 'half';
            }
            var pt = map.project(ll, targetZoom);
            var targetScreenY;
            if (mode === 'peek') {
                targetScreenY = Math.round(window.innerHeight * 0.58);
            } else {
                var sheetTop = Math.round(window.innerHeight * 0.46);
                targetScreenY = Math.max(280, sheetTop - 20);
            }
            pt.y += Math.round(window.innerHeight / 2 - targetScreenY);
            map.smoothFlyTo(map.unproject(pt, targetZoom), targetZoom, {
                duration: 0.48,
                onEnd: openFocusedPopup
            });
            return;
        }
        var sideOpen = !document.body.classList.contains('panel-closed');
        var dpt = map.project(ll, targetZoom);
        if (sideOpen) dpt.x -= 160;
        map.smoothFlyTo(map.unproject(dpt, targetZoom), targetZoom, {
            duration: 0.48,
            onEnd: openFocusedPopup
        });
    };

    var lastShownItems = [];
    if (kpList) {
        kpList.onclick = function (e) {
            var row = e.target.closest('.kp-item');
            if (!row) return;
            var it = lastShownItems[Number(row.dataset.idx)];
            if (!it) return;
            window._focusGeraiMarker(it.marker);
        };
    }

    function renderGeraiList() {
        var base = getGeraiForWil(filterWil);
        var q = filterQuery.trim().toLowerCase();
        var matched = base.filter(function (it) {
            if (q && it.text.indexOf(q) === -1) return false;
            return true;
        });

        var counts = { warung: 0, alfa: 0, indo: 0, mini: 0 };
        matched.forEach(function (it) {
            if (it.jenis === 'WARUNG') counts.warung++;
            else if (it.jenis === 'ALFAMART') counts.alfa++;
            else if (it.jenis === 'INDOMARET') counts.indo++;
            else if (it.jenis === 'MINIMARKET') counts.mini++;
        });
        $('cntWarung').textContent = counts.warung;
        $('cntAlfa').textContent = counts.alfa;
        $('cntIndo').textContent = counts.indo;
        $('cntMini').textContent = counts.mini;

        var totalMatched = counts.warung + counts.alfa + counts.indo + counts.mini;
        var modCount = counts.alfa + counts.indo + counts.mini;
        var pctWarung = totalMatched ? Math.round((counts.warung / totalMatched) * 100) : 0;
        var pctModern = totalMatched ? (100 - pctWarung) : 0;
        renderMixBar(rpMixBar, counts);
        if (rpMixWarung) rpMixWarung.textContent = 'Warung ' + pctWarung + '%';
        if (rpMixModern) rpMixModern.textContent = 'Ritel modern ' + pctModern + '% (' + modCount + ')';

        var hasJenisFilter = filterJenisSet.size > 0;
        var shown = hasJenisFilter ? matched.filter(function (i) { return filterJenisSet.has(i.jenis); }) : matched;
        var myLoc = window._zgMyLoc || null;
        if (myLoc) {
            shown.forEach(function (i) { i.dist = i.marker.getLatLng().distanceTo(myLoc.latlng); });
            shown = shown.slice().sort(function (a, b) { return a.dist - b.dist; });
        }
        if ($('kpMeta')) $('kpMeta').textContent = myLoc ? 'Gerai terdekat dari lokasimu' : 'Daftar gerai';
        lastShownItems = shown;
        if (kpCount) kpCount.textContent = shown.length;
        if (spTitle) spTitle.textContent = filterWil ? ('Kel. ' + filterWil) : 'Seluruh Banjarmasin';
        if (spSub) {
            spSub.textContent = hasJenisFilter
                ? (shown.length + ' gerai tersaring · ' + totalMatched + ' total')
                : (totalMatched + ' gerai · ' + counts.warung + ' warung, ' + modCount + ' ritel');
        }
        if (mapActivePill) {
            if (filterWil) {
                if (mapPillName) mapPillName.textContent = 'Kel. ' + filterWil;
                if (mapPillCount) mapPillCount.textContent = shown.length + ' gerai';
                mapActivePill.classList.add('show');
            } else {
                mapActivePill.classList.remove('show');
            }
        }
        kpList.innerHTML = '';
        if (!shown.length) {
            kpList.innerHTML = '<div class="kp-empty">Tidak ada gerai yang sesuai</div>';
            return;
        }
        var frag = document.createDocumentFragment();
        shown.forEach(function (it, idx) {
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'kp-item';
            row.dataset.idx = idx;
            if (idx < 12) row.style.animationDelay = (idx * 18) + 'ms';

            var dot = document.createElement('span');
            dot.className = 'cat-dot is-' + it.dot;
            dot.setAttribute('aria-hidden', 'true');

            var body = document.createElement('span');
            body.className = 'kp-body';

            var nameEl = document.createElement('span');
            nameEl.className = 'kp-name';
            nameEl.textContent = it.title;

            var sub = document.createElement('span');
            sub.className = 'kp-sub';
            sub.textContent = it.label + (it.kelurahan ? ' · Kel. ' + it.kelurahan : (it.kecamatan ? ' · Kec. ' + it.kecamatan : ''));

            var goEl = document.createElement('span');
            if (myLoc) {
                goEl.className = 'kp-dist mono';
                goEl.textContent = window._zgFmtDist(it.dist);
            } else {
                goEl.className = 'kp-go';
                goEl.setAttribute('aria-hidden', 'true');
                goEl.textContent = '›';
            }

            body.appendChild(nameEl);
            body.appendChild(sub);
            row.appendChild(dot);
            row.appendChild(body);
            row.appendChild(goEl);
            frag.appendChild(row);
        });
        kpList.appendChild(frag);
    }

    /* Dipakai lokasi.js */
    window._zgRefreshList = renderGeraiList;
    window._zgOpenTab = openTab;
    window._zgKelAt = function (ll) { return findKelForPoint(ll.lng, ll.lat); };
    window._zgClearKel = function () { if (filterWil) resetSelection(false); };
    window._zgFitInsets = getKelFitOpts;
    /* Dipakai map3d.js: satu tingkat di atas gerai, yaitu kelurahan terpilih atau seluruh kota */
    window._zgFitParent = function () {
        if (selectedKel) map.smoothFlyToBounds(selectedKel.getBounds(), getKelFitOpts());
        else fitDefaultView(true);
    };

    var CATEGORY_LAYERS = {
        WARUNG: { point: 'layer_Tititk_Warung_10', buffer: 'layer_Buffer_Warung_300m_6' },
        ALFAMART: { point: 'layer_Titik_Alfamart_13', buffer: 'layer_Buffer_Alfamart_500m_9' },
        INDOMARET: { point: 'layer_Titik_Indomaret_12', buffer: 'layer_Buffer_Indomaret_500m_8' },
        MINIMARKET: { point: 'layer_Titik_Minimarket_Alternatif_11', buffer: 'layer_Buffer_Minimarket_Alternatif_500m_7' }
    };
    var layerUserOn = {};
    var layerCheckboxes = {};
    document.querySelectorAll('#rpanel input[data-layer]').forEach(function (cb) {
        layerUserOn[cb.dataset.layer] = cb.checked;
        layerCheckboxes[cb.dataset.layer] = cb;
    });

    function syncSingleLayer(name, want) {
        var l = window[name];
        var changedToOn = false;
        if (l) {
            if (want && !map.hasLayer(l)) {
                map.addLayer(l);
                changedToOn = true;
            } else if (!want && map.hasLayer(l)) {
                map.removeLayer(l);
            }
        }
        if (layerCheckboxes[name]) layerCheckboxes[name].checked = !!want;
        return changedToOn;
    }

    function syncJenisLayers() {
        var bufferAdded = false;
        var hasFilter = filterJenisSet.size > 0;
        Object.keys(CATEGORY_LAYERS).forEach(function (cat) {
            var pair = CATEGORY_LAYERS[cat];
            var wantPoint, wantBuffer;
            if (hasFilter) {
                var isSelected = filterJenisSet.has(cat);
                wantPoint = isSelected;
                wantBuffer = isSelected;
            } else {
                wantPoint = !!layerUserOn[pair.point];
                wantBuffer = !!layerUserOn[pair.buffer];
            }
            syncSingleLayer(pair.point, wantPoint);
            if (syncSingleLayer(pair.buffer, wantBuffer)) bufferAdded = true;
        });
        if (bufferAdded) updateBufferStyles();

        document.querySelectorAll('.rp-stat-box[data-stat-jenis]').forEach(function (el) {
            var key = el.dataset.statJenis;
            var isSelected = filterJenisSet.has(key);
            el.classList.toggle('is-dim', hasFilter && !isSelected);
            el.classList.toggle('is-active', isSelected);
            el.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        });
    }

    function syncChipUi() {
        var hasFilter = filterJenisSet.size > 0;
        $('jenisChips').querySelectorAll('.rp-chip').forEach(function (b) {
            var j = b.dataset.jenis;
            var isAct = j ? filterJenisSet.has(j) : !hasFilter;
            b.classList.toggle('active', isAct);
            b.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
    }

    function applyFilterJenisChange() {
        syncChipUi();
        renderGeraiList();
        syncJenisLayers();
        if (filterWil) syncGeraiHighlight();
    }

    function clearFilterJenis() {
        filterJenisSet.clear();
        applyFilterJenisChange();
    }

    function toggleFilterJenis(cat) {
        if (!cat) {
            clearFilterJenis();
            return;
        }
        if (filterJenisSet.has(cat)) {
            filterJenisSet.delete(cat);
        } else {
            filterJenisSet.add(cat);
        }
        applyFilterJenisChange();
    }

    var _hadWilFilter = false;
    function syncGeraiHighlight() {
        if (!filterWil && !_hadWilFilter) return;
        _hadWilFilter = !!filterWil;
        var activeSet = null;
        if (filterWil) {
            activeSet = new Set();
            getGeraiForWil(filterWil).forEach(function (it) {
                activeSet.add(it.marker);
            });
        }
        index.forEach(function (it) {
            var m = it.marker;
            var el = m.getElement && m.getElement();
            if (!activeSet) {
                m.setOpacity(1);
                m.setZIndexOffset(0);
                if (el) el.classList.remove('pos-dimmed');
                return;
            }
            var isIn = activeSet.has(m);
            m.setOpacity(isIn ? 1 : 0.14);
            m.setZIndexOffset(isIn ? 600 : -100);
            if (el) el.classList.toggle('pos-dimmed', !isIn);
        });
    }

    function resetSelection(flyBack) {
        if (flyBack) map.closePopup();
        filterWil = '';
        wilSelect.value = '';
        if (openDockLabel) openDockLabel.textContent = 'ZonaGerai';
        if (selectedKel) { selectedKel = null; kelStyle(); }
        renderGeraiList();
        syncJenisLayers();
        syncGeraiHighlight();
        if (flyBack) fitDefaultView(true);
    }

    function getKelFitOpts() {
        if (window.innerWidth <= 760) {
            var mode = getSheetMode();
            if (mode === 'tall') {
                setMobileSheet('half');
                mode = 'half';
            }
            var sheetH = mode === 'peek' ? 92 : Math.round(window.innerHeight * 0.54);
            return {
                paddingTopLeft: [18, 62],
                paddingBottomRight: [18, sheetH + 16],
                maxZoom: 16,
                duration: 0.54
            };
        }
        var sideOpen = !document.body.classList.contains('panel-closed');
        return {
            paddingTopLeft: [sideOpen ? 360 : 68, 60],
            paddingBottomRight: [252, 60],
            maxZoom: 16,
            duration: 0.54
        };
    }

    window._onSelectKel = function (feature, layer) {
        if (selectedKel === layer) {
            resetSelection(true);
            return;
        }
        var nama = (feature && feature.properties && feature.properties.kel_desa) || '';
        selectedKel = layer;
        filterWil = nama;
        wilSelect.value = nama;
        if (openDockLabel) openDockLabel.textContent = 'Kel. ' + nama;
        kelStyle();
        openTab('jelajah', window.innerWidth <= 760);
        renderGeraiList();
        syncJenisLayers();
        syncGeraiHighlight();
        map.smoothFlyToBounds(layer.getBounds(), getKelFitOpts());
    };

    wilSelect.onchange = function () {
        var nama = wilSelect.value;
        if (!nama) { resetSelection(true); return; }
        var l = kelLayers[nama];
        if (l) window._onSelectKel(l.feature, l);
    };
    var sbqEl = $('sbq');
    var sbqClear = $('sbqClear');
    $('btnResetMap').onclick = function () {
        map.closePopup();
        if (sbqEl) sbqEl.value = '';
        if (sbqClear) sbqClear.classList.remove('show');
        filterQuery = '';
        filterJenisSet.clear();
        syncChipUi();
        resetSelection(true);
    };
    map.on('click', function (e) {
        var hitMarker = window._findGeraiMarkerAt ? window._findGeraiMarkerAt(e.layerPoint) : null;
        if (hitMarker) {
            window._focusGeraiMarker(hitMarker);
            return;
        }
        if (selectedKel) resetSelection(false);
    });

    $('jenisChips').querySelectorAll('.rp-chip').forEach(function (ch) {
        ch.onclick = function () { toggleFilterJenis(ch.dataset.jenis); };
    });
    document.querySelectorAll('.rp-stat-box[data-stat-jenis]').forEach(function (box) {
        box.onclick = function () { toggleFilterJenis(box.dataset.statJenis); };
    });

    var _sbqTimer = 0;
    if (sbqEl) {
        sbqEl.addEventListener('input', function () {
            var val = this.value;
            if (sbqClear) sbqClear.classList.toggle('show', !!val);
            clearTimeout(_sbqTimer);
            _sbqTimer = setTimeout(function () {
                filterQuery = val;
                renderGeraiList();
            }, 120);
        });
    }
    if (sbqClear) {
        sbqClear.onclick = function () {
            if (sbqEl) sbqEl.value = '';
            sbqClear.classList.remove('show');
            filterQuery = '';
            renderGeraiList();
            if (sbqEl) sbqEl.focus();
        };
    }

    /* Layer checkboxes di tab Layer */
    function findCategoryByLayer(layerName) {
        var keys = Object.keys(CATEGORY_LAYERS);
        for (var i = 0; i < keys.length; i++) {
            var pair = CATEGORY_LAYERS[keys[i]];
            if (pair.point === layerName || pair.buffer === layerName) return keys[i];
        }
        return '';
    }

    document.querySelectorAll('#rpanel input[data-layer]').forEach(function (cb) {
        cb.onchange = function () {
            var name = cb.dataset.layer;
            var l = window[name];
            layerUserOn[name] = cb.checked;
            if (!l) return;
            var cat = findCategoryByLayer(name);
            if (cb.checked && filterJenisSet.size > 0 && cat && !filterJenisSet.has(cat)) {
                clearFilterJenis();
            }
            if (!cb.checked) {
                map.removeLayer(l);
                kelStyle();
                return;
            }
            map.addLayer(l);
            updateBufferStyles();
            kelStyle();
            if (filterWil) syncGeraiHighlight();
        };
    });

    paintTheme();
    renderLandingInsights();
    renderGeraiList();
    syncChipUi();
    syncJenisLayers();
    updateMapHud();
})();
