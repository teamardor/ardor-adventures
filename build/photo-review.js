#!/usr/bin/env node
// Photo review: tag race photos by hand where Rekognition missed the bib, and fix wrong tags.
//
//   npm run review -- --event turkey-trot --year 2026
//
// Opens a page on this computer only (http://127.0.0.1:8097). It reads and writes the photo index
// (DynamoDB ArdorPhotoIndex) with your AWS sign-in through the AWS CLI; nothing is public.
// Tags made here are marked "manual", and the BibTagger keeps them if a photo is ever re-uploaded.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TABLE = 'ArdorPhotoIndex';
const PORT = 8097; // 8090 is taken by Wondershare on this computer
const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'site.json'), 'utf8'));
const store = site.photoStore || {};
const REGION = store.region || 'us-west-2';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const slug = opt('event'), year = opt('year');
if (!slug || !year) fail('Usage: npm run review -- --event turkey-trot --year 2026');
const evFile = path.join(ROOT, 'data', 'events', slug + '.json');
if (!fs.existsSync(evFile)) fail(`No event "${slug}" in data/events/.`);
const ev = JSON.parse(fs.readFileSync(evFile, 'utf8'));
const yr = ev.years?.[year];
if (!yr) fail(`${ev.name} has no ${year}.`);
const eventId = String(yr.photos?.eventId || yr.timing?.raceresultEventId || slug.replace(/-/g, '') + year);

// runner list (bib -> name, race) from the site build
const runnersFile = path.join(ROOT, 'dist', 'events', slug, 'photos', `runners-${year}.json`);
const runners = {};
if (fs.existsSync(runnersFile)) for (const r of JSON.parse(fs.readFileSync(runnersFile, 'utf8'))) runners[String(r[0])] = [r[1] || '(child)', r[2] || ''];
else console.warn(`No runner list (${path.relative(ROOT, runnersFile)}): run "npm run build" first to see names next to bibs.`);

const TOKEN = crypto.randomBytes(16).toString('hex'); // the page sends it back, so other websites can't post here
const photos = new Map(); // key -> { key, location, bibs: Map(bib -> { source: 'read' | 'manual' | 'face', similarity }), reviewed }

// ---------------------------------------------------------------- AWS CLI
function aws(a) {
  return new Promise((resolve, reject) => {
    execFile('aws', [...a, '--region', REGION, '--output', 'json'], { maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (err, out, errOut) => {
      if (err) return reject(new Error((errOut || err.message).trim().split('\n').pop()));
      try { resolve(out.trim() ? JSON.parse(out) : {}); } catch (e) { reject(e); }
    });
  });
}
const S = (v) => ({ S: String(v) });

async function load() {
  const res = await aws(['dynamodb', 'scan', '--table-name', TABLE,
    '--filter-expression', 'EventID = :e', '--expression-attribute-values', JSON.stringify({ ':e': S(eventId) })]);
  photos.clear();
  for (const it of res.Items || []) {
    const key = it.PhotoKey.S, bib = it.BibNumber.S;
    if (!/\.(jpe?g|png|webp)$/i.test(key)) continue; // folder placeholders
    const p = photos.get(key) || { key, location: it.Location?.S || '', bibs: new Map(), reviewed: false };
    if (bib === '0') p.reviewed = p.reviewed || it.Reviewed?.BOOL === true;
    else p.bibs.set(bib, { source: it.Source?.S || 'read', similarity: it.Similarity ? Number(it.Similarity.N) : null });
    photos.set(key, p);
  }
}

// one save = one batch write: puts for added bibs, deletes for removed ones, and the "0" row
// (a photo with no bibs keeps a "0" row so it still shows when browsing by spot)
async function save(key, add, remove, reviewed) {
  const p = photos.get(key);
  const next = new Map(p.bibs);
  for (const b of remove) next.delete(b);
  for (const b of add) next.set(b, { source: 'manual', similarity: null });
  const row = (bib, extra = {}) => ({ PutRequest: { Item: { PhotoKey: S(key), BibNumber: S(bib), EventID: S(eventId), Location: S(p.location), ...extra } } });
  const del = (bib) => ({ DeleteRequest: { Key: { PhotoKey: S(key), BibNumber: S(bib) } } });
  const ops = [];
  for (const b of remove) if (p.bibs.has(b) && !add.includes(b)) ops.push(del(b));
  for (const b of add) ops.push(row(b, { Source: S('manual') }));
  const nextReviewed = reviewed == null ? p.reviewed : reviewed;
  if (next.size) { if (!p.bibs.size) ops.push(del('0')); }
  else ops.push(row('0', nextReviewed ? { Reviewed: { BOOL: true } } : {}));
  if (!ops.length) return p;
  const file = path.join(os.tmpdir(), `ardor-review-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify({ [TABLE]: ops }));
  try {
    const res = await aws(['dynamodb', 'batch-write-item', '--request-items', 'file://' + file]);
    if (Object.keys(res.UnprocessedItems || {}).length) throw new Error('DynamoDB was busy; try again.');
  } finally { fs.rmSync(file, { force: true }); }
  p.bibs = next;
  p.reviewed = next.size ? false : nextReviewed;
  return p;
}

const view = (p) => ({ key: p.key, file: p.key.split('/').pop(), location: p.location, reviewed: p.reviewed, bibs: [...p.bibs].map(([bib, t]) => ({ bib, source: t.source, similarity: t.similarity })) });

// ---------------------------------------------------------------- web server (this computer only)
let queue = Promise.resolve(); // saves run one at a time, in order
const server = http.createServer(async (req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  try {
    if (req.headers.host !== `127.0.0.1:${PORT}` && req.headers.host !== `localhost:${PORT}`) return send(403, { error: 'Forbidden' });
    if (req.method === 'GET' && req.url === '/') {
      const html = fs.readFileSync(path.join(__dirname, 'photo-review.html'), 'utf8').replace('__TOKEN__', TOKEN);
      return send(200, html, 'text/html; charset=utf-8');
    }
    if (req.url.startsWith('/api/') && req.headers['x-review-token'] !== TOKEN) return send(403, { error: 'Reload the page.' });
    if (req.method === 'GET' && req.url === '/api/data') {
      if (req.headers['x-reload']) await load();
      return send(200, {
        event: ev.name, year, eventId, runners,
        origBase: `https://${store.originals}.s3.${REGION}.amazonaws.com/`,
        webBase: store.webUrl,
        photos: [...photos.values()].sort((a, b) => a.key.localeCompare(b.key)).map(view),
      });
    }
    if (req.method === 'POST' && req.url === '/api/tag') {
      const body = JSON.parse(await new Promise((ok) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e5) req.destroy(); }); req.on('end', () => ok(s)); }));
      const p = photos.get(body.key);
      if (!p) return send(404, { error: 'Unknown photo' });
      const bibs = (l) => [...new Set((l || []).map(String))].filter((b) => /^\d{1,5}$/.test(b) && b !== '0');
      const add = bibs(body.add), remove = bibs(body.remove);
      const reviewed = typeof body.reviewed === 'boolean' ? body.reviewed : null;
      const job = queue.then(() => save(p.key, add, remove, reviewed));
      queue = job.catch(() => {});
      const done = await job;
      console.log(`  ${p.key.split('/').pop()}: ${done.bibs.size ? [...done.bibs.keys()].join(' ') : done.reviewed ? 'no bib (set aside)' : 'no bib'}`);
      return send(200, view(done));
    }
    send(404, { error: 'Not found' });
  } catch (e) { send(500, { error: e.message }); }
});

(async () => {
  console.log(`\n${ev.name} ${year}: loading the photo index (event ${eventId}) ...`);
  try { await load(); } catch (e) { fail(`Couldn't read the photo index: ${e.message}\nSigned in? Run: aws login`); }
  const n = photos.size, none = [...photos.values()].filter((p) => !p.bibs.size).length;
  if (!n) fail(`No photos found for event ${eventId}. Upload them first with npm run photos.`);
  server.listen(PORT, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${PORT}/`;
    console.log(`${n} photos, ${none} without a bib.\nReview page: ${url}   (Ctrl+C to stop)\n`);
    if (process.platform === 'win32' && !args.includes('--no-open')) execFile('cmd', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  });
})();

function fail(msg) { console.error('\n' + msg); process.exit(1); }
