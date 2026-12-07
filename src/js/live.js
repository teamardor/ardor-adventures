// /live/: one page that changes with the calendar. The build embeds the next few races (#liveFeed);
// this script picks the mode from the visitor's clock (Pacific time), so it switches on race morning
// without a rebuild:
//   race day   today is a race day: Now/Next schedule, live results, alerts
//   after      a race finished in the last few days: thank you, results, photos
//   race week  a race is 7 days away or less: countdown, plan, pickup, find your bib
//   countdown  everything else: the next race's countdown, key dates, what race day looks like here
// Race-day alerts come from the AWS API when data/site.json api.enabled is true.
(function () {
  var app = document.getElementById('liveApp');
  var feedEl = document.getElementById('liveFeed');
  if (!app || !feedEl) return;
  var feed = JSON.parse(feedEl.textContent || '{}');
  var events = feed.events || [];
  var AFTER_DAYS = 4;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // ------------------------------------------------------------------ helpers
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pacific = function () {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, mins: Number(p.hour) * 60 + Number(p.minute) };
  };
  var dayNum = function (d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000; };
  var daysBetween = function (a, b) { return dayNum(b) - dayNum(a); };
  var longDate = function (d) { var x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))); return DAYS[x.getUTCDay()] + ', ' + MONTHS[x.getUTCMonth()] + ' ' + x.getUTCDate(); };
  var shortDate = function (d) { return MONTHS[+d.slice(5, 7) - 1].slice(0, 3) + ' ' + +d.slice(8, 10); };
  var clock = function (iso) { var h = +iso.slice(11, 13), m = iso.slice(14, 16); return (h % 12 || 12) + ':' + m + (h < 12 ? ' AM' : ' PM'); };
  var toMins = function (t) { var m = /^(\d{1,2}):(\d{2})\s*([AP])M/i.exec(t || ''); return m ? (+m[1] % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + +m[2] : null; };
  var inDays = function (n) { return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; };
  var regState = function (e, today) {
    if (!e.register) return null;
    if (e.regOpens && today < e.regOpens) return { open: false, text: 'Registration opens ' + shortDate(e.regOpens) };
    if (e.regCloses && today > e.regCloses.slice(0, 10)) return { open: false, text: 'Registration closed' };
    return { open: true };
  };
  var btn = function (href, label, cls, ext) { return href ? '<a class="btn ' + cls + '" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + esc(label) + '</a>' : ''; };
  var where = function (e) { return e.location ? [e.location.name, e.location.city].filter(Boolean).join(', ') : ''; };

  // ------------------------------------------------------------------ mode
  function pick(now) {
    var t = now.date;
    for (var i = 0; i < events.length; i++) { var e = events[i]; if (t >= e.date && t <= (e.endDate || e.date)) return { mode: 'raceday', ev: e }; }
    for (i = 0; i < events.length; i++) { e = events[i]; var since = daysBetween(e.endDate || e.date, t); if (since > 0 && since <= AFTER_DAYS) return { mode: 'after', ev: e, past: true }; }
    var last = feed.last;
    if (last && last.date && daysBetween(last.date, t) > 0 && daysBetween(last.date, t) <= AFTER_DAYS) return { mode: 'after', last: last };
    var next = events.filter(function (x) { return x.date > t; });
    if (next[0] && daysBetween(t, next[0].date) <= 7) return { mode: 'week', ev: next[0] };
    return next[0] ? { mode: 'countdown', ev: next[0] } : { mode: 'none' };
  }
  // the moment the countdown runs to: the first start, or the start of race day when no times are set yet
  var target = function (e) { return Date.parse(e.start || e.date + 'T00:00:00-08:00'); };

  // ------------------------------------------------------------------ pieces
  function countdownHtml(e) {
    var unit = function (k, l) { return '<div class="cd__unit"><span class="cd__num" data-cd="' + k + '">–</span><span class="cd__label">' + l + '</span></div>'; };
    return '<div class="cd" data-cd-target="' + target(e) + '" role="timer" aria-label="Time until the start">' +
      unit('d', 'days') + (e.start ? unit('h', 'hours') + unit('m', 'min') + unit('s', 'sec') : '') + '</div>';
  }

  function hero(o, now) {
    var e = o.ev || o.last, img = e.image ? ' style="--live-img:url(\'' + esc(e.image) + '\');--c:' + esc(e.color) + '"' : ' style="--c:' + esc(e.color) + '"';
    var reg = o.ev && regState(o.ev, now.date), h = '';
    if (o.mode === 'raceday') {
      var startNote = upcomingStart(e);
      h = '<p class="live-hero__eyebrow live-hero__eyebrow--live"><span class="live-dot" aria-hidden="true"></span> Live · Race day</p>' +
        '<h1>' + esc(e.name) + '</h1><p class="live-hero__meta">' + esc(where(e)) + '</p>' +
        (startNote ? '<p class="live-hero__line">' + esc(startNote) + '</p>' : '') +
        // race morning: online registration stays open until registration.closes (e.g. 7:00 AM); the tent sign's QR lands here
        (e.register && e.regCloses && Date.now() < Date.parse(e.regCloses) ? '<p class="live-hero__line"><strong>Not registered yet?</strong> Online is open until ' + esc(clock(e.regCloses)) + ', and it costs less than at the tent.</p>' : '') +
        '<div class="live-hero__btns">' + (e.register && e.regCloses && Date.now() < Date.parse(e.regCloses) ? btn(e.register, 'Register now', 'btn-register btn-lg', true) + btn('#liveResults', 'Live results', 'btn-outline-light btn-lg') : btn('#liveResults', 'Live results', 'btn-register btn-lg')) + btn(e.url, 'Event info', 'btn-outline-light btn-lg') + '</div>';
    } else if (o.mode === 'after') {
      var name = o.last ? o.last.name + ' ' + o.last.year : e.name;
      var ph = o.last ? o.last.photos : null;
      h = '<p class="live-hero__eyebrow">Thank you, runners</p><h1>' + esc(name) + '</h1>' +
        (o.last && o.last.finishers ? '<p class="live-hero__line">' + o.last.finishers + ' finishers. ' + (o.last.final ? 'Results are final.' : 'Results are provisional for a few days.') + '</p>'
          : '<p class="live-hero__line">Results and photos are on their way.</p>') +
        '<div class="live-hero__btns">' + btn(o.last ? o.last.results : e.links.results, 'Results', 'btn-register btn-lg') +
        (ph ? btn(ph.url, ph.face ? 'Find your photos (bib, name or selfie)' : 'Find your photos', 'btn-outline-light btn-lg') : btn(e.links && e.links.photos, 'Photos', 'btn-outline-light btn-lg')) + '</div>';
    } else {
      h = '<p class="live-hero__eyebrow">' + (o.mode === 'week' ? 'Race week' : 'Next race') + '</p><h1>' + esc(e.name) + '</h1>' +
        '<p class="live-hero__meta">' + esc(longDate(e.date)) + (e.start ? ' · ' + esc(clock(e.start)) : '') + (where(e) ? ' · ' + esc(where(e)) : '') + '</p>' +
        countdownHtml(e) +
        (e.momentum ? '<p class="live-hero__line momentum-line"' + momAttrs(e) + '><span class="live-dot" aria-hidden="true"></span><span data-momentum-text>' + esc(e.momentum) + '</span></p>' : '') +
        (o.mode === 'countdown' && nextKeyDate(e, now) ? '<p class="live-hero__key"><strong>' + esc(shortDate(nextKeyDate(e, now).date)) + ':</strong> ' + esc(nextKeyDate(e, now).label) + '</p>' : '') +
        '<div class="live-hero__btns">' + (reg && reg.open ? btn(e.register, 'Register', 'btn-register btn-lg', true) : '') +
        btn(e.url, 'Event info', 'btn-outline-light btn-lg') + '</div>' +
        (reg && !reg.open ? '<p class="live-hero__note">' + esc(reg.text) + '</p>' : '');
    }
    return '<header class="live-hero"' + img + '><div class="container">' + h + '</div></header>';
  }

  function upcomingStart(e) {
    var now = Date.now(), next = (e.starts || []).filter(function (s) { return Date.parse(s.at) > now; })[0];
    if (next) { var min = Math.round((Date.parse(next.at) - now) / 60000); return next.name + ' starts ' + (min <= 90 ? 'in ' + min + ' min' : 'at ' + clock(next.at)); }
    return (e.starts || []).length ? 'All races are on course or finished.' : '';
  }
  function nextKeyDate(e, now) { return (e.keyDates || []).filter(function (k) { return k.date >= now.date; })[0] || null; }

  function keyDates(e, now) {
    var list = (e.keyDates || []).filter(function (k) { return k.date >= now.date; });
    if (!list.length) return '';
    var rows = list.map(function (k, i) {
      var n = daysBetween(now.date, k.date);
      return '<li class="' + (i === 0 ? 'is-next' : '') + '"><span class="kd__date">' + esc(shortDate(k.date)) + '</span><span class="kd__label">' + esc(k.label) + '</span><span class="kd__in">' + inDays(n) + '</span></li>';
    }).join('') + '<li class="is-race"><span class="kd__date">' + esc(shortDate(e.date)) + '</span><span class="kd__label">Race day</span><span class="kd__in">' + inDays(daysBetween(now.date, e.date)) + '</span></li>';
    return '<section class="section"><div class="container"><h2 class="section-title">Key dates for ' + esc(e.shortName) + '</h2><ol class="live-kd">' + rows + '</ol></div></section>';
  }

  function weekInfo(e) {
    var pickup = null;
    (e.schedule || []).forEach(function (g) { (g.items || []).forEach(function (it) { if (!pickup && /pick ?up|packet/i.test(it.title + ' ' + g.group)) pickup = it; }); });
    var cards = [];
    if (e.plan) cards.push(['Plan A or B', e.plan.current ? e.plan.current : 'We announce it ' + (e.plan.announce || 'before race day') + '.', e.links.courseMaps, 'Course maps']);
    if (pickup) cards.push(['Packet pickup', pickup.time + ': ' + pickup.title + (pickup.text ? '. ' + pickup.text : ''), e.links.schedule, 'Full schedule']);
    if (e.starts && e.starts.length) cards.push(['Start times', e.starts.map(function (s) { return s.name + ' ' + clock(s.at); }).join(' · '), !pickup && e.links.schedule, 'Full schedule']);
    if (e.location) cards.push(['Where', where(e), e.location.mapUrl, 'Open map']);
    if (e.links.startList) cards.push(['Find your bib', "Look yourself up on Who's Running.", e.links.startList, "Who's Running"]);
    if (!cards.length) return '';
    return '<section class="section"><div class="container"><h2 class="section-title">Race week: what to know</h2><div class="live-cards">' + cards.map(function (c) {
      return '<div class="live-card"><h3>' + esc(c[0]) + '</h3><p>' + esc(c[1]) + '</p>' + (c[2] ? '<a href="' + esc(c[2]) + '"' + (/^https?:/.test(c[2]) ? ' target="_blank" rel="noopener"' : '') + '>' + esc(c[3]) + ' →</a>' : '') + '</div>';
    }).join('') + '</div>' + (e.links.faq ? '<p class="mt-3">Questions? <a href="' + esc(e.links.faq) + '">Read the FAQ</a>.</p>' : '') + '</div></section>';
  }

  // Race morning at the coast: sunrise and tides (filled in by ArdorTide in site.js)
  // attributes for ArdorMomentum (site.js), which fills in the live count, deadlines and this week's sign-ups
  function momAttrs(e) {
    var m = e.momentumData; if (!m) return '';
    return ' data-momentum data-src="' + esc(m.src || '') + '" data-count="' + esc(m.count || '') + '" data-min="' + esc(m.min || '') +
      '" data-price-up="' + esc(m.priceUp || '') + '" data-shirt="' + esc(m.shirt || '') + '"';
  }

  function tideLine(e) {
    var c = e.coast;
    return '<div class="container"><p class="race-tide race-tide--live" data-race-tide data-date="' + esc(c.date) + '" data-station="' + esc(c.station) +
      '" data-lat="' + esc(c.lat) + '" data-lng="' + esc(c.lng) + '" data-place="' + esc(c.place || '') + '" hidden></p></div>';
  }

  function raceDay(e, now) {
    var items = [];
    (e.schedule || []).forEach(function (g) { (g.items || []).forEach(function (it) { items.push({ t: toMins(it.time), time: it.time, title: it.title, text: it.text }); }); });
    var nowIdx = -1, nextIdx = -1;
    items.forEach(function (it, i) { if (it.t != null && it.t <= now.mins) nowIdx = i; if (nextIdx < 0 && it.t != null && it.t > now.mins) nextIdx = i; });
    var sched = items.length ? '<ol class="live-sched">' + items.map(function (it, i) {
      var tag = i === nowIdx ? '<span class="live-sched__tag is-now">Now</span>' : i === nextIdx ? '<span class="live-sched__tag">Next · in ' + (it.t - now.mins) + ' min</span>' : '';
      return '<li class="' + (i === nowIdx ? 'is-now' : i === nextIdx ? 'is-next' : i < nowIdx ? 'is-done' : '') + '"><span class="live-sched__time">' + esc(it.time) + '</span><span><strong>' + esc(it.title) + '</strong>' + tag + (it.text ? '<small>' + esc(it.text) + '</small>' : '') + '</span></li>';
    }).join('') + '</ol>' : '';
    var results = e.rr ? '<div class="rr-box" data-rr-event="' + esc(e.rr) + '" data-rr-view="live"><p class="rr-loading">Reeling in live results…</p></div>' +
      '<p class="small mt-2">Results not loading? <a href="https://my.raceresult.com/' + esc(e.rr) + '/" target="_blank" rel="noopener">Open them on RACE|RESULT</a>.</p>'
      : '<p>Live results will appear here as runners finish.</p>';
    return '<section class="section"><div class="container live-day">' +
      (sched ? '<div class="live-day__sched"><h2 class="section-title">Today</h2>' + sched + '</div>' : '') +
      '<div class="live-day__results" id="liveResults"><h2 class="section-title">Live results</h2>' + results + '</div></div></section>';
  }

  function comingUp(skip, now) {
    var list = events.filter(function (e) { return e !== skip && e.date > now.date; }).slice(0, 3);
    if (!list.length) return '';
    return '<section class="section section--tint"><div class="container"><h2 class="section-title">' + (skip && skip.date > now.date ? 'Also coming up' : 'Coming up') + '</h2><div class="live-next">' + list.map(function (e) {
      var r = regState(e, now.date), n = daysBetween(now.date, e.date);
      return '<article class="live-next__item" style="--c:' + esc(e.color) + '">' + (e.image ? '<a href="' + esc(e.url) + '" class="live-next__img"><img src="' + esc(e.image) + '" alt="" loading="lazy"></a>' : '') +
        '<div class="live-next__body"><p class="live-next__days"><strong>' + n + '</strong> ' + (n === 1 ? 'day' : 'days') + ' to go</p><h3><a href="' + esc(e.url) + '">' + esc(e.name) + '</a></h3>' +
        '<p class="live-next__meta">' + esc(longDate(e.date)) + (e.location && e.location.city ? ' · ' + esc(e.location.city) : '') + '</p>' +
        (e.momentum ? '<p class="small mb-2"' + momAttrs(e) + '><span data-momentum-text>' + esc(e.momentum) + '</span></p>' : '') +
        (r && r.open ? btn(e.register, 'Register', 'btn-register btn-sm', true) : r ? '<p class="small mb-0">' + esc(r.text) + '</p>' : '') + '</div></article>';
    }).join('') + '</div></div></section>';
  }

  function justFinished(o) {
    var l = feed.last;
    if (!l || o.mode === 'after') return '';
    return '<section class="section"><div class="container"><div class="live-last" style="--c:' + esc(l.color) + '">' +
      '<div><p class="live-last__eyebrow">Just finished</p><h2>' + esc(l.name) + ' ' + esc(l.year) + '</h2>' +
      (l.finishers ? '<p>' + l.finishers + ' finishers' + (l.photos ? (l.photos.face ? '. Find your photos by bib, name or a selfie.' : '. Photos are up.') : '.') + '</p>' : '') + '</div>' +
      '<div class="live-last__btns">' + btn(l.results, 'Results', 'btn-navy') + (l.photos ? btn(l.photos.url, 'Find your photos', 'btn-outline-dark') : '') + '</div></div></div></section>';
  }

  function teaser() {
    var t = [
      ['Live results', 'Results by race as runners finish, sent straight from the timing tent.'],
      ['Today’s schedule', 'What’s happening now and next, from pickup to awards.'],
      ['Find a runner', 'Look up a friend by name or bib and see their finish.'],
      ['Your photos', 'Free, usually within 48 hours. Search by bib, name or a selfie.'],
    ];
    return '<section class="section section--dark"><div class="container"><p class="eyebrow">On race morning</p><h2 class="section-title">This page goes live</h2>' +
      '<p class="lead-copy">Bookmark it. On race morning this page switches to the day’s schedule and live results, for runners and everyone cheering from home.</p><div class="live-teaser">' +
      t.map(function (x) { return '<div><h3>' + esc(x[0]) + '</h3><p>' + esc(x[1]) + '</p></div>'; }).join('') + '</div></div></section>';
  }

  // ------------------------------------------------------------------ render
  var current = '';
  function render() {
    var now = pacific(), o = pick(now);
    var key = o.mode + ':' + ((o.ev && o.ev.slug) || (o.last && o.last.name) || '') + ':' + (o.mode === 'raceday' ? now.mins : now.date);
    if (key === current) return;
    // race day re-renders each minute for Now/Next, but the results embed must stay put
    if (o.mode === 'raceday' && current.indexOf('raceday:' + o.ev.slug) === 0) { refreshRaceDay(o.ev, now); current = key; return; }
    current = key;
    var html = '';
    if (o.mode === 'none') html = '<header class="page-hero"><div class="container"><h1>Race day live</h1><p class="lead">New race dates are on the way.</p></div></header>' + justFinished(o);
    else {
      html = hero(o, now) + '<div id="liveAlerts" class="container live-alerts" hidden></div>';
      if ((o.mode === 'raceday' || o.mode === 'week') && o.ev && o.ev.coast) html += tideLine(o.ev);
      if (o.mode === 'raceday') html += raceDay(o.ev, now) + comingUp(o.ev, now);
      else if (o.mode === 'after') html += comingUp(null, now);
      else if (o.mode === 'week') html += weekInfo(o.ev) + keyDates(o.ev, now) + comingUp(o.ev, now) + justFinished(o);
      else html += keyDates(o.ev, now) + comingUp(o.ev, now) + justFinished(o) + teaser();
    }
    app.innerHTML = html;
    if (window.ArdorTide) window.ArdorTide.all(app);
    if (window.ArdorMomentum) window.ArdorMomentum.all(app);
    if (o.mode === 'raceday' && window.ArdorRR) window.ArdorRR.init(app.querySelectorAll('[data-rr-event]'));
    tick();
    startAlerts();
  }
  function refreshRaceDay(e, now) {
    var fresh = document.createElement('div');
    fresh.innerHTML = raceDay(e, now);
    var a = app.querySelector('.live-day__sched'), b = fresh.querySelector('.live-day__sched');
    if (a && b) a.replaceWith(b);
    var line = app.querySelector('.live-hero__line'), s = upcomingStart(e);
    if (line && s) line.textContent = s;
  }

  // countdown numbers, every second
  function tick() {
    var cd = app.querySelector('[data-cd-target]');
    if (!cd) return;
    var left = Math.max(0, Number(cd.dataset.cdTarget) - Date.now());
    var set = function (k, v) { var el = cd.querySelector('[data-cd="' + k + '"]'); if (el) el.textContent = k === 'd' ? v : String(v).padStart(2, '0'); };
    var s = Math.floor(left / 1000);
    if (cd.querySelector('[data-cd="h"]')) { set('d', Math.floor(s / 86400)); set('h', Math.floor(s % 86400 / 3600)); set('m', Math.floor(s % 3600 / 60)); set('s', s % 60); }
    else set('d', Math.max(0, Math.ceil(left / 86400000)));
  }

  // race-day alerts from the API: [{ level: "info|warning|danger", text }]
  var alertsTimer = null;
  function startAlerts() {
    var api = app.dataset.api;
    if (!api || alertsTimer) { loadAlerts(); return; }
    loadAlerts();
    alertsTimer = setInterval(loadAlerts, 60000);
  }
  function loadAlerts() {
    var box = document.getElementById('liveAlerts'), api = app.dataset.api;
    if (!box || !api) return;
    fetch(api + '/alerts', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (list) {
      box.innerHTML = '';
      (list || []).forEach(function (al) {
        var d = document.createElement('div');
        d.className = 'alert alert-' + (/^(info|warning|danger)$/.test(al.level) ? al.level : 'info');
        d.textContent = al.text;
        box.append(d);
      });
      box.hidden = !list || !list.length;
    }).catch(function () {});
  }

  // ?preview=2027-01-02T08:40 shows the page as it will look then (testing only; the clock keeps running)
  var pv = new URLSearchParams(location.search).get('preview');
  if (pv && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(pv)) {
    var shift = Date.parse(pv.length > 10 ? pv + ':00-08:00' : pv + 'T08:00:00-08:00') - Date.now();
    var RealDate = Date;
    var Fake = function (a) { return arguments.length ? new (Function.prototype.bind.apply(RealDate, [null].concat([].slice.call(arguments))))() : new RealDate(RealDate.now() + shift); };
    Fake.now = function () { return RealDate.now() + shift; }; Fake.parse = RealDate.parse; Fake.UTC = RealDate.UTC; Fake.prototype = RealDate.prototype;
    window.Date = Fake;
  }

  render();
  setInterval(tick, 1000);
  setInterval(render, 30000);
})();
