// Loads data/, fills defaults, and works out each event's status and page list.
'use strict';
const fs = require('fs');
const path = require('path');
const { parseDay, time } = require('./helpers');
const { resolveTheme } = require('./themes');
const { sharePhotos } = require('./spot-photos');

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { throw new Error(`${path.relative(process.cwd(), file)}: ${e.message}`); }
};

// Today's calendar date in Oregon, overridable with BUILD_DATE=YYYY-MM-DD for testing.
function today() {
  if (process.env.BUILD_DATE) return process.env.BUILD_DATE;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
}
const addDays = (d, n) => { const x = parseDay(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);

// Page types every event can have. A page is built only when its data exists,
// so adding data to event.json is all it takes to grow an event's menu.
const PAGE_TYPES = [
  { id: 'overview',    label: 'Overview',    path: '',             has: () => true },
  { id: 'schedule',    label: 'Schedule',    path: 'schedule/',    has: (e, y) => !!y.schedule?.length },
  { id: 'course-maps', label: 'Course Maps', path: 'course-maps/', has: (e, y) => (y.races || []).some((r) => r.course) },
  { id: 'faq',         label: 'FAQ',         path: 'faq/',         has: (e) => !!e.faq?.length },
  { id: 'start-list',  label: "Who's Running",  path: 'start-list/',  has: (e, y, s) => !!(y.timing?.raceresultEventId || y.registration?.liveStartList) && ['registration', 'race-week', 'race-day'].includes(s) },
  { id: 'results',     label: 'Results',     path: 'results/',     has: (e) => e.resultYears.length > 0 },
  { id: 'photos',      label: 'Photos',      path: 'photos/',      has: (e) => !!e.photos?.archiveUrl || Object.values(e.years).some((y) => y.photos) },
  { id: 'volunteer',   label: 'Volunteer',   path: 'volunteer/',   has: (e, y) => !e.retired && !!(e.volunteer || y.volunteer?.url) },
  { id: 'our-cause',   label: 'Our Cause',   path: 'our-cause/',   has: (e) => !!e.cause?.about },
  { id: 'sponsors',    label: 'Sponsors',    path: 'sponsors/',    has: (e, y) => !!y.sponsors?.length },
  // For registered runners, not in the event menu: linked from the registration confirmation email
  { id: 'youre-in',    label: "You're In",   path: 'youre-in/',    has: (e, y) => !!y.registration?.url && !!y.date, inNav: false, noCta: true },
  // Staff tool, not in the event menu: offline sign-out/sign-in kiosk for untimed group runs
  { id: 'check-in',    label: 'Check-In',    path: 'check-in/',    has: (e) => !!e.checkIn, inNav: false },
  // For finishers, not in the event menu: the post-race survey, linked from the day-after email
  { id: 'survey',      label: 'How did we do?',     path: 'survey/',      has: (e) => !!e.survey, inNav: false, noCta: true },
];

// Post-race survey: the shared core questions from data/surveys.json plus the event's own choices and
// questions from years.<year>.survey. Answer values are option ids, so they compare across events and years.
function buildSurvey(ev, y, yearKey, core) {
  const s = y.survey;
  if (!s || !core) return null;
  const name = ev.shortName || ev.name;
  const opt = (o) => ({ value: o.id, label: o.label });
  const questions = [];
  for (const q of core.core) {
    if (q.type === 'race') {
      const options = [...(y.races || []).map((r) => ({ value: r.id, label: r.name })), ...(s.raceOptions || []).map(opt)];
      if (options.length > 1) questions.push({ id: q.id, type: 'choice', label: q.label, options });
      continue;
    }
    const extra = { reason: s.reasonOptions, heard: s.heardOptions }[q.id] || [];
    questions.push({ ...q, options: q.options ? [...q.options, ...extra, ...(q.other ? [q.other] : [])].map(opt) : undefined });
  }
  for (const q of s.questions || []) questions.push({ ...q, options: q.options ? q.options.map(opt) : undefined });
  return {
    id: `${ev.slug}-${yearKey}`, year: yearKey,
    opens: s.opens || y.date, closes: s.closes || (y.date ? addDays(y.date, 8) : null),
    intro: s.intro || null, extraThanks: s.thanks || null,
    questions: questions.map((q, i) => ({
      ...q, num: i + 1, label: String(q.label).replace(/\{event\}/g, name),
      isScale: q.type === 'scale', isChoice: q.type === 'choice', isText: q.type === 'text',
      scale: q.type === 'scale' ? Array.from({ length: 11 }, (_, v) => ({ v })) : undefined,
    })),
  };
}

// Winners per race from an archive: top 3 women and men (or top 3 overall when the list has
// no gender). Kids races get a finisher count only: no podium for minors.
function summarize(archive) {
  // Kids races get no card at all: their times stay in the full results below.
  return archive.races.filter((race) => !/kid|youth|child/i.test(race.name)).map((race) => {
    const placed = race.results.filter((r) => r.place);
    // timed (fixed-time) races are won on distance, not time
    const mark = (r) => (race.timed && r.miles != null ? `${r.miles} mi` : r.time);
    const byGender = (g) => placed.filter((r) => r.gender === g)
      .sort((a, b) => (a.genderPlace || a.place) - (b.genderPlace || b.place)).slice(0, 3)
      .map((r, i) => ({ pos: r.genderPlace || i + 1, name: r.name, time: mark(r), city: r.city }));
    const women = byGender('F'), men = byGender('M');
    const overall = women.length || men.length ? [] : placed.slice(0, 3).map((r, i) => ({ pos: i + 1, name: r.name, time: mark(r), city: r.city }));
    return {
      name: race.name, finishers: race.finishers,
      groups: [
        women.length && { label: 'Women', people: women },
        men.length && { label: 'Men', people: men },
        overall.length && { label: 'Overall', people: overall },
      ].filter(Boolean),
    };
  });
}

function computeStatus(ev, y, now) {
  if (ev.statusOverride) return ev.statusOverride;
  if (!y.date) return 'tba';
  const end = y.endDate || y.date;
  if (now > end) return 'post-race';
  if (now >= y.date) return 'race-day';
  if (daysBetween(now, y.date) <= 7) return 'race-week';
  const r = y.registration || {};
  const open = r.url && (!r.opens || now >= r.opens) && (!r.closes || now <= r.closes.slice(0, 10));
  return open ? 'registration' : 'upcoming';
}

// Start list settings for a one-distance timed loop race (course.lapHours + lapMilestones): no distances to compare,
// so "Who's Running" shows what the laps add up to, plus the deadlines that matter (price steps, keyDates with "chip").
// "startListLook": "storm-plate" dresses the page as the race's Storm Plate and Storm Log.
function lapsFor(ev, y, root) {
  const race = y.races?.length === 1 ? y.races[0] : null, c = race?.course;
  if (!c?.lapHours || !c.milestoneRows) return null;
  return {
    hours: c.lapHours, lap: c.lapStats.distance, note: c.distanceNote || null, courseUrl: `${ev.url}course-maps/`,
    rows: c.milestoneRows.map((m) => ({ label: m.label, laps: m.laps, distance: m.distance })),
    prices: (race.tiers || []).slice(0, -1).map((t) => addDays(t.until, 1)), // the days the price goes up
    chips: (ev.keyDates || []).filter((k) => k.chip).map((k) => ({ until: k.date, text: k.chip })),
    cap: y.registration?.cap || null,
    plate: ev.startListLook === 'storm-plate' ? {
      name: ev.shortName || ev.name, tagline: ev.startListTagline || null, start: race.start ? time(race.start) : null,
      place: ev.location?.city || null, date: y.date ? parseDay(y.date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : null,
      outline: loopOutline(readJson(path.join(root, 'data', 'courses', ev.slug, `${race.id}.json`)).coords, 100, 150),
    } : null,
  };
}

// A course line as a small SVG path, fitted and centered in w x h
function loopOutline(coords, w, h) {
  const k = Math.cos((coords[0][1] * Math.PI) / 180);
  const pts = coords.map(([lng, lat]) => [lng * k, -lat]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), sw = Math.max(...xs) - minX, sh = Math.max(...ys) - minY;
  const s = Math.min(w / sw, h / sh), ox = (w - sw * s) / 2, oy = (h - sh * s) / 2;
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(ox + (x - minX) * s).toFixed(1)} ${(oy + (y - minY) * s).toFixed(1)}`).join('') + 'Z';
}

function loadEvent(file, ctx) {
  const ev = readJson(file);
  ev._file = path.relative(ctx.root, file);
  ev.years = ev.years || {};
  const yearKeys = Object.keys(ev.years).sort();
  ev.currentYear = String(ev.currentYear || yearKeys[yearKeys.length - 1] || '');
  const y = ev.years[ev.currentYear] || {};
  ev.year = y;
  ev.url = `/events/${ev.slug}/`;
  // "retired": true = no longer held: off every event list, but its pages and results stay up.
  // "listed": false = hidden while details are worked out: off every list and out of search engines.
  ev.retired = !!ev.retired;
  ev.listed = ev.listed !== false && !ev.retired;
  ev.hidden = !ev.listed && !ev.retired;

  // Theme: preset from data/themes.json + overrides -> CSS variables (motif, readable text colours)
  const th = resolveTheme(ev.theme, ctx.themes, ev._file);
  if (th.errors.length) throw new Error(th.errors.join('; '));
  ev.theme = th.theme;
  ev.themeCss = th.css;

  // Sponsors: resolve ids to sponsor records
  y.sponsorList = (y.sponsors || []).map((s) => {
    const id = typeof s === 'string' ? s : s.id;
    return { ...ctx.sponsors[id], id, tier: typeof s === 'object' ? s.tier : undefined };
  });
  // the landowner whose trails we run on gets a thank-you on the course page (sponsors.json "hostNote")
  y.trailHost = y.sponsorList.find((sp) => sp.tier === 'Trail host' && sp.hostNote) || null;

  const now = ctx.today;

  // Price tiers by date: a race may list "tiers": [{ "until": "2027-01-31", "price": 75 }, ...] (each "until" is the
  // LAST day at that price). The build picks today's tier, so the price, the later price and the
  // "price goes up" date (registration.priceIncrease) move on by themselves at the next publish.
  if ((y.races || []).some((r) => Array.isArray(r.tiers) && r.tiers.length)) {
    let nextUp = null;
    for (const race of y.races) {
      if (!Array.isArray(race.tiers) || !race.tiers.length) continue;
      const tiers = [...race.tiers].sort((a, b) => a.until.localeCompare(b.until));
      let i = tiers.findIndex((t) => now <= t.until);
      if (i < 0) i = tiers.length - 1;
      race.price = tiers[i].price;
      race.priceLater = tiers[i + 1] ? tiers[i + 1].price : undefined;
      if (race.priceLater == null) delete race.priceLater;
      if (tiers[i + 1] && (!nextUp || tiers[i].until < nextUp)) nextUp = tiers[i].until;
    }
    y.registration = y.registration || {};
    if (nextUp) y.registration.priceIncrease = nextUp; else delete y.registration.priceIncrease;

    // Price ladder for the event home: one column per tier (current one marked, and re-marked in the
    // browser by date), one row per price list; races with the same tiers share a row (Half run + walk).
    const dates = [...new Set(y.races.flatMap((r) => (r.tiers || []).map((t) => t.until)))].sort();
    const names = y.registration.tierLabels || (dates.length === 3 ? ['Early', 'Regular', 'Late'] : dates.length === 2 ? ['Early', 'Regular'] : []);
    const cols = dates.map((until, k) => ({
      until, label: names[k] || `Through ${until}`, last: k === dates.length - 1 && until >= (y.date || ''),
      from: k ? dates[k - 1] : null, now: now <= until && (!k || now > dates[k - 1]),
    }));
    const rows = [];
    for (const race of y.races) {
      const prices = dates.map((d) => {
        if (!race.tiers?.length) return race.price;
        const t = [...race.tiers].sort((a, b) => a.until.localeCompare(b.until)).find((x) => d <= x.until);
        return t ? t.price : null;
      });
      if (prices.every((p) => p == null)) continue;
      const same = rows.find((r) => r.key === prices.join('|') && race.tiers?.length);
      if (same) same.names.push(race.name); else rows.push({ key: prices.join('|'), names: [race.name], flat: !race.tiers?.length, prices: prices.map((p, k) => ({ price: p, now: cols[k].now })) });
    }
    const label = (n) => (n.length === 2 && n[1] === `${n[0]} Walk` ? `${n[0]} (run or walk)` : n.join(' & '));
    y.priceTable = { cols, rows: rows.map((r) => ({ ...r, name: label(r.names) })) };
  }

  // Results: every year that has been raced and has a RACE|RESULT id or an archive file, newest first.
  // Each year gets its own page at /events/<slug>/results/<year>/. Results count as final
  // unless the year says "results": { "final": false } (provisional).
  // A saved archive (data/results/<slug>/<year>.json, made by build/archive-results.js) adds a
  // winners summary to that year's page and feeds the runner search.
  const archiveFor = (k) => {
    const f = path.join(ctx.root, 'data', 'results', ev.slug, `${k}.json`);
    return fs.existsSync(f) ? readJson(f) : null;
  };
  // Course maps: data/courses/<slug>/<race>.json (made by `npm run courses`) -> stats on each race,
  // plus a small config for the interactive map (the full line/profile is fetched by the browser).
  const mapRaces = [];
  sharePhotos(ctx.root, ev.slug, y); // a photo of a cone or an aid station shows in every race that uses that spot
  for (const race of y.races || []) {
    // a GPX named in the data but not yet in static/ gets no download link
    if (race.course?.gpx && !fs.existsSync(path.join(ctx.root, 'static', race.course.gpx))) race.course.gpxMissing = true;
    const f = path.join(ctx.root, 'data', 'courses', ev.slug, `${race.id}.json`);
    if (!race.course || !fs.existsSync(f)) continue;
    const c = readJson(f);
    const ft = (n) => `${Number(n).toLocaleString('en-US')} ft`;
    // "distance": "about 12 mi" overrides the GPS figure when the GPX is a simplified line that cuts corners
    race.course.stats = { distance: race.course.distance || `${c.distanceMi.toFixed(2)} mi`, distanceLabel: race.course.distance ? 'Distance' : null, gain: ft(c.gainFt), loss: ft(c.lossFt), high: ft(c.maxFt), steepest: `${c.maxGradePct}%` };
    race.course.dataUrl = `/data/courses/${ev.slug}/${race.id}.json`;
    const LABEL = { start: 'Start', finish: 'Finish', aid: 'Aid station', turnaround: 'Turnaround', restroom: 'Restrooms', plunge: 'Plunge', parking: 'Parking', water: 'Water', corner: 'Turn', view: 'Viewpoint' };
    const DIRECTIONS = new Set(['start', 'finish', 'parking', 'plunge', 'restroom']);
    // Key points table rows for one route (cd = its course data, or null while the route isn't mapped yet)
    const keyPointsFor = (points, cd, { planLabels } = {}) => {
      const mileOf = (pt) => pt.mile ?? (!cd ? null : pt.at === 'finish' ? cd.distanceMi : pt.at === 'start' ? 0 : null);
      // where a point is: its own lng/lat, or interpolated on the route at its mile
      const posAt = (mi) => {
        const k = cd.coords; let i = 1;
        while (i < k.length - 1 && k[i][2] < mi) i++;
        const a = k[i - 1], b = k[i], t = Math.max(0, Math.min(1, (mi - a[2]) / ((b[2] - a[2]) || 1)));
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      };
      const dirUrl = (pt) => {
        if (!DIRECTIONS.has(pt.type)) return null;
        const m = mileOf(pt);
        const ll = pt.lng != null ? [pt.lng, pt.lat] : m != null && cd ? posAt(m) : null;
        return ll ? `https://www.google.com/maps/dir/?api=1&destination=${ll[1].toFixed(6)},${ll[0].toFixed(6)}` : null;
      };
      const isB = (pt) => planLabels && pt.plan === 'B';
      return points.map((pt) => ({ ...pt, name: pt.name || LABEL[pt.type] || pt.type, dirUrl: dirUrl(pt),
        mileLabel: isB(pt) ? 'Plan B' : mileOf(pt) == null ? '' : String(Math.round(mileOf(pt) * 100) / 100), sortKey: isB(pt) ? 1e9 : mileOf(pt) ?? 1e8 }))
        .sort((a, b) => a.sortKey - b.sortKey);
    };
    // Plan A / Plan B: a race with "course.planB" gets its own bad-weather route. Plan A's map and table
    // then leave out the Plan B pins, which move to the Plan B route instead.
    const pb = race.course.planB;
    const pointsA = (race.course.points || []).filter((pt) => !(pb && pt.plan === 'B'));
    race.course.keyPoints = keyPointsFor(pointsA, c, { planLabels: !pb });
    // Loop sections: course.sections [{name, to, note}] in order, each starting where the last ended.
    // Distance and climb come from the measured course, so they follow a new GPX by themselves.
    if (race.course.sections?.length) {
      const prof = c.profile || [];
      let from = 0;
      race.course.sectionRows = race.course.sections.map((sec) => {
        const to = Math.min(sec.to ?? c.distanceMi, c.distanceMi);
        let up = 0, down = 0;
        for (let i = 1; i < prof.length; i++) {
          const [m0, e0] = prof[i - 1], [m1, e1] = prof[i];
          if (m1 <= from || m0 >= to) continue;
          const d = e1 - e0; if (d > 0) up += d; else down -= d;
        }
        const row = { name: sec.name, note: sec.note || null, from: from.toFixed(2), to: to.toFixed(2), length: `${(to - from).toFixed(2)} mi`, up, down };
        from = to;
        return row;
      });
      // the profile is finer than the smoothed totals: scale so the sections add up to the course's gain and loss
      const sum = (k) => race.course.sectionRows.reduce((t, r) => t + r[k], 0) || 1;
      const ku = c.gainFt / sum('up'), kd = c.lossFt / sum('down');
      for (const r of race.course.sectionRows) { r.up = `${Math.round(r.up * ku)} ft`; r.down = `${Math.round(r.down * kd)} ft`; }
    }
    // Lap milestones for timed loop races: course.lapMilestones ["10k", "half", "marathon", "50k", ...]
    // -> laps needed, distance, climb and the average pace that gets there by the cutoff.
    if (race.course.lapMilestones?.length) {
      const MS = { '5k': ['5K', 3.107], '10k': ['10K', 6.214], half: ['Half', 13.109], marathon: ['Marathon', 26.219], '50k': ['50K', 31.069], '50mi': ['50 miles', 50] };
      const hours = race.course.lapHours || 6;
      const pace = (min) => { const sec = Math.round(min * 60); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}/mi`; };
      race.course.milestoneRows = race.course.lapMilestones.filter((id) => MS[id]).map((id) => {
        const [label, mi] = MS[id];
        const laps = Math.ceil(mi / c.distanceMi - 1e-9);
        const dist = laps * c.distanceMi;
        return { label, laps, distance: dist.toFixed(1), climb: `${Math.round(laps * c.gainFt).toLocaleString('en-US')} ft`, pace: pace((hours * 60) / dist) };
      });
      race.course.lapStats = { distance: c.distanceMi.toFixed(2), gain: c.gainFt, hours };
    }
    let planB = null;
    if (pb) {
      const id = `${race.id}-planb`;
      const bf = path.join(ctx.root, 'data', 'courses', ev.slug, `${id}.json`);
      const bc = fs.existsSync(bf) ? readJson(bf) : null;
      // without its own list, Plan B shows the Plan B pins (finish, plunge) from the main list
      const pointsB = (pb.points || (race.course.points || []).filter((pt) => pt.plan === 'B' || pt.type === 'start')).map(({ plan, ...pt }) => pt);
      pb.keyPoints = keyPointsFor(pointsB, bc);
      pb.pending = !bc;
      if (bc) pb.stats = { distance: `${bc.distanceMi.toFixed(2)} mi`, gain: ft(bc.gainFt), loss: ft(bc.lossFt), high: ft(bc.maxFt), steepest: `${bc.maxGradePct}%` };
      const gpx = pb.gpx || pb.route;
      if (gpx && !fs.existsSync(path.join(ctx.root, 'static', gpx))) pb.gpxMissing = true;
      planB = { id, dataUrl: bc ? `/data/courses/${ev.slug}/${id}.json` : null, gpx: gpx || null, summary: pb.summary || null,
        surfaces: pb.surfaces || [], points: pointsB };
    }
    mapRaces.push({ id: race.id, name: race.course.mapName || race.name, dataUrl: race.course.dataUrl, gpx: race.course.gpx || race.course.route,
      surfaces: race.course.surfaces || [], points: pointsA, start: race.start || null, planB });
    for (const v of race.course.variants || []) {
      const id = `${race.id}-${v.id}`;
      const vf = path.join(ctx.root, 'data', 'courses', ev.slug, `${id}.json`);
      if (!fs.existsSync(vf)) continue;
      const vc = readJson(vf);
      v.mapId = id;
      v.stats = { distance: v.distance || `${vc.distanceMi.toFixed(2)} mi`, gain: ft(vc.gainFt), loss: ft(vc.lossFt), high: ft(vc.maxFt), steepest: `${vc.maxGradePct}%` };
      mapRaces.push({ id, name: v.name, dataUrl: `/data/courses/${ev.slug}/${id}.json`, gpx: v.gpx || v.route,
        surfaces: v.surfaces || race.course.surfaces || [], points: v.points || race.course.points || [], start: race.start || null });
    }
  }
  const fp = ev.finishPlan ? { ...ev.finishPlan, currentLabel: ev.finishPlan.current ? ev.finishPlan.labels?.[ev.finishPlan.current] : null } : null;
  const hasPlans = !!fp && mapRaces.some((r) => r.planB);
  if (fp) { fp.currentIsA = fp.current === 'A'; fp.currentIsB = fp.current === 'B'; }
  // Share links: #map-10k-plana and #map-10k-planb always open that exact race and plan (#map-10k follows the race-day plan).
  // Printable sheets exist when the event has a basemap (npm run basemap -- <slug>).
  const printable = fs.existsSync(path.join(ctx.root, 'data', 'basemaps', `${ev.slug}.json`));
  const dress = (r, plan, race) => {
    r.hash = `#map-${r.id}${plan === 'A' ? '-plana' : ''}`;
    r.sheetId = plan ? `${race.id}-plan-${plan.toLowerCase()}` : r.id;
    if (printable && r.dataUrl) r.sheetUrl = `${ev.url}course-maps/print/${r.sheetId}/`;
  };
  for (const r of mapRaces) { dress(r, hasPlans ? 'A' : null, r); if (r.planB) { dress(r.planB, 'B', r); r.planB.name = r.name; r.planB.start = r.start; } }
  for (const race of y.races || []) {
    const m = mapRaces.find((r) => r.id === race.id); if (!m || !race.course) continue;
    m.confirmed = race.course.confirmed === yearKeys[yearKeys.length - 1];
    race.course.mapHash = m.hash; race.course.sheetUrl = m.sheetUrl || null;
    race.course.gpxName = `${ev.slug}-${m.sheetId}.gpx`; // what the runner's download is called: resolution-run-10k-plan-a.gpx
    if (m.planB && race.course.planB) { m.planB.confirmed = race.course.planB.confirmed === yearKeys[yearKeys.length - 1]; race.course.planB.mapHash = m.planB.hash; race.course.planB.sheetUrl = m.planB.sheetUrl || null; race.course.planB.gpxName = `${ev.slug}-${m.planB.sheetId}.gpx`; }
  }
  ev.courseMap = mapRaces.length ? { slug: ev.slug, races: mapRaces, finishPlan: fp, hasPlans } : null;

  // Years the event didn't happen: { "cancelled": true, "cancelledReason": "COVID-19" } (shown on the results page)
  ev.cancelledYears = yearKeys.filter((k) => ev.years[k].cancelled).map((k) => ({ year: k, reason: ev.years[k].cancelledReason || null }));
  ev.resultYears = yearKeys
    .filter((k) => (ev.years[k].timing?.raceresultEventId || archiveFor(k)) && !(ev.years[k].date > now))
    .reverse()
    .map((k) => {
      const archive = archiveFor(k);
      const ry = {
        year: k, date: ev.years[k].date || archive?.date || undefined, ...ev.years[k].timing,
        final: ev.years[k].results?.final !== false, url: `${ev.url}results/${k}/`,
        eventSlug: ev.slug, eventName: ev.name, eventUrl: ev.url, image: ev.image,
        archive: archive ? `/data/results/${ev.slug}/${k}.json` : undefined,
        summary: archive ? summarize(archive) : undefined,
      };
      // Full rows stay out of JSON.stringify (manifest, events.json); the build reads them directly
      Object.defineProperty(ry, 'archiveData', { value: archive || undefined, enumerable: false });
      for (const race of archive?.races || []) Object.defineProperty(race, 'hasSplits', { value: race.results.some((r) => r.splits?.length), enumerable: false });
      return ry;
    });
  ev.status = computeStatus(ev, y, now);
  const s = ev.status;
  ev.is = {
    upcoming: s === 'upcoming', registration: s === 'registration', raceWeek: s === 'race-week',
    raceDay: s === 'race-day', postRace: s === 'post-race', tba: s === 'tba',
    regOpen: (s === 'registration' || s === 'race-week') && !!y.registration?.url,
    beforeRace: ['upcoming', 'registration', 'race-week'].includes(s),
  };
  // "Online registration opens <date>" while that date is still ahead
  ev.regOpens = y.registration?.opens && now < y.registration.opens ? y.registration.opens : null;
  // Registration that opens at a set time ("opensTime": "08:00", Pacific): the Register buttons are built
  // hidden and the browser shows them at that moment, so opening needs no publish.
  if (ev.regOpens && y.registration.url) {
    const off = new Date(`${ev.regOpens}T12:00:00Z`).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' }).match(/GMT([+-]\d+)/);
    const hh = String(Math.abs(+off[1])).padStart(2, '0');
    ev.regOpensAt = `${ev.regOpens}T${y.registration.opensTime || '00:00'}:00${+off[1] < 0 ? '-' : '+'}${hh}:00`;
    ev.regOpensTime = y.registration.opensTime ? time(y.registration.opensTime) : null;
  }
  ev.daysToGo = y.date && now < y.date ? daysBetween(now, y.date) : null;
  ev.isPast = !y.date || now > (y.endDate || y.date);
  ev.recentlyFinished = !!y.date && ev.isPast && daysBetween(y.endDate || y.date, now) <= 21;

  // Overview extras: upcoming key dates (past ones drop off), registration momentum, schedule folded in
  ev.keyDatesUpcoming = (ev.keyDates || []).filter((k) => k.date >= now && (!y.date || k.date <= y.date));
  if (!ev.keyDatesUpcoming.length || !ev.is.beforeRace) ev.keyDatesUpcoming = null;
  // "You're in" page (linked from the registration confirmation): add-to-calendar from the race starts,
  // running from 90 minutes before the first start to 3 hours after the last
  const calStarts = (y.races || []).map((r) => r.start).filter(Boolean).sort();
  if (y.date && calStarts.length) {
    const utc = (iso, addMin) => new Date(Date.parse(iso) + addMin * 60000).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const from = utc(pacificISO(y.date, calStarts[0]), -90), to = utc(pacificISO(y.date, calStarts[calStarts.length - 1]), 180);
    const where = [ev.location?.name, ev.location?.address || ev.location?.city].filter(Boolean).join(', ');
    const details = `${y.races.map((r) => r.name).join(', ')}. Everything you need: https://ardoradventures.com${ev.url}youre-in/`;
    ev.calendar = {
      from, to, title: ev.name, where, details,
      google: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ev.name)}&dates=${from}/${to}&location=${encodeURIComponent(where)}&details=${encodeURIComponent(details)}`,
    };
  }
  // Registration momentum: "155 runners registered · price goes up in 3 days" (or "· 23 joined this week").
  // The build writes the count it knows; site.js (ArdorMomentum) fills in the live count and the second half.
  // Below 25 runners (or the event's own "minShown", for small fields) the count is left out ("Registration is open").
  const MIN_SHOWN = ev.minShown || 25;
  const liveList = y.registration?.provider === 'runsignup' || !!y.registration?.liveStartList;
  if (ev.is.beforeRace && (ev.momentum?.registered || (liveList && ev.is.regOpen))) {
    const n = ev.momentum?.registered || 0;
    ev.momentumLine = n >= MIN_SHOWN ? `${n.toLocaleString('en-US')} runners registered` : 'Registration is open';
    ev.momentumData = {
      src: liveList ? `/data/live/${ev.slug}/start-list.json` : null, count: n || null, min: MIN_SHOWN,
      priceUp: ev.is.regOpen && y.registration?.priceIncrease ? addDays(y.registration.priceIncrease, 1) : null, // priceIncrease = last day at the old price shirt: ev.is.regOpen ? y.registration?.shirtDeadline || null : null,
    };
  }
  // Live start list (RunSignup events): the page reads /data/live/<slug>/start-list.json, written every
  // 5 minutes by the ArdorStartList Lambda (aws/start-list) from RunSignup, or from RACE|RESULT for events
  // registered elsewhere (registration.liveStartList: "raceresult", e.g. UltraSignup imported into RR14). Race week and race day add RACE|RESULT's list with bibs.
  ev.startList = {
    slug: ev.slug, date: y.date || null, live: y.registration?.provider === 'runsignup' || !!y.registration?.liveStartList,
    races: (y.races || []).map((r) => ({ id: r.id, name: r.name, start: r.start || null })),
    regUrl: ev.is.regOpen ? y.registration.url : null,
    priceIncrease: y.registration?.priceIncrease ? addDays(y.registration.priceIncrease, 1) : null, // the day the price goes up
    shirtDeadline: y.registration?.shirtDeadline || null,
    hasRr: !!y.timing?.raceresultEventId,
    showRr: !ev.untimed && !!y.timing?.raceresultEventId && (ev.is.raceWeek || ev.is.raceDay),
    laps: lapsFor(ev, y, ctx.root),
    // last year's finishers (saved results archive): the page tags runners who finished it ("Back again")
    lastResults: (() => { const r = ev.resultYears.find((x) => x.archive && x.year < ev.currentYear); return r ? { url: r.archive, year: r.year } : null; })(),
    name: ev.name,
    // untimed events (Perpetua Fatass): bibs exist only because RACE|RESULT needs them, so the page never shows them
    untimed: !!ev.untimed, label: ev.startListLabel || null,
    // below this many sign-ups the page shows a "be one of the first" note instead of a thin list (not in race week)
    minShown: MIN_SHOWN, min: ev.is.raceWeek || ev.is.raceDay ? 0 : MIN_SHOWN,
  };
  // After the race: a "thank you" landing page (src/partials/event-after-race.html) from the day after the race
  // until next year's registration opens, when the event's data file has an "afterRace" block.
  // For 45 days it leads with "Thank you"; after that with "See you next year".
  if (ev.afterRace && ev.is.postRace) {
    const a = ev.afterRace, next = a.next || {};
    const arch = ev.resultYears.find((r) => r.year === ev.currentYear)?.archiveData;
    const races = arch ? arch.races.map((r) => ({ name: r.name, finishers: r.results.length })) : [];
    const days = y.date ? daysBetween(y.endDate || y.date, now) : 999;
    if (!(next.registrationOpens && now >= next.registrationOpens)) {
      ev.afterRaceView = {
        thanks: days <= 45, title: days <= 45 ? (a.thanksTitle || 'Thank you!') : (a.saveTitle || 'See you next year!'),
        hero: a.hero || null, photos: a.photos || [], photoCount: a.photoCount ? Number(a.photoCount).toLocaleString('en-US') : null,
        finishers: races.reduce((t, r) => t + r.finishers, 0) || null, races: races.length > 1 ? races : null,
        resultsFinal: y.results?.final !== false, causeText: a.causeText || null,
        next: next.date ? { date: next.date, registrationOpens: next.registrationOpens || null } : null,
        signup: a.signup !== false && ctx.site?.emailOctopus?.formId ? ctx.site.emailOctopus.formId : null,
      };
    }
  }
  // Race morning at the coast (sunrise + tides, drawn in the browser by ArdorTide in site.js)
  ev.raceMorning = ev.coast?.tideStation && y.date && (ev.is.beforeRace || ev.is.raceDay)
    ? { place: ev.coast.place || null, station: ev.coast.tideStation, lat: ev.coast.lat, lng: ev.coast.lng, date: y.date } : null;
  ev.scheduleInline = (ev.hidePages || []).includes('schedule') && !!y.schedule?.length;
  ev.survey = buildSurvey(ev, y, ev.currentYear, ctx.surveys);
  const hidden = new Set(ev.hidePages || []);
  ev.pages = PAGE_TYPES.filter((p) => !hidden.has(p.id) && p.has(ev, y, s))
    .map((p) => ({ ...p, has: undefined, label: ev.pageLabels?.[p.id] || p.label, url: ev.url + p.path }));
  // One course on the page (no Plan B or variants): "Course Map", not "Course Maps"
  const courseRaces = (y.races || []).filter((r) => r.course);
  const cmPage = ev.pages.find((p) => p.id === 'course-maps');
  if (cmPage && !ev.pageLabels?.['course-maps'] && courseRaces.length === 1 && !courseRaces[0].course.planB && !courseRaces[0].course.variants?.length) cmPage.label = 'Course Map';
  ev.courseMapLabel = cmPage?.label || 'Course Maps';
  // The start list is "Who's Running" ("Who's Coming" for untimed events). A live list stays out of the event menu
  // until MIN_SHOWN runners have signed up (site.js checks the live count); race week and race day it always shows.
  for (const p of ev.pages) {
    if (p.id !== 'start-list') continue;
    if (!ev.pageLabels?.[p.id]) p.label = ev.untimed ? "Who's Coming" : "Who's Running";
    if (ev.startList.live && !ev.is.raceWeek && !ev.is.raceDay) p.gate = { src: `/data/live/${ev.slug}/start-list.json`, min: MIN_SHOWN };
  }
  ev.hasPage = Object.fromEntries(ev.pages.map((p) => [p.id, true]));
  if (ev.checkIn) {
    const year = (y.date || '').slice(0, 4);
    ev.checkInConfig = {
      key: `${ev.slug}-${year}`, slug: ev.slug, name: ev.name, year, date: y.date || null,
      routes: (y.races || []).map((r) => ({ name: r.name, checkAfterHours: ev.checkIn.checkAfterHours?.[r.id] ?? null })),
    };
  }
  // Past editions with no results online yet (e.g. before RACE|RESULT): "2013 to 2018" on the results page
  const shown = new Set(ev.resultYears.map((r) => r.year));
  const noResults = yearKeys.filter((k) => !ev.years[k].cancelled && !shown.has(k) && !(ev.years[k].date > now) && k < now.slice(0, 4));
  ev.resultsPendingYears = noResults.length ? (noResults.length === 1 ? noResults[0] : `${noResults[0]} to ${noResults[noResults.length - 1]}`) : null;
  // "By the numbers": { "auto": "since" | "finishers" } items are worked out from the data;
  // anything else ({ "value": "3", "label": "distances" }) is shown as written.
  if (Array.isArray(ev.numbers)) {
    // every year on record is an edition (photos-only years count too), except cancelled ones
    const yearsHeld = Object.keys(ev.years).filter((k) => !ev.years[k].cancelled).sort();
    const latest = ev.resultYears.find((r) => r.archiveData);
    ev.numbers = ev.numbers.map((n) => {
      if (n.auto === 'since' && yearsHeld.length) return { value: yearsHeld[0], label: 'first edition' };
      if (n.auto === 'finishers' && latest) return { value: latest.archiveData.races.reduce((t, r) => t + (r.finishers || 0), 0).toLocaleString('en-US'), label: `finishers in ${latest.year}` };
      return n.auto ? null : n;
    }).filter(Boolean);
  }
  // Price tiers: registration.priceIncrease is the LAST day at the current price; from the next day the later price is the price
  if (y.registration?.priceIncrease && now > y.registration.priceIncrease) {
    for (const race of y.races || []) if (race.priceLater != null) { race.price = race.priceLater; delete race.priceLater; }
  }
  // Team scoring (e.g. Run Love Run): each distance's overall winning time from the latest results,
  // so the calculator can show how a team score works with real numbers
  if (ev.teams) {
    const latest = ev.resultYears.find((r) => r.archiveData);
    const secs = (t) => String(t).split(':').reduce((s, p) => s * 60 + Number(p), 0);
    const winners = (latest?.archiveData?.races || [])
      .filter((r) => r.results?.[0]?.time)
      .map((r) => ({ name: r.name, time: r.results[0].time.replace(/^0(\d):/, '$1:'), secs: secs(r.results[0].time) }));
    ev.teamScoring = winners.length ? { year: latest.year, winners, json: JSON.stringify(winners.map(({ name, secs: s }) => ({ name, secs: s }))) } : null;
  }
  // At-a-glance strip under the hero
  const starts = (y.races || []).map((r) => r.start).filter(Boolean).sort();
  const prices = (y.races || []).map((r) => r.price).filter((n) => n != null);
  ev.glance = { firstStart: starts[0] || null, priceFrom: prices.length ? Math.min(...prices) : (y.registration?.price ?? null) };
  // prices that change during registration: the race cards show the schedule (current price highlighted), so no "from $X" in the strip
  ev.priceChanged = !!y.registration?.priceIncrease && now > y.registration.priceIncrease;
  ev.glance.showPrice = ev.glance.priceFrom != null && !(y.races || []).some((r) => r.priceLater != null);
  if (ev.finishPlan) ev.finishPlan.currentIsB = ev.finishPlan.current === 'B';
  // Photos hosted by the Ardor photo service (AWS): "photos": { "provider": "ardor", "eventId": <RACE|RESULT id>, ... }
  // The runner list for name -> bib comes from that year's results archive (public result fields only).
  const photoYears = Object.keys(ev.years).filter((k) => ev.years[k].photos).sort().reverse();
  // Every year with "provider": "ardor" is searchable; the page switches between them (newest first).
  // Years before RACE|RESULT use a stand-in event id (<slug without dashes><year>), the same one `npm run photos` files them under.
  const ardorYears = ctx.site?.photoApi ? photoYears.filter((k) => ev.years[k].photos.provider === 'ardor') : [];
  if (ardorYears.length) {
    const years = ardorYears.map((yk) => {
      const yy = ev.years[yk], ph = yy.photos;
      const ry = ev.resultYears.find((r) => r.year === yk);
      const kidsRaces = new Set((yy.races || []).filter((r) => r.kids).map((r) => r.name));
      const runners = [];
      for (const race of ry?.archiveData?.races || []) {
        const kids = kidsRaces.has(race.name) || /kid|youth|child/i.test(race.name);
        // children: bib only, so their names are never put in the page
        for (const r of race.results) if (r.bib) runners.push([r.bib, kids ? '' : r.name, race.name, kids ? '' : r.time || '', kids ? '' : r.place || '', kids ? 1 : 0]);
      }
      const pending = ph.expected && now < ph.expected ? `Photos will be ready by ${new Date(ph.expected + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.` : '';
      const entry = {
        year: yk, pending, credit: ph.credit || null,
        eventId: String(ph.eventId || yy.timing?.raceresultEventId || ev.slug.replace(/-/g, '') + yk),
        // face search ends on faceSearchUntil: the daily cleanup deletes the race's face data two months after the first upload
        faceSearch: !!ph.faceSearch && !(ph.faceSearchUntil && now > ph.faceSearchUntil), faceUntil: ph.faceSearchUntil || null,
        // Browse by location: ids must match the location names the photo service tags photos with (e.g. "Finish-Line").
        // Shown only when "browseLocations": true. "featured" spots (e.g. the untimed Kids Run) get a big button.
        browse: !!ph.browseLocations,
        locations: (ph.locations || []).map((l) => (typeof l === 'string' ? { id: l, label: l.replace(/[-_]+/g, ' ') } : l)).filter((l) => !l.featured),
        featured: (ph.locations || []).filter((l) => typeof l === 'object' && l.featured),
        runnersFile: `${ev.url}photos/runners-${yk}.json`,
      };
      Object.defineProperty(entry, 'runners', { value: runners, enumerable: false });
      return entry;
    });
    const first = years[0];
    ev.photoSearch = {
      ...first, // the newest year: what the page opens on
      years, multiYear: years.length > 1, anyFace: years.some((y) => y.faceSearch),
      config: {
        api: ctx.site.photoApi.replace(/\/$/, ''), year: first.year, eventId: first.eventId, pending: first.pending, runners: first.runners,
        // other years: their runner list is fetched when someone switches to that year
        years: Object.fromEntries(years.map((y) => [y.year, { eventId: y.eventId, pending: y.pending, face: y.faceSearch, faceUntil: y.faceUntil, runnersUrl: y.runnersFile }])),
      },
    };
    // Best-of strip under the search: hand-picked, "photos": { "strip": ["2026/Plunge/IMG_1887.jpg", ...] }
    // (year/spot/file, as filed by `npm run photos`). Adults only: no minors' faces in the strip.
    const web = ctx.site.photoStore?.webUrl?.replace(/\/?$/, '/');
    const picks = web ? (ev.photos?.strip || []).map((s) => {
      const [yk, ...rest] = s.split('/'); const yy = years.find((x) => x.year === yk);
      return yy && rest.length ? { year: yk, path: `${ev.slug}-${yy.eventId}/${yk}/${rest.join('/')}` } : null;
    }).filter(Boolean) : [];
    if (picks.length) {
      const stripYear = picks.every((p) => p.year === picks[0].year) ? picks[0].year : null;
      ev.photoSearch.strip = {
        title: ev.photos.stripTitle || (stripYear ? `The best of ${stripYear}` : 'A few favorites'), year: stripYear,
        items: picks.map((p) => ({ year: p.year, thumb: `${web}thumb/${p.path}`, web: `${web}web/${p.path}`, w: 640, h: 427 })),
        config: { web, name: ev.name, years: [] },
      };
    }
  }
  // Earlier years: one or more galleries per year ({ galleries: [{ label, url }] } or a single { url })
  ev.photoArchive = photoYears.filter((k) => !ardorYears.includes(k)).map((k) => {
    const ph = ev.years[k].photos;
    const galleries = ph.galleries || (ph.url ? [{ label: 'Photos', url: ph.url }] : []);
    return galleries.length ? { year: k, galleries } : null;
  }).filter(Boolean);
  if (!ev.photoArchive.length) ev.photoArchive = null;
  // Browse-only galleries (untimed events, no bibs): years with "provider": "gallery" whose photo list
  // (data/photos/<slug>/<year>.json, written by `npm run photos`) exists. Years not moved yet stay as links
  // to their old gallery. The page opens with a strip from the newest year, then one year at a time.
  const galleryYears = photoYears.filter((k) => ev.years[k].photos.provider === 'gallery');
  if (galleryYears.length && ctx.site?.photoStore?.webUrl) {
    // PHOTO_WEB_URL=/_photos/ previews a gallery from local copies before they're uploaded
    const web = (process.env.PHOTO_WEB_URL || ctx.site.photoStore.webUrl).replace(/\/?$/, '/');
    const lists = {};
    for (const k of galleryYears) {
      const f = path.join(ctx.root, 'data', 'photos', ev.slug, `${k}.json`);
      if (fs.existsSync(f)) lists[k] = readJson(f);
    }
    const years = galleryYears.map((k) => {
      const ph = ev.years[k].photos, list = lists[k];
      if (list) return { year: k, count: list.count, list: `/data/photos/${ev.slug}/${k}.json`, caption: ph.caption || null, credit: ph.credit || null };
      const old = (ph.galleries || [])[0]?.url || ph.url;
      return old ? { year: k, old } : null;
    }).filter(Boolean);
    const moved = years.filter((x) => x.list);
    if (moved.length) {
      // the strip: hand-picked ("photos": { "strip": ["2026/IMG_1234.jpg", ...] }) or 12 spread through the newest year
      const newest = moved[0].year, nl = lists[newest];
      let picks = (ev.photos?.strip || []).map((s) => { const [yy, ...rest] = s.split('/'); const n = rest.join('/'); const p = lists[yy]?.photos.find((x) => x[0] === n); return p ? { year: yy, p, base: lists[yy].base } : null; }).filter(Boolean);
      if (!picks.length) {
        const n = Math.min(12, nl.photos.length);
        picks = Array.from({ length: n }, (_, i) => ({ year: newest, p: nl.photos[Math.floor((i + 0.5) * nl.photos.length / n)], base: nl.base }));
      }
      const stripYear = picks.every((x) => x.year === newest) ? newest : null;
      ev.photoGallery = {
        total: moved.reduce((t, x) => t + x.count, 0).toLocaleString('en-US'),
        first: years[years.length - 1].year, hasOld: years.some((x) => x.old),
        // a year can name its own strip ("photos": { "stripTitle": ... }); otherwise the event's, e.g. "Last January on the Cape"
        stripTitle: (stripYear && ev.years[stripYear].photos.stripTitle) || ev.photos?.stripTitle || null,
        stripYear, stripDate: stripYear ? ev.years[stripYear].date || null : null, stripCount: stripYear ? nl.count : null,
        strip: picks.map(({ year, p, base }) => ({ year, thumb: `${web}thumb/${base}${p[0]}`, web: `${web}web/${base}${p[0]}`, w: p[1], h: p[2] })),
        years,
        config: { web, name: ev.name, years: years.map((x) => ({ year: x.year, count: x.count || null, list: x.list || null, old: x.old || null, caption: x.caption, credit: x.credit })) },
      };
      // the old-gallery links now live in the year buttons
      ev.photoArchive = null;
    }
  }
  // Race cards: link each race to its tab on the course map
  for (const race of y.races || []) if (race.course?.dataUrl) race.courseLink = `${ev.url}course-maps/#map-${race.id}`;
  // a race run on another race's course (Half Marathon Walk) links to that map
  for (const race of y.races || []) if (!race.courseLink && race.courseOf) race.courseLink = (y.races.find((r) => r.id === race.courseOf) || {}).courseLink;
  // callouts marked "top" go right under the intro (the big news of the year), the rest further down
  if (Array.isArray(ev.callouts)) { ev.calloutsTop = ev.callouts.filter((c) => c.top); ev.callouts = ev.callouts.filter((c) => !c.top); }
  return ev;
}

function loadAll(root) {
  const dataDir = path.join(root, 'data');
  const site = readJson(path.join(dataDir, 'site.json'));
  // SITE_ENV=staging builds a private preview: own address, no indexing, no analytics, a staging strip
  site.env = process.env.SITE_ENV || 'production';
  site.staging = site.env === 'staging';
  if (process.env.SITE_URL) site.url = process.env.SITE_URL.replace(/\/$/, '');
  if (site.staging) site.analyticsId = null;
  // Mapbox public token: kept out of Git. From the MAPBOX_PUBLIC_TOKEN environment variable (GitHub Actions secret)
  // or .secrets/mapbox.json on this computer. Without it, course pages fall back to the elevation profile + GPX.
  const mbFile = path.join(root, '.secrets', 'mapbox.json');
  site.mapbox = { ...(site.mapbox || {}), publicToken: process.env.MAPBOX_PUBLIC_TOKEN || (fs.existsSync(mbFile) ? readJson(mbFile).publicToken : null) };
  const sponsors = readJson(path.join(dataDir, 'sponsors.json'));
  const themesFile = path.join(dataDir, 'themes.json');
  const themes = fs.existsSync(themesFile) ? readJson(themesFile) : {};
  const surveysFile = path.join(dataDir, 'surveys.json');
  const surveys = fs.existsSync(surveysFile) ? readJson(surveysFile) : null;
  const ctx = { root, sponsors, themes, site, surveys, today: today() };
  const events = fs.readdirSync(path.join(dataDir, 'events'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => loadEvent(path.join(dataDir, 'events', f), ctx));

  const byDate = (a, b) => (a.year.date || '9999').localeCompare(b.year.date || '9999');
  const listed = events.filter((e) => e.listed);
  const upcoming = listed.filter((e) => !e.isPast).sort(byDate);
  const recent = listed.filter((e) => e.recentlyFinished).sort(byDate).reverse();
  const tba = listed.filter((e) => e.isPast && !e.recentlyFinished).sort((a, b) => a.name.localeCompare(b.name));
  const live = listed.filter((e) => e.is.raceDay || e.is.raceWeek).sort(byDate);
  const resultsIndex = events.filter((e) => e.resultYears.length).sort((a, b) => a.name.localeCompare(b.name));
  // Newest race results across all events (years without a date sort by year)
  const latestResults = events.flatMap((e) => e.resultYears)
    .sort((a, b) => (b.date || `${b.year}-00-00`).localeCompare(a.date || `${a.year}-00-00`))
    .slice(0, 6);

  // Any other data/*.json (staff, team-ardor, faq, ...) is available to templates as data.<name>
  const content = {};
  for (const f of fs.readdirSync(dataDir).filter((f) => f.endsWith('.json') && !['site.json', 'sponsors.json', 'themes.json'].includes(f))) {
    content[f.replace(/\.json$/, '').replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = readJson(path.join(dataDir, f));
  }

  // Runner search coverage, shown on /results/
  const archivedYears = events.flatMap((e) => e.resultYears.filter((r) => r.archive));
  const runnerSearch = { years: archivedYears.length, events: new Set(archivedYears.map((r) => r.eventSlug)).size };

  // ---------------------------------------------------------------- navigation menu
  // Every listed event, by season. An event without this year's date is placed by its most recent date.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const SEASONS = [['Winter', [12, 1, 2]], ['Spring', [3, 4, 5]], ['Summer', [6, 7, 8]], ['Fall', [9, 10, 11]]];
  const lastDate = (e) => e.year.date || Object.keys(e.years).sort().reverse().map((k) => e.years[k].date).find(Boolean) || null;
  const menuItem = (e) => {
    const d = lastDate(e);
    const status = e.is.raceDay ? 'Race day' : e.is.raceWeek ? 'Race week' : e.regOpens ? `Opens ${MONTHS[+e.regOpens.slice(5, 7) - 1]} ${+e.regOpens.slice(8, 10)}`
      : e.is.regOpen ? 'Registration open' : e.year.date && !e.isPast ? 'Coming soon' : 'Date TBA';
    return {
      name: e.name, shortName: e.shortName || e.name, url: e.url, color: e.theme?.primary || '#F8B400',
      month: d ? MONTHS[+d.slice(5, 7) - 1] : '', day: e.year.date && !e.isPast ? String(+e.year.date.slice(8, 10)) : '',
      status, open: !!e.is.regOpen, register: e.is.regOpen ? e.year.registration.url : null,
      sort: d ? d.slice(5) : '99',
    };
  };
  const menu = {
    upcoming: upcoming.slice(0, 6).map(menuItem),
    seasons: SEASONS.map(([label, months]) => ({
      label,
      events: listed.filter((e) => { const d = lastDate(e); return d && months.includes(+d.slice(5, 7)); })
        .map(menuItem).sort((a, b) => (a.sort < b.sort ? -1 : 1)),
    })).filter((x) => x.events.length),
    live: live.map((e) => ({ name: e.shortName || e.name, raceDay: !!e.is.raceDay })),
  };
  const openNow = upcoming.filter((e) => e.is.regOpen);
  // Register button: straight to the race when only one is open, otherwise the events page
  menu.register = openNow.length === 1 ? { url: openNow[0].year.registration.url, external: true, label: 'Register' }
    : { url: '/events/', external: false, label: 'Register' };
  menu.next = upcoming[0] ? menuItem(upcoming[0]) : null;
  if (upcoming[0]) upcoming[0].isNextRace = true; // its page doesn't need a second Register button in the phone menu
  if (menu.next) menu.next.date = upcoming[0].year.date;
  // Event-first header on every event ("nav": "site" in an event file keeps the main menu instead): the event's own
  // menu is the top bar, with the Ardor logo to get home. "More races" at the bottom keeps the other races in view.
  for (const e of events) {
    e.ownNav = e.nav !== 'site';
    if (e.ownNav) e.moreRaces = upcoming.filter((x) => x !== e).slice(0, 3).map((x) => ({ ...menuItem(x), date: x.year.date }));
  }
  const undated = listed.filter((e) => !lastDate(e));
  if (undated.length) menu.seasons.push({ label: 'Dates coming', events: undated.map(menuItem) });
  // The Live pill and race-day banner are switched on by the visitor's date (navbar script), because the
  // site is only rebuilt when something is published: each upcoming race's race week and race days.
  menu.liveWindows = upcoming.filter((e) => e.year.date).slice(0, 4).map((e) => ({
    name: e.shortName || e.name, from: addDays(e.year.date, -7), day: e.year.date, to: e.year.endDate || e.year.date,
  }));

  const liveFeed = buildLiveFeed(upcoming, latestResults, events);

  // Race calendar (/events/): every listed race once, in the 12 months from this one, grouped by month.
  // A race with a date (this year's, or next year's already set, e.g. afterRace.next) shows it; a race without
  // one goes in the month it usually runs, from its last date ("Usually early May").
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const startMonth = ctx.today.slice(0, 7);
  const calendar = [];
  for (const e of listed) {
    let date = e.year.date && e.year.date >= ctx.today ? e.year.date : (e.afterRace?.next?.date || null);
    let usual = false;
    if (!date) {
      const last = Object.values(e.years).map((y) => y.date).filter((d) => d && d < ctx.today).sort().pop();
      if (!last) continue;
      let y = Number(ctx.today.slice(0, 4));
      date = `${y}${last.slice(4)}`;
      if (date.slice(0, 7) < startMonth) date = `${y + 1}${last.slice(4)}`;
      usual = true;
    }
    const d = Number(date.slice(8, 10)), m = Number(date.slice(5, 7)) - 1;
    calendar.push({
      ev: e, date, usual, month: MONTHS_LONG[m], monthKey: date.slice(0, 7),
      usualText: usual ? `Usually ${d <= 10 ? 'early' : d <= 20 ? 'mid' : 'late'} ${MONTHS_LONG[m]}` : null,
      regOpens: e.regOpens || e.afterRace?.next?.registrationOpens || null,
    });
  }
  calendar.sort((a, b) => a.date.localeCompare(b.date));
  const calendarMonths = [];
  for (const c of calendar) {
    let g = calendarMonths[calendarMonths.length - 1];
    if (!g || g.key !== c.monthKey) calendarMonths.push(g = { key: c.monthKey, month: c.month, year: c.monthKey.slice(0, 4), races: [] });
    g.races.push(c);
  }
  // show the year next to a month only when the calendar crosses into a new year
  calendarMonths.forEach((g, i) => { g.showYear = i === 0 || g.year !== calendarMonths[i - 1].year; });

  // Home page: the hero follows the next race (its card photo) when it's within 75 days; otherwise Yaquina Head.
  const nextUp = upcoming.find((e) => e.year.date && daysBetween(ctx.today, e.year.date) <= 75) || null;
  const home = {
    next: nextUp, heroImage: nextUp?.image || null,
    racesPerYear: listed.filter((e) => !e.is.tba).length, since: site.since || 2012,
    // sponsor thank-you strip: one logo each (two State Parks records share a logo)
    sponsors: Object.values(sponsors).filter((sp, i, all) => sp.logo && all.findIndex((x) => x.logo === sp.logo) === i),
    signup: site.emailOctopus?.formId || null,
  };
  return { ...content, runnerSearch, site, sponsors, events, listed, upcoming, recent, tba, live, resultsIndex, latestResults, menu, liveFeed, home, calendarMonths, volunteerOpen: upcoming.filter((e) => e.year.volunteer?.url), today: ctx.today };
}

// "2027-01-02" + "09:00" (Pacific) -> "2027-01-02T09:00:00-08:00"
function pacificISO(date, hhmm) {
  const noon = new Date(`${date}T12:00:00Z`);
  const tz = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' })
    .formatToParts(noon).find((p) => p.type === 'timeZoneName').value; // "GMT-8"
  const h = Number(tz.replace('GMT', '')) || -8;
  const off = `${h < 0 ? '-' : '+'}${String(Math.abs(h)).padStart(2, '0')}:00`;
  return `${date}T${String(hhmm).padStart(5, '0')}:00${off}`;
}

// /live/ reads this feed in the browser and picks its mode (countdown, race week, race day, after the race)
// from the visitor's clock, so the page changes on race morning without a rebuild.
function buildLiveFeed(upcoming, latestResults, events) {
  const photosFor = (e, yk) => {
    const p = e.photoSearch?.years.find((x) => x.year === yk);
    return p ? { url: `${e.url}photos/?year=${yk}`, pending: p.pending || null, face: !!p.faceSearch } : null;
  };
  const item = (e) => {
    const y = e.year, yk = (y.date || '').slice(0, 4);
    const starts = (y.races || []).filter((r) => r.start && y.date).map((r) => ({ name: r.name, at: pacificISO(y.date, r.start) }))
      .sort((a, b) => a.at.localeCompare(b.at));
    const fp = e.finishPlan;
    return {
      slug: e.slug, name: e.name, shortName: e.shortName || e.name, url: e.url, color: e.theme?.primary || '#F8B400', image: e.image || null,
      date: y.date, endDate: y.endDate || null, start: starts[0]?.at || null, starts, // no start time yet: count down to the day
      location: e.location ? { name: e.location.name || null, city: e.location.city || null, mapUrl: e.location.mapUrl || null } : null,
      register: y.registration?.url || null, regOpens: y.registration?.opens || null, regCloses: y.registration?.closes || null,
      momentum: e.momentumLine || null, momentumData: e.momentumData || null,
      keyDates: (e.keyDates || []).filter((k) => !y.date || k.date <= y.date),
      schedule: y.schedule?.length ? y.schedule : null,
      plan: fp ? { announce: fp.announce || null, current: fp.current ? (fp.labels?.[fp.current] ? `Plan ${fp.current}: ${fp.labels[fp.current]}` : `Plan ${fp.current}`) : null } : null,
      rr: y.timing?.raceresultEventId || null,
      coast: e.raceMorning || null,
      links: {
        schedule: e.hasPage.schedule ? `${e.url}schedule/` : e.scheduleInline ? `${e.url}#schedule` : null,
        courseMaps: e.hasPage['course-maps'] ? `${e.url}course-maps/` : null,
        startList: e.hasPage['start-list'] ? `${e.url}start-list/` : null,
        faq: e.hasPage.faq ? `${e.url}faq/` : null,
        results: `${e.url}results/`, photos: e.hasPage.photos ? `${e.url}photos/` : null,
      },
    };
  };
  const last = latestResults[0];
  const lastEv = last && events.find((e) => e.slug === last.eventSlug);
  const finishers = last?.summary ? last.summary.reduce((t, r) => t + (r.finishers || 0), 0) : null;
  return {
    events: upcoming.filter((e) => e.year.date).slice(0, 4).map(item),
    last: lastEv ? {
      name: lastEv.name, shortName: lastEv.shortName || lastEv.name, url: lastEv.url, image: lastEv.image || null, color: lastEv.theme?.primary || '#F8B400',
      year: last.year, date: last.date || null, final: last.final, results: last.url, finishers: finishers || null, photos: photosFor(lastEv, last.year),
    } : null,
  };
}

module.exports = { loadAll, PAGE_TYPES, addDays, buildSurvey };
