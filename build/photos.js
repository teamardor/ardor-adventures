#!/usr/bin/env node
// Race photos: make the web copies (watermarked) and thumbnails, then upload to the Ardor photo service.
//
//   npm run photos -- <folder> --event turkey-trot --year 2026            make the copies only (check them first)
//   npm run photos -- <folder> --event turkey-trot --year 2026 --upload   ...and upload originals, web copies and thumbnails
//   npm run photos -- --event shamrock-run --year 2026 --from-s3 [--upload]
//        (photos already in S3: download the originals and make the copies)
//   add --match-faces to the upload: when tagging is done, photos with no bib get tagged by face
//   npm run photos -- --event turkey-trot --year 2026 --match-faces           (face matching on its own)
//
// Browse-only galleries (untimed events like Perpetua Fatass, no bibs): set "provider": "gallery" on the year's
// "photos" in data/events/<slug>.json. The folder then holds the photos loose (subfolders are fine too). Nothing
// is tagged: no bib reading, no face data. Originals are kept private, and the photo list the page reads is
// written to data/photos/<slug>/<year>.json (commit it with the site).
//   npm run photos -- D:/LoadPhotos/PFA/2019 --event perpetua-fatass --year 2019 --upload
//
// <folder> holds one subfolder per photo spot, named like the spots the tagger knows:
//   Pre-Race, Start-Line, On-Course, Finish-Line, Plunge, Sauna, Post-Race, Costume, Champs, Kids-Run
//
// Three copies of every photo:
//   original  up to 3000px, no watermark  -> s3://ardor-photos/<slug>-<id>/<year>/<Spot>/<file>   (bib tagging + face search read this one)
//   web       2048px, watermarked          -> s3://ardor-photos-web/web/<same path>                 (viewer, download, sharing)
//   thumb     640px                        -> s3://ardor-photos-web/thumb/<same path>               (the search grid)
// Copies already made are skipped, so it's safe to run again after adding photos.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

let sharp;
try { sharp = require('sharp'); } catch { fail('The image library is missing. Run "npm install" in the project folder first.'); }

const ROOT = path.resolve(__dirname, '..');
const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'site.json'), 'utf8'));
const store = site.photoStore || {};
const SPOTS = ['Pre-Race', 'Start-Line', 'On-Course', 'Finish-Line', 'Plunge', 'Sauna', 'Post-Race', 'Costume', 'Champs', 'Kids-Run'];
const SIZE = { original: 3000, web: 2048, thumb: 640 };
const QUALITY = { original: 85, web: 80, thumb: 72 };
const IMAGE = /\.(jpe?g|png|webp|tiff?|heic)$/i;
const LOGO = path.join(ROOT, 'static', 'assets', 'images', 'brand', 'logo-simple-white.png');
const FONT = ['C:/Windows/Fonts/bahnschrift.ttf', 'C:/Windows/Fonts/arialbd.ttf'].find((f) => fs.existsSync(f));

// ---------------------------------------------------------------- arguments
const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };
const valued = new Set(['--event', '--year', '--only']);
const folderArg = args.find((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const slug = opt('event'), year = opt('year');
const fromS3 = flag('from-s3'), upload = flag('upload'), matchFaces = flag('match-faces');
const facesOnly = matchFaces && !folderArg && !fromS3;
if (!slug || !year || (!folderArg && !fromS3 && !matchFaces)) {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(1);
}
const evFile = path.join(ROOT, 'data', 'events', slug + '.json');
if (!fs.existsSync(evFile)) fail(`No event "${slug}" in data/events/.`);
const ev = JSON.parse(fs.readFileSync(evFile, 'utf8'));
const yr = ev.years?.[year];
if (!yr) fail(`${ev.name} has no ${year} in data/events/${slug}.json. Add the year there first.`);
// The photo service files each race under its RACE|RESULT event id. Years before RACE|RESULT get a stand-in id
// that is unique by construction (the tagger takes the id from the text after the last "-").
const eventId = String(yr.photos?.eventId || yr.timing?.raceresultEventId || slug.replace(/-/g, '') + year);
const prefix = `${slug}-${eventId}/${year}`;
const label = `${ev.name.toUpperCase()} ${year}`; // full event name, e.g. NEWPORT TURKEY TROT 2026
const gallery = yr.photos?.provider === 'gallery';
if (gallery) {
  // gallery years are filed by event and year only, never under the tagged ardor-photos bucket
  if (fromS3 || matchFaces) fail('Gallery years are browse-only: no --from-s3 or --match-faces.');
}
const galleryPrefix = `${slug}/${year}`;

const work = path.resolve(folderArg || path.join(ROOT, '.cache', 'photos', `${slug}-${year}`));
const out = path.join(work, '_out');
const srcDir = fromS3 ? path.join(work, '_from-s3') : work;

// ---------------------------------------------------------------- main
(async () => {
  console.log(gallery ? `\n${ev.name} ${year}: gallery ${galleryPrefix}/` : `\n${ev.name} ${year}: s3 path ${prefix}/  (event id ${eventId})`);
  if (facesOnly) return startFaceMatching();
  if (fromS3) {
    console.log(`Downloading originals from s3://${store.originals}/${prefix}/ ...`);
    aws(['s3', 'sync', `s3://${store.originals}/${prefix}/`, srcDir, '--only-show-errors']);
  }
  if (!fs.existsSync(srcDir)) fail(`Folder not found: ${srcDir}`);

  if (gallery) return runGallery();
  const spots = fs.readdirSync(srcDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name);
  const loose = fs.readdirSync(srcDir).filter((f) => IMAGE.test(f));
  if (loose.length) fail(`${loose.length} photo(s) sit loose in ${srcDir}. Put every photo in a spot folder (${SPOTS.join(', ')}).`);
  const unknown = spots.filter((s) => !SPOTS.includes(s));
  if (unknown.length) fail(`Unknown spot folder(s): ${unknown.join(', ')}. Use: ${SPOTS.join(', ')} (spelled exactly).`);
  if (!spots.length) fail(`No spot folders in ${srcDir}.`);

  const files = spots.flatMap((s) => fs.readdirSync(path.join(srcDir, s)).filter((f) => IMAGE.test(f)).map((f) => ({ spot: s, file: f })));
  console.log(`${files.length} photos in ${spots.length} spot(s): ${spots.map((s) => `${s} ${files.filter((f) => f.spot === s).length}`).join(', ')}`);

  const marks = new Map(); // watermark per photo width, made once
  let made = 0, skipped = 0, failed = 0, done = 0;
  const started = Date.now();
  await pool(files, 4, async ({ spot, file }) => {
    const src = path.join(srcDir, spot, file);
    // keep JPEG names exactly as they are: S3 keys are case-sensitive and the search links web/thumb copies by the original's key
    const name = /\.jpe?g$/i.test(file) ? file : file.replace(IMAGE, '.jpg');
    const dest = (kind) => path.join(out, kind, prefix, spot, name);
    try {
      const kinds = fromS3 ? ['web', 'thumb'] : ['original', 'web', 'thumb'];
      const todo = kinds.filter((k) => !fresh(dest(k), src));
      if (!todo.length) { skipped++; return; }
      const base = sharp(src, { failOn: 'none' }).rotate(); // turn upright from the camera's orientation tag; metadata (GPS) is dropped
      for (const k of todo) {
        fs.mkdirSync(path.dirname(dest(k)), { recursive: true });
        let img = base.clone().resize(SIZE[k], SIZE[k], { fit: 'inside', withoutEnlargement: true });
        if (k === 'web') {
          const { data, info } = await img.toBuffer({ resolveWithObject: true });
          const mark = await watermark(info.width, info.height, marks);
          img = sharp(data).composite([{ input: mark.buf, left: info.width - mark.w - mark.pad, top: info.height - mark.h - mark.pad }]);
        }
        await img.jpeg({ quality: QUALITY[k], mozjpeg: true, progressive: true }).toFile(dest(k));
      }
      made++;
    } catch (e) { failed++; console.error(`  ! ${spot}/${file}: ${e.message}`); }
    finally {
      done++;
      if (done % 25 === 0 || done === files.length) process.stdout.write(`\r  ${done}/${files.length} processed (${Math.round((Date.now() - started) / 1000)}s)   `);
    }
  });
  console.log(`\nMade ${made}, already done ${skipped}${failed ? `, FAILED ${failed}` : ''}. Copies are in ${out}`);
  console.log(`Check a few watermarked photos in ${path.join(out, 'web', prefix)}`);

  if (!upload) { console.log('\nNothing uploaded. Run again with --upload when they look right.'); return; }
  if (failed) fail('Some photos failed, so nothing was uploaded. Fix or remove them and run again.');
  if (!store.originals || !store.web) fail('data/site.json needs "photoStore": { "originals": ..., "web": ... }.');
  const cache = ['--cache-control', 'public, max-age=31536000, immutable', '--content-type', 'image/jpeg', '--only-show-errors'];
  if (!fromS3) {
    // Originals go first: each upload starts bib tagging. Tagging reads the clean, unwatermarked copy.
    console.log(`\nUploading originals to s3://${store.originals}/${prefix}/ (bib tagging starts as they land) ...`);
    aws(['s3', 'sync', path.join(out, 'original', prefix), `s3://${store.originals}/${prefix}/`, ...cache]);
  }
  for (const k of ['thumb', 'web']) {
    console.log(`Uploading ${k} copies to s3://${store.web}/${k}/${prefix}/ ...`);
    aws(['s3', 'sync', path.join(out, k, prefix), `s3://${store.web}/${k}/${prefix}/`, ...cache]);
  }
  console.log('\nUploaded. Tagging takes a few seconds per photo; bib search works as soon as photos are tagged.');
  if (matchFaces) {
    await waitForTagging(new Set(files.map(({ spot, file }) => `${prefix}/${spot}/${/\.jpe?g$/i.test(file) ? file : file.replace(IMAGE, '.jpg')}`)));
    startFaceMatching();
  }
})().catch((e) => fail(e.stack || e.message));

// ---------------------------------------------------------------- browse-only gallery
async function runGallery() {
  // every photo under the folder (loose or in subfolders), in name order: camera names keep the day in order
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? (d.name.startsWith('_') ? [] : walk(path.join(dir, d.name))) : IMAGE.test(d.name) ? [path.join(dir, d.name)] : []);
  const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  let files = walk(srcDir).sort(byName);
  if (!files.length) fail(`No photos in ${srcDir}.`);
  // Tell the day's story in order: sort by when each photo was taken, so two cameras interleave properly.
  // EXIF holds the last-modified date and, when the camera wrote it, the time taken (always the earlier one).
  // Galleries whose downloads lost the time taken (only one date left) keep name order.
  const taken = new Map();
  for (const f of files) {
    try {
      const m = await sharp(f).metadata();
      const d = (m.exif ? m.exif.toString('latin1').match(/\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/g) : null) || [];
      if (d.length >= 2) taken.set(f, d.sort()[0]);
    } catch { /* unreadable: name order */ }
  }
  if (taken.size === files.length) files = files.sort((a, b) => taken.get(a).localeCompare(taken.get(b)) || byName(a, b));
  else if (taken.size) console.log(`  ${files.length - taken.size} photo(s) have no time taken: keeping name order`);
  console.log(`${files.length} photos (browse-only gallery: no tagging)`);
  const used = new Set();
  const items = files.map((src) => {
    // one flat folder per year: make names unique and web-safe (subfolders become part of the name)
    let base = path.relative(srcDir, src).replace(/[\\/]+/g, '-').replace(IMAGE, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'photo';
    let name = base + '.jpg', n = 2;
    while (used.has(name.toLowerCase())) name = `${base}-${n++}.jpg`;
    used.add(name.toLowerCase());
    return { src, name };
  });
  const dest = (kind, name) => path.join(out, kind, galleryPrefix, name);
  const marks = new Map();
  let made = 0, skipped = 0, failed = 0, done = 0;
  await pool(items, 4, async ({ src, name }) => {
    try {
      const todo = ['original', 'web', 'thumb'].filter((k) => !fresh(dest(k, name), src));
      if (!todo.length) { skipped++; return; }
      const base = sharp(src, { failOn: 'none' }).rotate();
      for (const k of todo) {
        fs.mkdirSync(path.dirname(dest(k, name)), { recursive: true });
        let img = base.clone().resize(SIZE[k], SIZE[k], { fit: 'inside', withoutEnlargement: true });
        if (k === 'web') {
          const { data, info } = await img.toBuffer({ resolveWithObject: true });
          const mark = await watermark(info.width, info.height, marks);
          img = sharp(data).composite([{ input: mark.buf, left: info.width - mark.w - mark.pad, top: info.height - mark.h - mark.pad }]);
        }
        await img.jpeg({ quality: QUALITY[k], mozjpeg: true, progressive: true }).toFile(dest(k, name));
      }
      made++;
    } catch (e) { failed++; console.error(`  ! ${src}: ${e.message}`); }
    finally {
      done++;
      if (done % 25 === 0 || done === items.length) process.stdout.write(`\r  ${done}/${items.length} processed   `);
    }
  });
  console.log(`\nMade ${made}, already done ${skipped}${failed ? `, FAILED ${failed}` : ''}. Copies are in ${path.join(out, 'web', galleryPrefix)}`);
  if (failed) fail('Some photos failed. Fix or remove them and run again.');

  // the list the page reads: name, width, height of the thumbnail (for a tidy grid before images load)
  const photos = [];
  for (const { name } of items) {
    const m = await sharp(dest('thumb', name)).metadata();
    photos.push([name, m.width, m.height]);
  }
  const listFile = path.join(ROOT, 'data', 'photos', slug, `${year}.json`);
  const list = { event: slug, year, count: photos.length, base: `${galleryPrefix}/`, photos };
  if (!upload) { console.log('\nNothing uploaded. Check the watermarked copies, then run again with --upload.'); return; }
  if (!store.web) fail('data/site.json needs "photoStore": { "web": ... }.');
  const cache = ['--cache-control', 'public, max-age=31536000, immutable', '--content-type', 'image/jpeg', '--only-show-errors'];
  // originals: private (only web/ and thumb/ are public in this bucket) and in a bucket with no tagging trigger
  console.log(`\nUploading originals to s3://${store.web}/originals/${galleryPrefix}/ (private) ...`);
  aws(['s3', 'sync', path.join(out, 'original', galleryPrefix), `s3://${store.web}/originals/${galleryPrefix}/`, ...cache, '--storage-class', 'STANDARD_IA']);
  for (const k of ['thumb', 'web']) {
    console.log(`Uploading ${k} copies to s3://${store.web}/${k}/${galleryPrefix}/ ...`);
    aws(['s3', 'sync', path.join(out, k, galleryPrefix), `s3://${store.web}/${k}/${galleryPrefix}/`, ...cache]);
  }
  fs.mkdirSync(path.dirname(listFile), { recursive: true });
  fs.writeFileSync(listFile, JSON.stringify(list) + '\n');
  console.log(`\nUploaded ${photos.length} photos. Wrote ${path.relative(ROOT, listFile)}: build and commit it to show them on the site.`);
}

// ---------------------------------------------------------------- watermark: Ardor logo + "EVENT YEAR", bottom right
async function watermark(w, h, cache) {
  const key = `${w}x${h}`;
  if (cache.has(key)) return cache.get(key);
  const unit = Math.min(w, h);                 // sized from the short side: same size on landscape and portrait
  const logoH = Math.round(unit * 0.034);
  const fontPx = Math.round(unit * 0.021);
  const padX = Math.round(unit * 0.014), gap = Math.round(unit * 0.012), pad = Math.round(unit * 0.022);
  const logo = await sharp(LOGO).resize({ height: logoH }).toBuffer({ resolveWithObject: true });
  const text = await sharp({ text: { text: `<span foreground="white" letter_spacing="${Math.round(fontPx * 60)}">${esc(label)}</span>`, rgba: true, dpi: 72, font: `Bahnschrift Bold ${fontPx}px`, ...(FONT ? { fontfile: FONT } : {}) } })
    .png().toBuffer({ resolveWithObject: true });
  const bw = padX + logo.info.width + gap + text.info.width + padX;
  const bh = Math.max(logoH, text.info.height) + Math.round(padX * 1.2);
  const pill = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bh}"><rect width="100%" height="100%" rx="${bh / 2}" fill="#001a33" fill-opacity=".45"/><rect x="${padX + logo.info.width + gap / 2 - 0.5}" y="${bh * 0.22}" width="1" height="${bh * 0.56}" fill="#F8B400" fill-opacity=".9"/></svg>`);
  const buf = await sharp(pill).composite([
    { input: logo.data, left: padX, top: Math.round((bh - logo.info.height) / 2) },
    { input: text.data, left: padX + logo.info.width + gap, top: Math.round((bh - text.info.height) / 2) },
  ]).png().toBuffer();
  // a touch of transparency so the photo still reads through
  const faded = await sharp(buf).ensureAlpha(0.88).composite([{ input: Buffer.from([255, 255, 255, Math.round(255 * 0.88)]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: 'dest-in' }]).png().toBuffer();
  const res = { buf: faded, w: bw, h: bh, pad };
  cache.set(key, res);
  return res;
}

// ---------------------------------------------------------------- face matching
// Each upload is tagged by BibTagger within seconds; face matching needs those tags, so wait for them first.
async function waitForTagging(keys) {
  process.stdout.write(`Waiting for bib tagging of ${keys.size} photos `);
  for (let i = 0; i < 60; i++) {
    const res = awsJson(['dynamodb', 'scan', '--table-name', 'ArdorPhotoIndex', '--filter-expression', 'EventID = :e',
      '--expression-attribute-values', JSON.stringify({ ':e': { S: eventId } }), '--projection-expression', 'PhotoKey']);
    const done = new Set((res.Items || []).map((it) => it.PhotoKey.S).filter((k) => keys.has(k)));
    if (done.size >= keys.size) { console.log(' done.'); return; }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 10000));
  }
  console.log(' still going after 10 minutes; starting face matching with what is tagged so far.');
}
function startFaceMatching() {
  const tmp = require('os').tmpdir();
  const inFile = path.join(tmp, `ardor-faces-${process.pid}.json`), outFile = path.join(tmp, `ardor-faces-${process.pid}-out.json`);
  fs.writeFileSync(inFile, JSON.stringify({ target_event_id: eventId }));
  try {
    awsJson(['lambda', 'invoke', '--function-name', 'Ardor-Identity-Propagator', '--cli-binary-format', 'raw-in-base64-out', '--payload', 'file://' + inFile, outFile]);
    const res = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    if (res.errorMessage) fail(`Face matching didn't start: ${res.errorMessage}`);
    console.log(`\nFace matching started. ${JSON.parse(res.body || '""')}`);
    console.log('It runs in AWS and takes a few minutes. Matches show in the review page with a purple FACE label.');
  } finally { fs.rmSync(inFile, { force: true }); fs.rmSync(outFile, { force: true }); }
}

// ---------------------------------------------------------------- helpers
function awsJson(a) {
  try {
    const out = execFileSync('aws', [...a, '--region', store.region || 'us-west-2', '--output', 'json'], { maxBuffer: 256 * 1024 * 1024 }).toString();
    return out.trim() ? JSON.parse(out) : {};
  } catch (e) { fail(`The AWS command failed: aws ${a.slice(0, 2).join(' ')}. Signed in? (aws login)\n${String(e.stderr || e.message).trim()}`); }
}
function fresh(file, src) { try { return fs.statSync(file).mtimeMs >= fs.statSync(src).mtimeMs; } catch { return false; } }
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function aws(a) {
  try { execFileSync('aws', [...a, '--region', store.region || 'us-west-2'], { stdio: 'inherit' }); }
  catch { fail(`The AWS command failed: aws ${a.slice(0, 3).join(' ')}. Check that you're signed in (aws sts get-caller-identity).`); }
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}
function fail(msg) { console.error('\n' + msg); process.exit(1); }
