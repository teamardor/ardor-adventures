// The four looks. Each lays out its words for one reel's timeline and returns the elements to draw,
// the sound hits (event style only) and the moment for the cover.
//   event    : top words in the event's theme colours, closing card with the event's art, date, price, URL
//   team     : Team Ardor navy and gold, words in the lower third, closing card with the run and the promises
//   seals    : Rogue Seals sea colours, water temperature and tide, closing card with the Sunday plunge
//   personal : just the words from the note, no logo, no card
'use strict';
const path = require('path');
const { text, fit, sharp, W } = require('./draw');
const { ROOT, monthDay } = require('./words');

const LOGO = path.join(ROOT, 'static/assets/images/brand/aa-text-logo-white.png');
const NAVY = '#003366', DARK = '#001a33', GOLD = '#F8B400', SEA = '#14A3A6', DEEP = '#0B2E4F';
let ids = 0;

async function image(file, width, o) {
  const buf = await sharp(file).trim().resize({ width }).png().toBuffer();
  const m = await sharp(buf).metadata();
  return Object.assign({ type: 'image', id: 'img' + ids++, buf, w: m.width, h: m.height, anim: 'fade', to: 1e9 }, o);
}

// When each block of words comes on: spread over the shots, snapped to cuts, at least 1.8 s each.
function beatTimes(n, plan) {
  const end = plan.bodyEnd; n = Math.min(n, Math.max(1, Math.floor(end / 1.8)));
  const cuts = plan.shots.map((s) => s.t0).filter((t) => t > 0.5);
  const times = [0];
  for (let i = 1; i < n; i++) {
    let t = (i * end) / n;
    const near = cuts.reduce((a, c) => (Math.abs(c - t) < Math.abs(a - t) ? c : a), Infinity);
    if (Math.abs(near - t) < 0.8) t = near;
    if (t - times[i - 1] < 1.8) t = times[i - 1] + 1.8;
    if (end - t < 1.6) break;
    times.push(t);
  }
  return times.map((t, i) => [t, times[i + 1] != null ? times[i + 1] : end]);
}

// A block of lines stacked down from `top` (each line fitted to the width, sizes kept close together).
async function stack(lines, { top, bottom, x = 70, anchor = 'start', maxW = 940, max = 134, min = 56, from, to, anim = 'rise', colors, gap = 0.95, lower = false }) {
  const sizes = [];
  for (const l of lines) sizes.push(await fit(l.text, maxW, max, min));
  const small = Math.min(...sizes); for (let i = 0; i < sizes.length; i++) sizes[i] = Math.min(sizes[i], Math.round(small * 1.32));
  const els = [];
  let y;
  if (bottom != null) { // stack upward from the bottom line
    y = bottom; const ys = [];
    for (let i = lines.length - 1; i >= 0; i--) { ys[i] = y; y -= sizes[i] * gap; }
    for (let i = 0; i < lines.length; i++) els.push(await text({ text: lines[i].text, x, y: ys[i], size: sizes[i], anchor, color: lines[i].accent ? colors[1] : colors[0], from, to, delay: i * 0.12, anim, lower }));
    return { els, top: ys[0] - sizes[0] * 0.74 };
  }
  y = top;
  for (let i = 0; i < lines.length; i++) { y += sizes[i] * (i ? gap : 0.74); els.push(await text({ text: lines[i].text, x, y, size: sizes[i], anchor, color: lines[i].accent ? colors[1] : colors[0], from, to, delay: i * 0.12, anim, lower })); }
  return { els, bottom: y };
}

async function eyebrowEls(s, { x = 70, y, color, from, to }) {
  if (!s) return [];
  return [{ type: 'rect', x, y: y - 29, w: 10, h: 34, fill: color, from, to, anim: 'fade' },
    await text({ text: s, x: x + 24, y, size: Math.min(38, await fit(s, 860, 38, 26, 700, 3)), spacing: 3, from, to, anim: 'fade', inDur: 0.3 })];
}

// ---------------------------------------------------------------- event
async function eventStyle(ctx) {
  const { plan, facts, beats } = ctx, th = facts.theme, els = [], sfx = [];
  const E = plan.bodyEnd, times = beatTimes(beats.length, plan);
  els.push({ type: 'grad', grad: 'top', y: 0, h: 900, from: 0, to: E, inDur: 0.3 });
  els.push(...await eyebrowEls(ctx.eyebrow, { y: 251, color: th.accent, from: 0, to: times[1] ? times[1][0] : E }));
  for (let i = 0; i < times.length; i++) {
    const [a, b] = times[i], last = i === times.length - 1 && times.length >= 3;
    if (last) { // the last line before the card sits lower, over the middle of the picture
      els.push({ type: 'grad', grad: 'mid', y: 900, h: 620, from: a, to: E, inDur: 0.2 });
      els.push(...(await stack(beats[i], { top: 1010, maxW: 870, from: a, to: E, max: 168, colors: ['#fff', th.accent] })).els);
    } else els.push(...(await stack(beats[i], { top: i === 0 && ctx.eyebrow ? 290 : 280, from: a, to: b, max: 134, colors: ['#fff', th.accent] })).els);
    sfx.push({ t: a + 0.05, kind: 'thud', gain: 0.45 + 0.05 * i });
  }
  if (plan.card) {
    const k = E + 0.02;
    if (th.motif === 'rain') els.push({ type: 'rain', from: E, to: 1e9 });
    let below = 1110;
    if (facts.words && facts.words.endImage) {
      const img = await image(path.join(ROOT, facts.words.endImage), 940, { x: 70, y: 410, from: k, anim: 'slam' });
      els.push(img); below = img.y + img.h + 120;
      sfx.push({ t: k, kind: 'clang', gain: 0.8 });
      els.push(await image(LOGO, 300, { x: 390, y: 232, from: k + 0.3 }));
    } else {
      els.push(await image(LOGO, 300, { x: 390, y: 300, from: k }));
      const t = await stack([{ text: facts.short.toUpperCase() }, { text: (facts.dateLong || '').toUpperCase(), accent: true }].filter((l) => l.text),
        { top: 560, x: 540, anchor: 'middle', max: 170, from: k + 0.15, to: 1e9, colors: ['#fff', th.accent] });
      els.push(...t.els); below = t.bottom + 140;
      sfx.push({ t: k + 0.15, kind: 'thud', gain: 0.7 });
    }
    const lines = ((facts.words && facts.words.end) || [facts.where ? facts.where.toUpperCase() : (facts.city || '').toUpperCase()]).filter(Boolean)
      .map((l) => ({ text: l.replace(/^\*/, '').replace('{cap}', facts.cap || ''), accent: l.startsWith('*') })).filter((l) => !/^\s*SPOTS/.test(l.text));
    let y = Math.max(below, 1190);
    for (let i = 0; i < lines.length; i++) { els.push(await text({ text: lines[i].text, x: 540, y, size: await fit(lines[i].text, y > 1000 ? 800 : 900, 68, 34), anchor: 'middle', color: lines[i].accent ? th.accent : '#fff', from: k + 0.6 + 0.9 * i })); y += 80; }
    y = Math.max(y + 32, 1382);
    els.push(await text({ text: 'ARDORADVENTURES.COM', x: 540, y, size: 54, spacing: 1, anchor: 'middle', from: k + 0.6 + 0.9 * lines.length + 0.3 }));
    const price = facts.open && facts.priceUp ? `Price goes up ${monthDay(facts.priceUp)}` : facts.open && facts.closes ? `Registration closes ${monthDay(facts.closes)}` : '';
    if (price) els.push(await text({ text: price, x: 540, y: y + 58, size: 42, weight: 400, color: '#d5dde5', anchor: 'middle', from: k + 0.6 + 0.9 * lines.length + 0.3 }));
  }
  return { els, sfx, dark: '#0d1318', coverT: Math.min(times[0][1] - 0.2, 1.4) };
}

// ---------------------------------------------------------------- Team Ardor
async function teamStyle(ctx) {
  const { plan, facts, beats } = ctx, els = [], E = plan.bodyEnd, times = beatTimes(beats.length, plan);
  els.push({ type: 'grad', grad: 'bottom', y: 960, h: 960, from: 0, to: E, inDur: 0.3 });
  for (let i = 0; i < times.length; i++) {
    const [a, b] = times[i];
    const s = await stack(beats[i], { bottom: 1420, max: 112, min: 52, maxW: 860, from: a, to: b, anim: 'slide', colors: ['#fff', GOLD] });
    els.push(...s.els);
    els.push({ type: 'rect', x: 70, y: 1450, w: 140, h: 8, fill: GOLD, from: a, to: b, anim: 'wipe', inDur: 0.35 });
    if (i === 0) els.push(...await eyebrowEls(ctx.eyebrow, { y: s.top - 34, color: GOLD, from: a, to: b }));
  }
  if (plan.card) {
    const k = E + 0.02, r = facts.run;
    els.push({ type: 'rect', x: 0, y: 0, w: W, h: 1920, fill: NAVY, opacity: 0.55, from: E, to: 1e9, inDur: 0.25, anim: 'fade' });
    els.push(await image(LOGO, 300, { x: 390, y: 330, from: k }));
    els.push(await text({ text: 'TEAM ARDOR', x: 540, y: 760, size: await fit('TEAM ARDOR', 900, 190), anchor: 'middle', color: GOLD, from: k + 0.15 }));
    els.push(await text({ text: 'RUN WITH US.', x: 540, y: 880, size: 96, anchor: 'middle', from: k + 0.5 }));
    const when = r ? `${r.day.toUpperCase()}S · ${r.time} · ${r.spot.toUpperCase()}` : `${facts.runs === 5 ? 'FIVE' : facts.runs} GROUP RUNS A WEEK · NEWPORT`;
    els.push(await text({ text: when, x: 540, y: 1010, size: await fit(when, 900, 60, 40), anchor: 'middle', from: k + 0.9 }));
    const pr = facts.promises.filter((p) => !/nobody/i.test(p)).slice(0, 3).join(' · ').toUpperCase();
    if (pr) els.push(await text({ text: pr, x: 540, y: 1090, size: await fit(pr, 860, 48, 34), weight: 400, spacing: 1, anchor: 'middle', color: '#dfe6ee', from: k + 1.2 }));
    els.push(await text({ text: 'ARDORADVENTURES.COM/TEAM', x: 540, y: 1382, size: 54, spacing: 1, anchor: 'middle', from: k + 1.5 }));
  }
  return { els, sfx: [], dark: DARK, coverT: Math.min(times[0][1] - 0.2, 1.4) };
}

// ---------------------------------------------------------------- Rogue Seals
async function sealsStyle(ctx) {
  const { plan, facts, beats } = ctx, els = [], E = plan.bodyEnd, times = beatTimes(beats.length, plan);
  els.push({ type: 'grad', grad: 'top', y: 0, h: 900, from: 0, to: E, inDur: 0.3 });
  els.push(...await eyebrowEls(ctx.eyebrow, { y: 251, color: SEA, from: 0, to: times[1] ? times[1][0] : E }));
  for (let i = 0; i < times.length; i++) els.push(...(await stack(beats[i], { top: i === 0 && ctx.eyebrow ? 290 : 280, from: times[i][0], to: times[i][1], max: 134, colors: ['#fff', '#7fe0e2'] })).els);
  if (ctx.extra.water) { // water and tide, low on the first shots
    const s = ctx.extra.water.toUpperCase();
    els.push({ type: 'grad', grad: 'bottom', y: 1200, h: 720, from: 0.4, to: E, inDur: 0.3 });
    els.push(await text({ text: s, x: 70, y: 1420, size: await fit(s, 860, 52, 34, 700, 2), spacing: 2, color: '#e6fbfb', from: 0.5, to: E, anim: 'fade' }));
  }
  if (plan.card) {
    const k = E + 0.02;
    els.push({ type: 'rect', x: 0, y: 0, w: W, h: 1920, fill: DEEP, opacity: 0.55, from: E, to: 1e9, inDur: 0.25, anim: 'fade' });
    els.push(await image(LOGO, 300, { x: 390, y: 330, from: k }));
    els.push(await text({ text: 'ROGUE SEALS', x: 540, y: 760, size: await fit('ROGUE SEALS', 900, 190), anchor: 'middle', color: '#7fe0e2', from: k + 0.15 }));
    const when = facts.when.toUpperCase(), where = facts.where.toUpperCase();
    els.push(await text({ text: when, x: 540, y: 880, size: await fit(when, 900, 80, 44), anchor: 'middle', from: k + 0.5 }));
    els.push(await text({ text: where, x: 540, y: 970, size: await fit(where, 900, 64, 40), anchor: 'middle', from: k + 0.8 }));
    els.push(await text({ text: 'COME IN, OR JUST COME CHEER.', x: 540, y: 1080, size: 50, weight: 400, spacing: 1, anchor: 'middle', color: '#dfeff2', from: k + 1.2 }));
    els.push(await text({ text: 'ARDORADVENTURES.COM', x: 540, y: 1382, size: 54, spacing: 1, anchor: 'middle', from: k + 1.5 }));
  }
  return { els, sfx: [], dark: '#06202f', coverT: Math.min(times[0][1] - 0.2, 1.4) };
}

// ---------------------------------------------------------------- Personal
async function personalStyle(ctx) {
  const { plan, beats } = ctx, els = [], E = plan.bodyEnd, times = beats.length ? beatTimes(beats.length, plan) : [];
  for (let i = 0; i < times.length; i++) els.push(...(await stack(beats[i], { bottom: 1400, x: 540, anchor: 'middle', max: 84, min: 44, maxW: 800, from: times[i][0], to: times[i][1], anim: 'fade', colors: ['#fff', '#fff'], gap: 1.05, lower: true })).els);
  els.push({ type: 'rect', x: 0, y: 0, w: W, h: 1920, fill: '#000', opacity: 1, from: plan.T - 0.6, to: 1e9, inDur: 0.6, anim: 'fade' });
  return { els, sfx: [], dark: '#000', coverT: times.length ? Math.min(times[0][1] - 0.2, 1.4) : 1 };
}

const STYLES = { event: eventStyle, team: teamStyle, seals: sealsStyle, personal: personalStyle };
// Colour grade per look (ffmpeg filters, applied after scaling).
const GRADES = {
  event: 'eq=contrast=1.14:brightness=-0.055:gamma=1.06:saturation=0.84,curves=r=\'0/0 0.5/0.44 1/0.88\':g=\'0/0 0.5/0.47 1/0.91\':b=\'0/0.02 0.5/0.51 1/0.96\',unsharp=7:7:0.6',
  team: 'eq=contrast=1.07:saturation=1.08:gamma=1.02,unsharp=5:5:0.4',
  seals: 'eq=contrast=1.08:saturation=1.05,curves=b=\'0/0.02 0.5/0.52 1/1\',unsharp=5:5:0.4',
  personal: 'eq=contrast=1.04:saturation=1.03',
};
const CARD = { // how the soft background behind the closing card looks
  event: 'gblur=sigma=14,eq=brightness=-0.14:contrast=0.8:saturation=0.6',
  team: 'gblur=sigma=16,eq=brightness=-0.08:saturation=0.7',
  seals: 'gblur=sigma=16,eq=brightness=-0.08:saturation=0.8',
  personal: 'gblur=sigma=12',
};

module.exports = { STYLES, GRADES, CARD };
