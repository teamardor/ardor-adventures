// Checks a finished reel before it goes to Ready: size, frame rate, length, every frame present, no frozen or black
// stretches, loudness near the target, nothing left in the tags (location, phone model, dates).
'use strict';
const { ffmpeg, FFPROBE, run } = require('./ff');

async function verify(file, plan, set) {
  const hard = [], soft = [], facts = {};
  const p = JSON.parse((await run(FFPROBE, ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file])).stdout.toString());
  const v = p.streams.find((s) => s.codec_type === 'video'), a = p.streams.find((s) => s.codec_type === 'audio');
  if (!v || v.width !== 1080 || v.height !== 1920) hard.push('not 1080x1920');
  if (!v || v.codec_name !== 'h264') hard.push('video is not H.264');
  if (!v || v.r_frame_rate !== '30/1') hard.push('not 30 fps');
  if (!a || a.codec_name !== 'aac') hard.push('no AAC sound track');
  facts.frames = v ? +v.nb_read_frames : 0;
  if (facts.frames !== plan.frames) hard.push(`has ${facts.frames} frames, expected ${plan.frames}`);
  facts.seconds = +(+p.format.duration).toFixed(2);
  const tags = JSON.stringify([p.format.tags || {}, ...p.streams.map((s) => s.tags || {})]).toLowerCase();
  if (/location|iso6709|creation_time|com\.(android|apple)|model|make|gps/.test(tags)) hard.push('tags still hold phone details: ' + tags.slice(0, 200));
  // frozen frames, black frames, loudness
  const r = await ffmpeg(['-loglevel', 'info', '-i', file, '-vf', 'freezedetect=n=0.0008:d=0.5,blackdetect=d=0.25:pix_th=0.05', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const err = r.stderr;
  const freezes = [...err.matchAll(/freeze_start: ([\d.]+)[\s\S]*?freeze_duration: ([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  const blacks = [...err.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  // the personal look fades to black at the very end on purpose
  const realBlack = blacks.filter(([s]) => !(plan.style === 'personal' && s > plan.T - 0.9));
  for (const [s, d] of freezes) soft.push(`picture looks frozen for ${d.toFixed(1)} s at ${s.toFixed(1)} s (fine if the camera and scene were still)`);
  for (const [s, e] of realBlack) hard.push(`black from ${s.toFixed(1)} to ${e.toFixed(1)} s`);
  const I = /Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/.exec(err), pk = /True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(err);
  facts.lufs = I ? +I[1] : null; facts.peak = pk ? pk[1] : null;
  if (facts.lufs != null && facts.lufs > -70 && Math.abs(facts.lufs - set.render.loudness) > 1.5) soft.push(`loudness ${facts.lufs} LUFS (target ${set.render.loudness})`);
  if (facts.lufs == null || facts.lufs < -70) soft.push('the reel is silent (no sound in the clips)');
  return { ok: !hard.length, hard, soft, facts };
}

module.exports = { verify };
