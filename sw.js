// Bujo dans ma poche — fonctionne sans réseau.
// L'appli elle-même est gardée en cache ; les données (api.github.com) ne passent jamais par ce cache.
const CACHE = "bujo-poche-v43";
const SHELL = ["./", "index.html", "style.css", "app.js", "guard.js", "boot.js", "store.js", "core.js", "stickers.js", "agenda-style.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "dm-serif-display.woff2", "nahla-script.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
// Réseau d'abord (pour recevoir les mises à jour), cache si hors ligne.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // « no-cache » : toujours demander au site s'il y a plus récent (sinon le navigateur garde l'ancien fichier jusqu'à 10 min).
  const fresh = e.request.mode === "navigate" ? fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }) : fetch(e.request, { cache: "no-cache" });
  e.respondWith(
    fresh
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))),
  );
});
