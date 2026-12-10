// Big screen / LED wall loop. Before the first start: welcome + countdown, announcements, course flyovers,
// start times. Once racing: latest finishers, leaderboards, announcements, countdown to any start still to come.
// /screen?names=1 also flashes "Here comes <name>" from the announcer timing point.
(function () {
  var stage = document.getElementById('stage'), ticker = document.getElementById('ticker');
  var flying = null, flyReady = null, flyBox = document.createElement('div'); flyBox.style.cssText = 'position:absolute;inset:0';
  var cfg, board = { races: [], latest: [] }, anns = [], i = 0, timer = null;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var get = function (u) { return fetch(u, { cache: 'no-store' }).then(function (r) { return r.json(); }); };
  // ?clock=08:30 runs the screen as if it were that time (practice); the clock keeps ticking from there
  var fake = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get('clock') || ''), shift = 0;
  var pacific = function () {
    var v = realPacific(); if (fake && !shift) shift = (+fake[1] * 3600 + +fake[2] * 60) - v; return v + shift;
  };
  var realPacific = function () {
    var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return +p.hour * 3600 + +p.minute * 60 + +p.second;
  };
  var hm = function (t) { var a = t.split(':'); return +a[0] * 3600 + +a[1] * 60; };
  var clock12 = function (t) { var a = t.split(':'), h = +a[0]; return (h % 12 || 12) + ':' + a[1] + (h < 12 ? ' AM' : ' PM'); };
  var nextStart = function () { var now = pacific(); return cfg.races.filter(function (r) { return hm(r.start) > now; }).sort(function (a, b) { return hm(a.start) - hm(b.start); })[0] || null; };
  var started = function () { var now = pacific(); return cfg.races.some(function (r) { return hm(r.start) <= now; }); };

  // ------------------------------------------------------------------ slides
  function slides() {
    var s = [], ns = nextStart(), racing = started();
    if (ns) s.push(countdownSlide(ns, racing));
    anns.forEach(function (a) { s.push(annSlide(a)); });
    if (racing && board.latest.length) s.push(finishersSlide());
    if (racing) board.races.filter(function (r) { return r.finishers; }).forEach(function (r) { s.push(leaderSlide(r)); });
    if (racing && board.latest.length) s.push(finishersSlide());
    if (!racing || s.length < 3) {
      var close = ns && hm(ns.start) - pacific() < 300; // last 5 minutes before a start: keep the countdown coming round, no flyovers
      if (!close) cfg.races.forEach(function (r) { var c = courseSlide(r); if (c) s.push(c); });
      s.push(startsSlide());
    }
    anns.forEach(function (a) { if (s.length > 4) s.push(annSlide(a)); }); // announcements come round twice in a long loop
    return s;
  }
  function countdownSlide(r, racing) {
    return { html: '<div class="slide bg"><div class="eyebrow">' + (racing ? 'Next start' : 'Welcome to the') + '</div><h1>' + (racing ? esc(r.name) + ' starts at ' + clock12(r.start) : esc(cfg.event.name)) + '</h1>' +
      (racing ? '' : '<p style="font-size:2.2vw;margin:.8vw 0 0">' + esc(r.name) + ' starts at ' + clock12(r.start) + '</p>') +
      '<div class="cd" data-cd="' + hm(r.start) + '"><div><strong data-u="h">0</strong><span>hours</span></div><div><strong data-u="m">00</strong><span>min</span></div><div><strong data-u="s">00</strong><span>sec</span></div></div></div>' };
  }
  function annSlide(a) { return { html: '<div class="slide"><div class="ann-bar"></div><div class="eyebrow">Announcement</div><div class="ann">' + esc(a.text) + '</div></div>', secs: cfg.screen.announceSeconds || 10 }; }
  function startsSlide() {
    return { html: '<div class="slide"><h2>Start times</h2><div class="sched">' + cfg.races.map(function (r) { return '<div style="--c:' + esc(r.color) + '"><strong>' + esc(r.name) + '</strong><span>' + clock12(r.start) + '</span></div>'; }).join('') + '</div></div>' };
  }
  // A race's course: flown live from the files on the Hub PC; if this computer can't, the recorded video of the same
  // course; if there is none, no slide. Never the other plan's course.
  var flyLive = true;
  function courseSlide(r) {
    var F = cfg.screen.flyover;
    if (F) {
      var c = F.courses.filter(function (x) { return x.race === r.name && (!F.hasPlans || x.plan === cfg.plan); })[0];
      if (c && flyLive && window.Flyover) return { fly: c.id, race: r, html: '<div class="slide fly"></div>' };
      if (c && F.videos[c.id]) return { video: true, html: '<div class="slide course fly"><video muted playsinline preload="auto" src="' + esc(F.videos[c.id]) + '"></video></div>' };
      if (F.hasPlans) return null;
    }
    return cfg.screen.videos[r.name] ? videoSlide(r) : null;
  }
  function videoSlide(r) {
    return { video: true, html: '<div class="slide course" style="--c:' + esc(r.color) + '"><video muted playsinline preload="auto" src="' + esc(cfg.screen.videos[r.name]) + '"></video><div class="label"><strong>' + esc(r.name) + ' course</strong><span>Starts at ' + clock12(r.start) + '</span></div></div>' };
  }
  function finishersSlide() {
    var color = function (n) { return (cfg.races.filter(function (r) { return r.name === n; })[0] || {}).color || '#F8B400'; };
    return { html: '<div class="slide"><h2>Just finished</h2><div class="fin">' + board.latest.slice(0, 10).map(function (r) {
      return '<div style="--c:' + esc(color(r.race)) + '"><strong>' + esc(r.name) + '</strong><small>' + esc(r.race) + (r.city ? ' · ' + esc(r.city) : '') + '</small><em>' + esc(r.time) + '</em></div>';
    }).join('') + '</div></div>' };
  }
  function leaderSlide(r) {
    var list = function (rows) { return '<ol>' + (rows.length ? rows.map(function (x, k) { return '<li><b>' + (k + 1) + '</b><span>' + esc(x.name) + '</span><em>' + esc(x.time) + '</em></li>'; }).join('') : '<li><span>Not in yet</span></li>') + '</ol>'; };
    return { html: '<div class="slide" style="border-top:.8vw solid ' + esc(r.color) + '"><h2>' + esc(r.name) + ' · ' + r.finishers + ' finished</h2><div class="lb"><div><h3>Women</h3>' + list(r.women) + '</div><div><h3>Men</h3>' + list(r.men) + '</div></div></div>' };
  }

  // ------------------------------------------------------------------ loop
  function show(forced) {
    clearTimeout(timer);
    var list = slides(); if (!list.length && !forced) return;
    var s = forced || list[i % list.length]; if (!forced) i++;
    var old = [].slice.call(stage.querySelectorAll('.slide'));
    stage.insertAdjacentHTML('beforeend', s.html);
    var el = stage.lastElementChild;
    requestAnimationFrame(function () { el.classList.add('on'); old.forEach(function (o) { o.classList.remove('on'); setTimeout(function () { o.remove(); }, 900); }); });
    tick();
    if (flying) { flying.stop(); flying = null; }
    if (s.fly) {
      el.appendChild(flyBox);
      var mine = timer = setTimeout(function () { flyLive = false; show(); }, 20000); // files never loaded: move on
      var fail = function (e) { if (timer !== mine) return; console.warn('flyover:', e.message); flyLive = false; show(courseSlide(s.race) || undefined); };
      flyReady = flyReady || window.Flyover.open(flyBox, cfg.screen.flyover.base); // loaded once, then reused
      flyReady.then(function (f) {
        if (timer !== mine) return; // another slide came up meanwhile
        clearTimeout(mine); flying = f; timer = mine = setTimeout(show, f.seconds(s.fly) * 1000 + 8000);
        f.play(s.fly, function () { if (timer === mine) show(); }, fail);
      }).catch(fail);
    } else if (s.video) {
      var v = el.querySelector('video'); var next = function () { if (v.dataset.done) return; v.dataset.done = 1; show(); };
      v.addEventListener('ended', next); v.addEventListener('error', next);
      v.play().catch(next);
      timer = setTimeout(next, 90000); // never stall on a video
    } else timer = setTimeout(show, (s.secs || cfg.screen.slideSeconds || 12) * 1000);
  }
  function tick() {
    var now = pacific();
    var h = Math.floor(now / 3600) % 24, m = Math.floor(now % 3600 / 60); document.getElementById('clock').textContent = (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM');
    stage.querySelectorAll('[data-cd]').forEach(function (cd) {
      var left = Math.max(0, +cd.dataset.cd - now);
      cd.querySelector('[data-u="h"]').textContent = Math.floor(left / 3600);
      cd.querySelector('[data-u="m"]').textContent = String(Math.floor(left % 3600 / 60)).padStart(2, '0');
      cd.querySelector('[data-u="s"]').textContent = String(left % 60).padStart(2, '0');
    });
  }
  function renderTicker() {
    if (!board.latest.length) { ticker.hidden = true; return; }
    var t = board.latest.slice(0, 15).map(function (r) { return esc(r.name) + ' ' + esc(r.time); }).join('  •  ');
    ticker.innerHTML = '<b>Just finished</b><span class="t-in">' + t + '  •  ' + t + '  •  </span>';
    ticker.hidden = false;
  }

  // ------------------------------------------------------------------ announcer names (optional here)
  var names = new URLSearchParams(location.search).get('names') === '1', queue = [], busy = false;
  function approach(p) { if (!names) return; queue.push(p); if (!busy) nextName(); }
  function nextName() {
    var p = queue.shift(), box = document.getElementById('approach');
    if (!p) { busy = false; box.hidden = true; return; }
    busy = true; document.getElementById('who').textContent = p.first; document.getElementById('what').textContent = [p.race, p.city].filter(Boolean).join(' · ');
    box.hidden = false; setTimeout(nextName, queue.length > 3 ? 1800 : 3500);
  }

  // ------------------------------------------------------------------ start
  get('/api/config').then(function (c) {
    cfg = c; anns = c.announcements || [];
    document.getElementById('ev').textContent = c.event.name;
    return get('/api/board');
  }).then(function (b) { board = b; renderTicker(); show(); setInterval(tick, 1000); });
  var es = new EventSource('/api/stream');
  es.addEventListener('board', function () { get('/api/board').then(function (b) { board = b; renderTicker(); }); });
  es.addEventListener('plan', function (e) { cfg.plan = JSON.parse(e.data).plan; if (stage.querySelector('.fly')) show(); }); // plan changed: drop the old course now
  es.addEventListener('announce', function (e) {
    var known = anns.map(function (a) { return a.id; });
    anns = JSON.parse(e.data);
    var fresh = anns.filter(function (a) { return known.indexOf(a.id) < 0; }).pop();
    if (fresh) show(annSlide(fresh)); // a new announcement goes up right away
  });
  es.addEventListener('approach', function (e) { approach(JSON.parse(e.data)); });
  setTimeout(function () { location.reload(); }, 6 * 3600 * 1000); // fresh start every few hours
})();
