#!/usr/bin/env node
// Local preview of dist/ (no dependencies).  node build/serve.js [port]
// Also serves the course editor at /tools/course-editor/ (this computer only; never deployed).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.xml': 'application/xml',
  '.txt': 'text/plain', '.geojson': 'application/geo+json', '.gpx': 'application/gpx+xml', '.woff2': 'font/woff2',
};

// /data/live/ only exists on AWS (written every 5 minutes by the ArdorStartList Lambda): fetch it from the live site
// (CloudFront's own address, so it works even where DNS still points at the old host)
const LIVE = process.env.LIVE_ORIGIN || 'https://d2i4vjmtu3f6zo.cloudfront.net';

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  // Course editor (local only): the page lives in build/tools/course-editor/, its save API in build/tools/editor-api.js
  if (p.startsWith('/api/editor/')) return require('./tools/editor-api')(req, res, url);
  if (p === '/tools/course-editor') { res.writeHead(301, { Location: p + '/' }); return res.end(); }
  if (p.startsWith('/tools/course-editor/')) {
    const TOOL = path.join(__dirname, 'tools', 'course-editor');
    const tf = path.normalize(path.join(TOOL, p.slice('/tools/course-editor/'.length) || 'index.html'));
    if (!tf.startsWith(TOOL) || !fs.existsSync(tf) || fs.statSync(tf).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(tf).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    return fs.createReadStream(tf).pipe(res);
  }
  if (p.startsWith('/data/live/') && !fs.existsSync(path.join(DIST, p))) {
    return require('https').get(LIVE + p, (up) => {
      res.writeHead(up.statusCode, { 'Content-Type': up.headers['content-type'] || TYPES['.json'], 'Cache-Control': 'no-store' });
      up.pipe(res);
    }).on('error', () => { res.writeHead(502); res.end(); });
  }
  let file = path.normalize(path.join(DIST, p));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!p.endsWith('/')) { res.writeHead(301, { Location: p + '/' }); return res.end(); }
    file = path.join(file, 'index.html');
  }
  if (!fs.existsSync(file)) {
    res.writeHead(404, { 'Content-Type': TYPES['.html'] });
    return res.end(fs.existsSync(path.join(DIST, '404.html')) ? fs.readFileSync(path.join(DIST, '404.html')) : 'Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${PORT}/  (use 127.0.0.1, not localhost: RACE|RESULT embeds treat localhost as their own dev server)`));
