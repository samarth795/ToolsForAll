/* ToolsForAll service worker.
   Build stamps in a cache version that includes the
   tool count + a content hash (e.g. toolsforall-346-ab12cd34), so every
   deploy with new tools/code gets a fresh cache and old caches are dropped.
   Strategy: cache-first for /assets/* (versioned by the cache name),
   network-first for pages with cache fallback (offline support).
   Only same-origin GET requests are handled; /api/* and cross-origin
   CDN/model downloads always go straight to the network. */
"use strict";
var CACHE = "__TFA_CACHE_VERSION__";
var PRECACHE = [
  "/",
  "/guides/",
  "/share/",
  "/manifest.webmanifest",
  "/assets/style.css",
  "/assets/core.js",
  "/assets/home.js",
  "/assets/coffee.js",
  "/assets/favicon.svg",
  "/assets/icon-192.png",
  "/assets/icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      /* add() one by one so a single 404 never blocks installation */
      return Promise.all(PRECACHE.map(function (url) {
        return cache.add(url).catch(function () { /* optional asset */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE && key.indexOf("toolsforall-") === 0) return caches.delete(key);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function cacheable(response) {
  return response && response.ok && response.type === "basic";
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; /* CDN/models: network only */
  if (url.pathname.indexOf("/api/") === 0 || url.pathname === "/sw.js") return;

  if (url.pathname.indexOf("/assets/") === 0) {
    /* cache-first: assets only change when the cache version changes */
    event.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (cacheable(res)) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        });
      })
    );
    return;
  }

  /* pages + everything else same-origin: network-first, cache fallback */
  event.respondWith(
    fetch(req).then(function (res) {
      if (cacheable(res)) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        if (req.mode === "navigate") return caches.match("/");
        return new Response("Offline", { status: 503, statusText: "Offline" });
      });
    })
  );
});
