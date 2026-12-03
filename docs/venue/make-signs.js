// Venue signs: writes print-size SVGs and PNG previews to docs/venue/signs/.
// Run from the repo root:  node docs/venue/make-signs.js   (uses sharp from raceday/hub)
// Colors follow the physical kit (flags and barricade banners): Ardor blue and orange.
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require(path.join(__dirname, '../../raceday/hub/node_modules/sharp'));

const OUT = path.join(__dirname, 'signs');
const BLUE = '#2F6DB5', ORANGE = '#F39A3D', NAVY = '#14284B', WHITE = '#ffffff';
const RACES = [['Half Marathon', '#1f4e9c'], ['10K', '#c8102e'], ['5K', '#0a7f3f']];
const FONT = 'Bahnschrift, Oswald, Arial Narrow, Arial, sans-serif';
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '../../static/assets/images/brand/logo-simple-white.png')).toString('base64');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// sizes in inches; 10 SVG units = 1 inch
const svg = (wIn, hIn, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${wIn}in" height="${hIn}in" viewBox="0 0 ${wIn * 10} ${hIn * 10}" font-family="${FONT}">${body}</svg>`;

// Tent header: 10 ft x 2 ft vinyl, hemmed, grommets every 2 ft. Logo left, one word, small line under it.
function header(word, sub, bg = BLUE) {
  const W = 1200, H = 240;
  return svg(120, 24, `
    <rect width="${W}" height="${H}" fill="${bg}"/>
    <rect y="${H - 18}" width="${W}" height="18" fill="${bg === BLUE ? ORANGE : BLUE}"/>
    <image href="${logo}" x="40" y="55" width="280" height="85"/>
    <text x="${W / 2 + 120}" y="${sub ? 140 : 160}" text-anchor="middle" font-size="${Math.min(128, Math.round(760 / (word.length * 0.66)))}" font-weight="700" fill="${WHITE}" letter-spacing="4">${esc(word)}</text>
    ${sub ? `<text x="${W / 2 + 120}" y="196" text-anchor="middle" font-size="40" fill="${WHITE}">${esc(sub)}</text>` : ''}`);
}

// S3: queue sign, 24 x 36 in coroplast on an A-frame at the start of the check-in line
function queueSign() {
  const W = 240, H = 360;
  const step = (n, y, big, small) => `
    <circle cx="34" cy="${y}" r="19" fill="${ORANGE}"/><text x="34" y="${y + 9}" text-anchor="middle" font-size="25" font-weight="700" fill="${WHITE}">${n}</text>
    <text x="64" y="${y - 1}" font-size="19" font-weight="700" fill="${NAVY}">${esc(big)}</text>
    <text x="64" y="${y + 17}" font-size="12" fill="#3d4652">${esc(small)}</text>`;
  const chips = RACES.map(([r, c], i) => `<rect x="${20 + i * 70}" y="272" width="62" height="32" rx="6" fill="${c}"/><text x="${51 + i * 70}" y="294" text-anchor="middle" font-size="16" font-weight="700" fill="${WHITE}">${esc(r === 'Half Marathon' ? 'HALF' : r)}</text>`).join('');
  return svg(24, 36, `
    <rect width="${W}" height="${H}" fill="${WHITE}"/>
    <rect width="${W}" height="64" fill="${BLUE}"/>
    <image href="${logo}" x="16" y="18" width="92" height="28"/>
    <text x="224" y="42" text-anchor="end" font-size="22" font-weight="700" fill="${WHITE}">CHECK-IN</text>
    <text x="20" y="98" font-size="17" font-weight="700" fill="${NAVY}">3 STEPS · ABOUT 1 MINUTE</text>
    ${step(1, 136, 'Find your name', 'on any tablet')}
    ${step(2, 186, 'Take the top bib', 'from your race’s color pile')}
    ${step(3, 236, 'Type its number', 'your name label prints')}
    ${chips}
    <rect x="0" y="318" width="${W}" height="42" fill="#fdeedd"/>
    <text x="20" y="344" font-size="13" fill="${NAVY}">Not registered yet? <tspan font-weight="700">Orange tent.</tspan></text>`);
}

// S1: arrow sign, 24 x 18 in coroplast on a stake. Print one left and one right.
function arrowSign(dir) {
  const W = 240, H = 180;
  const a = dir === 'right' ? 'M150,96 L150,70 L205,115 L150,160 L150,134 L36,134 L36,96 z' : 'M90,96 L90,70 L35,115 L90,160 L90,134 L204,134 L204,96 z';
  return svg(24, 18, `
    <rect width="${W}" height="${H}" fill="${BLUE}"/>
    <text x="120" y="42" text-anchor="middle" font-size="34" font-weight="700" fill="${WHITE}" letter-spacing="2">RUNNERS</text>
    <text x="120" y="62" text-anchor="middle" font-size="13" fill="${WHITE}">Check-in · Start · Finish</text>
    <path d="${a}" fill="${ORANGE}"/>
    <rect y="${H - 8}" width="${W}" height="8" fill="${ORANGE}"/>`);
}

const signs = {
  'header-check-in': header('CHECK-IN', 'Find your name on a tablet'),
  'header-results': header('RESULTS', 'Find your time on a tablet'),
  'header-registration': header('REGISTRATION', 'Not signed up yet? Start here', ORANGE),
  'header-bags': header('BAG DROP', 'Leave your bag under this tent'),
  'header-warming': header('WARMING TENT', 'Changing rooms inside', ORANGE),
  's1-runners-right': arrowSign('right'),
  's1-runners-left': arrowSign('left'),
  's3-check-in-queue': queueSign(),
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, s] of Object.entries(signs)) {
    fs.writeFileSync(path.join(OUT, name + '.svg'), s);
    const wIn = +s.match(/width="([\d.]+)in"/)[1];
    await sharp(Buffer.from(s), { density: Math.max(72, Math.round(2800 / wIn)) }).resize({ width: 1400 }).png().toFile(path.join(OUT, name + '.png'));
    console.log(name);
  }
})();
