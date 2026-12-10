#!/usr/bin/env node
// Downloads a small basemap (roads, paths, water, beach, woods, buildings) for an event's printed and crew maps.
// Source: OpenStreetMap, through the free Overpass API. Mapbox's terms don't allow its map on paper, so
// everything we print is drawn from this instead. The credit "© OpenStreetMap contributors" must stay on it.
// The file is committed, so the normal build never needs the internet. Run it again when roads change.
//
//   npm run basemap -- resolution-run
'use strict';
const fs = require('fs');
const path = require('path');
const { eventBounds, closeCoast, clipLine } = require('./lib/map-area');
const { simplifyIdx } = require('./lib/geo');

const ROOT = path.resolve(__dirname, '..');
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const MARGIN_M = 900;
const r5 = (n) => Math.round(n * 1e5) / 1e5;

// OpenStreetMap tags -> the few kinds the paper map draws
const ROAD = { motorway: 'highway', trunk: 'highway', primary: 'highway', trunk_link: 'major', primary_link: 'major', secondary: 'major', tertiary: 'major', tertiary_link: 'major',
  residential: 'street', unclassified: 'street', living_street: 'street', service: 'service', track: 'track', path: 'path', footway: 'path', cycleway: 'path', bridleway: 'path', pedestrian: 'path', steps: 'path' };
function kindOf(t) {
  if (t.natural === 'water' || t.waterway === 'riverbank') return ['area', 'water'];
  if (t.natural === 'beach' || t.natural === 'sand') return ['area', 'sand'];
  if (t.natural === 'wetland') return ['area', 'wetland'];
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') return ['area', 'wood'];
  if (t.boundary === 'protected_area' || t.leisure === 'park' || t.leisure === 'nature_reserve') return ['area', 'park'];
  if (t.amenity === 'parking') return ['area', 'parking'];
  if (t.building) return ['area', 'building'];
  if (t.man_made === 'pier' || t.man_made === 'breakwater' || t.man_made === 'groyne') return ['line', 'pier'];
  if (t.waterway) return ['line', 'stream'];
  if (ROAD[t.highway] && t.area !== 'yes') return ['line', ROAD[t.highway]];
  return null;
}
// "Southeast Marine Science Drive" -> "SE Marine Science Dr", as on the street signs
const shortName = (n) => n.replace(/^Southeast\b/, 'SE').replace(/^Southwest\b/, 'SW').replace(/^Northeast\b/, 'NE').replace(/^Northwest\b/, 'NW').replace(/^South\b/, 'S').replace(/^North\b/, 'N')
  .replace(/\bStreet\b/, 'St').replace(/\bDrive\b/, 'Dr').replace(/\bRoad\b/, 'Rd').replace(/\bAvenue\b/, 'Ave').replace(/\bBoulevard\b/, 'Blvd').replace(/\bCourt\b/, 'Ct').replace(/\bPlace\b/, 'Pl').replace(/\bLane\b/, 'Ln');

async function overpass(query) {
  let last;
  for (const url of SERVERS) for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'User-Agent': 'course-map-builder' }, signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { last = e; console.warn(`    ${new URL(url).host}: ${e.message.slice(0, 80)}, trying again`); await new Promise((r) => setTimeout(r, 12000)); }
  }
  throw new Error(`OpenStreetMap download failed: ${last.message}`);
}

(async () => {
  const slug = process.argv[2];
  if (!/^[a-z0-9-]+$/.test(slug || '')) { console.error('Usage: npm run basemap -- <event slug>'); process.exit(1); }
  const b = eventBounds(ROOT, slug, MARGIN_M); // [west, south, east, north]
  // the paper maps are about 5 wide by 4 high: widen a tall, narrow area (or the other way round) so the map fills the page
  const k = Math.cos((b[1] + b[3]) / 2 * Math.PI / 180), w = (b[2] - b[0]) * k, h = b[3] - b[1];
  const addW = Math.max(0, h * 1.45 - w) / 2 / k, addH = Math.max(0, w * 0.75 - h) / 2;
  b[0] -= addW; b[2] += addW; b[1] -= addH; b[3] += addH;
  const box = `(${b[1].toFixed(5)},${b[0].toFixed(5)},${b[3].toFixed(5)},${b[2].toFixed(5)})`;
  console.log(`  ${slug}: downloading OpenStreetMap for ${box}`);
  const ways = ['highway', 'natural', 'building', 'man_made', 'waterway', 'leisure', 'landuse'].map((k) => `way["${k}"]${box};`).join('');
  const osm = await overpass(`[out:json][timeout:100];(${ways}way["amenity"="parking"]${box};relation["natural"~"water|wood|beach|wetland"]${box};);out geom;`);

  const areas = [], lines = [], coast = [];
  const simplify = (g, tol) => simplifyIdx(g.map((p) => ({ lng: p.lon, lat: p.lat })), tol).map((i) => [r5(g[i].lon), r5(g[i].lat)]);
  for (const e of osm.elements) {
    const t = e.tags || {};
    if (t.natural === 'coastline') { coast.push(e.geometry.map((p) => [p.lon, p.lat])); continue; }
    const k = kindOf(t); if (!k) continue;
    const name = t.name ? shortName(t.name) : undefined;
    if (e.type === 'relation') {
      const rings = e.members.filter((m) => m.geometry && m.geometry.length > 3).map((m) => simplify(m.geometry, 3));
      if (rings.length) areas.push({ k: k[1], rings });
      continue;
    }
    if (!e.geometry || e.geometry.length < 2) continue;
    const pts = simplify(e.geometry, k[1] === 'building' ? 1 : 2);
    if (k[0] === 'area') { if (pts.length > 3) areas.push({ k: k[1], rings: [pts], ...(name && k[1] !== 'building' ? { name } : {}) }); }
    else for (const part of clipLine(pts, b)) lines.push({ k: k[1], pts: part.map((p) => [r5(p[0]), r5(p[1])]), ...(name ? { name } : {}), ...(t.bridge && t.bridge !== 'no' ? { bridge: 1 } : {}) });
  }
  const sea = closeCoast(coast, b).map((ring) => ring.map((p) => [r5(p[0]), r5(p[1])]));
  const out = { event: slug, source: 'OpenStreetMap contributors (ODbL), openstreetmap.org/copyright', generated: new Date().toISOString().slice(0, 10), bounds: b.map(r5), sea, areas, lines };
  const file = path.join(ROOT, 'data', 'basemaps', `${slug}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out) + '\n');
  console.log(`  saved data/basemaps/${slug}.json: ${lines.length} lines, ${areas.length} areas, ${sea.length} sea shape(s), ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
})().catch((e) => { console.error(`  ERROR ${e.message}`); process.exit(1); });
