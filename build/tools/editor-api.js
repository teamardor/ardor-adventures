// Local-only API for the course editor (build/tools/course-editor/). Mounted by build/serve.js, which listens on
// 127.0.0.1 only. Writes data/events/<slug>.json and static/events/<slug>/assets/maps/*.gpx on this computer;
// nothing here is ever deployed. Publish as usual afterwards.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { checkRace, planBRace } = require('../lib/course-check');
const { gpxPoints } = require('../lib/geo');
const { allSpots, photoNear, stationSpot, stationPhoto } = require('../lib/spot-photos');

const ROOT = path.resolve(__dirname, '..', '..');
const EVENTS = path.join(ROOT, 'data', 'events');
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RACE = /^[a-z0-9][a-z0-9-]*$/;
const TYPES = ['start', 'finish', 'aid', 'water', 'turnaround', 'restroom', 'parking', 'plunge', 'corner', 'view'];
const SURFACES = ['road', 'trail', 'gravel', 'sand', 'boardwalk'];

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const readEvent = (slug) => {
  if (!SLUG.test(slug || '')) throw httpError(400, 'bad event');
  const file = path.join(EVENTS, `${slug}.json`);
  if (!fs.existsSync(file)) throw httpError(404, 'no such event');
  return { file, ev: JSON.parse(fs.readFileSync(file, 'utf8')) };
};
const newest = (ev) => { const ys = Object.keys(ev.years || {}).sort(); const year = ys[ys.length - 1]; return { year, y: ev.years[year] }; };
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const send = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const body = (req, limit) => new Promise((ok, fail) => {
  const chunks = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > limit) { fail(httpError(413, 'too big')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => ok(Buffer.concat(chunks)));
  req.on('error', fail);
});
const run = (args) => new Promise((ok) => {
  const p = spawn(process.execPath, args, { cwd: ROOT });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => ok({ code, log: out.replace(/\r/g, '\n').split('\n').filter((l) => l.trim()).slice(-25).join('\n') }));
});
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 1000) / 1000 : null; };
const deg = (v, max) => (Math.abs(Number(v)) <= max ? Math.round(Number(v) * 1e6) / 1e6 : null); // 6 decimals: about 4 inches
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// A race by id; "<race>-planb" is that race's Plan B course. put() writes the course back where it came from.
function findRace(y, id) {
  const race = (y.races || []).find((r) => r.id === id);
  if (race) return { race, put: (c) => { race.course = c; } };
  const parent = /-planb$/.test(id || '') && (y.races || []).find((r) => `${r.id}-planb` === id && r.course?.planB);
  return parent ? { race: planBRace(parent), put: (c) => { parent.course.planB = c; } } : null;
}

// Recordings from Strava or a watch carry someone's activity name, times and heart rate, and these files are public:
// keep only the line itself, under the race's own name.
function cleanGpx(text, name) {
  const pts = gpxPoints(text).map(([lng, lat]) => `<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"/>`).filter((p, i, a) => p !== a[i - 1]);
  if (pts.length < 2) throw httpError(400, 'that file has no route in it');
  const esc = name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Ardor Adventures" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc}</name><trkseg>\n${pts.join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}

// Photos. The browser has already shrunk them; here every hidden block (where and when it was taken, which phone,
// comments) is cut out, because these files are public. Only the picture, its size and its color profile stay.
function cleanJpeg(buf) {
  const bad = () => httpError(400, 'that file is not a JPEG photo');
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) throw bad();
  const keep = [buf.subarray(0, 2)];
  for (let i = 2; i + 4 <= buf.length;) {
    if (buf[i] !== 0xff) throw bad();
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xda) { // the picture itself, up to its end mark: nothing after that is kept
      const end = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
      if (end < i) throw bad();
      keep.push(buf.subarray(i, end + 2)); return Buffer.concat(keep);
    }
    const next = i + 2 + buf.readUInt16BE(i + 2);
    const hidden = (marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee) || marker === 0xfe || (marker === 0xe2 && buf.toString('latin1', i + 4, i + 15) !== 'ICC_PROFILE');
    if (!hidden) keep.push(buf.subarray(i, next));
    i = next;
  }
  throw bad();
}
const photoFolder = (slug) => `/events/${slug}/assets/images/course/`;
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'spot';
function savePhoto(slug, name, buf) {
  const jpg = cleanJpeg(buf), rel = `${photoFolder(slug)}${slugify(name)}-${crypto.createHash('sha1').update(jpg).digest('hex').slice(0, 6)}.jpg`;
  const file = path.join(ROOT, 'static', rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, jpg);
  return rel;
}
// Save an event, then delete course photos it used before and no longer does (a replaced photo shouldn't stay public).
// Only this tool's own folder: photos from elsewhere on the site are left alone.
function saveEvent(file, ev) {
  const inUse = (text) => new Set(text.split('"').filter((s) => s.startsWith(photoFolder(ev.slug)) && !s.includes('..')));
  const before = inUse(fs.readFileSync(file, 'utf8')), text = JSON.stringify(ev, null, 2) + '\n', after = inUse(text);
  fs.writeFileSync(file, text);
  for (const rel of before) if (!after.has(rel)) fs.rmSync(path.join(ROOT, 'static', rel), { force: true });
}
// The crew stations that stand somewhere, once per place: [{ id, plan, plans, role, where, photo, own, from }]
function crewSpots(slug, ev, y) {
  const spots = allSpots(ROOT, slug, y), plans = ev.finishPlan ? ['A', 'B'] : ['A'];
  return (y.crew?.stations || []).filter((st) => st.type !== 'sign').flatMap((st) => {
    const rows = plans.filter((plan) => !st.plans || st.plans.includes(plan)).map((plan) => {
      const B = plan === 'B', at = stationSpot(ROOT, slug, st, plan).ll, shot = stationPhoto(ROOT, slug, st, plan, spots);
      return at && { id: st.id, plan, plans: [plan], at: at.join(), role: (B && st.roleB) || st.role, where: (B && st.whereB) || st.where || '', photo: shot?.photo || '', own: !!shot?.own, from: shot?.from || '' };
    }).filter(Boolean);
    if (rows.length === 2 && rows[0].at === rows[1].at && !rows[1].own) { rows[0].plans = ['A', 'B']; rows.pop(); }
    return rows;
  });
}

// Only what the editor manages is replaced; anything else on the course (Plan B, variants, mapName...) stays.
function cleanCourse(input, year) {
  const points = (Array.isArray(input.points) ? input.points : []).slice(0, 100).map((p) => {
    const o = { type: TYPES.includes(p.type) ? p.type : 'view' };
    if (p.at === 'start' || p.at === 'finish') o.at = p.at;
    else if (p.lng != null && p.lat != null) { o.lng = deg(p.lng, 180); o.lat = deg(p.lat, 90); }
    else o.mile = num(p.mile, 0, 200);
    if (text(p.name, 80)) o.name = text(p.name, 80);
    if (text(p.note, 300)) o.note = text(p.note, 300);
    if (/^\/[\w./-]+\.(jpe?g|png|webp)$/i.test(text(p.photo, 200))) { o.photo = text(p.photo, 200); if (text(p.photoAlt, 160)) o.photoAlt = text(p.photoAlt, 160); }
    if (p.plan === 'A' || p.plan === 'B') o.plan = p.plan;
    return o;
  });
  const surfaces = (Array.isArray(input.surfaces) ? input.surfaces : []).slice(0, 60)
    .map((s) => ({ from: num(s.from, 0, 200), to: num(s.to, 0, 200), type: SURFACES.includes(s.type) ? s.type : 'road' }))
    .filter((s) => s.from != null && s.to != null && s.to > s.from);
  const facts = {};
  for (const [k, v] of (Array.isArray(input.facts) ? input.facts : []).slice(0, 12)) if (text(k, 40) && text(v, 200)) facts[text(k, 40)] = text(v, 200);
  const out = { summary: text(input.summary, 600) || undefined, surfaces, points, facts: Object.keys(facts).length ? facts : undefined };
  if (input.confirmed) out.confirmed = year;
  return out;
}

// For each point without a photo of its own: the one it shows from the same spot in another race, or null
function sharedPhotos(slug, y, id) {
  const spots = allSpots(ROOT, slug, y);
  return spots.filter((s) => s.id === id).map((s) => (s.pt.photo ? null : photoNear(spots, [s.pt.type], s.ll)));
}

function raceInfo(slug, ev, year, y, race) {
  const dataFile = path.join(ROOT, 'data', 'courses', slug, `${race.id}.json`);
  const src = race.course && (race.course.route || race.course.gpx);
  return {
    event: { slug, name: ev.name, year, date: y.date || null, untimed: !!ev.untimed },
    race: { id: race.id, name: race.name, courseOf: race.courseOf || null, distanceKm: race.distanceKm || null },
    course: race.course || null,
    data: src && fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')) : null,
    checks: checkRace(ROOT, ev, year, y, race, today()),
    shared: sharedPhotos(slug, y, race.id),
  };
}

async function handle(req, res, url) {
  const p = url.pathname.replace(/^\/api\/editor/, '');
  if (req.method === 'POST') {
    // block other web pages from posting here (they can't send this header without a CORS preflight we never allow)
    const origin = req.headers.origin;
    if (req.headers['x-ardor-editor'] !== '1' || (origin && new URL(origin).host !== req.headers.host)) throw httpError(403, 'forbidden');
  }
  if (req.method === 'GET' && p === '/config') {
    const mb = path.join(ROOT, '.secrets', 'mapbox.json');
    const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'site.json'), 'utf8'));
    return send(res, 200, { token: fs.existsSync(mb) ? JSON.parse(fs.readFileSync(mb, 'utf8')).publicToken : null, style: site.mapbox?.style, version: site.mapbox?.version });
  }
  if (req.method === 'GET' && p === '/events') {
    const list = fs.readdirSync(EVENTS).filter((f) => f.endsWith('.json')).map((f) => {
      const ev = JSON.parse(fs.readFileSync(path.join(EVENTS, f), 'utf8'));
      if (ev.retired) return null;
      const { year, y } = newest(ev);
      if (!y || !y.races) return null;
      return { slug: ev.slug, name: ev.name, year, date: y.date || null, races: y.races.flatMap((r) => [r, planBRace(r)]).filter(Boolean).map((r) => ({ id: r.id, name: r.name, courseOf: r.courseOf || null, checks: checkRace(ROOT, ev, year, y, r, today()) })) };
    }).filter(Boolean).sort((a, b) => { const t = today(), pa = a.date && a.date < t, pb = b.date && b.date < t; return pa !== pb ? (pa ? 1 : -1) : (a.date || '9999').localeCompare(b.date || '9999'); });
    return send(res, 200, list);
  }
  if (req.method === 'GET' && p === '/course') {
    const slug = url.searchParams.get('slug'), id = url.searchParams.get('race');
    const { ev } = readEvent(slug);
    const { year, y } = newest(ev);
    const found = findRace(y, id);
    if (!found) throw httpError(404, 'no such race');
    return send(res, 200, raceInfo(slug, ev, year, y, found.race));
  }
  if (req.method === 'POST' && p === '/course') {
    const input = JSON.parse((await body(req, 200000)).toString('utf8'));
    const { file, ev } = readEvent(input.slug);
    const { year, y } = newest(ev);
    const found = findRace(y, input.race);
    if (!found) throw httpError(404, 'no such race');
    const race = found.race;
    if (race.courseOf) throw httpError(400, 'this race uses another race\'s course');
    const clean = cleanCourse(input.course || {}, year);
    race.course = { ...(race.course || {}) };
    for (const k of ['summary', 'surfaces', 'points', 'facts', 'confirmed']) { if (clean[k] === undefined) delete race.course[k]; else race.course[k] = clean[k]; }
    found.put(race.course);
    saveEvent(file, ev);
    return send(res, 200, raceInfo(input.slug, ev, year, y, race));
  }
  // a photo for a point: saved as a file here; the point gets its path when the course is saved
  if (req.method === 'POST' && p === '/photo') {
    const slug = url.searchParams.get('slug'); readEvent(slug);
    return send(res, 200, { photo: savePhoto(slug, url.searchParams.get('name'), await body(req, 8 * 1024 * 1024)) });
  }
  // thumbnails, straight from static/ (a new photo isn't in dist/ until the next rebuild)
  if (req.method === 'GET' && p === '/photo') {
    const rel = url.searchParams.get('path') || '', file = path.join(ROOT, 'static', rel);
    if (!/^\/[\w./-]+\.(jpe?g|png|webp)$/i.test(rel) || rel.includes('..') || !fs.existsSync(file)) throw httpError(404, 'no such photo');
    res.writeHead(200, { 'Content-Type': /png$/i.test(rel) ? 'image/png' : /webp$/i.test(rel) ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'no-store' });
    return fs.createReadStream(file).pipe(res);
  }
  if (req.method === 'GET' && p === '/crew') {
    const slug = url.searchParams.get('slug'), { ev } = readEvent(slug);
    return send(res, 200, crewSpots(slug, ev, newest(ev).y));
  }
  // a crew station's own photo: saved right away. An empty body takes it off.
  if (req.method === 'POST' && p === '/crew-photo') {
    const slug = url.searchParams.get('slug'), buf = await body(req, 8 * 1024 * 1024), { file, ev } = readEvent(slug), { y } = newest(ev);
    const st = (y.crew?.stations || []).find((s) => s.id === url.searchParams.get('station')), key = url.searchParams.get('plan') === 'B' ? 'photoB' : 'photo';
    if (!st) throw httpError(404, 'no such station');
    if (buf.length) st[key] = savePhoto(slug, `crew-${st.id}`, buf); else delete st[key];
    saveEvent(file, ev);
    return send(res, 200, crewSpots(slug, ev, y));
  }
  if (req.method === 'POST' && p === '/route') {
    const slug = url.searchParams.get('slug'), id = url.searchParams.get('race');
    if (!RACE.test(id || '')) throw httpError(400, 'bad race');
    const gpx = (await body(req, 10 * 1024 * 1024)).toString('utf8');
    if (!/<gpx[\s>]/i.test(gpx) || !/<(trkpt|rtept)\b/i.test(gpx)) throw httpError(400, 'that file is not a GPX route');
    const { file, ev } = readEvent(slug);
    const { year, y } = newest(ev);
    const found = findRace(y, id);
    if (!found) throw httpError(404, 'no such race');
    const race = found.race;
    const current = race.course && (race.course.route || race.course.gpx);
    // keep older years' maps intact: if another year still uses this file, the new route gets its own name
    const sharedWithOtherYear = current && Object.entries(ev.years).some(([yr, other]) => yr !== year && (other.races || []).some((r) => r.course && (r.course.route || r.course.gpx) === current));
    const rel = current && !sharedWithOtherYear && current.endsWith('.gpx') ? current : `/events/${slug}/assets/maps/${id}-${year}.gpx`;
    const dest = path.join(ROOT, 'static', rel);
    if (!dest.startsWith(path.join(ROOT, 'static', 'events', slug))) throw httpError(400, 'bad path');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, cleanGpx(gpx, `${ev.shortName || ev.name} ${race.name}`));
    race.course = { ...(race.course || {}) };
    delete race.course.route;
    race.course.gpx = rel;
    found.put(race.course);
    delete race.course.confirmed; // a new route needs a fresh look at the points before it's confirmed
    fs.writeFileSync(file, JSON.stringify(ev, null, 2) + '\n');
    const r = await run(['build/course-data.js', slug]);
    const fresh = readEvent(slug).ev; const n = newest(fresh);
    return send(res, r.code ? 500 : 200, { ...raceInfo(slug, fresh, n.year, n.y, findRace(n.y, id).race), log: r.log, saved: rel });
  }
  if (req.method === 'POST' && p === '/rebuild') {
    const r = await run(['build/build.js']);
    return send(res, r.code ? 500 : 200, { ok: !r.code, log: r.log });
  }
  throw httpError(404, 'not found');
}

module.exports = (req, res, url) => handle(req, res, url).catch((e) => send(res, e.status || 500, { error: e.message }));
