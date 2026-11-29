// Check-in kiosk service worker: lets the kiosk open with no internet.
// The build copies this file next to each /events/<slug>/check-in/ page.
// Network first (so updates arrive when online), cached copy if the network is down or slower than 3 s.
// Runner data never passes through here: it lives only in the tablet's local storage.
var CACHE = 'ardor-checkin-v1';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async function () {
    var cached = await caches.match(req);
    var net = fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      return res;
    });
    if (!cached) return net;
    net.catch(function () {});
    return Promise.race([net, new Promise(function (r) { setTimeout(function () { r(cached); }, 3000); })])
      .catch(function () { return cached; });
  })());
});
