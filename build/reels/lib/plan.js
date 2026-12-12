// Picks the shots: how many, how long, which moment of each clip, slow motion or not, and the order.
// The result (plan.json in the work folder) is the one thing the renderer reads, so a later AI step can write the same plan.
'use strict';
const { bestWindow } = require('./analyze');

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const END = { event: 5.5, team: 4.5, seals: 4.5, personal: 0 };

function plan(style, clips, set, note) {
  const lim = set.reel, maxShots = lim.maxShots || 10;
  // the best clips first if there are more than we can use
  let use = [...clips].sort((a, b) => b.an.stats.q - a.an.stats.q).slice(0, maxShots);
  const n = use.length;
  // shots per clip: one clip can give three moments, two clips two each, otherwise one each
  const per = (c) => (n === 1 ? (c.info.duration >= 9 ? 3 : c.info.duration >= 5.5 ? 2 : 1) : n === 2 ? (c.info.duration >= 8 ? 2 : 1) : 1);
  const k = use.reduce((a, c) => a + per(c), 0);
  const endDur = END[style];
  const body = clamp(k * 2.6, Math.max(lim.minSeconds - endDur, 6), Math.min(26, lim.maxSeconds - endDur));
  const base = clamp(body / k, 1.6, 4.2);

  // slow motion: up to a third of the shots, from 50 fps+ clips with the most going on; never the opening shot
  const fast = use.filter((c) => c.info.fps >= 47).sort((a, b) => b.an.stats.q - a.an.stats.q);
  const slowSet = new Set(fast.slice(0, Math.ceil(k / 3)).map((c) => c.id));

  const shots = [];
  for (const c of use) {
    const taken = [];
    for (let i = 0; i < per(c); i++) {
      let kind = 'normal', speed = 1;
      if (slowSet.has(c.id) && i === 0) { kind = 'slow'; speed = 0.5; }
      if (c.info.fps < 47 && n === 1 && i === 1) { kind = 'interp'; speed = 0.5; } // one-clip reel: a smooth slow shot for variety
      let out = base, w = null;
      for (let tries = 0; tries < 6 && !w; tries++) { w = bestWindow(c.info, c.an, +(out * speed).toFixed(2), { avoid: taken }); if (!w) out *= 0.8; }
      if (!w || out < 1.2) { if (kind !== 'normal') { kind = 'normal'; speed = 1; out = base; w = bestWindow(c.info, c.an, base, { avoid: taken }); } }
      if (!w) continue;
      taken.push([w.start - 0.3, w.start + w.len + 0.3]);
      shots.push({ clip: c.id, file: c.local, name: c.name, start: w.start, srcLen: w.len, outLen: +(w.len / speed).toFixed(2), kind, speed, q: w.q, stab: w.shake > set.analysis.stabiliseOver, zoom: kind === 'interp' ? 1.22 : 1, filmed: c.order });
    }
  }
  if (!shots.length) return null;

  // order: strongest normal-speed shot opens (or the one the note names), the rest as filmed
  const pick = note.fields.open && shots.find((s) => s.name.toLowerCase().includes(note.fields.open.toLowerCase()) && s.kind === 'normal');
  const hook = pick || [...shots].filter((s) => s.kind === 'normal').sort((a, b) => b.q - a.q)[0] || shots[0];
  const rest = shots.filter((s) => s !== hook).sort((a, b) => a.filmed - b.filmed || a.start - b.start);
  const order = [hook, ...rest];
  if (order.length > 1 && order[0].outLen < 2.4) { // give the opening words time to read
    const c = clips.find((x) => x.id === hook.clip), w = bestWindow(c.info, c.an, 2.4, { avoid: shots.filter((s) => s.clip === hook.clip && s !== hook).map((s) => [s.start - 0.3, s.start + s.srcLen + 0.3]) });
    if (w) Object.assign(hook, { start: w.start, srcLen: w.len, outLen: w.len });
  }
  // frame-exact timeline
  let t = 0;
  for (const s of order) { s.frames = Math.round(s.outLen * 30); s.outLen = s.frames / 30; s.t0 = +t.toFixed(4); t += s.outLen; }
  const bodyEnd = t;

  // closing card: a soft, slowed moment from the last clip behind the words
  let card = null;
  let endLen = endDur;
  if (bodyEnd + endLen < lim.minSeconds) endLen = lim.minSeconds - bodyEnd;
  if (endLen > 0) {
    const last = order[order.length - 1], c = clips.find((x) => x.id === last.clip);
    const slow = 0.6, src = +(endLen * slow).toFixed(2);
    const w = bestWindow(c.info, c.an, src, { avoid: [[last.start, last.start + last.srcLen]] }) || bestWindow(c.info, c.an, src) || { start: last.start, len: Math.min(src, last.srcLen) };
    const frames = Math.round(endLen * 30);
    card = { clip: c.id, file: c.local, name: c.name, start: w.start, srcLen: w.len, outLen: frames / 30, frames, kind: 'card', speed: w.len / (frames / 30), t0: +bodyEnd.toFixed(4), stab: false, zoom: 1 };
  }
  const T = (card ? card.t0 + card.outLen : bodyEnd);
  return { style, shots: order, card, bodyEnd, T: +T.toFixed(4), frames: Math.round(T * 30), unused: clips.filter((c) => !shots.some((s) => s.clip === c.id)).map((c) => c.name) };
}

module.exports = { plan };
