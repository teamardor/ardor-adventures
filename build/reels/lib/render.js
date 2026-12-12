// Renders a plan: each shot to its own exact-length piece, the natural sound mixed with short crossfades,
// the words drawn on top, then one 1080x1920 30 fps H.264/AAC file around -15 LUFS with every tag removed.
'use strict';
const fs = require('fs');
const path = require('path');
const { ffmpeg } = require('./ff');
const draw = require('./draw');
const { GRADES, CARD } = require('./styles');

const FPS = 30, SR = 48000, W = 1080, H = 1920;

// ---------- video: one shot
function crop(info, zoom, turn) {
  let w = info.w, h = info.h;
  if (turn % 180) [w, h] = [h, w];
  let cw, ch;
  if (w / h > 9 / 16) { ch = h; cw = h * 9 / 16; } else { cw = w; ch = w * 16 / 9; }
  cw /= zoom; ch /= zoom;
  cw = Math.floor(cw / 2) * 2; ch = Math.floor(ch / 2) * 2;
  return `crop=${cw}:${ch}:${Math.floor((w - cw) / 2)}:${Math.floor((h - ch) / 2)}`;
}
function turnFilter(turn) { return turn === 90 ? 'transpose=1,' : turn === 270 ? 'transpose=2,' : turn === 180 ? 'hflip,vflip,' : ''; }
function colourIn(info) {
  if (info.hdr) {
    const tin = /2084/.test(info.transfer) ? 'smpte2084' : 'arib-std-b67';
    return { pre: `zscale=tin=${tin}:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,`, range: 'tv', matrix: 'bt709' };
  }
  const sd = /170m|470bg|601/.test(info.matrix) || (!info.matrix && info.h < 720 && info.w < 720);
  return { pre: '', range: info.range, matrix: sd ? 'bt601' : 'bt709' };
}

async function renderShot(s, clip, style, dir, idx, mode) {
  const info = clip.info, c = colourIn(info), turn = clip.turn || 0;
  const N = s.frames, name = `shot${String(idx).padStart(2, '0')}`;
  // time: fps before trim (or the last frame freezes); slow shots stretch first
  let time;
  if (s.kind === 'slow' || s.kind === 'card') time = `setpts=(PTS-STARTPTS)/${s.speed.toFixed(5)},fps=${FPS},trim=end_frame=${N},setpts=PTS-STARTPTS`;
  else if (s.kind === 'interp') time = null;
  else time = `fps=${FPS},trim=end_frame=${N},setpts=PTS-STARTPTS`;
  const scale = `scale=${W}:${H}:flags=lanczos:in_range=${c.range}:out_range=tv:in_color_matrix=${c.matrix}:out_color_matrix=bt709`;
  const look = s.kind === 'card' ? `${GRADES[style]},${CARD[style]}` : GRADES[style];
  const geom = (z) => (mode === 'fit' && info.w > info.h
    ? null : `${crop(info, z, turn)},${scale}`);
  let chain;
  const pre = c.pre + turnFilter(turn);
  if (s.kind === 'interp') {
    // smooth slow motion for 30 fps footage: crop first (less work), then motion-interpolate
    chain = `${pre}${crop(info, s.zoom, turn)},setpts=(PTS-STARTPTS)/${s.speed.toFixed(5)},minterpolate=fps=${FPS}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=none,trim=end_frame=${N},setpts=PTS-STARTPTS,${scale},${look}`;
  } else if (!geom(1)) {
    // landscape shown whole over a blurred fill
    chain = `${pre}${time},split[a][b];[a]${crop(info, 1, turn)},${scale},gblur=sigma=30,eq=brightness=-0.12[bg];[b]scale=${W}:-2:flags=lanczos:in_range=${c.range}:out_range=tv:in_color_matrix=${c.matrix}:out_color_matrix=bt709[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,${look}`;
  } else chain = `${pre}${time}${s.stab ? `,vidstabtransform=input=${name}.trf:smoothing=12:zoom=4:optzoom=0:interpol=bicubic` : ''},${geom(s.zoom)},${look}`;
  const inArgs = ['-ss', Math.max(0, s.start).toFixed(3), '-t', (s.srcLen + 0.8).toFixed(3), '-i', clip.local];
  if (s.stab && s.kind !== 'interp') { // shaky: measure the shake first, then smooth it out
    const r = await ffmpeg(['-loglevel', 'error', '-y', ...inArgs, '-vf', `${pre}${time},vidstabdetect=shakiness=7:accuracy=15:result=${name}.trf`, '-f', 'null', '-'], { cwd: dir });
    if (r.code) { s.stab = false; return renderShot(s, clip, style, dir, idx, mode); }
  }
  const args = ['-loglevel', 'error', '-y', ...inArgs, '-filter_complex', `[0:v:0]${chain},setsar=1,format=yuv420p[v]`, '-map', '[v]', '-an', '-frames:v', String(N),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-r', String(FPS), name + '.mp4'];
  const r = await ffmpeg(args, { cwd: dir });
  if (r.code) throw new Error(`could not cut a shot from ${clip.name}: ${r.stderr.trim().split('\n').pop()}`);
  return name + '.mp4';
}

// ---------- sound: natural sound of every shot at real speed, short crossfades, levels evened out, hits for the event look
async function pcm(clip, start, len) {
  if (!clip.info.audio) return new Float32Array(Math.round(len * SR) * 2);
  const r = await ffmpeg(['-loglevel', 'error', '-ss', Math.max(0, start).toFixed(3), '-t', len.toFixed(3), '-i', clip.local, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', String(SR), '-af', 'highpass=f=100', '-f', 'f32le', 'pipe:1']);
  const a = new Float32Array(Math.round(len * SR) * 2);
  a.set(new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.min(a.length, Math.floor(r.stdout.length / 4))));
  return a;
}
const rms = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / (a.length || 1)); };

function hit(mix, at, g, kind) {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
  const n = mix.length / 2, i0 = Math.floor(at * SR);
  if (kind === 'thud' || kind === 'clang') {
    let lp = 0;
    for (let i = 0; i < SR * 1.6; i++) { const j = i0 + i; if (j >= n) break; const t = i / SR; lp += 0.04 * (rnd() - lp); const v = g * (Math.sin(2 * Math.PI * (44 * t + 5 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 4.2) + 0.9 * lp * Math.exp(-t * 9)); mix[2 * j] += v; mix[2 * j + 1] += v; }
  }
  if (kind === 'clang') {
    for (const [f, a, d] of [[412, 1, 2.2], [1093, .7, 3], [1777, .5, 4], [2634, .35, 5.5], [3911, .25, 8], [5230, .15, 11]]) {
      for (let i = 0; i < SR * 2.5; i++) { const j = i0 + i; if (j >= n) break; const t = i / SR, v = 0.13 * a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * d) * Math.min(1, t * 900); mix[2 * j] += v; mix[2 * j + 1] += v; }
    }
  }
}

async function soundtrack(plan, clips, sfx, dir) {
  const T = plan.frames / FPS, n = Math.round(T * SR), mix = new Float32Array(n * 2), XF = 0.08;
  const parts = [...plan.shots, ...(plan.card ? [plan.card] : [])];
  const pieces = [];
  for (const s of parts) {
    const clip = clips.find((c) => c.id === s.clip), pre = Math.min(XF, s.start);
    const a = await pcm(clip, s.start - pre, s.outLen + pre + XF);
    pieces.push({ s, a, pre, r: rms(a) });
  }
  const live = pieces.filter((p) => p.r > 1e-4).map((p) => p.r).sort((x, y) => x - y);
  const target = live.length ? live[Math.floor(live.length / 2)] : 0;
  for (const p of pieces) {
    const g = p.r > 1e-4 ? Math.max(0.35, Math.min(2.8, target / p.r)) : 0; // even out levels, within about ±9 dB
    const start = Math.round((p.s.t0 - p.pre) * SR), len = p.a.length / 2, fin = Math.round((p.pre || 0.005) * SR), fout = Math.round(XF * SR);
    for (let i = 0; i < len; i++) {
      const j = start + i; if (j < 0 || j >= n) continue;
      let e = g; if (i < fin) e *= i / fin; if (i > len - fout) e *= Math.max(0, (len - i) / fout);
      mix[2 * j] += p.a[2 * i] * e; mix[2 * j + 1] += p.a[2 * i + 1] * e;
    }
  }
  // hits follow the level of the natural sound so they sit with it, not over it
  for (const h of sfx) hit(mix, h.t, h.gain * (target ? Math.max(0.5, Math.min(1.2, target / 0.05)) : 0.6), h.kind);
  const fo = Math.round(Math.min(1.2, T / 4) * SR); // fade out at the end
  for (let i = 0; i < fo; i++) { const k = i / fo, j = n - 1 - i; mix[2 * j] *= k; mix[2 * j + 1] *= k; }
  const buf = Buffer.alloc(44 + n * 8);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 8, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 8, 28); buf.writeUInt16LE(8, 32); buf.writeUInt16LE(32, 34); buf.write('data', 36); buf.writeUInt32LE(n * 8, 40);
  for (let i = 0; i < n * 2; i++) buf.writeFloatLE(mix[i], 44 + i * 4);
  const file = path.join(dir, 'sound.wav'); fs.writeFileSync(file, buf);
  return { file, silent: !target && !sfx.length };
}

// Loudness: measure first, then a linear correction to the target (two-pass loudnorm).
async function loudness(file, target) {
  const r = await ffmpeg(['-loglevel', 'info', '-i', file, '-af', `loudnorm=I=${target}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-']);
  const m = /\{[\s\S]*?\}/.exec(r.stderr.slice(r.stderr.lastIndexOf('[Parsed_loudnorm')));
  if (!m) return null;
  const j = JSON.parse(m[0]);
  if (!isFinite(+j.input_i) || +j.input_i < -60) return null;
  return `loudnorm=I=${target}:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
}

// ---------- the whole reel
async function render(plan, clips, look, set, dir, outFile, log) {
  const t0 = Date.now();
  const parts = [...plan.shots, ...(plan.card ? [plan.card] : [])];
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i], clip = clips.find((c) => c.id === s.clip);
    log(`  shot ${i + 1}/${parts.length}: ${clip.name} at ${s.start.toFixed(1)} s, ${s.outLen.toFixed(1)} s${s.kind !== 'normal' ? ' (' + s.kind + ')' : ''}${s.stab ? ', steadied' : ''}`);
    files.push(await renderShot(s, clip, plan.style, dir, i, clip.landscape));
  }
  fs.writeFileSync(path.join(dir, 'shots.txt'), files.map((f) => `file '${f}'`).join('\n'));
  const snd = await soundtrack(plan, clips, look.sfx, dir);
  const norm = snd.silent ? null : await loudness(snd.file, set.render.loudness);
  const defs = draw.defs(look.dark);
  const N = plan.frames;
  const args = ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'shots.txt',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0', '-i', 'sound.wav',
    '-filter_complex', `[0:v]settb=1/${FPS},setpts=N[base];[base][1:v]overlay=0:0:format=auto,format=yuv420p[v];[2:a]aformat=channel_layouts=stereo,${norm ? norm + ',' : ''}aresample=${SR},aformat=channel_layouts=stereo[a]`,
    '-map', '[v]', '-map', '[a]', '-frames:v', String(N), '-r', String(FPS),
    '-map_metadata', '-1', '-map_chapters', '-1', '-metadata', 'creation_time=', '-metadata:s:v:0', 'handler_name=', '-metadata:s:a:0', 'handler_name=', '-fflags', '+bitexact',
    '-c:v', 'libx264', '-preset', set.render.preset, '-crf', String(set.render.crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', String(SR), '-movflags', '+faststart', 'reel.mp4'];
  let last = null, lastBuf = null, reused = 0;
  const r = await ffmpeg(args, {
    cwd: dir,
    stdin: async (p) => {
      p.stdin.on('error', () => {});
      for (let i = 0; i < N; i++) {
        const f = await draw.frame(look.els, i / FPS, defs);
        if (f.key !== last) { lastBuf = await draw.raster(f); last = f.key; } else reused++;
        if (!p.stdin.write(lastBuf)) await new Promise((res) => p.stdin.once('drain', res));
      }
      p.stdin.end();
    },
  });
  if (r.code) throw new Error('the final encode failed: ' + r.stderr.trim().split('\n').pop());
  fs.copyFileSync(path.join(dir, 'reel.mp4'), outFile);
  log(`  rendered ${(N / FPS).toFixed(1)} s in ${Math.round((Date.now() - t0) / 1000)} s`);
  return path.join(dir, 'reel.mp4');
}

// Cover: the opening frame with its words in, as a JPEG with no metadata.
async function cover(reel, t, file) {
  const r = await ffmpeg(['-loglevel', 'error', '-ss', t.toFixed(3), '-i', reel, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1']);
  if (r.code || !r.stdout.length) throw new Error('could not grab the cover frame');
  await draw.sharp(r.stdout).jpeg({ quality: 90, mozjpeg: true }).toFile(file);
}

module.exports = { render, cover };
