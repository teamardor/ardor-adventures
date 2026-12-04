// Venue signs: writes print-size SVGs and PNG previews to docs/venue/signs/.
// Run from the repo root:  node docs/venue/make-signs.js   (uses sharp from raceday/hub)
// Outdoor palette from the brand Pantones: 7685 blue fields, 144 orange accents, 549 teal as a third color.
// Text on orange is blue, never white (white on orange is hard to read from a distance).
'use strict';
const fs = require('fs');
const path = require('path');
const sharp = require(path.join(__dirname, '../../raceday/hub/node_modules/sharp'));

const OUT = path.join(__dirname, 'signs');
const BLUE = '#1D4F91' /* PANTONE 7685 C */, ORANGE = '#ED8B00' /* PANTONE 144 C */, TEAL = '#5E9CAE' /* PANTONE 549 C */;
const NAVY = '#14284B', WHITE = '#ffffff';
// Distance colors, the same at every event (bib bins, corral signs, tablets, LED). Add distances here.
const DISTANCES = [['5K', '#0a7f3f'], ['10K', '#c8102e'], ['HALF', '#6B3FA0', 'Half Marathon']];
const FONT = 'Bahnschrift, Oswald, Arial Narrow, Arial, sans-serif';
// Vector logo (converted from the Illustrator EPS files by docs/brand/eps2svg.py), placed inline so print files stay vector.
// logo(file, x, yCenter, width): fits the artwork's real outline into width, centered on yCenter.
function logo(file, x, yc, w) {
  const src = fs.readFileSync(path.join(__dirname, '../brand/logo', file), 'utf8');
  const paths = src.match(/<path[^>]*\/>/g).join('');
  const nums = (paths.match(/ d="([^"]*)"/g) || []).join(' ').match(/-?\d*\.?\d+/g).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  const minX = Math.min(...xs), minY = Math.min(...ys), s = w / (Math.max(...xs) - minX), h = (Math.max(...ys) - minY) * s;
  return `<g transform="translate(${x - minX * s} ${yc - h / 2 - minY * s}) scale(${s})">${paths}</g>`;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// sizes in inches; 10 SVG units = 1 inch
const svg = (wIn, hIn, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${wIn}in" height="${hIn}in" viewBox="0 0 ${wIn * 10} ${hIn * 10}" font-family="${FONT}">${body}</svg>`;

// Tent header: 10 ft x 2 ft vinyl, hemmed, grommets every 2 ft. Logo left, one word, small line under it.
function header(word, sub, bg = BLUE) {
  const W = 1200, H = 240, ink = bg === ORANGE ? BLUE : WHITE;
  return svg(120, 24, `
    <rect width="${W}" height="${H}" fill="${bg}"/>
    <rect y="${H - 18}" width="${W}" height="18" fill="${bg === BLUE ? ORANGE : BLUE}"/>
    ${logo('wordmark-white.svg', 40, (H - 18) / 2, 280)}
    <text x="${W / 2 + 120}" y="${sub ? 140 : 160}" text-anchor="middle" font-size="${Math.min(128, Math.round(760 / (word.length * 0.66)))}" font-weight="700" fill="${ink}" letter-spacing="4">${esc(word)}</text>
    ${sub ? `<text x="${W / 2 + 120}" y="196" text-anchor="middle" font-size="40" fill="${ink}">${esc(sub)}</text>` : ''}`);
}

// S3: queue sign, 24 x 36 in coroplast on an A-frame at the start of the check-in line
function queueSign() {
  const W = 240, H = 360;
  const step = (n, y, big, small) => `
    <circle cx="34" cy="${y}" r="19" fill="${ORANGE}"/><text x="34" y="${y + 9}" text-anchor="middle" font-size="25" font-weight="700" fill="${WHITE}">${n}</text>
    <text x="64" y="${y - 1}" font-size="19" font-weight="700" fill="${NAVY}">${esc(big)}</text>
    <text x="64" y="${y + 17}" font-size="12" fill="#3d4652">${esc(small)}</text>`;
  return svg(24, 36, `
    <rect width="${W}" height="${H}" fill="${WHITE}"/>
    <rect width="${W}" height="64" fill="${BLUE}"/>
    ${logo('wordmark-white.svg', 16, 32, 96)}
    <text x="224" y="42" text-anchor="end" font-size="22" font-weight="700" fill="${WHITE}">CHECK-IN</text>
    <text x="20" y="98" font-size="17" font-weight="700" fill="${NAVY}">3 STEPS · ABOUT 1 MINUTE</text>
    ${step(1, 136, 'Find your name', 'on any tablet')}
    ${step(2, 192, 'Take the top bib', 'from your distance’s pile')}
    ${step(3, 248, 'Type its number', 'your name label prints')}
    <text x="20" y="300" font-size="13" fill="#3d4652">Pin it on the front. Have a great race!</text>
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

// QR code as SVG squares (the hub's qrcode library, error correction M); x, y, size in sign units
const QRCode = require(path.join(__dirname, '../../raceday/hub/node_modules/qrcode'));
function qr(text, x, y, size, color = NAVY) {
  const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules, n = m.size, q = 4, c = size / (n + 2 * q);
  let d = '';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (m.get(r, k)) d += `M${(k + q) * c} ${(r + q) * c}h${c}v${c}h${-c}z`;
  return `<g transform="translate(${x} ${y})"><rect width="${size}" height="${size}" fill="${WHITE}"/><path d="${d}" fill="${color}"/></g>`;
}

// S4: registration tent sign, 24 x 36 in coroplast on an A-frame. Generic: the QR goes to /live/, which shows a
// big Register button on race morning until online registration closes, then nudges people to check-in.
function regTentSign() {
  const W = 240, H = 360;
  return svg(24, 36, `
    <rect width="${W}" height="${H}" fill="${WHITE}"/>
    <rect width="${W}" height="64" fill="${ORANGE}"/>
    ${logo('wordmark-blue.svg', 14, 32, 72)}
    <text x="226" y="40" text-anchor="end" font-size="17" font-weight="700" fill="${BLUE}">REGISTRATION</text>
    <text x="120" y="100" text-anchor="middle" font-size="31" font-weight="700" fill="${NAVY}" letter-spacing="1">SKIP THE LINE</text>
    <text x="120" y="118" text-anchor="middle" font-size="12.5" fill="#3d4652">Register on your phone.</text>
    <text x="120" y="133" text-anchor="middle" font-size="12.5" font-weight="700" fill="${BLUE}">It costs less online.</text>
    <rect x="45" y="142" width="150" height="150" rx="8" fill="${WHITE}" stroke="${BLUE}" stroke-width="3"/>
    ${qr('https://www.ardoradventures.com/live/', 50, 147, 140)}
    <text x="120" y="307" text-anchor="middle" font-size="11" font-weight="700" fill="${BLUE}">ardoradventures.com/live</text>
    <rect x="0" y="318" width="${W}" height="42" fill="${BLUE}"/>
    <text x="120" y="344" text-anchor="middle" font-size="13" fill="${WHITE}">Done? Head to <tspan font-weight="700" fill="${ORANGE}">CHECK-IN</tspan> for your bib</text>`);
}

// Bin sign: 11 x 8.5 in coroplast, one per distance, taped to the front of each bib pile
function binSign([label, color, long]) {
  const W = 110, H = 85;
  return svg(11, 8.5, `
    <rect width="${W}" height="${H}" fill="${color}"/>
    <text x="55" y="${long ? 48 : 54}" text-anchor="middle" font-size="${label.length > 3 ? 34 : 42}" font-weight="700" fill="${WHITE}">${esc(label)}</text>
    ${long ? `<text x="55" y="62" text-anchor="middle" font-size="8" fill="${WHITE}">${esc(long)}</text>` : ''}
    <rect y="${H - 14}" width="${W}" height="14" fill="${WHITE}"/>
    <text x="55" y="${H - 4}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${color}">TAKE THE TOP BIB</text>`);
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
  's4-registration-qr': regTentSign(),
  ...Object.fromEntries(DISTANCES.map((d) => ['bin-' + d[0].toLowerCase(), binSign(d)])),
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, s] of Object.entries(signs)) {
    fs.writeFileSync(path.join(OUT, name + '.svg'), s);
    const wIn = +s.match(/width="([\d.]+)in"/)[1];
    await sharp(Buffer.from(s), { density: Math.max(72, Math.round(2800 / wIn)) }).resize({ width: 1400 }).png().toFile(path.join(OUT, name + '.png'));
    console.log(name);
  }
  // Print-ready PDFs at full size (vector, fonts embedded), printed by headless Chrome or Edge
  const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((b) => fs.existsSync(b));
  if (!browser) return console.log('PDFs skipped: Chrome or Edge not found');
  const { execFileSync } = require('child_process');
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'signs-'));
  const PDF = path.join(__dirname, 'print');
  fs.mkdirSync(PDF, { recursive: true });
  for (const [name, s] of Object.entries(signs)) {
    const [, w, h] = s.match(/width="([\d.]+)in" height="([\d.]+)in"/);
    const html = path.join(tmp, name + '.html');
    fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>@page{size:${w}in ${h}in;margin:0}html,body{margin:0}svg{display:block;width:${w}in;height:${h}in}</style>${s}`);
    execFileSync(browser, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${path.join(tmp, 'profile')}`,
      `--print-to-pdf=${path.join(PDF, name + '.pdf')}`, 'file:///' + html.split(path.sep).join('/')], { stdio: 'ignore' });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('PDFs in docs/venue/print/');
})();
