/*
 * Commander Swipe service worker (cycle 71): keeps a copy of the page's own files so the installed app opens
 * with no connection.
 *
 * Network first: every load asks the site, so a new version goes live on the next load; the saved copy is only
 * the fallback when the site can't be reached. Only this site's own files are handled. Card data and images
 * (Scryfall, EDHREC) pass straight through, so with no connection the page opens but can't fetch cards.
 *
 * Other apps share this github.io address, so the cache name keeps the "cs-" prefix, and only "cs-shell-"
 * caches are ever deleted here.
 */
var CACHE = "cs-shell-v9"; // Keep the scoring helpers with their page.
var SHELL = [
  "./",
  "core.js?v=101",
  "manifest.webmanifest",
  "data/card_tags.json",
  "data/axes.json",
  "data/blend.json",
  "data/closers.json", // cycle 89
  "fonts/figtree.woff2",
  "icons/icon.svg",
  "icons/icon-192.png",
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(function (c) {
        return c.addAll(SHELL);
      })
      .then(function () {
        return self.skipWaiting();
      }),
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) {
              return k.indexOf("cs-shell-") === 0 && k !== CACHE;
            })
            .map(function (k) {
              return caches.delete(k);
            }),
        );
      })
      .then(function () {
        return self.clients.claim();
      }),
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Scryfall, EDHREC and the rest: not ours to keep
  // cycle 75: the per-commander tables live in another repo on this address; they pass straight through (never
  // saved here), so a missing one is a plain 404 and the page keeps today's order
  if (url.pathname.indexOf(new URL(self.registration.scope).pathname) !== 0) return;
  e.respondWith(
    fetch(req)
      .then(function (res) {
        if (res && res.ok && res.type === "basic") {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) {
            c.put(req, copy);
          });
        }
        return res;
      })
      .catch(function () {
        // no connection: the saved copy, with or without its ?v= tag; a page load falls back to the page itself
        return caches
          .match(req)
          .then(function (hit) {
            return hit || caches.match(req, { ignoreSearch: true });
          })
          .then(function (hit) {
            if (hit) return hit;
            if (req.mode === "navigate") return caches.match("./");
            return Response.error();
          });
      }),
  );
});
