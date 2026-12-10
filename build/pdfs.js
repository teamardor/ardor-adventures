#!/usr/bin/env node
// Every handout for an event in one go: the crew PDFs (course lead, station cards) and all partner PDFs.
//   npm run pdfs                      the next event that has any
//   npm run pdfs -- resolution-run    that event
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..'), PACKETS = path.join(ROOT, 'docs', 'marketing', 'course-packets');
const packets = fs.existsSync(PACKETS) ? fs.readdirSync(PACKETS).filter((f) => f.endsWith('.json')).map((f) => ({ id: f.slice(0, -5), event: JSON.parse(fs.readFileSync(path.join(PACKETS, f), 'utf8')).event })) : [];
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const events = fs.readdirSync(path.join(ROOT, 'data', 'events')).filter((f) => f.endsWith('.json')).map((f) => {
  const ev = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'events', f), 'utf8')), y = (ev.years || {})[Object.keys(ev.years || {}).sort().pop()] || {};
  return { slug: ev.slug, name: ev.shortName || ev.name, date: y.date || '', crew: !!y.crew?.stations?.length, packets: packets.filter((p) => p.event === ev.slug).map((p) => p.id) };
}).filter((e) => e.crew || e.packets.length).sort((a, b) => a.date.localeCompare(b.date));

const want = process.argv[2], ev = want ? events.find((e) => e.slug === want) : events.find((e) => e.date >= today);
if (!ev) { console.error(want ? `No crew map or partner PDFs for "${want}". There are: ${events.map((e) => e.slug).join(', ') || 'none'}` : 'No upcoming event has a crew map or partner PDFs yet.'); process.exit(1); }
console.log(`${ev.name}, ${ev.date}`);
let failed = 0;
const run = (script, arg) => { if (spawnSync(process.execPath, [path.join(__dirname, script), arg], { stdio: 'inherit' }).status) failed++; };
if (ev.crew) run('crew-packet.js', ev.slug);
ev.packets.forEach((id) => run('course-packet.js', id));
console.log(failed ? `${failed} did not work: see above.` : 'Done. They are in docs/marketing/crew and docs/marketing/course-packets.');
process.exitCode = failed ? 1 : 0;
