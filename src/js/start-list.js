// Live start list: reads /data/live/<slug>/start-list.json (written every 5 minutes by the ArdorStartList
// Lambda from RunSignup) and draws the momentum band, races, where runners come from, who's running,
// teams and a searchable list. If the file is missing, the RACE|RESULT list below stays as the fallback.
(function () {
  'use strict';
  var app = document.getElementById('slApp');
  var cfgEl = document.getElementById('slConfig');
  if (!app || !cfgEl) return;
  var cfg = JSON.parse(cfgEl.textContent || '{}');
  if (!cfg.live) return;
  if (cfg.laps && cfg.laps.plate) app.classList.add('sl--storm');
  // Distance colors are the same at every event (bib bins, signs, tablets, LED)
  var COLORS = { '5k': '#0a7f3f', '10k': '#c8102e', half: '#6B3FA0', 'half-marathon': '#6B3FA0', 'half-walk': '#9B7BC8', 'kids-run': '#B7791F', marathon: '#1f2937', '9-miles': '#0369a1', '20k': '#0f766e', '30k': '#b45309', '50k': '#1f2937' };
  var LAPS = cfg.laps; // one-distance timed loop race (Super El Niño): laps instead of distances
  // the race's finisher plate as a panel ("startListLook": "storm-plate"): orange band, black field, loop outline
  var PLATE = LAPS && LAPS.plate, BAR = PLATE ? '#F26B1D' : '#1D4F91';
  var plate = function (field) { // markup: src/partials/storm-plate.html
    var w = document.createElement('div');
    w.innerHTML = document.getElementById('slPlate').innerHTML;
    w.querySelector('[data-plate-slot]').innerHTML = field;
    return w.innerHTML;
  };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var PAGE = 50;

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (n) { return Number(n).toLocaleString('en-US'); };
  var pct = function (a, b) { return b ? Math.round(a / b * 100) : 0; };
  var today = function () {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  };
  var days = function (from, to) { return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5); };
  var longDate = function (d) { return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+d.slice(5, 7) - 1] + ' ' + +d.slice(8, 10); };
  var short = function (d) { return MONTHS[+d.slice(5, 7) - 1] + ' ' + +d.slice(8, 10); };
  var ago = function (iso) {
    var m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago';
  };
  var bar = function (label, n, max, color, note) {
    return '<div class="sl-bar"><div class="sl-bar__label">' + esc(label) + '</div><div class="sl-bar__track"><span style="width:' +
      Math.max(2, pct(n, max)) + '%;background:' + color + '"></span></div><div class="sl-bar__n">' + num(n) + (note ? ' <small>' + esc(note) + '</small>' : '') + '</div></div>';
  };

  // last year's finishers, by name (accents, punctuation and case ignored). Runners under 18 show a last initial only,
  // so they never match. A registration isn't a finish: this uses the results, not last year's sign-ups.
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim(); };

  // a team or hometown row that filters the runner list
  var pickBtn = function (kind, value, n) {
    return '<button type="button" class="sl-pick" data-pick="' + kind + '" data-v="' + esc(value) + '"><span>' + esc(value) + '</span><b>' + num(n) + '</b></button>';
  };

  // Too few sign-ups for a list yet (the count stays private)
  function early() {
    var fb = document.getElementById('slFallback');
    if (fb) fb.hidden = true;
    var reg = cfg.regUrl ? '<a class="btn ' + (PLATE ? 'btn-gold' : 'btn-event btn-lg') + '" href="' + esc(cfg.regUrl) + '" target="_blank" rel="noopener">Register now</a>' : '';
    app.innerHTML = PLATE ? '<div class="sl-storm">' + plate('<p class="sl-plate__open">The log<br>is open</p>') + '<div class="sl-storm__side"><h2>Be one of the first names in the Storm Log</h2>' +
      '<p>The list shows up here once ' + num(cfg.minShown) + ' people have signed up. After the race, your laps and the day’s weather go in for good.</p>' + reg + '</div></div>'
      : '<div class="sl-early"><p class="sl-early__title">' + (cfg.untimed ? 'Be one of the first to sign up' : 'Be one of the first on the list') + '</p>' +
      '<p>This page fills in once ' + num(cfg.min) + ' people have signed up: ' + (LAPS ? 'names, hometowns and where everyone is coming from.' : 'names, hometowns, teams and who&#39;s back again.') + '</p>' + reg + '</div>';
    app.hidden = false;
  }

  function render(d, finished) {
    var races = d.races.map(function (r) { return { id: r.id, name: r.name, count: r.count, color: COLORS[r.id] || '#003366' }; });
    var raceMax = Math.max.apply(null, races.map(function (r) { return r.count; }).concat(1));
    var t = today(), h = [];
    var hasTeams = d.runners.some(function (r) { return r[5]; });
    var isBack = function (r) { return finished && !/\.$/.test(r[1]) && finished.has(norm(r[0] + ' ' + r[1])); };
    var backCount = finished ? d.runners.filter(isBack).length : 0;

    // 1. momentum
    var chips = [];
    if (cfg.date && t <= cfg.date) { var n = days(t, cfg.date); chips.push(n === 0 ? 'Race day!' : n + (n === 1 ? ' day' : ' days') + ' to go'); }
    if (!LAPS && cfg.regUrl && cfg.priceIncrease && t < cfg.priceIncrease) { var p = days(t, cfg.priceIncrease); chips.push('Price goes up ' + (p <= 1 ? 'tomorrow' : 'in ' + p + ' days') + ' (' + short(cfg.priceIncrease) + ')'); }
    if (LAPS && cfg.regUrl) {
      var up = LAPS.prices.filter(function (x) { return t < x; })[0];
      if (up) { var u = days(t, up); chips.push('Price goes up ' + (u <= 1 ? 'tomorrow' : 'in ' + u + ' days') + ' (' + short(up) + ')'); }
      LAPS.chips.forEach(function (c) { if (t <= c.until) chips.push(c.text); });
      // only when it's nearly full: "180 spots left" isn't news
      if (LAPS.cap && LAPS.cap - d.total <= LAPS.cap / 4) chips.push(d.total >= LAPS.cap ? 'Full' : num(LAPS.cap - d.total) + ' spots left');
    } else if (cfg.regUrl && cfg.shirtDeadline && t <= cfg.shirtDeadline) chips.push('Shirt orders close ' + short(cfg.shirtDeadline));
    var btns = '<div class="sl-hero__btns">' + (cfg.regUrl ? '<a class="btn btn-gold" href="' + esc(cfg.regUrl) + '" target="_blank" rel="noopener">Join them: register</a>' : '') +
      '<button type="button" class="btn ' + (PLATE ? 'btn-outline-dark' : 'btn-outline-light') + ' sl-share" data-share="">Share</button></div>';
    if (PLATE) {
      h.push('<div class="sl-storm">' + plate('<p class="sl-plate__n">' + num(d.total) + '</p><p class="sl-plate__label">in for ' + LAPS.hours + ' hours</p>') +
        '<div class="sl-storm__side">' + (d.last7Days >= 5 ? '<p class="sl-hero__lead"><strong>' + num(d.last7Days) + ' joined this week</strong></p>' : '') +
        '<ul class="sl-notices">' + chips.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' + btns + '</div></div>');
    } else h.push('<div class="sl-hero"><div class="sl-hero__total"><span class="sl-hero__n">' + num(d.total) + '</span><span class="sl-hero__label">' + esc(cfg.label || (LAPS ? 'in for ' + LAPS.hours + ' hours' : 'runners registered')) + '</span></div>' +
      '<div class="sl-hero__more">' +
      // same wording as the momentum line elsewhere: no comparison with last year on public pages
      (d.last7Days >= 5 ? '<p class="sl-hero__lead"><strong>' + num(d.last7Days) + ' joined this week</strong></p>' : '') +
      (backCount >= 5 ? '<p>' + num(backCount) + ' finished it in ' + esc(cfg.lastResults.year) + ' and are back again 👋</p>' : '') +
      (chips.length ? '<ul class="sl-chips">' + chips.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>' : '') +
      btns + '</div></div>');

    // 2. races
    if (LAPS) {
      h.push('<div class="sl-grid"><section class="sl-card"><h2>What the laps add up to</h2><p class="sl-big">One lap is about <strong>' + esc((+LAPS.lap).toFixed(1)) + ' miles</strong></p>' +
        '<ul class="sl-laps"><li><b>1</b><span>lap makes you a finisher</span></li>' +
        LAPS.rows.map(function (m) { return '<li><b>' + num(m.laps) + '</b><span>laps: ' + esc(m.label) + ' <small>' + esc(m.distance) + ' mi</small></span></li>'; }).join('') + '</ul>' +
        '<p class="sl-note">' + (LAPS.note ? esc(LAPS.note) + ' ' : '') + '<a href="' + esc(LAPS.courseUrl) + '">See the loop</a></p></section>');
    } else h.push('<div class="sl-grid"><section class="sl-card"><h2>' + (cfg.untimed ? 'Planning to run' : 'By race') + '</h2>' +
      races.map(function (r) { return bar(r.name, r.count, raceMax, r.color); }).join('') + '</section>');

    // 3. where from
    var from = '<section class="sl-card"><h2>Where they’re from</h2><p class="sl-big">' +
      (d.stateCount > 1 ? 'Runners from <strong>' + d.stateCount + ' states</strong>' : 'Runners from all over Oregon') +
      (d.countryCount > 1 ? ' and <strong>' + d.countryCount + ' countries</strong>' : '') + '</p>';
    if (d.farthest && d.farthest.length) from += '<p>Coming the farthest: <strong>' + d.farthest.map(esc).join('</strong> and <strong>') + '</strong></p>';
    from += '<ol class="sl-top">' + d.cities.map(function (c) { return '<li>' + pickBtn('city', c[0] + ', ' + c[1], c[2]) + '</li>'; }).join('') + '</ol>';
    if (d.locals) from += '<p class="sl-note">' + num(d.locals) + ' from right here in Lincoln County</p>';
    if (d.states.length > 1) from += '<p class="sl-states">' + d.states.map(function (s) { return '<span title="' + esc(s[1]) + '">' + esc(s[0]) + ' ' + num(s[2]) + '</span>'; }).join('') + '</p>';
    h.push(from + '</section>');

    // 4. who's running
    var who = '<section class="sl-card"><h2>Who’s running</h2>';
    var g = d.women + d.men;
    if (g) who += '<div class="sl-split" role="img" aria-label="' + pct(d.women, g) + '% women, ' + pct(d.men, g) + '% men"><span class="sl-split__w" style="width:' + pct(d.women, g) + '%">' + pct(d.women, g) + '% women</span><span class="sl-split__m">' + pct(d.men, g) + '% men</span></div>';
    if (d.ages) who += '<p>Ages <strong>' + d.ages.min + ' to ' + d.ages.max + '</strong> · typical runner ' + d.ages.median + '</p>';
    var bandMax = Math.max.apply(null, d.ageBands.map(function (b) { return b[1]; }).concat(1));
    who += d.ageBands.map(function (b) { return bar(b[0], b[1], bandMax, BAR); }).join('');
    h.push(who + '</section>');

    // 5. teams
    if (d.teams.length) {
      h.push('<section class="sl-card"><h2>Teams</h2><p class="sl-note mb-1">Tap a team to see who’s on it.</p><ol class="sl-top sl-top--teams">' + d.teams.map(function (x, i) {
        return '<li' + (i >= 8 ? ' hidden' : '') + '>' + pickBtn('team', x[0], x[1]) + '</li>'; }).join('') + '</ol>' +
        (d.teams.length > 8 ? '<button type="button" class="sl-more-teams">and ' + (d.teams.length - 8) + ' more</button>' : '') +
        (cfg.regUrl ? '<p class="sl-note">Bring your crew: start or join a team when you <a href="' + esc(cfg.regUrl) + '" target="_blank" rel="noopener">register</a>.</p>' : '') + '</section>');
    }
    h.push('</div>');

    // 6. find a runner
    h.push('<section class="sl-find" id="slFind">' + (PLATE ? document.getElementById('slLogHead').innerHTML : '<h2>Find a runner</h2>') + '<div class="sl-find__bar">' +
      '<input type="search" class="form-control" id="slQ" placeholder="Search by name, town or team" aria-label="Search the start list">' +
      (LAPS ? '' : '<div class="sl-filter" role="group" aria-label="Distance"><button type="button" class="active" data-r="">All</button>' +
      races.map(function (r, i) { return '<button type="button" data-r="' + i + '">' + esc(r.name) + '</button>'; }).join('') + '</div>') + '</div>' +
      '<div id="slPick" class="sl-pickbar" hidden></div><div class="table-responsive"><table class="table sl-table"><thead><tr><th>Name</th><th>Hometown</th>' + (LAPS ? '' : '<th>' + (cfg.untimed ? 'Planning' : 'Race') + '</th>') + (hasTeams ? '<th>Team</th>' : '') + '</tr></thead><tbody id="slRows"></tbody></table></div>' +
      '<p id="slCount" class="sl-note"></p><button type="button" class="btn btn-outline-secondary btn-sm" id="slMore" hidden>Show all</button></section>');

    h.push('<p class="sl-updated"><span class="live-dot" aria-hidden="true"></span>Updated ' + esc(ago(d.generated)) + ' from registration. ' + (d.source === 'raceresult' ? 'New sign-ups are added a few times a week.' : 'New sign-ups show up within about 5 minutes.') + '</p>');
    app.innerHTML = h.join('');
    app.hidden = false;
    var fb = document.getElementById('slFallback'); if (fb) fb.hidden = true;

    // list: search + distance filter
    var q = document.getElementById('slQ'), rowsEl = document.getElementById('slRows'), countEl = document.getElementById('slCount'), more = document.getElementById('slMore');
    var race = '', all = false, pick = null, pickEl = document.getElementById('slPick');
    var matchPick = function (r) { return !pick || (pick.kind === 'team' ? r[5] === pick.v : [r[2], r[3]].filter(Boolean).join(', ') === pick.v); };
    function setPick(kind, v, scroll) {
      pick = kind ? { kind: kind, v: v } : null;
      app.querySelectorAll('.sl-pick').forEach(function (b) { b.classList.toggle('active', !!pick && b.getAttribute('data-pick') === pick.kind && b.getAttribute('data-v') === pick.v); });
      if (pick) {
        var n = d.runners.filter(matchPick).length;
        pickEl.innerHTML = '<strong>' + esc(pick.v) + '</strong> · ' + num(n) + (n === 1 ? ' runner' : ' runners') +
          (pick.kind === 'team' ? ' <button type="button" class="sl-pickbar__share" data-share-team="' + esc(pick.v) + '">Share this team</button>' : '') +
          ' <button type="button" class="sl-pickbar__clear" aria-label="Show everyone">Show everyone ×</button>';
      }
      pickEl.hidden = !pick;
      // a team captain can send the link straight to the team: ?team=...
      var qs = pick ? '?' + pick.kind + '=' + encodeURIComponent(pick.v) : '';
      history.replaceState(null, '', location.pathname + qs + (pick ? '#slFind' : ''));
      draw();
      if (scroll) document.getElementById('slFind').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function draw() {
      var words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      var hits = d.runners.filter(function (r) {
        if (race !== '' && String(r[4]) !== race) return false;
        if (!matchPick(r)) return false;
        var hay = (r[0] + ' ' + r[1] + ' ' + r[2] + ' ' + r[3] + ' ' + r[5]).toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });
      var shown = all || words.length || pick ? hits : hits.slice(0, PAGE);
      rowsEl.innerHTML = shown.map(function (r) {
        var rc = races[r[4]] || {};
        var back = isBack(r);
        return '<tr><td>' + esc(r[0] + ' ' + r[1]) + (back ? ' <span class="sl-back" title="Finished it in ' + esc(cfg.lastResults.year) + '">Back again</span>' : '') +
          ' <button type="button" class="sl-share-row" data-share="' + esc(r[0]) + '" aria-label="Share: ' + esc(r[0] + ' ' + r[1]) + ' is running">Share</button></td><td>' + esc([r[2], r[3]].filter(Boolean).join(', ')) + '</td>' + (LAPS ? '' : '<td><span class="sl-tag" style="background:' + (rc.color || '#003366') + '">' + esc(rc.name || '') + '</span></td>') + (hasTeams ? '<td>' + (r[5] ? '<button type="button" class="sl-teamlink" data-pick="team" data-v="' + esc(r[5]) + '">' + esc(r[5]) + '</button>' : '') + '</td>' : '') + '</tr>';
      }).join('') || '<tr><td colspan="' + ((hasTeams ? 4 : 3) - (LAPS ? 1 : 0)) + '" class="sl-empty">Nothing in this tide pool yet. ' + (cfg.regUrl ? '<a href="' + esc(cfg.regUrl) + '" target="_blank" rel="noopener">Register</a> and it could be you.' : '') + '</td></tr>';
      countEl.textContent = pick && !words.length && race === '' ? '' : hits.length === d.runners.length ? 'Showing ' + shown.length + ' of ' + num(hits.length) + ' runners' : num(hits.length) + ' match';
      more.hidden = shown.length >= hits.length;
    }
    // Share: the phone's share sheet (text, Facebook, Instagram...), or copy the link where that isn't available
    app.addEventListener('click', function (e) {
      var pb = e.target.closest('[data-pick]');
      if (pb) {
        var same = pick && pick.kind === pb.getAttribute('data-pick') && pick.v === pb.getAttribute('data-v');
        setPick(same ? null : pb.getAttribute('data-pick'), pb.getAttribute('data-v'), !same && !pb.classList.contains('sl-teamlink'));
        return;
      }
      if (e.target.closest('.sl-pickbar__clear')) { setPick(null); return; }
      if (e.target.closest('.sl-more-teams')) {
        app.querySelectorAll('.sl-top--teams li[hidden]').forEach(function (li) { li.hidden = false; });
        e.target.closest('.sl-more-teams').remove(); return;
      }
      var tb = e.target.closest('[data-share-team]');
      if (tb) {
        var team = tb.getAttribute('data-share-team'), turl = location.origin + location.pathname + '?team=' + encodeURIComponent(team);
        var ttext = team + (cfg.untimed ? ' is coming to the ' : ' is running the ') + (cfg.name || 'race') + (cfg.date ? ' on ' + longDate(cfg.date) : '') + '! Join us.';
        if (navigator.share) { navigator.share({ title: team, text: ttext, url: turl }).catch(function () {}); return; }
        (navigator.clipboard ? navigator.clipboard.writeText(ttext + ' ' + turl) : Promise.reject()).then(function () {
          tb.textContent = 'Link copied'; setTimeout(function () { tb.textContent = 'Share this team'; }, 1800);
        }).catch(function () { window.prompt('Copy this link:', turl); });
        return;
      }
      var b = e.target.closest('[data-share]');
      if (!b) return;
      var who = b.getAttribute('data-share'), url = location.origin + location.pathname;
      var text = (who ? who + (cfg.untimed ? ' is coming to ' : ' is running ') : (cfg.untimed ? "I'm coming to " : "I'm running ")) + 'the ' + (cfg.name || 'race') + (cfg.date ? ' on ' + longDate(cfg.date) : '') + '! ' + num(d.total) + ' runners and counting.';
      if (navigator.share) { navigator.share({ title: cfg.name, text: text, url: url }).catch(function () {}); return; }
      (navigator.clipboard ? navigator.clipboard.writeText(text + ' ' + url) : Promise.reject()).then(function () {
        var old = b.textContent; b.textContent = 'Link copied'; setTimeout(function () { b.textContent = old; }, 1800);
      }).catch(function () { window.prompt('Copy this link:', url); });
    });
    q.addEventListener('input', draw);
    more.addEventListener('click', function () { all = true; draw(); });
    app.querySelectorAll('.sl-filter button').forEach(function (b) {
      b.addEventListener('click', function () {
        race = b.getAttribute('data-r');
        app.querySelectorAll('.sl-filter button').forEach(function (x) { x.classList.toggle('active', x === b); });
        draw();
      });
    });
    var params = new URLSearchParams(location.search), want = params.get('team') ? ['team', params.get('team')] : params.get('city') ? ['city', params.get('city')] : null;
    if (want && d.runners.some(function (r) { return want[0] === 'team' ? r[5] === want[1] : [r[2], r[3]].filter(Boolean).join(', ') === want[1]; })) setPick(want[0], want[1], true);
    else draw();
  }

  var lastYear = cfg.lastResults ? fetch(cfg.lastResults.url).then(function (r) { return r.ok ? r.json() : null; }).then(function (a) {
    if (!a || !a.races) return null;
    var set = new Set();
    a.races.forEach(function (race) { (race.results || []).forEach(function (x) { if (x.name) set.add(norm(x.name)); }); });
    return set;
  }).catch(function () { return null; }) : Promise.resolve(null);
  Promise.all([fetch(app.getAttribute('data-src'), { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }), lastYear])
    .then(function (res) {
      var d = res[0], min = cfg.min || 1;
      if (d && d.total >= min) return render(d, res[1]);
      if (!d || !cfg.min) return; // no live data yet: the RACE|RESULT list stays
      early(); // below the minimum: a short "be one of the first" note instead of a thin list
    })
    .catch(function () { if (PLATE && !cfg.hasRr) early(); /* otherwise the RACE|RESULT list stays */ });
})();
