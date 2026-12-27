// Bujo — cœur de la synchronisation chiffrée avec le téléphone.
// Partagé par l'application (ordinateur) et l'appli du téléphone : même chiffrement, même fusion.
//
// Fichiers stockés dans le dépôt GitHub privé (tous chiffrés, illisibles sans le mot de passe du téléphone) :
//   bujo/bujo.json         l'état partagé (textes, dates, listes… sans les images)
//   bujo/img-xxxx.json     paquets d'images réduites (affiches, moodboards), jamais modifiés une fois créés
// Chaque fichier est une « enveloppe » JSON : { v: 1, kdf: "pbkdf2-sha256", iter, salt, iv, data } (AES-256-GCM).
// La clé vient du « mot de passe du téléphone » (PBKDF2, 600 000 tours).

export const SYNC_PATH = "bujo/bujo.json";
export const ITERATIONS = 600000;
const TOMBSTONE_DAYS = 60;

/** Rubriques partagées avec le téléphone (ni contacts, ni argent, ni papiers & santé). */
export const COLLS = ["todos", "events", "listGroups", "lists", "listItems", "journal", "dayLogs", "projects", "maintenance", "deck", "dayMarks", "screen", "screenActions", "warranties", "photos"];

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
/** Texte ⇄ base64 (contenu des fichiers GitHub). */
export const textToB64 = (text) => b64(te.encode(text));
export const b64ToText = (s) => td.decode(unb64(s.replace(/\s/g, "")));

export const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));
export const randomName = () => [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");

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

/** Chiffre un objet dans une enveloppe (texte JSON à enregistrer sur GitHub). */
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

/** Date de dernière modification d'un élément. */
export const stampOf = (it) => it?.updatedAt ?? it?.createdAt ?? 0;

/**
 * Fusion de deux états partagés.
 * État : { v: 2, updatedAt, theme, tags, images, bundles, colls: { todos: [...], ... }, tombstones: { id: date } }
 * - pour chaque élément, la modification la plus récente gagne (à égalité : `a`) ;
 * - un élément supprimé (pierre tombale plus récente que sa dernière modification) disparaît ;
 * - thème, étiquettes et index des images viennent de l'ordinateur (`base`).
 */
export function merge(a, b, base) {
  const now = Date.now();
  const tomb = {};
  for (const t of [a?.tombstones ?? {}, b?.tombstones ?? {}])
    for (const [id, ts] of Object.entries(t)) if (now - ts < TOMBSTONE_DAYS * 864e5) tomb[id] = Math.max(tomb[id] ?? 0, ts);
  const colls = {};
  for (const k of COLLS) {
    const m = new Map();
    for (const src of [a?.colls?.[k] ?? [], b?.colls?.[k] ?? []])
      for (const it of src) {
        const cur = m.get(it.id);
        if (!cur || stampOf(it) > stampOf(cur)) m.set(it.id, it);
      }
    colls[k] = [...m.values()].filter((it) => !((tomb[it.id] ?? 0) >= stampOf(it)));
  }
  const from = base ?? a ?? b;
  return {
    v: 2,
    updatedAt: Math.max(a?.updatedAt ?? 0, b?.updatedAt ?? 0),
    theme: from?.theme,
    tags: from?.tags ?? [],
    prefs: from?.prefs ?? {},
    images: from?.images ?? {},
    bundles: from?.bundles ?? {},
    colls,
    tombstones: tomb,
  };
}

/** Empreinte du contenu (pour savoir s'il faut renvoyer le fichier). */
export function fingerprint(s) {
  if (!s) return "";
  const colls = COLLS.map((k) => [...(s.colls?.[k] ?? [])].sort((x, y) => (x.id < y.id ? -1 : 1)).map((i) => [i.id, stampOf(i)]));
  const tomb = Object.keys(s.tombstones ?? {}).sort();
  const img = Object.entries(s.images ?? {}).sort();
  return JSON.stringify([colls, tomb, img, Object.keys(s.bundles ?? {}).sort(), s.theme ?? null, s.tags ?? [], s.prefs ?? {}]);
}
/** Empreinte d'une seule rubrique (contenu complet). */
export const collPrint = (list) => JSON.stringify([...(list ?? [])].sort((x, y) => (x.id < y.id ? -1 : 1)));
