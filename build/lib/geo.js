// Small geometry helpers for course maps (no dependencies).
'use strict';
const fs = require('fs');

const R = 6371008.8, RAD = Math.PI / 180, M_PER_MI = 1609.344, FT_PER_M = 3.28084;

function haversine(a, b) {
  const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Read a route as [[lng, lat, eleMeters?], ...] from GPX (trkpt/rtept) or GeoJSON (first LineString)
function readRoute(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\.gpx$/i.test(file)) return gpxPoints(text);
  const g = JSON.parse(text);
  const geoms = g.type === 'FeatureCollection' ? g.features.map((f) => f.geometry) : [g.type === 'Feature' ? g.geometry : g];
  const line = geoms.find((x) => x && (x.type === 'LineString' || x.type === 'MultiLineString'));
  if (!line) throw new Error(`${file}: no LineString found`);
  return line.type === 'LineString' ? line.coordinates : line.coordinates.flat();
}

function gpxPoints(text) {
  const pts = [];
  for (const m of text.matchAll(/<(?:trkpt|rtept)\b([^>]*)>([\s\S]*?)<\/(?:trkpt|rtept)>|<(?:trkpt|rtept)\b([^>]*)\/>/g)) {
    const attrs = m[1] || m[3] || '';
    const lat = Number((attrs.match(/lat="([-\d.]+)"/) || [])[1]);
    const lon = Number((attrs.match(/lon="([-\d.]+)"/) || [])[1]);
    const ele = m[2] && m[2].match(/<ele>([-\d.]+)<\/ele>/);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push(ele ? [lon, lat, Number(ele[1])] : [lon, lat]);
  }
  return pts;
}

function cumulative(pts) {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + haversine(pts[i - 1], pts[i]));
  return d;
}

// Evenly spaced points every `step` metres along the route (keeps the shape, makes distances exact)
function resample(pts, step) {
  const cum = cumulative(pts), total = cum[cum.length - 1];
  const out = [];
  let j = 0;
  for (let s = 0; s <= total + 1e-6; s += step) {
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const span = cum[j + 1] - cum[j] || 1, t = Math.min(1, Math.max(0, (s - cum[j]) / span));
    out.push({ lng: pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t, lat: pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t, m: s });
  }
  const last = pts[pts.length - 1];
  if (total - out[out.length - 1].m > step / 4) out.push({ lng: last[0], lat: last[1], m: total });
  return { points: out, total };
}

// Douglas-Peucker on [x, y] in metres (local projection); returns kept indexes
function simplifyIdx(points, tolerance) {
  const lat0 = points[0].lat * RAD;
  const xy = points.map((p) => [p.lng * RAD * R * Math.cos(lat0), p.lat * RAD * R]);
  const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2));
      const ex = ax + t * dx - xy[i][0], ey = ay + t * dy - xy[i][1], d = ex * ex + ey * ey;
      if (d > max) { max = d; idx = i; }
    }
    if (idx > 0 && Math.sqrt(max) > tolerance) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return [...keep.keys()].filter((i) => keep[i]);
}

// Climb / descent with a small dead band so GPS/DEM noise doesn't inflate the totals
function climb(elevFt, band = 3) {
  let gain = 0, loss = 0, ref = elevFt[0];
  for (const e of elevFt) {
    if (e - ref >= band) { gain += e - ref; ref = e; } else if (ref - e >= band) { loss += ref - e; ref = e; }
  }
  return { gain, loss };
}

module.exports = { haversine, readRoute, gpxPoints, cumulative, resample, simplifyIdx, climb, M_PER_MI, FT_PER_M };
