#!/usr/bin/env node
// Prepares course-map data: for every race with "course": { "route": "/events/<slug>/assets/maps/x.gpx" }
// (or the older "gpx" field), measures the route, looks up elevation from the USGS 3DEP elevation
// service (free, ~10 m resolution, US only) and writes data/courses/<slug>/<race id>.json.
// Those files are committed, so the normal build never needs the internet.
//
//   npm run courses                      all events (skips routes that haven't changed)
//   npm run courses -- resolution-run    one event
//   npm run courses -- --force           redo everything
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readRoute, resample, simplifyIdx, climb, M_PER_MI, FT_PER_M } = require('./lib/geo');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const force = args.includes('--force');
const only = args.filter((a) => !a.startsWith('--'));
const CACHE_FILE = path.join(ROOT, '.cache', 'elevation.json');
const cache = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) : {};
const saveCache = () => { fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true }); fs.writeFileSync(CACHE_FILE, JSON.stringify(cache)); };

const PROFILE_STEP = 40;   // metres between elevation samples
const LINE_STEP = 10;      // metres before simplifying the drawn line
const r6 = (n) => Math.round(n * 1e6) / 1e6, r3 = (n) => Math.round(n * 1e3) / 1e3, r1 = (n) => Math.round(n * 10) / 10;

async function elevationFt(lng, lat) {
  const key = `${lng.toFixed(5)},${lat.toFixed(5)}`;
  if (cache[key] != null) return cache[key];
  const url = `https://epqs.nationalmap.gov/v1/json?x=${lng.toFixed(6)}&y=${lat.toFixed(6)}&wkid=4326&units=Feet&includeDate=false`;
  // The USGS service sometimes times out or answers HTTP 500: retry, then give up on this point
  // (it is filled in from its neighbours afterwards).
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'course-map-builder' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const v = Number((await res.json()).value);
      if (!Number.isFinite(v) || v < -1000) throw new Error('no value');
      return (cache[key] = Math.round(v * 10) / 10);
    } catch (e) {
      if (attempt === 5) { console.warn(`    no elevation at ${key} (${e.message}); filling from neighbours`); return null; }
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let next = 0, done = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const i = next++; out[i] = await fn(items[i], i);
      if (++done % 50 === 0) { process.stdout.write(`    ${done}/${items.length} elevations\r`); saveCache(); }
    }
  }));
  return out;
}

async function buildCourse(ev, race, src) {
  const file = path.join(ROOT, 'static', src);
  if (!fs.existsSync(file)) throw new Error(`${ev.slug}/${race.id}: route file not found: static${src}`);
  const raw = fs.readFileSync(file);
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
  const outFile = path.join(ROOT, 'data', 'courses', ev.slug, `${race.id}.json`);
  if (!force && fs.existsSync(outFile) && JSON.parse(fs.readFileSync(outFile, 'utf8')).sourceHash === hash) {
    console.log(`  ${ev.slug}/${race.id}: unchanged`); return;
  }
  const pts = readRoute(file);
  if (pts.length < 2) throw new Error(`${ev.slug}/${race.id}: route has fewer than 2 points`);

  // Elevation profile: a sample every 40 m, lightly smoothed
  const prof = resample(pts, PROFILE_STEP);
  console.log(`  ${ev.slug}/${race.id}: ${(prof.total / M_PER_MI).toFixed(2)} mi, ${prof.points.length} elevation samples`);
  const elev = await mapLimit(prof.points, Number(process.env.ELEV_PARALLEL) || 4, (p) => elevationFt(p.lng, p.lat));
  saveCache();
  const missing = elev.filter((v) => v == null).length;
  if (missing > elev.length * 0.05) throw new Error(`${ev.slug}/${race.id}: ${missing} of ${elev.length} elevation lookups failed; run it again later`);
  for (let i = 0; i < elev.length; i++) {
    if (elev[i] != null) continue;
    let a = i - 1; while (a >= 0 && elev[a] == null) a--;
    let b = i + 1; while (b < elev.length && elev[b] == null) b++;
    elev[i] = a < 0 ? elev[b] : b >= elev.length ? elev[a] : elev[a] + (elev[b] - elev[a]) * (i - a) / (b - a);
  }
  const smooth = elev.map((_, i) => { const w = elev.slice(Math.max(0, i - 1), i + 2); return w.reduce((a, b) => a + b, 0) / w.length; });
  const { gain, loss } = climb(smooth);
  let maxGrade = 0; // steepest 200 m stretch
  const span = Math.round(200 / PROFILE_STEP);
  for (let i = span; i < smooth.length; i++) {
    const run = (prof.points[i].m - prof.points[i - span].m) * FT_PER_M;
    if (run > 0) maxGrade = Math.max(maxGrade, Math.abs(smooth[i] - smooth[i - span]) / run * 100);
  }

  // Drawn line: 10 m resample, simplified to ~2 m, each point tagged with its mile
  const fine = resample(pts, LINE_STEP);
  const keep = simplifyIdx(fine.points, 2);
  const coords = keep.map((i) => { const p = fine.points[i]; return [r6(p.lng), r6(p.lat), r3(p.m / M_PER_MI)]; });

  const out = {
    event: ev.slug, race: race.id, name: race.name, source: src, sourceHash: hash,
    generated: new Date().toISOString().slice(0, 10), elevationSource: 'USGS 3DEP (epqs.nationalmap.gov)',
    distanceMi: r3(prof.total / M_PER_MI),
    gainFt: Math.round(gain), lossFt: Math.round(loss),
    minFt: Math.round(Math.min(...smooth)), maxFt: Math.round(Math.max(...smooth)), maxGradePct: r1(maxGrade),
    coords,
    profile: prof.points.map((p, i) => [r3(p.m / M_PER_MI), r1(smooth[i])]),
  };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out) + '\n');
  console.log(`    saved: gain ${out.gainFt} ft, loss ${out.lossFt} ft, ${out.minFt}-${out.maxFt} ft, steepest ${out.maxGradePct}%, ${coords.length} line points`);
}

(async () => {
  const dir = path.join(ROOT, 'data', 'events');
  let failed = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const ev = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (only.length && !only.includes(ev.slug)) continue;
    const years = Object.keys(ev.years || {}).sort();
    const y = ev.years[years[years.length - 1]] || {};
    for (const race of y.races || []) {
      // a race's main route, plus any route options ("variants", e.g. a long and a short way)
      const entries = [{ race, src: race.course?.route || race.course?.gpx }]
        .concat((race.course?.variants || []).map((v) => ({ race: { id: `${race.id}-${v.id}`, name: v.name }, src: v.route || v.gpx })))
        // the bad-weather course ("planB"), for events with a Plan A / Plan B finish
        .concat(race.course?.planB ? [{ race: { id: `${race.id}-planb`, name: `${race.name} (Plan B)` }, src: race.course.planB.route || race.course.planB.gpx }] : []);
      for (const { race: r, src } of entries) {
        if (!src) continue;
        try { await buildCourse(ev, r, src); } catch (e) { failed++; console.error(`  ERROR ${e.message}`); }
      }
    }
  }
  saveCache();
  if (failed) { console.error(`${failed} course(s) failed`); process.exitCode = 1; }
})();
