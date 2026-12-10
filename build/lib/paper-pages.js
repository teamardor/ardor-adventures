// What goes on the printable course sheets and the crew maps. Both are built from the event file:
//   years.<year>.races[].course (and course.planB)  -> one sheet per race and plan
//   years.<year>.crew                               -> crew map for Plan A and Plan B, one card per station
// Roles only: never names, phone numbers or pay (the site and the repo are public). Crew write those on the card by hand.
'use strict';
const fs = require('fs');
const path = require('path');
const { drawMap, drawProfile, pointAt, passes, iconSvg, SURFACE, ICON_COLOR } = require('./paper-map');

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const LABEL = { start: 'Start', finish: 'Finish', aid: 'Aid station', turnaround: 'Turnaround', restroom: 'Restrooms', plunge: 'Plunge', parking: 'Parking', water: 'Water', view: 'Viewpoint' };
const STATION = { // crew station types: name, colour
  venue: ['Race site', '#003366'], finish: ['Finish', '#001a33'], aid: ['Aid station', '#0369a1'], marshal: ['Course marshal', '#b45309'],
  medical: ['Medical', '#c8102e'], plunge: ['Plunge and water', '#0e7490'], sweep: ['Moves with the runners', '#6b3fa0'], sign: ['Sign, nobody there', '#4b5563'],
};
const RACE_COLOR = ['#6B3FA0', '#c8102e', '#0a7f3f', '#003366', '#b45309'];
const mileText = (m) => (Math.round(m * 100) / 100).toString();
const clock = (min) => { const h = Math.floor(min / 60) % 24, m = Math.round(min % 60); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const minutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

function loadCourse(root, slug, id) {
  const f = path.join(root, 'data', 'courses', slug, `${id}.json`);
  return fs.existsSync(f) ? readJson(f) : null;
}
const loadBasemap = (root, slug) => { const f = path.join(root, 'data', 'basemaps', `${slug}.json`); return fs.existsSync(f) ? readJson(f) : null; };

// ---------------------------------------------------------------- runner sheets
function courseSheets(root, ev) {
  const basemap = loadBasemap(root, ev.slug);
  if (!basemap || !ev.courseMap) return [];
  const sheets = [];
  const add = (race, plan) => {
    if (!race.dataUrl) return;
    const c = readJson(path.join(root, race.dataUrl.replace(/^\//, '')));
    const spots = (race.points || []).map((p) => {
      const mi = p.mile ?? (p.at === 'finish' ? c.distanceMi : p.at === 'start' ? 0 : null);
      const ll = p.lng != null ? [p.lng, p.lat] : mi != null ? pointAt(c.coords, mi) : null;
      return ll ? { ...p, mi, ll } : null;
    }).filter(Boolean);
    const svg = drawMap({
      basemap, labels: ev.mapLabels || [], width: 720, height: 585 - Math.max(0, Math.ceil(spots.length / 2) - 3) * 44, title: `${race.name} course map`,
      routes: [{ coords: c.coords, distanceMi: c.distanceMi, surfaces: race.surfaces }],
      marks: spots.map((p) => ({ lng: p.ll[0], lat: p.ll[1], icon: p.type, color: ICON_COLOR[p.type] || '#003366', r: 12 })),
    });
    const surfaces = [...new Set((race.surfaces || []).map((s) => s.type))];
    sheets.push({
      id: race.sheetId, url: race.sheetUrl, plan, planName: plan ? ev.finishPlan?.labels?.[plan] : null, raceName: race.raceName || race.name,
      mapHash: race.hash, start: race.start, map: svg, profile: drawProfile(c), distance: `${c.distanceMi.toFixed(2)} mi`,
      gain: `${c.gainFt.toLocaleString('en-US')} ft`, high: `${c.maxFt.toLocaleString('en-US')} ft`, confirmed: race.confirmed,
      surfaces: (surfaces.length ? surfaces : ['road']).map((t) => ({ name: (SURFACE[t] || SURFACE.road)[0], color: (SURFACE[t] || SURFACE.road)[1] })),
      points: spots.slice().sort((a, b) => (a.mi ?? 1e9) - (b.mi ?? 1e9)).map((p) => ({ icon: iconSvg(p.type, 18), mile: p.mi == null ? '' : mileText(p.mi), name: p.name || LABEL[p.type], note: p.note || '' })),
    });
  };
  for (const r of ev.courseMap.races) { add(r, ev.courseMap.hasPlans ? 'A' : null); if (r.planB) add(r.planB, 'B'); }
  return sheets;
}

// ---------------------------------------------------------------- crew maps
function crewView(root, ev, y) {
  const crew = y.crew, basemap = loadBasemap(root, ev.slug);
  if (!crew?.stations?.length || !basemap) return null;
  const hasPlans = !!ev.finishPlan;
  const races = (y.races || []).filter((r) => r.course && !r.courseOf);
  const numbers = {}; let n = 0, s = 0; // a station keeps its number in both plans
  for (const st of crew.stations) numbers[st.id] = st.type === 'sign' ? `S${++s}` : String(++n);

  const plans = (hasPlans ? ['A', 'B'] : ['A']).map((plan) => {
    const B = plan === 'B';
    const routes = races.map((r, i) => ({ race: r, color: r.color || RACE_COLOR[i % RACE_COLOR.length], c: loadCourse(root, ev.slug, B ? `${r.id}-planb` : r.id) }));
    const missing = routes.filter((r) => !r.c).map((r) => r.race.name);
    const drawn = routes.filter((r) => r.c).map((r) => ({ coords: r.c.coords, distanceMi: r.c.distanceMi, color: r.color }));
    const stations = crew.stations.filter((st) => !st.plans || st.plans.includes(plan)).map((st) => {
      // Plan B uses its own position when it has one ("atB"); null = waits for the Plan B route
      const at = B && st.atB !== undefined ? st.atB : st.at;
      let ll = null, waiting = false;
      if (at?.lng != null) ll = [at.lng, at.lat];
      else if (at?.race) {
        const c = loadCourse(root, ev.slug, B ? `${at.race}-planb` : at.race);
        if (c) ll = pointAt(c.coords, at.at === 'finish' ? c.distanceMi : at.mile); else waiting = true;
      } else if (B && st.atB === null) waiting = true;
      const onCourse = ll && ['aid', 'marshal', 'sign', 'medical'].includes(st.type) && !st.offCourse;
      const runners = onCourse ? routes.filter((r) => r.c).map((r) => {
        const at = passes(r.c.coords, ll, st.reachM || 45).filter((m) => m > 0.05 && m < r.c.distanceMi - 0.05);
        if (!at.length) return null;
        const [fast, slow] = (crew.paces || {})[r.race.id] || [5.5, 20], t0 = minutes(r.race.start);
        return { race: r.race.name, color: r.color, miles: at.map((m) => m.toFixed(1)).join(' and '),
          first: clock(Math.floor((t0 + at[0] * fast) / 5) * 5), last: clock(Math.ceil((t0 + at[at.length - 1] * slow) / 5) * 5) };
      }).filter(Boolean) : [];
      const [typeName, color] = STATION[st.type] || STATION.venue;
      const approx = B ? st.approxB : st.approx;
      return {
        ...st, role: (B && st.roleB) || st.role, people: (B && st.peopleB) || st.people, n: numbers[st.id], plan, key: `${plan.toLowerCase()}-${st.id}`, typeName, color, ll, waiting, approx, isSign: st.type === 'sign', runners, hasRunners: runners.length > 0,
        offRoute: !!(ll && B && onCourse && !missing.length && !runners.length),
        where: (B && st.whereB) || st.where || '', jobs: [...(st.jobs || []), ...((B ? st.jobsB : st.jobsA) || [])],
        shift: (B && st.shiftB) || st.shift || '', coords: ll ? `${ll[1].toFixed(5)}, ${ll[0].toFixed(5)}` : null,
        dirUrl: ll ? `https://www.google.com/maps/dir/?api=1&destination=${ll[1].toFixed(6)},${ll[0].toFixed(6)}` : null,
      };
    });
    const mark = (st, extra) => ({ lng: st.ll[0], lat: st.ll[1], text: st.n, color: st.color, r: st.isSign ? 10 : 12, title: `${st.n} ${st.role}`, href: `#${st.key}`, ...extra });
    const placed = stations.filter((st) => st.ll);
    const site = placed.filter((st) => ['venue', 'finish', 'plunge', 'medical'].includes(st.type));
    const away = placed.filter((st) => !site.includes(st));
    const base = { basemap, labels: ev.mapLabels || [], routes: drawn, miles: false };
    // the whole course with the course stations, and a close-up of the race site where the rest sit side by side
    const overview = drawMap({ ...base, title: `Crew map, Plan ${plan}`, width: 720, height: 640, marks: [...away.map((st) => mark(st)), ...(site.length ? [{ ...mark(site[0]), text: 'Site', title: 'Race site: see the close-up', color: '#003366', r: 14, href: `#site-${plan.toLowerCase()}`, ...centre(site) }] : [])] });
    const siteMap = site.length ? drawMap({ ...base, title: `Race site, Plan ${plan}`, width: 720, height: 420, view: fit(site), marks: site.map((st) => mark(st)) }) : null;
    for (const st of placed) if (!st.isSign) st.map = drawMap({ ...base, title: `Station ${st.n}: ${st.role}`, width: 720, height: 430, view: { center: st.ll, spanM: site.includes(st) ? 190 : 360 }, marks: [mark(st, { r: 18, href: null })] });
    const staffed = stations.filter((st) => !st.isSign), signs = stations.filter((st) => st.isSign);
    return { plan, lower: plan.toLowerCase(), isB: B, name: ev.finishPlan?.labels?.[plan] || null, venue: ev.finishPlan?.venues?.[plan] || null, current: ev.finishPlan?.current === plan,
      staffed, signs, hasSigns: signs.length > 0, overview, siteMap, missing: missing.join(', '), hasMissing: missing.length > 0,
      races: routes.filter((r) => r.c).map((r) => ({ name: r.race.name, color: r.color, start: r.race.start })) };
  });
  return { draft: !crew.approved, hasPlans, plans, start: ev.finishPlan?.current || 'A', announce: ev.finishPlan?.announce || null, emergency: crew.emergency || null,
    types: Object.entries(STATION).filter(([t]) => crew.stations.some((x) => x.type === t)).map(([, [name, color]]) => ({ name, color })) };
}
const centre = (list) => ({ lng: list.reduce((t, s) => t + s.ll[0], 0) / list.length, lat: list.reduce((t, s) => t + s.ll[1], 0) / list.length });
function fit(list) { // a view that holds every station, at 720 x 420
  const x = list.map((s) => s.ll[0]), y = list.map((s) => s.ll[1]), c = [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2];
  const w = (Math.max(...x) - Math.min(...x)) * 111320 * Math.cos(c[1] * Math.PI / 180), h = (Math.max(...y) - Math.min(...y)) * 111320;
  return { center: c, spanM: Math.max(130, h * 1.7, w * 1.45 * 420 / 720) };
}

module.exports = { courseSheets, crewView };
