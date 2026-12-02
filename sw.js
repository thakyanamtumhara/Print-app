var CACHE = 'print-app';
var V = '2026.12.02.11';
var BASE = self.registration.scope;
var SHELL = [
  '',
  'index.html',
  'styles.css?v=' + V,
  'app.js?v=' + V,
  'remote.js?v=' + V,
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'vendor/pdf.min.js?v=3.11.174',
  'vendor/pdf.worker.min.js?v=3.11.174'
].map(function (p) { return BASE + p; });

function fill(cache, reload) {
  return Promise.all(SHELL.map(function (u) {
    return fetch(u, { cache: reload ? 'reload' : 'default' }).then(function (r) {
      if (r && r.ok) return cache.put(u, r);
    }).catch(function () {});
  }));
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return fill(c, true); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () {
    return caches.open(CACHE).then(function (c) {
      return c.keys().then(function (reqs) {
        return Promise.all(reqs.filter(function (r) { return SHELL.indexOf(r.url) < 0; }).map(function (r) { return c.delete(r); }));
      });
    });
  }));
  self.clients.claim();
});

self.addEventListener('message', function (e) {
  if (!e.data || e.data.type !== 'refresh') return;
  var port = e.ports && e.ports[0];
  e.waitUntil(caches.open(CACHE).then(function (c) { return fill(c, true); }).then(function () {
    if (port) port.postMessage('ok');
  }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/version\.json$/.test(url.pathname)) return;
  var isPage = req.mode === 'navigate';
  var keyUrl = isPage ? BASE : req.url;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(keyUrl).then(function (hit) {
      var fromNet = function () {
        return fetch(req).then(function (r) {
          if (r && r.ok && r.type === 'basic') c.put(keyUrl, r.clone());
          return r;
        });
      };
      if (hit) {
        if (isPage) e.waitUntil(fromNet().catch(function () {}));
        return hit;
      }
      return fromNet().catch(function () { return isPage ? c.match(BASE) : Response.error(); });
    });
  }));
});
