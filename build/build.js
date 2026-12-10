#!/usr/bin/env node
// Ardor Adventures site build. No dependencies: Node 20+ only.
//
//   node build/build.js            build into dist/
//   node build/build.js --strict   also fail on broken internal links (use in CI before deploy)
//   BUILD_DATE=2026-11-20 node build/build.js   pretend it's another day (test status changes)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createEngine } = require('./lib/template');
const { createHelpers } = require('./lib/helpers');
const { loadAll, PAGE_TYPES } = require('./lib/data');
const { validate } = require('./lib/validate');
const { checkCourses } = require('./lib/course-check');
const { courseSheets, crewView } = require('./lib/paper-pages');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.resolve(ROOT, process.env.OUT_DIR || 'dist');
const STRICT = process.argv.includes('--strict');
const t0 = Date.now();

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const walk = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : [p];
}) : [];
const produced = new Set();
const write = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); produced.add(path.resolve(file)); };
const copyDir = (from, to) => {
  for (const f of walk(from)) {
    const dest = path.join(to, path.relative(from, f));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(f, dest);
    produced.add(path.resolve(dest));
  }
};

// ---------------------------------------------------------------- 1. data
const data = loadAll(ROOT);
const { errors, warnings } = validate(data);
warnings.forEach((w) => console.warn('  warn  ' + w));
// Course maps (newest year of each event): real problems print; missing maps and unconfirmed courses are counted
{
  const found = checkCourses(ROOT, data.events, data.today);
  found.filter((c) => c.level === 'warn').forEach((c) => console.warn(`  warn  course ${c.slug}/${c.race}: ${c.text}`));
  const info = found.filter((c) => c.level === 'info');
  if (info.length) console.log(`  note  course maps: ${info.filter((c) => /no course/.test(c.text)).length} races without a map, ${info.filter((c) => /confirmed/.test(c.text)).length} not confirmed for their year (course editor: /tools/course-editor/)`);
}
if (errors.length) { errors.forEach((e) => console.error('  ERROR ' + e)); process.exit(1); }

// ---------------------------------------------------------------- 2. assets
// dist/ is overwritten in place, then files left over from earlier builds are removed
// (deleting the whole folder fails on Windows when a preview server or sync client holds a file).
fs.mkdirSync(DIST, { recursive: true });
copyDir(path.join(ROOT, 'static'), DIST);
copyDir(path.join(SRC, 'css'), path.join(DIST, 'assets/css'));
copyDir(path.join(SRC, 'js'), path.join(DIST, 'assets/js'));
if (fs.existsSync(path.join(ROOT, 'data', 'courses'))) copyDir(path.join(ROOT, 'data', 'courses'), path.join(DIST, 'data/courses'));
// browse-only photo galleries: the photo list per year (written by `npm run photos`)
if (fs.existsSync(path.join(ROOT, 'data', 'photos'))) copyDir(path.join(ROOT, 'data', 'photos'), path.join(DIST, 'data/photos'));

// Cache-busting: {{asset "/assets/css/ardor.css"}} -> /assets/css/ardor.css?v=<hash>
const hashCache = new Map();
const assetUrl = (p) => {
  if (!hashCache.has(p)) {
    const f = path.join(DIST, p);
    hashCache.set(p, fs.existsSync(f) ? `${p}?v=${crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 8)}` : p);
    if (!fs.existsSync(f)) console.warn(`  warn  asset not found: ${p}`);
  }
  return hashCache.get(p);
};

// ---------------------------------------------------------------- 3. templates
const partials = Object.fromEntries(walk(path.join(SRC, 'partials'))
  .filter((f) => f.endsWith('.html'))
  .map((f) => [rel(f).replace(/^src\/partials\//, '').replace(/\.html$/, ''), fs.readFileSync(f, 'utf8')]));
const engine = createEngine({ partials, helpers: createHelpers({ assetUrl }) });
const layout = (name) => fs.readFileSync(path.join(SRC, 'layouts', `${name}.html`), 'utf8');

// Optional JSON front matter on the first line: <!-- {"title": "..."} -->
function readTemplate(file) {
  const src = fs.readFileSync(file, 'utf8');
  const m = src.match(/^\s*<!--\s*(\{[\s\S]*?\})\s*-->\s*\n?/);
  if (!m) return { meta: {}, body: src };
  try { return { meta: JSON.parse(m[1]), body: src.slice(m[0].length) }; }
  catch (e) { throw new Error(`${rel(file)}: bad front matter JSON: ${e.message}`); }
}

const navFor = (url) => data.site.nav.map((item) => ({
  ...item,
  active: item.url === '/' ? url === '/' : url.startsWith(item.url) || (item.children || []).some((c) => url.startsWith(c.url)),
}));

const pagesBuilt = [];
function renderPage({ url, out, body, meta, ctx = {}, file, layoutName = meta.layout || 'base' }) {
  const page = { url, canonical: data.site.url.replace(/\/$/, '') + url, ...meta };
  const context = { site: data.site, data, page, nav: navFor(url), build: { year: data.today.slice(0, 4), today: data.today }, ...ctx };
  try {
    const inner = engine.render(body, context, file);
    const html = engine.render(layout(layoutName), { ...context, body: inner }, `layouts/${layoutName}`);
    write(path.join(DIST, out), html);
    if (!meta.noindex) pagesBuilt.push(url);
  } catch (e) { console.error(`  ERROR rendering ${file} -> ${url}: ${e.message}`); process.exitCode = 1; }
}

// ---------------------------------------------------------------- 4. site pages (src/pages)
for (const file of walk(path.join(SRC, 'pages')).filter((f) => f.endsWith('.html'))) {
  const r = rel(file).replace(/^src\/pages\//, '').replace(/\.html$/, '');
  const url = r === 'index' ? '/' : r === '404' ? '/404.html' : `/${r.replace(/\/index$/, '')}/`;
  const out = url.endsWith('.html') ? url : `${url}index.html`;
  const { meta, body } = readTemplate(file);
  renderPage({ url, out, body, meta, file: rel(file) });
}

// ---------------------------------------------------------------- 5. event pages
for (const ev of data.events) {
  for (const p of ev.pages) {
    const custom = path.join(SRC, 'events', ev.slug, `${p.id}.html`);
    const file = fs.existsSync(custom) ? custom : path.join(SRC, 'events', '_types', `${p.id}.html`);
    const { meta, body } = readTemplate(file);
    const title = p.id === 'overview' ? (ev.seo?.title || `${ev.name} | ${data.site.name}`) : `${p.label} | ${ev.name}`;
    const description = ev.seo?.description || ev.tagline || '';
    const pageMeta = { title, description, ogImage: ev.seo?.ogImage || ev.image, ...(ev.hidden ? { noindex: true } : {}), ...meta };
    const nav = ev.pages.filter((x) => x.inNav !== false).map((x) => ({ ...x, active: x.id === p.id }));
    const ctx = { event: ev, y: ev.year, eventNav: nav, current: { ...p, isOverview: p.id === 'overview' } };
    if (p.id === 'results') {
      // /results/ shows the newest year; its canonical URL is that year's own page
      const ry = ev.resultYears[0];
      Object.assign(ctx, { ry, yearTabs: ev.resultYears.map((r) => ({ ...r, active: r === ry })) });
      ctx.current.label = `${ry.year} Results`;
      pageMeta.canonical = data.site.url.replace(/\/$/, '') + ry.url;
    }
    renderPage({ url: p.url, out: `${p.url}index.html`, body, meta: pageMeta, ctx, file: rel(file) });
    // The check-in kiosk's service worker must sit in the page's own folder to control it offline
    if (p.id === 'check-in') write(path.join(DIST, p.url, 'sw.js'), fs.readFileSync(path.join(SRC, 'js', 'check-in-sw.js'), 'utf8'));
  }

  // Printable course sheets: /events/<slug>/course-maps/print/<race>[-plan-a]/ (one page of paper each)
  if (ev.hasPage['course-maps']) {
    const tpl = path.join(SRC, 'events', '_paper', 'course-sheet.html');
    for (const sheet of courseSheets(ROOT, ev)) {
      const { meta, body } = readTemplate(tpl);
      renderPage({ url: sheet.url, out: `${sheet.url}index.html`, body, file: rel(tpl), ctx: { event: ev, y: ev.year, sheet },
        meta: { title: `${sheet.raceName} course map${sheet.plan ? ` (Plan ${sheet.plan})` : ''} | ${ev.name}`, noindex: true, ...meta } });
    }
  }

  // Crew maps: /events/<slug>/crew/. Unlisted, roles only. On GitHub's builds (staging and production) they appear
  // only when the owner wants them online: "crew": { "online": true }. Locally they always build (marked Draft until approved).
  const crew = ev.year?.crew?.online || !process.env.CI ? crewView(ROOT, ev, ev.year || {}) : null;
  if (crew) {
    const tpl = path.join(SRC, 'events', '_paper', 'crew.html');
    const { meta, body } = readTemplate(tpl);
    renderPage({ url: `${ev.url}crew/`, out: `${ev.url}crew/index.html`, body, file: rel(tpl), ctx: { event: ev, y: ev.year, crew },
      meta: { title: `Crew map | ${ev.name}`, noindex: true, ...meta } });
  }

  // One page per results year: /events/<slug>/results/<year>/
  if (ev.hasPage.results) {
    const custom = path.join(SRC, 'events', ev.slug, 'results.html');
    const file = fs.existsSync(custom) ? custom : path.join(SRC, 'events', '_types', 'results.html');
    const { meta, body } = readTemplate(file);
    const resultsPage = ev.pages.find((x) => x.id === 'results');
    const nav = ev.pages.filter((x) => x.inNav !== false).map((x) => ({ ...x, active: x.id === 'results' }));
    for (const ry of ev.resultYears) {
      const pageMeta = {
        title: `${ry.year} Results | ${ev.name}`,
        description: `${ry.year} ${ev.name} race results${ry.date ? ` (${ry.date})` : ''}, timed by Ardor Adventures.`,
        ogImage: ev.image, ...(ev.hidden ? { noindex: true } : {}), ...meta,
      };
      renderPage({
        url: ry.url, out: `${ry.url}index.html`, body, meta: pageMeta, file: rel(file),
        ctx: { event: ev, y: ev.year, eventNav: nav, current: { ...resultsPage, label: `${ry.year} Results`, isOverview: false }, ry, yearTabs: ev.resultYears.map((r) => ({ ...r, active: r === ry })) },
      });
    }
  }
}

// ---------------------------------------------------------------- 5a. photo search: runner list per year (fetched when the year is switched)
for (const ev of data.events.filter((e) => e.photoSearch)) {
  for (const y of ev.photoSearch.years) write(path.join(DIST, y.runnersFile), JSON.stringify(y.runners));
}

// ---------------------------------------------------------------- 5b. standalone photo pages
// Self-contained HTML (styles and script inlined) for events whose photos are on the Ardor photo service,
// so the page can be uploaded to the current live site before the new site launches: export/events/<slug>/photos/index.html
{
  const EXPORT = path.join(ROOT, 'export');
  const tpl = fs.readFileSync(path.join(SRC, 'standalone', 'photos.html'), 'utf8');
  const inlineCss = fs.readFileSync(path.join(SRC, 'css', 'photos.css'), 'utf8');
  const inlineJs = fs.readFileSync(path.join(SRC, 'js', 'photo-search.js'), 'utf8').replace(/<\//g, '<\\/');
  const faviconData = encodeURIComponent(fs.readFileSync(path.join(ROOT, 'static', 'assets', 'images', 'brand', 'favicon.svg'), 'utf8'));
  for (const ev of data.events.filter((e) => e.photoSearch)) {
    // the old site has no per-year runner files, so the standalone page shows the newest year only
    const ps = ev.photoSearch, single = { ...ps, multiYear: false, config: { ...ps.config, years: { [ps.year]: ps.config.years[ps.year] } } };
    const ctx = { site: data.site, data, event: { ...ev, photoSearch: single }, y: ev.year, build: { year: data.today.slice(0, 4), today: data.today },
      page: { title: `${ev.photoSearch.year} Race Photos | ${ev.name}`, description: `Find your ${ev.name} ${ev.photoSearch.year} race photos by bib number or name.` },
      inlineCss, inlineJs, faviconData };
    try {
      const body = engine.render(tpl, ctx, 'standalone/photos.html');
      const html = engine.render(layout('standalone'), { ...ctx, body }, 'layouts/standalone');
      const out = path.join(EXPORT, 'events', ev.slug, 'photos', 'index.html');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, html);
      console.log(`  standalone photo page: export/events/${ev.slug}/photos/index.html`);
    } catch (e) { console.error(`  ERROR standalone photos ${ev.slug}: ${e.message}`); process.exitCode = 1; }
  }
}

// ---------------------------------------------------------------- 6. machine-readable data
const resultsManifest = {
  generated: new Date().toISOString(),
  events: data.resultsIndex.map((e) => ({ slug: e.slug, name: e.name, url: `${e.url}results/`, years: e.resultYears })),
};
write(path.join(DIST, 'data/results-manifest.json'), JSON.stringify(resultsManifest, null, 2));

// Archived results: published as-is, plus one compact runner-search index across all of them.
// Kids races stay out of the name search (privacy for minors), like bib-only kids photo search.
const runnerIndex = { generated: new Date().toISOString(), events: [], years: 0, rows: [] };
for (const ev of data.events) {
  const archived = ev.resultYears.filter((r) => r.archiveData);
  if (!archived.length) continue;
  const ei = runnerIndex.events.push([ev.slug, ev.name]) - 1;
  for (const ry of archived) {
    runnerIndex.years++;
    write(path.join(DIST, ry.archive), JSON.stringify(ry.archiveData));
    for (const race of ry.archiveData.races) {
      if (/kid|youth|child/i.test(race.name)) continue;
      for (const r of race.results) runnerIndex.rows.push([r.name, ei, Number(ry.year), race.name, r.place || null, r.time || '', r.division || '']);
    }
  }
}
write(path.join(DIST, 'data/runner-index.json'), JSON.stringify(runnerIndex));
write(path.join(DIST, 'data/events.json'), JSON.stringify(data.listed.map((e) => ({
  slug: e.slug, name: e.name, url: e.url, status: e.status, date: e.year.date || null, endDate: e.year.endDate || null,
  location: e.location?.name || null, distances: (e.year.races || []).map((r) => r.name),
  registrationUrl: e.year.registration?.url || null, raceresultEventId: e.year.timing?.raceresultEventId || null,
})), null, 2));

// ---------------------------------------------------------------- 7. server files
const redirects = [...(data.site.redirects || [])];
const hiddenRedirects = [];
for (const ev of data.events) {
  for (const [from, to] of Object.entries(data.site.eventRedirects || {})) redirects.push({ from: ev.url + from, to: ev.url + to });
  // pages an event folded into its overview (e.g. "hidePages": ["schedule"]): old links go to the overview
  for (const id of ev.hidePages || []) { const t = PAGE_TYPES.find((p) => p.id === id); if (t?.path) { redirects.push({ from: ev.url + t.path, to: ev.url }); hiddenRedirects.push({ from: ev.url + t.path, to: ev.url }); } }
}
const htaccess = [
  '# Generated by build/build.js. Edit data/site.json, not this file.',
  '# php -- BEGIN cPanel-generated handler, do not edit',
  '# Kept so the PHP still on the server (SMS webhook, old tools) runs instead of being served as text.',
  '<IfModule mime_module>',
  '  AddHandler application/x-httpd-ea-php82___lsphp .php .php8 .phtml',
  '</IfModule>',
  '# php -- END cPanel-generated handler, do not edit',
  '',
  '# New site pages (index.html) win over old index.php files in the same folder',
  'DirectoryIndex index.html index.php',
  '# Never serve debug pages, config/secret files or dotfiles from the old site',
  '<FilesMatch "^(info|check-dotenv|index-old|config|contact_secrets.*)\\.php$|^\\.(env|git)|\\.(bak|sql|log|ini)$|^messages\\.json$|_(cache|interest)\\.json$|^pfa_logs_">',
  '  Require all denied',
  '</FilesMatch>',
  'ErrorDocument 404 /404.html',
  'Options -Indexes',
  '<IfModule mod_rewrite.c>',
  'RewriteEngine On',
  // Extra domains parked on this hosting (cPanel "Aliases") go straight to their page, before the https step,
  // so http://chakrablast.com is a single hop (https://chakrablast.com still needs the AutoSSL certificate)
  ...(data.site.domainRedirects || []).flatMap((d) => [
    `RewriteCond %{HTTP_HOST} ^(www\\.)?${d.host.replace(/\./g, '\\.')}$ [NC]`,
    `RewriteRule ^ ${d.to} [L,R=301]`,
  ]),
  'RewriteCond %{HTTPS} off',
  'RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]',
  '</IfModule>',
  '<IfModule mod_alias.c>',
  ...redirects.map((r) => `RedirectMatch 301 ^${r.from.replace(/[.+?()[\]^$]/g, '\\$&').replace(/\/$/, '')}/?$ ${r.to}`),
  // old-site folders: everything inside them goes to the new page (first match wins, so specific ones come first)
  ...(data.site.redirectPrefixes || []).map((r) => `RedirectMatch 301 ^${r.from.replace(/[.+?()[\]^$]/g, '\\$&').replace(/\/$/, '')}(/.*)?$ ${r.to}`),
  // old loose pages inside an event folder (results.html, index-post.html, ...) go to that event's page
  // (never index.html: Apache requests it internally to show the folder, which would loop)
  'RedirectMatch 301 ^/events/([a-z0-9-]+)/(?!index\\.html$)[^/]+\\.(html|php)$ /events/$1/',
  '</IfModule>',
  '<IfModule mod_expires.c>',
  'ExpiresActive On',
  'ExpiresByType text/css "access plus 1 year"',
  'ExpiresByType application/javascript "access plus 1 year"',
  'ExpiresByType image/webp "access plus 1 month"',
  'ExpiresByType image/jpeg "access plus 1 month"',
  'ExpiresByType image/png "access plus 1 month"',
  'ExpiresByType text/html "access plus 0 seconds"',
  'ExpiresByType application/json "access plus 5 minutes"',
  '</IfModule>',
  'AddType image/webp .webp',
  'AddType application/geo+json .geojson',
  '',
].join('\n');
// ---------------------------------------------------------------- staging only: race-day hub demo
// The hub's pages at /hub-demo/, running on demo.js (in-browser stand-in for the hub server),
// so they can be tried from anywhere. Never built for production.
if (data.site.staging) {
  const HUB = path.join(ROOT, 'raceday', 'hub');
  const out = path.join(DIST, 'hub-demo');
  const v = Date.now().toString(36);
  const pages = { 'index.html': 'index.html', 'tablet.html': 'tablet.html', 'screen.html': 'screen.html', 'names.html': 'names.html', 'control.html': 'control.html' };
  for (const f of fs.readdirSync(path.join(HUB, 'public'))) {
    const src = path.join(HUB, 'public', f);
    if (f === 'flyover.html') continue; // needs the photo and terrain files on the Hub PC, so it isn't part of the demo
    if (pages[f]) {
      let html = fs.readFileSync(src, 'utf8')
        .replace(/(["'(])\/static\/([^"')?]+)/g, `$1/hub-demo/static/$2?v=${v}`)
        .replace(/href="\/(tablet|screen|names|control)"/g, 'href="/hub-demo/$1.html"')
        .replace('<head>', `<head>\n<meta name="robots" content="noindex">\n<script src="/hub-demo/static/demo.js?v=${v}"></script>`);
      if (f === 'index.html') html = html.replace('<div class="wrap">', '<div class="wrap">\n  <p style="background:#fff2cc;padding:.8rem 1rem;border-radius:.6rem">Demo: last year’s Resolution Run runners, finishes replaying 30× fast. Open the pages in separate tabs; they work together. Staff PIN: <b>demo</b>. <a href="#" onclick="hubDemoReset();return false">Start over</a></p>');
      write(path.join(out, f), html);
    } else write(path.join(out, 'static', f), fs.readFileSync(src));
  }
  write(path.join(out, 'static', 'demo.js'), fs.readFileSync(path.join(HUB, 'demo', 'demo.js')));
  console.log('  staging: race-day hub demo at /hub-demo/');
}

write(path.join(DIST, '.htaccess'), data.site.staging
  ? htaccess + '\n# Staging: keep search engines out\n<IfModule mod_headers.c>\n  Header set X-Robots-Tag "noindex, nofollow"\n</IfModule>\n'
    + (process.env.STAGING_HTPASSWD
      // cPanel "Directory Privacy" password file, so every upload keeps staging password-protected
      // only over HTTPS: plain http is redirected first, so the password is never sent unencrypted
      ? `\n# Staging: password protection (HTTPS only; http is redirected above)\n<If "%{HTTPS} == 'on'">\n  AuthType Basic\n  AuthName "Ardor staging"\n  AuthUserFile "${process.env.STAGING_HTPASSWD}"\n  Require valid-user\n</If>\n`
      : '')
  : htaccess);
// AWS hosting (S3 + CloudFront): the same rules as .htaccess, as a CloudFront Function. Not uploaded to S3.
{
  const { cloudfrontFunction } = require('./lib/cloudfront');
  const code = cloudfrontFunction({
    exact: [...(data.site.redirects || []), ...hiddenRedirects],
    events: data.site.eventRedirects || {},
    prefixes: data.site.redirectPrefixes || [],
    canonicalHost: data.site.staging ? '' : new URL(data.site.url).host,
    basicAuth: data.site.staging ? process.env.STAGING_BASIC_AUTH || null : null,
  });
  const kb = Buffer.byteLength(code) / 1024;
  if (kb > 10) { console.error(`CloudFront function is ${kb.toFixed(1)} KB (limit 10 KB)`); process.exitCode = 1; }
  write(path.join(DIST, '_cloudfront', 'function.js'), code);
  console.log(`  CloudFront function: ${kb.toFixed(1)} KB`);
}
const base = data.site.url.replace(/\/$/, '');
write(path.join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pagesBuilt.filter((u) => !u.endsWith('.html')).sort().map((u) => `  <url><loc>${base}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
write(path.join(DIST, 'robots.txt'), data.site.staging
  ? 'User-agent: *\nDisallow: /\n'   // staging is never indexed
  : `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);

// ---------------------------------------------------------------- 8. link check
const redirectSources = new Set(redirects.map((r) => r.from.replace(/\/?$/, '/')));
const passthrough = data.site.linkCheckIgnore || [];
const broken = [];
for (const file of walk(DIST).filter((f) => f.endsWith('.html'))) {
  const html = fs.readFileSync(file, 'utf8');
  for (const [, href] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    if (href.startsWith('//') || passthrough.some((p) => href.startsWith(p))) continue;
    const target = path.join(DIST, decodeURI(href));
    const ok = fs.existsSync(target) && (fs.statSync(target).isFile() || fs.existsSync(path.join(target, 'index.html')));
    if (!ok && !redirectSources.has(href.replace(/\/?$/, '/'))) broken.push(`${rel(file).replace(/^dist/, '')} -> ${href}`);
  }
}
const uniqueBroken = [...new Set(broken)];
if (uniqueBroken.length) {
  console[STRICT ? 'error' : 'warn'](`  ${STRICT ? 'ERROR' : 'warn '} ${uniqueBroken.length} broken internal link(s):`);
  uniqueBroken.slice(0, 40).forEach((b) => console.warn('        ' + b));
  if (STRICT) process.exitCode = 1;
}

// ---------------------------------------------------------------- 9. remove stale files
let stale = 0;
for (const f of walk(DIST)) {
  if (!produced.has(path.resolve(f))) { try { fs.unlinkSync(f); stale++; } catch (e) { console.warn(`  warn  could not remove stale ${rel(f)}: ${e.code}`); } }
}
const pruneEmpty = (dir) => { for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory()) { const p = path.join(dir, d.name); pruneEmpty(p); if (!fs.readdirSync(p).length) try { fs.rmdirSync(p); } catch (e) { /* locked: harmless */ } } };
pruneEmpty(DIST);
if (stale) console.log(`  removed ${stale} stale file(s)`);

const counts = data.events.reduce((n, e) => n + e.pages.length, 0);
console.log(`Built ${pagesBuilt.length} pages (${counts} event pages, ${data.events.length} events) for ${data.today} in ${Date.now() - t0} ms -> dist/`);
