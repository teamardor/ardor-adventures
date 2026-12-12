// Quick check that this computer can make reels: ffmpeg runs, the image library works, Barlow Condensed is found.
//   node build/reels/selftest.js
'use strict';
const f = require('./lib/ff');
const d = require('./lib/draw');

(async () => {
  const r = await f.ffmpeg(['-version']);
  if (r.code) throw new Error('ffmpeg does not run (' + f.FFMPEG + ')');
  const ours = await d.measure('SATURDAY LONG RUN', 100);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="200"><text x="10" y="130" font-family="NoSuchFont" font-weight="700" font-size="100" fill="#fff">SATURDAY LONG RUN</text></svg>`;
  const { info } = await d.sharp(Buffer.from(svg)).trim().toBuffer({ resolveWithObject: true });
  if (Math.abs(ours - info.width) < 3) throw new Error('Barlow Condensed is not being found (restart the computer, then run setup again)');
  console.log(`  Self-test: ok (ffmpeg ${f.FFMPEG})`);
})().catch((e) => { console.log('  STOPPED: ' + e.message); process.exit(1); });
