#!/usr/bin/env node
// Big-screen course flyover for the race-day hub: saves everything it needs on this computer, because the
// venue network has no internet. Run it at home, then copy raceday/hub/media/flyover/ to the Hub PC
// (or run it there while it still has internet). Run it again after any course change.
//
//   npm run flyover -- resolution-run
//   npm run flyover -- resolution-run --photos     fetch the aerial photos and terrain again (e.g. the course moved)
//
// It makes a folder of five files (a few MB): two aerial photos (close and wide), two terrain grids and flyover.json.
// The hub draws them itself (raceday/hub/public/flyover.js): no map service and no extra software.
// Photos: USGS / USDA NAIP (public domain). Terrain: Terrain Tiles on AWS open data (USGS 3DEP and others).
// Mapbox's terms don't allow saving its maps or playing them from a file, so none of this uses Mapbox.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { eventBounds, M_PER_DEG } = require('./lib/map-area');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const slug = args.find((a) => /^[a-z0-9][a-z0-9-]*$/.test(a));
const OUT = path.join(ROOT, 'raceday', 'hub', 'media', 'flyover', slug || '');
const RACE_COLOR = ['#6B3FA0', '#c8102e', '#0a7f3f', '#003366', '#b45309'];
const NEAR_KM = 1.1, WIDE_KM = 12;

async function get(url) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) throw new Error('empty answer');
      return buf;
    } catch (e) { if (i === 4) throw new Error(`${url.slice(0, 90)}: ${e.message}`); await new Promise((r) => setTimeout(r, 2500 * i)); }
  }
}

const mercator = (lng, lat) => [lng * 111319.490793, Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 6378137];
// One aerial photo of a box [west, south, east, north], its longer side `px` wide, fetched in pieces
async function photo(box4326, px, file, quality) {
  const b = [...mercator(box4326[0], box4326[1]), ...mercator(box4326[2], box4326[3])];
  const w = b[2] - b[0], h = b[3] - b[1], k = px / Math.max(w, h);
  const W = Math.round(w * k), H = Math.round(h * k), n = Math.ceil(px / 2048), parts = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x0 = Math.round(W * i / n), x1 = Math.round(W * (i + 1) / n), y0 = Math.round(H * j / n), y1 = Math.round(H * (j + 1) / n);
    const box = [b[0] + (b[2] - b[0]) * x0 / W, b[3] - (b[3] - b[1]) * y1 / H, b[0] + (b[2] - b[0]) * x1 / W, b[3] - (b[3] - b[1]) * y0 / H];
    parts.push({ left: x0, top: y0, input: await get(`https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${box.join(',')}&bboxSR=3857&imageSR=3857&size=${x1 - x0},${y1 - y0}&format=jpg&f=image`) });
  }
  // no photos far out at sea: those parts come back black, so paint them sea-blue
  const raw = await sharp({ create: { width: W, height: H, channels: 3, background: '#33566b' } }).composite(parts).removeAlpha().raw().toBuffer();
  for (let i = 0; i < raw.length; i += 3) if (raw[i] + raw[i + 1] + raw[i + 2] < 14) { raw[i] = 88; raw[i + 1] = 124; raw[i + 2] = 152; }
  await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality }).toFile(path.join(OUT, file));
  console.log(`  ${file}: ${W} x ${H}, ${(fs.statSync(path.join(OUT, file)).size / 1e6).toFixed(1)} MB`);
}

// Terrain heights for a box on a size x size grid. Saved as a PNG: metres = (red * 256 + green) / 10.
// Anything below sea level becomes 0, or the ocean would look like a pit.
async function terrain(b, zoom, size, file) {
  const n = 2 ** zoom * 256, fx = (lng) => (lng + 180) / 360 * n, fy = (lat) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; };
  const tiles = new Map();
  for (let x = Math.floor(fx(b[0]) / 256); x <= Math.floor((fx(b[2]) + 1) / 256); x++) for (let y = Math.floor(fy(b[3]) / 256); y <= Math.floor((fy(b[1]) + 1) / 256); y++)
    tiles.set(`${x}/${y}`, (await sharp(await get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${y}.png`)).removeAlpha().raw().toBuffer()));
  const at = (px, py) => { const t = tiles.get(`${px >> 8}/${py >> 8}`), i = ((py & 255) * 256 + (px & 255)) * 3; return Math.max(0, t[i] * 256 + t[i + 1] + t[i + 2] / 256 - 32768); };
  const out = Buffer.alloc(size * size * 3);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = fx(b[0] + (b[2] - b[0]) * i / (size - 1)), y = fy(b[3] - (b[3] - b[1]) * j / (size - 1)), x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0;
    const m = (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v;
    const q = Math.min(65535, Math.round(m * 10)), k = (j * size + i) * 3; out[k] = q >> 8; out[k + 1] = q & 255;
  }
  await sharp(out, { raw: { width: size, height: size, channels: 3 } }).png().toFile(path.join(OUT, file));
  console.log(`  ${file}: ${tiles.size} terrain tiles`);
}

function courseData() {
  const ev = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'events', `${slug}.json`), 'utf8'));
  const year = Object.keys(ev.years).sort().pop(), y = ev.years[year];
  const read = (id) => { const f = path.join(ROOT, 'data', 'courses', slug, `${id}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  const hasPlans = !!ev.finishPlan, courses = [];
  (y.races || []).filter((r) => r.course).forEach((r, i) => {
    const add = (plan, id, info) => {
      const c = read(id); if (!c) { if (plan === 'B') console.warn(`  note: ${r.name} has no Plan B route yet, so it has no Plan B flyover`); return; }
      const points = (info.points || []).filter((p) => p.type !== 'corner' && !(plan === 'A' && p.plan === 'B')).map(({ type, name, mile, at, lng, lat }) => ({ type, name, mile: mile ?? (at === 'finish' ? c.distanceMi : at === 'start' ? 0 : undefined), lng, lat }));
      // version: a recorded video belongs to this exact route, points and start time, so an old one never plays after a change
      // (notes and photos aren't in the video, so they don't count)
      const version = crypto.createHash('sha1').update(JSON.stringify([c.coords, points, r.start, ev.finishPlan?.labels])).digest('hex').slice(0, 8);
      courses.push({ id: `${r.id}${plan ? `-${plan.toLowerCase()}` : ''}`, version, race: r.name, plan, color: r.color || RACE_COLOR[i % RACE_COLOR.length], start: r.start || null,
        distanceMi: c.distanceMi, gainFt: c.gainFt, coords: c.coords, profile: c.profile,
        points });
    };
    add(hasPlans ? 'A' : null, r.id, r.course);
    if (hasPlans && r.course.planB) add('B', `${r.id}-planb`, r.course.planB);
  });
  if (!courses.length) throw new Error('no measured courses yet (npm run courses)');
  return { slug, event: ev.name, year, date: y.date, hasPlans, plan: ev.finishPlan?.current || null, planNames: ev.finishPlan?.labels || null, places: (ev.mapLabels || []).map(({ text, lng, lat }) => ({ text, lng, lat })), courses };
}

(async () => {
  if (!slug || !fs.existsSync(path.join(ROOT, 'data', 'events', `${slug}.json`))) { console.error('Usage: npm run flyover -- <event slug> [--photos]'); process.exit(1); }
  const data = courseData(), file = path.join(OUT, 'flyover.json');
  fs.mkdirSync(OUT, { recursive: true });
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  // the saved photos still do while every route stays well inside them
  const need = eventBounds(ROOT, slug, 500);
  if (old && !args.includes('--photos') && old.near[0] <= need[0] && old.near[1] <= need[1] && old.near[2] >= need[2] && old.near[3] >= need[3]) {
    data.near = old.near; data.wide = old.wide; console.log('  photos and terrain: kept');
  } else {
    data.near = eventBounds(ROOT, slug, NEAR_KM * 1000); data.wide = eventBounds(ROOT, slug, WIDE_KM * 1000);
    await photo(data.near, 4096, 'photo-near.jpg', 82);
    await photo(data.wide, 2048, 'photo-wide.jpg', 80);
    await terrain(data.near, 13, 512, 'terrain-near.png');
    await terrain(data.wide, 11, 256, 'terrain-wide.png');
  }
  data.metresPerDegree = M_PER_DEG;
  data.made = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(data));
  console.log(`  saved raceday/hub/media/flyover/${slug}/: ${data.courses.map((c) => c.id).join(', ')}`);
})().catch((e) => { console.error(`  ERROR ${e.message}`); process.exit(1); });
