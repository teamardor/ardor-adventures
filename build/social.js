#!/usr/bin/env node
// Social kit: turns a content plan (social/<name>.json) into ready-to-post images and a one-page kit with captions.
//
//   node build/social.js resolution-run-2027        -> social/out/resolution-run-2027/ (index.html + images)
//
// Each post has slides (feed 1080x1350 for Instagram/Facebook, story 1080x1920) drawn from the event's own photos,
// in Ardor colors. Numbers like {total} come from the live start list, so re-run it the day before posting
// for fresh counts. The output folder is not committed: schedule from it in Meta Business Suite.
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const NAVY = '#003366', DARK = '#001a33', GOLD = '#F8B400';
const HEAD = "'Barlow Condensed', 'Bahnschrift', 'Arial Narrow', sans-serif";
const BODY = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
const SIZES = { feed: [1080, 1350], story: [1080, 1920] };
const LIVE = process.env.LIVE_ORIGIN || 'https://d2i4vjmtu3f6zo.cloudfront.net';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Rough text wrap by character count (good enough for these fonts at fixed sizes)
function wrap(text, maxChars) {
  const words = String(text).split(/\s+/), lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) { lines.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

async function photo(eventSlug, file, w, h) {
  return sharp(path.join(ROOT, 'static', 'events', eventSlug, 'assets', 'images', file)).rotate().resize(w, h, { fit: 'cover', position: 'attention' }).toBuffer();
}

async function logo(width) {
  return sharp(path.join(ROOT, 'static', 'assets', 'images', 'brand', 'aa-text-logo-white.png')).resize({ width }).toBuffer();
}

// --- templates: each returns a PNG buffer
async function tplPhoto(ev, s, [W, H]) {
  const story = H > 1500;
  const base = await photo(ev, s.photo, W, H);
  const head = (s.headline || []).map((l) => l.toUpperCase());
  // shrink long headlines to fit: Barlow Condensed Bold capitals run about 0.46 em wide
  const longest = Math.max(1, ...head.map((l) => l.length));
  const hs = Math.min(story ? 150 : 132, Math.floor((W - 150) / (longest * 0.46))), lh = hs * 0.98;
  const sub = wrap(s.sub || '', 44);
  const bottom = H - (story ? 300 : 120);
  const ctaY = bottom - 10;
  const subTop = ctaY - 70 - sub.length * 50;
  const headTop = subTop - 30 - head.length * lh;
  const eyebrowY = headTop - 18;
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${DARK}" stop-opacity=".55"/><stop offset=".22" stop-color="${DARK}" stop-opacity="0"/>
    <stop offset=".42" stop-color="${DARK}" stop-opacity="0"/><stop offset=".78" stop-color="${DARK}" stop-opacity=".86"/><stop offset="1" stop-color="${DARK}" stop-opacity=".95"/>
  </linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <rect x="${W - 330}" y="${story ? 170 : 60}" width="270" height="62" rx="31" fill="${GOLD}"/>
  <text x="${W - 195}" y="${(story ? 170 : 60) + 42}" text-anchor="middle" font-family="${HEAD}" font-weight="700" font-size="34" letter-spacing="2" fill="${DARK}">JAN 2 · 2027</text>
  <text x="70" y="${eyebrowY}" font-family="${HEAD}" font-weight="700" font-size="40" letter-spacing="4" fill="${GOLD}">${esc((s.eyebrow || '').toUpperCase())}</text>
  ${head.map((l, i) => `<text x="66" y="${headTop + (i + 1) * lh - 18}" font-family="${HEAD}" font-weight="700" font-size="${hs}" fill="#ffffff">${esc(l)}</text>`).join('')}
  ${sub.map((l, i) => `<text x="70" y="${subTop + (i + 1) * 50}" font-family="${BODY}" font-size="38" fill="#ffffff" fill-opacity=".93">${esc(l)}</text>`).join('')}
  ${s.cta ? `<rect x="70" y="${ctaY}" width="${Math.max(360, s.cta.length * 22 + 80)}" height="76" rx="12" fill="${GOLD}"/>
  <text x="110" y="${ctaY + 51}" font-family="${HEAD}" font-weight="700" font-size="38" letter-spacing="2" fill="${DARK}">${esc(s.cta.toUpperCase())}</text>` : ''}
</svg>`;
  return sharp(base).composite([{ input: Buffer.from(svg) }, { input: await logo(story ? 300 : 260), left: 60, top: story ? 175 : 62 }]).png().toBuffer();
}

async function tplList(ev, s, [W, H]) {
  const story = H > 1500;
  const ph = story ? 640 : 470;
  const base = await sharp({ create: { width: W, height: H, channels: 3, background: DARK } }).png().toBuffer();
  const pic = await photo(ev, s.photo, W, ph);
  let y = ph + (story ? 130 : 110);
  const rows = [];
  for (const [t, d] of s.items) {
    const dl = wrap(d, 46);
    rows.push(`<rect x="70" y="${y - 34}" width="12" height="${44 + dl.length * 44}" rx="6" fill="${GOLD}"/>
      <text x="108" y="${y}" font-family="${HEAD}" font-weight="700" font-size="46" fill="#ffffff">${esc(t.toUpperCase())}</text>
      ${dl.map((l, i) => `<text x="108" y="${y + 48 + i * 44}" font-family="${BODY}" font-size="34" fill="#ffffff" fill-opacity=".85">${esc(l)}</text>`).join('')}`);
    y += 70 + dl.length * 44 + (story ? 46 : 26);
  }
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="${DARK}" stop-opacity="0"/><stop offset="1" stop-color="${DARK}" stop-opacity="1"/></linearGradient></defs>
  <linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${DARK}" stop-opacity=".6"/><stop offset="1" stop-color="${DARK}" stop-opacity="0"/></linearGradient>
  <rect y="0" width="${W}" height="${story ? 420 : 260}" fill="url(#t)"/>
  <rect y="0" width="${W}" height="${ph}" fill="url(#g)"/>
  <text x="66" y="${ph - 30}" font-family="${HEAD}" font-weight="700" font-size="${Math.min(story ? 120 : 104, Math.floor((W - 150) / (s.title.length * 0.46)))}" fill="#ffffff">${esc(s.title.toUpperCase())}</text>
  ${rows.join('')}
  <text x="70" y="${H - (story ? 240 : 60)}" font-family="${HEAD}" font-weight="700" font-size="34" letter-spacing="3" fill="${GOLD}">NEWPORT RESOLUTION RUN &amp; PLUNGE · JAN 2</text>
</svg>`;
  return sharp(base).composite([{ input: pic, top: 0, left: 0 }, { input: Buffer.from(svg) }, { input: await logo(220), left: W - 290, top: story ? 175 : 50 }]).png().toBuffer();
}

async function tplStat(ev, s, [W, H]) {
  const story = H > 1500;
  const ph = Math.round(H * 0.5);
  const base = await sharp({ create: { width: W, height: H, channels: 3, background: NAVY } }).png().toBuffer();
  const pic = await photo(ev, s.photo, W, ph);
  const top = ph + (story ? 230 : 200);
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${DARK}" stop-opacity=".6"/><stop offset="1" stop-color="${DARK}" stop-opacity="0"/></linearGradient></defs>
  <rect y="0" width="${W}" height="${story ? 420 : 260}" fill="url(#t)"/>
  <text x="66" y="${top}" font-family="${HEAD}" font-weight="700" font-size="${story ? 260 : 230}" fill="${GOLD}">${esc(s.number)}</text>
  <text x="70" y="${top + 70}" font-family="${HEAD}" font-weight="700" font-size="62" fill="#ffffff">${esc(s.label.toUpperCase())}</text>
  ${(s.lines || []).map((l, i) => `<text x="70" y="${top + 150 + i * 54}" font-family="${BODY}" font-size="38" fill="#ffffff" fill-opacity=".9">${esc(l)}</text>`).join('')}
  ${s.cta ? `<rect x="70" y="${H - (story ? 330 : 140)}" width="${Math.max(360, s.cta.length * 22 + 80)}" height="76" rx="12" fill="${GOLD}"/>
  <text x="110" y="${H - (story ? 330 : 140) + 51}" font-family="${HEAD}" font-weight="700" font-size="38" letter-spacing="2" fill="${DARK}">${esc(s.cta.toUpperCase())}</text>` : ''}
</svg>`;
  return sharp(base).composite([{ input: pic, top: 0, left: 0 }, { input: Buffer.from(svg) }, { input: await logo(240), left: 60, top: story ? 175 : 50 }]).png().toBuffer();
}

const TEMPLATES = { photo: tplPhoto, list: tplList, stat: tplStat };

// {total}, {states}, {half}... from the live start list
async function liveValues(slug) {
  try {
    const d = await (await fetch(`${LIVE}/data/live/${slug}/start-list.json`)).json();
    const race = (id) => (d.races.find((r) => r.id === id) || {}).count || 0;
    const ahead = d.lastYearSamePoint ? `${Math.round((d.total / d.lastYearSamePoint - 1) * 100)}%` : '';
    return { total: d.total, states: d.stateCount, half: race('half'), tenk: race('10k'), fivek: race('5k'), team1: d.teams?.[0]?.[0] || '', team1n: d.teams?.[0]?.[1] || '', ahead, lastYear: d.lastYearSamePoint };
  } catch (e) { console.warn('  live numbers unavailable:', e.message); return {}; }
}
const fill = (v, s) => (typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : Array.isArray(s) ? s.map((x) => fill(v, x)) : s && typeof s === 'object' ? Object.fromEntries(Object.entries(s).map(([k, x]) => [k, fill(v, x)])) : s);

(async () => {
  const name = process.argv[2];
  if (!name) { console.error('usage: node build/social.js <plan name>, e.g. resolution-run-2027'); process.exit(1); }
  const plan = JSON.parse(fs.readFileSync(path.join(ROOT, 'social', `${name}.json`), 'utf8'));
  const values = await liveValues(plan.event);
  const p = fill(values, plan);
  const out = path.join(ROOT, 'social', 'out', name);
  fs.mkdirSync(out, { recursive: true });
  const cards = [];
  for (const post of p.posts) {
    const versions = post.variants ? Object.entries(post.variants).map(([k, v]) => ({ key: k, ...v })) : [{ key: '', slides: post.slides, caption: post.caption, captionX: post.captionX }];
    for (const v of versions) {
      const imgs = [];
      for (const [i, s] of v.slides.entries()) {
        const formats = s.format === 'story' ? ['story'] : post.channels.includes('story') && i === 0 ? ['feed', 'story'] : ['feed'];
        for (const f of formats) {
          const file = `${post.id}${v.key ? '-' + v.key : ''}-${i + 1}-${f}.png`;
          await sharp(await TEMPLATES[s.template](plan.event, s, SIZES[f])).png({ compressionLevel: 9 }).toFile(path.join(out, file));
          imgs.push({ file, f });
        }
      }
      cards.push({ post, v, imgs });
      console.log(`  ${post.date} ${post.id}${v.key ? ' (' + v.key + ')' : ''}: ${imgs.length} image(s)`);
    }
  }
  const tags = p.hashtags || '';
  const html = `<!doctype html><meta charset="utf-8"><title>${esc(p.title)}</title>
<style>body{font:15px/1.45 system-ui,Segoe UI,sans-serif;margin:0;background:#f3f5f8;color:#1f2937}header{background:${NAVY};color:#fff;padding:18px 28px}h1{margin:0;font-size:22px}header p{margin:6px 0 0;opacity:.85}
.post{display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:24px;background:#fff;margin:22px;padding:20px;border-radius:12px;border:1px solid #dde2e8}
.when{font-weight:700;color:${NAVY};font-size:18px}.ch{color:#6b7280;margin:2px 0 10px}.imgs{display:flex;gap:10px;flex-wrap:wrap}.imgs a img{height:300px;border-radius:6px;border:1px solid #ddd}
.cap{white-space:pre-wrap;background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:10px;margin:6px 0 4px}button{padding:5px 12px;border:1px solid #c7ced8;border-radius:6px;background:#fff;cursor:pointer}.note{background:#fff4e5;padding:6px 10px;border-radius:6px}</style>
<header><h1>${esc(p.title)}</h1><p>Schedule each post in Meta Business Suite (Planner) for Facebook + Instagram; the X text is separate. Numbers were filled in from the live start list on ${new Date().toISOString().slice(0, 10)}: re-run <code>node build/social.js ${esc(name)}</code> for fresh counts. Link: ${esc(p.link)}</p>${p.tip ? `<p><b>${esc(p.tip)}</b></p>` : ""}</header>
${cards.map(({ post, v, imgs }) => `<section class="post"><div><div class="when">${esc(post.date)} · ${esc(post.time)}${v.key ? ' · Version ' + esc(v.key) : ''}</div>
<div class="ch">${post.channels.map((c) => esc(p.channels[c] || c)).join(' · ')}</div>${post.note ? `<p class="note">${esc(post.note)}</p>` : ''}
<div class="imgs">${imgs.map((i) => `<a href="${i.file}" download><img src="${i.file}" alt="${esc(i.f)}"></a>`).join('')}</div></div>
<div><b>Facebook / Instagram / Threads</b><div class="cap">${esc(v.caption + (tags && post.channels.includes('main') ? '\n\n' + tags : ''))}</div><button onclick="navigator.clipboard.writeText(this.previousElementSibling.textContent)">Copy</button>
${v.captionX ? `<p><b>X</b></p><div class="cap">${esc(v.captionX)}</div><button onclick="navigator.clipboard.writeText(this.previousElementSibling.textContent)">Copy</button>` : ''}</div></section>`).join('')}`;
  fs.writeFileSync(path.join(out, 'index.html'), html);
  console.log(`Kit: social/out/${name}/index.html`);
})().catch((e) => { console.error(e); process.exit(1); });
