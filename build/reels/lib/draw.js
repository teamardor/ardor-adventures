// Draws the words and graphics over the video, one 1080x1920 frame at a time (SVG through sharp).
// Elements are laid out up front, checked against the Reels safe area and each other, then drawn per frame.
'use strict';
const path = require('path');
const { ROOT } = require('./words');
const sharp = require(path.join(ROOT, 'node_modules/sharp'));

const W = 1080, H = 1920, FONT = "'Barlow Condensed'";
const SAFE = { top: 220, bottom: 1480, left: 60, right: 1020, buttonsFromY: 1050, buttonsX: 950 };
const clamp = (x) => Math.max(0, Math.min(1, x));
const out = (x) => 1 - Math.pow(1 - clamp(x), 3);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const widths = new Map();
async function measure(text, size, weight = 700, spacing = 0) {
  const key = [text, size, weight, spacing].join('|');
  if (!widths.has(key)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 3}" height="${size * 2}"><text x="10" y="${size * 1.3}" font-family="${FONT}" font-weight="${weight}" font-size="${size}" letter-spacing="${spacing}" fill="#fff">${esc(text)}</text></svg>`;
    const { info } = await sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true }).catch(() => ({ info: { width: 0 } }));
    widths.set(key, info.width);
  }
  return widths.get(key);
}
// Largest size (<= max) at which the text fits in maxW.
async function fit(text, maxW, max, min = 40, weight = 700, spacing = 0) {
  const w = await measure(text, max, weight, spacing);
  return Math.max(min, Math.min(max, Math.floor(max * maxW / (w || 1))));
}

// ---------- elements
// text: { text, x, y (baseline), size, color, anchor, weight, spacing, from, to, delay, anim: rise|slide|fade, lower }
async function text(o) {
  const e = Object.assign({ type: 'text', anchor: 'start', weight: 700, spacing: 0, color: '#fff', delay: 0, anim: 'rise', to: 1e9, shadow: true }, o);
  e.w = await measure(e.text, e.size, e.weight, e.spacing);
  return e;
}
function box(e) {
  if (e.type !== 'text') return null;
  const x0 = e.anchor === 'middle' ? e.x - e.w / 2 : e.anchor === 'end' ? e.x - e.w : e.x;
  return { x0, x1: x0 + e.w, y0: e.y - e.size * 0.74, y1: e.y + e.size * (e.lower ? 0.22 : 0.04) };
}

// Every text stays in the safe area, clear of the buttons on the right, and never overlaps another text on screen.
function checkLayout(els) {
  const problems = [], texts = els.filter((e) => e.type === 'text');
  for (const e of texts) {
    const b = box(e);
    if (b.y0 < SAFE.top || b.y1 > SAFE.bottom) problems.push(`"${e.text}" is outside the safe area (y ${Math.round(b.y0)} to ${Math.round(b.y1)})`);
    if (b.x0 < SAFE.left || b.x1 > SAFE.right) problems.push(`"${e.text}" runs off the side (x ${Math.round(b.x0)} to ${Math.round(b.x1)})`);
    if (b.y1 > SAFE.buttonsFromY && b.x1 > SAFE.buttonsX) problems.push(`"${e.text}" runs under the like/comment buttons`);
  }
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], c = texts[j];
    if (a.from + a.delay >= c.to || c.from + c.delay >= a.to) continue;
    const p = box(a), q = box(c);
    if (p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1) problems.push(`"${a.text}" overlaps "${c.text}"`);
  }
  return problems;
}

function alpha(e, t) {
  const p = out((t - e.from - (e.delay || 0)) / (e.inDur || 0.3)), q = e.to >= 1e8 ? 1 : 1 - clamp((t - e.to + 0.14) / 0.14);
  return [p, q];
}

let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const drops = Array.from({ length: 95 }, () => ({ x: rnd() * 1300, y: rnd() * 2100, v: 2300 + rnd() * 1400, l: 50 + rnd() * 90, o: 0.06 + rnd() * 0.17 }));

const fades = new Map();
async function faded(e, a) {
  const k = Math.round(a * 20);
  if (k >= 20) return e.buf;
  const key = e.id + '|' + k;
  if (!fades.has(key)) fades.set(key, await sharp(e.buf).composite([{ input: Buffer.from([255, 255, 255, Math.round(255 * k / 20)]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: 'dest-in' }]).png().toBuffer());
  return fades.get(key);
}

// One frame: returns { key, svg, pics } (key lets the caller reuse identical frames).
async function frame(els, t, defs) {
  let g = ''; const pics = [], keys = [];
  for (const e of els) {
    if (t < e.from || t >= e.to) continue;
    const [p, q] = alpha(e, t); const op = p * q;
    if (op <= 0.002 && e.type !== 'image') continue;
    if (e.type === 'text') {
      const dy = e.anim === 'rise' ? (1 - p) * 46 : 0, dx = e.anim === 'slide' ? -(1 - p) * 70 : 0;
      g += `<text x="${(e.x + dx).toFixed(1)}" y="${(e.y + dy).toFixed(1)}" text-anchor="${e.anchor}" font-family="${FONT}" font-weight="${e.weight}" font-size="${e.size}" letter-spacing="${e.spacing}" fill="${e.color}" opacity="${op.toFixed(3)}"${e.shadow ? ' filter="url(#sh)"' : ''}>${esc(e.text)}</text>`;
    } else if (e.type === 'rect') {
      const wp = e.anim === 'wipe' ? p : 1;
      g += `<rect x="${e.x}" y="${e.y}" width="${(e.w * wp).toFixed(1)}" height="${e.h}" fill="${e.fill}" opacity="${((e.opacity == null ? 1 : e.opacity) * (e.anim === 'wipe' ? q : op)).toFixed(3)}"/>`;
    } else if (e.type === 'grad') {
      g += `<rect y="${e.y}" width="${W}" height="${e.h}" fill="url(#${e.grad})" opacity="${op.toFixed(3)}"/>`;
    } else if (e.type === 'rain') {
      const r = t - e.from;
      for (const d of drops) { const y = (d.y + d.v * r) % 2100 - 100, x = ((d.x - 0.17 * d.v * r) % 1300 + 1300) % 1300 - 80; g += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(-0.17 * d.l).toFixed(1)} ${d.l.toFixed(1)}" stroke="${e.color || '#cfdbe6'}" stroke-width="2.5" opacity="${(d.o * op).toFixed(3)}"/>`; }
    } else if (e.type === 'image') {
      const r = t - e.from;
      if (e.anim === 'slam') { // drops in from slightly bigger, lands with a rattle
        const s = clamp(r / 0.2), sc = 1.14 - 0.14 * s * s, w = Math.round(e.w * sc), h = Math.round(e.h * sc);
        const sh = r > 0.2 && r < 0.6 ? Math.exp(-(r - 0.2) * 9) * 16 * Math.sin((r - 0.2) * 95) : 0;
        const key = e.id + '|' + w + '|' + Math.round(s * 20);
        let buf = fades.get(key);
        if (!buf) { buf = await sharp(e.buf).resize(w, h).png().toBuffer(); if (s < 1) buf = await faded({ id: key, buf }, s); fades.set(key, buf); }
        pics.push({ input: buf, left: Math.round(e.x + (e.w - w) / 2), top: Math.round(e.y + (e.h - h) / 2 + sh) }); keys.push(key + '|' + Math.round(sh));
      } else {
        if (op <= 0.002) continue;
        pics.push({ input: await faded(e, op), left: Math.round(e.x), top: Math.round(e.y + (e.anim === 'rise' ? (1 - p) * 40 : 0)) }); keys.push(e.id + '|' + Math.round(op * 20));
      }
    }
  }
  return { key: g + keys.join(','), svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${defs}</defs>${g}</svg>`, pics };
}

async function raster(f) {
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(f.svg) }, ...f.pics]).raw().toBuffer();
}

function defs(dark) {
  return `<filter id="sh" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="7" flood-color="#000" flood-opacity=".45"/></filter>` +
    `<linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${dark}" stop-opacity=".72"/><stop offset=".5" stop-color="${dark}" stop-opacity=".42"/><stop offset="1" stop-color="${dark}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="mid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${dark}" stop-opacity="0"/><stop offset=".5" stop-color="${dark}" stop-opacity=".55"/><stop offset="1" stop-color="${dark}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="bottom" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${dark}" stop-opacity="0"/><stop offset=".45" stop-color="${dark}" stop-opacity=".6"/><stop offset="1" stop-color="${dark}" stop-opacity=".8"/></linearGradient>`;
}

module.exports = { W, H, SAFE, measure, fit, text, checkLayout, frame, raster, defs, sharp, esc };
