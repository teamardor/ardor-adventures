#!/usr/bin/env node
// UltraSignup export -> RACE|RESULT 14 import file (only the runners RR14 doesn't have yet).
//
//   node raceday/ultrasignup/import.js [export.xlsx] [--event perpetua-fatass]
//
// With no file it takes the newest UltraSignupExport*.xlsx in your Downloads folder.
// It reads who is already in RR (the event's Simple API list, key in .secrets/raceresult.json) and writes
//   RR-import-<slug>-<date>.csv   next to the export (it holds personal details: never put it in the repo)
// with the new runners only, then lists what needs a hand fix in RR14: distance changes, removed
// registrations, and people in RR who aren't in the export (walk-ups, or entered by hand).
// No dependencies: Node 18+.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : def; };
const SLUG = opt('event', 'perpetua-fatass');

// ------------------------------------------------------------------ minimal .xlsx reader (first sheet)
function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not an .xlsx file');
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    p += 46 + nameLen + extra + comment;
  }
  return files;
}
// tag names may carry a namespace prefix (UltraSignup writes <x:row>, <x:c>, <x:v>)
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&amp;/g, '&');
function readXlsx(file) {
  const z = unzip(fs.readFileSync(file));
  const shared = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml'].toString('utf8').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)]
    .map((m) => unxml([...m[1].matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => t[1]).join(''))) : [];
  const sheet = Object.keys(z).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
  const rows = [];
  for (const r of z[sheet].toString('utf8').matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row = {};
    for (const c of r[1].matchAll(/<(?:\w+:)?c ([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /r="([A-Z]+)/.exec(c[1])[1], type = (/t="(\w+)"/.exec(c[1]) || [])[1], body = c[2] || '';
      const v = (/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body) || [])[1];
      row[ref] = type === 's' ? shared[+v] : type === 'inlineStr' ? unxml([...body.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => t[1]).join('')) : unxml(v || '');
    }
    rows.push(row);
  }
  const head = rows.shift() || {};
  return rows.map((r) => Object.fromEntries(Object.entries(head).map(([col, h]) => [h.trim(), (r[col] || '').trim()])));
}

// ------------------------------------------------------------------ tidy values
const nice = (s) => {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  if (s && (s === s.toUpperCase() || s === s.toLowerCase())) s = s.toLowerCase().replace(/(^|[\s\-'.])\p{L}/gu, (m) => m.toUpperCase());
  return s.replace(/\bMc(\p{Ll})/gu, (_, c) => 'Mc' + c.toUpperCase());
};
const key = (first, last) => (first + ' ' + last).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const race = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digits = (s) => String(s || '').replace(/\D/g, '');
const csv = (v) => /[",\n]/.test(v = String(v ?? '')) ? '"' + v.replace(/"/g, '""') + '"' : v;
// "9/14/2026 3:05:12 PM" -> "2026-09-14 15:05"
const usDate = (s) => {
  const m = /^(\d+)\/(\d+)\/(\d{4})(?:\s+(\d+):(\d+)(?::\d+)?\s*([AP]M)?)?/i.exec(s || '');
  if (!m) return s || '';
  let h = +(m[4] || 0); if (m[6]) h = (h % 12) + (/p/i.test(m[6]) ? 12 : 0);
  const d = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return m[4] ? `${d} ${String(h).padStart(2, '0')}:${m[5]}` : d;
};

(async () => {
  // the export
  let file = args[0];
  if (!file) {
    const dl = path.join(os.homedir(), 'Downloads');
    file = fs.readdirSync(dl).filter((f) => /^UltraSignupExport.*\.xlsx$/i.test(f))
      .map((f) => path.join(dl, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    if (!file) throw new Error('No UltraSignupExport*.xlsx in Downloads. Give the file: node raceday/ultrasignup/import.js <file.xlsx>');
  }
  const rows = readXlsx(file);
  if (!rows.length || !('Order ID' in rows[0])) throw new Error(`${path.basename(file)} doesn't look like an UltraSignup participant export`);

  // the event and who RR already has
  const ev = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'events', SLUG + '.json'), 'utf8'));
  const year = Object.keys(ev.years).sort().pop(), rrId = ev.years[year].timing?.raceresultEventId;
  const rrKey = JSON.parse(fs.readFileSync(path.join(ROOT, '.secrets', 'raceresult.json'), 'utf8')).keys?.[rrId];
  if (!rrId || !rrKey) throw new Error(`No RACE|RESULT event or Simple API key for ${SLUG} ${year} (.secrets/raceresult.json keys.${rrId})`);
  const rr = await (await fetch(`https://api.raceresult.com/${rrId}/${Array.isArray(rrKey) ? rrKey[0] : rrKey}`)).json();
  const inRR = new Map(rr.map((p) => [key(p.FirstName, p.Lastname ?? p.LastName), p]));
  const contests = [...new Set(rr.map((p) => p.Race))];

  const toContest = (d) => contests.find((c) => race(c) === race(d)) || d;
  const active = rows.filter((r) => !/^true$/i.test(r.Removed));
  const removed = rows.filter((r) => /^true$/i.test(r.Removed));
  const fresh = [], moved = [], gone = [];
  const seen = new Set();
  for (const r of active) {
    const k = key(r['First Name'], r['Last Name']); seen.add(k);
    const have = inRR.get(k);
    if (!have) fresh.push(r);
    else if (race(have.Race) !== race(r.distance)) moved.push(`${nice(r['First Name'])} ${nice(r['Last Name'])}: RR has ${have.Race}, UltraSignup says ${r.distance}`);
  }
  for (const r of removed) { const k = key(r['First Name'], r['Last Name']); if (inRR.has(k) && !seen.has(k)) gone.push(`${nice(r['First Name'])} ${nice(r['Last Name'])} (${inRR.get(k).Race}, bib ${inRR.get(k).Bib || '-'})`); }
  const extra = rr.filter((p) => !seen.has(key(p.FirstName, p.Lastname ?? p.LastName)) && !gone.some((g) => g.startsWith(nice(p.FirstName))));

  // the import file: one row per new runner, RR14 field names in the header
  const COLS = ['FirstName', 'LastName', 'Gender', 'DateOfBirth', 'Contest', 'Street', 'City', 'State', 'ZIP', 'Country', 'Email', 'Phone',
    'EmergencyName', 'EmergencyPhone', 'UltraSignupOrderID', 'RegistrationDate'];
  const out = fresh.sort((a, b) => usDate(a['Registration Date']).localeCompare(usDate(b['Registration Date']))).map((r) => [
    nice(r['First Name']), nice(r['Last Name']), (r.gender || '').toUpperCase().slice(0, 1), r.DOB, toContest(r.distance),
    nice(r.Address), nice(r.City), (r.State || '').toUpperCase(), r.Zip, r.Country === 'USA' ? 'US' : r.Country,
    (r.Email || '').toLowerCase(), digits(r.Phone), nice(r.emergency_name), digits(r.emergency_phone), r['Order ID'], usDate(r['Registration Date']),
  ]);
  const stamp = new Date().toLocaleDateString('en-CA'); // local date, YYYY-MM-DD
  const target = path.join(path.dirname(file), `RR-import-${SLUG}-${stamp}.csv`);
  if (out.length) fs.writeFileSync(target, '﻿' + [COLS, ...out].map((r) => r.map(csv).join(',')).join('\r\n') + '\r\n');

  // report (names only for the rows that need a hand fix)
  const by = (list, f) => Object.entries(list.reduce((m, r) => (m[f(r)] = (m[f(r)] || 0) + 1, m), {})).map(([k, n]) => `${k} ${n}`).join(' · ');
  console.log(`\n${ev.name} ${year}: RACE|RESULT event ${rrId}`);
  console.log(`  UltraSignup export: ${active.length} registered${removed.length ? `, ${removed.length} removed` : ''} (${path.basename(file)})`);
  console.log(`  Already in RR14:    ${rr.length}`);
  console.log(`\n  New to import:      ${out.length}${out.length ? `  (${by(fresh, (r) => toContest(r.distance))})` : ''}`);
  if (out.length) console.log(`  -> ${target}`);
  if (moved.length) console.log(`\n  Changed distance, fix in RR14 by hand:\n    ${moved.join('\n    ')}`);
  if (gone.length) console.log(`\n  Removed on UltraSignup but still in RR14:\n    ${gone.join('\n    ')}`);
  if (extra.length) console.log(`\n  In RR14 but not in this export (walk-ups or entered by hand? check): ${extra.length}\n    ${extra.map((p) => `${p.FirstName} ${p.Lastname ?? p.LastName} (${p.Race}, bib ${p.Bib || '-'})`).join('\n    ')}`);
  if (contests.length && fresh.some((r) => !contests.find((c) => race(c) === race(r.distance)))) console.log(`\n  Note: a distance in the export isn't a contest in RR yet (RR has: ${contests.join(', ')})`);
  console.log(out.length ? '\nNext: RR14 > Participants > Import, pick the file, use the saved "UltraSignup" template.\n' : '\nNothing new to import.\n');
})().catch((e) => { console.error('Error: ' + e.message); process.exit(1); });
