// Ardor race-day hub. Runs on the Hub PC; tablets, the big screen and the announcer display
// open its pages over the venue Wi-Fi. No internet needed.
//
//   node server.js           uses config.json (copy config.example.json, add the RR14 Simple API links)
//   node server.js --mock    practice mode: last year's results stand in for RR14 and finishes replay fast
//
// RR14 stays the timing master. The hub reads two Simple API lists every few seconds (participants and
// results), sends bib changes from check-in back to RR14, and takes announcer-point passings from an
// RR14 exporter (GET /api/passing?bib=123).
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const QRCode = require('qrcode');
const { createLabels } = require('./labels');

const MOCK = process.argv.includes('--mock');
const ROOT = __dirname;
const cfgFile = fs.existsSync(path.join(ROOT, 'config.json')) && !MOCK ? 'config.json' : 'config.example.json';
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, cfgFile), 'utf8'));
// practice mode keeps its own scratch data and starts clean every time
const VAR = path.join(ROOT, 'var', MOCK ? 'practice' : '');
if (MOCK) fs.rmSync(VAR, { recursive: true, force: true });
fs.mkdirSync(VAR, { recursive: true });
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

// ------------------------------------------------------------------ helpers
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const nowMins = () => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()); return +p[0].value * 60 + +p[2].value; };
const hm = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const secs = (t) => (t ? String(t).split(':').reduce((s, p) => s * 60 + Number(p), 0) : null);
const raceOf = (name) => cfg.races.find((r) => norm(r.name) === norm(name) || norm(r.short) === norm(name)) || null;
const raceForBib = (bib) => cfg.races.find((r) => bib >= r.bibs[0] && bib <= r.bibs[1]) || null;
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };

// RR14 Simple API rows -> our fields. Lists can use any of these column names.
const ALIASES = {
  id: ['id', 'pid'], bib: ['bib', 'bibnumber'], first: ['firstname', 'first'], last: ['lastname', 'last'],
  name: ['name', 'fullname', 'displayname'], race: ['race', 'contest', 'contestname', 'distance'], gender: ['gender', 'sex'],
  age: ['age'], city: ['citystate', 'city'], shirt: ['shirt', 'shirtsize', 'tshirt'],
  time: ['chiptime', 'time', 'finishtime', 'nettime'], gun: ['guntime'], pace: ['pace'], place: ['overallplace', 'place', 'rank'],
  genderPlace: ['genderplace', 'mfplace'], ag: ['agegroup', 'division', 'ag'], agPlace: ['agegroupplace', 'divisionplace', 'agplace'],
};
function rowsFrom(json) {
  let rows = Array.isArray(json) ? json : json?.data || json?.list || [];
  if (Array.isArray(rows[0])) { const [head, ...rest] = rows; rows = rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); }
  return rows.map((r) => {
    const k = Object.fromEntries(Object.entries(r).map(([key, v]) => [norm(key).replace(/ /g, ''), v]));
    const o = {};
    for (const [f, names] of Object.entries(ALIASES)) for (const n of names) if (k[n] != null && k[n] !== '') { o[f] = k[n]; break; }
    if (!o.name) o.name = [o.first, o.last].filter(Boolean).join(' ');
    o.bib = o.bib != null ? Number(o.bib) : null;
    for (const f of ['place', 'genderPlace', 'agPlace']) o[f] = o[f] != null ? parseInt(o[f], 10) || null : null;
    if (o.agPlace != null && o.agPlace < 0) o.agPlace = null; // -1 = placed overall instead (no double dipping)
    o.race = raceOf(o.race)?.name || o.race || raceForBib(o.bib)?.name || '';
    return o;
  });
}

// ------------------------------------------------------------------ state
const state = {
  participants: new Map(), // id -> participant
  results: [],             // finished rows, from RR14
  seenFinish: new Set(),
  checkins: readJson(path.join(VAR, 'checkins.json'), []), // {id, name, race, oldBib, bib, at, status: pending|sent|manual, tries}
  announcements: readJson(path.join(VAR, 'announcements.json'), []),
  mode: readJson(path.join(VAR, 'mode.json'), { mode: 'auto' }).mode,
  plan: readJson(path.join(VAR, 'plan.json'), { plan: null }).plan, // 'A' | 'B' picked in /control
  rr: { participantsAt: null, resultsAt: null, error: null },
};
const saveCheckins = () => writeJson(path.join(VAR, 'checkins.json'), state.checkins);
const saveAnnouncements = () => writeJson(path.join(VAR, 'announcements.json'), state.announcements);
// practice mode: two pretend label printers that save PNGs to var/practice/labels/
if (MOCK) cfg.labels = { enabled: true, lengthMm: 29, printers: { A: { file: true }, B: { file: true } }, kiosks: { 1: 'A', 2: 'A', 3: 'B', 4: 'B' } };
const labels = createLabels(cfg, VAR, log);
const labelFor = (p, bib) => ({ first: p.first || String(p.name).split(' ')[0], race: raceOf(p.race)?.short || p.race, bib });

// a check-in shows straight away, even before RR14 has taken the bib change
function currentBib(p) {
  const c = [...state.checkins].reverse().find((x) => x.id === p.id && x.status !== 'undone');
  return c ? c.bib : p.bib;
}
const isReal = (p) => { const b = currentBib(p); const r = raceOf(p.race); return !!(b && r && b >= r.bibs[0] && b <= r.bibs[1]); };
function bibOwner(bib) {
  for (const p of state.participants.values()) if (currentBib(p) === bib) return p;
  return null;
}

// ------------------------------------------------------------------ course flyover (made at home by `npm run flyover`)
const FLY = path.join(ROOT, 'media', 'flyover', cfg.event.slug);
const flyData = () => readJson(path.join(FLY, 'flyover.json'), null);
// Plan A or B: the choice in /control, else config.json, else what the website had when the files were made
const planNow = () => state.plan || cfg.event.plan || flyData()?.plan || 'A';
function flyover() {
  const d = flyData(); if (!d || cfg.screen?.flyover === false) return null;
  const videos = {};
  for (const c of d.courses) for (const ext of ['mp4', 'webm']) if (!videos[c.id] && fs.existsSync(path.join(FLY, 'video', `${c.id}.${c.version}.${ext}`))) videos[c.id] = `/media/flyover/${cfg.event.slug}/video/${c.id}.${c.version}.${ext}`;
  return { base: `/media/flyover/${cfg.event.slug}/`, hasPlans: d.hasPlans, planNames: d.planNames, courses: d.courses.map((c) => ({ id: c.id, race: raceOf(c.race)?.name || c.race, plan: c.plan })), videos };
}

// past years at this event, for "Welcome back! Your 4th Resolution Run"
const history = new Map();
(function loadHistory() {
  const dir = path.resolve(ROOT, cfg.archiveDir || '', cfg.event.slug);
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter((f) => /^\d{4}\.json$/.test(f))) {
    const a = readJson(path.join(dir, f), null);
    if (!a || +a.year >= +cfg.event.year) continue;
    for (const race of a.races || []) for (const r of race.results || []) {
      const k = norm(r.name);
      if (!k) continue;
      if (!history.has(k)) history.set(k, []);
      history.get(k).push({ year: +a.year, race: race.name, time: r.time || null });
    }
  }
  log(`history: ${history.size} past runners`);
})();
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
function greeting(p) {
  const past = (history.get(norm(p.name)) || []).sort((a, b) => b.year - a.year);
  const years = new Set(past.map((x) => x.year)).size;
  if (!years) return { line: `Welcome to your first ${cfg.event.shortName}!`, first: true };
  const last = past[0];
  return { line: `Welcome back! This is your ${ordinal(years + 1)} ${cfg.event.shortName}.`, last: last.time ? `${last.year}: ${last.race} in ${last.time}` : null };
}

// ------------------------------------------------------------------ RR14
async function getJson(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
  finally { clearTimeout(t); }
}
async function pollRR() {
  try {
    if (cfg.rr.participantsUrl) {
      const rows = rowsFrom(await getJson(cfg.rr.participantsUrl)).filter((r) => r.id != null);
      state.participants = new Map(rows.map((r) => [String(r.id), { ...r, id: String(r.id) }]));
      state.rr.participantsAt = Date.now();
      // a pending check-in that RR14 already shows is done
      for (const c of state.checkins) if (c.status !== 'sent' && c.status !== 'undone' && state.participants.get(c.id)?.bib === c.bib) { c.status = 'sent'; saveCheckins(); }
    }
    if (cfg.rr.resultsUrl) takeResults(rowsFrom(await getJson(cfg.rr.resultsUrl)));
    state.rr.error = null;
  } catch (e) { state.rr.error = e.message; log('RR14 poll failed:', e.message); }
}
function takeResults(rows) {
  rows = rows.filter((r) => r.bib && r.time);
  state.results = rows;
  state.rr.resultsAt = Date.now();
  const fresh = rows.filter((r) => !state.seenFinish.has(r.bib));
  fresh.forEach((r) => state.seenFinish.add(r.bib));
  if (fresh.length && state.seenFinish.size > fresh.length) broadcast('finish', fresh.map(publicResult));
  if (fresh.length) broadcast('board', board());
}

// bib changes to RR14: GET bibChangeUrl with {id}, {bib}, {oldBib} filled in. Until that is set up,
// check-ins wait as "manual" and the control page lists them (and a CSV for RR14's import).
async function sendCheckins() {
  if (!cfg.rr.bibChangeUrl) return;
  for (const c of state.checkins.filter((x) => x.status === 'pending' || x.status === 'manual')) {
    const url = cfg.rr.bibChangeUrl.replace('{id}', encodeURIComponent(c.id)).replace('{bib}', c.bib).replace('{oldBib}', c.oldBib ?? '');
    try { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); c.status = 'sent'; c.sentAt = Date.now(); }
    catch (e) { c.tries = (c.tries || 0) + 1; c.error = e.message; }
    saveCheckins();
  }
}

// ------------------------------------------------------------------ practice mode
// Last year's results become this year's runners (virtual bibs 9001+), and the finishes
// replay 30x fast from when the server starts.
function startMock() {
  const a = readJson(path.resolve(ROOT, cfg.archiveDir, cfg.event.slug, `${cfg.event.year - 1}.json`), null);
  if (!a) { log('mock: no archive for last year'); return; }
  let n = 9000; const rows = [];
  for (const race of a.races) for (const r of race.results) {
    const [first, ...rest] = r.name.split(' ');
    const p = { id: String(++n), bib: n, first, last: rest.join(' '), name: r.name, race: raceOf(race.name)?.name || race.name, gender: r.gender, city: r.city, shirt: n % 3 ? null : 'M' };
    state.participants.set(p.id, p);
    if (r.time) rows.push({ ...p, time: r.time, pace: r.pace, place: r.place, genderPlace: r.genderPlace, ag: r.division, agPlace: null, _at: secs(r.time) });
  }
  const t0 = Date.now(), SPEED = 30;
  const offset = (race) => (hm(raceOf(race)?.start || '09:00') - hm(cfg.races[0].start)) * 60;
  state.rr.participantsAt = Date.now();
  setInterval(() => {
    const el = (Date.now() - t0) / 1000 * SPEED;
    // finishers get their real (checked-in) bib in results, like RR14 would show
    takeResults(rows.filter((r) => r._at + offset(r.race) <= el).map((r) => { const p = state.participants.get(r.id); return { ...r, bib: currentBib(p) }; }));
  }, 2000);
  log(`mock: ${state.participants.size} runners, ${rows.length} finishes replaying ${SPEED}x`);
}

// ------------------------------------------------------------------ views
const publicResult = (r) => ({ bib: r.bib, name: r.name, race: r.race, time: r.time, gun: r.gun || null, pace: r.pace || null, place: r.place, genderPlace: r.genderPlace, gender: r.gender || null, ag: r.ag || null, agPlace: r.agPlace, city: r.city || null });
// newest finishers first, by time of day at the finish line (race start + gun or chip time)
const finishClock = (r) => hm(raceOf(r.race)?.start || '00:00') * 60 + (secs(r.gun || r.time) || 0);
const latestFinishers = (n) => [...state.results].sort((a, b) => finishClock(b) - finishClock(a)).slice(0, n).map(publicResult);
function board() {
  return cfg.races.map((race) => {
    const rows = state.results.filter((r) => r.race === race.name).sort((a, b) => (a.place || 1e9) - (b.place || 1e9) || secs(a.time) - secs(b.time));
    const top = (g) => rows.filter((r) => String(r.gender || '').toUpperCase().startsWith(g)).slice(0, 5).map(publicResult);
    return { name: race.name, short: race.short, color: race.color, finishers: rows.length, women: top('F'), men: top('M') };
  });
}
function mode() {
  if (state.mode !== 'auto') return state.mode;
  const lastStart = Math.max(...cfg.races.map((r) => hm(r.start)));
  return today() === cfg.event.date && nowMins() >= lastStart + 15 ? 'results' : today() > cfg.event.date ? 'results' : 'checkin';
}
function resultUrl(name) { return `${cfg.event.site}/events/${cfg.event.slug}/results/${cfg.event.year}/?find=${encodeURIComponent(name)}`; }

function search(q, rows, keyFn) {
  const t = norm(q).split(' ').filter(Boolean);
  if (!t.length) return [];
  return rows.filter((r) => { const words = norm(keyFn(r)).split(' '); return t.every((x) => words.some((w) => w.startsWith(x))); });
}

// ------------------------------------------------------------------ printing (results receipt on the hub's default printer)
function printText(text) {
  return new Promise((resolve, reject) => {
    const p = process.platform === 'win32'
      ? spawn('powershell.exe', ['-NoProfile', '-Command', '$input | Out-Printer'], { windowsHide: true })
      : spawn('lp', []);
    p.on('error', reject); p.on('close', (code) => (code ? reject(new Error('printer exit ' + code)) : resolve()));
    p.stdin.end(text);
  });
}
function receipt(r) {
  const line = '-'.repeat(40);
  return [cfg.event.name.toUpperCase(), `${cfg.event.year}`, line, r.name, `${r.race}   Bib ${r.bib}`, line,
    `Time         ${r.time}`, r.gun ? `Gun time     ${r.gun}` : '', r.pace ? `Pace         ${r.pace} /mi` : '',
    r.place ? `Overall      ${r.place}` : '', r.genderPlace ? `${(/^f/i.test(r.gender) ? 'Women' : 'Men').padEnd(12)} ${r.genderPlace}` : '',
    r.ag && r.agPlace ? `${r.ag.padEnd(12)} ${r.agPlace}` : '', line, 'Results may change until final.', 'Photos and your finisher card:',
    `${cfg.event.site.replace('https://', '')}/events/${cfg.event.slug}/`, '', 'Thank you for running with us!'].filter((x) => x !== '').join('\r\n') + '\r\n';
}

// ------------------------------------------------------------------ live updates (Server-Sent Events)
const clients = new Set();
function broadcast(type, data) { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); }
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 20000);

// ------------------------------------------------------------------ http
const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.json': 'application/json' };
const PAGES = { '/': 'index.html', '/tablet': 'tablet.html', '/screen': 'screen.html', '/names': 'names.html', '/control': 'control.html', '/flyover': 'flyover.html' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(type === 'application/json' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body); };
// videos in pieces (Range), so the browser can start them straight away
function sendVideo(req, res, f) {
  const size = fs.statSync(f).size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const from = m && m[1] ? +m[1] : 0, to = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  res.writeHead(m ? 206 : 200, { 'Content-Type': TYPES[path.extname(f)], 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', ...(m ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
  const s = fs.createReadStream(f, { start: from, end: to }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
}
const body = (req) => new Promise((resolve) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e5) req.destroy(); }); req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch { resolve({}); } }); });
const staff = (req) => cfg.staffPin && req.headers['x-pin'] === String(cfg.staffPin);
const printedAt = new Map();

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://hub');
  const p = u.pathname;
  try {
    if (PAGES[p]) return send(res, 200, fs.readFileSync(path.join(PUBLIC, PAGES[p])), TYPES['.html']);
    if (p.startsWith('/static/') || p.startsWith('/media/')) {
      const base = p.startsWith('/media/') ? path.join(ROOT, 'media') : PUBLIC;
      const f = path.join(base, path.normalize(p.replace(/^\/(static|media)\//, '')).replace(/^(\.\.[\\/])+/, ''));
      if (!f.startsWith(base) || !fs.existsSync(f)) return send(res, 404, { error: 'not found' });
      if (/\.(mp4|webm)$/.test(f)) return sendVideo(req, res, f);
      return send(res, 200, fs.readFileSync(f), TYPES[path.extname(f)] || 'application/octet-stream');
    }

    // ---- public (tablets, screens)
    if (p === '/api/config') {
      return send(res, 200, { event: cfg.event, races: cfg.races.map(({ name, short, start, color, bibs }) => ({ name, short, start, color, bibs })), mode: mode(), plan: planNow(), mock: MOCK, printEnabled: !!cfg.printer?.results,
        screen: { ...cfg.screen, flyover: flyover(), videos: Object.fromEntries(Object.entries(cfg.screen?.courseVideos || {}).filter(([, f]) => fs.existsSync(path.join(ROOT, 'media', f))).map(([k, f]) => [k, '/media/' + f])) },
        announcements: activeAnnouncements() });
    }
    if (p === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 3000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p === '/api/participants/search') {
      const list = search(u.searchParams.get('q') || '', [...state.participants.values()], (r) => r.name).slice(0, 12)
        .map((r) => ({ id: r.id, name: r.name, race: r.race, city: r.city || null, checkedIn: isReal(r), bib: isReal(r) ? currentBib(r) : null }));
      return send(res, 200, list);
    }
    if (p === '/api/participant') {
      const r = state.participants.get(u.searchParams.get('id') || '');
      if (!r) return send(res, 404, { error: 'Not found' });
      return send(res, 200, { id: r.id, name: r.name, first: r.first || r.name.split(' ')[0], race: r.race, city: r.city || null, shirt: r.shirt || null, checkedIn: isReal(r), bib: isReal(r) ? currentBib(r) : null, greeting: greeting(r), raceInfo: raceOf(r.race) });
    }
    if (p === '/api/checkin' && req.method === 'POST') {
      const b = await body(req); const pt = state.participants.get(String(b.id || '')); const bib = parseInt(b.bib, 10);
      if (!pt) return send(res, 404, { error: "We couldn't find that runner. Please see a volunteer." });
      const race = raceOf(pt.race);
      if (!race || !bib) return send(res, 400, { error: 'Please type the number on your bib.' });
      if (bib < race.bibs[0] || bib > race.bibs[1]) {
        const other = raceForBib(bib);
        return send(res, 409, { error: other ? `Bib ${bib} is a ${other.name} bib. You're in the ${race.name}: please take a bib from the ${race.name} pile (${race.bibs[0]}–${race.bibs[1]}).` : `Bib ${bib} isn't one of ours. Please check the number.` });
      }
      const owner = bibOwner(bib);
      if (owner && owner.id !== pt.id) return send(res, 409, { error: `Bib ${bib} is already taken. Please take the next bib from the pile.` });
      if (isReal(pt) && currentBib(pt) === bib) return send(res, 200, { ok: true, bib, already: true });
      const c = { id: pt.id, name: pt.name, race: pt.race, oldBib: pt.bib, bib, at: Date.now(), status: cfg.rr.bibChangeUrl ? 'pending' : MOCK ? 'sent' : 'manual', by: b.by === 'staff' ? 'staff' : 'self' };
      state.checkins.push(c); saveCheckins();
      if (MOCK) pt.bib = bib;
      log(`check-in: ${pt.name} (${pt.race}) bib ${bib}`);
      broadcast('checkin', { count: checkedInCount() });
      sendCheckins();
      // the name label prints while the tablet shows "You're all set"; check-in never waits on a printer
      const label = labels.enabled ? await Promise.race([labels.print(labelFor(pt, bib), b.kiosk), new Promise((r) => setTimeout(() => r({ ok: false, slow: true }), 6000))]) : null;
      if (label) { c.label = label.ok ? label.printer : 'failed'; saveCheckins(); }
      return send(res, 200, { ok: true, bib, label });
    }
    if (p === '/api/results/search') {
      const q = (u.searchParams.get('q') || '').trim();
      const rows = /^\d+$/.test(q) ? state.results.filter((r) => String(r.bib) === q) : search(q, state.results, (r) => r.name);
      const pending = /^\d+$/.test(q) ? [] : search(q, [...state.participants.values()], (r) => r.name).filter((x) => !state.results.some((r) => r.name === x.name)).slice(0, 5)
        .map((x) => ({ name: x.name, race: x.race, pending: true }));
      return send(res, 200, [...rows.slice(0, 12).map(publicResult), ...pending]);
    }
    if (p === '/api/board') return send(res, 200, { races: board(), latest: latestFinishers(12), checkedIn: checkedInCount() });
    if (p === '/api/qr') {
      const r = state.results.find((x) => String(x.bib) === u.searchParams.get('bib'));
      const url = r ? resultUrl(r.name) : `${cfg.event.site}/events/${cfg.event.slug}/results/`;
      return send(res, 200, await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }), TYPES['.svg']);
    }
    if (p === '/api/print' && req.method === 'POST') {
      const b = await body(req); const r = state.results.find((x) => String(x.bib) === String(b.bib));
      if (!r) return send(res, 404, { error: 'No result yet.' });
      if (!cfg.printer?.results) return send(res, 503, { error: 'Printing is off today.' });
      if (Date.now() - (printedAt.get(r.bib) || 0) < 60000) return send(res, 429, { error: 'Already printing: check the printer.' });
      printedAt.set(r.bib, Date.now());
      try { await printText(receipt(r)); return send(res, 200, { ok: true }); } catch (e) { log('print failed:', e.message); return send(res, 500, { error: 'The printer is not answering. Please see a volunteer.' }); }
    }
    // RR14 exporter on the announcer timing point: GET or POST /api/passing?bib=123
    if (p === '/api/passing') {
      const b = req.method === 'POST' ? await body(req) : {};
      const bib = parseInt(u.searchParams.get('bib') || b.bib || b.Bib, 10);
      const pt = [...state.participants.values()].find((x) => currentBib(x) === bib);
      if (pt) broadcast('approach', { bib, first: pt.first || pt.name.split(' ')[0], name: pt.name, race: pt.race, city: pt.city || null });
      return send(res, 200, { ok: !!pt });
    }

    // ---- on the Hub PC only: /flyover?record=1 saves the fallback videos here
    if (p === '/api/local/flyover-video' && req.method === 'PUT') {
      const here = /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
      if (!here || req.headers['x-hub'] !== '1') return send(res, 403, { error: 'Record on the Hub PC itself' });
      const id = u.searchParams.get('id'), ext = u.searchParams.get('ext');
      const course = flyData()?.courses.find((c) => c.id === id);
      if (!course || !['mp4', 'webm'].includes(ext)) return send(res, 400, { error: 'unknown course' });
      const dir = path.join(FLY, 'video'), tmp = path.join(dir, `${id}.part`); fs.mkdirSync(dir, { recursive: true });
      const out = fs.createWriteStream(tmp); let size = 0;
      req.on('data', (c) => { size += c.length; if (size > 4e8) req.destroy(); });
      await new Promise((ok, no) => { req.pipe(out); out.on('finish', ok); out.on('error', no); req.on('error', no); });
      for (const f of fs.readdirSync(dir)) if (f.startsWith(`${id}.`) && !f.endsWith('.part')) fs.rmSync(path.join(dir, f), { force: true }); // older recordings of this course
      fs.renameSync(tmp, path.join(dir, `${id}.${course.version}.${ext}`)); log(`flyover video: ${id}.${ext}, ${(size / 1e6).toFixed(0)} MB`);
      return send(res, 200, { ok: true });
    }

    // ---- staff (control page, X-Pin header)
    if (p.startsWith('/api/staff/')) {
      if (!staff(req)) return send(res, 401, { error: 'PIN needed' });
      if (p === '/api/staff/status') return send(res, 200, { mode: mode(), modeSetting: state.mode, plan: planNow(), flyover: flyover(), rr: state.rr, mock: MOCK, participants: state.participants.size, checkedIn: checkedInCount(), finishers: state.results.length,
        checkins: state.checkins.slice(-200).reverse(), waiting: state.checkins.filter((c) => c.status === 'pending' || c.status === 'manual').length, announcements: state.announcements, bibChange: !!cfg.rr.bibChangeUrl, labels: labels.status() });
      if (p === '/api/staff/mode' && req.method === 'POST') { const b = await body(req); if (['auto', 'checkin', 'results'].includes(b.mode)) { state.mode = b.mode; writeJson(path.join(VAR, 'mode.json'), { mode: b.mode }); broadcast('mode', { mode: mode() }); } return send(res, 200, { mode: mode() }); }
      if (p === '/api/staff/plan' && req.method === 'POST') { const b = await body(req); if (['A', 'B'].includes(b.plan)) { state.plan = b.plan; writeJson(path.join(VAR, 'plan.json'), { plan: b.plan }); log(`plan ${b.plan}`); broadcast('plan', { plan: b.plan }); } return send(res, 200, { plan: planNow() }); }
      if (p === '/api/staff/announce' && req.method === 'POST') {
        const b = await body(req); const text = String(b.text || '').trim().slice(0, 200);
        if (!text) return send(res, 400, { error: 'Type a message' });
        state.announcements.push({ id: Date.now().toString(36), text, until: Date.now() + (Number(b.minutes) || 30) * 60000 }); saveAnnouncements();
        broadcast('announce', activeAnnouncements()); return send(res, 200, activeAnnouncements());
      }
      if (p === '/api/staff/announce' && req.method === 'DELETE') { state.announcements = state.announcements.filter((a) => a.id !== u.searchParams.get('id')); saveAnnouncements(); broadcast('announce', activeAnnouncements()); return send(res, 200, activeAnnouncements()); }
      if (p === '/api/staff/undo' && req.method === 'POST') { const b = await body(req); const c = [...state.checkins].reverse().find((x) => x.id === String(b.id) && x.status !== 'undone'); if (c) { c.status = 'undone'; saveCheckins(); } return send(res, 200, { ok: !!c }); }
      if (p === '/api/staff/reprint' && req.method === 'POST') {
        const b = await body(req); const pt = state.participants.get(String(b.id || ''));
        if (!pt || !isReal(pt)) return send(res, 404, { error: 'Not checked in' });
        const r = await labels.print(labelFor(pt, currentBib(pt)), b.kiosk || null);
        return send(res, r.ok ? 200 : 503, r.ok ? r : { error: r.off ? 'Labels are off' : 'No printer took it: ' + r.error });
      }
      if (p === '/api/staff/label-preview') {
        const r = await labels.render({ first: u.searchParams.get('name') || 'Maria', race: u.searchParams.get('race') || '10K', bib: u.searchParams.get('bib') || '512' }, cfg.labels?.lengthMm || 29);
        return send(res, 200, r.png, 'image/png');
      }
      if (p === '/api/staff/approach-test') { broadcast('approach', { bib: 0, first: u.searchParams.get('name') || 'Maria', name: 'Test', race: '' }); return send(res, 200, { ok: true }); }
      if (p === '/api/staff/checkins.csv') {
        const rows = state.checkins.filter((c) => c.status !== 'undone');
        return send(res, 200, 'ID,OldBib,Bib,Name,Race,Time\r\n' + rows.map((c) => [c.id, c.oldBib ?? '', c.bib, `"${c.name.replace(/"/g, '""')}"`, c.race, new Date(c.at).toISOString()].join(',')).join('\r\n'), 'text/csv');
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { log('error', p, e.message); send(res, 500, { error: 'Something went wrong. Please see a volunteer.' }); }
});
const activeAnnouncements = () => state.announcements.filter((a) => a.until > Date.now()).map(({ id, text }) => ({ id, text }));
const checkedInCount = () => [...state.participants.values()].filter(isReal).length;

server.listen(cfg.port || 8800, '0.0.0.0', () => {
  log(`race-day hub on http://localhost:${cfg.port || 8800}  (${MOCK ? 'PRACTICE MODE' : cfgFile})`);
  const nets = require('os').networkInterfaces();
  for (const list of Object.values(nets)) for (const n of list) if (n.family === 'IPv4' && !n.internal) log(`  tablets: http://${n.address}:${cfg.port || 8800}/tablet`);
  // RR14 runs on the timing laptop, so its links must name that laptop, not this PC (see README: Venue network)
  if (!MOCK) for (const k of ['participantsUrl', 'resultsUrl', 'bibChangeUrl']) {
    try { if (/^(localhost|127\.)/.test(new URL(cfg.rr[k]).hostname)) log(`  WARNING: rr.${k} says ${new URL(cfg.rr[k]).hostname}. Use the timing laptop's address (192.168.50.2) instead.`); } catch { /* empty or not a link */ }
  }
});
if (MOCK) startMock();
else { pollRR(); setInterval(pollRR, (cfg.rr.pollSeconds || 10) * 1000); setInterval(sendCheckins, 15000); }
