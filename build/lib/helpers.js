// Template helpers. Anything returning HTML must escape its input first.
'use strict';
const { escapeHtml, safe } = require('./template');

const SAFE_URL = /^(https?:\/\/|\/|#|mailto:|tel:)/i;

// Inline "markdown-lite" for content fields edited in the CMS:
//   **bold**, *italic*, [text](url). Everything else is escaped.
function inline(text) {
  let s = escapeHtml(text);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const u = url.replace(/&amp;/g, '&');
    if (!SAFE_URL.test(u)) return label;
    const ext = /^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : '';
    return `<a href="${escapeHtml(u)}"${ext}>${label}</a>`;
  });
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  return s;
}

// Block version: blank line = new paragraph, lines starting with "- " = list.
function block(text) {
  if (text == null) return '';
  const src = Array.isArray(text) ? text.join('\n\n') : String(text);
  return src.trim().split(/\n\s*\n/).map((chunk) => {
    const lines = chunk.split('\n');
    if (lines.every((l) => /^\s*-\s+/.test(l))) {
      return '<ul>' + lines.map((l) => `<li>${inline(l.replace(/^\s*-\s+/, ''))}</li>`).join('') + '</ul>';
    }
    return `<p>${inline(lines.join(' '))}</p>`;
  }).join('\n');
}

// "2026-11-26" -> Date at UTC midnight (dates are calendar dates, not instants)
const parseDay = (d) => { const [y, m, day] = String(d).split('-').map(Number); return new Date(Date.UTC(y, m - 1, day)); };
const fmt = (d, opts) => (d ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(parseDay(d)) : '');

// "09:20" -> "9:20 AM"
function time(t) {
  if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return t || '';
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}

const ICONS = {
  facebook: 'M14 8h3V4h-3c-2.8 0-4 1.7-4 4.3V10H7v4h3v8h4v-8h3l1-4h-4V8.6c0-.4.3-.6.6-.6z',
  instagram: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.3 5.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM16.5 2h-9A5.5 5.5 0 0 0 2 7.5v9A5.5 5.5 0 0 0 7.5 22h9a5.5 5.5 0 0 0 5.5-5.5v-9A5.5 5.5 0 0 0 16.5 2zm3.7 14.5a3.7 3.7 0 0 1-3.7 3.7h-9a3.7 3.7 0 0 1-3.7-3.7v-9a3.7 3.7 0 0 1 3.7-3.7h9a3.7 3.7 0 0 1 3.7 3.7z',
  youtube: 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15.1V8.9l5.8 3.1z',
};

function createHelpers({ assetUrl }) {
  return {
    md: (t) => safe(inline(t)),
    mdBlock: (t) => safe(block(t)),
    date: (d) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
    dateShort: (d) => fmt(d, { month: 'short', day: 'numeric', year: 'numeric' }),
    monthDay: (d) => fmt(d, { month: 'short', day: 'numeric' }),
    month: (d) => fmt(d, { month: 'short' }),
    day: (d) => fmt(d, { day: 'numeric' }),
    time,
    // "2027-01-02T07:00:00-08:00" -> "7:00 AM" (the clock time as written, no time-zone conversion)
    timeOf: (iso) => { const m = /T(\d{2}):(\d{2})/.exec(iso || ''); if (!m) return ''; const h = +m[1]; return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`; },
    money: (n) => (n == null ? '' : `$${Number(n).toFixed(Number(n) % 1 ? 2 : 0)}`),
    join: (arr, sep = ', ') => (Array.isArray(arr) ? arr.join(sep) : ''),
    json: (v) => safe(JSON.stringify(v ?? null).replace(/</g, '\\u003c')),
    asset: (p) => assetUrl(p),
    lower: (s) => String(s ?? '').toLowerCase(),
    heroFor: (ev, pageId) => (ev && (ev.pageHeroes?.[pageId] || ev.hero || ev.image)) || '/assets/images/brand/yaquina-head-hero.webp',
    icon: (name) => safe(ICONS[name] ? `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${ICONS[name]}"/></svg>` : ''),
  };
}

module.exports = { createHelpers, inline, block, parseDay, time };
