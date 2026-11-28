#!/usr/bin/env node
// One-time migration: legacy/assets/data/{results,upcomingevents}.json -> data/events/<slug>.json
// Skips any event file that already exists, so hand-edited events are never overwritten.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const L = path.join(ROOT, 'legacy/assets/data');
const results = JSON.parse(fs.readFileSync(path.join(L, 'results.json'), 'utf8'));
const upcoming = JSON.parse(fs.readFileSync(path.join(L, 'upcomingevents.json'), 'utf8'));

const SLUGS = {
  'Dia de los Muertos Endurance Run': 'dia-de-los-muertos',
  'Lincoln City Half': 'lincoln-city-half',
  'Loyalty Days Run': 'loyalty-days',
  'McKenzie River Trail Run': 'mckenzie-river-trail-run',
  'Newport Celebration Run': 'celebration-run',
  'Newport Pride Run': 'pride-run',
  'Newport Resolution Run & Plunge': 'resolution-run',
  'Newport Shamrock Run': 'shamrock-run',
  'Newport Turkey Trot': 'turkey-trot',
  'RUN LOVE RUN': 'run-love-run',
  'Tufted Puffin Endurance Run': 'tufted-puffin',
  'Twisted Pine Run': 'twisted-pine',
  'Wilder Summer Solstice Run': 'summer-solstice',
  'Summer Trail Series': 'summer-solstice',
  'Perpetua Fatass': 'perpetua-fatass',
};
const pad = (d) => d && d.replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m, y, mo, da) => `${y}-${mo.padStart(2, '0')}-${da.padStart(2, '0')}`);
const raceId = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const events = {};
const get = (name) => {
  const slug = SLUGS[name];
  if (!slug) throw new Error(`No slug for "${name}"`);
  return (events[slug] ||= { slug, name, years: {} });
};

for (const [name, years] of Object.entries(results)) {
  const ev = get(name);
  for (const [yr, id] of Object.entries(years)) (ev.years[yr] ||= {}).timing = { raceresultEventId: id };
}
for (const u of upcoming) {
  const ev = get(u.name);
  if (u.name !== 'Summer Trail Series') ev.name = u.name;
  ev.image = u.imageUrl;
  ev.highlights = (u.features || []).map((f) => ({ title: f }));
  const date = pad(u.startDate);
  const yr = date.slice(0, 4);
  const y = (ev.years[yr] ||= {});
  y.date = date;
  if (pad(u.endDate) && pad(u.endDate) !== date) y.endDate = pad(u.endDate);
  y.registration = { url: u.registrationLink.replace(/\/$/, '') };
  if (u.distances?.length) y.races = u.distances.map((d) => ({ id: raceId(d), name: d }));
  if (u.volunteerLink) y.volunteer = { url: u.volunteerLink };
}

// Facts known from the old site that the JSON lists don't carry
const extra = {
  'mckenzie-river-trail-run': { listed: false, needsReview: 'Timing-only event? Hidden from event lists, shown in results.' },
  'summer-solstice': { name: 'Wilder Summer Solstice Run' },
  'resolution-run': { needsReview: 'Old site had both resolution-run/ and resolution-run-new/; confirm current content.' },
};

const outDir = path.join(ROOT, 'data/events');
fs.mkdirSync(outDir, { recursive: true });
let made = 0;
for (const ev of Object.values(events)) {
  Object.assign(ev, extra[ev.slug]);
  const file = path.join(outDir, `${ev.slug}.json`);
  if (fs.existsSync(file)) { console.log(`skip  ${ev.slug} (exists)`); continue; }
  const ordered = { slug: ev.slug, name: ev.name, ...ev, years: Object.fromEntries(Object.entries(ev.years).sort()) };
  fs.writeFileSync(file, JSON.stringify(ordered, null, 2) + '\n');
  console.log(`wrote ${ev.slug}  (${Object.keys(ev.years).length} years)`);
  made++;
}
console.log(`${made} event files written`);
