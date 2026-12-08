// Race photo search on our own site, backed by the Ardor photo service on AWS
// (S3 + Rekognition, API Gateway: GET /photos?bib=|location=&event=<RACE|RESULT id>, POST /selfie).
// Markup: <div data-photo-search> with a JSON config in <script type="application/json" data-ps-config>.
// The runner list (name -> bib) comes from our own results archive, inlined in the page: no RACE|RESULT key needed.
(function () {
  'use strict';
  var root = document.querySelector('[data-photo-search]');
  if (!root) return;
  var cfg = JSON.parse(root.querySelector('[data-ps-config]').textContent);
  var $ = function (s) { return root.querySelector(s); };
  var form = $('.ps-form'), input = $('.ps-input'), status = $('.ps-status'), picker = $('.ps-picker'), banner = $('.ps-banner'), grid = $('.ps-grid');
  var toRunners = function (list) { return (list || []).map(function (r) { return { bib: String(r[0]), name: r[1], race: r[2] || '', time: r[3] || '', place: r[4] || '', kids: !!r[5] }; }); };
  var runners = toRunners(cfg.runners);
  var years = cfg.years || {}, year = String(cfg.year || ''), cache = {};
  cache[year] = runners;
  var fold = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); };
  var current = [];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function say(msg, kind) { status.textContent = msg || ''; status.className = 'ps-status' + (kind ? ' is-' + kind : ''); status.hidden = !msg; }
  function busy(on) { root.classList.toggle('is-busy', on); }
  function clear() { picker.hidden = true; picker.textContent = ''; banner.hidden = true; grid.textContent = ''; current = []; }

  // ------------------------------------------------------------ search
  form.addEventListener('submit', function (e) { e.preventDefault(); search(input.value); });
  function search(q) {
    q = String(q || '').trim();
    clear();
    if (!q) return;
    history.replaceState(null, '', '?' + (year && year !== String(cfg.year) ? 'year=' + year + '&' : '') + 'find=' + encodeURIComponent(q));
    if (window.aaTrack) window.aaTrack('photo_search', { method: /^\d+$/.test(q) ? 'bib' : 'name', event_slug: (location.pathname.match(/^\/events\/([^/]+)\//) || [])[1] || '' });
    if (/^\d+$/.test(q)) {
      var hit = runners.filter(function (r) { return r.bib === q; })[0];
      return showRunner(hit || { bib: q, name: '' });
    }
    var words = fold(q).split(/\s+/);
    var hits = runners.filter(function (r) { var n = fold(r.name); return words.every(function (w) { return n.indexOf(w) !== -1; }); });
    if (!hits.length) return say('No runner named "' + q + '". Try your last name or your bib number.', 'warn');
    if (hits.length === 1) return showRunner(hits[0]);
    say('More than one runner matches. Which one are you?');
    picker.hidden = false;
    hits.slice(0, 30).forEach(function (r) {
      var b = el('button', 'ps-pick');
      b.type = 'button';
      b.append(el('strong', null, r.name), el('span', null, 'Bib ' + r.bib + (r.race ? ' · ' + r.race : '')));
      b.addEventListener('click', function () { clear(); showRunner(r); });
      picker.append(b);
    });
  }

  function showRunner(r) {
    say('');
    banner.hidden = false; banner.textContent = '';
    banner.append(el('strong', 'ps-banner__name', r.name || 'Bib ' + r.bib));
    var meta = el('span', 'ps-banner__meta', ['Bib ' + r.bib, r.race, r.time && 'Time ' + r.time, r.place && 'Place ' + r.place].filter(Boolean).join(' · '));
    banner.append(meta);
    load('bib=' + encodeURIComponent(r.bib), 'bib ' + r.bib);
  }

  function load(query, label) {
    busy(true);
    fetch(cfg.api + '/photos?' + query + '&event=' + encodeURIComponent(eventId()))
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (d) { busy(false); render(d.photos || [], label); })
      .catch(function () { busy(false); say('Photos could not load right now. Please try again in a minute.', 'error'); });
  }

  // ------------------------------------------------------------ gallery
  function render(photos, label) {
    current = photos.map(function (p) { return typeof p === 'string' ? { url: p, location: '' } : p; })
      .filter(function (p) { return /^https:\/\//.test(p.url); })
      .map(function (p) { var ok = function (u) { return /^https:\/\//.test(u || '') ? u : p.url; }; return { url: p.url, web: ok(p.web), thumb: ok(p.thumb), location: p.location || '' }; });
    grid.textContent = '';
    if (!current.length) {
      var pending = (years[year] || cfg).pending;
      return say(pending ? 'Photos for ' + label + " aren't up yet. " + pending : 'A gull may have flown off with these: no photos found for ' + label + ' yet. Not every runner is caught on camera, but check back: we add more as they are tagged.', 'warn');
    }
    say(current.length + ' photo' + (current.length === 1 ? '' : 's') + ' found. Tap a photo to view it full size.');
    current.forEach(function (p, i) {
      var fig = el('figure', 'ps-photo');
      var btn = el('button', 'ps-photo__btn'); btn.type = 'button';
      btn.setAttribute('aria-label', 'Open photo ' + (i + 1) + (p.location ? ', ' + niceLoc(p.location) : ''));
      // the small thumbnail; photos uploaded before thumbnails existed fall back to the original
      var img = el('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      withFallback(img, p.thumb, p.url);
      btn.append(img);
      btn.addEventListener('click', function () { openViewer(i); });
      fig.append(btn);
      if (p.location) fig.append(el('figcaption', null, niceLoc(p.location)));
      grid.append(fig);
    });
  }
  function withFallback(img, src, fallback) {
    img.onerror = function () { if (img.src !== fallback) { img.onerror = null; img.src = fallback; } };
    img.src = src;
  }
  function niceLoc(s) { return String(s).replace(/[-_]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }

  // ------------------------------------------------------------ full-size viewer
  var viewer = null, idx = 0;
  function openViewer(i) {
    if (!viewer) {
      viewer = el('div', 'ps-viewer'); viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-modal', 'true'); viewer.setAttribute('aria-label', 'Photo viewer');
      viewer.innerHTML = '<img class="ps-viewer__img" alt=""><div class="ps-viewer__bar"><span class="ps-viewer__count"></span><a class="ps-viewer__dl" target="_blank" rel="noopener">Open full size</a><button type="button" class="ps-viewer__close" aria-label="Close">×</button></div><button type="button" class="ps-viewer__nav ps-viewer__prev" aria-label="Previous photo">‹</button><button type="button" class="ps-viewer__nav ps-viewer__next" aria-label="Next photo">›</button>';
      document.body.append(viewer);
      viewer.querySelector('.ps-viewer__close').addEventListener('click', closeViewer);
      viewer.querySelector('.ps-viewer__prev').addEventListener('click', function () { step(-1); });
      viewer.querySelector('.ps-viewer__next').addEventListener('click', function () { step(1); });
      viewer.addEventListener('click', function (e) { if (e.target === viewer) closeViewer(); });
      document.addEventListener('keydown', function (e) {
        if (!viewer.classList.contains('is-open')) return;
        if (e.key === 'Escape') closeViewer(); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
      });
      var x0 = null;
      viewer.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      viewer.addEventListener('touchend', function (e) { if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); x0 = null; });
    }
    idx = i; show(); viewer.classList.add('is-open'); document.body.style.overflow = 'hidden';
    viewer.querySelector('.ps-viewer__close').focus();
  }
  function show() {
    var p = current[idx];
    withFallback(viewer.querySelector('.ps-viewer__img'), p.web, p.url);
    viewer.querySelector('.ps-viewer__count').textContent = (idx + 1) + ' of ' + current.length + (p.location ? ' · ' + niceLoc(p.location) : '');
    viewer.querySelector('.ps-viewer__dl').href = p.web;
  }
  function step(d) { idx = (idx + d + current.length) % current.length; show(); }
  function closeViewer() { viewer.classList.remove('is-open'); document.body.style.overflow = ''; }

  // ------------------------------------------------------------ browse by location (only when switched on)
  Array.prototype.forEach.call(root.querySelectorAll('[data-ps-location]'), function (b) {
    b.addEventListener('click', function () {
      var name = (b.querySelector('strong') || b).textContent.replace(/ photos$/i, '');
      clear(); input.value = ''; say('');
      banner.hidden = false; banner.textContent = '';
      banner.append(el('strong', 'ps-banner__name', name), el('span', 'ps-banner__meta', 'All photos from this spot'));
      load('location=' + encodeURIComponent(b.dataset.psLocation), name);
    });
  });

  // ------------------------------------------------------------ face search (only when switched on; needs consent)
  var selfie = $('.ps-selfie-input'), consent = $('.ps-consent');
  if (selfie && consent) {
    var label = $('.ps-selfie-btn');
    var sync = function () { selfie.disabled = !consent.checked; label.classList.toggle('is-disabled', !consent.checked); };
    consent.addEventListener('change', sync); sync();
    selfie.addEventListener('change', function () {
      if (!consent.checked || !selfie.files[0]) return;
      clear(); busy(true); say('Looking for your face in this race’s photos…');
      shrink(selfie.files[0]).then(function (b64) {
        return fetch(cfg.api + '/selfie', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: b64, event: String(eventId()), consent: true }) });
      }).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
        .then(function (d) {
          busy(false); selfie.value = '';
          if (d.reason === 'no_face') return say("We couldn't find a face in that photo. Try a clear, well-lit selfie facing the camera.", 'warn');
          render(d.photos || [], 'your face');
        })
        .catch(function () { busy(false); selfie.value = ''; say('Face search could not run. Try a clearer, well-lit photo, or search by bib.', 'error'); });
    });
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var w = Math.min(1000, img.width), c = document.createElement('canvas');
        c.width = w; c.height = Math.round(img.height * w / img.width);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.75).split(',')[1]);
      };
      img.onerror = reject; img.src = url;
    });
  }

  // ------------------------------------------------------------ race year (only when the event has more than one searchable year)
  // face search stops after its end date even if the page hasn't been rebuilt since (the face data is deleted then)
  function faceOpen(c) { return !!(c && c.face) && !(c.faceUntil && new Date().toISOString().slice(0, 10) > c.faceUntil); }
  function eventId() { return (years[year] || cfg).eventId; }
  var yearBtns = root.querySelectorAll('[data-ps-year]');
  function setYear(y, then) {
    y = String(y);
    if (!years[y]) return then && then();
    year = y;
    Array.prototype.forEach.call(yearBtns, function (b) { b.setAttribute('aria-pressed', String(b.dataset.psYear === y)); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-ps-year-panel]'), function (p) { p.hidden = p.dataset.psYearPanel !== y; });
    var lbl = root.querySelector('[data-ps-year-label]'); if (lbl) lbl.textContent = y;
    var pend = root.querySelector('[data-ps-pending]'); if (pend) pend.textContent = years[y].pending ? ' ' + years[y].pending : '';
    var face = $('.ps-face'); if (face) face.hidden = !faceOpen(years[y]);
    if (cache[y]) { runners = cache[y]; return then && then(); }
    busy(true); runners = [];
    fetch(years[y].runnersUrl).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (list) { cache[y] = runners = toRunners(list); })
      .catch(function () { cache[y] = runners = []; })
      .then(function () { busy(false); if (then) then(); });
  }
  Array.prototype.forEach.call(yearBtns, function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.psYear === year) return;
      var q = input.value;
      clear(); say('');
      setYear(b.dataset.psYear, function () { if (q.trim()) search(q); });
    });
  });

  // ------------------------------------------------------------ start: ?year=, ?find=, ?bib= (links from results) or ?runner=
  var qs = new URLSearchParams(location.search);
  var start = qs.get('find') || qs.get('bib') || qs.get('runner');
  setYear(qs.get('year') || year, function () { if (start) { input.value = start; search(start); } });
})();
