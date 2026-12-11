// Draws a course map as SVG for paper (and for the crew pages, which must also work with no signal).
// Everything here comes from OpenStreetMap (data/basemaps/<slug>.json), never from Mapbox: see docs/course-maps.md.
'use strict';
const { escapeHtml: esc } = require('./template');
const { clipLine } = require('./map-area');

const RAD = Math.PI / 180, M_PER_DEG = 111320, M_PER_MI = 1609.344;
const SURFACE = { road: ['Paved', '#2563eb'], trail: ['Trail', '#15803d'], gravel: ['Gravel', '#a16207'], sand: ['Sand', '#c98a00'], boardwalk: ['Boardwalk', '#7c3aed'] };
// the same drawings as the interactive map (src/js/course-map.js)
const ICONS = {
  start: '<path d="M6 3v18M6 4h11l-2.5 4L17 12H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  finish: '<path d="M6 3v18M6 4h12v8H6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 4h3v4H6zM12 4h3v4h-3zM9 8h3v4H9zM15 8h3v4h-3z" fill="currentColor"/>',
  aid: '<path d="M7 4h10l-1.5 15a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.6 9h8.8" stroke="currentColor" stroke-width="2"/>',
  turnaround: '<path d="M8 20V9a4 4 0 0 1 8 0v4m-3-3 3 3 3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  restroom: '<text x="12" y="16.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" font-family="Arial">WC</text>',
  plunge: '<path d="M3 15q3-3 6 0t6 0 6 0M3 20q3-3 6 0t6 0 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="6" r="2.5" fill="currentColor"/>',
  parking: '<path d="M9 19V5h4.5a4 4 0 0 1 0 8H9" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  water: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" fill="none" stroke="currentColor" stroke-width="2"/>',
  corner: '<path d="M7 20v-7a3 3 0 0 1 3-3h8m-4-4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  view: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/>',
};
const ICON_COLOR = { start: '#15803d', finish: '#001a33', aid: '#0369a1', water: '#0369a1', plunge: '#0e7490', turnaround: '#b45309', corner: '#b45309' };
const iconSvg = (type, size = 22) => `<svg class="pm-icon" width="${size}" height="${size}" viewBox="0 0 24 24" style="color:${ICON_COLOR[type] || '#003366'}" aria-hidden="true">${ICONS[type] || ICONS.view}</svg>`;

// point on a measured line ([[lng, lat, mile], ...]) at a mile
function pointAt(coords, mi) {
  if (mi <= coords[0][2]) return coords[0].slice(0, 2);
  for (let i = 1; i < coords.length; i++) if (coords[i][2] >= mi) {
    const a = coords[i - 1], b = coords[i], t = (mi - a[2]) / ((b[2] - a[2]) || 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  return coords[coords.length - 1].slice(0, 2);
}

// Miles at which a route passes a spot: [2.1, 10.92]. Passes closer together than `apart` miles count once.
function passes(coords, ll, within = 45, apart = 0.15) {
  const k = Math.cos(ll[1] * RAD), total = coords[coords.length - 1][2], hits = [];
  for (let mi = 0; ; mi = Math.min(total, mi + 0.005)) {
    const p = pointAtFast(coords, mi), d = Math.hypot((p[0] - ll[0]) * k, p[1] - ll[1]) * M_PER_DEG;
    if (d <= within) {
      const last = hits[hits.length - 1];
      if (last && mi - last.to < apart) { last.to = mi; if (d < last.d) { last.d = d; last.mi = mi; } } else hits.push({ mi, d, to: mi });
    }
    if (mi >= total) break;
  }
  return hits.map((h) => h.mi);
}
let hint = 1;
function pointAtFast(c, mi) {
  if (hint >= c.length || c[hint - 1][2] > mi) hint = 1;
  while (hint < c.length - 1 && c[hint][2] < mi) hint++;
  const a = c[hint - 1], b = c[hint], t = Math.max(0, Math.min(1, (mi - a[2]) / ((b[2] - a[2]) || 1)));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// basemap: data/basemaps/<slug>.json
// routes:  [{ coords, distanceMi, surfaces, color? }]      drawn in order
// marks:   [{ lng, lat, text | icon, color, r, href }]      numbered or icon pins, moved aside with a leader line
// view:    { center: [lng, lat], spanM } to zoom on one spot; otherwise fits the routes and marks
// overlays: [{ kind: 'area' | 'drive' | 'walk', pts: [[lng, lat], ...] }]  parking lots, the way to drive, the way to walk
const OVERLAY = { area: ['Parking', '#1D4F91'], drive: ['Drive', '#1D4F91'], walk: ['Walk', '#d9480f'] };
function drawMap({ basemap, routes = [], overlays = [], marks = [], labels = [], width = 720, height = 700, view = null, miles = true, title = 'Course map', pad = 46 }) {
  const pts = [...routes.flatMap((r) => r.coords), ...marks.map((m) => [m.lng, m.lat])];
  const lat0 = view ? view.center[1] : (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2;
  const kx = M_PER_DEG * Math.cos(lat0 * RAD), ky = M_PER_DEG;
  let cx, cy, mpp; // centre and metres per unit
  if (view) { [cx, cy] = view.center; mpp = view.spanM / Math.min(width, height); } else {
    const x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
    const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y);
    cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
    mpp = Math.max((x1 - x0) * kx / (width - 2 * pad), (y1 - y0) * ky / (height - 2 * pad), 0.4);
  }
  // keep the window on the downloaded area
  if (basemap) {
    const b = basemap.bounds, hw = width / 2 * mpp / kx, hh = height / 2 * mpp / ky;
    if (b[2] - b[0] > 2 * hw) cx = Math.min(b[2] - hw, Math.max(b[0] + hw, cx));
    if (b[3] - b[1] > 2 * hh) cy = Math.min(b[3] - hh, Math.max(b[1] + hh, cy));
  }
  const X = (lng) => width / 2 + (lng - cx) * kx / mpp, Y = (lat) => height / 2 - (lat - cy) * ky / mpp;
  const f = (n) => n.toFixed(1);
  const P = (p) => [X(p[0]), Y(p[1])];
  const inView = (q, m = 60) => q.some((p) => p[0] > -m && p[0] < width + m && p[1] > -m && p[1] < height + m) || spans(q, width, height);
  const dOf = (q, close) => 'M' + q.map((p) => f(p[0]) + ' ' + f(p[1])).join('L') + (close ? 'Z' : '');
  // the window, with a little around it: lines are cut to this, so small maps stay small files
  const box = [cx - (width / 2 + 30) * mpp / kx, cy - (height / 2 + 30) * mpp / ky, cx + (width / 2 + 30) * mpp / kx, cy + (height / 2 + 30) * mpp / ky];
  const out = [];
  const zoom = 1 / mpp; // units per metre
  const z = Math.max(0.75, Math.min(2.6, Math.sqrt(zoom * 4))); // line widths grow gently with scale

  // --- land, water, roads
  out.push(`<rect width="${width}" height="${height}" fill="#f6f3ec"/>`);
  if (basemap) {
    const area = (k, fill) => { const d = basemap.areas.filter((a) => a.k === k).map((a) => a.rings.map((r) => r.map(P))).filter((rs) => rs.some((r) => inView(r))).map((rs) => rs.map((r) => dOf(r, true)).join('')).join(''); if (d) out.push(`<path d="${d}" fill="${fill}" fill-rule="evenodd"/>`); };
    area('park', '#e9efdd'); area('wood', '#dbe6cd'); area('wetland', '#dfe8df');
    const sea = basemap.sea.map((r) => dOf(r.map(P), true)).join(''); if (sea) out.push(`<path d="${sea}" fill="#cfe2ee"/>`);
    area('water', '#cfe2ee'); area('sand', '#f3e6c2'); area('parking', '#e4e2dd');
    if (zoom > 0.16) area('building', '#d9d3c7');
    const line = (k, color, w, dash) => {
      const d = basemap.lines.filter((l) => l.k === k).flatMap((l) => clipLine(l.pts, box)).map((q) => dOf(q.map(P))).join('');
      if (d) out.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
    };
    line('stream', '#a9cbe0', 1 * z); line('pier', '#b9b2a4', 1.2 * z);
    line('service', '#cfc9bd', 1.8 * z); line('street', '#c4bdae', 2.8 * z); line('major', '#b5aa92', 4.2 * z); line('highway', '#a8863a', 5.6 * z);
    line('service', '#ffffff', 1 * z); line('street', '#ffffff', 1.9 * z); line('major', '#fff6dd', 3.1 * z); line('highway', '#f2cf78', 4.2 * z);
    line('track', '#9c8158', 1 * z, '5 3'); line('path', '#9c8158', 0.9 * z, '2.5 2.5');
  }

  // --- routes
  const busy = []; // drawn route points, so labels stay off the line
  for (const [ri, r] of routes.entries()) {
    const wide = r.color && routes.length > 1 ? 1 + (routes.length - 1 - ri) * 0.75 : 1; // races sharing a path: longer race wider underneath, so every colour shows
    const total = r.distanceMi, segs = r.surfaces && r.surfaces.length && !r.color ? r.surfaces : [{ from: 0, to: total, type: 'road' }];
    out.push(`<path d="${clipLine(r.coords, box).map((q) => dOf(q.map(P))).join('')}" fill="none" stroke="#fff" stroke-width="${f((ri ? 0 : 3.2 * wide + 2.4) * z)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    for (const s of segs) {
      const to = Math.min(s.to, total);
      const q = [pointAt(r.coords, s.from), ...r.coords.filter((c) => c[2] > s.from && c[2] < to), pointAt(r.coords, to)];
      out.push(`<path d="${clipLine(q, box).map((x) => dOf(x.map(P))).join('')}" fill="none" stroke="${r.color || (SURFACE[s.type] || SURFACE.road)[1]}" stroke-width="${f(3.2 * wide * z)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    // direction arrows, a little to the right of the line: out-and-back stretches show both ways
    const step = 62 * mpp / M_PER_MI;
    let arrows = '';
    if (r.arrows ?? !ri) for (let mi = step / 2; mi < total; mi += step) {
      const a = P(pointAt(r.coords, Math.max(0, mi - 4 * mpp / M_PER_MI))), b = P(pointAt(r.coords, Math.min(total, mi + 4 * mpp / M_PER_MI)));
      const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy); if (n < 4 || a[0] < -10 || a[1] < -10 || a[0] > width + 10 || a[1] > height + 10) continue;
      const ux = dx / n, uy = dy / n, o = (2 + 3.2 * wide) * z, x = (a[0] + b[0]) / 2 - uy * o, y = (a[1] + b[1]) / 2 + ux * o;
      arrows += `M${f(x + ux * 4.4)} ${f(y + uy * 4.4)}L${f(x - ux * 3 - uy * 2.8)} ${f(y - uy * 3 + ux * 2.8)}L${f(x - ux * 3 + uy * 2.8)} ${f(y - uy * 3 - ux * 2.8)}Z`;
    }
    out.push(`<path d="${arrows}" fill="#001a33"/>`);
    for (let mi = 0; mi <= total; mi += 5 * mpp / M_PER_MI) { const q = P(pointAtFast(r.coords, mi)); if (q[0] > -20 && q[1] > -20 && q[0] < width + 20 && q[1] < height + 20) busy.push(q); }
  }

  // --- parking lots, driving and walking routes
  for (const o of overlays) {
    const q = o.pts.map(P), color = o.color || OVERLAY[o.kind][1];
    if (o.kind === 'area') { out.push(`<path d="${dOf(q, true)}" fill="${color}" fill-opacity=".22" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`); continue; }
    const walk = o.kind === 'walk';
    out.push(`<path d="${dOf(q)}" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><path d="${dOf(q)}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="${walk ? 'butt' : 'round'}" stroke-linejoin="round"${walk ? ' stroke-dasharray="11 6"' : ''}/>`);
    let run = 0, next = 40, arrows = '';
    for (let i = 1; i < q.length; i++) {
      const dx = q[i][0] - q[i - 1][0], dy = q[i][1] - q[i - 1][1], n = Math.hypot(dx, dy) || 1, ux = dx / n, uy = dy / n;
      for (; next < run + n; next += 75) { const t = next - run, x = q[i - 1][0] + ux * t, y = q[i - 1][1] + uy * t; busy.push([x, y]); arrows += `M${f(x + ux * 8)} ${f(y + uy * 8)}L${f(x - ux * 5 - uy * 6)} ${f(y - uy * 5 + ux * 6)}L${f(x - ux * 5 + uy * 6)} ${f(y - uy * 5 - ux * 6)}Z`; }
      for (let t = 0; t < n; t += 6) busy.push([q[i - 1][0] + ux * t, q[i - 1][1] + uy * t]);
      run += n;
    }
    out.push(`<path d="${arrows}" fill="${color}" stroke="#fff" stroke-width="1.5"/>`);
  }

  // --- pins: each one tries spots around its true position and takes the clearest
  const placed = [];
  const place = (x, y, r, dists, gap = 3) => {
    let best = null;
    for (const d of dists) for (let a = 0; a < 360; a += 20) {
      const px = x + Math.cos(a * RAD) * d, py = y + Math.sin(a * RAD) * d;
      let cost = d * 0.35;
      const out = Math.max(0, r + 4 - px, r + 4 - py, px + r + 4 - width, py + r + 4 - height); cost += out * 30;
      if ((px - r < 160 && py + r > height - 40) || (px + r > width - 36 && py - r < 48)) cost += 80; // scale bar, north arrow
      for (const q of placed) { const o = q.r + r + gap - Math.hypot(q.x - px, q.y - py); if (o > 0) cost += 40 + o * 12; if (q.ax != null && segDist(px, py, q.x, q.y, q.ax, q.ay) < r + 1) cost += 25; }
      for (const b of busy) { const o = r + 3 - Math.hypot(b[0] - px, b[1] - py); if (o > 0) cost += 1.2 + o * 0.15; }
      if (!best || cost < best.cost) best = { cost, x: px, y: py, r, ax: x, ay: y };
      if (d === 0) break;
    }
    placed.push(best); return best;
  };
  const pins = [], leaders = [];
  for (const m of marks) {
    const [x, y] = P([m.lng, m.lat]); if (x < 0 || y < 0 || x > width || y > height) continue;
    const r = m.r || 12, p = place(x, y, r, m.fixed ? [0] : [r + 9, r + 18, r + 30, r + 44, r + 62]), c = m.color || '#003366';
    if (!m.fixed) leaders.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(p.x)}" y2="${f(p.y)}" stroke="${c}" stroke-width="1.6"/><circle cx="${f(x)}" cy="${f(y)}" r="3" fill="${c}" stroke="#fff"/>`);
    const inner = m.icon
      ? `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${r}" fill="#fff" stroke="${c}" stroke-width="2"/><svg x="${f(p.x - r * 0.72)}" y="${f(p.y - r * 0.72)}" width="${f(r * 1.44)}" height="${f(r * 1.44)}" viewBox="0 0 24 24" style="color:${c}">${ICONS[m.icon] || ICONS.view}</svg>`
      : `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${r}" fill="${c}" stroke="#fff" stroke-width="2"/><text x="${f(p.x)}" y="${f(p.y + r * 0.36)}" text-anchor="middle" font-size="${f(r * (String(m.text).length > 2 ? 0.8 : 1.05))}" font-weight="700" fill="#fff">${esc(m.text)}</text>`;
    pins.push(m.href ? `<a href="${esc(m.href)}"><title>${esc(m.title || m.text)}</title>${inner}</a>` : inner);
  }
  // --- mile markers (first route only)
  const dots = [];
  if (miles && routes[0]) for (let mi = 1; mi < routes[0].distanceMi; mi++) {
    const [x, y] = P(pointAt(routes[0].coords, mi)); if (x < 0 || y < 0 || x > width || y > height) continue;
    const p = place(x, y, 8, [15, 22, 32], 2);
    dots.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(p.x)}" y2="${f(p.y)}" stroke="#001a33" stroke-width="1"/><circle cx="${f(p.x)}" cy="${f(p.y)}" r="8" fill="#fff" stroke="#001a33" stroke-width="1.3"/><text x="${f(p.x)}" y="${f(p.y + 3.4)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#001a33">${mi}</text>`);
  }

  // --- names: hand-placed places first, then the longest stretch of each named road or trail
  const texts = [], boxes = placed.map((p) => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]);
  const free = (b) => b[0] > 2 && b[1] > 2 && b[2] < width - 2 && b[3] < height - 2 && !boxes.some((q) => b[0] < q[2] + 2 && b[2] > q[0] - 2 && b[1] < q[3] + 2 && b[3] > q[1] - 2);
  boxes.push([0, height - 34, 150, height], [width - 34, 0, width, 46]); // scale bar, north arrow
  for (const l of labels) {
    const [x, y] = P([l.lng, l.lat]), w = l.text.length * (l.water ? 7.4 : 6), b = [x - w / 2, y - 12, x + w / 2, y + 5];
    if (!free(b)) continue; boxes.push(b);
    texts.push(`<text x="${f(x)}" y="${f(y)}" text-anchor="middle" font-size="${l.water ? 13 : 11}" ${l.water ? 'font-style="italic" fill="#2a5c80"' : 'font-weight="700" fill="#33475b"'} class="pm-halo">${esc(l.text)}</text>`);
  }
  if (basemap) {
    const rank = { highway: 0, major: 1, path: 2, track: 3, street: 4 }, seen = new Set();
    const named = basemap.lines.filter((l) => l.name && rank[l.k] != null && !(l.k === 'street' && zoom < 0.2)).map((l) => {
      const q = l.pts.map(P); let best = null; // longest straight-ish run inside the window
      for (let i = 0; i < q.length - 1; i++) for (let j = i + 1; j < Math.min(q.length, i + 6); j++) {
        const len = Math.hypot(q[j][0] - q[i][0], q[j][1] - q[i][1]);
        let bend = 0; for (let k = i + 1; k < j; k++) bend = Math.max(bend, segDist(q[k][0], q[k][1], q[i][0], q[i][1], q[j][0], q[j][1]));
        if (bend < 3 && (!best || len > best.len)) best = { len, a: q[i], b: q[j] };
      }
      return { l, best };
    }).filter((x) => x.best).sort((a, b) => rank[a.l.k] - rank[b.l.k] || b.best.len - a.best.len);
    for (const { l, best } of named) {
      const w = l.name.length * 4.7; if (seen.has(l.name) || best.len < w * 0.75) continue;
      const x = (best.a[0] + best.b[0]) / 2, y = (best.a[1] + best.b[1]) / 2;
      let ang = Math.atan2(best.b[1] - best.a[1], best.b[0] - best.a[0]) / RAD; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
      const c = Math.abs(Math.cos(ang * RAD)), s = Math.abs(Math.sin(ang * RAD)), hw = (w * c + 9 * s) / 2, hh = (w * s + 9 * c) / 2;
      const bx = [x - hw, y - hh, x + hw, y + hh];
      if (!free(bx) || busy.some((q) => q[0] > bx[0] && q[0] < bx[2] && q[1] > bx[1] && q[1] < bx[3])) continue;
      seen.add(l.name); boxes.push(bx);
      const trail = l.k === 'path' || l.k === 'track';
      texts.push(`<text transform="translate(${f(x)} ${f(y)}) rotate(${f(ang)})" y="3" text-anchor="middle" font-size="8.5" fill="${trail ? '#6d5327' : '#33475b'}"${trail ? ' font-style="italic"' : ''} class="pm-halo">${esc(l.name)}</text>`);
    }
  }

  // --- scale bar and north arrow
  const steps = [[50, '150 ft', 45.72], [100, '300 ft', 91.44], [200, '0.1 mi', 160.93], [400, '1/4 mi', 402.3], [900, '1/2 mi', 804.7], [1800, '1 mi', 1609.3]];
  const sc = steps.filter((s) => s[2] * zoom < 130).pop() || steps[0], sw = sc[2] * zoom;
  const extra = `<g transform="translate(12 ${height - 14})"><rect x="-5" y="-17" width="${f(sw + 10)}" height="24" rx="3" fill="#fff" fill-opacity=".85"/><path d="M0-4V1H${f(sw)}V-4" fill="none" stroke="#001a33" stroke-width="1.5"/><text x="${f(sw / 2)}" y="-5" text-anchor="middle" font-size="9.5" fill="#001a33">${sc[1]}</text></g>` +
    `<g transform="translate(${width - 18} 24)"><path d="M0-16L6 4L0 0L-6 4Z" fill="#001a33" stroke="#fff"/><text y="15" text-anchor="middle" font-size="10" font-weight="700" fill="#001a33" class="pm-halo">N</text></g>`;
  return `<svg class="pm-map" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}" font-family="Lato, Arial, sans-serif">${out.join('')}${texts.join('')}${leaders.join('')}${dots.join('')}${pins.join('')}${extra}</svg>`;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
const spans = (q, w, h) => { const x = q.map((p) => p[0]), y = q.map((p) => p[1]); return Math.min(...x) < w && Math.max(...x) > 0 && Math.min(...y) < h && Math.max(...y) > 0; };

// Small elevation profile for paper
function drawProfile(course, { width = 720, height = 92 } = {}) {
  const p = course.profile, total = course.distanceMi, L = 34, B = 15;
  const lo = Math.max(0, Math.min(...p.map((q) => q[1])) - 10), hi = Math.max(lo + 80, Math.max(...p.map((q) => q[1])) + 8);
  const x = (mi) => L + mi / total * (width - L - 6), y = (ft) => 5 + (1 - (ft - lo) / (hi - lo)) * (height - B - 5);
  const line = p.map((q) => `${x(q[0]).toFixed(1)} ${y(q[1]).toFixed(1)}`).join('L');
  let t = '';
  for (let m = 0; m <= total; m += 1) t += `<text x="${x(m).toFixed(1)}" y="${height - 3}" text-anchor="middle" font-size="9" fill="#444">${m}</text>`;
  for (const ft of [hi, (hi + lo) / 2]) t += `<text x="${L - 4}" y="${(y(ft) + 6).toFixed(1)}" text-anchor="end" font-size="9" fill="#444">${Math.round(ft / 10) * 10} ft</text>`;
  return `<svg class="pm-profile" viewBox="0 0 ${width} ${height}" role="img" aria-label="Elevation profile" font-family="Lato, Arial, sans-serif"><path d="M${x(0)} ${y(lo)}L${line}L${x(total)} ${y(lo)}Z" fill="#dfe7ee"/><path d="M${line}" fill="none" stroke="#003366" stroke-width="1.6"/>${t}</svg>`;
}

module.exports = { OVERLAY, drawMap, drawProfile, pointAt, passes, iconSvg, SURFACE, ICON_COLOR };
