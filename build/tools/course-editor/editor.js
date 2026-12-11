// Course editor (local only). Loads a race's processed route from /api/editor/course, lets you place points,
// paint surfaces and write the summary, then saves into data/events/<slug>.json through the local API.
(function () {
  'use strict';
  var SURFACE = { road: ['Paved', '#2563eb'], trail: ['Trail', '#15803d'], gravel: ['Gravel', '#a16207'], sand: ['Sand', '#d4a72c'], boardwalk: ['Boardwalk', '#7c3aed'] };
  var TYPES = { start: 'Start', finish: 'Finish', aid: 'Aid station', water: 'Water', turnaround: 'Turnaround', restroom: 'Restrooms', parking: 'Parking', plunge: 'Plunge', corner: 'Turn', view: 'Viewpoint' };
  // drawn the same as on the public course map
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
  var $ = function (id) { return document.getElementById(id); };
  var S = { cfg: null, events: [], info: null, points: [], surfaces: [], facts: [], cursor: null, active: -1, map: null, mapReady: false, markers: [], cursorMarker: null, dirty: false };

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) { if (k === 'text') e.textContent = attrs[k]; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function status(msg, kind) { var s = $('ceStatus'); s.textContent = msg || ''; s.className = 'ce-status' + (kind ? ' is-' + kind : ''); }
  function api(path, opts) {
    opts = opts || {};
    if (opts.method === 'POST') opts.headers = Object.assign({ 'X-Ardor-Editor': '1' }, opts.headers || {});
    return fetch('/api/editor' + path, opts).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; }); });
  }
  var round = function (n) { return Math.round(n * 100) / 100; };
  function data() { return S.info && S.info.data; }
  function dist() { return data() ? data().distanceMi : 0; }
  function pointAt(mi) {
    var c = data().coords; if (mi <= 0) return c[0].slice(0, 2);
    for (var i = 1; i < c.length; i++) if (c[i][2] >= mi) { var a = c[i - 1], b = c[i], t = (mi - a[2]) / ((b[2] - a[2]) || 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    return c[c.length - 1].slice(0, 2);
  }
  function nearestMile(lng, lat) {
    var c = data().coords, best = 0, bd = Infinity, k = Math.cos(lat * Math.PI / 180);
    for (var i = 0; i < c.length; i++) { var dx = (c[i][0] - lng) * k, dy = c[i][1] - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = c[i][2]; } }
    return round(best);
  }
  function mileOf(p) { return p.mode === 'mile' ? Number(p.mile) : p.mode === 'start' ? 0 : p.mode === 'finish' ? dist() : null; }
  function lngLatOf(p) { if (p.mode === 'free') return [Number(p.lng), Number(p.lat)]; var m = mileOf(p); return m == null || !isFinite(m) ? null : pointAt(m); }
  function touch() { S.dirty = true; status('Unsaved changes'); }

  // ---------------------------------------------------------------- photos
  // Shrinks a phone photo in the browser and turns it the right way up. Drawing it again also leaves behind the hidden
  // details (where and when it was taken); the save API cuts out anything left.
  function shrink(file) {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () {
      throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'This is an iPhone HEIC photo, which the browser can\'t open. Email it to yourself as a JPG, or set Camera > Formats > Most Compatible on the phone.' : 'The browser can\'t open that file. Use a JPG or PNG photo.');
    }).then(function (bmp) {
      var k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)), c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) }), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (ok, no) { c.toBlob(function (b) { if (b) ok(b); else no(new Error('That photo could not be shrunk.')); }, 'image/jpeg', 0.82); });
    });
  }
  function thumb(path) { return '/api/editor/photo?path=' + encodeURIComponent(path); }
  // A place to drop or pick a photo. o: { src, note, own, onFile(blob), onRemove }
  function photoBox(o) {
    var input = el('input', { type: 'file', accept: 'image/*', onchange: function () { if (input.files[0]) take(input.files[0]); } });
    var take = function (file) { status('Shrinking the photo…'); shrink(file).then(o.onFile).catch(function (e) { status(e.message, 'err'); }); };
    var box = el('div', { class: 'ce-photo' }, [
      o.src ? el('img', { src: o.src, alt: '' }) : null,
      el('div', { class: 'ce-photo__side' }, [
        el('label', { class: 'ce-file' }, [input, el('span', { text: o.own ? 'Replace photo…' : 'Add photo…' })]),
        o.own ? el('button', { type: 'button', class: 'ce-x', text: 'Remove', onclick: o.onRemove }) : null,
        el('span', { class: 'ce-note', text: o.note || 'or drop it here' }),
      ]),
    ]);
    box.addEventListener('dragover', function (e) { e.preventDefault(); box.classList.add('is-over'); });
    box.addEventListener('dragleave', function () { box.classList.remove('is-over'); });
    box.addEventListener('drop', function (e) { e.preventDefault(); e.stopPropagation(); box.classList.remove('is-over'); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); });
    return box;
  }
  function postPhoto(path, blob) { return api(path, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob }); }
  // New point photos are kept in the page until Save, then go up first so the course can name their files
  function uploadPhotos() {
    var slug = S.info.event.slug;
    return Promise.all(S.points.filter(function (p) { return p.blob; }).map(function (p) {
      return postPhoto('/photo?slug=' + encodeURIComponent(slug) + '&name=' + encodeURIComponent(p.name || p.type), p.blob).then(function (r) { p.photo = r.photo; p.blob = null; });
    }));
  }
  function loadCrew(slug) { $('ceCrewBox').hidden = true; api('/crew?slug=' + encodeURIComponent(slug)).then(function (list) { if ($('ceEvent').value === slug) renderCrew(slug, list); }).catch(function (e) { status(e.message, 'err'); }); }
  function renderCrew(slug, list) {
    var box = $('ceCrew'); box.textContent = ''; $('ceCrewBox').hidden = !list.length;
    var plans = list.some(function (s) { return s.plan === 'B'; });
    list.forEach(function (s) {
      var url = '/crew-photo?slug=' + encodeURIComponent(slug) + '&station=' + encodeURIComponent(s.id) + '&plan=' + s.plan;
      var set = function (blob) { return postPhoto(url, blob).then(function (l) { renderCrew(slug, l); status('Crew photo saved. Make the PDFs again to see it on the card.', 'ok'); }).catch(function (e) { status('Photo not saved: ' + e.message, 'err'); }); };
      box.appendChild(el('div', { class: 'ce-crew' }, [
        el('strong', { text: s.role + (plans ? ' (Plan ' + s.plans.join(' and ') + ')' : '') }), el('div', { class: 'ce-note', text: s.where }),
        photoBox({ src: s.photo && thumb(s.photo), own: s.own, note: s.photo && !s.own ? 'Uses the photo from ' + s.from : '', onFile: set, onRemove: function () { set(new Blob([])); } }),
      ]));
    });
  }

  // ---------------------------------------------------------------- loading
  function loadEvents() {
    return api('/events').then(function (list) {
      S.events = list;
      var sel = $('ceEvent'); sel.textContent = '';
      list.forEach(function (ev) {
        var warn = ev.races.some(function (r) { return r.checks.some(function (c) { return c.level === 'warn'; }); });
        var none = ev.races.every(function (r) { return !r.courseOf && r.checks.some(function (c) { return /no course map/.test(c.text); }); });
        sel.appendChild(el('option', { value: ev.slug, text: ev.name + ' ' + ev.year + (warn ? '  ⚠' : none ? '  (no maps)' : '') }));
      });
      var want = (location.hash.slice(1) || '').split('/');
      if (want[0] && list.some(function (e) { return e.slug === want[0]; })) sel.value = want[0];
      fillRaces(want[1]);
    });
  }
  function fillRaces(want) {
    var ev = S.events.find(function (e) { return e.slug === $('ceEvent').value; });
    var sel = $('ceRace'); sel.textContent = '';
    ev.races.forEach(function (r) {
      var mark = r.courseOf ? '  (uses ' + r.courseOf + ')' : r.checks.some(function (c) { return c.level === 'warn'; }) ? '  ⚠' : r.checks.some(function (c) { return /no course map/.test(c.text); }) ? '  (no map)' : '  ✓';
      sel.appendChild(el('option', { value: r.id, text: r.name + mark }));
    });
    loadCrew(ev.slug);
    if (want && ev.races.some(function (r) { return r.id === want; })) sel.value = want;
    loadRace();
  }
  function loadRace() {
    if (S.dirty && !confirm('You have unsaved changes. Leave them?')) return;
    var slug = $('ceEvent').value, race = $('ceRace').value;
    history.replaceState(null, '', '#' + slug + '/' + race);
    $('ceView').href = '/events/' + slug + '/course-maps/#map-' + race; // works for "<race>-planb" too
    status('Loading…');
    return api('/course?slug=' + encodeURIComponent(slug) + '&race=' + encodeURIComponent(race)).then(function (info) { setInfo(info); status(''); }).catch(function (e) { status(e.message, 'err'); });
  }
  function setInfo(info) {
    S.info = info; S.dirty = false; S.active = -1; S.cursor = null;
    var c = info.course || {};
    S.points = (c.points || []).map(function (p, i) {
      var mode = p.at ? p.at : (p.lng != null && p.lat != null) ? 'free' : 'mile';
      return { type: p.type, name: p.name || '', note: p.note || '', mode: mode, mile: p.mile != null ? p.mile : '', lng: p.lng, lat: p.lat, photo: p.photo || '', photoAlt: p.photoAlt || '', plan: p.plan, shared: (info.shared || [])[i] || null };
    });
    S.surfaces = (c.surfaces || []).map(function (s) { return { from: s.from, to: s.to, type: s.type }; }).sort(function (a, b) { return a.from - b.from; });
    if (!S.surfaces.length && data()) S.surfaces = [{ from: 0, to: round(dist()), type: 'road' }];
    S.facts = Object.entries(c.facts || {});
    $('ceSummary').value = c.summary || '';
    $('ceConfirmed').checked = c.confirmed === info.event.year;
    $('ceConfirmLabel').textContent = 'Course confirmed for ' + info.event.year;
    $('ceEditing').hidden = !!info.race.courseOf || !data();
    renderRoute(); renderChecks(info.checks); renderPoints(); renderSurfaces(); renderFacts(); drawAll(true);
  }

  // ---------------------------------------------------------------- side panels
  function renderRoute() {
    var box = $('ceRoute'), info = S.info, d = data(); box.textContent = '';
    box.appendChild(el('h2', { text: 'Route: ' + info.race.name + ' (' + info.event.year + ')' }));
    if (info.race.courseOf) { box.appendChild(el('p', { text: 'This race uses the course of "' + info.race.courseOf + '". Edit that race instead.' })); return; }
    if (d) {
      box.appendChild(el('div', { class: 'ce-stats' }, [
        el('div', {}, [el('b', { text: d.distanceMi.toFixed(2) + ' mi' }), el('span', { text: 'measured' })]),
        el('div', {}, [el('b', { text: d.gainFt.toLocaleString() + ' ft' }), el('span', { text: 'climb' })]),
        el('div', {}, [el('b', { text: d.maxGradePct + '%' }), el('span', { text: 'steepest' })]),
      ]));
      box.appendChild(el('p', { class: 'ce-note', text: 'File: static' + d.source + ' · processed ' + d.generated }));
    } else {
      box.appendChild(el('p', { text: info.course && (info.course.gpx || info.course.route) ? 'The route file is set but not processed yet. Upload it again, or run npm run courses.' : 'No route yet. Upload a GPX: draw it in Plotaroute, Strava or Garmin Connect and export GPX, or record it on the course.' }));
    }
    var input = el('input', { type: 'file', accept: '.gpx,application/gpx+xml', onchange: function () { if (input.files[0]) uploadRoute(input.files[0]); } });
    box.appendChild(el('div', { class: 'ce-row' }, [el('label', { class: 'ce-file' }, [input, el('span', { text: d ? 'Replace route (GPX)…' : 'Upload route (GPX)…' })])]));
    if (d) box.appendChild(el('p', { class: 'ce-note', text: 'Points stay at their miles when you replace the route: check them afterwards.' }));
  }
  function renderChecks(checks) {
    var box = $('ceChecks'); box.textContent = '';
    box.appendChild(el('h2', { text: 'Checks' }));
    var ul = el('ul', { class: 'ce-checks' });
    if (!checks.length) ul.appendChild(el('li', { class: 'ok', text: 'All good.' }));
    checks.forEach(function (c) { ul.appendChild(el('li', { class: c.level, text: c.text })); });
    box.appendChild(ul);
  }
  function renderPoints() {
    var box = $('cePoints'); box.textContent = '';
    S.points.forEach(function (p, i) {
      var typeSel = el('select', { onchange: function () { p.type = typeSel.value; touch(); drawMarkers(); } });
      Object.keys(TYPES).forEach(function (t) { typeSel.appendChild(el('option', { value: t, text: TYPES[t] })); });
      typeSel.value = p.type;
      var name = el('input', { value: p.name, placeholder: 'Name (e.g. Aid station)', oninput: function () { p.name = name.value; touch(); } });
      var del = el('button', { type: 'button', class: 'ce-x', title: 'Remove', text: '×', onclick: function () { S.points.splice(i, 1); touch(); renderPoints(); drawMarkers(); } });
      var mode = el('select', { onchange: function () {
        var ll = lngLatOf(p); p.mode = mode.value;
        if (p.mode === 'free' && ll) { p.lng = round6(ll[0]); p.lat = round6(ll[1]); }
        if (p.mode === 'mile' && (p.mile === '' || p.mile == null)) p.mile = ll ? nearestMile(ll[0], ll[1]) : 0;
        touch(); renderPoints(); drawMarkers();
      } });
      [['mile', 'On route, mile'], ['start', 'At the start'], ['finish', 'At the finish'], ['free', 'Off route (drag)']].forEach(function (o) { mode.appendChild(el('option', { value: o[0], text: o[1] })); });
      mode.value = p.mode;
      var where = p.mode === 'mile'
        ? el('input', { type: 'number', step: '0.01', min: '0', value: p.mile, oninput: function () { p.mile = where.value === '' ? '' : Number(where.value); touch(); drawMarkers(); drawProfile(); } })
        : el('input', { value: p.mode === 'free' ? (p.lat != null ? round6(p.lat) + ', ' + round6(p.lng) : 'drag the marker') : '', disabled: 'disabled' });
      var note = el('textarea', { rows: '1', placeholder: 'Note (e.g. Water, Tailwind, gels)', oninput: function () { p.note = note.value; touch(); } });
      note.value = p.note;
      var has = p.photo || p.blob, shared = !has && p.shared;
      var photo = photoBox({ src: p.blob ? (p.blobUrl = p.blobUrl || URL.createObjectURL(p.blob)) : has ? thumb(p.photo) : shared ? thumb(p.shared.photo) : '', own: !!has,
        note: p.blob ? 'New: press Save to keep it' : shared ? 'Uses the photo from ' + p.shared.from : '',
        onFile: function (blob) { p.blob = blob; p.blobUrl = null; if (p.photo) p.photoAlt = ''; p.photo = ''; touch(); renderPoints(); },
        onRemove: function () { p.blob = p.blobUrl = null; p.photo = p.photoAlt = ''; touch(); renderPoints(); } });
      var alt = has ? el('input', { value: p.photoAlt, placeholder: 'What the photo shows (for blind runners)', oninput: function () { p.photoAlt = alt.value; touch(); } }) : null;
      var row = el('div', { class: 'ce-pt' + (i === S.active ? ' is-active' : ''), onclick: function () { if (S.active !== i) { S.active = i; highlight(); } } }, [
        el('div', { class: 'ce-pt__head' }, [typeSel, name, del]),
        el('div', { class: 'ce-pt__pos' }, [mode, where]),
        note, photo, alt,
      ]);
      box.appendChild(row);
    });
    if (!S.points.length) box.appendChild(el('p', { class: 'ce-note', text: 'No points yet. Start with the start, the finish and each aid station.' }));
  }
  var round6 = function (n) { return Math.round(n * 1e6) / 1e6; };
  function highlight() {
    [].forEach.call(document.querySelectorAll('.ce-pt'), function (r, i) { r.classList.toggle('is-active', i === S.active); });
    S.markers.forEach(function (m, i) { m.getElement().classList.toggle('is-active', m._idx === S.active); });
  }
  function renderSurfaces() {
    var box = $('ceSurfaces'); box.textContent = '';
    S.surfaces.forEach(function (s, i) {
      var sw = el('span', { class: 'ce-swatch' }); sw.style.background = (SURFACE[s.type] || ['', '#555'])[1];
      var from = el('input', { type: 'number', step: '0.01', value: s.from, title: 'From mile', oninput: function () { s.from = Number(from.value); if (S.surfaces[i - 1]) S.surfaces[i - 1].to = s.from; touch(); drawAll(); } });
      var to = el('input', { type: 'number', step: '0.01', value: s.to, title: 'To mile', oninput: function () { s.to = Number(to.value); if (S.surfaces[i + 1]) S.surfaces[i + 1].from = s.to; touch(); drawAll(); } });
      var type = el('select', { onchange: function () { s.type = type.value; touch(); renderSurfaces(); drawAll(); } });
      Object.keys(SURFACE).forEach(function (t) { type.appendChild(el('option', { value: t, text: SURFACE[t][0] })); });
      type.value = s.type;
      var del = el('button', { type: 'button', class: 'ce-x', title: 'Merge into the previous stretch', text: '×', onclick: function () {
        if (S.surfaces.length < 2) return;
        if (i > 0) S.surfaces[i - 1].to = s.to; else S.surfaces[1].from = s.from;
        S.surfaces.splice(i, 1); touch(); renderSurfaces(); drawAll();
      } });
      box.appendChild(el('div', { class: 'ce-surf' }, [sw, from, to, type, del]));
    });
  }
  function renderFacts() {
    var box = $('ceFacts'); box.textContent = '';
    S.facts.forEach(function (f, i) {
      var k = el('input', { value: f[0], placeholder: 'Label', oninput: function () { f[0] = k.value; touch(); } });
      var v = el('input', { value: f[1], placeholder: 'Text', oninput: function () { f[1] = v.value; touch(); } });
      box.appendChild(el('div', { class: 'ce-fact' }, [k, v, el('button', { type: 'button', class: 'ce-x', text: '×', onclick: function () { S.facts.splice(i, 1); touch(); renderFacts(); } })]));
    });
  }

  // ---------------------------------------------------------------- map
  function ensureMap() {
    if (S.map || !S.cfg.token) return Promise.resolve(!!S.map);
    return new Promise(function (ok) {
      document.head.appendChild(el('link', { rel: 'stylesheet', href: 'https://api.mapbox.com/mapbox-gl-js/v' + S.cfg.version + '/mapbox-gl.css' }));
      var s = el('script', { src: 'https://api.mapbox.com/mapbox-gl-js/v' + S.cfg.version + '/mapbox-gl.js' });
      s.onload = function () {
        $('ceMap').textContent = '';
        window.mapboxgl.accessToken = S.cfg.token;
        S.map = new window.mapboxgl.Map({ container: 'ceMap', style: S.cfg.style, center: [-124.06, 44.6], zoom: 12 });
        S.map.addControl(new window.mapboxgl.NavigationControl(), 'top-right');
        S.map.on('load', function () { S.mapReady = true; if (data()) drawAll(true); });
        S.map.on('error', function (e) { console.warn('map error', e && e.error && e.error.message); });
        ok(true);
        S.map.on('click', function (e) { if (!data()) return; setCursor(nearestMile(e.lngLat.lng, e.lngLat.lat)); });
      };
      s.onerror = function () { $('ceMap').innerHTML = '<p class="ce-empty">Mapbox did not load. Check the internet connection.</p>'; ok(false); };
      document.head.appendChild(s);
    });
  }
  function surfaceFeatures() {
    var c = data().coords, out = [];
    S.surfaces.forEach(function (s) {
      var line = [pointAt(s.from)];
      c.forEach(function (p) { if (p[2] > s.from && p[2] < s.to) line.push([p[0], p[1]]); });
      line.push(pointAt(Math.min(s.to, dist())));
      out.push({ type: 'Feature', properties: { color: (SURFACE[s.type] || ['', '#555'])[1] }, geometry: { type: 'LineString', coordinates: line } });
    });
    if (!out.length) out.push({ type: 'Feature', properties: { color: '#2563eb' }, geometry: { type: 'LineString', coordinates: c.map(function (p) { return [p[0], p[1]]; }) } });
    return { type: 'FeatureCollection', features: out };
  }
  function drawRoute(fit) {
    if (!S.mapReady) return;
    var src = S.map.getSource('route');
    if (!data()) { if (src) src.setData({ type: 'FeatureCollection', features: [] }); return; }
    var fc = surfaceFeatures();
    if (src) src.setData(fc);
    else {
      S.map.addSource('route', { type: 'geojson', data: fc });
      S.map.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#fff', 'line-width': 8 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      S.map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': ['get', 'color'], 'line-width': 5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
    }
    if (fit) {
      var b = new window.mapboxgl.LngLatBounds();
      data().coords.forEach(function (p) { b.extend([p[0], p[1]]); });
      S.map.fitBounds(b, { padding: 50, duration: 0 });
    }
  }
  function drawMarkers() {
    S.markers.forEach(function (m) { m.remove(); }); S.markers = [];
    if (!S.mapReady || !data()) return;
    S.points.forEach(function (p, i) {
      var ll = lngLatOf(p); if (!ll) return;
      var fixed = p.mode === 'start' || p.mode === 'finish';
      var node = el('div', { class: 'ce-marker' + (p.mode === 'free' ? ' is-free' : '') + (fixed ? ' is-fixed' : '') + (i === S.active ? ' is-active' : ''), title: (p.name || TYPES[p.type]) });
      node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[p.type] || ICONS.view) + '</svg>';
      node.addEventListener('click', function (e) { e.stopPropagation(); S.active = i; highlight(); var row = document.querySelectorAll('.ce-pt')[i]; if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
      var m = new window.mapboxgl.Marker({ element: node, draggable: !fixed }).setLngLat(ll).addTo(S.map);
      m._idx = i;
      m.on('dragend', function () {
        var q = m.getLngLat();
        if (p.mode === 'free') { p.lng = round6(q.lng); p.lat = round6(q.lat); }
        else { p.mile = nearestMile(q.lng, q.lat); m.setLngLat(pointAt(p.mile)); }
        S.active = i; touch(); renderPoints(); drawProfile();
      });
      S.markers.push(m);
    });
  }
  function setCursor(mi) {
    S.cursor = Math.max(0, Math.min(round(mi), round(dist())));
    $('ceCursor').textContent = 'Cursor: mile ' + S.cursor.toFixed(2);
    if (S.mapReady) {
      if (!S.cursorMarker) S.cursorMarker = new window.mapboxgl.Marker({ element: el('div', { class: 'ce-cursor-dot' }) });
      S.cursorMarker.setLngLat(pointAt(S.cursor)).addTo(S.map);
    }
    drawProfile();
  }

  // ---------------------------------------------------------------- elevation profile
  function drawProfile() {
    var svg = $('ceProfile'), NS = 'http://www.w3.org/2000/svg'; svg.textContent = '';
    if (!data()) return;
    var w = svg.clientWidth || 800, h = svg.clientHeight || 170, pl = 44, pr = 12, pt = 14, pb = 22;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    var prof = data().profile, total = dist();
    var lo = Math.min.apply(null, prof.map(function (q) { return q[1]; })), hi = Math.max.apply(null, prof.map(function (q) { return q[1]; }));
    if (hi - lo < 50) hi = lo + 50;
    var X = function (mi) { return pl + mi / total * (w - pl - pr); }, Y = function (ft) { return pt + (1 - (ft - lo) / (hi - lo)) * (h - pt - pb); };
    var add = function (tag, a) { var n = document.createElementNS(NS, tag); for (var k in a) n.setAttribute(k, a[k]); svg.appendChild(n); return n; };
    S.surfaces.forEach(function (s) { add('rect', { x: X(s.from), y: h - pb, width: Math.max(0, X(Math.min(s.to, total)) - X(s.from)), height: 5, fill: (SURFACE[s.type] || ['', '#555'])[1] }); });
    var d = 'M' + X(0) + ' ' + (h - pb) + prof.map(function (q) { return ' L' + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1); }).join('') + ' L' + X(total) + ' ' + (h - pb) + 'Z';
    add('path', { d: d, fill: 'rgba(0,51,102,.15)', stroke: '#003366', 'stroke-width': 1.5 });
    for (var m = 0; m <= total; m += total > 20 ? 2 : 1) { add('text', { x: X(m), y: h - 6, 'font-size': 10, 'text-anchor': 'middle', fill: '#6b7280' }).textContent = m; }
    add('text', { x: 4, y: Y(hi) + 4, 'font-size': 10, fill: '#6b7280' }).textContent = Math.round(hi) + ' ft';
    add('text', { x: 4, y: Y(lo), 'font-size': 10, fill: '#6b7280' }).textContent = Math.round(lo) + ' ft';
    S.points.forEach(function (p) { var mi = mileOf(p); if (mi == null || !isFinite(mi)) return; add('line', { x1: X(mi), x2: X(mi), y1: pt, y2: h - pb, stroke: p.type === 'aid' ? '#c2410c' : '#9ca3af', 'stroke-dasharray': '3 3' }); });
    if (S.cursor != null) add('line', { x1: X(S.cursor), x2: X(S.cursor), y1: 0, y2: h - pb, stroke: '#F8B400', 'stroke-width': 2 });
    svg.onclick = function (e) { var r = svg.getBoundingClientRect(); setCursor((e.clientX - r.left - pl) / (r.width - pl - pr) * total); };
  }
  function drawAll(fit) { drawRoute(fit); drawMarkers(); drawProfile(); }

  // ---------------------------------------------------------------- actions
  function addPoint() {
    if (!data()) return;
    var type = $('ceNewType').value, mi = S.cursor != null ? S.cursor : 0;
    var p = { type: type, name: TYPES[type], note: '', mode: type === 'start' ? 'start' : type === 'finish' ? 'finish' : 'mile', mile: mi };
    if (type === 'parking' || type === 'restroom') { var ll = pointAt(mi); p.mode = 'free'; p.lng = round6(ll[0]); p.lat = round6(ll[1]); }
    S.points.push(p);
    S.points.sort(function (a, b) { var x = mileOf(a), y = mileOf(b); return (x == null ? 1e9 : x) - (y == null ? 1e9 : y); });
    S.active = S.points.indexOf(p); touch(); renderPoints(); drawMarkers(); drawProfile();
  }
  function split() {
    if (S.cursor == null) { status('Click the route or the profile first', 'err'); return; }
    var i = S.surfaces.findIndex(function (s) { return S.cursor > s.from + 0.01 && S.cursor < s.to - 0.01; });
    if (i < 0) return;
    var s = S.surfaces[i], next = { from: S.cursor, to: s.to, type: s.type === 'road' ? 'trail' : 'road' };
    s.to = S.cursor; S.surfaces.splice(i + 1, 0, next); touch(); renderSurfaces(); drawAll();
  }
  function payload() {
    return {
      slug: S.info.event.slug, race: S.info.race.id,
      course: {
        summary: $('ceSummary').value,
        surfaces: S.surfaces.map(function (s) { return { from: round(s.from), to: round(s.to), type: s.type }; }),
        points: S.points.map(function (p) {
          var o = { type: p.type, name: p.name, note: p.note, photo: p.photo, photoAlt: p.photoAlt, plan: p.plan };
          if (p.mode === 'start' || p.mode === 'finish') o.at = p.mode; else if (p.mode === 'free') { o.lng = p.lng; o.lat = p.lat; } else o.mile = Number(p.mile);
          return o;
        }),
        facts: S.facts, confirmed: $('ceConfirmed').checked,
      },
    };
  }
  function save() {
    status('Saving…');
    return uploadPhotos().then(function () { return api('/course', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) }); })
      .then(function (info) { var keep = S.cursor; setInfo(info); if (keep != null) setCursor(keep); loadCrew(info.event.slug); status('Saved to data/events/' + info.event.slug + '.json. Rebuild to see it on the site.', 'ok'); refreshEventList(); })
      .catch(function (e) { status('Not saved: ' + e.message, 'err'); });
  }
  function uploadRoute(file) {
    if (S.dirty && !confirm('Save your point changes first? Cancel to keep editing.')) return;
    status('Uploading and measuring the route (elevation lookups can take a minute)…');
    file.text().then(function (txt) {
      return api('/route?slug=' + encodeURIComponent(S.info.event.slug) + '&race=' + encodeURIComponent(S.info.race.id), { method: 'POST', headers: { 'Content-Type': 'application/gpx+xml' }, body: txt });
    }).then(function (info) { setInfo(info); showLog(info.log); status('Route saved as static' + info.saved + '. Check the points, then confirm.', 'ok'); refreshEventList(); })
      .catch(function (e) { status('Route not saved: ' + e.message, 'err'); });
  }
  function rebuild() {
    status('Rebuilding the site…');
    api('/rebuild', { method: 'POST' }).then(function (r) { showLog(r.log); status('Rebuilt. Open "View course page" to check it.', 'ok'); }).catch(function (e) { status('Build failed: ' + e.message, 'err'); });
  }
  function showLog(t) { var l = $('ceLog'); l.textContent = t || ''; l.hidden = !t; }
  function refreshEventList() { api('/events').then(function (list) { S.events = list; }); }

  // ---------------------------------------------------------------- start
  Object.keys(TYPES).forEach(function (t) { $('ceNewType').appendChild(el('option', { value: t, text: TYPES[t] })); });
  $('ceNewType').value = 'aid';
  $('ceEvent').addEventListener('change', function () { fillRaces(); });
  $('ceRace').addEventListener('change', loadRace);
  $('ceAddPoint').addEventListener('click', addPoint);
  $('ceSplit').addEventListener('click', split);
  $('ceAddFact').addEventListener('click', function () { S.facts.push(['', '']); touch(); renderFacts(); });
  $('ceSummary').addEventListener('input', touch);
  $('ceConfirmed').addEventListener('change', touch);
  $('ceSave').addEventListener('click', save);
  $('ceRebuild').addEventListener('click', rebuild);
  window.addEventListener('resize', drawProfile);
  // a photo dropped beside its box shouldn't open in place of the page
  ['dragover', 'drop'].forEach(function (t) { window.addEventListener(t, function (e) { e.preventDefault(); }); });
  window.addEventListener('beforeunload', function (e) { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
  api('/config').then(function (cfg) {
    S.cfg = cfg;
    if (!cfg.token) $('ceMap').innerHTML = '<p class="ce-empty">No Mapbox token in .secrets/mapbox.json: the profile still works.</p>';
    ensureMap();
    return loadEvents();
  }).catch(function (e) { status(e.message, 'err'); });
})();
