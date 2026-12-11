// Course map checks, shared by the build (prints warnings) and the local course editor (shows them per race).
// Looks at each event's newest year only: that's the year the course maps page shows.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WANT_PHOTO, allSpots, photoNear } = require('./spot-photos');

const M_PER_KM = 1000, M_PER_MI = 1609.344;
const TOLERANCE = 0.03;        // measured route may differ from the advertised distance by 3%
const CONFIRM_DAYS = 60;       // within this many days of race day, a course carried over needs confirming

// Advertised distance in miles: race.distanceKm, or read from the name ("5K", "Half Marathon", "9 Miler")
function advertisedMi(race) {
  if (race.distanceKm) return race.distanceKm * M_PER_KM / M_PER_MI;
  const n = String(race.name || '');
  if (/half/i.test(n)) return 13.1;
  if (/marathon/i.test(n)) return 26.2;
  let m = n.match(/(\d+(?:\.\d+)?)\s*k\b/i);
  if (m) return Number(m[1]) * M_PER_KM / M_PER_MI;
  m = n.match(/(\d+(?:\.\d+)?)\s*-?\s*mi(?:le|ler)?\b/i);
  if (m) return Number(m[1]);
  return null;
}

const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const hashOf = (file) => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 12);

// A race's Plan B course, shaped like a race of its own (its files are named <race>-planb)
const planBRace = (race) => (race.course?.planB ? { id: `${race.id}-planb`, name: `${race.name} (Plan B)`, distanceKm: race.distanceKm || advertisedMi(race) * M_PER_MI / M_PER_KM || null, course: race.course.planB } : null);

// One race's problems: [{ level: 'warn' | 'info', text }]
function checkRace(root, ev, year, y, race, today) {
  const out = [];
  const add = (level, text) => out.push({ level, text });
  const c = race.course;
  if (race.courseOf) {
    if (!y.races.some((r) => r.id === race.courseOf)) add('warn', `uses the course of "${race.courseOf}", which isn't a race this year`);
    return out;
  }
  const src = c && (c.route || c.gpx);
  if (!src) {
    const soon = /-planb$/.test(race.id) && y.date && today && days(today, y.date) >= 0 && days(today, y.date) <= CONFIRM_DAYS;
    add(soon ? 'warn' : 'info', soon ? `no course map yet: Plan B needs its own route (race day in ${days(today, y.date)} days)` : 'no course map yet'); return out;
  }
  const file = path.join(root, 'static', src);
  if (!fs.existsSync(file)) { add('warn', `route file missing: static${src}`); return out; }
  const dataFile = path.join(root, 'data', 'courses', ev.slug, `${race.id}.json`);
  if (!fs.existsSync(dataFile)) { add('warn', 'route not processed yet: run npm run courses'); return out; }
  const cd = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  if (cd.sourceHash !== hashOf(file) || cd.source !== src) add('warn', 'route changed since it was processed: run npm run courses');
  const dist = cd.distanceMi;
  const adv = advertisedMi(race);
  // untimed events have '-ish' distances: allow 10%
  if (adv && Math.abs(dist - adv) / adv > (ev.untimed ? 0.1 : TOLERANCE)) add('warn', `route measures ${dist.toFixed(2)} mi, but the race is ${adv.toFixed(2)} mi`);
  for (const p of c.points || []) {
    const label = p.name || p.type;
    if (p.mile != null && (p.mile < 0 || p.mile > dist + 0.05)) add('warn', `${label} at mile ${p.mile} is past the end of the route (${dist.toFixed(2)} mi)`);
    if (p.mile == null && p.at == null && (p.lng == null || p.lat == null)) add('warn', `${label} has no position`);
  }
  // photos are optional, so this is a reminder and never a warning
  const spots = (c.points || []).some((p) => WANT_PHOTO.includes(p.type) && !p.photo) ? allSpots(root, ev.slug, y) : [];
  const bare = spots.filter((x) => x.id === race.id && WANT_PHOTO.includes(x.pt.type) && !x.pt.photo && !photoNear(spots, [x.pt.type], x.ll));
  if (bare.length) add('info', `no photo yet: ${[...new Set(bare.map((x) => x.pt.name || x.pt.type))].join(', ')}`);
  const gone = [...new Set((c.points || []).map((p) => p.photo).filter((f) => f && !fs.existsSync(path.join(root, 'static', f))))];
  if (gone.length) add('warn', `photo file missing: static${gone.join(', static')}`);
  const s = [...(c.surfaces || [])].sort((a, b) => a.from - b.from);
  if (s.length) {
    if (s[0].from > 0.05) add('warn', `surfaces start at mile ${s[0].from}, not at the start`);
    for (let i = 1; i < s.length; i++) {
      if (s[i].from - s[i - 1].to > 0.05) add('warn', `surface gap between miles ${s[i - 1].to} and ${s[i].from}`);
      if (s[i - 1].to - s[i].from > 0.05) add('warn', `surfaces overlap around mile ${s[i].from}`);
    }
    if (dist - s[s.length - 1].to > 0.1) add('warn', `surfaces end at mile ${s[s.length - 1].to}, before the finish (${dist.toFixed(2)} mi)`);
  }
  // a course carried over from last year: confirm it (or change it) once race day is close
  if (y.date && today && c.confirmed !== year) {
    const d = days(today, y.date);
    if (d >= 0 && d <= CONFIRM_DAYS) add('warn', `course not confirmed for ${year} (race day in ${d} days)`);
    else if (d > CONFIRM_DAYS) add('info', `course not confirmed for ${year} yet`);
  }
  return out;
}

// Every event's newest year: [{ slug, name, year, race, raceName, level, text }]
function checkCourses(root, events, today) {
  const out = [];
  for (const ev of events) {
    if (ev.retired) continue;
    const years = Object.keys(ev.years || {}).sort();
    const year = years[years.length - 1];
    const y = ev.years[year];
    if (!y || !y.races || (y.date && today && y.date < today)) continue; // already raced: nothing to fix now
    for (const race of y.races.flatMap((r) => [r, planBRace(r)]).filter(Boolean)) {
      for (const p of checkRace(root, ev, year, y, race, today)) out.push({ slug: ev.slug, name: ev.name, year, race: race.id, raceName: race.name, ...p });
    }
  }
  return out;
}

module.exports = { checkCourses, checkRace, planBRace, advertisedMi, hashOf };
