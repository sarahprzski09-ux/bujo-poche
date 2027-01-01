// Bujo dans ma poche — fonctionne sans réseau.
// L'appli elle-même est gardée en cache ; les données (api.github.com) ne passent jamais par ce cache.
const CACHE = "bujo-poche-v85";
const SHELL = ["./", "index.html", "style.css", "app.js", "guard.js", "boot.js", "store.js", "core.js", "stickers.js", "agenda-style.js", "cycle.js", "task-reminders.js", "ambiance.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "dm-serif-display.woff2", "nahla-script.woff2"];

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

// ---------- Rappels ----------
// Le service Cloudflare envoie seulement un « réveil » vide. Le texte du rappel est ici, chiffré :
// on l'ouvre avec la clé du téléphone (gardée dans ce téléphone) et on l'affiche.
const NEUTRAL = { title: "🌙 Bujo", body: "Un rappel pour toi : ouvre Bujo pour le voir." };
function idbGet(key) {
  return new Promise((res) => {
    const r = indexedDB.open("bujo-poche", 2);
    r.onerror = () => res(null);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains("k")) r.result.createObjectStore("k");
      if (!r.result.objectStoreNames.contains("b")) r.result.createObjectStore("b");
    };
    r.onsuccess = () => {
      try {
        const q = r.result.transaction("k").objectStore("k").get(key);
        q.onsuccess = () => res(q.result ?? null);
        q.onerror = () => res(null);
      } catch {
        res(null);
      }
    };
  });
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function dueReminders() {
  const key = await idbGet("key");
  const rem = await idbGet("rem");
  if (!key || !rem) return [];
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(rem.iv) }, key, unb64(rem.data));
  const list = JSON.parse(new TextDecoder().decode(plain));
  const now = Date.now();
  // Arrivés à l'heure (le service réveille à la minute près ; un peu de marge pour un téléphone en veille).
  return list.filter((r) => r.at <= now + 90_000 && r.at > now - 30 * 60_000);
}
self.addEventListener("push", (e) => {
  e.waitUntil(
    (async () => {
      let list = [];
      try {
        list = await dueReminders();
      } catch {
        list = [];
      }
      const shown = await self.registration.getNotifications().catch(() => []);
      const seen = new Set(shown.map((n) => n.tag));
      const fresh = list.filter((r) => !seen.has(r.id)).slice(0, 4);
      if (!fresh.length) return self.registration.showNotification(NEUTRAL.title, { body: NEUTRAL.body, icon: "icon-192.png", badge: "icon-192.png", tag: "bujo" });
      for (const r of fresh) await self.registration.showNotification(r.title, { body: r.body, icon: "icon-192.png", badge: "icon-192.png", tag: r.id });
    })(),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      const c = cs.find((x) => x.url.startsWith(self.registration.scope));
      return c ? c.focus() : self.clients.openWindow("./");
    }),
  );
});
