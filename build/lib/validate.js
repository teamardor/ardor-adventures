// Checks data before anything is rendered. Errors stop the build; warnings print.
'use strict';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const STATUSES = ['cancelled', 'postponed', 'sold-out', 'upcoming', 'registration', 'race-week', 'race-day', 'post-race', 'tba'];
// Anything that looks like a credential must never land in public data.
const SECRET_KEY = /(secret|token|password|apikey|api_key)/i;
const RR_KEYED_URL = /api\.raceresult\.com\/\d+\/[A-Z0-9]{20,}/;

function validate(data) {
  const errors = [], warnings = [];
  const slugs = new Set();

  const scanSecrets = (obj, where) => {
    JSON.stringify(obj, (k, v) => {
      // Mapbox public tokens (pk.) are designed to be in web pages; secret ones (sk.) never are
      if (k === 'publicToken') {
        if (v == null || v === '') return v;   // no token configured: maps fall back, nothing secret here
        if (typeof v !== 'string' || !/^pk\./.test(v)) errors.push(`${where}: publicToken must be a Mapbox public token (pk.); never use a secret sk. token`);
        return v;
      }
      if (k && SECRET_KEY.test(k)) errors.push(`${where}: key "${k}" looks like a secret; secrets belong in the AWS API, not in data/`);
      if (typeof v === 'string' && RR_KEYED_URL.test(v)) errors.push(`${where}: RACE|RESULT URL with an API key; store only raceresultEventId`);
      return v;
    });
  };

  for (const ev of data.events) {
    const w = ev._file;
    if (!ev.slug || !SLUG.test(ev.slug)) errors.push(`${w}: "slug" must be lower-case-with-dashes`);
    if (`${ev.slug}.json` !== w.split(/[\\/]/).pop()) errors.push(`${w}: file name must match slug "${ev.slug}"`);
    if (slugs.has(ev.slug)) errors.push(`${w}: duplicate slug ${ev.slug}`);
    slugs.add(ev.slug);
    if (!ev.name) errors.push(`${w}: "name" is required`);
    if (ev.statusOverride && !STATUSES.includes(ev.statusOverride)) errors.push(`${w}: statusOverride must be one of ${STATUSES.join(', ')}`);
    if (!Object.keys(ev.years).length) warnings.push(`${w}: no years yet`);
    for (const [yr, y] of Object.entries(ev.years)) {
      const at = `${w} years.${yr}`;
      if (!/^\d{4}$/.test(yr)) errors.push(`${at}: year keys must be 4 digits`);
      for (const f of ['date', 'endDate']) if (y[f] && !DATE.test(y[f])) errors.push(`${at}.${f}: use YYYY-MM-DD`);
      if (y.date && !y.date.startsWith(yr)) warnings.push(`${at}: date ${y.date} is not in ${yr}`);
      const rr = y.timing?.raceresultEventId;
      if (rr != null && !Number.isInteger(rr)) errors.push(`${at}.timing.raceresultEventId must be a number`);
      for (const s of y.sponsors || []) {
        const id = typeof s === 'string' ? s : s.id;
        if (!data.sponsors[id]) errors.push(`${at}: unknown sponsor "${id}" (add it to data/sponsors.json)`);
      }
      for (const r of y.races || []) {
        if (!r.id || !r.name) errors.push(`${at}: every race needs "id" and "name"`);
        if (r.start && !/^\d{1,2}:\d{2}$/.test(r.start)) errors.push(`${at} race ${r.id}: start must be HH:MM (24h)`);
      }
    }
    if (ev.theme?.primary && !/^#[0-9a-f]{6}$/i.test(ev.theme.primary)) errors.push(`${w}: theme.primary must be #rrggbb`);
    if (ev.needsReview) warnings.push(`${w}: needsReview: ${ev.needsReview}`);
    scanSecrets(ev, w);
  }
  scanSecrets(data.site, 'data/site.json');
  return { errors, warnings };
}

module.exports = { validate };
