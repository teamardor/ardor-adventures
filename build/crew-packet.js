#!/usr/bin/env node
// Crew map as PDFs to hand out or talk through, without the preview running:
//   npm run crew -- resolution-run
// In docs/marketing/crew/ (kept on this computer, not in Git, so names can be written on them):
//   <event>-course-lead.pdf    per plan: map, worksheet of the course jobs (aid, marshals, sweep) with room to write, signs and decisions
//   <event>-cards-plan-a.pdf   one card per station (and -plan-b)
// Questions to settle come from docs/marketing/crew/<event>.json: { "questions": { "A": ["…"], "B": ["…"] }, "stops": { "A": {…}, "B": {…} } }
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadAll } = require('./lib/data');
const { crewView } = require('./lib/paper-pages');
const { createHelpers } = require('./lib/helpers');
const { escapeHtml: esc } = require('./lib/template');

const ROOT = path.resolve(__dirname, '..'), DIR = path.join(ROOT, 'docs', 'marketing', 'crew');
const h = createHelpers({ assetUrl: (p) => p });
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].filter(Boolean).find((f) => fs.existsSync(f));
const COURSE = ['aid', 'marshal', 'sweep'];
const css = fs.readFileSync(path.join(ROOT, 'src', 'css', 'paper.css'), 'utf8') + `
  .cw td { height: 2.9rem; font-size: .82rem; } .cw td.w { border-left: 1px solid #c8d0d9; min-width: 1.35in; } .cw .sg td { height: auto; }
  .cw small { display: block; color: #4b5563; } .cq { margin: .2rem 0 0; padding: 0; list-style: none; font-size: .86rem; } .cq li { padding: .22rem 0 .22rem 1.5rem; position: relative; border-bottom: 1px solid #e3e7ed; }
  .cq li::before { content: ""; position: absolute; left: 0; top: .38rem; width: .85rem; height: .85rem; border: 1.5px solid #14202e; } .pp-write { display: grid !important; } .pp-card__head button, .pp-screen { display: none; }
  .ln { height: 2.4in; background: repeating-linear-gradient(#fff 0 .36in, #c8d0d9 .36in calc(.36in + 1px)); } .cq li { padding-right: 2.6in; min-height: 2.1rem; } .pp-card > .pp-map svg { max-height: 4.2in; }
  h2 { font-size: 1.12rem; color: #003366; margin: .55rem 0 .15rem; } @media print { .pp-sheet:last-of-type { break-after: auto; } }`;

function pdf(name, title, pages) {
  const html = path.join(DIR, `${name}.html`), out = path.join(DIR, `${name}.pdf`);
  fs.writeFileSync(html, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Oswald:wght@500;600&display=swap"><style>${css}</style></head><body>${pages.join('\n')}</body></html>`);
  if (!CHROME) { console.log(`  saved ${path.relative(ROOT, html)} (no Chrome found: open it and print to PDF)`); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-'));
  spawnSync(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${tmp}`, '--no-pdf-header-footer', '--virtual-time-budget=8000', `--print-to-pdf=${out}`, 'file:///' + html.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 90000 });
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome may still hold it for a moment */ }
  const printed = (fs.readFileSync(out, 'latin1').match(/\/Type\s*\/Page\b/g) || []).length;
  console.log(`  saved ${path.relative(ROOT, out)} (${pages.length} pages)${printed && printed !== pages.length ? `  WARNING: ${printed} sheets, a page ran over` : ''}`);
}

const slug = process.argv[2];
const ev = loadAll(ROOT).events.find((e) => e.slug === slug), v = ev && crewView(ROOT, ev, ev.year);
if (!v) { console.error(slug ? `No crew map for "${slug}"` : 'Usage: npm run crew -- <event>'); process.exit(1); }
fs.mkdirSync(DIR, { recursive: true });
const notesFile = path.join(DIR, `${slug}.json`), notes = fs.existsSync(notesFile) ? JSON.parse(fs.readFileSync(notesFile, 'utf8')) : {};
const tag = (p) => (v.hasPlans ? ` <span class="pp-plan pp-plan--${p.plan}">Plan ${p.plan}</span>` : '');
const head = (p, title) => `<header class="pp-head"><div><p class="pp-event">${esc(ev.name)}</p><h1>${title}${tag(p)}</h1></div><p class="pp-when">${h.date(ev.year.date)}${p.venue?.name ? `<br><strong>${esc(p.venue.name)}</strong>` : ''}</p></header>`;
const draft = v.draft ? '<p class="pp-draft"><strong>Draft to talk through.</strong> Stations, times and numbers of people are proposals.</p>' : '';
const photoUrl = (p) => `file:///${path.join(ROOT, 'static', p).replace(/\\/g, '/')}`; // the PDF is made from a file on this computer
const ask = (s) => (s.approx ? ' <em>Exact spot to confirm.</em>' : '') + (s.waiting ? ' <em>Spot not set yet.</em>' : '');

pdf(`${slug}-course-lead`, `${ev.shortName || ev.name}: course lead`, v.plans.flatMap((p) => {
  const list = p.staffed.filter((s) => COURSE.includes(s.type)), stops = notes.stops?.[p.plan] || {}, q = notes.questions?.[p.plan] || [];
  return [`<main class="pp-sheet">${head(p, 'Course crew map')}${draft}<div class="pp-map">${p.overview}</div>
    <p class="pp-key">${p.races.map((r) => `<span><i style="background:${r.color}"></i>${esc(r.name)}, ${h.time(r.start)}</span>`).join('')}<span>S1, S2… are signs with nobody there</span><span class="pp-credit">Map data © OpenStreetMap contributors.</span></p>
    </main>`,
  `<main class="pp-sheet cw">${head(p, 'Course worksheet')}
    <table><thead><tr><th>#</th><th>Station</th><th>Be there</th><th>Runners</th><th>People</th><th>Who</th><th>Gear, notes</th></tr></thead><tbody>${list.map((s) => `<tr><td><b class="pp-num" style="background:${s.color}">${s.n}</b></td><td><strong>${esc(s.role)}</strong><small>${esc(s.where)}${ask(s)}</small></td><td>${esc(s.shift)}</td><td>${s.runners.map((r) => `${esc(r.race.replace(/ Marathon$/, ''))} mi ${esc(r.miles)}`).join('<br>')}${stops[s.id] ? `<small>${esc(stops[s.id])}</small>` : ''}</td><td>${esc(s.people || '')}</td><td class="w"></td><td class="w"></td></tr>`).join('')}</tbody></table></main>`,
  `<main class="pp-sheet cw">${head(p, 'Signs and decisions')}
    ${q.length ? `<h2>To settle together</h2><ul class="cq">${q.map((x) => `<li>${h.md(x)}</li>`).join('')}</ul>` : ''}
    ${p.signs.length ? `<h2>Signs to put up</h2><table class="sg"><tbody>${p.signs.map((s) => `<tr class="sg"><td><b class="pp-num" style="background:${s.color}">${s.n}</b></td><td><strong>${esc(s.role)}</strong></td><td>${esc(s.where)}</td><td>${s.runners.map((r) => `${esc(r.race.replace(/ Marathon$/, ''))} mi ${esc(r.miles)}`).join('<br>')}</td><td class="pp-ll">${s.coords || ''}</td></tr>`).join('')}</tbody></table>` : ''}<h2>Notes</h2><div class="ln"></div></main>`];
}));
for (const p of v.plans) pdf(`${slug}-cards-plan-${p.lower}`, `${ev.shortName || ev.name}: station cards${v.hasPlans ? `, Plan ${p.plan}` : ''}`, p.staffed.map((s) => `<article class="pp-sheet pp-card" style="--c:${s.color}">
  <header class="pp-card__head"><b>${s.n}</b><div><p>${esc(s.typeName)}${v.hasPlans ? ` · Plan ${p.plan}` : ''}</p><h2 style="color:#fff;margin:0;font-size:1.7rem">${esc(s.role)}</h2></div></header>
  ${v.draft ? '<p class="pp-draft"><strong>Draft</strong>, not approved yet.</p>' : ''}
  <dl class="pp-card__facts"><dt>Where</dt><dd>${esc(s.where)}${ask(s)}</dd><dt>Be there</dt><dd>${esc(s.shift)}</dd>${s.people ? `<dt>People</dt><dd>${esc(s.people)}</dd>` : ''}</dl>
  ${s.photo ? `<div class="pp-duo">${s.map ? `<div class="pp-map">${s.map}</div>` : ''}<figure class="pp-photo"><img src="${esc(photoUrl(s.photo))}" alt=""><figcaption>The spot</figcaption></figure></div>` : s.map ? `<div class="pp-map">${s.map}</div>` : ''}
  ${s.map ? `<p class="pp-key"><span><strong>Location:</strong> ${s.coords}</span><span class="pp-credit">Map data © OpenStreetMap contributors.</span></p>` : ''}
  <div class="pp-card__cols"><section><h3>What to do</h3><ul>${s.jobs.map((j) => `<li>${esc(j)}</li>`).join('')}</ul></section>${s.hasRunners ? `<section><h3>Runners here (about)</h3><table><thead><tr><th>Race</th><th>Mile</th><th>First</th><th>Last</th></tr></thead><tbody>${s.runners.map((r) => `<tr><td><i style="background:${r.color}"></i>${esc(r.race)}</td><td>${r.miles}</td><td>${r.first}</td><td>${r.last}</td></tr>`).join('')}</tbody></table></section>` : ''}</div>
  ${v.emergency ? `<p class="pp-911">${esc(v.emergency)}</p>` : ''}<div class="pp-write"><span>Your name</span><span>Radio channel</span><span>Captain's phone</span></div></article>`));
