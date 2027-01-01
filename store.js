// Bujo dans ma poche — données du téléphone : connexion, chiffrement, synchronisation, images.
// Tout est déchiffré ici, sur le téléphone. GitHub ne reçoit que des fichiers chiffrés.
import { b64ToText, deriveKey, fingerprint, header, merge, open, openText, seal, sealText, textToB64, SYNC_PATH } from "./core.js";

const LS_CONFIG = "bujo-poche-config";
const LS_CACHE = "bujo-poche-cache2";

// ---------- Petits outils ----------
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
export const lsGet = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) || "null");
  } catch {
    return null;
  }
};
export const lsSet = (k, v) => {
  try {
    v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* stockage plein ou bloqué */
  }
};

// IndexedDB : la clé de chiffrement (non exportable) et les paquets d'images (toujours chiffrés).
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("bujo-poche", 2);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains("k")) r.result.createObjectStore("k");
      if (!r.result.objectStoreNames.contains("b")) r.result.createObjectStore("b");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbGet(store, key) {
  try {
    const db = await idb();
    return await new Promise((res) => {
      const q = db.transaction(store).objectStore(store).get(key);
      q.onsuccess = () => res(q.result ?? null);
      q.onerror = () => res(null);
    });
  } catch {
    return null;
  }
}
async function dbSet(store, key, v) {
  try {
    const db = await idb();
    await new Promise((res, rej) => {
      const t = db.transaction(store, "readwrite");
      v == null ? t.objectStore(store).delete(key) : t.objectStore(store).put(v, key);
      t.oncomplete = res;
      t.onerror = () => rej(t.error);
    });
  } catch {
    /* stockage indisponible */
  }
}
async function dbClear(store) {
  try {
    const db = await idb();
    await new Promise((res) => {
      const t = db.transaction(store, "readwrite");
      t.objectStore(store).clear();
      t.oncomplete = res;
      t.onerror = res;
    });
  } catch {
    /* rien à effacer */
  }
}

// ---------- GitHub (seulement les fichiers chiffrés de Bujo) ----------
async function gh(cfg, token, method, path, body) {
  const url = method === "BLOB" ? `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/blobs/${path}` : `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;
  const res = await fetch(url, {
    method: method === "BLOB" ? "GET" : method,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}
/** Lit le fichier principal (y compris au-delà de 1 Mo). */
async function readMain(cfg, token) {
  const r = await gh(cfg, token, "GET", SYNC_PATH);
  if (r.ok && !r.data?.content && r.data?.sha && r.data?.size > 0) {
    const b = await gh(cfg, token, "BLOB", r.data.sha);
    if (!b.ok) return b;
    return { ok: true, status: 200, data: { sha: r.data.sha, content: b.data.content } };
  }
  return r;
}
export const errText = (status) =>
  status === 401
    ? "Clé d’accès refusée (expirée ?) : reliez de nouveau le téléphone depuis Bujo."
    : status === 404
      ? "Rien à afficher pour l’instant : ouvrez Bujo (à jour) sur l’ordinateur."
      : status === 403
        ? "Accès refusé au dépôt."
        : `Erreur ${status}`;

// ---------- État ----------
export const S = {
  cfg: lsGet(LS_CONFIG), // { owner, repo, tokenEnc: {iv,data}, salt, iter }
  key: null,
  token: null,
  data: null, // état partagé (déchiffré)
  remoteFp: null,
  sha: null,
  status: "idle", // idle | sync | offline | error
  error: "",
  relink: "",
  busy: false,
  again: false,
  pushTimer: null,
};
let onChange = () => {};
let onStatus = () => {};
export function bind(render, status) {
  onChange = render;
  onStatus = status;
}

// Copie locale chiffrée de tout l'état. Gardée dans IndexedDB (plusieurs centaines de Mo) et non plus
// dans le localStorage (≈ 5 Mo) : avec des photos, la copie dépassait la place et n'était plus enregistrée.
let cacheBusy = null;
let cacheAgain = false;
async function saveCache() {
  if (!S.key || !S.data) return;
  if (cacheBusy) {
    cacheAgain = true;
    return cacheBusy;
  }
  cacheBusy = (async () => {
    do {
      cacheAgain = false;
      const enc = await sealText(S.key, JSON.stringify({ data: S.data, sha: S.sha, remoteFp: S.remoteFp }));
      await dbSet("k", "cache", enc);
    } while (cacheAgain);
    if (localStorage.getItem(LS_CACHE)) lsSet(LS_CACHE, null); // ancienne copie (localStorage) : libérée
  })().finally(() => (cacheBusy = null));
  return cacheBusy;
}
async function loadCache() {
  const enc = (await dbGet("k", "cache")) || lsGet(LS_CACHE);
  if (!enc || !S.key) return;
  try {
    const c = JSON.parse(await openText(S.key, enc.iv, enc.data));
    S.data = c.data;
    S.sha = c.sha;
    S.remoteFp = c.remoteFp;
  } catch {
    /* ancienne clé : ignoré */
  }
}
function setStatus(s, err = "") {
  S.status = s;
  S.error = err;
  onStatus();
}
export const pending = () => !!S.data && S.remoteFp !== fingerprint(S.data);

/** Lit le fichier, fusionne avec les changements faits ici, renvoie si besoin. */
export async function sync() {
  if (!S.key || !S.token) return;
  if (S.busy) return void (S.again = true);
  S.busy = true;
  setStatus("sync");
  try {
    const r = await readMain(S.cfg, S.token);
    if (!r.ok) throw Object.assign(new Error(errText(r.status)), { status: r.status });
    const text = b64ToText(r.data.content);
    const h = header(text);
    if (h.salt !== S.cfg.salt || (h.iter ?? 0) !== (S.cfg.iter ?? 0)) {
      await logoutKey("Le mot de passe du téléphone a changé : entrez le nouveau.");
      return;
    }
    const remote = await open(S.key, text);
    if (remote.v !== 2) throw new Error("Mettez Bujo à jour sur l’ordinateur, puis ouvrez-le une fois.");
    const merged = S.data?.v === 2 ? merge(S.data, remote, remote) : remote;
    S.sha = r.data.sha;
    const changed = fingerprint(merged) !== fingerprint(remote);
    S.data = merged;
    S.remoteFp = fingerprint(remote);
    if (changed) await push();
    else S.remoteFp = fingerprint(merged);
    await saveCache();
    setStatus("idle");
  } catch (e) {
    if (e instanceof TypeError || !navigator.onLine) setStatus("offline");
    else setStatus("error", e.message);
  } finally {
    S.busy = false;
    onChange();
    if (S.again) {
      S.again = false;
      setTimeout(sync, 300);
    }
  }
}
async function push() {
  S.data.updatedAt = Date.now();
  const text = await seal(S.key, S.cfg.salt, S.data, S.cfg.iter);
  const w = await gh(S.cfg, S.token, "PUT", SYNC_PATH, { message: "Bujo (téléphone)", content: textToB64(text), sha: S.sha });
  if (w.status === 409 || w.status === 422) {
    S.again = true; // l'ordinateur a écrit entre-temps : on relit puis on refusionne
    return;
  }
  if (!w.ok) throw Object.assign(new Error(errText(w.status)), { status: w.status });
  S.sha = w.data?.content?.sha;
  S.remoteFp = fingerprint(S.data);
}
/** Après une modification ici : gardé tout de suite sur le téléphone, envoyé un instant après. */
function changed() {
  S.data.updatedAt = Date.now();
  saveCache();
  onChange();
  clearTimeout(S.pushTimer);
  S.pushTimer = setTimeout(sync, 1200);
}

// ---------- Modifications ----------
export const coll = (k) => S.data?.colls?.[k] ?? [];
export const find = (k, id) => coll(k).find((x) => x.id === id);
/** Ajoute ou remplace un élément (daté maintenant). */
export function put(k, item) {
  const it = { ...item, updatedAt: Date.now() };
  if (!it.createdAt) it.createdAt = Date.now();
  const list = coll(k);
  const i = list.findIndex((x) => x.id === it.id);
  S.data.colls[k] = i >= 0 ? list.map((x) => (x.id === it.id ? it : x)) : [...list, it];
  changed();
  return it;
}
export const patch = (k, id, p) => {
  const cur = find(k, id);
  if (cur) put(k, { ...cur, ...p });
};
export function remove(k, ids) {
  ids = [].concat(ids);
  const now = Date.now();
  S.data.tombstones = { ...(S.data.tombstones || {}) };
  for (const id of ids) S.data.tombstones[id] = now;
  S.data.colls[k] = coll(k).filter((x) => !ids.includes(x.id));
  changed();
}

// ---------- Rappels (texte des prochains jours, chiffré, lu par le service de notifications du téléphone) ----------
let remKey = "";
/** Garde, chiffré avec la clé du téléphone, le texte des rappels envoyé par l'ordinateur. */
export async function saveReminders(list) {
  if (!S.key) return;
  const k = JSON.stringify(list ?? []);
  if (k === remKey) return;
  remKey = k;
  await dbSet("k", "rem", await sealText(S.key, k));
}

// ---------- Petits secrets de ce téléphone (ex. clé Bingers), chiffrés avec la clé du téléphone ----------
export async function saveSecret(name, value) {
  if (!S.key) return false;
  await dbSet("k", "sec-" + name, value ? await sealText(S.key, String(value)) : null);
  return true;
}
export async function loadSecret(name) {
  if (!S.key) return "";
  try {
    const enc = await dbGet("k", "sec-" + name);
    return enc ? await openText(S.key, enc.iv, enc.data) : "";
  } catch {
    return "";
  }
}

// ---------- Images (paquets chiffrés, gardés sur le téléphone) ----------
const imgs = new Map(); // id → image (adresse « blob: » légère, pas l'image entière dans la page)
const loading = new Set();
/** Une image « data: » devient une adresse « blob: » : la page reste légère, même avec des centaines d'affiches. */
function toUrl(src) {
  if (typeof src !== "string" || !src.startsWith("data:")) return src;
  try {
    const comma = src.indexOf(",");
    const head = src.slice(5, comma);
    const mime = head.split(";")[0] || "image/jpeg";
    const bin = head.includes(";base64") ? atob(src.slice(comma + 1)) : decodeURIComponent(src.slice(comma + 1));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([u8], { type: mime }));
  } catch {
    return src;
  }
}
// Plusieurs paquets d'images arrivent souvent d'un coup : un seul nouveau dessin pour tous.
let imgRedraw = 0;
const redrawSoon = () => {
  clearTimeout(imgRedraw);
  imgRedraw = setTimeout(() => onChange(), 120);
};
/** Image d'une référence « img:… » (chargée en arrière-plan si besoin). */
export function image(ref) {
  if (!ref?.startsWith("img:")) return "";
  const id = ref.slice(4);
  if (imgs.has(id)) return imgs.get(id);
  const bundle = S.data?.images?.[id];
  if (bundle && !loading.has(bundle)) loadBundle(bundle);
  return "";
}
async function loadBundle(name) {
  loading.add(name);
  try {
    const sha = S.data?.bundles?.[name];
    if (!sha) return;
    let text = await dbGet("b", name);
    if (!text && S.token) {
      const r = await gh(S.cfg, S.token, "BLOB", sha);
      if (!r.ok) throw new Error();
      text = b64ToText(r.data.content);
      await dbSet("b", name, text);
    }
    if (!text) throw new Error();
    const pack = await open(S.key, text);
    for (const [id, src] of Object.entries(pack)) if (!imgs.has(id)) imgs.set(id, toUrl(src));
    redrawSoon();
  } catch {
    setTimeout(() => loading.delete(name), 30000); // nouvel essai plus tard
    return;
  }
}

// ---------- Connexion ----------
export async function connect(cfgIn, token, password) {
  const r = await readMain(cfgIn, token);
  if (!r.ok) throw new Error(errText(r.status));
  const text = b64ToText(r.data.content);
  const h = header(text);
  const key = await deriveKey(password, h.salt, h.iter);
  const data = await open(key, text); // erreur si mauvais mot de passe
  if (data.v !== 2) throw new Error("Mettez Bujo à jour sur l’ordinateur, puis ouvrez-le une fois.");
  const tokenEnc = await sealText(key, token);
  S.cfg = { owner: cfgIn.owner, repo: cfgIn.repo, tokenEnc, salt: h.salt, iter: h.iter };
  lsSet(LS_CONFIG, S.cfg);
  await dbSet("k", "key", key);
  await dbClear("b");
  S.key = key;
  S.token = token;
  S.data = data;
  S.sha = r.data.sha;
  S.remoteFp = fingerprint(data);
  S.relink = "";
  await saveCache();
}
/** Relie de nouveau (mot de passe du téléphone changé) avec le jeton déjà gardé. */
export async function reconnect(password) {
  // Mot de passe changé pendant que l'appli était ouverte : la clé d'accès est encore en mémoire.
  if (S.token) return connect(S.cfg, S.token, password);
  const tmp = await deriveKey(password, S.cfg.salt, S.cfg.iter);
  const token = await openText(tmp, S.cfg.tokenEnc.iv, S.cfg.tokenEnc.data).catch(() => null);
  if (!token) throw new Error("Bujo ne retrouve pas sa clé d’accès avec ce mot de passe : collez le lien du QR code (Réglages → Téléphone sur l’ordinateur).");
  await connect(S.cfg, token, password);
}
/** Le mot de passe du téléphone est-il le bon ? (sans rien changer) */
export async function checkPassword(password) {
  if (!S.cfg?.tokenEnc || !password) return false;
  const tmp = await deriveKey(password, S.cfg.salt, S.cfg.iter);
  return !!(await openText(tmp, S.cfg.tokenEnc.iv, S.cfg.tokenEnc.data).catch(() => null));
}
async function logoutKey(msg) {
  await dbSet("k", "key", null);
  S.key = null; // la clé d'accès reste en mémoire : le nouveau mot de passe suffit pour reprendre
  S.relink = msg;
  onChange();
}
export async function forgetAll() {
  await dbSet("k", "key", null);
  await dbSet("k", "cache", null);
  await dbClear("b");
  lsSet(LS_CONFIG, null);
  lsSet(LS_CACHE, null);
  lsSet("bujo-poche-cache", null);
  lsSet("bujo-poche-nav", null);
  location.replace(location.pathname);
}

/** Au démarrage : clé gardée sur le téléphone, puis données de la dernière fois (hors ligne). */
export async function restore() {
  lsSet("bujo-poche-cache", null); // ancienne version (listes seules)
  if (location.hash.includes("c=")) return; // nouveau lien (QR) : on repart de zéro
  if (!S.cfg) return;
  S.key = await dbGet("k", "key");
  if (!S.key) return;
  try {
    S.token = await openText(S.key, S.cfg.tokenEnc.iv, S.cfg.tokenEnc.data);
  } catch {
    S.key = null;
    return;
  }
  await loadCache();
}
