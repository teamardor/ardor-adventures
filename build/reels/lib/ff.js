// ffmpeg helpers for the reel maker: run ffmpeg/ffprobe at low priority, read a clip's facts.
'use strict';
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// ffmpeg: FFMPEG_DIR if set, else the copy inside Soundplant 50 (office computer), else C:/Reel Maker/ffmpeg (the reel box), else PATH.
const fs = require('fs');
const BIN = [process.env.FFMPEG_DIR, 'C:/Program Files/Soundplant 50/resources/app.asar.unpacked/src/ffmpeg/win32-x64', 'C:/Reel Maker/ffmpeg']
  .find((d) => d && fs.existsSync(path.join(d, 'ffmpeg.exe')));
const FFMPEG = BIN ? path.join(BIN, 'ffmpeg.exe') : 'ffmpeg';
const FFPROBE = BIN ? path.join(BIN, 'ffprobe.exe') : 'ffprobe';

// Run a program; resolves { code, stdout (Buffer), stderr (string) }. Below-normal priority so the computer stays usable.
function run(bin, args, { cwd, onStdout, stdin } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd, stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* not fatal */ }
    const out = [], err = [];
    p.stdout.on('data', (d) => (onStdout ? onStdout(d) : out.push(d)));
    p.stderr.on('data', (d) => { err.push(d); if (err.length > 4000) err.splice(0, 2000); });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString() }));
    if (stdin) stdin(p);
  });
}
const ffmpeg = (args, o) => run(FFMPEG, ['-hide_banner', '-nostdin', ...args], o);
const rate = (s) => { if (!s) return 0; const [a, b] = String(s).split('/').map(Number); return b ? a / b : a || 0; };

// When and where a clip was filmed, from its own tags. GoPro writes local time marked as UTC, so it's read as local.
function filmedAt(tags, gopro) {
  const apple = tags['com.apple.quicktime.creationdate'];
  if (apple) { const d = new Date(apple.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')); if (!isNaN(d)) return { date: d, local: false }; }
  const c = tags.creation_time;
  if (!c) return null;
  const d = new Date(gopro ? c.replace(/(\.\d+)?Z$/, '') : c);
  if (isNaN(d) || d.getFullYear() < 2015) return null;
  return { date: d, local: !!gopro };
}
function place(tags) {
  const s = tags.location || tags['location-eng'] || tags['com.apple.quicktime.location.ISO6709'];
  const m = s && /([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(s);
  return m ? { lat: +m[1], lng: +m[2] } : null;
}

async function probe(file, origName) {
  const r = await run(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  if (r.code) throw new Error('ffprobe could not read it');
  const j = JSON.parse(r.stdout.toString() || '{}');
  const streams = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  if (!v) throw new Error('there is no video in it');
  const a = streams.find((s) => s.codec_type === 'audio');
  const tags = Object.assign({}, j.format && j.format.tags, v.tags);
  const lower = JSON.stringify(tags).toLowerCase();
  const gopro = /gopro/.test(lower) || /^(GX|GH|GOPR|GP)\d/i.test(origName || path.basename(file));
  let rot = 0;
  for (const sd of v.side_data_list || []) if (sd.rotation != null) rot = +sd.rotation;
  if (!rot && tags.rotate) rot = +tags.rotate;
  rot = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
  const sar = rate((v.sample_aspect_ratio || '1:1').replace(':', '/')) || 1;
  let w = Math.round(v.width * sar), h = v.height;
  if (rot % 180) [w, h] = [h, w];
  const duration = +v.duration || +(j.format && j.format.duration) || 0;
  return {
    file, w, h, rot, duration,
    fps: rate(v.avg_frame_rate) || rate(v.r_frame_rate),
    codec: v.codec_name, pix: v.pix_fmt,
    range: v.color_range === 'pc' || /^yuvj/.test(v.pix_fmt || '') ? 'pc' : 'tv',
    transfer: v.color_transfer || '', primaries: v.color_primaries || '', matrix: v.color_space || '',
    hdr: /arib-std-b67|smpte2084/.test(v.color_transfer || ''),
    audio: a ? { channels: a.channels, rate: +a.sample_rate } : null,
    gopro, filmed: filmedAt(tags, gopro), gps: place(tags),
  };
}

module.exports = { FFMPEG, FFPROBE, run, ffmpeg, probe, rate };
