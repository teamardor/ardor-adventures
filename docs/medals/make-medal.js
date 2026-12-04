// Resolution Run 2027 finisher medal, lanyard and Otter Plunge pin: CONCEPT art for the vendor's artist,
// plus a one-page brief (PDF). Run from the repo root:  node docs/medals/make-medal.js
// Writes docs/medals/resolution-2027/*.svg, *.png (previews) and brief.pdf (Chrome or Edge, headless).
// Colors are the logo Pantones: 7685 C blue, 549 C teal, 144 C orange; metal is antique gold.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const OUT = path.join(__dirname, 'resolution-2027');
const BLUE = '#1D4F91', TEAL = '#5E9CAE', ORANGE = '#ED8B00', NAVY = '#14284B';
const GOLD = '#C9A24D', GOLD_DK = '#8A6A26', GOLD_LT = '#E6C977', WHITE = '#FFFFFF';
const FONT = 'Bahnschrift, Oswald, Arial Narrow, Arial, sans-serif';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Ardor wordmark from the converted EPS, recolored to one metal color for a raised back
function logo(x, yc, w, color) {
  const src = fs.readFileSync(path.join(__dirname, '../brand/logo/wordmark-blue.svg'), 'utf8');
  const paths = src.match(/<path[^>]*\/>/g).join('').replace(/fill="#[0-9A-Fa-f]{6}"/g, `fill="${color}"`);
  const nums = (paths.match(/ d="([^"]*)"/g) || []).join(' ').match(/-?\d*\.?\d+/g).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  const minX = Math.min(...xs), minY = Math.min(...ys), s = w / (Math.max(...xs) - minX), h = (Math.max(...ys) - minY) * s;
  return `<g transform="translate(${x - minX * s} ${yc - h / 2 - minY * s}) scale(${s})">${paths}</g>`;
}

// text around a circle: top arc reads left to right over the top, bottom arc reads left to right under the bottom
const arcs = (id, r) => `
  <path id="${id}-top" d="M ${150 - r} 150 A ${r} ${r} 0 0 1 ${150 + r} 150"/>
  <path id="${id}-bot" d="M ${150 - r} 150 A ${r} ${r} 0 0 0 ${150 + r} 150"/>`;
const ringText = (id, top, bottom, size, color, spacing = 3) => `
  <text font-size="${size}" font-weight="700" fill="${color}" letter-spacing="${spacing}" text-anchor="middle"><textPath href="#${id}-top" startOffset="50%">${esc(top)}</textPath></text>
  <text font-size="${size}" font-weight="700" fill="${color}" letter-spacing="${spacing}" text-anchor="middle" dominant-baseline="hanging"><textPath href="#${id}-bot" startOffset="50%">${esc(bottom)}</textPath></text>`;

// the otter, floating on its back, head to the right, holding a sand dollar on its chest
function otter(dx = 0, dy = 0, s = 1, metal = GOLD) {
  return `<g transform="translate(${dx} ${dy}) scale(${s})" stroke="${GOLD_DK}" stroke-width="1.6" stroke-linejoin="round">
    <path d="M92 182 C80 186 70 190 60 189 C68 184 78 180 90 176 Z" fill="${metal}"/>
    <path d="M94 178 C100 162 140 158 172 160 C192 161 204 168 206 178 C200 190 180 194 150 194 C120 194 100 190 94 178 Z" fill="${metal}"/>
    <path d="M100 170 C96 158 100 150 108 148 C112 152 110 162 106 171 Z" fill="${metal}"/>
    <path d="M114 167 C112 155 118 148 126 148 C128 153 124 162 120 169 Z" fill="${metal}"/>
    <circle cx="214" cy="170" r="19" fill="${metal}"/>
    <circle cx="203" cy="155" r="5" fill="${metal}"/><circle cx="224" cy="153" r="5" fill="${metal}"/>
    <ellipse cx="217" cy="177" rx="10" ry="7" fill="${GOLD_LT}"/>
    <ellipse cx="217" cy="174" rx="3.4" ry="2.4" fill="${NAVY}" stroke="none"/>
    <circle cx="208" cy="166" r="2.3" fill="${NAVY}" stroke="none"/><circle cx="224" cy="165" r="2.3" fill="${NAVY}" stroke="none"/>
    <path d="M213 181 Q217 184 221 181" fill="none" stroke="${NAVY}" stroke-width="1.4"/>
    <path d="M205 178 L192 176 M205 181 L193 182 M229 178 L242 175 M229 181 L241 183" stroke="${GOLD_DK}" stroke-width="1"/>
    <circle cx="180" cy="162" r="10" fill="${GOLD_LT}"/>
    <path d="M180 155 L181.6 160 L186.6 160.2 L182.6 163.2 L184 168 L180 165 L176 168 L177.4 163.2 L173.4 160.2 L178.4 160 Z" fill="none" stroke="${GOLD_DK}" stroke-width="1"/>
    <path d="M170 168 C172 160 178 158 184 160 M192 168 C190 160 184 158 176 159" fill="none" stroke="${GOLD_DK}" stroke-width="2.2"/>
  </g>`;
}

// the Yaquina Bay Bridge: the big steel through-arch, two smaller deck arches each side, the deck
function bridge(color = GOLD, dark = GOLD_DK) {
  let hangers = '';
  for (let x = 84; x <= 216; x += 12) {
    const t = (x - 150) / 70, y = 78 + 60 * t * t;
    hangers += `<line x1="${x}" y1="${y + 3}" x2="${x}" y2="137" stroke="${dark}" stroke-width="1.2"/>`;
  }
  return `<g>
    <path d="M78 137 Q150 18 222 137" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/>
    <path d="M78 137 Q150 18 222 137" fill="none" stroke="${dark}" stroke-width="1.2"/>
    ${hangers}
    <path d="M36 152 Q58 128 80 152 M220 152 Q242 128 264 152" fill="none" stroke="${color}" stroke-width="5"/>
    <rect x="30" y="134" width="240" height="6" rx="2" fill="${color}" stroke="${dark}" stroke-width="1"/>
    <rect x="76" y="137" width="6" height="18" fill="${color}"/><rect x="218" y="137" width="6" height="18" fill="${color}"/>
  </g>`;
}

const waves = (y, color, amp = 5) => `<path d="M30 ${y} Q45 ${y - amp} 60 ${y} T90 ${y} T120 ${y} T150 ${y} T180 ${y} T210 ${y} T240 ${y} T270 ${y} V280 H30 Z" fill="${color}" stroke="${GOLD}" stroke-width="2"/>`;

function svgDoc(w, h, body, inches) {
  return `<svg xmlns="http://www.w3.org/2000/svg" ${inches ? `width="${inches[0]}in" height="${inches[1]}in"` : ''} viewBox="0 0 ${w} ${h}" font-family="${FONT}">${body}</svg>`;
}

// ---------------------------------------------------------------- medal front (3 in round)
function medalFront() {
  return svgDoc(300, 300, `
    <defs>${arcs('f', 126)}<clipPath id="inner"><circle cx="150" cy="150" r="106"/></clipPath></defs>
    <rect x="128" y="2" width="44" height="24" rx="8" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/><rect x="138" y="8" width="24" height="10" rx="4" fill="#fff"/>
    <circle cx="150" cy="150" r="146" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/>
    <circle cx="150" cy="150" r="140" fill="${BLUE}" stroke="${GOLD_DK}" stroke-width="1.5"/>
    ${ringText('f', 'NEWPORT RESOLUTION RUN & PLUNGE', '· FINISHER ·', 15.5, GOLD_LT, 2)}
    <circle cx="150" cy="150" r="108" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/>
    <g clip-path="url(#inner)">
      <rect x="40" y="40" width="220" height="220" fill="${TEAL}"/>
      <circle cx="150" cy="128" r="36" fill="${ORANGE}" stroke="${GOLD}" stroke-width="2"/>
      ${[...Array(9)].map((_, i) => { const a = Math.PI * (1.05 + i * 0.1125); return `<line x1="${150 + 44 * Math.cos(a)}" y1="${128 + 44 * Math.sin(a)}" x2="${150 + 62 * Math.cos(a)}" y2="${128 + 62 * Math.sin(a)}" stroke="${GOLD}" stroke-width="3" stroke-linecap="round"/>`; }).join('')}
      ${bridge()}
      ${waves(160, BLUE, 5)}
      ${otter(0, 0, 1)}
      <path d="M60 196 Q75 190 90 196 T120 196 T150 196 T180 196 T210 196 T240 196" fill="none" stroke="${GOLD}" stroke-width="2"/>
      ${waves(206, BLUE, 4)}
      <path d="M70 230 Q85 225 100 230 T130 230 T160 230 T190 230 T220 230" fill="none" stroke="${GOLD}" stroke-width="2"/>
    </g>`);
}

// ---------------------------------------------------------------- medal back
function medalBack() {
  return svgDoc(300, 300, `
    <defs>${arcs('b', 126)}</defs>
    <rect x="128" y="2" width="44" height="24" rx="8" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/><rect x="138" y="8" width="24" height="10" rx="4" fill="#fff"/>
    <circle cx="150" cy="150" r="146" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/>
    <circle cx="150" cy="150" r="140" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="1.5"/>
    ${ringText('b', 'RUN · PLUNGE · REPEAT', '· OREGON COAST ·', 15, GOLD_DK, 4)}
    <circle cx="150" cy="150" r="108" fill="${GOLD_LT}" stroke="${GOLD_DK}" stroke-width="2"/>
    ${logo(88, 132, 124, GOLD_DK)}
    <text x="150" y="190" text-anchor="middle" font-size="26" font-weight="700" fill="${GOLD_DK}" letter-spacing="6">FINISHER</text>
    <path d="M100 212 Q115 206 130 212 T160 212 T190 212 T200 212" fill="none" stroke="${GOLD_DK}" stroke-width="2"/>`);
}

// ---------------------------------------------------------------- lanyard (1.25 x 34 in, sublimated)
function lanyard() {
  const W = 340, H = 12.5;
  const words = ['13TH ANNUAL', 'NEWPORT RESOLUTION RUN & PLUNGE', 'JANUARY 2, 2027'];
  let x = 6, items = '';
  for (let i = 0; x < W - 10; i++) {
    const t = words[i % words.length], w = t.length * 4.6;
    items += `<text x="${x}" y="8.6" font-size="7" font-weight="700" fill="${WHITE}" letter-spacing=".6">${esc(t)}</text>`;
    x += w + 12;
    items += `<g transform="translate(${x - 6.5} 6.25)"><path d="M-2 0 Q-1 -1.4 0 0 T2 0" fill="none" stroke="${ORANGE}" stroke-width=".9"/></g>`;
  }
  return svgDoc(W, H, `
    <defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="${BLUE}"/><stop offset=".5" stop-color="${TEAL}"/><stop offset="1" stop-color="${BLUE}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#lg)"/>
    <rect y="0" width="${W}" height="1.1" fill="${ORANGE}"/><rect y="${H - 1.1}" width="${W}" height="1.1" fill="${ORANGE}"/>
    ${items}`, [34, 1.25]);
}

// ---------------------------------------------------------------- Otter Plunge pin (1.25 in round)
function pin() {
  return svgDoc(300, 300, `
    <defs>${arcs('p', 122)}<clipPath id="pinner"><circle cx="150" cy="150" r="98"/></clipPath></defs>
    <circle cx="150" cy="150" r="146" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/>
    <circle cx="150" cy="150" r="140" fill="${ORANGE}" stroke="${GOLD_DK}" stroke-width="1.5"/>
    ${ringText('p', 'OTTER PLUNGE 2027', 'I TOOK THE PLUNGE', 22, NAVY, 3)}
    <circle cx="150" cy="150" r="100" fill="${GOLD}" stroke="${GOLD_DK}" stroke-width="2"/>
    <g clip-path="url(#pinner)">
      <rect x="40" y="40" width="220" height="220" fill="${TEAL}"/>
      ${waves(172, BLUE, 6)}
      ${otter(150 - 151 * 1.05, 160 - 171 * 1.05, 1.05)}
      ${waves(206, BLUE, 5)}
    </g>`);
}

// ---------------------------------------------------------------- render
const files = { 'medal-front': medalFront(), 'medal-back': medalBack(), lanyard: lanyard(), 'otter-plunge-pin': pin() };
fs.mkdirSync(OUT, { recursive: true });
for (const [n, s] of Object.entries(files)) fs.writeFileSync(path.join(OUT, n + '.svg'), s);

const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((b) => fs.existsSync(b));
if (!browser) { console.log('SVGs written; Chrome or Edge not found for PNG/PDF'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'medal-'));
const url = (f) => 'file:///' + f.split(path.sep).join('/');
const run = (args) => execFileSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${path.join(tmp, 'p')}`, ...args], { stdio: 'ignore' });
// PNG previews (Chrome renders the text-on-a-path correctly)
const shots = { 'medal-front': [900, 900], 'medal-back': [900, 900], lanyard: [2400, 88], 'otter-plunge-pin': [600, 600] };
for (const [n, [w, h]] of Object.entries(shots)) {
  const html = path.join(tmp, n + '.html');
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#fff}svg{display:block;width:${w}px;height:${h}px}</style>${files[n]}`);
  run([`--window-size=${w},${h}`, `--screenshot=${path.join(OUT, n + '.png')}`, url(html)]);
}
// the brief
const img = (n) => 'data:image/png;base64,' + fs.readFileSync(path.join(OUT, n + '.png')).toString('base64');
const brief = `<!doctype html><meta charset="utf-8"><style>
@page{size:Letter;margin:.5in} body{font-family:${FONT};color:${NAVY};font-size:10pt;margin:0}
h1{font-size:20pt;margin:0;color:${BLUE}} h2{font-size:12pt;margin:10px 0 3px;color:${BLUE}} .muted{color:#5b6776}
.row{display:flex;gap:16px;align-items:center} .row img{display:block}
table{border-collapse:collapse;width:100%;margin-top:4px} td{border-top:1px solid #dfe5ee;padding:3px 6px;vertical-align:top} td:first-child{width:28%;font-weight:700}
.sw{display:inline-block;width:12px;height:12px;border-radius:2px;vertical-align:-2px;margin-right:4px;border:1px solid #9aa}
.note{background:#fdf3e4;border-left:4px solid ${ORANGE};padding:6px 10px;margin:6px 0 8px}
</style>
<h1>Newport Resolution Run &amp; Plunge 2027: finisher medal + Otter Plunge pin</h1>
<p class="muted">Ardor Adventures · concept art for your artist to redraw for the mold · previous art #45898 (item ONES1895, PO 19887)</p>
<div class="note"><b>Delivery needed by Monday, December 28, 2026</b> to Newport, Oregon (race is January 2). If a new mold can't make that date, please tell us right away: our fallback is reordering art #45898 with new plating and this lanyard.</div>
<div class="row"><img src="${img('medal-front')}" style="width:2.2in"><img src="${img('medal-back')}" style="width:2.2in"><img src="${img('otter-plunge-pin')}" style="width:1.5in"></div>
<img src="${img('lanyard')}" style="width:100%;margin-top:8px">
<h2>Finisher medal (NEW MOLD)</h2>
<table>
<tr><td>Quantity</td><td>400 (please also quote 450)</td></tr>
<tr><td>Size / thickness</td><td>3" round, 5 mm (2026 was 4 mm), cast zinc alloy, ribbon slot on top</td></tr>
<tr><td>Plating</td><td>Antique gold (light antiquing so the colors stay bright)</td></tr>
<tr><td>Front</td><td>Sea otter floating on its back holding a sand dollar, in raised metal. Yaquina Bay Bridge (steel through-arch with two smaller deck arches each side) behind, New Year's sunrise rising through the arch. Ring text: NEWPORT RESOLUTION RUN &amp; PLUNGE · bottom: · FINISHER ·</td></tr>
<tr><td>Front soft enamel</td><td><span class="sw" style="background:${BLUE}"></span>PMS 7685 C ring and water · <span class="sw" style="background:${TEAL}"></span>PMS 549 C sky · <span class="sw" style="background:${ORANGE}"></span>PMS 144 C sun</td></tr>
<tr><td>Back</td><td>Raised Ardor Adventures logo (vector file attached), FINISHER, ring text RUN · PLUNGE · REPEAT / · OREGON COAST ·. No enamel.</td></tr>
<tr><td>No year on the medal</td><td>Year and edition are on the lanyard only, so we can reuse this mold in future years with new colors.</td></tr>
</table>
<h2>Lanyard</h2>
<table>
<tr><td>Size / print</td><td>1.25" x 34", smooth polyester, sublimated, step and repeat</td></tr>
<tr><td>Text</td><td>13TH ANNUAL · NEWPORT RESOLUTION RUN &amp; PLUNGE · JANUARY 2, 2027 (repeating)</td></tr>
<tr><td>Colors</td><td>PMS 7685 C to PMS 549 C fade, PMS 144 C edge stripes and small wave dividers, white text</td></tr>
</table>
<h2>Otter Plunge pin (same otter art)</h2>
<table>
<tr><td>Quantity</td><td>TBD: please quote 150 and 250</td></tr>
<tr><td>Size / finish</td><td>1.25" round soft enamel, gold plating, rubber clutch back</td></tr>
<tr><td>Text</td><td>OTTER PLUNGE 2027 / I TOOK THE PLUNGE (ring, PMS 144 C ring, navy text)</td></tr>
</table>
`;
const bhtml = path.join(tmp, 'brief.html');
fs.writeFileSync(bhtml, brief);
run(['--no-pdf-header-footer', `--print-to-pdf=${path.join(OUT, 'brief.pdf')}`, url(bhtml)]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Done: ' + path.relative(process.cwd(), OUT));
