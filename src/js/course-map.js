// Interactive course map (Mapbox GL JS) + elevation profile, shared by every event.
// Page markup: <div class="cmap" data-cmap> with a JSON config in <script type="application/json" data-cmap-config>.
// Course data (line, profile, stats) comes from /data/courses/<slug>/<race>.json, made by `npm run courses`.
// Mapbox only loads when the map scrolls into view; the elevation profile works even without it.
(function () {
  'use strict';
  var root = document.querySelector('[data-cmap]');
  if (!root) return;
  var cfg = JSON.parse(root.querySelector('[data-cmap-config]').textContent);
  var $ = function (sel) { return root.querySelector(sel); };
  var mapEl = $('.cmap__map'), profEl = $('.cmap__profile'), statsEl = $('.cmap__stats'), tipEl = $('.cmap__tip');
  var SURFACE = { road: ['Paved', '#2563eb'], trail: ['Trail', '#15803d'], gravel: ['Gravel', '#a16207'], sand: ['Sand', '#d4a72c'], boardwalk: ['Boardwalk', '#7c3aed'] };
  var ICONS = {
    start: '<path d="M6 3v18M6 4h11l-2.5 4L17 12H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    finish: '<path d="M6 3v18M6 4h12v8H6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 4h3v4H6zM12 4h3v4h-3zM9 8h3v4H9zM15 8h3v4h-3z" fill="currentColor"/>',
    aid: '<path d="M7 4h10l-1.5 15a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.6 9h8.8" stroke="currentColor" stroke-width="2"/>',
    turnaround: '<path d="M8 20V9a4 4 0 0 1 8 0v4m-3-3 3 3 3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    restroom: '<text x="12" y="16.5" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" font-family="Arial">WC</text>',
    plunge: '<path d="M3 15q3-3 6 0t6 0 6 0M3 20q3-3 6 0t6 0 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="6" r="2.5" fill="currentColor"/>',
    parking: '<path d="M9 19V5h4.5a4 4 0 0 1 0 8H9" fill="none" stroke="currentColor" stroke-width="2.4"/>',
    water: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" fill="none" stroke="currentColor" stroke-width="2"/>',
    corner: '<path d="M7 20v-7a3 3 0 0 1 3-3h8m-4-4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    view: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/>',
  };
  // points people drive or walk to get a Google Maps directions link
  var DIRECTIONS = { start: 1, finish: 1, parking: 1, plunge: 1, restroom: 1, water: 0, aid: 0 };
  var TYPE_LABEL = { start: 'Start', finish: 'Finish', aid: 'Aid station', turnaround: 'Turnaround', restroom: 'Restrooms', plunge: 'Plunge', parking: 'Parking', water: 'Water', corner: 'Turn', view: 'Viewpoint' };

  // state.base = the race tab; state.race = what's drawn (the race itself, or its Plan B route)
  var state = { base: null, race: null, plan: 'A', data: {}, map: null, mapReady: false, is3d: false, fly: null, markers: [], cursorMi: null };
  var hasPlans = !!root.querySelector('[data-cmap-plan]');
  var defaultPlan = (cfg.finishPlan && cfg.finishPlan.current) || 'A';
  if (hasPlans) state.plan = defaultPlan;
  var btnPrint = $('[data-cmap-print]'), cardEl = $('.cmap__card');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- helpers
  function el(tag, attrs, text) { var e = document.createElement(tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }
  function fmtMi(mi) { return mi.toFixed(2); }
  function fmtFt(ft) { return Math.round(ft).toLocaleString() + ' ft'; }
  function race() { return state.race; }
  function data() { return state.race && state.data[state.race.id]; }
  function pending() { return !!(state.race && state.race.pending); }
  function surfaceAt(mi) {
    var s = (race().surfaces || []).filter(function (x) { return mi >= x.from && mi <= x.to; })[0];
    return s ? s.type : 'road';
  }
  // point on the line at a given mile (interpolated)
  function pointAt(mi) {
    var c = data().coords, lo = 0, hi = c.length - 1;
    if (mi <= c[0][2]) return [c[0][0], c[0][1]];
    if (mi >= c[hi][2]) return [c[hi][0], c[hi][1]];
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (c[mid][2] < mi) lo = mid; else hi = mid; }
    var t = (mi - c[lo][2]) / ((c[hi][2] - c[lo][2]) || 1);
    return [c[lo][0] + (c[hi][0] - c[lo][0]) * t, c[lo][1] + (c[hi][1] - c[lo][1]) * t];
  }
  function elevationAt(mi) {
    var p = data().profile, lo = 0, hi = p.length - 1;
    if (mi <= p[0][0]) return p[0][1];
    if (mi >= p[hi][0]) return p[hi][1];
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (p[mid][0] < mi) lo = mid; else hi = mid; }
    var t = (mi - p[lo][0]) / ((p[hi][0] - p[lo][0]) || 1);
    return p[lo][1] + (p[hi][1] - p[lo][1]) * t;
  }
  function pointMile(pt) {
    if (pt.mile != null) return pt.mile;
    if (pt.at === 'finish') return data().distanceMi;
    if (pt.at === 'start') return 0;
    return null;
  }
  function pointLngLat(pt) {
    if (pt.lng != null && pt.lat != null) return [pt.lng, pt.lat];
    var mi = pointMile(pt);
    return mi == null ? null : pointAt(mi);
  }
  function bearing(a, b) {
    var r = Math.PI / 180, y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
    var x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }

  // ---------------------------------------------------------------- race tabs + loading
  var tabs = root.querySelectorAll('[data-cmap-race]');
  Array.prototype.forEach.call(tabs, function (b) { b.addEventListener('click', function () { selectRace(b.dataset.cmapRace, true); }); });

  // Plan B of a race, shaped like a race entry (pending = no route mapped yet)
  function planEntry(base, plan) {
    if (plan !== 'B' || !base.planB) return base;
    var b = base.planB;
    return { id: b.id, name: base.name + ' (Plan B)', dataUrl: b.dataUrl, gpx: b.gpx, surfaces: b.surfaces || [], points: b.points || [], start: base.start, pending: !b.dataUrl, plan: 'B', hash: b.hash, sheetUrl: b.sheetUrl };
  }
  var planBtns = root.querySelectorAll('[data-cmap-plan]');
  Array.prototype.forEach.call(planBtns, function (b) { b.addEventListener('click', function () { state.plan = b.dataset.cmapPlan; selectRace(state.base.id, true); }); });
  function showPlan() {
    var plan = state.race.plan || 'A';
    Array.prototype.forEach.call(planBtns, function (b) {
      var p = b.dataset.cmapPlan; b.setAttribute('aria-pressed', String(p === plan)); b.classList.toggle('is-on', p === plan);
      b.disabled = p === 'B' && !state.base.planB;
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-cmap-plan-note]'), function (n) { n.hidden = n.dataset.cmapPlanNote !== plan; });
    // the race details below show the same plan
    var view = document.querySelector('[data-plan-view]'); if (view) view.setAttribute('data-plan-view', state.plan);
  }
  // "See Plan B" in the race details: switch the map too, and keep that race where it is on the screen
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-plan-set]'); if (!b) return;
    var art = b.closest('article'), top = art.getBoundingClientRect().top;
    state.plan = b.dataset.planSet; selectRace(b.dataset.race, true);
    window.scrollBy({ top: art.getBoundingClientRect().top - top, behavior: 'instant' });
    var other = art.querySelector('[data-plan-only="' + state.plan + '"] [data-plan-set]'); if (other) other.focus({ preventScroll: true });
  });

  // Every race and plan has its own link: #map-10k-plana, #map-10k-planb (#map-10k follows the race-day plan)
  function hashOf(r) { return r.hash || '#map-' + r.id; }
  // id: a race id, or "<race>-plana" / "<race>-planb" for exactly that plan
  function selectRace(id, push) {
    var m = hasPlans && /^(.+)-plan([ab])$/.exec(id || '');
    if (m) { id = m[1]; state.plan = m[2].toUpperCase(); }
    var base = cfg.races.filter(function (x) { return x.id === id; })[0] || cfg.races[0];
    var r = planEntry(base, state.plan);
    stopFlyover();
    state.base = base; state.race = r;
    Array.prototype.forEach.call(tabs, function (b) { var on = b.dataset.cmapRace === base.id; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', String(on)); });
    if (hasPlans) showPlan();
    if (push && history.replaceState) history.replaceState(null, '', hashOf(r));
    closeCard();
    if (btnPrint) { btnPrint.hidden = !r.sheetUrl; if (r.sheetUrl) btnPrint.href = r.sheetUrl; }
    root.classList.toggle('is-pending', !!r.pending);
    var pend = $('.cmap__pending'); if (pend) pend.hidden = !r.pending;
    if (r.pending) {
      root.classList.remove('is-loading');
      statsEl.textContent = ''; profEl.textContent = ''; tipEl.hidden = true; state.cursorMi = null;
      renderLegend();
      if (state.mapReady) redraw(true);
      return Promise.resolve();
    }
    root.classList.add('is-loading');
    var have = state.data[r.id] ? Promise.resolve(state.data[r.id]) : fetch(r.dataUrl).then(function (res) { return res.json(); }).then(function (d) { state.data[r.id] = d; return d; });
    return have.then(function () {
      if (state.race !== r) return;
      root.classList.remove('is-loading');
      renderStats(); renderProfile(); renderLegend();
      if (state.mapReady) drawRoute(true);
    }).catch(function () { root.classList.remove('is-loading'); statsEl.textContent = 'Course data could not load.'; });
  }
  function redraw(fit) { if (pending()) drawPending(fit); else if (data()) drawRoute(fit); }

  // ---------------------------------------------------------------- stats + legend
  function renderStats() {
    var d = data();
    var items = [['Distance', fmtMi(d.distanceMi) + ' mi'], ['Elevation gain', fmtFt(d.gainFt)], ['Elevation loss', fmtFt(d.lossFt)], ['High point', fmtFt(d.maxFt)], ['Steepest', d.maxGradePct + '%']];
    statsEl.textContent = '';
    items.forEach(function (it) { var div = el('div', { class: 'cmap__stat' }); div.append(el('span', null, it[0]), el('strong', null, it[1])); statsEl.append(div); });
  }
  function renderLegend() {
    var lg = $('.cmap__legend'); lg.textContent = '';
    var types = {}; (race().surfaces || []).forEach(function (s) { types[s.type] = true; });
    if (!Object.keys(types).length && !pending()) types.road = true;
    Object.keys(types).forEach(function (t) { var s = SURFACE[t] || [t, '#555']; var i = el('span', { class: 'cmap__key' }); var sw = el('i'); sw.style.background = s[1]; i.append(sw, document.createTextNode(s[0])); lg.append(i); });
    var seen = {};
    (race().points || []).forEach(function (p) { if (seen[p.type] || !ICONS[p.type]) return; seen[p.type] = true; var i = el('span', { class: 'cmap__key' }); i.append(iconEl(p.type, true), document.createTextNode(TYPE_LABEL[p.type] || p.type)); lg.append(i); });
  }
  function iconEl(type, small) {
    var span = el('span', { class: 'cmap__icon cmap__icon--' + type + (small ? ' is-small' : '') });
    span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[type] || ICONS.view) + '</svg>';
    return span;
  }

  // ---------------------------------------------------------------- elevation profile (SVG)
  var prof = { w: 0, h: 0, pad: { l: 46, r: 12, t: 12, b: 26 }, x: null, y: null };
  function renderProfile() {
    var d = data(), p = d.profile;
    var w = profEl.clientWidth || 600, h = profEl.clientHeight || 170;
    prof.w = w; prof.h = h;
    var pl = prof.pad.l, pr = prof.pad.r, pt = prof.pad.t, pb = prof.pad.b;
    var minE = Math.min.apply(null, p.map(function (q) { return q[1]; })), maxE = Math.max.apply(null, p.map(function (q) { return q[1]; }));
    var span = Math.max(60, maxE - minE), lo = Math.max(0, Math.floor((minE - span * 0.15) / 10) * 10), hi = Math.ceil((maxE + span * 0.15) / 10) * 10;
    prof.x = function (mi) { return pl + (mi / d.distanceMi) * (w - pl - pr); };
    prof.y = function (ft) { return pt + (1 - (ft - lo) / (hi - lo)) * (h - pt - pb); };
    prof.mi = function (px) { return Math.max(0, Math.min(d.distanceMi, (px - pl) / (w - pl - pr) * d.distanceMi)); };
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('width', w); svg.setAttribute('height', h);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Elevation profile: ' + fmtMi(d.distanceMi) + ' miles, ' + d.gainFt + ' feet of climbing, from ' + d.minFt + ' to ' + d.maxFt + ' feet.');
    function add(tag, attrs, parent) { var n = document.createElementNS(NS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); (parent || svg).appendChild(n); return n; }
    // grid + y labels
    var stepFt = [10, 20, 25, 50, 100, 200, 250, 500].filter(function (s) { return (hi - lo) / s <= 5; })[0] || 1000;
    for (var f = Math.ceil(lo / stepFt) * stepFt; f <= hi; f += stepFt) {
      add('line', { x1: pl, x2: w - pr, y1: prof.y(f), y2: prof.y(f), class: 'grid' });
      add('text', { x: pl - 6, y: prof.y(f) + 4, 'text-anchor': 'end', class: 'lbl' }).textContent = f + "'";
    }
    // x labels (miles)
    var stepMi = d.distanceMi > 20 ? 5 : d.distanceMi > 8 ? 2 : 1;
    for (var m = 0; m <= d.distanceMi + 0.001; m += stepMi) add('text', { x: prof.x(m), y: h - 8, 'text-anchor': 'middle', class: 'lbl' }).textContent = m === 0 ? '0 mi' : String(m);
    // area, coloured by surface
    var segs = (race().surfaces && race().surfaces.length) ? race().surfaces : [{ from: 0, to: d.distanceMi, type: 'road' }];
    segs.forEach(function (s, i) {
      var pts = p.filter(function (q) { return q[0] >= s.from && q[0] <= s.to; });
      if (pts.length < 2) return;
      var dd = 'M' + prof.x(pts[0][0]) + ',' + prof.y(lo) + pts.map(function (q) { return 'L' + prof.x(q[0]).toFixed(1) + ',' + prof.y(q[1]).toFixed(1); }).join('') + 'L' + prof.x(pts[pts.length - 1][0]) + ',' + prof.y(lo) + 'Z';
      add('path', { d: dd, fill: (SURFACE[s.type] || SURFACE.road)[1], 'fill-opacity': '.22' });
    });
    add('path', { d: 'M' + p.map(function (q) { return prof.x(q[0]).toFixed(1) + ',' + prof.y(q[1]).toFixed(1); }).join('L'), class: 'line' });
    // points of interest
    (race().points || []).forEach(function (pt) {
      var mi = pointMile(pt); if (mi == null || pt.plan === 'B') return;
      add('line', { x1: prof.x(mi), x2: prof.x(mi), y1: prof.y(elevationAt(mi)), y2: prof.y(lo), class: 'poi' });
      var c = add('circle', { cx: prof.x(mi), cy: prof.y(elevationAt(mi)), r: 4, class: 'poi-dot poi-' + pt.type });
      add('title', {}, c).textContent = (pt.name || TYPE_LABEL[pt.type]) + ' · mile ' + fmtMi(mi);
    });
    // cursor
    var cur = add('g', { class: 'cursor', visibility: 'hidden' });
    add('line', { y1: pt, y2: h - pb }, cur); add('circle', { r: 5 }, cur);
    prof.cursor = cur;
    profEl.textContent = ''; profEl.appendChild(svg);
    if (state.cursorMi != null) setCursor(state.cursorMi, 'profile');
  }
  function setCursor(mi, from) {
    state.cursorMi = mi;
    if (mi == null) { if (prof.cursor) prof.cursor.setAttribute('visibility', 'hidden'); tipEl.hidden = true; setMapCursor(null); return; }
    var e = elevationAt(mi), x = prof.x(mi), y = prof.y(e);
    prof.cursor.setAttribute('visibility', 'visible');
    prof.cursor.querySelector('line').setAttribute('x1', x); prof.cursor.querySelector('line').setAttribute('x2', x);
    prof.cursor.querySelector('circle').setAttribute('cx', x); prof.cursor.querySelector('circle').setAttribute('cy', y);
    tipEl.hidden = false;
    tipEl.textContent = 'Mile ' + fmtMi(mi) + ' · ' + fmtFt(e) + ' · ' + (SURFACE[surfaceAt(mi)] || SURFACE.road)[0];
    tipEl.style.left = Math.min(prof.w - tipEl.offsetWidth - 4, Math.max(4, x - tipEl.offsetWidth / 2)) + 'px';
    if (from !== 'map') setMapCursor(mi);
  }
  profEl.addEventListener('pointermove', function (e) { if (!state.race || !state.data[state.race.id]) return; var r = profEl.getBoundingClientRect(); setCursor(prof.mi(e.clientX - r.left), 'profile'); });
  profEl.addEventListener('pointerleave', function () { if (!state.fly) setCursor(null); });
  profEl.addEventListener('click', function (e) {
    if (!state.mapReady) return; var r = profEl.getBoundingClientRect(); var mi = prof.mi(e.clientX - r.left);
    state.map.easeTo({ center: pointAt(mi), zoom: Math.max(state.map.getZoom(), 15), duration: reduceMotion ? 0 : 700 });
  });
  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { if (state.race && state.data[state.race.id]) renderProfile(); }, 150); });

  // ---------------------------------------------------------------- Mapbox
  function loadMapbox() {
    if (!cfg.token) { mapEl.classList.add('is-fallback'); return Promise.reject(new Error('no token')); }
    if (window.mapboxgl) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var css = el('link', { rel: 'stylesheet', href: 'https://api.mapbox.com/mapbox-gl-js/v' + cfg.version + '/mapbox-gl.css' });
      document.head.appendChild(css);
      var s = el('script', { src: 'https://api.mapbox.com/mapbox-gl-js/v' + cfg.version + '/mapbox-gl.js' });
      s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
    });
  }
  function initMap() {
    mapEl.classList.add('is-starting');
    loadMapbox().then(function () {
      window.mapboxgl.accessToken = cfg.token;
      var map = state.map = new window.mapboxgl.Map({ container: mapEl.querySelector('.cmap__canvas'), style: cfg.style, center: data() ? pointAt(0) : [-124.06, 44.6], zoom: 13, pitch: 0, cooperativeGestures: !root.classList.contains('is-full'), attributionControl: true });
      map.on('click', function () { closeCard(); });
      map.addControl(new window.mapboxgl.NavigationControl({ visualizePitch: true }), 'top-right');
      var geo = new window.mapboxgl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true });
      map.addControl(geo, 'top-right');
      geo.on('geolocate', function (e) { whereAmI([e.coords.longitude, e.coords.latitude]); });
      map.addControl(new window.mapboxgl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
      // Route layers are added on every style load: the first one, and again after switching Outdoors <-> Satellite
      map.on('style.load', function () {
        if (!state.satellite) applyArdorStyle(map);
        map.addSource('dem', { type: 'raster-dem', url: 'mapbox://mapbox.mapbox-terrain-dem-v1', tileSize: 512, maxzoom: 14 });
        map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addSource('miles', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addSource('cursor', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 11] } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 16, 7] } });
        map.addLayer({ id: 'route-arrows', type: 'symbol', source: 'route', layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'text-field': '›', 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 14, 16, 22], 'text-keep-upright': false, 'text-allow-overlap': true, 'text-offset': [0, -0.1] }, paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,.25)', 'text-halo-width': 0.5 } });
        map.addLayer({ id: 'mile-dots', type: 'circle', source: 'miles', paint: { 'circle-radius': 9, 'circle-color': '#001a33', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
        map.addLayer({ id: 'mile-labels', type: 'symbol', source: 'miles', layout: { 'text-field': ['get', 'mile'], 'text-size': 11, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true }, paint: { 'text-color': '#ffffff' } });
        map.addLayer({ id: 'cursor', type: 'circle', source: 'cursor', paint: { 'circle-radius': 8, 'circle-color': cfg.cursorColor || '#F8B400', 'circle-stroke-color': '#001a33', 'circle-stroke-width': 3 } });
        if (state.is3d) map.setTerrain({ source: 'dem', exaggeration: 1.5 });
        if (state.mapReady) { redraw(false); if (data() && state.cursorMi != null) setMapCursor(state.cursorMi); }
      });
      map.on('load', function () {
        state.mapReady = true;
        mapEl.classList.remove('is-starting');
        redraw(true);
        map.on('mousemove', 'route-line', function (e) { if (state.fly) return; setCursor(nearestMile(e.lngLat), 'map'); map.getCanvas().style.cursor = 'crosshair'; });
        map.on('mouseleave', 'route-line', function () { if (state.fly) return; map.getCanvas().style.cursor = ''; setCursor(null); });
        ['mousedown', 'touchstart', 'wheel'].forEach(function (t) { map.on(t, function (e) { if (state.fly && e.originalEvent && e.originalEvent.isTrusted) stopFlyover(); }); });
      });
    }).catch(function () { mapEl.classList.remove('is-starting'); mapEl.classList.add('is-fallback'); });
  }
  function drawRoute(fit) {
    var map = state.map, d = data(), c = d.coords;
    var segs = (race().surfaces && race().surfaces.length) ? race().surfaces : [{ from: 0, to: d.distanceMi, type: 'road' }];
    var features = segs.map(function (s) {
      var line = c.filter(function (q) { return q[2] >= s.from && q[2] <= s.to; }).map(function (q) { return [q[0], q[1]]; });
      line.unshift(pointAt(s.from)); line.push(pointAt(Math.min(s.to, d.distanceMi)));
      return { type: 'Feature', properties: { surface: s.type, color: (SURFACE[s.type] || SURFACE.road)[1] }, geometry: { type: 'LineString', coordinates: line } };
    });
    map.getSource('route').setData({ type: 'FeatureCollection', features: features });
    var miles = [];
    for (var m = 1; m < d.distanceMi; m++) miles.push({ type: 'Feature', properties: { mile: String(m) }, geometry: { type: 'Point', coordinates: pointAt(m) } });
    map.getSource('miles').setData({ type: 'FeatureCollection', features: miles });
    // points of interest as HTML markers (icons + popups)
    state.markers.forEach(function (mk) { mk.remove(); }); state.markers = [];
    // pins drawn later sit on top: where they crowd together, the start and finish cover parking and restrooms
    var rank = { parking: 0, restroom: 0, view: 0, finish: 2, start: 3 }, over = function (pt) { return rank[pt.type] == null ? 1 : rank[pt.type]; };
    (race().points || []).slice().sort(function (a, b) { return over(a) - over(b); }).forEach(function (pt) {
      var ll = pointLngLat(pt); if (!ll) return;
      state.markers.push(addMarker(pt, ll));
    });
    if (fit) {
      var b = new window.mapboxgl.LngLatBounds();
      c.forEach(function (q) { b.extend([q[0], q[1]]); });
      (race().points || []).forEach(function (pt) { var ll = pointLngLat(pt); if (ll) b.extend(ll); });
      map.fitBounds(b, { padding: { top: 50, bottom: 66, left: 44, right: 60 }, duration: reduceMotion ? 0 : 800, pitch: state.is3d ? 55 : 0, maxZoom: 16 });
    }
  }
  // Plan B with no route yet: just the pins that have their own position (finish, plunge)
  function drawPending(fit) {
    var map = state.map, empty = { type: 'FeatureCollection', features: [] };
    map.getSource('route').setData(empty); map.getSource('miles').setData(empty); map.getSource('cursor').setData(empty);
    state.markers.forEach(function (mk) { mk.remove(); }); state.markers = [];
    var pins = (race().points || []).filter(function (pt) { return pt.lng != null && pt.lat != null; });
    pins.forEach(function (pt) { state.markers.push(addMarker(pt, [pt.lng, pt.lat])); });
    if (!fit || !pins.length) return;
    var b = new window.mapboxgl.LngLatBounds(); pins.forEach(function (pt) { b.extend([pt.lng, pt.lat]); });
    map.fitBounds(b, { padding: 80, duration: reduceMotion ? 0 : 800, pitch: state.is3d ? 55 : 0, maxZoom: 15 });
  }
  function addMarker(pt, ll) {
    var plan = cfg.finishPlan && cfg.finishPlan.current;
    var node = iconEl(pt.type);
    if (pt.plan) node.classList.add(plan && plan !== pt.plan ? 'is-inactive' : 'is-plan');
    if (pt.photo) node.classList.add('has-photo'); // small camera badge
    node.setAttribute('aria-label', (pt.name || TYPE_LABEL[pt.type]) + (pt.photo ? ' (photo)' : ''));
    node.setAttribute('role', 'button'); node.setAttribute('tabindex', '0');
    node.addEventListener('click', function (e) { e.stopPropagation(); openCard(pt, ll, node); });
    node.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(pt, ll, node); } });
    return new window.mapboxgl.Marker({ element: node }).setLngLat(ll).addTo(state.map);
  }

  // ---------------------------------------------------------------- point card (photo, note, directions)
  var cardNode = null;
  function openCard(pt, ll, node) {
    if (!cardEl) return;
    stopFlyover(); closeCard();
    cardNode = node; node.classList.add('is-open');
    var name = pt.name || TYPE_LABEL[pt.type], mi = data() ? pointMile(pt) : null;
    var close = el('button', { type: 'button', class: 'cmap__card-close', 'aria-label': 'Close' }, '×');
    close.addEventListener('click', function () { closeCard(); node.focus({ preventScroll: true }); });
    cardEl.textContent = '';
    if (pt.photo) { var img = el('img', { src: pt.photo, alt: pt.photoAlt || name, class: 'cmap__card-photo' }); var big = el('a', { href: pt.photo, target: '_blank', rel: 'noopener', title: 'See the whole photo' }); img.addEventListener('error', function () { big.remove(); }); big.append(img); cardEl.append(big); }
    var body = el('div', { class: 'cmap__card-body' }), head = el('p', { class: 'cmap__card-title' });
    head.append(iconEl(pt.type, true), el('strong', null, name)); body.append(head);
    if (mi != null && pt.plan !== 'B') body.append(el('p', { class: 'cmap__card-mile' }, 'Mile ' + fmtMi(mi) + (state.race.name ? ' · ' + state.race.name : '')));
    if (pt.note) body.append(el('p', null, pt.note));
    if (DIRECTIONS[pt.type]) body.append(el('a', { class: 'cmap__dir', href: 'https://www.google.com/maps/dir/?api=1&destination=' + ll[1].toFixed(6) + ',' + ll[0].toFixed(6), target: '_blank', rel: 'noopener' }, 'Directions (Google Maps)'));
    cardEl.append(close, body); cardEl.hidden = false;
    cardEl.setAttribute('aria-label', name);
    if (mi != null && pt.plan !== 'B') setCursor(mi, 'card');
    // keep the pin clear of the card, which covers the bottom of the map on phones
    state.map.easeTo({ center: ll, offset: [0, mapEl.clientWidth < 576 ? -cardEl.offsetHeight / 2 : 0], duration: reduceMotion ? 0 : 500 });
  }
  function closeCard() {
    if (cardNode) { cardNode.classList.remove('is-open'); cardNode = null; }
    if (cardEl) { cardEl.hidden = true; cardEl.textContent = ''; }
  }
  function nearestMile(lngLat) {
    var c = data().coords, best = 0, bd = Infinity, k = Math.cos(lngLat.lat * Math.PI / 180);
    for (var i = 0; i < c.length; i++) { var dx = (c[i][0] - lngLat.lng) * k, dy = c[i][1] - lngLat.lat, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = i; } }
    return c[best][2];
  }
  function setMapCursor(mi) {
    if (!state.mapReady) return;
    state.map.getSource('cursor').setData({ type: 'FeatureCollection', features: mi == null ? [] : [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: pointAt(mi) } }] });
  }
  function whereAmI(ll) {
    var out = $('.cmap__where'); if (!out || !data()) return;
    var mi = nearestMile({ lng: ll[0], lat: ll[1] }), p = pointAt(mi);
    var k = Math.cos(ll[1] * Math.PI / 180), metres = Math.sqrt(Math.pow((p[0] - ll[0]) * k, 2) + Math.pow(p[1] - ll[1], 2)) * 111320;
    out.hidden = false;
    out.textContent = metres < 120 ? 'You are at about mile ' + fmtMi(mi) + ' of the ' + race().name + '. ' + fmtMi(data().distanceMi - mi) + ' miles to go.' : 'You are about ' + (metres / 1609.344).toFixed(1) + ' miles from the ' + race().name + ' course.';
    setCursor(mi, 'profile');
  }

  // ---------------------------------------------------------------- Ardor map style
  // Brand colours painted over Mapbox Outdoors (kept in code, so no Mapbox Studio account is needed).
  // Each rule: layer id pattern -> paint properties. Layers that don't exist are skipped.
  var NAVY = '#003366', SAND = '#F3EFE6', WATER = '#9EC4DB', GOLD = '#F2C14E', GOLD_CASE = '#C99A2E';
  var ARDOR_STYLE = [
    [/^land$/, { 'background-color': SAND }],
    [/^landcover$/, { 'fill-color': ['match', ['get', 'class'], 'wood', 'rgba(150,185,130,0.8)', 'scrub', 'rgba(170,200,150,0.6)', 'grass', 'rgba(185,210,165,0.6)', 'crop', 'rgba(215,215,170,0.6)', 'snow', '#FFFFFF', 'rgba(175,205,155,0.7)'] }],
    [/^national-park$/, { 'fill-color': '#C7DBB5' }],
    [/^national-park_tint-band$/, { 'line-color': '#B2CC9C' }],
    [/^landuse$/, { 'fill-opacity': 0.55 }],
    [/^(water|water-shadow)$/, { 'fill-color': WATER }],
    [/^water-depth$/, { 'fill-opacity': 0.25 }],
    [/^(waterway|waterway-shadow)$/, { 'line-color': WATER }],
    [/^wetland$/, { 'fill-color': '#CBDACB' }],
    [/^hillshade$/, { 'fill-color': ['interpolate', ['linear'], ['zoom'], 14, ['match', ['get', 'class'], 'shadow', 'rgba(20,45,70,0.09)', 'rgba(255,255,255,0.14)'], 16, ['match', ['get', 'class'], 'shadow', 'rgba(20,45,70,0)', 'rgba(255,255,255,0)']] }],
    [/^contour-line$/, { 'line-color': '#B8A98A', 'line-opacity': 0.45 }],
    [/^(building|building-underground)$/, { 'fill-color': '#E2DCCF', 'fill-outline-color': '#D2CBBC' }],
    [/^(road|bridge|tunnel)-(minor|street|street-low|minor-link|pedestrian|construction)$/, { 'line-color': '#FFFFFF' }],
    [/^(road|bridge|tunnel)-(minor|street|minor-link|pedestrian)-case$/, { 'line-color': '#DCD4C3' }],
    [/^(road|bridge|tunnel)-(secondary-tertiary|primary|major-link)(-2)?$/, { 'line-color': '#FFF4D6' }],
    [/^(road|bridge|tunnel)-(secondary-tertiary|primary|major-link)(-2)?-case$/, { 'line-color': '#D9CCAA' }],
    [/^(road|bridge|tunnel)-motorway-trunk(-2)?$/, { 'line-color': GOLD }],
    [/^(road|bridge|tunnel)-motorway-trunk(-2)?-case$/, { 'line-color': GOLD_CASE }],
    [/^(road|bridge|tunnel)-path(-trail|-cycleway-piste)?$|^(road|bridge|tunnel)-steps$/, { 'line-color': '#8A6A3E' }],
    [/^(road|bridge|tunnel)-(path|steps)-bg$/, { 'line-color': '#F3EFE6', 'line-opacity': 0.8 }],
    [/^(settlement|state|country).*-label$/, { 'text-color': NAVY, 'text-halo-color': '#FFFFFF' }],
    [/^(road|path-pedestrian)-label$/, { 'text-color': '#33475B', 'text-halo-color': '#FFFFFF' }],
    [/^(water|waterway)-(line|point)?-?label$|^waterway-label$/, { 'text-color': '#2A5C80', 'text-halo-color': 'rgba(255,255,255,.7)' }],
    [/^natural-(line|point)-label$/, { 'text-color': '#4E5D3A', 'text-halo-color': '#FFFFFF' }],
    [/^poi-label$/, { 'text-color': '#3B5168', 'icon-opacity': 0.75 }],
    [/^contour-label$/, { 'text-color': '#8F8168' }],
  ];
  var ARDOR_HIDE = /^(transit-label|road-oneway-arrow-.*|tunnel-oneway-arrow-.*|bridge-oneway-arrow-.*|building-number-label|block-number-label)$/;
  function applyArdorStyle(map) {
    if (cfg.brandStyle === false) return;
    (map.getStyle().layers || []).forEach(function (layer) {
      if (/^(route|mile|cursor)/.test(layer.id)) return;
      if (ARDOR_HIDE.test(layer.id)) { map.setLayoutProperty(layer.id, 'visibility', 'none'); return; }
      ARDOR_STYLE.forEach(function (rule) {
        if (!rule[0].test(layer.id)) return;
        Object.keys(rule[1]).forEach(function (prop) {
          if (prop.split('-')[0] !== layer.type && !(layer.type === 'symbol' && /^(text|icon)-/.test(prop))) return;
          try { map.setPaintProperty(layer.id, prop, rule[1][prop]); } catch (e) { /* property not valid for this layer */ }
        });
      });
    });
  }

  // ---------------------------------------------------------------- Outdoors / Satellite
  var SATELLITE = 'mapbox://styles/mapbox/satellite-streets-v12';
  var btnSat = $('[data-cmap-sat]');
  if (btnSat) btnSat.addEventListener('click', function () {
    if (!state.mapReady) return;
    state.satellite = !state.satellite;
    btnSat.setAttribute('aria-pressed', String(state.satellite));
    btnSat.textContent = state.satellite ? 'Map view' : 'Satellite';
    state.map.setStyle(state.satellite ? SATELLITE : cfg.style);
  });

  // ---------------------------------------------------------------- 2D / 3D
  var btn3d = $('[data-cmap-3d]');
  if (btn3d) btn3d.addEventListener('click', function () { set3d(!state.is3d); });
  function set3d(on) {
    if (!state.mapReady) return;
    state.is3d = on;
    if (btn3d) { btn3d.setAttribute('aria-pressed', String(on)); btn3d.textContent = on ? '2D view' : '3D terrain'; }
    state.map.setTerrain(on ? { source: 'dem', exaggeration: 1.5 } : null);
    state.map.easeTo({ pitch: on ? 60 : 0, bearing: on ? state.map.getBearing() : 0, duration: reduceMotion ? 0 : 900 });
  }

  // ---------------------------------------------------------------- flyover
  var btnFly = $('[data-cmap-fly]');
  if (btnFly) btnFly.addEventListener('click', function () { if (state.fly) stopFlyover(); else startFlyover(); });
  function startFlyover() {
    if (!state.mapReady || !data()) return;
    set3d(true);
    var d = data(), total = d.distanceMi, duration = Math.min(110, Math.max(30, total * 7)) * 1000;
    var startMi = state.cursorMi != null && state.cursorMi < total - 0.2 ? state.cursorMi : 0;
    var t0 = null, smooth = null;
    state.fly = { raf: 0 };
    btnFly.textContent = 'Stop flyover'; btnFly.setAttribute('aria-pressed', 'true');
    root.classList.add('is-flying');
    function frame(ts) {
      if (!state.fly) return;
      if (t0 == null) t0 = ts - (startMi / total) * duration;
      var p = Math.min(1, (ts - t0) / duration), mi = p * total;
      var here = pointAt(mi), ahead = pointAt(Math.min(total, mi + 0.12)), behind = pointAt(Math.max(0, mi - 0.04));
      var b = bearing(behind, ahead);
      if (smooth == null) smooth = b;
      var diff = ((b - smooth + 540) % 360) - 180; smooth = (smooth + diff * 0.04 + 360) % 360;
      state.map.jumpTo({ center: here, bearing: smooth, pitch: 62, zoom: 15.4 });
      setCursor(mi, 'fly'); setMapCursor(mi);
      if (p < 1) state.fly.raf = requestAnimationFrame(frame); else stopFlyover(true);
    }
    state.map.easeTo({ center: pointAt(startMi), zoom: 15.4, pitch: 62, duration: reduceMotion ? 0 : 1500 });
    setTimeout(function () { if (state.fly) state.fly.raf = requestAnimationFrame(frame); }, reduceMotion ? 0 : 1500);
  }
  function stopFlyover(finished) {
    if (!state.fly) return;
    cancelAnimationFrame(state.fly.raf); state.fly = null;
    root.classList.remove('is-flying');
    if (btnFly) { btnFly.textContent = 'Fly the course'; btnFly.setAttribute('aria-pressed', 'false'); }
    if (finished && state.mapReady) drawRoute(true);
  }

  // ---------------------------------------------------------------- full screen, share, elevation
  // Full screen takes the whole widget (race tabs, plan switch and map). iPhones have no full-screen mode for
  // page parts, so there (and if the browser refuses) the widget covers the page instead.
  var btnFull = $('[data-cmap-full]');
  function setFull(on) {
    closeCard();
    root.classList.toggle('is-full', on); document.documentElement.classList.toggle('cmap-lock', on);
    if (btnFull) { btnFull.textContent = on ? 'Exit full screen' : 'Full screen'; btnFull.setAttribute('aria-pressed', String(on)); }
    // one finger moves the map in full screen (Mapbox's 'use two fingers' rule is only for a map inside a page)
    if (state.map) {
      var hs = [state.map.dragPan, state.map.scrollZoom];
      hs.forEach(function (h) { h.disable(); }); state.map._cooperativeGestures = !on; hs.forEach(function (h) { h.enable(); });
    }
    setTimeout(function () { if (state.map) { state.map.resize(); redraw(true); } if (data()) renderProfile(); }, 60);
  }
  if (btnFull) btnFull.addEventListener('click', function () {
    var on = !root.classList.contains('is-full');
    if (on && root.requestFullscreen) root.requestFullscreen().catch(function () { /* covers the page instead */ });
    if (!on && document.fullscreenElement) document.exitFullscreen();
    setFull(on);
  });
  document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && root.classList.contains('is-full')) setFull(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (cardEl && !cardEl.hidden) closeCard(); else if (root.classList.contains('is-full')) setFull(false);
  });

  var btnShare = $('[data-cmap-share]');
  if (btnShare) btnShare.addEventListener('click', function () {
    var url = location.origin + location.pathname + hashOf(state.race);
    var title = state.race.name + ' course' + (hasPlans ? ', Plan ' + (state.race.plan || 'A') : '') + ' | ' + (cfg.eventName || document.title);
    var copied = function () { btnShare.textContent = 'Link copied'; setTimeout(function () { btnShare.textContent = 'Share'; }, 2000); };
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) { navigator.share({ title: title, url: url }).catch(function () { /* closed */ }); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(copied, function () { window.prompt('Copy this link:', url); });
    else window.prompt('Copy this link:', url);
  });

  // The elevation profile starts hidden on phones, where it takes a third of the screen
  var btnElev = $('[data-cmap-elev]');
  function setElev(on) {
    root.classList.toggle('is-flat', !on);
    if (btnElev) { btnElev.textContent = on ? 'Hide elevation' : 'Elevation'; btnElev.setAttribute('aria-pressed', String(on)); }
    if (on && data()) renderProfile();
    if (state.map && root.classList.contains('is-full')) { state.map.resize(); redraw(true); }
  }
  if (btnElev) { btnElev.addEventListener('click', function () { setElev(root.classList.contains('is-flat')); }); setElev(!window.matchMedia('(max-width: 767.98px)').matches); }

  // "View on the map" buttons in the race details below
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-cmap-jump]');
    if (!a) return;
    e.preventDefault();
    if (hasPlans && !/-planb$/.test(a.dataset.cmapJump)) state.plan = 'A';
    selectRace(a.dataset.cmapJump, true);
    root.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  });

  // ---------------------------------------------------------------- go
  window.addEventListener('hashchange', function () {
    var h = (location.hash.match(/^#map-(.+)$/) || [])[1]; if (!h || (state.race && '#map-' + h === hashOf(state.race))) return;
    if (hasPlans && !/-plan[ab]$/.test(h)) state.plan = defaultPlan;
    selectRace(h, false);
  });
  var first = (location.hash.match(/^#map-(.+)$/) || [])[1];
  selectRace(first || cfg.races[0].id, false);
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) { if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); initMap(); } }, { rootMargin: '200px' });
    io.observe(mapEl);
  } else initMap();
})();
