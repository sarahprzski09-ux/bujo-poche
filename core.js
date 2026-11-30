// Bujo — cœur de la synchronisation chiffrée avec le téléphone.
// Partagé par l'application (ordinateur) et la page du téléphone : même chiffrement, même fusion.
//
// Le fichier stocké sur GitHub est une « enveloppe » JSON :
//   { v: 1, kdf: "pbkdf2-sha256", iter, salt, iv, data }   (data = contenu chiffré AES-256-GCM)
// La clé vient du « mot de passe du téléphone » (PBKDF2, 600 000 tours). Sans lui, le fichier est illisible.

export const SYNC_PATH = "bujo/courses.json";
export const ITERATIONS = 600000;
const TOMBSTONE_DAYS = 60;

const te = new TextEncoder();
const td = new TextDecoder();

export function b64(bytes) {
  let s = "";
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(str) {
  const s = atob(str);
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}
/** Base64 utilisable dans une adresse (QR code). */
export const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));

export const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));

/** Clé AES à partir du mot de passe (non exportable). */
export async function deriveKey(password, saltB64, iter = ITERATIONS) {
  const base = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: iter },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function sealText(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, te.encode(text));
  return { iv: b64(iv), data: b64(data) };
}
export async function openText(key, iv, data) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(data));
  return td.decode(plain);
}

/** Chiffre l'état partagé dans une enveloppe (texte JSON à enregistrer sur GitHub). */
export async function seal(key, saltB64, state, iter = ITERATIONS) {
  const { iv, data } = await sealText(key, JSON.stringify(state));
  return JSON.stringify({ v: 1, kdf: "pbkdf2-sha256", iter, salt: saltB64, iv, data });
}
/** Lit l'en-tête d'une enveloppe (sel, nombre de tours) sans la déchiffrer. */
export function header(text) {
  const e = JSON.parse(text);
  if (e.v !== 1 || !e.salt || !e.iv || !e.data) throw new Error("Fichier de synchronisation inconnu");
  return e;
}
/** Déchiffre une enveloppe ; erreur si le mot de passe ne correspond pas. */
export async function open(key, text) {
  const e = header(text);
  try {
    return JSON.parse(await openText(key, e.iv, e.data));
  } catch {
    throw new Error("Mot de passe du téléphone incorrect");
  }
}

/**
 * Fusion de deux états partagés.
 * État : { updatedAt, theme?, lists: [{id,name,icon,order}], items: [{id,listId,text,done,order,updatedAt}], tombstones: {id: date} }
 * - les listes viennent de l'ordinateur (`listsFrom`) ;
 * - pour chaque article, la modification la plus récente gagne ;
 * - un article supprimé (pierre tombale plus récente que sa dernière modification) disparaît.
 */
export function merge(a, b, listsFrom) {
  const now = Date.now();
  const tomb = {};
  for (const t of [a?.tombstones ?? {}, b?.tombstones ?? {}])
    for (const [id, ts] of Object.entries(t)) if (now - ts < TOMBSTONE_DAYS * 864e5) tomb[id] = Math.max(tomb[id] ?? 0, ts);
  const lists = (listsFrom ?? a ?? b)?.lists ?? [];
  const ok = new Set(lists.map((l) => l.id));
  const items = new Map();
  for (const src of [a?.items ?? [], b?.items ?? []])
    for (const it of src) {
      const cur = items.get(it.id);
      if (!cur || (it.updatedAt ?? 0) > (cur.updatedAt ?? 0)) items.set(it.id, it);
    }
  const out = [...items.values()].filter((it) => ok.has(it.listId) && !((tomb[it.id] ?? 0) >= (it.updatedAt ?? 0)));
  return {
    updatedAt: Math.max(a?.updatedAt ?? 0, b?.updatedAt ?? 0),
    theme: (listsFrom ?? a ?? b)?.theme,
    lists,
    items: out,
    tombstones: tomb,
  };
}

/** Empreinte du contenu (pour savoir s'il faut renvoyer le fichier). */
export function fingerprint(s) {
  const items = [...(s?.items ?? [])].sort((x, y) => (x.id < y.id ? -1 : 1)).map((i) => [i.id, i.listId, i.text, !!i.done, i.order, i.updatedAt]);
  const lists = (s?.lists ?? []).map((l) => [l.id, l.name, l.icon, l.order]);
  const tomb = Object.keys(s?.tombstones ?? {}).sort();
  return JSON.stringify([lists, items, tomb, s?.theme ?? null]);
}
