// Name labels on Brother QL network printers (QL-820NWB class), 62 mm continuous tape (DK-22212 white film).
// The hub draws the label (first name as big as fits, race and bib underneath), turns it into Brother
// raster commands and sends them straight to the printer on TCP port 9100: no Windows driver needed.
//
// config.json:
//   "labels": {
//     "enabled": true,
//     "lengthMm": 29,                                  label length cut from the roll
//     "printers": { "A": { "host": "192.168.1.51" }, "B": { "host": "192.168.1.52" } },
//     "kiosks": { "1": "A", "2": "A", "3": "B", "4": "B" }
//   }
// A printer with "file": true writes the job and a PNG preview to var/labels/ instead (practice mode).
'use strict';

const net = require('net');
const fs = require('fs');
const path = require('path');

let sharp = null;
try { sharp = require('sharp'); } catch { /* labels off: sharp not installed */ }

const DPI = 300;
const HEAD_BYTES = 90;        // QL-8xx print head: 720 dots per raster line
const WIDTH_DOTS = 696;       // printable width of 62 mm tape
const OFFSET_RIGHT = 12;      // dots between the printable area and the right edge of the head (62 mm)
const mmToDots = (mm) => Math.round(mm / 25.4 * DPI);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ drawing
async function render(label, lengthMm = 29) {
  const W = WIDTH_DOTS, H = mmToDots(lengthMm);
  const name = String(label.first || '').toUpperCase().slice(0, 18);
  const sub = [label.race, label.bib ? `Bib ${label.bib}` : ''].filter(Boolean).join('  ·  ');
  // name as big as fits: height first, then squeeze to the width for long names
  const MAXW = W * 0.9, CHAR = 0.62; // bold condensed capitals are about 0.62 em wide
  const size = Math.min(Math.round(H * 0.62), Math.round(MAXW / Math.max(name.length, 3) / CHAR));
  const fits = name.length * size * CHAR <= MAXW;
  const baseline = Math.round(H * 0.4 + size * 0.36); // centered in the space above the race line
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="100%" height="100%" fill="#fff"/>
    <text x="${W / 2}" y="${baseline}" text-anchor="middle" font-family="Bahnschrift, Oswald, Arial Narrow, Arial" font-weight="700" font-size="${size}"
      ${fits ? '' : `textLength="${Math.round(MAXW)}" lengthAdjust="spacingAndGlyphs"`} fill="#000">${esc(name)}</text>
    ${sub ? `<text x="${W / 2}" y="${H - Math.round(H * 0.08)}" text-anchor="middle" font-family="Bahnschrift, Arial" font-size="${Math.round(H * 0.14)}" fill="#000">${esc(sub)}</text>` : ''}
  </svg>`;
  const img = sharp(Buffer.from(svg)).flatten({ background: '#fff' }).grayscale();
  const { data, info } = await img.clone().raw().toBuffer({ resolveWithObject: true });
  const png = await img.png().toBuffer();
  return { pixels: data, width: info.width, height: info.height, png };
}

// ------------------------------------------------------------------ Brother raster commands
function raster({ pixels, width, height }) {
  const parts = [];
  parts.push(Buffer.alloc(400));                         // invalidate (clears any half-sent job)
  parts.push(Buffer.from([0x1b, 0x40]));                 // initialize
  parts.push(Buffer.from([0x1b, 0x69, 0x61, 0x01]));     // raster mode
  const info = Buffer.from([0x1b, 0x69, 0x7a, 0x86, 0x0a, 62, 0, 0, 0, 0, 0, 0, 0]); // print info: continuous 62 mm
  info.writeUInt32LE(height, 7);
  parts.push(info);
  parts.push(Buffer.from([0x1b, 0x69, 0x4d, 0x40]));     // auto cut on
  parts.push(Buffer.from([0x1b, 0x69, 0x41, 0x01]));     // cut every label
  parts.push(Buffer.from([0x1b, 0x69, 0x4b, 0x08]));     // cut at end, black only
  parts.push(Buffer.from([0x1b, 0x69, 0x64, 0x23, 0x00])); // feed margin (35 dots)
  parts.push(Buffer.from([0x4d, 0x00]));                 // no compression
  for (let y = 0; y < height; y++) {
    const line = Buffer.alloc(HEAD_BYTES);
    for (let x = 0; x < width; x++) {
      if (pixels[y * width + x] >= 128) continue;        // white
      // the head prints mirrored: the image's left edge goes to the head's high dots
      const dot = HEAD_BYTES * 8 - 1 - (OFFSET_RIGHT + x);
      line[dot >> 3] |= 0x80 >> (dot & 7);
    }
    parts.push(Buffer.from([0x67, 0x00, HEAD_BYTES]), line);
  }
  parts.push(Buffer.from([0x1a]));                       // print and feed
  return Buffer.concat(parts);
}

// ------------------------------------------------------------------ status (ESC i S -> 32 bytes)
const ERR1 = { 0x01: 'out of labels', 0x02: 'end of the roll', 0x04: 'cutter jam', 0x10: 'printer busy', 0x80: 'roll is the wrong size' };
const ERR2 = { 0x01: 'wrong label roll', 0x04: 'transmission error', 0x10: 'cover is open', 0x40: 'feed error' };
function statusErrors(buf) {
  if (!buf || buf.length < 32 || buf[0] !== 0x80) return [];
  const out = [];
  for (const [bit, msg] of Object.entries(ERR1)) if (buf[8] & bit) out.push(msg);
  for (const [bit, msg] of Object.entries(ERR2)) if (buf[9] & bit) out.push(msg);
  return out;
}

// send one job; resolves when the printer has taken it, rejects with a readable reason
function sendTcp(host, job, port = 9100) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let got = Buffer.alloc(0), phase = 'status', done = false;
    const finish = (err) => { if (done) return; done = true; clearTimeout(t); sock.destroy(); err ? reject(err) : resolve(); };
    const t = setTimeout(() => finish(new Error(phase === 'status' ? 'not answering' : 'did not finish the label')), 8000);
    sock.on('error', (e) => finish(new Error(e.code === 'ECONNREFUSED' || e.code === 'EHOSTUNREACH' || e.code === 'ETIMEDOUT' ? 'not reachable on the network' : e.message)));
    sock.on('connect', () => sock.write(Buffer.concat([Buffer.alloc(400), Buffer.from([0x1b, 0x40, 0x1b, 0x69, 0x53])])));
    sock.on('data', (d) => {
      got = Buffer.concat([got, d]);
      if (phase === 'status' && got.length >= 32) {
        const errs = statusErrors(got.subarray(0, 32));
        if (errs.length) return finish(new Error(errs.join(', ')));
        phase = 'print'; got = Buffer.alloc(0);
        sock.write(job, () => setTimeout(() => finish(), 300));
      }
    });
    // some firmware doesn't answer the status request: print anyway after a short wait
    setTimeout(() => { if (!done && phase === 'status') { phase = 'print'; sock.write(job, () => setTimeout(() => finish(), 300)); } }, 1500);
  });
}

// ------------------------------------------------------------------ printers with queues and failover
function createLabels(cfg, varDir, log) {
  const lc = cfg.labels || {};
  const printers = Object.fromEntries(Object.entries(lc.printers || {}).map(([id, p]) => [id, { id, ...p, queue: Promise.resolve(), last: null, error: null, printed: 0 }]));
  const ids = Object.keys(printers);
  const enabled = !!lc.enabled && !!sharp && ids.length > 0;
  if (lc.enabled && !sharp) log('labels: off (sharp is not installed: run npm install)');
  const outDir = path.join(varDir, 'labels');

  async function printOn(p, label) {
    const img = await render(label, lc.lengthMm || 29);
    const job = raster(img);
    if (p.file) {
      fs.mkdirSync(outDir, { recursive: true });
      const base = path.join(outDir, `${Date.now()}-${p.id}-${label.bib || 'x'}`);
      fs.writeFileSync(base + '.png', img.png); fs.writeFileSync(base + '.bin', job);
      return;
    }
    await sendTcp(p.host, job, p.port || 9100);
  }
  // one job at a time per printer; a failed printer hands the label to the next one
  function queueOn(p, label) {
    const run = p.queue.then(() => printOn(p, label));
    p.queue = run.catch(() => {});
    return run.then(() => { p.last = Date.now(); p.error = null; p.printed++; }, (e) => { p.error = e.message; p.errorAt = Date.now(); throw e; });
  }
  async function print(label, kiosk) {
    if (!enabled) return { ok: false, off: true };
    const home = printers[(lc.kiosks || {})[String(kiosk)]] || printers[ids[0]];
    const order = [home, ...ids.map((i) => printers[i]).filter((p) => p !== home)];
    for (const p of order) {
      // skip a printer that failed in the last minute, unless it's the only one left
      if (p !== order[order.length - 1] && p.error && Date.now() - p.errorAt < 60000) continue;
      try { await queueOn(p, label); return { ok: true, printer: p.id, here: p === home }; }
      catch (e) { log(`label printer ${p.id}: ${e.message}`); }
    }
    return { ok: false, error: order.map((p) => `${p.id}: ${p.error}`).join('; ') };
  }
  const status = () => ({ enabled, printers: ids.map((i) => { const p = printers[i]; return { id: p.id, host: p.file ? 'practice (file)' : p.host, printed: p.printed, last: p.last, error: p.error, errorAt: p.errorAt || null }; }) });
  return { enabled, print, status, render };
}

module.exports = { createLabels, render, raster, statusErrors };
