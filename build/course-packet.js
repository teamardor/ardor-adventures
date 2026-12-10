#!/usr/bin/env node
// Course maps for a partner (port, city, state park, landowner) as one PDF: what each plan means for them, the whole
// course, a close-up of their area, and when runners pass. Uses the same routes and map style as the printed course maps.
//
//   npm run packet                                      lists the packets
//   npm run packet -- resolution-run-port-of-newport    makes that PDF
//
// Each packet is a small file in docs/marketing/course-packets/ (kept on this computer, not in Git: it names a partner).
// Copy an existing one to start another. The steps are in docs/course-maps.md.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { drawMap, pointAt, passes, OVERLAY } = require('./lib/paper-map');
const { gpxPoints } = require('./lib/geo');
const { createHelpers } = require('./lib/helpers');
const { escapeHtml: esc } = require('./lib/template');

const ROOT = path.resolve(__dirname, '..'), DIR = path.join(ROOT, 'docs', 'marketing', 'course-packets');
const COLOR = ['#6B3FA0', '#c8102e', '#0a7f3f', '#003366', '#b45309'];
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const h = createHelpers({ assetUrl: (p) => p });
const clock = (min) => `${Math.floor(min / 60) % 12 || 12}:${String(Math.round(min % 60)).padStart(2, '0')} ${min < 720 ? 'AM' : 'PM'}`;
const minutes = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
// Lots and paths drawn in a GPX file (GPS Visualizer's sandbox works well): each track has a name, and the packet says what it is
function tracks(list) {
  return (list || []).map((t) => {
    const gpx = fs.readFileSync(path.join(ROOT, t.file), 'utf8');
    const trk = [...gpx.matchAll(/<trk>[\s\S]*?<\/trk>/g)].map((m) => m[0]).find((m) => (m.match(/<name>([^<]*)</) || [])[1]?.trim() === t.track);
    if (!trk) throw new Error(`${t.file} has no track called "${t.track}"`);
    return { ...t, pts: gpxPoints(trk) };
  });
}
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].filter(Boolean).find((f) => fs.existsSync(f));

function build(id) {
  const cfg = readJson(path.join(DIR, `${id}.json`));
  const ev = readJson(path.join(ROOT, 'data', 'events', `${cfg.event}.json`)), site = readJson(path.join(ROOT, 'data', 'site.json'));
  const year = Object.keys(ev.years).sort().pop(), y = ev.years[year], basemap = readJson(path.join(ROOT, 'data', 'basemaps', `${cfg.event}.json`));
  const races = y.races.filter((r) => r.course && !r.courseOf);
  const paces = y.crew?.paces || {};
  const pages = [];
  for (const p of cfg.plans) {
    const B = p.plan === 'B';
    const routes = races.map((r, i) => {
      const f = path.join(ROOT, 'data', 'courses', cfg.event, `${r.id}${B ? '-planb' : ''}.json`);
      if (!fs.existsSync(f)) throw new Error(`${r.name} has no Plan ${p.plan} route`);
      const c = readJson(f); return { race: r, color: r.color || COLOR[i % COLOR.length], coords: c.coords, distanceMi: c.distanceMi };
    });
    const s0 = pointAt(routes[0].coords, 0), f0 = pointAt(routes[0].coords, routes[0].distanceMi);
    const same = Math.hypot((s0[0] - f0[0]) * 0.71, s0[1] - f0[1]) * 111320 < 60;
    const ends = same ? [{ lng: s0[0], lat: s0[1], icon: 'finish', color: '#001a33', r: 13 }] : [{ lng: s0[0], lat: s0[1], icon: 'start', color: '#15803d', r: 13 }, { lng: f0[0], lat: f0[1], icon: 'finish', color: '#001a33', r: 13 }];
    const labels = [...(cfg.labels || []), ...(ev.mapLabels || [])].filter((l, i, a) => a.findIndex((x) => x.text === l.text) === i);
    const legend = `<p class="pp-key">${routes.map((r) => `<span><i style="background:${r.color}"></i>${esc(r.race.name)}, ${h.time(r.race.start)}</span>`).join('')}<span>▸ direction of travel</span><span class="pp-credit">Map data © OpenStreetMap contributors.</span></p>`;
    const head = (title) => `<header class="pp-head"><div><p class="pp-event">${esc(ev.name)}, for ${esc(cfg.for)}</p><h1>${esc(title)} <span class="pp-plan pp-plan--${p.plan}">Plan ${p.plan}</span></h1></div><p class="pp-when">${h.date(y.date)}<br>Courses as of ${h.dateShort(new Date().toLocaleDateString('en-CA'))}</p></header>`;
    const foot = `<footer class="pp-foot">${esc(site.name)} · ${esc(site.email)} · ${esc(site.url.replace(/^https?:\/\//, ''))}${ev.slug ? `/events/${ev.slug}/course-maps/` : ''}</footer>`;
    pages.push(`<main class="pp-sheet">${head(p.title)}
      <p class="pk-impact pk-impact--${p.plan}">${h.md(p.impact)}</p>${(p.text || []).length ? `<ul class="pk-text">${p.text.map((t) => `<li>${h.md(t)}</li>`).join('')}</ul>` : ''}
      <div class="pp-map">${drawMap({ basemap, routes, marks: ends, labels, miles: false, width: 720, height: p.mapHeight || 600, title: `Plan ${p.plan} courses` })}</div>${legend}${foot}</main>`);
    for (const cu of p.closeUps || (p.closeUp ? [{ spots: p.spots, ...p.closeUp }] : [])) {
      const spots = (cu.spots || []).map((s, i) => ({ ...s, n: i + 1 })), overlays = tracks(cu.tracks), shown = cu.courses === false ? [] : routes;
      const pins = spots.filter((s) => s.lng != null).map((s) => ({ lng: s.lng, lat: s.lat, text: String(s.n), color: '#b45309', r: 12 }));
      const key = overlays.length ? `<p class="pp-key">${overlays.map((o) => `<span><i style="background:${OVERLAY[o.kind][1]}${o.kind === 'area' ? ';height:12px;opacity:.45' : ''}${o.kind === 'walk' ? ';background:repeating-linear-gradient(90deg,#d9480f 0 5px,transparent 5px 8px)' : ''}"></i>${esc(o.label || OVERLAY[o.kind][0])}</span>`).join('')}${shown.length ? '' : '<span class="pp-credit">Map data © OpenStreetMap contributors.</span>'}</p>` : '';
      // one race's arrows are enough where they share a path: the one that covers the most of this area
      const arrowsFrom = cu.arrows || routes[0].race.id;
      const rows = spots.map((s) => {
        const seen = s.lng == null || s.runners === false ? [] : routes.map((r) => {
          const at = passes(r.coords, [s.lng, s.lat], s.reachM || 40); if (!at.length) return null;
          const [fast, slow] = paces[r.race.id] || [5.5, 20], t0 = minutes(r.race.start);
          return { name: r.race.short || r.race.name.replace(/ Marathon$/, ''), times: at.length, first: Math.floor((t0 + at[0] * fast) / 5) * 5, last: Math.ceil((t0 + at[at.length - 1] * slow) / 5) * 5 };
        }).filter(Boolean);
        const when = s.when || (seen.length ? `${clock(Math.min(...seen.map((x) => x.first)))} to ${clock(Math.max(...seen.map((x) => x.last)))}` : '');
        return `<tr><td><b class="pp-num" style="background:#b45309">${s.n}</b></td><td><strong>${esc(s.name)}</strong>${s.note ? `<br>${h.md(s.note)}` : ''}</td><td>${esc(s.who || seen.map((x) => x.name).join(', '))}</td><td>${esc(when)}</td></tr>`;
      }).join('');
      pages.push(`<main class="pp-sheet">${head(cu.title)}${cu.impact ? `<p class="pk-impact pk-impact--${p.plan}">${h.md(cu.impact)}</p>` : ''}
        <div class="pp-map">${drawMap({ basemap, overlays, routes: shown.map((r) => ({ ...r, arrows: r.race.id === arrowsFrom })), marks: pins, labels: [...(cu.labels || []), ...labels.filter((l) => !(cu.labels || []).some((x) => x.text === l.text))], miles: false, width: 720, height: cu.height || 520, view: { center: cu.center, spanM: cu.spanM }, title: cu.title })}</div>${key}${shown.length ? legend : ''}
        <table class="pk-table"><thead><tr><th></th><th>Where</th><th>${esc(cu.columns?.[0] || 'Races')}</th><th>${esc(cu.columns?.[1] || 'Runners there')}</th></tr></thead><tbody>${rows}</tbody></table>
        ${(cu.notes || []).length ? `<ul class="pk-text">${cu.notes.map((t) => `<li>${h.md(t)}</li>`).join('')}</ul>` : ''}${foot}</main>`);
    }
  }
  const css = fs.readFileSync(path.join(ROOT, 'src', 'css', 'paper.css'), 'utf8') + `
    .pk-impact { font: 600 1.12rem/1.35 "Oswald", sans-serif; padding: .5rem .8rem; border-left: 8px solid #F8B400; background: #fff8e3; margin: 0 0 .4rem; } .pk-impact--B { border-color: #0e7490; background: #e8f4f7; }
    .pk-text { margin: .3rem 0 .5rem; padding-left: 1.1rem; font-size: .92rem; } .pk-text li { margin-bottom: .12rem; } .pk-table { margin: .3rem 0; } .pk-table td:last-child { white-space: nowrap; }
    @media print { .pp-sheet:last-of-type { break-after: auto; } }`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(ev.shortName || ev.name)} ${year} course maps: ${esc(cfg.for)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Oswald:wght@500;600&display=swap"><style>${css}</style></head><body>${pages.join('\n')}</body></html>`;
  const out = path.join(DIR, `${id}.html`), pdf = path.join(DIR, `${id}.pdf`);
  fs.writeFileSync(out, html);
  if (!CHROME) { console.log(`  saved ${path.relative(ROOT, out)} (no Chrome found: open it and print to PDF)`); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'packet-'));
  spawnSync(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${tmp}`, '--no-pdf-header-footer', '--virtual-time-budget=8000', `--print-to-pdf=${pdf}`, 'file:///' + out.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 60000 });
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome may still hold it for a moment */ }
  if (!fs.existsSync(pdf)) throw new Error('Chrome did not make the PDF');
  const printed = (fs.readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page\b/g) || []).length;
  console.log(`  saved ${path.relative(ROOT, pdf)} (${pages.length} pages)`);
  if (printed && printed !== pages.length) console.warn(`  warn  a page ran over: ${printed} sheets of paper for ${pages.length} pages. Lower its map "height", or shorten the text.`);
}

const ids = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
const want = process.argv[2];
if (!want) console.log(ids.length ? `Packets:\n  ${ids.join('\n  ')}\nMake one: npm run packet -- <name>` : 'No packets yet. See docs/course-maps.md.');
else if (!ids.includes(want)) { console.error(`No packet "${want}". There are: ${ids.join(', ') || 'none'}`); process.exitCode = 1; } else build(want);
