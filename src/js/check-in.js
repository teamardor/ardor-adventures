// Trail check-in kiosk for untimed, self-supported group runs (Perpetua Fatass).
// Runners sign OUT before they leave and back IN when they return, so staff always know
// who is still on the trail. Works with no internet: the roster and every sign-out/in are
// stored only on this tablet (localStorage). Nothing is sent anywhere.
(function () {
  'use strict';
  var cfg = JSON.parse(document.getElementById('checkin-config').textContent);
  var app = document.getElementById('app');
  var P = 'checkin:' + cfg.key + ':';

  // ------------------------------------------------------------------ storage
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(P + k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) {
    try { localStorage.setItem(P + k, JSON.stringify(v)); }
    catch (e) { alert('This tablet could not save that. Storage may be full: export the activity now.'); }
  }
  var roster = load('roster', []);                       // [{id, bib, name, route, walkIn}]
  var log = load('log', []);                             // [{id, rid, name, bib, action, route, at, by, undone}]
  var settings = load('settings', { pin: '', checkAfter: {} });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  var fold = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); };
  var routes = cfg.routes.map(function (r) { return r.name; });

  // ------------------------------------------------------------------ status
  function stateOf(rid) {
    var st = { status: 'not-out', outAt: null, inAt: null, route: null };
    log.forEach(function (l) {
      if (l.rid !== rid || l.undone) return;
      if (l.action === 'out') { st.status = 'out'; st.outAt = l.at; st.inAt = null; st.route = l.route; }
      else if (l.action === 'in') { st.status = 'back'; st.inAt = l.at; }
    });
    return st;
  }
  function counts() {
    var c = { total: roster.length, out: 0, back: 0, notOut: 0 };
    roster.forEach(function (r) { var s = stateOf(r.id).status; if (s === 'out') c.out++; else if (s === 'back') c.back++; else c.notOut++; });
    return c;
  }
  function checkAfter(route) {
    if (settings.checkAfter && settings.checkAfter[route] != null && settings.checkAfter[route] !== '') return Number(settings.checkAfter[route]);
    var r = cfg.routes.filter(function (x) { return x.name === route; })[0];
    return r && r.checkAfterHours != null ? r.checkAfterHours : null;
  }
  function record(r, action, route, by) {
    log.push({ id: uid(), rid: r.id, name: r.name, bib: r.bib || '', action: action, route: route || r.route || '', at: new Date().toISOString(), by: by || 'kiosk' });
    save('log', log);
  }

  // ------------------------------------------------------------------ formatting
  var clock = function (iso) { return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  function since(iso) {
    var m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (m < 1) return 'under a minute';
    return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
  }
  function hoursOut(iso) { return (Date.now() - new Date(iso)) / 3600000; }

  // ------------------------------------------------------------------ tiny DOM helper
  function h(tag, attrs) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      (Array.isArray(c) ? c : [c]).forEach(function (x) { if (x != null && x !== false) e.append(x.nodeType ? x : String(x)); });
    }
    return e;
  }

  // ------------------------------------------------------------------ views
  var view = { name: 'search' }, idleTimer = null, staffUntil = 0;
  function go(v) { view = v; render(); }
  function resetIdle() {
    clearTimeout(idleTimer);
    if (view.name === 'runner' || view.name === 'walkin') idleTimer = setTimeout(function () { go({ name: 'search' }); }, 60000);
    if (view.name === 'staff') { staffUntil = Date.now() + 5 * 60000; idleTimer = setTimeout(function () { go({ name: 'search' }); }, 5 * 60000); }
  }
  ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, resetIdle, true); });

  function header() {
    var c = counts();
    return h('header', { class: 'ci-head' },
      h('div', { class: 'ci-brand' }, h('img', { src: '/assets/images/brand/aa-logo.png', alt: '' }),
        h('div', null, h('div', { class: 'ci-event', text: cfg.name + (cfg.year ? ' ' + cfg.year : '') }), h('div', { class: 'ci-sub', text: 'Trail sign-out & sign-in' }))),
      h('div', { class: 'ci-stats' },
        stat(c.out, 'On the trail', 'out'), stat(c.back, 'Back', 'back'), stat(c.notOut, 'Not out yet', ''), stat(c.total, 'Registered', '')),
      h('div', { class: 'ci-clock', id: 'ciClock', text: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }));
  }
  function stat(n, label, cls) { return h('div', { class: 'ci-stat ' + cls }, h('strong', { text: String(n) }), h('span', { text: label })); }

  function footer() {
    return h('footer', { class: 'ci-foot' },
      h('span', { id: 'ciNet', text: navigator.onLine ? 'Online' : 'Offline' }),
      h('span', { text: 'Saved on this tablet only' }),
      h('button', { class: 'ci-link', type: 'button', onclick: openStaff, text: 'Staff' }));
  }

  function render(refreshOnly) {
    app.textContent = '';
    var body;
    if (view.name === 'setup' || (!settings.pin && view.name !== 'staff')) body = setupView(true);
    else if (view.name === 'runner') body = runnerView();
    else if (view.name === 'walkin') body = walkinView();
    else if (view.name === 'done') body = doneView();
    else if (view.name === 'pin') body = pinView();
    else if (view.name === 'staff') body = staffView();
    else body = searchView();
    app.append(header(), h('main', { class: 'ci-main' }, body), footer());
    if (!refreshOnly) resetIdle(); // the 30 s refresh must not keep the staff view unlocked
    var f = app.querySelector('[data-autofocus]');
    if (f) f.focus();
  }

  // ---- runner: search
  function searchView() {
    if (!roster.length) {
      return h('div', { class: 'ci-card ci-center' }, h('h1', { text: 'No runners loaded yet' }),
        h('p', { text: 'A staff member needs to load the roster before the run.' }),
        h('button', { class: 'ci-btn', type: 'button', onclick: openStaff, text: 'Staff setup' }));
    }
    var list = h('div', { class: 'ci-results' });
    var input = h('input', { class: 'ci-search', type: 'search', placeholder: 'Type your name or bib', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', 'data-autofocus': true, 'aria-label': 'Your name or bib' });
    input.addEventListener('input', function () { showMatches(input.value, list); });
    return h('div', null,
      h('h1', { class: 'ci-title', text: 'Find your name' }),
      h('p', { class: 'ci-lead', text: 'Sign OUT before you head out. Sign back IN when you return, even if you cut your run short.' }),
      input, list,
      h('p', { class: 'ci-center' }, h('button', { class: 'ci-btn ci-btn--ghost', type: 'button', onclick: function () { go({ name: 'walkin', name0: input.value }); }, text: 'Not on the list? Add yourself' })));
  }
  function showMatches(q, list) {
    list.textContent = '';
    var words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) return;
    var hits = roster.filter(function (r) {
      var hay = fold(r.name) + ' ' + fold(r.bib);
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    }).sort(function (a, b) { return a.name.localeCompare(b.name); }).slice(0, 8);
    if (!hits.length) { list.append(h('p', { class: 'ci-empty', text: 'No match. Try your last name, or add yourself below.' })); return; }
    hits.forEach(function (r) {
      var st = stateOf(r.id);
      list.append(h('button', { class: 'ci-hit', type: 'button', onclick: function () { go({ name: 'runner', rid: r.id }); } },
        h('span', { class: 'ci-hit__name', text: r.name }),
        h('span', { class: 'ci-hit__meta', text: [r.bib ? '#' + r.bib : '', r.route].filter(Boolean).join(' · ') }),
        h('span', { class: 'ci-badge ci-badge--' + st.status, text: st.status === 'out' ? 'On the trail' : st.status === 'back' ? 'Back' : 'Not out yet' })));
    });
  }

  // ---- runner: sign out / sign in
  function routePicker(selected, onPick) {
    var wrap = h('div', { class: 'ci-routes', role: 'radiogroup', 'aria-label': 'Route' });
    routes.forEach(function (name) {
      wrap.append(h('button', { class: 'ci-route' + (name === selected ? ' is-on' : ''), type: 'button', role: 'radio', 'aria-checked': String(name === selected),
        onclick: function () { onPick(name); wrap.querySelectorAll('.ci-route').forEach(function (b) { var on = b.textContent === name; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); }); },
        text: name }));
    });
    return wrap;
  }
  function runnerView() {
    var r = roster.filter(function (x) { return x.id === view.rid; })[0];
    if (!r) return searchView();
    var st = stateOf(r.id);
    var route = st.route || r.route || '';
    var card = h('div', { class: 'ci-card' },
      h('h1', { class: 'ci-name', text: r.name }),
      h('p', { class: 'ci-meta', text: [r.bib ? 'Bib ' + r.bib : '', r.route ? 'Registered: ' + r.route : ''].filter(Boolean).join(' · ') }));
    if (st.status === 'out') {
      card.append(
        h('p', { class: 'ci-status', text: 'Signed out at ' + clock(st.outAt) + ' (' + since(st.outAt) + ' ago)' + (st.route ? ' on the ' + st.route : '') + '.' }),
        h('button', { class: 'ci-btn ci-btn--in', type: 'button', onclick: function () { record(r, 'in', st.route); go({ name: 'done', action: 'in', who: r.name }); }, text: "I'm back: sign me in" }));
    } else {
      if (st.status === 'back') card.append(h('p', { class: 'ci-status', text: 'Signed back in at ' + clock(st.inAt) + '. Heading out again?' }));
      card.append(h('p', { class: 'ci-label', text: 'Which route are you running?' }), routePicker(route, function (x) { route = x; }),
        h('button', { class: 'ci-btn ci-btn--out', type: 'button', onclick: function () {
          if (!route && routes.length) { alert('Pick your route first.'); return; }
          record(r, 'out', route); go({ name: 'done', action: 'out', who: r.name });
        }, text: st.status === 'back' ? 'Heading out again: sign me out' : 'Heading out: sign me out' }));
    }
    card.append(h('button', { class: 'ci-btn ci-btn--ghost', type: 'button', onclick: function () { go({ name: 'search' }); }, text: 'Not me / cancel' }));
    return card;
  }
  function walkinView() {
    var route = '';
    var name = h('input', { class: 'ci-input', type: 'text', placeholder: 'First and last name', autocomplete: 'off', autocapitalize: 'words', 'data-autofocus': true, value: view.name0 || '' });
    return h('div', { class: 'ci-card' },
      h('h1', { class: 'ci-title', text: 'Add yourself' }),
      h('p', { class: 'ci-lead', text: "Not on the list? Add your name so we know you're out there." }),
      h('label', { class: 'ci-label', text: 'Your name' }), name,
      h('p', { class: 'ci-label', text: 'Which route are you running?' }), routePicker('', function (x) { route = x; }),
      h('button', { class: 'ci-btn ci-btn--out', type: 'button', onclick: function () {
        var n = name.value.trim().replace(/\s+/g, ' ');
        if (n.length < 3) { alert('Please enter your first and last name.'); return; }
        if (!route && routes.length) { alert('Pick your route first.'); return; }
        var r = { id: uid(), bib: '', name: n, route: route, walkIn: true };
        roster.push(r); save('roster', roster);
        record(r, 'out', route); go({ name: 'done', action: 'out', who: n });
      }, text: 'Sign me out' }),
      h('button', { class: 'ci-btn ci-btn--ghost', type: 'button', onclick: function () { go({ name: 'search' }); }, text: 'Cancel' }));
  }
  function doneView() {
    setTimeout(function () { if (view.name === 'done') go({ name: 'search' }); }, 3500);
    var first = String(view.who || '').split(' ')[0];
    return h('div', { class: 'ci-card ci-center ci-done ci-done--' + view.action },
      h('h1', { text: view.action === 'out' ? 'Have a great run, ' + first + '!' : 'Welcome back, ' + first + '!' }),
      h('p', { text: view.action === 'out' ? "You're signed out. Remember to sign back in when you return." : "You're signed in. Enjoy the potluck!" }));
  }

  // ---- staff
  function openStaff() { if (!settings.pin || Date.now() < staffUntil) go({ name: settings.pin ? 'staff' : 'setup', tab: 'trail' }); else go({ name: 'pin' }); }
  function pinView() {
    var input = h('input', { class: 'ci-input ci-pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', 'data-autofocus': true, 'aria-label': 'Staff PIN' });
    function tryPin() { if (input.value === settings.pin) { staffUntil = Date.now() + 5 * 60000; go({ name: 'staff', tab: 'trail' }); } else { input.value = ''; input.classList.add('is-bad'); } }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') tryPin(); });
    return h('div', { class: 'ci-card ci-center' }, h('h1', { text: 'Staff PIN' }), input,
      h('button', { class: 'ci-btn', type: 'button', onclick: tryPin, text: 'Open staff view' }),
      h('button', { class: 'ci-btn ci-btn--ghost', type: 'button', onclick: function () { go({ name: 'search' }); }, text: 'Cancel' }));
  }
  function staffView() {
    var tabs = [['trail', 'On the trail'], ['all', 'Everyone'], ['log', 'Activity'], ['setup', 'Setup & export']];
    var nav = h('nav', { class: 'ci-tabs' }, tabs.map(function (t) {
      return h('button', { class: 'ci-tab' + (view.tab === t[0] ? ' is-on' : ''), type: 'button', onclick: function () { go({ name: 'staff', tab: t[0] }); }, text: t[1] });
    }), h('button', { class: 'ci-tab ci-tab--exit', type: 'button', onclick: function () { staffUntil = 0; go({ name: 'search' }); }, text: 'Lock' }));
    var body = view.tab === 'all' ? everyoneTab() : view.tab === 'log' ? logTab() : view.tab === 'setup' ? setupView(false) : trailTab();
    return h('div', null, nav, h('div', { id: 'ciStaffBody' }, body));
  }
  function staffAction(r, action) {
    var st = stateOf(r.id);
    var msg = action === 'in' ? 'Sign ' + r.name + ' back IN now?' : 'Sign ' + r.name + ' OUT now?';
    if (!confirm(msg)) return;
    record(r, action, action === 'out' ? r.route : st.route, 'staff');
    render();
  }
  function trailTab() {
    var out = roster.map(function (r) { return { r: r, st: stateOf(r.id) }; }).filter(function (x) { return x.st.status === 'out'; })
      .sort(function (a, b) { return a.st.outAt.localeCompare(b.st.outAt); });
    if (!out.length) return h('p', { class: 'ci-empty ci-pad', text: 'Nobody is on the trail.' });
    var tbody = h('tbody');
    out.forEach(function (x) {
      var limit = checkAfter(x.st.route), late = limit != null && hoursOut(x.st.outAt) > limit;
      tbody.append(h('tr', { class: late ? 'is-late' : '' },
        h('td', null, h('strong', { text: x.r.name }), x.r.walkIn ? h('span', { class: 'ci-tag', text: 'added on the day' }) : null),
        h('td', { text: x.r.bib || '–' }), h('td', { text: x.st.route || '–' }),
        h('td', { text: clock(x.st.outAt) }), h('td', null, since(x.st.outAt), late ? h('span', { class: 'ci-tag ci-tag--late', text: 'check on' }) : null),
        h('td', null, h('button', { class: 'ci-mini', type: 'button', onclick: function () { staffAction(x.r, 'in'); }, text: 'Mark back' }))));
    });
    return h('div', null,
      h('p', { class: 'ci-note', text: 'Longest out first. "Check on" appears once a runner has been out longer than the hours set for their route in Setup.' }),
      h('div', { class: 'ci-table-wrap' }, h('table', { class: 'ci-table' },
        h('thead', null, h('tr', null, ['Runner', 'Bib', 'Route', 'Out at', 'Out for', ''].map(function (t) { return h('th', { text: t }); }))), tbody)));
  }
  function everyoneTab() {
    var filter = h('input', { class: 'ci-input', type: 'search', placeholder: 'Filter by name or bib', autocomplete: 'off' });
    var tbody = h('tbody');
    function fill() {
      tbody.textContent = '';
      var words = fold(filter.value).split(/\s+/).filter(Boolean);
      roster.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (r) {
        var hay = fold(r.name) + ' ' + fold(r.bib);
        if (!words.every(function (w) { return hay.indexOf(w) !== -1; })) return;
        var st = stateOf(r.id);
        tbody.append(h('tr', null, h('td', null, h('strong', { text: r.name }), r.walkIn ? h('span', { class: 'ci-tag', text: 'added on the day' }) : null),
          h('td', { text: r.bib || '–' }), h('td', { text: st.route || r.route || '–' }),
          h('td', null, h('span', { class: 'ci-badge ci-badge--' + st.status, text: st.status === 'out' ? 'Out since ' + clock(st.outAt) : st.status === 'back' ? 'Back ' + clock(st.inAt) : 'Not out yet' })),
          h('td', null, h('button', { class: 'ci-mini', type: 'button', onclick: function () { staffAction(r, st.status === 'out' ? 'in' : 'out'); }, text: st.status === 'out' ? 'Mark back' : 'Mark out' }))));
      });
    }
    filter.addEventListener('input', fill); fill();
    return h('div', null, filter, h('div', { class: 'ci-table-wrap' }, h('table', { class: 'ci-table' },
      h('thead', null, h('tr', null, ['Runner', 'Bib', 'Route', 'Status', ''].map(function (t) { return h('th', { text: t }); }))), tbody)));
  }
  function logTab() {
    if (!log.length) return h('p', { class: 'ci-empty ci-pad', text: 'No sign-outs or sign-ins yet.' });
    var tbody = h('tbody');
    log.slice().reverse().slice(0, 200).forEach(function (l) {
      tbody.append(h('tr', { class: l.undone ? 'is-undone' : '' },
        h('td', { text: clock(l.at) }), h('td', { text: l.name }), h('td', { text: l.action === 'out' ? 'Signed out' : 'Signed in' }),
        h('td', { text: l.route || '–' }), h('td', { text: l.by }),
        h('td', null, l.undone ? 'undone' : h('button', { class: 'ci-mini', type: 'button', onclick: function () {
          if (!confirm('Undo "' + (l.action === 'out' ? 'signed out' : 'signed in') + '" for ' + l.name + ' at ' + clock(l.at) + '?')) return;
          l.undone = true; save('log', log); render();
        }, text: 'Undo' }))));
    });
    return h('div', { class: 'ci-table-wrap' }, h('table', { class: 'ci-table' },
      h('thead', null, h('tr', null, ['Time', 'Runner', 'Action', 'Route', 'By', ''].map(function (t) { return h('th', { text: t }); }))), tbody));
  }

  // ---- setup, import, export
  function setupView(first) {
    var wrap = h('div', { class: 'ci-setup' });
    if (first) wrap.append(h('h1', { class: 'ci-title', text: 'Set up this tablet' }),
      h('p', { class: 'ci-lead', text: 'Do this at home, online, the day before. Choose a staff PIN, then load the roster. After that the kiosk works with no internet.' }));

    // PIN
    var pin = h('input', { class: 'ci-input', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', placeholder: settings.pin ? 'New PIN (leave blank to keep)' : 'At least 4 digits' });
    wrap.append(h('section', { class: 'ci-card' }, h('h2', { text: '1. Staff PIN' }),
      h('p', { class: 'ci-note', text: 'Keeps runners out of the staff screens. It stops accidents, not determined snoops.' }), pin,
      h('button', { class: 'ci-btn', type: 'button', onclick: function () {
        if (!/^\d{4,}$/.test(pin.value)) { alert('Use at least 4 digits.'); return; }
        settings.pin = pin.value; save('settings', settings); staffUntil = Date.now() + 5 * 60000;
        alert('PIN saved.'); go({ name: 'staff', tab: 'setup' });
      }, text: settings.pin ? 'Change PIN' : 'Save PIN' })));
    if (!settings.pin) return wrap;

    // Roster import
    var file = h('input', { type: 'file', accept: '.csv,text/csv,text/plain' });
    var msg = h('p', { class: 'ci-note', text: roster.length ? roster.length + ' runners loaded (' + roster.filter(function (r) { return r.walkIn; }).length + ' added on the day).' : 'No roster loaded yet.' });
    file.addEventListener('change', function () {
      var f = file.files[0]; if (!f) return;
      f.text().then(function (text) {
        var res = importRoster(text);
        msg.textContent = res.error || ('Loaded ' + res.count + ' runners' + (res.unmatched.length ? '. Routes not recognised: ' + res.unmatched.join(', ') + ' (kept as written).' : '.'));
      });
    });
    wrap.append(h('section', { class: 'ci-card' }, h('h2', { text: '2. Roster' }),
      h('p', { class: 'ci-note', text: 'Export the participant list from RunSignup (or any spreadsheet) as CSV with a name column (or First Name + Last Name), plus optional Bib and Event/Distance columns. Loading again updates the list and keeps everyone’s sign-outs.' }),
      file, msg));

    // Check-after hours
    var inputs = h('div', { class: 'ci-hours' });
    routes.forEach(function (name) {
      var v = checkAfter(name);
      var inp = h('input', { class: 'ci-input', type: 'number', min: '0', step: '0.5', value: v == null ? '' : String(v) });
      inp.addEventListener('change', function () { settings.checkAfter[name] = inp.value; save('settings', settings); });
      inputs.append(h('label', null, h('span', { text: name }), inp, h('span', { text: 'hours' })));
    });
    if (routes.length) wrap.append(h('section', { class: 'ci-card' }, h('h2', { text: '3. "Check on" after' }),
      h('p', { class: 'ci-note', text: 'Flag a runner on the On the trail list once they have been out this long.' }), inputs));

    // Export & reset
    wrap.append(h('section', { class: 'ci-card' }, h('h2', { text: 'Export & reset' }),
      h('p', { class: 'ci-note', text: 'Export at the end of the day (and any time you like as a backup). Files save to the tablet’s Downloads.' }),
      h('div', { class: 'ci-row' },
        h('button', { class: 'ci-btn', type: 'button', onclick: exportRunners, text: 'Export runners (CSV)' }),
        h('button', { class: 'ci-btn', type: 'button', onclick: exportLog, text: 'Export activity (CSV)' })),
      h('button', { class: 'ci-btn ci-btn--danger', type: 'button', onclick: function () {
        var t = prompt('This clears every sign-out and sign-in on this tablet (the roster stays). Export first! Type CLEAR to continue.');
        if (t !== 'CLEAR') return;
        log = []; save('log', log); roster = roster.filter(function (r) { return !r.walkIn; }); save('roster', roster); render();
      }, text: 'Start a new day' })));
    return wrap;
  }

  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '';
    var delim = [',', '\t', ';'].sort(function (a, b) { return first.split(b).length - first.split(a).length; })[0];
    var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function matchRoute(v) {
    var fv = fold(v).replace(/\s+/g, '');
    if (!fv) return '';
    var exact = routes.filter(function (r) { return fold(r).replace(/\s+/g, '') === fv; })[0];
    if (exact) return exact;
    var near = routes.filter(function (r) { var fr = fold(r).replace(/\s+/g, ''); return fr.indexOf(fv) === 0 || fv.indexOf(fr) === 0; })[0];
    return near || v.trim();
  }
  function importRoster(text) {
    var rows = parseCSV(text);
    if (rows.length < 2) return { error: 'That file has no rows.' };
    var head = rows[0].map(function (x) { return fold(x).replace(/[^a-z ]/g, '').trim(); });
    var col = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; };
    var cName = col(/^(full ?name|name|participant|runner|participant name)$/), cFirst = col(/^first( ?name)?$/), cLast = col(/^last( ?name)?$/);
    var cBib = col(/bib/), cRoute = col(/^(event|race|distance|route|course|category|contest|event name|race name)$/);
    if (cName < 0 && (cFirst < 0 || cLast < 0)) return { error: 'Could not find a Name column (or First Name and Last Name). Check the CSV header row.' };
    var byKey = {};
    roster.forEach(function (r) { byKey[(r.bib ? 'b:' + r.bib : 'n:' + fold(r.name))] = r; byKey['n:' + fold(r.name)] = byKey['n:' + fold(r.name)] || r; });
    var unmatched = {}, next = [], seen = {};
    rows.slice(1).forEach(function (cells) {
      var get = function (i) { return i < 0 ? '' : String(cells[i] || '').trim(); };
      var name = (cName >= 0 ? get(cName) : (get(cFirst) + ' ' + get(cLast))).replace(/\s+/g, ' ').trim();
      var m = name.match(/^([^,]+),\s*(.+)$/); if (m) name = m[2] + ' ' + m[1];
      if (!name) return;
      var bib = get(cBib), route = matchRoute(get(cRoute));
      if (route && routes.indexOf(route) < 0) unmatched[route] = true;
      var key = bib ? 'b:' + bib : 'n:' + fold(name);
      if (seen[key]) return; seen[key] = true;
      var old = byKey[key] || byKey['n:' + fold(name)];
      next.push({ id: old ? old.id : uid(), bib: bib, name: name, route: route });
    });
    // keep people added on the day, and anyone with activity, even if they're not in the new file
    roster.forEach(function (r) {
      if (next.some(function (n) { return n.id === r.id; })) return;
      if (r.walkIn || log.some(function (l) { return l.rid === r.id; })) next.push(r);
    });
    roster = next; save('roster', roster);
    return { count: roster.length, unmatched: Object.keys(unmatched) };
  }

  function csv(rows) {
    return rows.map(function (r) { return r.map(function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n');
  }
  function download(name, text) {
    var a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })), download: name });
    document.body.append(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function stamp() { var d = new Date(); return d.toISOString().slice(0, 10) + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0'); }
  function exportRunners() {
    var rows = [['Name', 'Bib', 'Registered route', 'Route run', 'Status', 'Signed out', 'Signed in', 'Added on the day']];
    roster.forEach(function (r) {
      var st = stateOf(r.id);
      rows.push([r.name, r.bib, r.route, st.route || '', st.status, st.outAt ? clock(st.outAt) : '', st.inAt ? clock(st.inAt) : '', r.walkIn ? 'yes' : '']);
    });
    download(cfg.slug + '-check-in-runners-' + stamp() + '.csv', csv(rows));
  }
  function exportLog() {
    var rows = [['Time', 'Name', 'Bib', 'Action', 'Route', 'By', 'Undone']];
    log.forEach(function (l) { rows.push([new Date(l.at).toLocaleString(), l.name, l.bib, l.action, l.route, l.by, l.undone ? 'yes' : '']); });
    download(cfg.slug + '-check-in-activity-' + stamp() + '.csv', csv(rows));
  }

  // ------------------------------------------------------------------ clock, network, screen
  setInterval(function () {
    var c = document.getElementById('ciClock');
    if (c) c.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (view.name === 'staff' && view.tab === 'trail') render(true);
  }, 30000);
  ['online', 'offline'].forEach(function (t) { window.addEventListener(t, function () { var n = document.getElementById('ciNet'); if (n) n.textContent = navigator.onLine ? 'Online' : 'Offline'; }); });
  var lock = null;
  function keepAwake() { if ('wakeLock' in navigator && document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {}); }
  document.addEventListener('visibilitychange', keepAwake); keepAwake();
  // another tab on the same tablet changed the data
  window.addEventListener('storage', function (e) { if (e.key && e.key.indexOf(P) === 0) { roster = load('roster', []); log = load('log', []); settings = load('settings', settings); render(); } });

  // ------------------------------------------------------------------ offline support
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(function () { return navigator.serviceWorker.ready; }).then(function () {
      var urls = [location.pathname].concat(performance.getEntriesByType('resource').map(function (r) { return r.name; })
        .filter(function (u) { return u.indexOf(location.origin) === 0; }));
      return caches.open('ardor-checkin-v1').then(function (c) { return Promise.all(urls.map(function (u) { return c.add(u).catch(function () {}); })); });
    }).catch(function () {});
  }

  render();
})();
