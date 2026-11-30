// Bujo · mes listes — l'appli du téléphone.
// Les listes viennent de Bujo (ordinateur) via un fichier chiffré dans un dépôt GitHub privé.
// Ici on coche, on ajoute, on retire ; tout est renvoyé chiffré et Bujo le récupère.
import { deriveKey, fingerprint, header, merge, open, sealText, openText, seal, unb64url, SYNC_PATH } from "./core.js";

const $app = document.getElementById("app");
const LS_CONFIG = "bujo-poche-config";
const LS_CACHE = "bujo-poche-cache";
const LS_LIST = "bujo-poche-liste";

// ---------- Petits outils ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
const lsGet = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k) || "null");
  } catch {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* stockage plein ou bloqué */
  }
};
const toB64 = (text) => btoa(unescape(encodeURIComponent(text)));
const fromB64 = (b) => decodeURIComponent(escape(atob(b.replace(/\s/g, ""))));

// Clé de chiffrement gardée dans le navigateur du téléphone (non exportable : illisible même par cette page).
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("bujo-poche", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("k");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function keyGet() {
  try {
    const db = await idb();
    return await new Promise((res) => {
      const q = db.transaction("k").objectStore("k").get("key");
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    });
  } catch {
    return null;
  }
}
async function keySet(v) {
  const db = await idb();
  await new Promise((res, rej) => {
    const t = db.transaction("k", "readwrite");
    v ? t.objectStore("k").put(v, "key") : t.objectStore("k").delete("key");
    t.oncomplete = res;
    t.onerror = () => rej(t.error);
  });
}

// ---------- GitHub (seulement le fichier chiffré) ----------
async function gh(cfg, token, method, body) {
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${SYNC_PATH}`, {
    method,
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}
const errText = (status) =>
  status === 401 ? "Clé d’accès refusée (expirée ?) : reliez de nouveau le téléphone depuis Bujo." : status === 404 ? "Rien à synchroniser pour l’instant : ouvrez Bujo sur l’ordinateur." : status === 403 ? "Accès refusé au dépôt." : `Erreur ${status}`;

// ---------- État ----------
const S = {
  cfg: lsGet(LS_CONFIG), // { owner, repo, tokenEnc: {iv,data}, salt, iter }
  key: null,
  token: null,
  data: null, // état partagé (déchiffré)
  remoteFp: null, // empreinte de la dernière version lue / envoyée
  sha: null,
  status: "idle", // idle | sync | offline | error
  error: "",
  list: lsGet(LS_LIST),
  editing: false,
  pushTimer: null,
  busy: false,
  again: false,
};

/** Sauvegarde locale chiffrée (pour fonctionner sans réseau). */
async function saveCache() {
  if (!S.key || !S.data) return;
  const enc = await sealText(S.key, JSON.stringify({ data: S.data, sha: S.sha, remoteFp: S.remoteFp }));
  lsSet(LS_CACHE, enc);
}
async function loadCache() {
  const enc = lsGet(LS_CACHE);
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

/** Lit le fichier, fusionne avec les changements faits ici, renvoie si besoin. */
async function sync() {
  if (!S.key || !S.token) return;
  if (S.busy) return void (S.again = true);
  S.busy = true;
  setStatus("sync");
  try {
    const r = await gh(S.cfg, S.token, "GET");
    if (!r.ok) throw Object.assign(new Error(errText(r.status)), { status: r.status });
    const text = fromB64(r.data.content);
    const h = header(text);
    if (h.salt !== S.cfg.salt || (h.iter ?? 0) !== (S.cfg.iter ?? 0)) {
      // Le mot de passe du téléphone a changé sur l'ordinateur : il faut le retaper.
      await logoutKey("Le mot de passe du téléphone a changé : entrez le nouveau.");
      return;
    }
    const remote = await open(S.key, text);
    const merged = S.data ? merge(S.data, remote, remote) : remote;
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
    render();
    if (S.again) {
      S.again = false;
      setTimeout(sync, 300);
    }
  }
}
async function push() {
  S.data.updatedAt = Date.now();
  const text = await seal(S.key, S.cfg.salt, S.data, S.cfg.iter);
  const w = await gh(S.cfg, S.token, "PUT", { message: "Bujo (téléphone) : listes", content: toB64(text), sha: S.sha });
  if (w.status === 409 || w.status === 422) {
    // Bujo a écrit entre-temps : on relit puis on refusionne.
    S.again = true;
    return;
  }
  if (!w.ok) throw Object.assign(new Error(errText(w.status)), { status: w.status });
  S.sha = w.data?.content?.sha;
  S.remoteFp = fingerprint(S.data);
}
/** Après une modification ici : enregistré tout de suite sur le téléphone, envoyé un instant après. */
function changed() {
  S.data.updatedAt = Date.now();
  saveCache();
  render();
  clearTimeout(S.pushTimer);
  S.pushTimer = setTimeout(sync, 1200);
}
function setStatus(s, err = "") {
  S.status = s;
  S.error = err;
  const el = document.querySelector(".status");
  if (el) el.outerHTML = statusHtml();
}
const pending = () => S.data && S.remoteFp !== fingerprint(S.data);

// ---------- Connexion ----------
async function connect(cfgIn, token, password) {
  // Lit le fichier pour connaître le sel, puis vérifie le mot de passe.
  const r = await gh(cfgIn, token, "GET");
  if (!r.ok) throw new Error(errText(r.status));
  const text = fromB64(r.data.content);
  const h = header(text);
  const key = await deriveKey(password, h.salt, h.iter);
  const data = await open(key, text); // erreur si mauvais mot de passe
  const tokenEnc = await sealText(key, token);
  S.cfg = { owner: cfgIn.owner, repo: cfgIn.repo, tokenEnc, salt: h.salt, iter: h.iter };
  lsSet(LS_CONFIG, S.cfg);
  await keySet(key);
  S.key = key;
  S.token = token;
  S.data = data;
  S.sha = r.data.sha;
  S.remoteFp = fingerprint(data);
  await saveCache();
}
async function logoutKey(msg) {
  await keySet(null);
  S.key = null;
  S.token = null;
  S.relink = msg;
  render();
}
function forgetAll() {
  if (!confirm("Déconnecter ce téléphone ? Les listes restent dans Bujo ; il faudra relier le téléphone de nouveau.")) return;
  keySet(null);
  lsSet(LS_CONFIG, null);
  lsSet(LS_CACHE, null);
  lsSet(LS_LIST, null);
  location.replace(location.pathname);
}

// ---------- Thème (couleurs choisies dans Bujo) ----------
function applyTheme() {
  const t = S.data?.theme;
  if (!t) return;
  const r = document.documentElement.style;
  r.setProperty("--bg", t.bg);
  r.setProperty("--surface", t.surface);
  r.setProperty("--ink", t.ink);
  r.setProperty("--muted", t.muted);
  r.setProperty("--accent", t.accent);
  r.setProperty("--accent-text", t.accentText);
  r.setProperty("--line", t.line);
  (t.pops || []).forEach((c, i) => r.setProperty(`--pop${i + 1}`, c));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.accent);
}

// ---------- Affichage ----------
const badge = `<span class="badge"><span>b</span></span>`;
function statusHtml() {
  const map = {
    sync: ["sync", "↻ synchronisation…"],
    offline: ["offline", pending() ? "hors ligne · envoyé dès que possible" : "hors ligne"],
    error: ["error", `⚠ ${esc(S.error)}`],
    idle: ["ok", pending() ? "↻ en attente d’envoi" : "✓ à jour"],
  };
  const [k, txt] = map[S.status] ?? map.idle;
  return `<button class="status ${k}" data-act="sync">${txt}</button>`;
}

function render() {
  applyTheme();
  if (!S.cfg || !S.key) return renderSetup();
  const lists = [...(S.data?.lists ?? [])].sort((a, b) => a.order - b.order);
  if (!lists.find((l) => l.id === S.list)) S.list = lists[0]?.id ?? null;
  const items = (S.data?.items ?? []).filter((i) => i.listId === S.list);
  const todo = items.filter((i) => !i.done).sort((a, b) => a.order - b.order);
  const done = items.filter((i) => i.done).sort((a, b) => a.order - b.order);
  const count = (id) => (S.data?.items ?? []).filter((i) => i.listId === id && !i.done).length;
  const row = (i) => `
    <li class="item ${i.done ? "done" : ""}" data-id="${i.id}">
      <button class="tick" data-act="toggle" data-id="${i.id}" aria-label="${i.done ? "Décocher" : "Cocher"}"><span></span></button>
      <span class="txt" data-act="toggle" data-id="${i.id}">${esc(i.text)}</span>
      ${S.editing ? `<button class="del" data-act="del" data-id="${i.id}" aria-label="Retirer">✕</button>` : ""}
    </li>`;
  $app.innerHTML = `
    <header class="top">
      ${badge}
      <div class="titles"><h1>Mes listes</h1><span class="script">dans ma poche</span></div>
      <button class="icon" data-act="menu" aria-label="Menu">⋯</button>
    </header>
    <div class="bar">${statusHtml()}<button class="edit ${S.editing ? "on" : ""}" data-act="edit">${S.editing ? "Terminé" : "Modifier"}</button></div>
    <nav class="tabs">${lists
      .map((l) => `<button class="tab ${l.id === S.list ? "on" : ""}" data-act="list" data-id="${l.id}">${esc(l.icon)} ${esc(l.name)}${count(l.id) ? `<b>${count(l.id)}</b>` : ""}</button>`)
      .join("")}</nav>
    <main>
      ${
        !lists.length
          ? `<p class="empty">Aucune liste à cocher pour l’instant. Créez-en une dans Bujo (Listes), elle arrivera ici.</p>`
          : `<ul class="items">${todo.map(row).join("") || `<li class="empty">Rien à prendre 🎉</li>`}</ul>
      ${
        done.length
          ? `<details class="basket" ${done.length < 8 ? "open" : ""}><summary>Dans le panier · ${done.length}</summary>
             <ul class="items">${done.map(row).join("")}</ul>
             <div class="basket-actions"><button data-act="uncheck">Tout décocher</button><button data-act="clear">Retirer les cochés</button></div></details>`
          : ""
      }`
      }
    </main>
    ${lists.length ? `<form class="add" data-act="add"><input name="t" placeholder="Ajouter… (plusieurs : virgules)" autocomplete="off" enterkeyhint="done" /><button aria-label="Ajouter">+</button></form>` : ""}
    <div class="menu" hidden>
      <button data-act="sync">↻ Synchroniser maintenant</button>
      <button data-act="logout">Déconnecter ce téléphone</button>
      <button data-act="close">Fermer</button>
    </div>`;
}

function renderSetup() {
  const hash = new URLSearchParams(location.hash.slice(1));
  let fromQr = null;
  try {
    if (hash.get("c")) fromQr = JSON.parse(unb64url(hash.get("c")));
  } catch {
    fromQr = null;
  }
  const known = S.cfg && !S.key; // déjà relié, clé oubliée (nouveau mot de passe)
  $app.innerHTML = `
    <div class="setup">
      <div class="hero">${badge}<h1>Bujo</h1><span class="script">dans ma poche</span></div>
      <form class="card" data-act="connect">
        ${S.relink ? `<p class="note">${esc(S.relink)}</p>` : ""}
        ${
          fromQr || known
            ? `<p>Entrez le <b>mot de passe du téléphone</b> choisi dans Bujo (Réglages → Téléphone).</p>`
            : `<p>Dans Bujo sur l’ordinateur : <b>Réglages → Téléphone → Relier mon téléphone</b>, puis scannez le QR code avec l’appareil photo.</p>
               <details><summary>Ou relier à la main</summary>
                 <input name="owner" placeholder="Compte GitHub" autocapitalize="off" />
                 <input name="repo" placeholder="Dépôt des données (ex. bujo-donnees)" autocapitalize="off" />
                 <input name="token" placeholder="Clé d’accès GitHub" autocapitalize="off" />
               </details>`
        }
        <input name="pw" type="password" placeholder="Mot de passe du téléphone" autocomplete="current-password" ${fromQr || known ? "autofocus" : ""} />
        <button class="primary">Ouvrir mes listes</button>
        <p class="err" hidden></p>
        <p class="fine">Les listes sont chiffrées avec ce mot de passe : GitHub ne voit qu’un contenu illisible.</p>
      </form>
    </div>`;
  $app.querySelector("form").__qr = fromQr;
}

// ---------- Actions ----------
function itemsOf(listId) {
  return (S.data?.items ?? []).filter((i) => i.listId === listId);
}
function touch(i, patch) {
  Object.assign(i, patch, { updatedAt: Date.now() });
}
function removeItems(ids) {
  const now = Date.now();
  S.data.tombstones = { ...(S.data.tombstones || {}) };
  for (const id of ids) S.data.tombstones[id] = now;
  S.data.items = S.data.items.filter((i) => !ids.includes(i.id));
}

$app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.tagName === "FORM") return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const menu = $app.querySelector(".menu");
  if (act === "toggle") {
    const i = S.data.items.find((x) => x.id === id);
    if (i) touch(i, { done: !i.done });
    if (navigator.vibrate) navigator.vibrate(8);
    changed();
  } else if (act === "del") {
    removeItems([id]);
    changed();
  } else if (act === "list") {
    S.list = id;
    lsSet(LS_LIST, id);
    render();
  } else if (act === "edit") {
    S.editing = !S.editing;
    render();
  } else if (act === "uncheck") {
    itemsOf(S.list).filter((i) => i.done).forEach((i) => touch(i, { done: false }));
    changed();
  } else if (act === "clear") {
    const ids = itemsOf(S.list).filter((i) => i.done).map((i) => i.id);
    if (ids.length && confirm(`Retirer les ${ids.length} articles cochés ?`)) {
      removeItems(ids);
      changed();
    }
  } else if (act === "sync") {
    if (menu) menu.hidden = true;
    sync();
  } else if (act === "menu") {
    menu.hidden = !menu.hidden;
  } else if (act === "close") {
    menu.hidden = true;
  } else if (act === "logout") {
    forgetAll();
  }
});

$app.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.dataset.act === "add") {
    const parts = f.t.value.split(/\n|,(?=\s*\S)/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    let order = Math.max(0, ...itemsOf(S.list).map((i) => i.order ?? 0)) + 1;
    for (const text of parts) S.data.items.push({ id: uid(), listId: S.list, text, done: false, order: order++, updatedAt: Date.now() });
    f.t.value = "";
    changed();
    setTimeout(() => $app.querySelector(".add input")?.focus(), 0);
    return;
  }
  if (f.dataset.act === "connect") {
    const err = f.querySelector(".err");
    const btn = f.querySelector("button.primary");
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = "Ouverture…";
    try {
      const pw = f.pw.value;
      if (S.cfg && !f.__qr) {
        // Déjà relié : clé à refaire (mot de passe changé).
        const tmp = await deriveKey(pw, S.cfg.salt, S.cfg.iter);
        const token = await openText(tmp, S.cfg.tokenEnc.iv, S.cfg.tokenEnc.data).catch(() => null);
        if (!token) throw new Error("Le jeton ne s’ouvre plus avec ce mot de passe : reliez le téléphone avec le QR code.");
        await connect(S.cfg, token, pw);
      } else {
        const q = f.__qr ?? { o: f.owner?.value.trim(), r: f.repo?.value.trim(), t: f.token?.value.trim() };
        if (!q.o || !q.r || !q.t) throw new Error("Scannez le QR code affiché par Bujo (Réglages → Téléphone).");
        await connect({ owner: q.o, repo: q.r }, q.t, pw);
      }
      S.relink = "";
      history.replaceState(null, "", location.pathname); // la clé d'accès ne reste pas dans l'adresse
      render();
    } catch (ex) {
      err.textContent = ex instanceof TypeError ? "Pas de connexion Internet pour la première ouverture." : ex.message;
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = "Ouvrir mes listes";
    }
  }
});

// ---------- Démarrage ----------
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (location.hash.includes("c=")) {
    // Nouveau lien (QR) : on repart de zéro pour ce téléphone.
    S.key = null;
  } else if (S.cfg) {
    S.key = await keyGet();
    if (S.key) {
      try {
        S.token = await openText(S.key, S.cfg.tokenEnc.iv, S.cfg.tokenEnc.data);
      } catch {
        S.key = null;
      }
    }
    await loadCache();
  }
  render();
  if (S.key) sync();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && sync());
  window.addEventListener("online", () => sync());
  setInterval(() => document.visibilityState === "visible" && sync(), 30000);
}
start();
