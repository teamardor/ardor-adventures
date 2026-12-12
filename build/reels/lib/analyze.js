// Measures a clip with ffmpeg, no AI: sharpness, light, shake and sound, ten times a second.
// Long clips (GoPro) get a quick pass on keyframes first, then a full look at the most promising stretches only.
'use strict';
const { ffmpeg } = require('./ff');

const AF = 10;          // frames a second we look at
const SHORT = 288;      // analysis size (short side)

function dims(info) {
  if (info.w >= info.h) return [Math.round(SHORT * info.w / info.h / 2) * 2, SHORT];
  return [SHORT, Math.round(SHORT * info.h / info.w / 2) * 2];
}

function metrics(p, w, h, prev) {
  let sum = 0, lap = 0, n = 0, clip = 0;
  const cols = new Float64Array(w), rows = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) { const v = p[o + x]; sum += v; cols[x] += v; rows[y] += v; if (v >= 250) clip++; }
  }
  for (let y = 2; y < h - 2; y += 2) {
    const o = y * w;
    for (let x = 2; x < w - 2; x += 2) { const l = 4 * p[o + x] - p[o + x - 1] - p[o + x + 1] - p[o + x - w] - p[o + x + w]; lap += l * l; n++; }
  }
  for (let x = 0; x < w; x++) cols[x] /= h;
  for (let y = 0; y < h; y++) rows[y] /= w;
  const m = { mean: sum / (w * h), sharp: lap / n, clip: clip / (w * h), cols, rows, dx: 0, dy: 0, res: 0 };
  if (prev) {
    const best = (a, b, len) => { let bd = 0, be = Infinity; for (let d = -14; d <= 14; d++) { let e = 0, c = 0; for (let i = 16; i < len - 16; i++) { e += Math.abs(a[i] - b[i + d]); c++; } e /= c; if (e < be) { be = e; bd = d; } } return bd; };
    m.dx = best(cols, prev.cols, w); m.dy = best(rows, prev.rows, h);
    let r = 0, c = 0;
    for (let y = 16; y < h - 16; y += 3) for (let x = 16; x < w - 16; x += 3) { r += Math.abs(p[y * w + x] - prev.px[(y - m.dy) * w + x - m.dx]); c++; }
    m.res = r / c;
  }
  m.px = p;
  return m;
}

// Decode a stretch of the clip to small grey frames and measure each one.
async function pictures(info, start, len, keyOnly) {
  const [w, h] = dims(info), size = w * h, frames = [];
  let buf = Buffer.alloc(0), prev = null;
  const args = [];
  if (keyOnly) args.push('-skip_frame', 'nokey');
  if (start > 0) args.push('-ss', start.toFixed(3));
  if (len) args.push('-t', len.toFixed(3));
  args.push('-i', info.file, '-an', '-sn', '-dn', '-vf', `${keyOnly ? '' : `fps=${AF},`}scale=${w}:${h}:flags=area,format=gray`, '-vsync', keyOnly ? 'vfr' : 'cfr', '-f', 'rawvideo', 'pipe:1');
  const r = await ffmpeg(['-loglevel', keyOnly ? 'info' : 'error', ...args, ...(keyOnly ? ['-stats_period', '9999'] : [])], {
    onStdout(d) {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= size) {
        const px = new Uint8Array(buf.subarray(0, size)); buf = buf.subarray(size);
        const m = metrics(px, w, h, keyOnly ? null : prev);
        if (prev) prev.px = null;
        m.t = start + frames.length / AF; prev = m; frames.push(m);
      }
    },
  });
  if (r.code && !frames.length) throw new Error('ffmpeg could not decode it: ' + r.stderr.trim().split('\n').pop());
  for (const f of frames) { delete f.cols; delete f.rows; delete f.px; }
  if (keyOnly) { // keyframes come at uneven times: spread them evenly over the stretch (close enough for a first pass)
    const span = len || info.duration;
    frames.forEach((f, i) => { f.t = start + (i + 0.5) * span / frames.length; });
  }
  return frames;
}

// Sound level ten times a second (dB), from a small mono copy of the audio.
async function sound(info, start, len) {
  if (!info.audio) return [];
  const r = await ffmpeg(['-loglevel', 'error', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', info.file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1']);
  const f = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 4)), step = 800, out = [];
  for (let i = 0; i + step <= f.length; i += step) {
    let s = 0, pk = 0; for (let j = i; j < i + step; j++) { s += f[j] * f[j]; pk = Math.max(pk, Math.abs(f[j])); }
    out.push({ t: start + i / 8000, db: 10 * Math.log10(s / step + 1e-12), peak: pk });
  }
  return out;
}

const pct = (arr, q) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// Steadiness: shake is the jitter around the smoothed camera path; a fast pan counts against it too.
function steady(frames) {
  const k = 5;
  for (let i = 0; i < frames.length; i++) {
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(1, i - k); j <= Math.min(frames.length - 1, i + k); j++) { sx += frames[j].dx; sy += frames[j].dy; c++; }
    const f = frames[i]; sx /= c || 1; sy /= c || 1;
    f.jit = i ? Math.hypot(f.dx - sx, f.dy - sy) : 0;
    f.pan = Math.hypot(sx, sy);
  }
}

// Score every frame 0..1 with the clip's own best sharpness as the yardstick.
function score(frames, limits) {
  const p90 = pct(frames.map((f) => f.sharp), 0.9) || 1;
  for (const f of frames) {
    const light = f.mean < limits.darkMean ? 0 : f.mean < 45 ? (f.mean - limits.darkMean) / (45 - limits.darkMean) : f.mean > 215 ? Math.max(0, (245 - f.mean) / 30) : 1;
    const sharp = Math.min(1, f.sharp / p90) * (f.sharp < limits.blurFloor ? 0.3 : 1);
    const still = Math.exp(-(f.jit || 0) / 2.2) * Math.exp(-Math.max(0, (f.pan || 0) - 5) / 5);
    const life = Math.min(1, (f.res || 0) / 10);
    f.q = 0.4 * sharp + 0.27 * still + 0.2 * light + 0.13 * life - (f.clip > 0.25 ? 0.15 : 0);
    f.bad = f.mean < limits.darkMean || f.sharp < limits.blurFloor || (f.jit || 0) > 7;
  }
}

async function analyze(info, limits) {
  const long = info.duration > limits.quickPassOver;
  let frames = [], audio = [];
  if (!long) {
    frames = await pictures(info, 0, 0, false);
    audio = await sound(info, 0, info.duration);
  } else {
    // quick pass: keyframes only, then the full look at the six best 8-second stretches
    const keys = await pictures(info, 0, 0, true);
    score(keys, limits);
    const span = 8, cands = [];
    for (let t = 0.5; t + span < info.duration; t += 2) {
      const ks = keys.filter((k) => k.t >= t && k.t < t + span);
      if (ks.length) cands.push({ t, q: ks.reduce((a, k) => a + k.q, 0) / ks.length });
    }
    cands.sort((a, b) => b.q - a.q);
    const picks = [];
    for (const c of cands) { if (picks.length >= 6) break; if (picks.every((p) => Math.abs(p.t - c.t) >= span)) picks.push(c); }
    picks.sort((a, b) => a.t - b.t);
    for (const p of picks) {
      const fr = await pictures(info, p.t, span, false);
      steady(fr); frames.push(...fr.map((f, i) => Object.assign(f, { seg: p.t, first: i === 0 })));
      audio.push(...await sound(info, p.t, span));
    }
  }
  steady(frames);
  for (const f of frames) if (f.first) { f.jit = 0; f.dx = f.dy = 0; }
  score(frames, limits);
  const s = (k) => frames.map((f) => f[k]);
  const stats = {
    frames: frames.length,
    darkFrac: frames.filter((f) => f.mean < limits.darkMean).length / (frames.length || 1),
    blurFrac: frames.filter((f) => f.sharp < limits.blurFloor).length / (frames.length || 1),
    shakeMean: pct(s('jit'), 0.5), shakeP90: pct(s('jit'), 0.9),
    sharpP50: pct(s('sharp'), 0.5), meanLight: pct(s('mean'), 0.5),
    soundDb: pct(audio.map((a) => a.db), 0.5), quiet: !audio.length || pct(audio.map((a) => a.db), 0.9) < -55,
    q: pct(s('q'), 0.75),
  };
  return { frames, audio, stats, quick: long };
}

// Best window of `len` seconds (in the source) between from..to; avoids the first and last moments of a clip,
// where the phone is being started or stopped.
function bestWindow(info, an, len, { avoid = [], from = 0, to = Infinity } = {}) {
  const lo = Math.max(from, Math.min(0.4, info.duration * 0.05)), hi = Math.min(to, info.duration - Math.min(0.4, info.duration * 0.05)) - 0.12;
  if (hi - lo < len) return null;
  let best = null;
  const fr = an.frames;
  for (let t = lo; t + len <= hi; t += 0.1) {
    if (avoid.some(([a, b]) => t < b && t + len > a)) continue;
    const inside = fr.filter((f) => f.t >= t && f.t < t + len);
    if (inside.length < len * AF * 0.8) continue; // not looked at in full (long clips): skip
    if (inside.some((f, i) => i && f.seg !== inside[i - 1].seg)) continue;
    const q = inside.reduce((a, f) => a + f.q, 0) / inside.length - 0.6 * inside.filter((f) => f.bad).length / inside.length;
    if (!best || q > best.q + 1e-9) best = { start: +t.toFixed(2), len, q, shake: pct(inside.map((f) => f.jit), 0.5), action: pct(inside.map((f) => f.res), 0.5) };
  }
  return best;
}

module.exports = { analyze, bestWindow, AF };
