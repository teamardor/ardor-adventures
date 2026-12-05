// Browse-only photo gallery (untimed events, no bibs): a strip from the newest year, then one year at a time.
// The photo list per year is /data/photos/<slug>/<year>.json, written by `npm run photos` (gallery mode):
// { base: "<slug>/<year>/", photos: [[file, thumbWidth, thumbHeight], ...] }. Thumbnails and watermarked
// web copies live in the public photo bucket under thumb/ and web/.
(function () {
  'use strict';
  var cfgEl = document.getElementById('pgConfig');
  if (!cfgEl) return;
  var cfg = JSON.parse(cfgEl.textContent || '{}');
  var NAME = cfg.name || 'Photo';
  var strip = JSON.parse((document.getElementById('pgStrip') || {}).textContent || '[]');
  var grid = document.querySelector('[data-pg-grid]'), caption = document.querySelector('[data-pg-caption]');
  var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-pg-year]'));
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cache = {}, current = [], idx = 0, shownYear = null;

  // ------------------------------------------------------------ one year at a time
  function showYear(year, push) {
    var y = cfg.years.filter(function (x) { return x.year === year && x.list; })[0];
    if (!y) return;
    shownYear = year;
    buttons.forEach(function (b) { var on = b.getAttribute('data-pg-year') === year; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    caption.innerHTML = '<strong>' + esc(year) + '</strong> · ' + esc(y.count) + ' photos' + (y.caption ? ' · ' + esc(y.caption) : '') + (y.credit ? ' <span class="pg-credit">Photos by ' + esc(y.credit) + '</span>' : '');
    if (push) history.replaceState(null, '', '?year=' + year + '#pgYears');
    grid.setAttribute('aria-busy', 'true');
    load(y).then(function (list) {
      if (shownYear !== year) return;
      var items = list.photos.map(function (p) {
        return { thumb: cfg.web + 'thumb/' + list.base + p[0], web: cfg.web + 'web/' + list.base + p[0], w: p[1], h: p[2], year: year };
      });
      grid.innerHTML = items.map(function (p, i) {
        return '<button type="button" class="pg-grid__item" data-pg-g="' + i + '"><img src="' + esc(p.thumb) + '" width="' + p.w + '" height="' + p.h + '" alt="' + esc(NAME) + ' ' + esc(year) + ', photo ' + (i + 1) + '" loading="lazy"></button>';
      }).join('');
      grid.removeAttribute('aria-busy');
      grid.onclick = function (e) { var b = e.target.closest('[data-pg-g]'); if (b) open(items, +b.getAttribute('data-pg-g')); };
    }).catch(function () {
      grid.removeAttribute('aria-busy');
      grid.innerHTML = '<p class="pg-note">These photos didn’t load. Check your connection and tap the year again.</p>';
    });
  }
  function load(y) {
    if (!cache[y.year]) cache[y.year] = fetch(y.list).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    cache[y.year].catch(function () { delete cache[y.year]; });
    return cache[y.year];
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { showYear(b.getAttribute('data-pg-year'), true); }); });
  document.querySelectorAll('[data-pg-jump]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault(); showYear(a.getAttribute('data-pg-jump'), true);
      document.getElementById('pgYears').scrollIntoView({ behavior: 'smooth' });
    });
  });
  var asked = new URLSearchParams(location.search).get('year');
  var first = cfg.years.filter(function (x) { return x.list; })[0];
  var start = cfg.years.some(function (x) { return x.year === asked && x.list; }) ? asked : first && first.year;
  if (start) showYear(start, false);
  if (asked && start === asked) document.getElementById('pgYears').scrollIntoView();

  // the strip at the top
  var stripEl = document.querySelector('[data-pg-strip]');
  if (stripEl) stripEl.addEventListener('click', function (e) { var b = e.target.closest('[data-pg-i]'); if (b) open(strip, +b.getAttribute('data-pg-i')); });

  // ------------------------------------------------------------ full-size viewer (same look as the race photo search)
  var viewer = null, lastFocus = null;
  function open(items, i) {
    current = items; idx = i; lastFocus = document.activeElement;
    if (!viewer) {
      viewer = document.createElement('div');
      viewer.className = 'ps-viewer';
      viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-modal', 'true'); viewer.setAttribute('aria-label', 'Photo viewer');
      viewer.innerHTML = '<img class="ps-viewer__img" alt=""><div class="ps-viewer__bar"><span class="ps-viewer__count"></span>' +
        '<button type="button" class="ps-viewer__dl pg-share">Share</button><a class="ps-viewer__dl" target="_blank" rel="noopener">Open full size</a>' +
        '<button type="button" class="ps-viewer__close" aria-label="Close">×</button></div>' +
        '<button type="button" class="ps-viewer__nav ps-viewer__prev" aria-label="Previous photo">‹</button><button type="button" class="ps-viewer__nav ps-viewer__next" aria-label="Next photo">›</button>';
      document.body.append(viewer);
      viewer.querySelector('.ps-viewer__close').addEventListener('click', close);
      viewer.querySelector('.ps-viewer__prev').addEventListener('click', function () { step(-1); });
      viewer.querySelector('.ps-viewer__next').addEventListener('click', function () { step(1); });
      viewer.querySelector('.pg-share').addEventListener('click', share);
      viewer.addEventListener('click', function (e) { if (e.target === viewer) close(); });
      document.addEventListener('keydown', function (e) {
        if (!viewer.classList.contains('is-open')) return;
        if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
      });
      var x0 = null;
      viewer.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      viewer.addEventListener('touchend', function (e) { if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); x0 = null; });
    }
    show(); viewer.classList.add('is-open'); document.body.style.overflow = 'hidden';
    viewer.querySelector('.ps-viewer__close').focus();
  }
  function show() {
    var p = current[idx], img = viewer.querySelector('.ps-viewer__img');
    img.src = p.web; img.alt = NAME + ' ' + p.year + ', photo ' + (idx + 1) + ' of ' + current.length;
    viewer.querySelector('.ps-viewer__count').textContent = (idx + 1) + ' of ' + current.length + ' · ' + p.year;
    viewer.querySelector('a.ps-viewer__dl').href = p.web;
    // load the next one early so swiping feels instant
    var n = current[(idx + 1) % current.length]; if (n) { var pre = new Image(); pre.src = n.web; }
  }
  function step(d) { idx = (idx + d + current.length) % current.length; show(); }
  function close() { viewer.classList.remove('is-open'); document.body.style.overflow = ''; if (lastFocus) lastFocus.focus(); }
  function share() {
    var p = current[idx], b = viewer.querySelector('.pg-share');
    var url = location.origin + location.pathname + '?year=' + p.year;
    var data = { title: NAME + ' ' + p.year, text: NAME + ' ' + p.year, url: url };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () {
      b.textContent = 'Link copied'; setTimeout(function () { b.textContent = 'Share'; }, 1800);
    }).catch(function () { window.prompt('Copy this link:', url); });
  }
})();
