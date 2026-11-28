#!/usr/bin/env node
// Save finished race results from RACE|RESULT into data/results/<slug>/<year>.json.
//
//   node build/archive-results.js                    archive every year that has a key (skips saved final years)
//   node build/archive-results.js turkey-trot 2026   one event/year (always refetched)
//   node build/archive-results.js --force            refetch everything
//   node build/archive-results.js --import-legacy    copy usable keys found in legacy/ into the key file
//
// Keys live in .secrets/raceresult.json (git-ignored), never in data/:
//   { "keys": { "<raceresultEventId>": "<simple API key>" or ["<key>", "<key>"] } }
// In RR14: Output > Lists (one results list per event), then Settings > API > Simple API,
// pick that list, copy the key. Keep the list to public result fields only.
'use strict';
const fs = require('fs');
const path = require('path');
const { loadAll } = require('./lib/data');
const { normalize, looksLikeResults } = require('./lib/rr-normalize');

const ROOT = path.resolve(__dirname, '..');
const KEY_FILE = path.join(ROOT, '.secrets', 'raceresult.json');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const [onlySlug, onlyYear] = args.filter((a) => !a.startsWith('--'));

const readKeys = () => (fs.existsSync(KEY_FILE) ? JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')) : { keys: {} });
const writeKeys = (k) => { fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true }); fs.writeFileSync(KEY_FILE, JSON.stringify(k, null, 2) + '\n'); };
const fetchList = async (id, key) => {
  const r = await fetch(`https://api.raceresult.com/${id}/${key}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};
const PERSONAL = /(mail|phone|cell|mobile|birth|address|street|zip|emergency)/i;

async function importLegacy(data) {
  const ours = new Set(data.events.flatMap((e) => Object.values(e.years).map((y) => y.timing?.raceresultEventId).filter(Boolean)));
  const legacyFile = path.join(ROOT, '.cache', 'legacy-rr-keys.json');
  if (!fs.existsSync(legacyFile)) throw new Error('Run the legacy key scan first (.cache/legacy-rr-keys.json is missing).');
  const found = JSON.parse(fs.readFileSync(legacyFile, 'utf8'));
  const store = readKeys();
  const best = {};
  for (const { id, key } of found) {
    if (!ours.has(id)) continue;
    try {
      const rows = await fetchList(id, key);
      const fields = new Set(rows.flatMap((r) => Object.keys(r || {})));
      if ([...fields].some((f) => PERSONAL.test(f))) { console.log(`  skip ${id}: list includes personal data fields`); continue; }
      if (!looksLikeResults(rows)) continue;
      (best[id] ||= []).push({ key, n: rows.length });
    } catch (e) { console.log(`  skip ${id}: ${e.message}`); }
  }
  for (const [id, list] of Object.entries(best)) {
    if (store.keys[id]) continue;
    store.keys[id] = list.length === 1 ? list[0].key : list.map((x) => x.key);
    console.log(`  added ${list.length} key(s) for ${id} (${list.map((x) => x.n).join(' + ')} rows)`);
  }
  writeKeys(store);
  console.log(`Key file: ${path.relative(ROOT, KEY_FILE)} (${Object.keys(store.keys).length} events)`);
}

async function archive(data) {
  const { keys } = readKeys();
  let saved = 0, skipped = 0, missing = [];
  for (const ev of data.events) {
    if (onlySlug && ev.slug !== onlySlug) continue;
    for (const [year, y] of Object.entries(ev.years)) {
      if (onlyYear && year !== onlyYear) continue;
      const id = y.timing?.raceresultEventId;
      if (!id) continue;
      if (y.date && y.date > data.today) continue; // not raced yet
      const out = path.join(ROOT, 'data', 'results', ev.slug, `${year}.json`);
      const final = y.results?.final !== false;
      if (fs.existsSync(out) && final && !flag('--force') && !onlySlug) { skipped++; continue; }
      if (!keys[id]) { missing.push(`${ev.slug} ${year} (RR ${id})`); continue; }
      try {
        // One key, or several (e.g. one list per race): rows are merged, duplicates removed
        const lists = await Promise.all([].concat(keys[id]).map((k) => fetchList(id, k)));
        const results = lists.filter(looksLikeResults);
        const seen = new Set();
        const rows = results.flat().filter((r) => {
          const k = JSON.stringify([r.Bib ?? r.BIB, r.RaceName ?? r.Race ?? r.Contest]);
          return seen.has(k) ? false : seen.add(k);
        });
        if (!rows.length) { console.log(`  ! ${ev.slug} ${year}: that key's list doesn't look like results (needs place, name and time)`); continue; }
        const races = normalize(rows);
        const doc = {
          event: ev.slug, name: ev.name, year: Number(year), date: y.date || null, raceresultEventId: id,
          final, archived: new Date().toISOString(), source: 'RACE|RESULT', races,
        };
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, JSON.stringify(doc, null, 1) + '\n');
        console.log(`  saved ${ev.slug} ${year}: ${races.map((r) => `${r.name} ${r.finishers}`).join(', ')}${final ? '' : ' (provisional)'}`);
        saved++;
      } catch (e) { console.log(`  ! ${ev.slug} ${year}: ${e.message}`); }
    }
  }
  console.log(`\n${saved} saved, ${skipped} already archived (final).`);
  if (missing.length) console.log(`No key yet for ${missing.length} event-years:\n  ${missing.join('\n  ')}`);
}

(async () => {
  const data = loadAll(ROOT);
  if (flag('--import-legacy')) await importLegacy(data);
  else await archive(data);
})().catch((e) => { console.error(e.message); process.exit(1); });
