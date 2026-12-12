// Water temperature and tide at the time a clip was filmed, from NOAA (South Beach, Yaquina Bay).
// Free, no key. If NOAA doesn't answer, the reel simply goes without it.
'use strict';
const { pacific, hm } = require('./words');

const two = (n) => String(n).padStart(2, '0');
async function get(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 10000);
  try { const r = await fetch(url, { signal: c.signal }); return r.ok ? await r.json() : null; } catch (e) { return null; } finally { clearTimeout(t); }
}

async function sea(date, cfg) {
  if (!date) return null;
  const p = pacific(date), day = `${p.y}${two(p.m)}${two(p.d)}`, at = p.h * 60 + p.min;
  const base = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?application=reel-maker&station=${cfg.station}&time_zone=lst_ldt&units=english&format=json`;
  const [w, tide] = await Promise.all([
    get(`${base}&product=water_temperature&begin_date=${encodeURIComponent(`${day} ${two(Math.max(0, p.h - 1))}:00`)}&end_date=${encodeURIComponent(`${day} ${two(Math.min(23, p.h + 1))}:59`)}`),
    get(`${base}&product=predictions&datum=MLLW&interval=hilo&begin_date=${day}&range=24`),
  ]);
  const mins = (t) => +t.slice(11, 13) * 60 + +t.slice(14, 16);
  let water = null;
  const rows = ((w && w.data) || []).filter((r) => r.v !== '' && !isNaN(+r.v));
  if (rows.length) water = Math.round(+rows.reduce((a, r) => (Math.abs(mins(r.t) - at) < Math.abs(mins(a.t) - at) ? r : a)).v);
  let tideText = '';
  const tides = (tide && tide.predictions) || [];
  const next = tides.find((x) => mins(x.t) > at);
  if (next) { const h = +next.t.slice(11, 13), m = +next.t.slice(14, 16); tideText = next.type === 'H' ? `tide rising, high at ${hm(h, m)}` : `tide falling, low at ${hm(h, m)}`; }
  if (water == null && !tideText) return null;
  const screen = [water != null ? `${cfg.label} water ${water}°F` : '', tideText].filter(Boolean).join(' · ');
  return { water, tide: tideText, screen, caption: water != null ? `${water}°F in ${cfg.label}` : '' };
}

module.exports = { sea };
