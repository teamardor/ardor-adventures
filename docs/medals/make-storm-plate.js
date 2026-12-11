// Super El Niño Endurance Run 2027 finisher award, "the Storm Plate": CONCEPT art for the vendor's artist.
// Run from the repo root:  node docs/medals/make-storm-plate.js
// Writes docs/medals/super-el-nino-2027/plate-front.svg, plate-back.svg and PNG previews (plus one side-by-side).
// A rectangular cast plate like a marine storm-warning placard: 5 x 3.5 in, die-cast zinc, antique gunmetal,
// warning-orange soft enamel, black recessed fields, raised polished lettering. 100 px = 1 inch here.
'use strict';
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'super-el-nino-2027');
const ROOT = path.resolve(__dirname, '../..');
const ORANGE = '#F26B1D', BLACK = '#121518', METAL = '#8A9099', METAL_LT = '#C9CED4', METAL_DK = '#3A3F45';
const FONT = 'Bahnschrift, Oswald, Arial Narrow, Arial, sans-serif';
const MONO = 'Consolas, Courier New, monospace';
const W = 500, H = 350;

// Ardor wordmark recolored to one metal color (same approach as make-medal.js)
function logo(x, yc, w, color) {
  const src = fs.readFileSync(path.join(__dirname, '../brand/logo/wordmark-blue.svg'), 'utf8');
  const paths = src.match(/<path[^>]*\/>/g).join('').replace(/fill="#[0-9A-Fa-f]{6}"/g, `fill="${color}"`);
  const nums = (paths.match(/ d="([^"]*)"/g) || []).join(' ').match(/-?\d*\.?\d+/g).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  const minX = Math.min(...xs), minY = Math.min(...ys), s = w / (Math.max(...xs) - minX), h = (Math.max(...ys) - minY) * s;
  return `<g transform="translate(${x - minX * s} ${yc - h / 2 - minY * s}) scale(${s})">${paths}</g>`;
}

// The Wilder loop outline, from the course data, fitted into a box
function loopPath(bx, by, bw, bh) {
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/courses/super-el-nino/6hr.json'), 'utf8')).coords;
  const k = Math.cos((44.6 * Math.PI) / 180);
  const pts = c.map(([lng, lat]) => [lng * k, -lat]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), sw = Math.max(...xs) - minX, sh = Math.max(...ys) - minY;
  const s = Math.min(bw / sw, bh / sh), ox = bx + (bw - sw * s) / 2, oy = by + (bh - sh * s) / 2;
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(ox + (x - minX) * s).toFixed(1)} ${(oy + (y - minY) * s).toFixed(1)}`).join(' ') + ' Z';
}

const defs = `<defs>
  <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6E747C"/><stop offset=".45" stop-color="#4A5057"/><stop offset="1" stop-color="#2C3036"/></linearGradient>
  <linearGradient id="raised" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${METAL_LT}"/><stop offset="1" stop-color="${METAL}"/></linearGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A9AFB6"/><stop offset="1" stop-color="#4A4F55"/></linearGradient>
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .18 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <clipPath id="backrain"><rect x="14" y="42" width="472" height="154"/></clipPath>
</defs>`;

// plate body: rim, slot for the 1.5 in ribbon (1.66 x 0.18 in opening), four rivets, cast grain
const body = `
  <rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="22" fill="url(#rim)"/>
  <rect x="10" y="10" width="${W - 20}" height="${H - 20}" rx="16" fill="url(#metal)"/>
  <rect x="10" y="10" width="${W - 20}" height="${H - 20}" rx="16" fill="#000" filter="url(#grain)"/>
  <rect x="167" y="18" width="166" height="18" rx="9" fill="#0B0D0F" stroke="${METAL_LT}" stroke-width="1.5"/>
  ${[[28, 28], [W - 28, 28], [28, H - 28], [W - 28, H - 28]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8" fill="url(#raised)" stroke="${METAL_DK}" stroke-width="1.5"/><circle cx="${x - 2.5}" cy="${y - 2.5}" r="2.2" fill="#fff" fill-opacity=".55"/>`).join('')}`;

const rain = (x0, x1, y0, y1, gap) => {
  let s = '';
  for (let x = x0 - 80; x < x1; x += gap) s += `<line x1="${x}" y1="${y0}" x2="${x + 50}" y2="${y1}"/>`;
  return `<g stroke="${METAL}" stroke-width="2.4" stroke-linecap="round" opacity=".55">${s}</g>`;
};

const front = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}">${defs}${body}
  <!-- warning band: orange soft enamel, black recessed letters -->
  <rect x="34" y="44" width="432" height="72" rx="6" fill="${ORANGE}" stroke="${METAL_LT}" stroke-width="2"/>
  <g fill="${BLACK}"><path d="M58 102 L78 62 L98 102 Z" fill="none" stroke="${BLACK}" stroke-width="5" stroke-linejoin="round"/>
    <rect x="75.5" y="74" width="5" height="15" rx="1"/><circle cx="78" cy="95" r="3"/></g>
  <text x="282" y="99" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="44" letter-spacing="1" fill="${BLACK}">SUPER EL NIÑO</text>
  <!-- black recessed field: rain lines, the Wilder loop, raised lettering -->
  <rect x="34" y="126" width="432" height="150" rx="6" fill="${BLACK}" stroke="${METAL_LT}" stroke-width="2"/>
  <!-- rain falls in the open corner only, clear of the lettering, so the casting stays readable -->
  <g stroke="${METAL}" stroke-width="2.6" stroke-linecap="round" opacity=".7">${[0, 1, 2, 3, 4, 5].map((i) => `<line x1="${246 + i * 17}" y1="142" x2="${261 + i * 17}" y2="187"/>`).join('')}</g>
  <rect x="368" y="138" width="86" height="126" rx="4" fill="${BLACK}" stroke="${METAL}" stroke-width="1"/>
  <path d="${loopPath(376, 146, 70, 110)}" fill="none" stroke="${ORANGE}" stroke-width="3.2" stroke-linejoin="round"/>
  <g font-family="${FONT}" fill="url(#raised)" font-weight="700">
    <text x="52" y="186" font-size="46" letter-spacing="1">6 HOUR</text>
    <text x="52" y="226" font-size="34" letter-spacing="1">ENDURANCE RUN</text>
    <text x="52" y="258" font-size="18.5" letter-spacing=".9">WHATEVER THE PACIFIC BRINGS</text>
  </g>
  <!-- bottom line: raised on the bare metal -->
  <text x="250" y="312" text-anchor="middle" font-family="${MONO}" font-weight="700" font-size="19" letter-spacing="2" fill="url(#raised)">NEWPORT, OREGON · JAN 30 2027</text>
</svg>`;

const back = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}">${defs}${body}
  <!-- rain only above the orange line; below it the metal is smooth, so it can be laser engraved later
       without an empty box that looks unfinished -->
  <g opacity=".35" clip-path="url(#backrain)">${rain(10, 490, 40, 330, 30)}</g>
  <g font-family="${FONT}" font-weight="700" fill="url(#raised)" font-size="38" letter-spacing="1">
    <text x="44" y="90">ONE WINTER.</text>
    <text x="44" y="136">SIX HOURS.</text>
    <text x="44" y="182">ONE LOOP AT A TIME.</text>
  </g>
  <rect x="44" y="202" width="412" height="6" fill="${ORANGE}"/>
  <text x="44" y="258" font-family="${FONT}" font-weight="700" fill="url(#raised)" font-size="42" letter-spacing="2">FINISHER</text>
  <text x="45" y="285" font-family="${MONO}" font-weight="700" fill="url(#raised)" font-size="15" letter-spacing="1.2">ONE TIME ONLY · 2027</text>
  ${logo(316, 257, 140, METAL_LT)}
</svg>`;

// Ribbon, flat: 34 x 1.5 in, dye-sublimated, 100 px = 1 inch. Orange edges, warning stripes where it meets the
// plate, one line of text per side. Left half reads up from the plate, right half reads down to it.
const RW = 3400, RH = 150, TAPE = 260;
const tape = (x) => `<g clip-path="url(#tape${x ? 'R' : 'L'})"><rect x="${x}" y="0" width="${TAPE}" height="${RH}" fill="${ORANGE}"/>${[-2, -1, 0, 1, 2, 3, 4, 5].map((i) => `<path d="M${x + i * 80} ${RH} l100 -${RH} h40 l-100 ${RH} Z" fill="${BLACK}"/>`).join('')}</g>`;
const ribbonArt = `<defs><clipPath id="tapeL"><rect x="0" y="0" width="${TAPE}" height="${RH}"/></clipPath><clipPath id="tapeR"><rect x="${RW - TAPE}" y="0" width="${TAPE}" height="${RH}"/></clipPath></defs>
  <rect width="${RW}" height="${RH}" fill="#2B3036"/>
  <rect y="0" width="${RW}" height="12" fill="${ORANGE}"/><rect y="${RH - 12}" width="${RW}" height="12" fill="${ORANGE}"/>
  ${tape(0)}${tape(RW - TAPE)}
  <g font-family="${FONT}" font-weight="700" font-size="84" letter-spacing="5" fill="#fff">
    <text x="${TAPE + 50}" y="105">SIX HOURS. ONE WINTER.</text>
    <text x="${RW - TAPE - 50}" y="105" text-anchor="end">SUPER EL NIÑO 2027</text>
  </g>`;
const ribbon = `<svg xmlns="http://www.w3.org/2000/svg" width="2040" height="90" viewBox="0 0 ${RW} ${RH}">${ribbonArt}</svg>`;

// How it hangs: both ends through the slot, seen from the front
const worn = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1300" viewBox="0 0 1000 1300"><rect width="1000" height="1300" fill="#ECEFF2"/>
  <svg x="250" y="900" width="500" height="350" viewBox="0 0 ${W} ${H}">${front.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg>
  <defs><clipPath id="toslot"><rect x="0" y="0" width="1000" height="927"/></clipPath></defs>
  <g clip-path="url(#toslot)">
    <g transform="translate(500 940) rotate(-14) rotate(-90) translate(0 -75)">${ribbonArt}</g>
    <g transform="translate(500 940) rotate(14) rotate(90) translate(-${RW} -75)">${ribbonArt}</g>
  </g></svg>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'plate-front.svg'), front);
  fs.writeFileSync(path.join(OUT, 'plate-back.svg'), back);
  fs.writeFileSync(path.join(OUT, 'ribbon.svg'), ribbon);
  let sharp;
  try { sharp = require(path.join(ROOT, 'node_modules/sharp')); } catch { console.log('sharp not installed: SVGs only'); return; }
  const f = await sharp(Buffer.from(front)).png().toBuffer();
  const b = await sharp(Buffer.from(back)).png().toBuffer();
  fs.writeFileSync(path.join(OUT, 'plate-front.png'), f);
  fs.writeFileSync(path.join(OUT, 'plate-back.png'), b);
  const rb = await sharp(Buffer.from(ribbon)).png().toBuffer();
  fs.writeFileSync(path.join(OUT, 'ribbon.png'), rb);
  await sharp(Buffer.from(worn)).png().toFile(path.join(OUT, 'plate-on-ribbon.png'));
  const label = (t, x) => `<text x="${x}" y="70" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="700" fill="#161C22">${t}</text>`;
  const cap = `<svg xmlns="http://www.w3.org/2000/svg" width="2120" height="1090"><rect width="100%" height="100%" fill="#ECEFF2"/>${label('FRONT', 530)}${label('BACK', 1590)}<text x="1060" y="890" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="700" fill="#161C22">RIBBON (34 × 1.5 in, shown flat)</text>
    <text x="1060" y="1055" text-anchor="middle" font-family="${FONT}" font-size="26" fill="#3D5A73">The Storm Plate · concept · 5 × 3.5 in die-cast zinc, antique gunmetal, orange soft enamel · charcoal and orange printed ribbon</text></svg>`;
  await sharp(Buffer.from(cap)).composite([{ input: f, left: 30, top: 110 }, { input: b, left: 1090, top: 110 }, { input: rb, left: 40, top: 915 }]).png().toFile(path.join(OUT, 'plate-both.png'));
  console.log('wrote', OUT);
})();
