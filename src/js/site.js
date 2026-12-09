// Small site-wide behaviours. No dependencies besides Bootstrap's bundle.
(function () {
  // Navbar shadow after scrolling
  var nav = document.querySelector('.site-nav');
  if (nav) {
    var onScroll = function () { nav.classList.toggle('scrolled', window.scrollY > 20); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // Main menu on desktop: dropdowns open on hover (with a short delay so passing over doesn't flicker),
  // still open with a click or the keyboard; clicking the top item itself (e.g. "Events") goes to its page.
  var desktop = window.matchMedia('(min-width: 992px)');
  var hoverable = window.matchMedia('(hover: hover)');
  if (window.bootstrap && nav) {
    nav.querySelectorAll('.navbar-nav > .dropdown').forEach(function (item) {
      var toggle = item.querySelector('.dropdown-toggle');
      var dd = bootstrap.Dropdown.getOrCreateInstance(toggle);
      var openT, closeT;
      item.addEventListener('mouseenter', function () {
        if (!desktop.matches || !hoverable.matches) return;
        clearTimeout(closeT); openT = setTimeout(function () { dd.show(); }, 90);
      });
      item.addEventListener('mouseleave', function () {
        if (!desktop.matches || !hoverable.matches) return;
        clearTimeout(openT); closeT = setTimeout(function () { dd.hide(); toggle.blur(); }, 220);
      });
      toggle.addEventListener('click', function (e) {
        // mouse click on desktop: the menu is already open from hovering, so follow the link
        if (desktop.matches && hoverable.matches && e.detail > 0 && toggle.getAttribute('href') && toggle.getAttribute('href') !== '#') {
          e.preventDefault(); e.stopPropagation(); window.location.href = toggle.getAttribute('href');
        }
      }, true);
    });
  }

  // Phone menu: close the slide-in panel when a link inside it is followed
  var panel = document.getElementById('siteMenu');
  if (panel && window.bootstrap) {
    panel.addEventListener('click', function (e) {
      var a = e.target.closest('a[href]');
      if (a && !a.classList.contains('dropdown-toggle') && !desktop.matches) bootstrap.Offcanvas.getOrCreateInstance(panel).hide();
    });
  }

  // Event sub-menu scrolls sideways on phones: bring the current page's tab into view,
  // and fade the right edge until the end is reached
  var activeTab = document.querySelector('.event-subnav .nav-link.active');
  if (activeTab) {
    var bar = activeTab.closest('.nav');
    bar.scrollLeft = activeTab.offsetLeft - (bar.clientWidth - activeTab.offsetWidth) / 2;
    var sub = bar.closest('.event-subnav');
    var atEnd = function () { sub.classList.toggle('is-scrolled-end', bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 4); };
    bar.addEventListener('scroll', atEnd, { passive: true }); atEnd();
  }

  // Countdown labels: keep "N days to go" correct even if the page was built days ago
  document.querySelectorAll('[data-countdown]').forEach(function (el) {
    var p = el.dataset.countdown.split('-').map(Number);
    var race = new Date(p[0], p[1] - 1, p[2]);
    var now = new Date(); now.setHours(0, 0, 0, 0);
    var days = Math.round((race - now) / 86400000);
    if (days > 1) el.textContent = days + ' days to go';
    else if (days === 1) el.textContent = 'Tomorrow!';
    else if (days === 0) el.textContent = 'Race day!';
    else el.hidden = true;
  });

  // Text filter: <input data-filter-target=".item" data-filter-empty="#msg">; items carry data-filter-text.
  // Every typed word must match ("shamrock 2024"); year chips matching a typed year are highlighted.
  document.querySelectorAll('[data-filter-target]').forEach(function (input) {
    var items = document.querySelectorAll(input.dataset.filterTarget);
    var empty = input.dataset.filterEmpty && document.querySelector(input.dataset.filterEmpty);
    var apply = function () {
      var words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      var shown = 0;
      items.forEach(function (it) {
        var text = (it.dataset.filterText || it.textContent).toLowerCase();
        var ok = words.every(function (w) { return text.indexOf(w) !== -1; });
        it.hidden = !ok;
        if (ok) shown++;
        it.querySelectorAll('.year-chips a').forEach(function (a) {
          a.classList.toggle('match', words.indexOf(a.textContent.trim()) !== -1);
        });
      });
      if (empty) empty.hidden = shown > 0;
    };
    input.addEventListener('input', apply);
    var q = new URLSearchParams(location.search).get('q');
    if (q) { input.value = q; apply(); }
  });


  // Registration momentum line (event overview, "Next up" cards, /live/): "155 runners registered" plus one of
  //   a deadline within 7 days ("price goes up in 3 days"; shirts only when no price change is coming), or
  //   this week's sign-ups ("23 joined this week", 5 or more).
  // The count comes from the live start list (data-src, every 5 minutes) or the build (data-count); under data-min it's
  // left out ("Registration is open"). Markup: [data-momentum] with a [data-momentum-text] inside.
  window.ArdorMomentum = (function () {
    var today = function () {
      var p = {};
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day;
    };
    var days = function (a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5); };
    function text(total, week, el) {
      var t = today(), min = +el.getAttribute('data-min') || 0, up = el.getAttribute('data-price-up'), shirt = el.getAttribute('data-shirt');
      var extra = null;
      if (up) { var d = days(t, up); if (d >= 1 && d <= 7) { extra = d === 1 ? 'price goes up tomorrow' : 'price goes up in ' + d + ' days'; } }
      // shirts only when no price change is coming: the price affects everyone
      if (shirt && !extra) { var s = days(t, shirt); if (s >= 0 && s <= 7) extra = s === 0 ? 'last day to order a shirt' : s === 1 ? 'shirt orders close tomorrow' : 'shirt orders close in ' + s + ' days'; }
      if (!extra && week >= 5) extra = week + ' joined this week';
      var head = total >= min && total > 0 ? total.toLocaleString('en-US') + ' runners registered' : 'Registration is open';
      return head + (extra ? ' · ' + extra : '');
    }
    function one(el) {
      if (el.getAttribute('data-momentum-done')) return;
      el.setAttribute('data-momentum-done', '1');
      var put = function (total, week) { var t = el.querySelector('[data-momentum-text]'); if (t) t.textContent = text(total, week, el); };
      var src = el.getAttribute('data-src'), count = +el.getAttribute('data-count') || 0;
      if (!src) return put(count, 0);
      fetch(src, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d && d.total) put(d.total, d.last7Days || 0); else put(count, 0); })
        .catch(function () { put(count, 0); });
    }
    function all(root) { (root || document).querySelectorAll('[data-momentum]').forEach(one); }
    all();
    return { all: all, text: text };
  })();


  // Race morning at the coast: sunrise (computed here) and the day's tides from NOAA, for events with a "coast"
  // block in their data file. Markup: <p data-race-tide data-date data-station data-lat data-lng data-place hidden>.
  // Used on the event overview and on /live/ in race week (live.js calls ArdorTide.all after it draws).
  window.ArdorTide = (function () {
    var rad = Math.PI / 180;
    var clock = function (d) { return d.toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }); };
    var hhmm = function (t) { var h = +t.slice(11, 13); return (h % 12 || 12) + ':' + t.slice(14, 16) + (h < 12 ? ' AM' : ' PM'); };
    var ft = function (v) { v = Math.round(v * 10) / 10; return (v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + ' ft'; };
    function sunrise(d, lat, lng) { // sunrise equation (NOAA/Meeus approximation, within a minute or two)
      var jd = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 12) / 864e5 + 2440587.5;
      var J = Math.ceil(jd - 2451545 + 0.0008) - lng / 360, M = (357.5291 + 0.98560028 * J) % 360;
      var C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
      var L = (M + C + 180 + 102.9372) % 360, Jt = 2451545 + J + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
      var sd = Math.sin(L * rad) * Math.sin(23.4397 * rad), cd = Math.cos(Math.asin(sd));
      var w = Math.acos((Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sd) / (Math.cos(lat * rad) * cd)) / rad;
      return new Date((Jt - w / 360 - 2440587.5) * 864e5);
    }
    function one(el) {
      var d = el.getAttribute('data-date'), st = el.getAttribute('data-station');
      if (!d || !st || el.getAttribute('data-done')) return;
      el.setAttribute('data-done', '1');
      var parts = ['sunrise ' + clock(sunrise(d, +el.getAttribute('data-lat'), +el.getAttribute('data-lng')))];
      var show = function () { el.innerHTML = '<strong>Race morning at ' + (el.getAttribute('data-place') || 'the coast') + ':</strong> ' + parts.join(' · '); el.hidden = false; };
      fetch('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=ardoradventures.com&station=' + encodeURIComponent(st) +
        '&datum=MLLW&time_zone=lst_ldt&units=english&interval=hilo&format=json&begin_date=' + d.replace(/-/g, '') + '&range=24')
        .then(function (r) { return r.json(); })
        .then(function (j) {
          (j.predictions || []).filter(function (x) { return x.t.slice(11, 13) >= '05' && x.t.slice(11, 13) < '17'; }).forEach(function (x) {
            parts.push((x.type === 'H' ? 'high' : 'low') + ' tide ' + hhmm(x.t) + ' (' + ft(parseFloat(x.v)) + ')');
          });
          show();
        })
        .catch(show); // NOAA down: sunrise alone
    }
    function all(root) { (root || document).querySelectorAll('[data-race-tide]').forEach(one); }
    all();
    return { all: all, sunrise: function (d, lat, lng) { return clock(sunrise(d, lat, lng)); } };
  })();

  // Whale Watch Week banner (Oregon State Parks, late December): data/site.json whaleWatch.weeks, by Pacific date,
  // so it switches on and off by itself. "Hide" keeps it hidden for the rest of that week.
  (function () {
    var bar = document.querySelector('.whale-bar'), src = document.getElementById('whaleWeeks');
    if (!bar || !src) return;
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: '2-digit', day: '2-digit', year: 'numeric' })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    var md = p.month + '-' + p.day;
    var wk = (JSON.parse(src.textContent || '[]') || []).filter(function (w) { return md >= w.from && md <= w.to; })[0];
    if (!wk) return;
    var key = 'whaleHidden:' + p.year + '-' + wk.from;
    try { if (localStorage.getItem(key)) return; } catch (e) {}
    bar.querySelector('.whale-bar__text').textContent = wk.text;
    bar.hidden = false;
    bar.querySelector('.whale-bar__close').addEventListener('click', function () {
      bar.hidden = true; try { localStorage.setItem(key, '1'); } catch (e) {}
    });
  })();

  // "Welcome to our new website" note (data/site.json newSiteNotice): shows until its end date (Pacific), and "Hide" keeps it hidden.
  (function () {
    var bar = document.querySelector('.notice-bar');
    if (!bar) return;
    var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    if (today > bar.getAttribute('data-until')) return;
    try { if (localStorage.getItem('newSiteNoticeHidden')) return; } catch (e) {}
    bar.hidden = false;
    bar.querySelector('.whale-bar__close').addEventListener('click', function () {
      bar.hidden = true; try { localStorage.setItem('newSiteNoticeHidden', '1'); } catch (e) {}
    });
  })();

  // Registration that opens at a set time: buttons are built hidden with data-reg-opens and appear at that
  // moment (checked every 20 seconds), the "opens" note goes away, and the navbar Register points to the race.
  (function () {
    var els = document.querySelectorAll('[data-reg-opens], [data-reg-note]');
    if (!els.length) return;
    function check() {
      var left = 0;
      els.forEach(function (el) {
        var at = Date.parse(el.getAttribute('data-reg-opens') || el.getAttribute('data-reg-note'));
        if (Date.now() < at) { left++; return; }
        if (el.hasAttribute('data-reg-note')) el.hidden = true;
        else if (el.hasAttribute('data-reg-href')) { el.href = el.getAttribute('data-reg-href'); el.target = '_blank'; el.rel = 'noopener'; }
        else el.hidden = false;
      });
      if (left) setTimeout(check, 20000);
    }
    check();
  })();

  // Analytics: name the clicks that matter (register, donate, volunteer, sponsor) so Google Analytics can count them
  // per event and per spot on the page. gtag only exists on the live domain; elsewhere ?ga-debug logs to the console.
  // Never send names, emails or search words: only which event, what kind of action and where it was clicked.
  var debug = /[?&]ga-debug\b/.test(location.search);
  window.aaTrack = function (name, params) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params || {});
    if (debug) console.log('[aaTrack]', name, params || {});
  };
  (function () {
    var here = (location.pathname.match(/^\/events\/([^/]+)\//) || [])[1] || '';
    function kind(a) {
      var t = a.getAttribute('data-track');
      if (t) return t;
      var u;
      try { u = new URL(a.href, location.href); } catch (e) { return ''; }
      var h = u.hostname.replace(/^www\./, ''), p = u.pathname;
      if (/(^|\.)(runsignup|ultrasignup)\.com$/.test(h) || (h === 'ardor.run' && /-reg\b/.test(p))) return 'register';
      if (/donate/i.test(p)) return 'donate';
      if ((h === 'ardor.run' && /-vol\b/.test(p)) || /signupgenius\.com$/.test(h) || /\/volunteer\/$/.test(p)) return 'volunteer';
      if (/\/get-involved\/support-us\/$/.test(p) || /topic=sponsor/.test(u.search)) return 'sponsor';
      return '';
    }
    var names = { register: 'register_click', donate: 'donate_click', volunteer: 'volunteer_click', sponsor: 'sponsor_interest', partner: 'partner_click' };
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var k = kind(a);
      if (!names[k]) return;
      var spot = a.closest('[data-place]');
      var slug = a.getAttribute('data-event') || here || ((a.href.match(/ardor\.run\/([a-z0-9]+)-/) || [])[1] || '');
      window.aaTrack(names[k], {
        event_slug: slug,
        placement: spot ? spot.getAttribute('data-place') : (a.closest('header, .site-nav') ? 'menu' : a.closest('footer') ? 'footer' : 'page'),
        link_text: (a.textContent || '').trim().slice(0, 40),
        link_domain: a.hostname,
      });
    });
  })();

  // Two-sided picture (medal, plate): the Front / Back buttons, or a tap on the picture, switch sides
  document.querySelectorAll('[data-flip]').forEach(function (box) {
    function show(side) {
      box.querySelectorAll('[data-flip-side]').forEach(function (img) { img.classList.toggle('is-on', img.getAttribute('data-flip-side') === side); });
      box.querySelectorAll('[data-flip-to]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-flip-to') === side)); });
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-flip-to]');
      if (b) show(b.getAttribute('data-flip-to'));
      else if (e.target.matches('[data-flip-side]')) show(e.target.getAttribute('data-flip-side') === 'front' ? 'back' : 'front');
    });
  });

  // "Who's Running" stays out of the event menu until the live list has enough sign-ups (data-gate-min)
  (function () {
    var items = document.querySelectorAll('[data-gate-src]');
    if (!items.length) return;
    fetch(items[0].getAttribute('data-gate-src'), { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      items.forEach(function (li) { if (d && d.total >= +li.getAttribute('data-gate-min')) li.hidden = false; });
    }).catch(function () {});
  })();
})();
