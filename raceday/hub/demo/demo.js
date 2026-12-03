// Hub demo for staging: the hub pages without the hub server. Loaded first on every demo page, it answers
// the pages' /api/* calls in the browser, using last year's Resolution Run results as this year's runners
// (virtual bibs 9001+) and replaying their finishes 30x fast. State is shared between tabs through
// localStorage, so a tablet tab, a screen tab and a control tab work together, as on race day.
(function () {
  var CFG = {
    event: { name: 'Newport Resolution Run & Plunge', shortName: 'Resolution Run', slug: 'resolution-run', year: 2027, date: '2027-01-02', site: 'https://ardoradventures.com' },
    races: [
      { name: 'Half Marathon', short: 'Half', start: '09:00', bibs: [1001, 1125], color: '#6B3FA0' },
      { name: '10K', short: '10K', start: '09:20', bibs: [501, 650], color: '#c8102e' },
      { name: '5K', short: '5K', start: '09:30', bibs: [101, 275], color: '#0a7f3f' },
    ],
    screen: { announceSeconds: 10, slideSeconds: 12, videos: {} },
    printEnabled: true,
  };
  var PIN = 'demo', SPEED = 30, K = 'hubDemo:';
  var realFetch = window.fetch.bind(window);
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(K + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { localStorage.setItem(K + k, JSON.stringify(v)); fire(k); },
  };
  if (!store.get('t0')) localStorage.setItem(K + 't0', JSON.stringify(Date.now()));
  window.hubDemoReset = function () { Object.keys(localStorage).filter(function (k) { return k.indexOf(K) === 0; }).forEach(function (k) { localStorage.removeItem(k); }); location.reload(); };

  // ------------------------------------------------------------------ data (published results archives)
  var norm = function (s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var secs = function (t) { return t ? String(t).split(':').reduce(function (s, p) { return s * 60 + Number(p); }, 0) : null; };
  var hm = function (t) { var a = t.split(':'); return +a[0] * 60 + +a[1]; };
  var raceOf = function (n) { return CFG.races.filter(function (r) { return norm(r.name) === norm(n) || norm(r.short) === norm(n); })[0] || null; };
  var raceForBib = function (b) { return CFG.races.filter(function (r) { return b >= r.bibs[0] && b <= r.bibs[1]; })[0] || null; };
  var people = [], finishes = [], history = {};
  var ready = Promise.all([2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019].map(function (y) {
    return realFetch('/data/results/resolution-run/' + y + '.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  })).then(function (years) {
    years.forEach(function (a) {
      if (!a) return;
      a.races.forEach(function (race) { race.results.forEach(function (r) { var k = norm(r.name); (history[k] = history[k] || []).push({ year: +a.year, race: race.name, time: r.time }); }); });
    });
    var last = years[0], n = 9000;
    (last ? last.races : []).forEach(function (race) {
      race.results.forEach(function (r) {
        var parts = r.name.split(' ');
        var p = { id: String(++n), bib: n, first: parts[0], name: r.name, race: (raceOf(race.name) || {}).name || race.name, gender: r.gender, city: r.city, shirt: n % 3 ? null : ['S', 'M', 'L', 'XL'][n % 4] };
        people.push(p);
        if (r.time) finishes.push({ id: p.id, name: r.name, race: p.race, gender: r.gender, city: r.city, time: r.time, pace: r.pace, place: r.place, genderPlace: r.genderPlace, ag: r.division, at: secs(r.time) });
      });
    });
  });

  // ------------------------------------------------------------------ state helpers (mirror server.js)
  var checkins = function () { return store.get('checkins', []); };
  var currentBib = function (p) { var c = checkins().filter(function (x) { return x.id === p.id && x.status !== 'undone'; }).pop(); return c ? c.bib : p.bib; };
  var isReal = function (p) { var b = currentBib(p), r = raceOf(p.race); return !!(b && r && b >= r.bibs[0] && b <= r.bibs[1]); };
  var byId = function (id) { return people.filter(function (p) { return p.id === id; })[0]; };
  var search = function (q, rows) {
    var t = norm(q).split(' ').filter(Boolean); if (!t.length) return [];
    return rows.filter(function (r) { var w = norm(r.name).split(' '); return t.every(function (x) { return w.some(function (y) { return y.indexOf(x) === 0; }); }); });
  };
  var ordinal = function (n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  function greeting(p) {
    // last year's results are this year's runners here, so "history" means the years before that
    var past = (history[norm(p.name)] || []).filter(function (x) { return x.year < 2026; }).sort(function (a, b) { return b.year - a.year; });
    var years = past.map(function (x) { return x.year; }).filter(function (y, i, a) { return a.indexOf(y) === i; }).length;
    if (!years) return { line: 'Welcome to your first ' + CFG.event.shortName + '!', first: true };
    return { line: 'Welcome back! This is your ' + ordinal(years + 1) + ' ' + CFG.event.shortName + '.', last: past[0].time ? past[0].year + ': ' + past[0].race + ' in ' + past[0].time : null };
  }
  function results() {
    var el = (Date.now() - store.get('t0', Date.now())) / 1000 * SPEED;
    var first = hm(CFG.races[0].start);
    return finishes.filter(function (f) { return f.at + (hm((raceOf(f.race) || CFG.races[0]).start) - first) * 60 <= el; })
      .map(function (f) { var o = Object.assign({}, f); o.bib = currentBib(byId(f.id)); return o; });
  }
  var finishClock = function (r) { return hm((raceOf(r.race) || CFG.races[0]).start) * 60 + (secs(r.time) || 0); };
  function board() {
    var rs = results();
    return {
      races: CFG.races.map(function (race) {
        var rows = rs.filter(function (r) { return r.race === race.name; }).sort(function (a, b) { return (a.place || 1e9) - (b.place || 1e9); });
        var top = function (g) { return rows.filter(function (r) { return String(r.gender || '').toUpperCase().indexOf(g) === 0; }).slice(0, 5); };
        return { name: race.name, short: race.short, color: race.color, finishers: rows.length, women: top('F'), men: top('M') };
      }),
      latest: rs.slice().sort(function (a, b) { return finishClock(b) - finishClock(a); }).slice(0, 12),
      checkedIn: people.filter(isReal).length,
    };
  }
  function mode() {
    var m = store.get('mode', 'auto');
    return m === 'auto' ? 'checkin' : m; // the demo isn't on race day, so automatic means check-in
  }
  var anns = function () { return store.get('anns', []).filter(function (a) { return a.until > Date.now(); }).map(function (a) { return { id: a.id, text: a.text }; }); };

  // ------------------------------------------------------------------ fake /api
  var json = function (code, body) { return new Response(JSON.stringify(body), { status: code, headers: { 'Content-Type': 'application/json' } }); };
  var parse = function (opts) { try { return JSON.parse((opts && opts.body) || '{}'); } catch (e) { return {}; } };
  function api(url, opts) {
    var u = new URL(url, location.href), p = u.pathname.replace(/^.*\/api\//, '/api/'), q = u.searchParams, method = (opts && opts.method) || 'GET';
    var pin = opts && opts.headers && (opts.headers['X-Pin'] || opts.headers['x-pin']);
    if (p === '/api/config') return json(200, Object.assign({}, CFG, { mode: mode(), mock: true, announcements: anns() }));
    if (p === '/api/participants/search') return json(200, search(q.get('q') || '', people).slice(0, 12).map(function (r) { return { id: r.id, name: r.name, race: r.race, city: r.city, checkedIn: isReal(r), bib: isReal(r) ? currentBib(r) : null }; }));
    if (p === '/api/participant') {
      var r = byId(q.get('id')); if (!r) return json(404, { error: 'Not found' });
      return json(200, { id: r.id, name: r.name, first: r.first, race: r.race, city: r.city, shirt: r.shirt, checkedIn: isReal(r), bib: isReal(r) ? currentBib(r) : null, greeting: greeting(r), raceInfo: raceOf(r.race) });
    }
    if (p === '/api/checkin') {
      var b = parse(opts), pt = byId(String(b.id)), bib = parseInt(b.bib, 10);
      if (!pt) return json(404, { error: "We couldn't find that runner. Please see a volunteer." });
      var race = raceOf(pt.race);
      if (!bib) return json(400, { error: 'Please type the number on your bib.' });
      if (bib < race.bibs[0] || bib > race.bibs[1]) { var o = raceForBib(bib); return json(409, { error: o ? 'Bib ' + bib + ' is a ' + o.name + ' bib. You’re in the ' + race.name + ': please take a bib from the ' + race.name + ' pile (' + race.bibs[0] + '–' + race.bibs[1] + ').' : 'Bib ' + bib + ' isn’t one of ours. Please check the number.' }); }
      var owner = people.filter(function (x) { return currentBib(x) === bib; })[0];
      if (owner && owner.id !== pt.id) return json(409, { error: 'Bib ' + bib + ' is already taken. Please take the next bib from the pile.' });
      if (isReal(pt) && currentBib(pt) === bib) return json(200, { ok: true, bib: bib, already: true });
      var list = checkins(); list.push({ id: pt.id, name: pt.name, race: pt.race, oldBib: pt.bib, bib: bib, at: Date.now(), status: 'sent' }); store.set('checkins', list);
      // pretend label printers: kiosks 1-2 print at A, 3-4 at B
      var home = { 1: 'A', 2: 'A', 3: 'B', 4: 'B' }[b.kiosk] || 'A';
      var lp = store.get('printed', { A: 0, B: 0 }); lp[home]++; store.set('printed', lp);
      return json(200, { ok: true, bib: bib, label: { ok: true, printer: home, here: true } });
    }
    if (p === '/api/results/search') {
      var s = (q.get('q') || '').trim(), rs = results();
      var rows = /^\d+$/.test(s) ? rs.filter(function (r) { return String(r.bib) === s; }) : search(s, rs);
      var pend = /^\d+$/.test(s) ? [] : search(s, people).filter(function (x) { return !rs.some(function (r) { return r.id === x.id; }); }).slice(0, 5).map(function (x) { return { name: x.name, race: x.race, pending: true }; });
      return json(200, rows.slice(0, 12).concat(pend));
    }
    if (p === '/api/board') return json(200, board());
    if (p === '/api/qr') return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#fff"/><rect x="10" y="10" width="180" height="180" fill="none" stroke="#003366" stroke-width="6" stroke-dasharray="12 8"/><text x="100" y="95" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#003366">QR code</text><text x="100" y="120" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#5b6776">(on the real hub)</text></svg>', { headers: { 'Content-Type': 'image/svg+xml' } });
    if (p === '/api/print') return json(503, { error: 'Demo: on race day this prints on the hub’s printer.' });
    if (p === '/api/passing') { var pb = parseInt(q.get('bib'), 10), pp = people.filter(function (x) { return currentBib(x) === pb; })[0]; if (pp) store.set('approach', { first: pp.first, race: pp.race, city: pp.city, t: Date.now() }); return json(200, { ok: !!pp }); }
    if (p.indexOf('/api/staff/') === 0) {
      if (pin !== PIN) return json(401, { error: 'PIN needed' });
      if (p === '/api/staff/status') {
        var cs = checkins();
        return json(200, { mode: mode(), modeSetting: store.get('mode', 'auto'), rr: { participantsAt: Date.now(), resultsAt: Date.now(), error: null }, mock: true, participants: people.length, checkedIn: people.filter(isReal).length, finishers: results().length, checkins: cs.slice(-200).reverse(), waiting: 0, announcements: store.get('anns', []), bibChange: true, labels: { enabled: true, printers: ['A', 'B'].map(function (id) { return { id: id, host: 'demo printer', printed: store.get('printed', { A: 0, B: 0 })[id], last: null, error: null }; }) } });
      }
      if (p === '/api/staff/mode') { var m = parse(opts).mode; if (['auto', 'checkin', 'results'].indexOf(m) >= 0) store.set('mode', m); return json(200, { mode: mode() }); }
      if (p === '/api/staff/announce' && method === 'POST') { var t = String(parse(opts).text || '').trim().slice(0, 200); if (!t) return json(400, { error: 'Type a message' }); var a = store.get('anns', []); a.push({ id: Date.now().toString(36), text: t, until: Date.now() + (Number(parse(opts).minutes) || 30) * 60000 }); store.set('anns', a); return json(200, anns()); }
      if (p === '/api/staff/announce' && method === 'DELETE') { store.set('anns', store.get('anns', []).filter(function (a) { return a.id !== q.get('id'); })); return json(200, anns()); }
      if (p === '/api/staff/undo') { var l = checkins(), c = l.filter(function (x) { return x.id === String(parse(opts).id) && x.status !== 'undone'; }).pop(); if (c) { c.status = 'undone'; store.set('checkins', l); } return json(200, { ok: !!c }); }
      if (p === '/api/staff/reprint') return json(200, { ok: true, printer: 'A', here: true });
      if (p === '/api/staff/label-preview') {
        var nm = String(q.get('name') || 'Maria').toUpperCase().slice(0, 18), fs = Math.min(212, Math.round(626 / Math.max(nm.length, 3) / 0.62));
        return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="696" height="343"><rect width="100%" height="100%" fill="#fff"/><text x="348" y="' + Math.round(137 + fs * 0.36) + '" text-anchor="middle" font-family="Bahnschrift, Oswald, Arial Narrow, Arial" font-weight="700" font-size="' + fs + '">' + nm.replace(/[<&]/g, '') + '</text><text x="348" y="316" text-anchor="middle" font-family="Arial" font-size="48">10K · Bib 512</text></svg>', { headers: { 'Content-Type': 'image/svg+xml' } });
      }
      if (p === '/api/staff/approach-test') { store.set('approach', { first: q.get('name') || 'Maria', race: '', t: Date.now() }); return json(200, { ok: true }); }
      if (p === '/api/staff/checkins.csv') return new Response('ID,OldBib,Bib,Name,Race,Time\r\n' + checkins().filter(function (c) { return c.status !== 'undone'; }).map(function (c) { return [c.id, c.oldBib, c.bib, '"' + c.name + '"', c.race, new Date(c.at).toISOString()].join(','); }).join('\r\n'), { headers: { 'Content-Type': 'text/csv' } });
    }
    return json(404, { error: 'not found' });
  }
  window.fetch = function (url, opts) {
    var s = typeof url === 'string' ? url : url.url;
    if (/\/api\//.test(s) && !/\/data\//.test(s)) return ready.then(function () { return api(s, opts); });
    return realFetch(url, opts);
  };

  // ------------------------------------------------------------------ fake live updates (EventSource)
  var sources = [];
  function FakeES() { this.l = {}; sources.push(this); }
  FakeES.prototype.addEventListener = function (type, fn) { (this.l[type] = this.l[type] || []).push(fn); };
  FakeES.prototype.close = function () {};
  var emit = function (type, data) { sources.forEach(function (s) { (s.l[type] || []).forEach(function (fn) { fn({ data: JSON.stringify(data) }); }); }); };
  window.EventSource = FakeES;
  function fire(k) { // this tab changed something: tell this tab's listeners (other tabs hear it via 'storage')
    if (k === 'mode') emit('mode', { mode: mode() });
    if (k === 'anns') emit('announce', anns());
    if (k === 'approach') emit('approach', store.get('approach'));
    if (k === 'checkins') emit('checkin', {});
  }
  addEventListener('storage', function (e) { if (e.key && e.key.indexOf(K) === 0) fire(e.key.slice(K.length)); });
  var lastCount = -1;
  setInterval(function () { ready.then(function () { var n = results().length; if (n !== lastCount) { lastCount = n; emit('board', {}); } }); }, 3000);
})();
