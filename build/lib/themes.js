// Event themes. An event picks a preset from data/themes.json ("theme": { "preset": "valentines" })
// and may override any colour. Each preset has a small repeating motif (hearts, shamrocks...) drawn
// here as an SVG tile, so themes need no image files.
// The build works out readable text colours itself (WCAG contrast), so no theme can ship
// unreadable buttons or headings.
'use strict';

const HEX = /^#[0-9a-f]{6}$/i;
const NAVY_DARK = '#001a33';

// ---------------------------------------------------------------- contrast (WCAG 2)
function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
function luminance(hex) {
  return rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function contrast(a, b) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
// Mix towards black in 5% steps until ok(colour) holds
function darken(hex, ok) {
  for (let i = 0; i <= 20; i++) {
    const c = '#' + rgb(hex).map((v) => Math.round(v * (1 - i * 0.05)).toString(16).padStart(2, '0')).join('');
    if (ok(c)) return c;
  }
  return '#000000';
}

// ---------------------------------------------------------------- motifs (60 x 60 tiles)
const MULTI = { rainbow: ['#E40303', '#FF8C00', '#FFED00', '#008026', '#004DFF', '#750787'], splash: ['#E53935', '#FB8C00', '#FDD835', '#43A047', '#1E88E5', '#3949AB', '#8E24AA'] };
const MOTIFS = {
  confetti: (c) => `<g fill="${c}"><rect x="6" y="8" width="7" height="3" transform="rotate(30 9 9)"/><rect x="38" y="14" width="7" height="3" transform="rotate(-25 41 15)"/><circle cx="24" cy="34" r="2"/><rect x="44" y="42" width="6" height="3" transform="rotate(60 46 43)"/><circle cx="10" cy="50" r="1.6"/><path d="M30 2l1.6 3.7 3.9 1.3-3.9 1.3L30 12l-1.6-3.7L24.5 7l3.9-1.3z"/><path d="M52 26l1 2.4 2.5.9-2.5.9-1 2.4-1-2.4-2.5-.9 2.5-.9z"/></g>`,
  hearts: (c) => `<g fill="${c}"><path d="M15 24c-6-5-10-8-10-12a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-4 7-10 12z"/><path transform="translate(30 30) scale(.7)" d="M15 24c-6-5-10-8-10-12a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-4 7-10 12z"/></g>`,
  shamrock: (c) => { const s = `<circle cx="15" cy="10" r="4.2"/><circle cx="10.5" cy="16.5" r="4.2"/><circle cx="19.5" cy="16.5" r="4.2"/><path d="M15 16q1 7 5 11" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>`; return `<g fill="${c}">${s}<g transform="translate(30 30) scale(.75)">${s}</g></g>`; },
  stars: (c) => { const s = 'M15 5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L15 19.9 9.1 23l1.2-6.5L5.5 11.9l6.6-.9z'; return `<g fill="${c}"><path d="${s}"/><path transform="translate(32 30) scale(.6)" d="${s}"/><circle cx="48" cy="10" r="1.5"/><circle cx="10" cy="46" r="1.5"/></g>`; },
  rainbow: (_, o) => MULTI.rainbow.map((k, i) => `<rect y="${24 + i * 2}" width="60" height="2" fill="${k}" fill-opacity="${o}"/>`).join(''),
  splash: (_, o) => [[8, 10, 5], [30, 6, 3], [50, 16, 6], [18, 30, 3.5], [42, 38, 5], [10, 52, 4], [32, 52, 2.5]]
    .map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${MULTI.splash[i % 7]}" fill-opacity="${o}"/>`).join(''),
  marigold: (c) => { const f = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<circle cx="${(Math.cos(a * Math.PI / 180) * 5).toFixed(2)}" cy="${(Math.sin(a * Math.PI / 180) * 5).toFixed(2)}" r="3.2"/>`).join('')}<circle r="2.6"/></g>`; return `<g fill="${c}">${f(15, 15, 1)}${f(45, 44, .7)}</g>`; },
  waves: (c) => `<g fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"><path d="M0 15q7.5-7 15 0t15 0 15 0 15 0"/><path d="M0 45q7.5-7 15 0t15 0 15 0 15 0"/></g>`,
  pines: (c) => { const t = 'M15 4l8 13h-4.5l6.5 11H5l6.5-11H7z'; return `<g fill="${c}"><path d="${t}"/><rect x="13.5" y="28" width="3" height="4"/><g transform="translate(32 28) scale(.7)"><path d="${t}"/><rect x="13.5" y="28" width="3" height="4"/></g></g>`; },
  topo: (c) => `<g fill="none" stroke="${c}" stroke-width="1.4"><path d="M8 30c0-12 10-20 22-19s20 9 21 19-9 21-21 21S8 42 8 30z"/><path d="M16 30c0-7 6-12 14-11s12 5 12 11-5 13-13 13-13-6-13-13z"/><path d="M24 30c0-3 3-5 6-5s5 2 5 5-2 6-5 6-6-3-6-6z"/></g>`,
  sun: (c) => `<g fill="${c}" stroke="${c}" stroke-width="1.8" stroke-linecap="round"><circle cx="20" cy="20" r="5.5"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = a * Math.PI / 180; return `<line x1="${(20 + Math.cos(r) * 9).toFixed(1)}" y1="${(20 + Math.sin(r) * 9).toFixed(1)}" x2="${(20 + Math.cos(r) * 13).toFixed(1)}" y2="${(20 + Math.sin(r) * 13).toFixed(1)}"/>`; }).join('')}<circle cx="47" cy="47" r="2"/></g>`,
  rain: (c) => `<g stroke="${c}" stroke-width="2" stroke-linecap="round">${[[8, 4], [28, 14], [48, 6], [18, 34], [40, 30], [6, 50], [32, 52], [52, 44]].map(([x, y]) => `<line x1="${x}" y1="${y}" x2="${x - 3}" y2="${y + 8}"/>`).join('')}</g>`,
  leaves: (c) => { const l = '<path d="M6 26c0-12 9-20 21-20 0 12-9 20-21 20z"/><path d="M8 24L24 9" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1"/>'; return `<g fill="${c}">${l}<g transform="translate(34 30) scale(.7) rotate(40 15 15)">${l}</g></g>`; },
  kites: (c) => `<g fill="${c}"><path d="M15 4l8 10-8 13-8-13z"/><path d="M15 27q-3 5 1 9t-1 10" fill="none" stroke="${c}" stroke-width="1.2"/><path transform="translate(30 26) scale(.6)" d="M15 4l8 10-8 13-8-13z"/></g>`,
  grapes: (c) => `<g fill="${c}">${[[12, 8], [18, 8], [24, 8], [15, 13.5], [21, 13.5], [18, 19]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</g><path d="M28 46q6-6 12 0t12 0" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`,
};

function motifUrl(name, color, opacity) {
  const body = MOTIFS[name](color, opacity);
  const multi = !!MULTI[name];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 60 60"${multi ? '' : ` opacity="${opacity}"`}>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}

// ---------------------------------------------------------------- resolve one event's theme
// Returns { theme, css, warnings, errors }
function resolveTheme(input, presets, where) {
  const errors = [], warnings = [];
  if (!input) return { theme: null, css: '', errors, warnings };
  const preset = input.preset ? presets[input.preset] : {};
  if (input.preset && !preset) { errors.push(`${where}: theme preset "${input.preset}" is not in data/themes.json (${Object.keys(presets).join(', ')})`); return { theme: null, css: '', errors, warnings }; }
  const t = { ...preset, ...input };
  for (const k of ['primary', 'secondary', 'accent', 'light']) if (t[k] && !HEX.test(t[k])) errors.push(`${where}: theme.${k} must be #rrggbb`);
  if (!t.primary || errors.length) return { theme: t, css: '', errors, warnings };
  t.secondary = t.secondary || '#003366'; t.accent = t.accent || t.primary; t.light = t.light || '#f4f6f9';
  if (t.motif && !MOTIFS[t.motif]) errors.push(`${where}: theme motif "${t.motif}" unknown (${Object.keys(MOTIFS).join(', ')})`);

  // Text on primary-coloured buttons and bars: white or dark navy, whichever reads better.
  t.onPrimary = contrast(t.primary, '#ffffff') >= contrast(t.primary, NAVY_DARK) ? '#ffffff' : NAVY_DARK;
  const onPrimaryRatio = contrast(t.primary, t.onPrimary);
  if (onPrimaryRatio < 3) errors.push(`${where}: theme.primary ${t.primary} is too mid-tone for readable button text (${onPrimaryRatio.toFixed(1)}:1, need 3:1)`);
  // Coloured text on the dark hero: first of primary / accent / light that is readable, else white.
  t.onDark = [t.primary, t.accent, t.light].find((c) => contrast(c, NAVY_DARK) >= 4.5) || '#ffffff';

  // Event-first header: the top bar is the theme's dark colour (darkened until white text reads at 7:1),
  // underlined in the first of primary / accent / gold that stands out against it (3:1).
  t.bar = darken(t.secondary, (c) => contrast(c, '#ffffff') >= 7);
  t.barLine = [t.primary, t.accent, '#F8B400'].find((c) => contrast(c, t.bar) >= 3) || '#ffffff';
  // Coloured headings on white and on the light tint: the dark colour, darkened until it reads at 4.5:1 on both.
  t.ink = darken(t.secondary, (c) => contrast(c, '#ffffff') >= 4.5 && contrast(c, t.light) >= 4.5);
  if (t.bar !== t.secondary.toLowerCase()) warnings.push(`${where}: theme.secondary ${t.secondary} darkened to ${t.bar} for the top bar`);

  const [r, g, b] = rgb(t.secondary);
  const vars = {
    '--event-primary': t.primary, '--event-secondary': t.secondary, '--event-accent': t.accent, '--event-light': t.light,
    '--event-on-primary': t.onPrimary, '--event-on-dark': t.onDark, '--event-secondary-rgb': `${r}, ${g}, ${b}`,
    '--event-bar': t.bar, '--event-bar-line': t.barLine, '--event-ink': t.ink,
  };
  // Optional: Register buttons in their own colour, and a warning stripe under the page header
  if (t.button) {
    const on = contrast(t.button, '#ffffff') >= contrast(t.button, NAVY_DARK) ? '#ffffff' : NAVY_DARK;
    if (!HEX.test(t.button) || contrast(t.button, on) < 4.5) errors.push(`${where}: theme.button ${t.button} must be #rrggbb with readable text (4.5:1)`);
    vars['--event-btn'] = t.button; vars['--event-on-btn'] = on;
  }
  if (t.heroStripe) vars['--event-hero-line'] = `repeating-linear-gradient(-55deg,${t.heroStripe[0]} 0 14px,${t.heroStripe[1]} 14px 28px)`;
  if (t.motif && MOTIFS[t.motif]) {
    const op = { rainbow: [0.45, 0.4], splash: [0.22, 0.12] }[t.motif] || [0.1, 0.09];
    vars['--event-motif-hero'] = motifUrl(t.motif, '#ffffff', op[0]);
    vars['--event-motif-tint'] = motifUrl(t.motif, t.primary, op[1]);
  }
  const css = Object.entries(vars).map(([k, v]) => `${k}:${v};`).join('');
  return { theme: t, css, errors, warnings };
}

module.exports = { resolveTheme, contrast, MOTIFS };
