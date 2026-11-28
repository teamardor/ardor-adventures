#!/usr/bin/env node
// Convert legacy [{lat,lng},...] route JSON into GPX + GeoJSON.
//   node build/migrate/coords-to-routes.js <in.json> <outBase> "<Route name>"
// Writes <outBase>.gpx and <outBase>.geojson (GeoJSON is what Mapbox maps will use).
'use strict';
const fs = require('fs');
const path = require('path');
const [inFile, outBase, name = 'Route'] = process.argv.slice(2);
if (!inFile || !outBase) { console.error('usage: coords-to-routes.js <in.json> <outBase> "<name>"'); process.exit(1); }

const pts = JSON.parse(fs.readFileSync(inFile, 'utf8')).map((p) => [Number(p.lng), Number(p.lat)]);
if (!pts.length || pts.some(([x, y]) => !isFinite(x) || !isFinite(y))) throw new Error(`${inFile}: bad coordinates`);
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

// Distance check (haversine) so a wrong file is easy to spot
const R = 6371000, rad = (d) => (d * Math.PI) / 180;
let meters = 0;
for (let i = 1; i < pts.length; i++) {
  const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
  const a = Math.sin(rad(y2 - y1) / 2) ** 2 + Math.cos(rad(y1)) * Math.cos(rad(y2)) * Math.sin(rad(x2 - x1) / 2) ** 2;
  meters += 2 * R * Math.asin(Math.sqrt(a));
}

fs.mkdirSync(path.dirname(outBase), { recursive: true });
fs.writeFileSync(`${outBase}.gpx`, `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Ardor Adventures" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>${esc(name)}</name><trkseg>
${pts.map(([x, y]) => `    <trkpt lat="${y}" lon="${x}"/>`).join('\n')}
  </trkseg></trk>
</gpx>
`);
fs.writeFileSync(`${outBase}.geojson`, JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: { name, distanceMiles: +(meters / 1609.344).toFixed(2) }, geometry: { type: 'LineString', coordinates: pts } }],
}));
console.log(`${name}: ${pts.length} points, ${(meters / 1609.344).toFixed(2)} mi -> ${outBase}.gpx/.geojson`);
