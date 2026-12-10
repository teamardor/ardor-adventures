// The area around an event's courses, and small clipping helpers (used by the basemap and the big-screen flyover).
'use strict';
const fs = require('fs');
const path = require('path');

const M_PER_DEG = 111320;

// Every measured route and every point with its own position, in the event's newest year -> [west, south, east, north]
function eventBounds(root, slug, marginM = 0) {
  const dir = path.join(root, 'data', 'courses', slug);
  const b = [180, 90, -180, -90];
  const add = (lng, lat) => { b[0] = Math.min(b[0], lng); b[1] = Math.min(b[1], lat); b[2] = Math.max(b[2], lng); b[3] = Math.max(b[3], lat); };
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).coords.forEach((c) => add(c[0], c[1]));
  const ev = JSON.parse(fs.readFileSync(path.join(root, 'data', 'events', `${slug}.json`), 'utf8'));
  const y = ev.years[Object.keys(ev.years).sort().pop()] || {};
  for (const r of y.races || []) for (const p of [...(r.course?.points || []), ...(r.course?.planB?.points || [])]) if (p.lng != null) add(p.lng, p.lat);
  for (const s of y.crew?.stations || []) for (const at of [s.at, s.atB]) if (at?.lng != null) add(at.lng, at.lat);
  if (b[0] > b[2]) throw new Error(`${slug}: no measured courses yet (run npm run courses -- ${slug})`);
  const dLat = marginM / M_PER_DEG, dLng = dLat / Math.cos((b[1] + b[3]) / 2 * Math.PI / 180);
  return [b[0] - dLng, b[1] - dLat, b[2] + dLng, b[3] + dLat];
}

// Cut a line to a box; a line that leaves and comes back becomes several
function clipLine(pts, b) {
  const out = []; let cur = null;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0 - b[0]], [dx, b[2] - x0], [-dy, y0 - b[1]], [dy, b[3] - y0]]) {
      if (p === 0) { if (q < 0) ok = false; } else { const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); }
    }
    if (!ok || t0 > t1) { cur = null; continue; }
    const a = [x0 + t0 * dx, y0 + t0 * dy], c = [x0 + t1 * dx, y0 + t1 * dy];
    if (cur && t0 === 0) cur.push(c); else { cur = [a, c]; out.push(cur); }
    if (t1 < 1) cur = null;
  }
  return out;
}

// OpenStreetMap draws the coast as lines with the sea on their right-hand side. Join them, cut them to the box, and
// close each one around the box's edge to get sea shapes. (A closed ring is an island and is left out.)
function closeCoast(ways, b) {
  const key = (p) => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const chains = ways.map((w) => w.slice());
  for (let joined = true; joined;) {
    joined = false;
    for (let i = 0; i < chains.length && !joined; i++) for (let j = 0; j < chains.length; j++) {
      if (i !== j && key(chains[i][chains[i].length - 1]) === key(chains[j][0])) { chains[i].push(...chains[j].slice(1)); chains.splice(j, 1); joined = true; break; }
    }
  }
  const parts = chains.filter((c) => key(c[0]) !== key(c[c.length - 1])).flatMap((c) => clipLine(c, b));
  if (!parts.length) return [];
  // position along the box's edge, clockwise from the north-west corner (0 to 4)
  const w = b[2] - b[0], h = b[3] - b[1];
  const corners = [[b[0], b[3]], [b[2], b[3]], [b[2], b[1]], [b[0], b[1]]];
  const edge = (p) => {
    const d = [Math.abs(p[1] - b[3]) / h, Math.abs(p[0] - b[2]) / w, Math.abs(p[1] - b[1]) / h, Math.abs(p[0] - b[0]) / w], e = d.indexOf(Math.min(...d));
    return e + [(p[0] - b[0]) / w, (b[3] - p[1]) / h, (b[2] - p[0]) / w, (p[1] - b[1]) / h][e];
  };
  const left = parts.map((p) => ({ p, in: edge(p[0]), out: edge(p[p.length - 1]) }));
  const rings = [];
  while (left.length) {
    const first = left.shift(); let cur = first; const ring = first.p.slice();
    for (;;) { // the sea is on the right, so walk the edge clockwise from where the line leaves the box
      const gap = (x) => ((x - cur.out) % 4 + 4) % 4 || 4;
      const next = [first, ...left].sort((a, c) => gap(a.in) - gap(c.in))[0];
      const end = gap(next.in);
      for (let k = Math.floor(cur.out) + 1; k - cur.out < end; k++) ring.push(corners[k % 4]);
      if (next === first) break;
      ring.push(...next.p); left.splice(left.indexOf(next), 1); cur = next;
    }
    rings.push(ring);
  }
  return rings;
}

module.exports = { eventBounds, clipLine, closeCoast, M_PER_DEG };
