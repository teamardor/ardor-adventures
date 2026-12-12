// Words for a reel: reads the note, finds the event, and pulls true facts (dates, prices, run times) from the
// site's own data files, so nothing on screen or in the caption is made up.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const WORDS = require('../words.json');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ymd = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d, 12); };
const longDate = (d) => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
const monthDay = (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
const pacific = (date) => {
  const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).forEach((x) => { p[x.type] = x.value; });
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute };
};
const today = () => { const p = pacific(new Date()); return new Date(p.y, p.m - 1, p.d, 12); };
const hm = (h, m) => `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
const time24 = (s) => { const [h, m] = s.split(':').map(Number); return m ? hm(h, m) : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`; };

// ---------- the note: optional "Key: value" lines, the rest is free text
const KEYS = { title: 'title', words: 'words', event: 'event', place: 'place', landscape: 'landscape', caption: 'caption', open: 'open', 'open with': 'open', turn: 'turn', length: 'length' };
function readNote(text) {
  const fields = {}, free = [];
  for (const raw of String(text || '').replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const m = /^([A-Za-z ]{3,12}):\s*(.*)$/.exec(line);
    const k = m && KEYS[m[1].toLowerCase().trim()];
    if (k) (fields[k] = fields[k] || []).push(m[2].trim()); else free.push(line);
  }
  for (const k in fields) if (k !== 'turn') fields[k] = fields[k].join(' ');
  return { fields, text: free.join(' ').replace(/\s+/g, ' ').trim() };
}

// Clips showing children are handled by hand, never automatically.
function mentionsKids(s) {
  const t = plain(s).replace(/\b(no|without|zero)( any)? (kids?|children|minors?|youth|teens?)\b/g, '');
  return /\b(kids?|child|children|minors?|youth|teens?|teenagers?|students?|under 18|boys?|girls?|son|daughter|baby|toddler)\b/.test(t);
}

// ---------- events
function events() {
  const dir = path.join(ROOT, 'data/events');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}
// Which event a reel is for: the folder name or the note must name it (slug, name or short name).
// A full name wins; otherwise enough of the name's own words ("el nino", "shamrock"), the sooner race on a tie.
const GENERIC = new Set(['run', 'race', 'the', 'newport', 'endurance', 'and', 'of', 'de', 'los', 'half', '5k', 'wilder']);
function findEvent(text) {
  const t = ' ' + plain(text) + ' ', words = new Set(plain(text).split(' '));
  let best = null, top = 0;
  for (const ev of events()) {
    let s = 0;
    for (const n of [ev.shortName, ev.name, ev.slug.replace(/-/g, ' ')]) { const p = plain(n); if (p.length >= 5 && t.includes(' ' + p + ' ')) s = Math.max(s, 100 + p.length); }
    if (!s) {
      const own = [...new Set(plain(ev.name).split(' ').filter((w) => !GENERIC.has(w)))];
      const hit = own.filter((w) => words.has(w));
      if (own.length && hit.length >= Math.ceil(own.length / 2) && hit.some((w) => w.length >= 4)) s = hit.length * 10 + hit.join('').length;
    }
    const soon = (() => { const ys = Object.values(ev.years || {}).map((y) => y.date).filter(Boolean).sort(); return ys.length ? ymd(ys[ys.length - 1]) : new Date(0); })();
    if (s && (s > top || (s === top && best && Math.abs(soon - today()) < Math.abs(best._soon - today())))) { best = ev; top = s; best._soon = soon; }
  }
  return best;
}

function themeOf(ev) {
  const themes = require(path.join(ROOT, 'data/themes.json'));
  const th = themes[ev.theme && ev.theme.preset] || {};
  return { primary: th.primary || '#003366', dark: th.secondary || '#001a33', accent: th.button || th.accent || '#F8B400', motif: th.motif || '' };
}

function eventFacts(ev, now = today()) {
  const year = Object.keys(ev.years || {}).sort().filter((y) => ev.years[y].date).pop();
  const yr = year ? ev.years[year] : {};
  const f = { slug: ev.slug, name: ev.name, short: ev.shortName || ev.name, tagline: ev.tagline || '', theme: themeOf(ev), city: (ev.location && ev.location.city) || '', where: (ev.location && ev.location.name) || '' };
  if (!yr.date) return f;
  const date = ymd(yr.date); f.date = date; f.dateLong = longDate(date); f.past = date < now;
  const reg = yr.registration || {};
  f.cap = reg.cap || null; f.regUrl = reg.url || '';
  const open = !f.past && !(reg.closes && new Date(reg.closes) < new Date()) && !(reg.opens && new Date(reg.opens) > new Date()) && !ev.comingSoon;
  f.open = open;
  if (open) {
    // price now, and when it next goes up (only if every race changes on the same day)
    const races = (yr.races || []).map((r) => (Array.isArray(r.tiers) && r.tiers.length ? r : r.price ? { tiers: [{ until: yr.date, price: r.price }] } : null)).filter(Boolean);
    const nexts = new Set(), now$ = [];
    for (const r of races) {
      const i = r.tiers.findIndex((x) => ymd(x.until) >= now);
      if (i < 0) continue;
      now$.push(r.tiers[i].price);
      if (i < r.tiers.length - 1) nexts.add(r.tiers[i].until);
    }
    if (now$.length) f.priceFrom = Math.min(...now$);
    if (nexts.size === 1) { const u = ymd([...nexts][0]); const up = new Date(u); up.setDate(up.getDate() + 1); f.priceUntil = u; f.priceUp = up; }
    if (reg.closes) f.closes = new Date(reg.closes);
  }
  f.words = WORDS.events[ev.slug] || null;
  return f;
}

// ---------- Team Ardor and Rogue Seals, from data/community.json
function community() { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/community.json'), 'utf8')); }
function inSeason(season, d) {
  const s = plain(season), m = d.getMonth(), day = d.getDate();
  const winter = m >= 10 || m <= 1 || (m === 2 && day <= 15);
  if (/^november/.test(s)) return winter;
  if (/^mid march/.test(s)) return !winter;
  return !/big surf|tide/.test(s);
}
function teamFacts(text, now = today()) {
  const team = community().teamArdor, t = plain(text);
  const run = team.runs.find((r) => t.includes(plain(r.day)) || t.includes(plain(r.name)));
  const f = { runs: team.runs.length, promises: (team.promises || []).map((p) => p.title) };
  if (run) {
    const spot = run.spots.find((s) => inSeason(s.season || '', now)) || run.spots[0];
    f.run = { day: run.day, name: run.name, time: time24(run.time), spot: spot.name, distance: run.distance };
  }
  return f;
}
function sealsFacts() { const s = community().rogueSeals; return { when: s.when, where: s.where }; }

// ---------- on-screen beats
const fill = (s, f) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k === 'date' && f.dateLong ? f.dateLong : f[k] != null ? f[k] : m));
const toLines = (beats, f, upper) => beats.map((b) => b.map((l) => {
  const accent = l.startsWith('*'); let text = fill(accent ? l.slice(1) : l, f || {});
  if (upper) text = text.toUpperCase();
  return { text, accent };
})).filter((b) => b.every((l) => !/\{\w+\}/.test(l.text)));

// Free text from the note becomes the words: first part on the first shot, then the rest a line or two at a time.
function beatsFromText(text, upper) {
  const first = text.split(/(?<=[.!?])\s+/)[0];
  const parts = first.split(/\s*[,;:–—]\s*|\s+-\s+/).map((s) => s.replace(/[.!?]+$/, '').trim()).filter(Boolean);
  if (!parts.length) return [];
  // balanced line breaks, about 24 characters a line at most; never drop a word
  const wrap = (str) => { const n = Math.ceil(str.length / 24), width = Math.ceil(str.length / n) + 3, out = []; let line = ''; for (const w of str.split(' ')) { if (line && (line + ' ' + w).length > width) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; } if (line) out.push(line); return out; };
  const head = wrap(parts[0]), beats = [];
  const per = Math.ceil(head.length / Math.ceil(head.length / 3));
  for (let i = 0; i < head.length; i += per) beats.push(head.slice(i, i + per));
  let cur = [];
  for (const part of parts.slice(1)) { const ls = wrap(part); if (cur.length && cur.length + ls.length > 2) { beats.push(cur); cur = []; } cur.push(...ls); }
  if (cur.length) beats.push(cur);
  return beats.slice(0, 4).map((b, i) => b.map((s, j) => ({ text: upper ? s.toUpperCase() : s, accent: i > 0 && j === b.length - 1 })));
}
function beatsFromWords(words, upper) { // "LINE / LINE | NEXT BEAT"
  return words.split('|').map((b) => b.split('/').map((s) => s.trim()).filter(Boolean).map((s) => { const a = s.startsWith('*'); s = a ? s.slice(1).trim() : s; return { text: upper ? s.toUpperCase() : s, accent: a }; })).filter((b) => b.length);
}

function beatsFor(style, note, facts) {
  const upper = style !== 'personal';
  if (note.fields.words) return beatsFromWords(note.fields.words, upper);
  if (style === 'event') {
    const w = facts.words, all = plain(note.text + ' ' + (note.fields.title || ''));
    const mood = w && (w.moods || []).find((m) => new RegExp(m.match).test(all));
    return toLines(mood ? mood.beats : w ? w.beats : WORDS.eventDefault.beats, facts, true);
  }
  const text = note.fields.title || note.text;
  if (text) return beatsFromText(text, upper);
  return toLines(WORDS[style].beats, facts, upper);
}

// Small line above the words: day, time and place the hook clip was filmed (place only when it's really there).
function eyebrow(clips, notePlace, home) {
  const dated = clips.filter((c) => c.info.filmed);
  let place = notePlace || '';
  if (!place) {
    const g = clips.map((c) => c.info.gps).find(Boolean);
    if (g && home) { const mi = Math.hypot((g.lat - home.lat) * 69, (g.lng - home.lng) * 49.6); if (mi <= home.radiusMiles) place = home.name; }
  }
  let when = '';
  if (dated.length) {
    const ps = dated.map((c) => (c.info.filmed.local ? (() => { const d = c.info.filmed.date; return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), min: d.getMinutes() }; })() : pacific(c.info.filmed.date)));
    const sameDay = ps.every((p) => p.y === ps[0].y && p.m === ps[0].m && p.d === ps[0].d);
    if (sameDay) {
      when = `${MONTHS[ps[0].m - 1].slice(0, 3).toUpperCase()} ${ps[0].d}`;
      const mins = ps.map((p) => p.h * 60 + p.min);
      if (Math.max(...mins) - Math.min(...mins) <= 20) when += ' · ' + hm(ps[0].h, ps[0].min);
    }
  }
  return [when, place.toUpperCase()].filter(Boolean).join(' · ');
}

// ---------- caption draft and the "check before posting" list
function sentence(s) { s = String(s || '').trim(); if (!s) return ''; s = s[0].toUpperCase() + s.slice(1); return /[.!?]$/.test(s) ? s : s + '.'; }
function caption(style, note, facts, extra = {}) {
  const lines = [], tags = style === 'event' ? ((facts.words && facts.words.hashtags) || WORDS.eventDefault.hashtags) : WORDS[style].hashtags;
  const own = note.fields.caption || note.text;
  if (style === 'event') {
    lines.push(sentence(own) || facts.tagline);
    lines.push('');
    if (facts.dateLong) lines.push(`${facts.name}: ${facts.dateLong}, ${facts.where ? facts.where + ', ' : ''}${facts.city}.`);
    if (facts.open) {
      const bits = [];
      if (facts.priceFrom) bits.push(`$${facts.priceFrom} through ${monthDay(facts.priceUntil || facts.closes || facts.date)}`);
      if (facts.cap) bits.push(`${facts.cap} spots`);
      lines.push((bits.length ? bits.join(', ') + '. ' : '') + 'Register at the link in our bio.');
    }
  } else if (style === 'team') {
    lines.push(sentence(own) || 'Another one in the books.');
    lines.push('');
    lines.push(`Team Ardor runs together ${facts.runs === 5 ? 'five' : facts.runs} times a week in Newport. ${facts.promises.slice(0, 3).join('. ')}.`);
    if (facts.run) lines.push(`${facts.run.name}: ${facts.run.day}s at ${facts.run.time}, ${facts.run.spot}. Just show up.`);
  } else if (style === 'seals') {
    lines.push(sentence(own) || 'Sunday plunge.');
    lines.push('');
    if (extra.water) lines.push(`Water: ${extra.water}.`);
    lines.push(`Rogue Seals plunge ${facts.when.replace(/^Every/, 'every').replace(', ', ' at ')}, ${facts.where}. Come in, or just come cheer.`);
  } else lines.push(sentence(own));
  if (tags) lines.push('', tags);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

module.exports = { readNote, mentionsKids, findEvent, eventFacts, teamFacts, sealsFacts, beatsFor, eyebrow, caption, plain, longDate, monthDay, today, pacific, hm, ROOT };
