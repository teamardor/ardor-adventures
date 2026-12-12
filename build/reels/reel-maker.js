#!/usr/bin/env node
// Reel maker: watches the Reels folder on Google Drive, makes a vertical reel from each new folder of clips,
// and puts the reel, a cover and a caption draft in Reels/Ready. It never posts anything, and never moves,
// renames or deletes the clips you drop in.
//
//   node build/reels/reel-maker.js              keep watching (the double-click file runs this)
//   node build/reels/reel-maker.js --once       look once, make what's ready, stop
//   node build/reels/reel-maker.js --now        don't wait for folders to settle
//   node build/reels/reel-maker.js --folder "G:/My Drive/Reels/Team Ardor/Saturday long run" [--out <dir>]
//
// How it works and how to use it: docs/reels.md. Settings: build/reels/settings.json.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { probe } = require('./lib/ff');
const { analyze } = require('./lib/analyze');
const W = require('./lib/words');
const { plan: makePlan } = require('./lib/plan');
const { STYLES } = require('./lib/styles');
const { checkLayout } = require('./lib/draw');
const { render, cover } = require('./lib/render');
const { verify } = require('./lib/verify');
const { sea } = require('./lib/sea');

const SET = JSON.parse(fs.readFileSync(path.join(__dirname, 'settings.json'), 'utf8'));
if (process.env.REELS_DRIVE) SET.drive = process.env.REELS_DRIVE;
if (process.env.REELS_WORK) SET.work = process.env.REELS_WORK;
// a computer without the work drive (the reel box has one SSD): use C:
if (!fs.existsSync(SET.work.slice(0, 3))) SET.work = 'C:/Reel Maker';
const VIDEO = /\.(mp4|mov|m4v|3gp|mkv|avi|mts|m2ts|webm)$/i;
const SKIP = /^(\.|~)|\.(tmp|part|crdownload|lrv|thm)$|^desktop\.ini$/i;
const NOTE = /\.(txt|md)$/i;
const args = process.argv.slice(2), flag = (f) => args.includes(f), val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };

// ---------- log: on screen, in the work folder, and the last lines on Drive so you can read it on the phone
const LOG = path.join(SET.work, 'log.txt');
const stamp = () => { const p = W.pacific(new Date()); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')} ${W.hm(p.h, p.min)}`; };
function log(s) { const line = `${stamp()}  ${s}`; console.log(line); try { fs.appendFileSync(LOG, line + '\n'); } catch (e) { /* work folder missing */ } }
function mirrorLog() {
  try { const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').slice(-150); fs.writeFileSync(path.join(SET.drive, 'Reel maker log.txt'), 'Reel maker log (newest at the bottom). The full log is on the computer: ' + LOG + '\r\n\r\n' + lines.join('\r\n') + '\r\n'); } catch (e) { /* Drive not there */ }
}

const safeName = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90) || 'reel';
function freeGB(dir) { try { const s = fs.statfsSync(dir); return (s.bavail * s.bsize) / 1e9; } catch (e) { return Infinity; } }

class Problem extends Error {} // a message for the owner, not a crash

// ---------- one reel
async function makeReel(folder, style, outRoot) {
  const name = path.basename(folder);
  const test = /\btest\b/i.test(name);
  const entries = fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile() && !SKIP.test(e.name));
  const vids = entries.filter((e) => VIDEO.test(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const noteFile = entries.find((e) => NOTE.test(e.name));
  const gdoc = entries.find((e) => /\.gdoc$/i.test(e.name));
  const noteText = noteFile ? fs.readFileSync(path.join(folder, noteFile.name), 'utf8') : '';
  // The folder name counts as the note when there's no note file (easiest from the phone).
  const titleText = name.replace(/\(?\btest\b[^)]*\)?/ig, '').replace(/\s+/g, ' ').trim();
  const note = W.readNote(noteText || titleText);
  const all = `${name} ${noteText}`;
  if (!vids.length) throw new Problem('There are no video clips in this folder.');
  if (W.mentionsKids(all)) throw new Problem('The folder name or note mentions kids. Reels with children in them are made by hand, never automatically, so I left this one alone.');

  let facts = {}, extra = {};
  if (style === 'event') {
    const ev = (note.fields.event && W.findEvent(note.fields.event)) || W.findEvent(all);
    if (!ev) throw new Problem('I couldn\'t tell which race this is for. Put the race name in the folder name, for example "Super El Niño rain at Wilder", then I\'ll try again.');
    facts = W.eventFacts(ev);
    if (facts.past) throw new Problem(`${facts.name} on ${facts.dateLong} has already happened, so the dates and prices on screen would be wrong. Recap reels are made by hand for now.`);
  } else if (style === 'team') facts = W.teamFacts(all);
  else if (style === 'seals') facts = W.sealsFacts();

  // copy the clips to this computer first (never touch the originals)
  const id = safeName(`${style}-${name}`).replace(/[^\w-]+/g, '_').slice(0, 60) + '-' + Date.now().toString(36);
  const dir = path.join(SET.work, 'work', id);
  fs.mkdirSync(dir, { recursive: true });
  if (freeGB(SET.work) < SET.minFreeGB) throw new Problem(`The work drive (${SET.work}) has less than ${SET.minFreeGB} GB free.`);
  const rejected = [], clips = [];
  const take = vids.slice(0, Math.max(SET.clip.maxClips + 10, 30));
  if (vids.length > take.length) rejected.push(`${vids.length - take.length} clips not looked at (more than ${take.length} in one folder)`);
  log(`  ${vids.length} clip${vids.length > 1 ? 's' : ''}${noteFile ? ' and a note' : ''}; copying to ${dir}`);
  for (let i = 0; i < take.length; i++) {
    const src = path.join(folder, take[i]), local = path.join(dir, `clip${String(i).padStart(2, '0')}${path.extname(take[i]).toLowerCase()}`);
    try {
      fs.copyFileSync(src, local);
      if (fs.statSync(local).size !== fs.statSync(src).size) throw new Error('copy is incomplete');
    } catch (e) { rejected.push(`${take[i]}: couldn't copy it from Drive (${e.message}). Is it fully uploaded?`); continue; }
    let info;
    try { info = await probe(local, take[i]); } catch (e) { rejected.push(`${take[i]}: not a video I can read (${e.message})`); continue; }
    info.file = local;
    const c = { id: 'c' + i, name: take[i], local, info, order: i };
    const turn = (note.fields.turn || []).find((t) => t.toLowerCase().includes(path.parse(take[i]).name.toLowerCase()));
    if (turn) c.turn = /left/i.test(turn) ? 270 : /upside|180/i.test(turn) ? 180 : 90;
    c.landscape = /fit|whole/i.test(note.fields.landscape || '') ? 'fit' : 'fill';
    if (info.duration < SET.clip.minSeconds) { rejected.push(`${take[i]}: too short (${info.duration.toFixed(1)} s; clips need at least ${SET.clip.minSeconds} s)`); continue; }
    if (info.duration > SET.clip.maxSeconds) { rejected.push(`${take[i]}: too long (${Math.round(info.duration / 60)} min; trim it under ${SET.clip.maxSeconds / 60} min)`); continue; }
    try { c.an = await analyze(info, SET.analysis); } catch (e) { rejected.push(`${take[i]}: couldn't read the picture (${e.message})`); continue; }
    const st = c.an.stats;
    if (st.darkFrac > SET.analysis.rejectDark) { rejected.push(`${take[i]}: too dark (a pocket shot?)`); continue; }
    if (st.blurFrac > SET.analysis.rejectBlur) { rejected.push(`${take[i]}: out of focus all the way through`); continue; }
    if (st.shakeMean > SET.analysis.rejectShake) { rejected.push(`${take[i]}: too shaky to use`); continue; }
    clips.push(c);
    log(`  ${take[i]}: ${info.duration.toFixed(1)} s, ${info.w}x${info.h}, ${Math.round(info.fps)} fps${info.hdr ? ', HDR' : ''}${info.gopro ? ', GoPro' : ''}; quality ${st.q.toFixed(2)}, shake ${st.shakeMean.toFixed(1)}`);
  }
  for (const r of rejected) log('  skipped ' + r);
  if (!clips.length) throw new Problem('None of the clips could be used:\n' + rejected.map((r) => '- ' + r).join('\n'));
  clips.sort((a, b) => (a.info.filmed && b.info.filmed ? a.info.filmed.date - b.info.filmed.date : 0) || a.order - b.order).forEach((c, i) => { c.order = i; });

  const plan = makePlan(style, clips, SET, note);
  if (!plan) throw new Problem('The clips are too short or too shaky to cut a reel from.');
  if (plan.T > SET.reel.maxSeconds + 0.01) throw new Problem(`The reel would run ${plan.T.toFixed(0)} s, more than ${SET.reel.maxSeconds} s.`);
  const hookClip = clips.find((c) => c.id === plan.shots[0].clip);
  if (style === 'seals' && hookClip.info.filmed) extra = (await sea(hookClip.info.filmed.date, SET.noaa)) || {};
  const ctx = { plan, facts, extra: { water: extra.screen }, beats: W.beatsFor(style, note, facts), eyebrow: style === 'personal' ? '' : W.eyebrow([hookClip], note.fields.place, SET.home) };
  const look = await STYLES[style](ctx);
  const layout = checkLayout(look.els);
  if (layout.length) throw new Error('layout check failed: ' + layout.join('; '));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ plan, beats: ctx.beats, eyebrow: ctx.eyebrow, rejected, note }, null, 2));

  // render and check
  const reelName = safeName(name);
  let outDir = path.join(outRoot, reelName), v = 2;
  while (fs.existsSync(outDir)) outDir = path.join(outRoot, `${reelName} (${v++})`);
  const tmpOut = path.join(dir, 'final.mp4');
  const reel = await render(plan, clips, look, SET, dir, tmpOut, log);
  const check = await verify(reel, plan, SET);
  log(`  checks: ${check.facts.frames} frames, ${check.facts.seconds} s, ${check.facts.lufs} LUFS, peak ${check.facts.peak} dBFS${check.hard.length ? '; FAILED: ' + check.hard.join('; ') : ''}${check.soft.length ? '; notes: ' + check.soft.join('; ') : ''}`);
  if (!check.ok) throw new Error('the finished reel failed its checks: ' + check.hard.join('; '));
  await cover(reel, look.coverT, path.join(dir, 'cover.jpg'));

  // what goes to Ready
  const words = ctx.beats.map((b) => b.map((l) => l.text).join(' / '));
  const onScreen = look.els.filter((e) => e.type === 'text').sort((a, b) => a.from + a.delay - b.from - b.delay || a.y - b.y).map((e) => e.text);
  const checks = [];
  if (test) checks.push('TEST REEL: private, for trying the reel maker only. Do not post.', '');
  checks.push(`Made ${stamp()} from "${name}" (${style === 'event' ? facts.name : { team: 'Team Ardor', seals: 'Rogue Seals', personal: 'Personal' }[style]}). ${plan.T.toFixed(1)} seconds.`, '', 'Before you post:');
  checks.push('- Watch it once with the sound on.');
  checks.push('- Anyone under 18 in it? Don\'t post it from here: kids\' reels are made by hand.');
  if (style === 'seals') checks.push('- Everyone in swimsuits OK with being in it? Ask them first.');
  if (style !== 'personal') checks.push('- Anyone who wouldn\'t want to be in it? Their call.');
  if (style === 'event') {
    if (facts.priceUp) checks.push(`- It says "Price goes up ${W.monthDay(facts.priceUp)}": post it before then, or make it again after.`);
    if (facts.cap) checks.push(`- It says ${facts.cap} spots: still true if it hasn't sold out.`);
    checks.push(`- Dates and prices come from data/events/${facts.slug}.json. If the race changed, fix that file first.`);
  }
  if (extra.screen) checks.push(`- Water and tide are NOAA readings for when the first clip was filmed: ${extra.screen}.`);
  checks.push('- Music: add it in Instagram. The reel has the clips\' own sound only.', '', 'Words on screen:');
  for (const t of onScreen) checks.push('  ' + t);
  checks.push('', 'Clips used:');
  for (const s of [...plan.shots, ...(plan.card ? [plan.card] : [])]) checks.push(`  ${s.name} from ${s.start.toFixed(1)} s${s.kind === 'card' ? ' (behind the closing card)' : s.kind !== 'normal' ? ' (slow motion)' : ''}`);
  if (plan.unused.length) checks.push('', 'Not used (others were sharper or steadier):', ...plan.unused.map((u) => '  ' + u));
  if (rejected.length) checks.push('', 'Skipped:', ...rejected.map((r) => '  ' + r));
  if (check.soft.length) checks.push('', 'Notes from the automatic check:', ...check.soft.map((r) => '  ' + r));
  const capText = W.caption(style, note, facts, { water: extra.caption });

  fs.mkdirSync(outDir, { recursive: true });
  const base = path.basename(outDir);
  fs.copyFileSync(reel, path.join(outDir, `${base}.mp4`));
  fs.copyFileSync(path.join(dir, 'cover.jpg'), path.join(outDir, `${base} cover.jpg`));
  fs.writeFileSync(path.join(outDir, 'caption.txt'), capText.replace(/\n/g, '\r\n'));
  fs.writeFileSync(path.join(outDir, 'check before posting.txt'), checks.join('\r\n') + '\r\n');
  // tidy: keep the plan and the reel in the work folder, drop the big copies
  for (const f of fs.readdirSync(dir)) if (/^(clip|shot)\d+/.test(f) || f === 'sound.wav') fs.rmSync(path.join(dir, f), { force: true });
  return { outDir, plan, words, check, rejected };
}

// ---------- the watcher
const STATE = path.join(SET.work, 'state.json');
const loadState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { return { folders: {}, notices: {} }; } };
const saveState = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 1));
function signature(folder) {
  const es = fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile() && !SKIP.test(e.name));
  return es.map((e) => { const s = fs.statSync(path.join(folder, e.name)); return `${e.name}:${s.size}:${Math.round(s.mtimeMs)}`; }).sort().join('|');
}
function problemFile(name) { return path.join(SET.drive, SET.ready, `PROBLEM - ${safeName(name)}.txt`); }
function tell(name, msg) {
  try { fs.writeFileSync(problemFile(name), `The reel maker couldn't make a reel from "${name}".\r\n\r\n${msg.replace(/\n/g, '\r\n')}\r\n\r\nFix it in the folder (add or swap clips, or rename the folder) and I'll try again on my own. This note goes away when it works.\r\n`); } catch (e) { /* Drive gone */ }
}

async function scan(state, { now = false } = {}) {
  if (!fs.existsSync(SET.drive)) {
    if (!state.driveMissing) log(`Can't see ${SET.drive}. Is Google Drive for desktop running and signed in? I'll keep checking.`);
    state.driveMissing = true; return;
  }
  if (state.driveMissing) log('Google Drive is back.');
  state.driveMissing = false;
  fs.mkdirSync(path.join(SET.drive, SET.ready), { recursive: true });
  // a folder that was renamed or removed: forget it, and take its problem note away
  for (const [p, st] of Object.entries(state.folders)) {
    if (fs.existsSync(p)) continue;
    if (st.status === 'problem') fs.rmSync(problemFile(path.basename(p)), { force: true });
    delete state.folders[p];
  }
  for (const [typeFolder, style] of Object.entries(SET.types)) {
    const top = path.join(SET.drive, typeFolder);
    if (!fs.existsSync(top)) { fs.mkdirSync(top, { recursive: true }); continue; }
    for (const e of fs.readdirSync(top, { withFileTypes: true })) {
      const p = path.join(top, e.name);
      if (e.isFile() && VIDEO.test(e.name)) { // a clip dropped straight into the type folder
        const k = 'loose:' + p;
        if (!state.notices[k]) { state.notices[k] = 1; log(`${typeFolder}/${e.name} is loose: put clips in a folder of their own inside "${typeFolder}", one folder per reel.`); mirrorLog(); }
        continue;
      }
      if (!e.isDirectory() || SKIP.test(e.name)) continue;
      let sig; try { sig = signature(p); } catch (err) { continue; }
      if (!/\.(mp4|mov|m4v|3gp|mkv|avi|mts|m2ts|webm):/i.test(sig)) continue; // no clips yet
      const st = state.folders[p] || (state.folders[p] = {});
      if (st.doneSig === sig) continue;
      if (st.seenSig !== sig) { st.seenSig = sig; st.seenAt = Date.now(); if (!now) { log(`New or changed: ${typeFolder}/${e.name}. Waiting ${SET.settleSeconds / 60} min for it to finish syncing.`); continue; } }
      if (!now && Date.now() - st.seenAt < SET.settleSeconds * 1000) continue;
      log(`Making a reel: ${typeFolder}/${e.name}`);
      try {
        const r = await makeReel(p, style, path.join(SET.drive, SET.ready));
        st.doneSig = sig; st.status = 'done'; st.out = r.outDir; st.at = Date.now();
        fs.rmSync(problemFile(e.name), { force: true });
        log(`Done: ${path.relative(SET.drive, r.outDir)} (${r.plan.T.toFixed(1)} s)`);
      } catch (err) {
        const msg = err instanceof Problem ? err.message : `Something went wrong on the computer: ${err.message}\nI'll try once more; if it happens again, ask Claude to look at ${LOG}.`;
        st.tries = (st.tries || 0) + 1;
        if (err instanceof Problem || st.tries >= 2) { st.doneSig = sig; st.status = 'problem'; }
        log(`Problem with ${typeFolder}/${e.name}: ${msg.split('\n')[0]}`);
        if (!(err instanceof Problem)) log(String(err.stack || err).split('\n').slice(0, 4).join(' | '));
        tell(e.name, msg);
      }
      saveState(state); mirrorLog();
    }
  }
  saveState(state);
}

async function main() {
  fs.mkdirSync(path.join(SET.work, 'work'), { recursive: true });
  const folder = val('--folder');
  if (folder) { // one folder, now (for testing)
    const type = path.basename(path.dirname(folder)), style = val('--style') || SET.types[type];
    if (!style) throw new Error('say --style event|team|seals|personal');
    const outRoot = val('--out') || path.join(SET.drive, SET.ready);
    log(`Making a reel (${style}): ${folder}`);
    try { const r = await makeReel(path.resolve(folder), style, outRoot); log(`Done: ${r.outDir}`); } catch (e) { log((e instanceof Problem ? 'Problem: ' : 'Error: ') + (e.stack || e.message)); process.exitCode = 1; }
    return;
  }
  // only one copy at a time
  const lock = path.join(SET.work, 'running.lock');
  try { const pid = +fs.readFileSync(lock, 'utf8'); if (pid && pid !== process.pid) { try { process.kill(pid, 0); console.log('The reel maker is already running in another window.'); return; } catch (e) { /* stale */ } } } catch (e) { /* none */ }
  fs.writeFileSync(lock, String(process.pid));
  const unlock = () => { try { fs.rmSync(lock, { force: true }); } catch (e) { /* gone */ } };
  process.on('exit', unlock); process.on('SIGINT', () => { log('Stopped.'); process.exit(0); });
  const state = loadState();
  log(`Reel maker started on ${os.hostname()}. Watching ${SET.drive}. Drop clips in a folder inside ${Object.keys(SET.types).join(', ')}.`);
  mirrorLog();
  const once = flag('--once'), now = flag('--now');
  do {
    try { await scan(state, { now }); } catch (e) { log('Scan error: ' + e.message); }
    if (once) break;
    await new Promise((r) => setTimeout(r, SET.checkEverySeconds * 1000));
  } while (true); // eslint-disable-line no-constant-condition
}

main().catch((e) => { log('Stopped with an error: ' + (e.stack || e.message)); process.exitCode = 1; });
