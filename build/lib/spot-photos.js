// Photos of spots on the course: the turnaround cone, an aid station, where a marshal stands.
// A photo is added once, to one point in one race (course editor). Every other race and plan with the same kind of point
// in the same place shows it too, and so does the crew card of whoever stands there. No photos of minors' faces.
'use strict';
const fs = require('fs');
const path = require('path');
const { haversine } = require('./geo');
const { pointAt } = require('./paper-map');

const SAME_SPOT_M = 40;
const WANT_PHOTO = ['start', 'finish', 'turnaround', 'corner', 'aid', 'parking']; // the standard set for every event
const CREW_USES = { aid: ['aid'], marshal: ['turnaround', 'corner'] };            // which map photos suit which crew station

function loadCourse(root, slug, id) {
  const f = path.join(root, 'data', 'courses', slug, `${id}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
// [lng, lat] of a point ({ lng, lat } or { mile } or { at }), on a course when it needs one
function spotOf(p, course) {
  if (p?.lng != null && p.lat != null) return [p.lng, p.lat];
  const mi = p?.at === 'finish' ? course?.distanceMi : p?.at === 'start' ? 0 : p?.mile;
  return course && mi != null ? pointAt(course.coords, mi) : null;
}

// Every point of a year's races and Plan B routes: [{ race, pt, ll }]
function allSpots(root, slug, y) {
  return (y.races || []).filter((r) => r.course).flatMap((r) => [[r.id, r.name, r.course.points], [`${r.id}-planb`, `${r.name} (Plan B)`, r.course.planB?.points]])
    .filter(([, , points]) => points?.length)
    .flatMap(([id, race, points]) => { const c = loadCourse(root, slug, id); return points.map((pt) => ({ id, race, pt, ll: spotOf(pt, c) })); });
}
// The nearest photo of the same kind of spot, within 40 meters
function photoNear(spots, types, ll) {
  const hit = ll && spots.filter((s) => s.ll && s.pt.photo && types.includes(s.pt.type)).map((s) => ({ ...s, m: haversine(s.ll, ll) })).filter((s) => s.m <= SAME_SPOT_M).sort((a, b) => a.m - b.m)[0];
  return hit ? { photo: hit.pt.photo, photoAlt: hit.pt.photoAlt || null, from: hit.race } : null;
}
// Give every point without its own photo the one from the same spot in another race
function sharePhotos(root, slug, y) {
  const spots = allSpots(root, slug, y), found = spots.filter((s) => !s.pt.photo).map((s) => [s.pt, photoNear(spots, [s.pt.type], s.ll)]);
  for (const [pt, hit] of found) if (hit) { pt.photo = hit.photo; if (hit.photoAlt) pt.photoAlt = hit.photoAlt; }
}

// Where a crew station is. Plan B uses its own position when it has one ("atB"); null = waits for the Plan B route.
function stationSpot(root, slug, st, plan) {
  const B = plan === 'B', at = B && st.atB !== undefined ? st.atB : st.at;
  if (at?.lng != null) return { ll: [at.lng, at.lat], waiting: false };
  if (at?.race) { const c = loadCourse(root, slug, B ? `${at.race}-planb` : at.race); return { ll: c ? spotOf(at, c) : null, waiting: !c }; }
  return { ll: null, waiting: B && st.atB === null };
}
// A station's photo: its own for this plan, Plan A's when it stands in the same place, or the runner map's photo of the spot
function stationPhoto(root, slug, st, plan, spots) {
  const ll = stationSpot(root, slug, st, plan).ll, B = plan === 'B';
  if (B && st.photoB) return { photo: st.photoB, own: true };
  if (!B && st.photo) return { photo: st.photo, own: true };
  if (B && st.photo) { const a = stationSpot(root, slug, st, 'A').ll; if (a && ll && haversine(a, ll) <= SAME_SPOT_M) return { photo: st.photo, from: 'Plan A' }; }
  const types = /parking/i.test(st.role || '') ? ['parking'] : CREW_USES[st.type];
  return types ? photoNear(spots, types, ll) : null;
}

module.exports = { WANT_PHOTO, allSpots, photoNear, sharePhotos, spotOf, stationSpot, stationPhoto };
