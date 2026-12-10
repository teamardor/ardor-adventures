#!/usr/bin/env node
// Approve an event's crew plan, so the crew map and cards stop saying "Draft". Asks before it changes anything.
//   npm run approve                        the next event with a crew plan
//   npm run approve -- resolution-run      that event
//   npm run approve -- resolution-run --undo    back to Draft (confirmed spots stay confirmed)
// It only changes the labels. The crew page goes on the website only with "crew": { "online": true }.
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..'), DIR = path.join(ROOT, 'data', 'events');
const args = process.argv.slice(2), want = args.find((a) => !a.startsWith('--')), undo = args.includes('--undo');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const all = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => {
  const file = path.join(DIR, f), ev = JSON.parse(fs.readFileSync(file, 'utf8')), year = Object.keys(ev.years || {}).sort().pop();
  return { file, ev, y: (ev.years || {})[year] || {} };
}).filter((e) => e.y.crew?.stations?.length).sort((a, b) => (a.y.date || '').localeCompare(b.y.date || ''));
const hit = want ? all.find((e) => e.ev.slug === want) : all.find((e) => e.y.date >= today);
if (!hit) { console.error('No crew plan found. Use the event name from its web address, e.g. npm run approve -- resolution-run'); process.exit(1); }
const { file, ev } = hit, crew = hit.y.crew, name = ev.shortName || ev.name;
const save = () => {
  // read it again: the map tool may have saved while the questions were open
  const now = JSON.parse(fs.readFileSync(file, 'utf8')), c = now.years[Object.keys(now.years).sort().pop()].crew;
  return (fn) => { fn(c); fs.writeFileSync(file, JSON.stringify(now, null, 2) + '\n'); };
};
const pdfs = () => spawnSync(process.execPath, [path.join(__dirname, 'crew-packet.js'), ev.slug], { stdio: 'inherit' });

(async () => {
  if (undo) { save()((c) => { c.approved = false; }); console.log(`${name}: back to Draft.`); pdfs(); return; }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const lines = rl[Symbol.asyncIterator]();
  const yes = async (q) => { process.stdout.write(`${q} (y/n) `); const { value } = await lines.next(); return /^y(es)?$/i.test((value || '').trim()); };
  console.log(`\n${name}, ${hit.y.date}: crew plan is ${crew.approved ? 'APPROVED' : 'DRAFT'}.\n`);
  let n = 0, s = 0;
  const open = crew.stations.map((x) => ({ x, no: x.type === 'sign' ? `S${++s}` : String(++n) })).filter(({ x }) => x.approx || x.approxB);
  let spots = [];
  if (open.length) {
    console.log('These spots still say "Exact spot to confirm":');
    for (const { x, no } of open) console.log(`  ${no.padEnd(3)} ${x.role}  (${[x.approx && 'Plan A', x.approxB && 'Plan B'].filter(Boolean).join(' and ') || ''})`);
    console.log('');
    if (open.some(({ x }) => x.approx) && await yes('Are all the Plan A spots above right on the map?')) spots.push('approx');
    if (open.some(({ x }) => x.approxB) && await yes('Are all the Plan B spots above right on the map?')) spots.push('approxB');
  }
  const ok = crew.approved || await yes('Approve the whole plan (stations, times, people) and remove "Draft"?');
  rl.close();
  if (!spots.length && (!ok || crew.approved)) { console.log('\nNothing changed.'); return; }
  save()((c) => { if (ok) c.approved = true; for (const st of c.stations) for (const k of spots) delete st[k]; });
  console.log(`\nSaved. ${ok ? 'The plan is approved.' : 'Still Draft.'}${spots.length ? ' Spots confirmed.' : ''} Remaking the PDFs:`);
  pdfs();
})();
