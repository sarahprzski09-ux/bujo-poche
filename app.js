// Bujo dans ma poche — l'appli du téléphone.
// Aujourd'hui · Agenda · Listes · Journal & ma journée · Projets & appart, synchronisés (chiffrés) avec Bujo sur l'ordinateur.
import { unb64url } from "./core.js";
import { stickerSvg } from "./stickers.js";
import { taskReminders } from "./task-reminders.js";
import { AMBIANCES, FONT_DUOS, genPalette, photoColors, photoStart } from "./ambiance.js";
import { computeCycle, CYCLE_DEFAULT, REGLES } from "./cycle.js";
// Dans l'appli Android (coque Capacitor) : modules du téléphone (notifications, empreinte, partage).
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
// Version de l'appli (la même que le cache de sw.js) : une plus récente en ligne → rechargement.
const APP_VERSION = "bujo-poche-v96";
const NEWS_ID = "2026-12-28d";
const plug = (n) => window.Capacitor?.Plugins?.[n];
// Lecteur de QR code : seulement dans une appli Android assez récente pour le contenir.
const CAN_SCAN = NATIVE && !!window.Capacitor?.isPluginAvailable?.("CapacitorBarcodeScanner");
// Coller sans passer par le clavier (le presse-papiers du clavier n'arrive pas toujours dans l'appli).
const CAN_CLIP = NATIVE && !!window.Capacitor?.isPluginAvailable?.("Clipboard");
const PASTE_BTN = (sel) => (NATIVE || navigator.clipboard?.readText ? `<button type="button" class="paste-btn" data-paste="${esc(sel)}" aria-label="Coller">📋 Coller</button>` : "");
async function readClipboard() {
  if (CAN_CLIP) return String((await plug("Clipboard").read())?.value ?? "");
  return navigator.clipboard.readText();
}
/** Bouton « Coller » : le texte copié arrive à l'endroit du curseur, sans faire perdre la place. */
async function pasteFrom(btn) {
  const box = btn.closest("section, .sheet, form, .jw") ?? document;
  const ta = box.querySelector(btn.dataset.paste);
  if (!ta) return;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? start;
  let text = "";
  try {
    text = await readClipboard();
  } catch {
    return toast(NATIVE && !CAN_CLIP ? "Installe la dernière appli Bujo pour coller avec ce bouton." : "Bujo ne peut pas lire le presse-papiers : appui long dans le texte, puis « Coller ».");
  }
  if (!text) return toast("Rien à coller : copie d’abord un texte.");
  const t = ta.isConnected ? ta : box.querySelector(btn.dataset.paste) ?? document.querySelector(btn.dataset.paste);
  if (!t) return;
  t.setRangeText(text, Math.min(start, t.value.length), Math.min(end, t.value.length), "end");
  t.dispatchEvent(new Event("input", { bubbles: true }));
  t.focus();
  vibrate();
}
import { DAY_MARKS, dayMarkId, DOMAINS, domainIcons, EXTRA_COLORS, markIcons, PATTERNS, patternCss, setMarkConfig, workOff } from "./agenda-style.js";
import { S, bind, checkPassword, connect, coll, find, forgetAll, image, loadSecret, lsGet, lsSet, patch, pending, put, reconnect, remove, restore, saveReminders, saveSecret, sync, uid } from "./store.js";

const $app = document.getElementById("app");
const $sheet = document.getElementById("sheet");
// Le bouton garde le curseur dans le texte (pas de perte de place ni de redessin entre-temps).
for (const root of [$app, $sheet])
  root.addEventListener("pointerdown", (e) => {
    const b = e.target.closest?.("[data-paste]");
    if (!b) return;
    e.preventDefault();
    void pasteFrom(b);
  });

// ---------- Petits outils ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pad = (n) => String(n).padStart(2, "0");
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const today = () => isoOf(new Date());
const addDays = (iso, n) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
const addMonths = (iso, n) => {
  const d = dateOf(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return isoOf(d);
};
const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);
const fmtDay = (iso) => dateOf(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const fmtShort = (iso) => dateOf(iso).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? pad(m % 60) : ""}`);
const relDays = (iso) => {
  const n = daysBetween(today(), iso);
  return n === 0 ? "aujourd’hui" : n === 1 ? "demain" : n === -1 ? "hier" : n > 0 ? `dans ${n} jours` : `il y a ${-n} jours`;
};
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOODS = ["😣", "😕", "😐", "🙂", "😄"];
const MOOD_COLORS = ["#d9675a", "#efa070", "#f0cf72", "#b7cf8c", "#7fae74"];
const MOOD_WORDS = ["pas terrible", "bof", "moyen", "plutôt bien", "super"];
/** Mes mèmes : des images à moi, rangées par humeur (photos sans jour avec « meme » = l'humeur). */
const memesOf = (m) => coll("photos").filter((p) => p.meme === m).sort((a, b) => a.createdAt - b.createdAt);
const hasMemes = () => coll("photos").some((p) => p.meme);
/** Tiré au hasard à chaque ouverture de l'appli : les mèmes d'une même humeur s'alternent. */
const MEME_SEED = (Math.random() * 1e9) | 0;
/** Le mème montré pour une humeur : celui choisi ce jour-là, sinon un de la série au hasard (stable tant que l'appli reste ouverte). */
function memeFor(m, day, entry) {
  const xs = memesOf(m);
  if (!xs.length) return null;
  if (entry?.mood === m && entry.meme) {
    const chosen = xs.find((p) => p.id === entry.meme);
    if (chosen) return chosen;
  }
  // Mélange bien les bits (sinon les humeurs s'alternent toujours dans le même ordre).
  let h = ([...day].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, MEME_SEED) ^ Math.imul(m, 2654435761)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return xs[h % xs.length];
}
/** Les boutons d'humeur : mes mèmes quand j'en ai, sinon les smileys. */
function moodButtons(day, entry, cls = "") {
  return MOODS.map((em, i) => {
    const m = i + 1;
    const mm = memeFor(m, day, entry);
    const u = mm ? phUrl(mm.src) : "";
    const on = entry?.mood === m ? "on" : "";
    return mm
      ? `<button class="meme ${on} ${cls}" data-act="mood" data-id="${m}" data-day="${day}" data-meme="${mm.id}" aria-label="Humeur : ${MOOD_WORDS[i]}">${u ? `<img src="${u}" alt="" />` : ""}</button>`
      : `<button class="${on} ${cls}" data-act="mood" data-id="${m}" data-day="${day}" aria-label="Humeur : ${MOOD_WORDS[i]}">${em}</button>`;
  }).join("");
}
function memesSheet() {
  openSheet(
    "Mes mèmes",
    `<p class="fine">Enregistre tes mèmes préférés et range chacun dans une humeur. Ils remplacent les smileys sur l’accueil et dans le journal.</p>
     ${MOODS.map((em, i) => {
       const m = i + 1;
       const xs = memesOf(m);
       return `<div class="mm-row"><p class="mm-h"><span>${em}</span>${MOOD_WORDS[i]}<small>${xs.length || ""}</small></p>
         <div class="mm-list">${xs.map((p) => { const u = phUrl(p.src); return `<button type="button" class="mm-th" data-act2="memedel" data-id="${p.id}" aria-label="Retirer ce mème">${u ? `<img src="${u}" alt="" />` : `<span class="ph-wait"></span>`}</button>`; }).join("")}
         <label class="mm-add" aria-label="Ajouter des mèmes pour ${MOOD_WORDS[i]}">＋<input type="file" accept="image/*" multiple data-act="memeadd" data-mood="${m}" hidden /></label></div></div>`;
     }).join("")}
     <p class="fine">Touche un mème pour le retirer.</p>`,
  );
}
async function addMemes(files, m) {
  const list = [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
  for (const f of list) {
    try {
      put("photos", { id: uid(), date: "", meme: m, src: await fileToJpeg(f, 720, 0.82), createdAt: Date.now(), noGift: true });
    } catch {
      /* image illisible */
    }
  }
  if (list.length) (vibrate(), toast(`✓ ${list.length} mème${list.length > 1 ? "s" : ""} ajouté${list.length > 1 ? "s" : ""}`));
  memesSheet();
}
const WD_SHORT = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
const MONTHS_SHORT_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
/** Une page « juste une humeur » : rien d'écrit, rien de collé. */
const onlyMood = (j) => !(j.text ?? "").trim() && !j.stickers?.length && !(j.boxes ?? []).some((b) => b.text?.trim());
/** Mise en forme légère du journal : **gras**, *italique*, ==surligné==, « # titre », « - liste ». */
function richHtml(text) {
  const inline = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/==([^=]+)==/g, "<mark>$1</mark>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>");
  let out = "";
  let list = [];
  const flush = () => (list.length && (out += `<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`), (list = []));
  for (const line of String(text ?? "").split("\n")) {
    if (/^\s*[-•]\s+/.test(line)) list.push(line.replace(/^\s*[-•]\s+/, ""));
    else {
      flush();
      out += /^#\s+/.test(line) ? `<h3>${inline(line.replace(/^#\s+/, ""))}</h3>` : line.trim() ? `<p>${inline(line)}</p>` : "";
    }
  }
  flush();
  return out;
}
/** Les stickers d'une page, en petit, à droite de la fiche. */
const stickersMini = (j) =>
  (j.stickers ?? []).length
    ? `<span class="jf-st">${j.stickers
        .slice(0, 3)
        .map((st) => `<span style="transform:rotate(${Number(st.rot) || 0}deg)">${st.sticker?.startsWith("emoji:") ? `<span class="e-emoji">${esc(st.sticker.slice(6))}</span>` : (stickerSvg(st.sticker, st.color || "#ee7a5a", st.color2 || "#f3cf6e") ?? "").replace(/id="(\w+)"/g, `id="$1-m${st.id}"`).replace(/url\(#(\w+)\)/g, `url(#$1-m${st.id})`)}</span>`)
        .join("")}</span>`
    : "";
const pop = (n) => `var(--pop${n || 1})`;
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const vibrate = () => navigator.vibrate && navigator.vibrate(8);

/** Dates d'un événement (répété ou non) entre `from` et `to` inclus — comme dans Bujo. */
function occurrences(ev, from, to) {
  const out = [];
  const end = ev.until && ev.until < to ? ev.until : to;
  if (!ev.repeat || ev.repeat === "none") return ev.date >= from && ev.date <= to ? [ev.date] : [];
  const monthsFrom = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  let d = ev.date;
  let i = 0;
  if (ev.repeat === "weekly" && d < from) d = addDays(d, Math.floor(daysBetween(d, from) / 7) * 7);
  if (ev.repeat === "yearly" && d < from) {
    const years = Number(from.slice(0, 4)) - Number(d.slice(0, 4)) - 1;
    if (years > 0) d = addMonths(ev.date, years * 12);
  }
  while (d <= end && i++ < 800) {
    if (d >= from) out.push(d);
    if (ev.repeat === "weekly") d = addDays(d, 7);
    else if (ev.repeat === "monthly") d = addMonths(ev.date, monthsFrom(ev.date, d) + 1);
    else d = addMonths(ev.date, monthsFrom(ev.date, d) + 12);
  }
  return out;
}
/** Événements entre deux dates : { date, ev }, triés. */
const markOf = (date) => coll("dayMarks").find((m) => m.date === date);
/** Événements entre deux dates (les plages de travail disparaissent les jours sans travail). */
function eventsBetween(from, to) {
  const out = [];
  const off = new Set(coll("dayMarks").filter(workOff).map((m) => m.date));
  for (const ev of coll("events")) for (const date of occurrences(ev, from, to)) if (!(ev.kind === "travail" && off.has(date))) out.push({ date, ev });
  const mins = (t) => {
    const m = String(t ?? "").match(/^(\d{1,2})\s*[:h]\s*(\d{0,2})/);
    return m ? Number(m[1]) * 60 + Number(m[2] || 0) : -1;
  };
  return out.sort((a, b) => a.date.localeCompare(b.date) || mins(a.ev.start) - mins(b.ev.start));
}
const evIcon = (ev) => (ev.kind === "anniversaire" ? "🎂" : ev.kind === "evenement" ? "✦" : ev.kind === "rappel" ? "🔔" : "") + domainIcons(ev.domains);
/** Couleur et motif d'un rendez-vous (style CSS). */
const evStyle = (ev) => `--c:${ev.color || pop(ev.pop)};--pat:${patternCss(ev.pattern).replace(/"/g, "&quot;")}`;

/** Statuts d'une galerie, selon le nom de la liste — comme dans Bujo. */
function statusesOf(l) {
  const n = norm(l.name);
  if (l.gift || /cadeau/.test(n)) return ["Idée", "Acheté", "Emballé", "Offert"];
  if (/musique|playlist|album|chanson|son/.test(n)) return ["À écouter", "En boucle", "Écouté"];
  if (/livre|lecture|bd|roman/.test(n)) return ["À lire", "En cours", "Abandonné", "Lu", "À relire"];
  if (l.source === "video" || /vid[ée]o|youtube|twitch|replay|stream/.test(n)) return ["À regarder", "En cours", "Vu", "À revoir"];
  if (/resto|restaurant|bar|cafe|voyage|lieu|sortie/.test(n)) return ["À tester", "Prévu", "Fait"];
  if (/envie|wishlist|achat/.test(n)) return ["Envie", "Acheté"];
  return ["À voir", "En cours", "Abandonné", "Vu", "À revoir"];
}
const isAgain = (s) => /^à re/i.test(s);
const finalOf = (l) => statusesOf(l).filter((s) => !isAgain(s)).slice(-1)[0];
const isFinished = (l, s) => {
  s = s || statusesOf(l)[0];
  return s === finalOf(l) || isAgain(s);
};
const REACT = { fav: "★", like: "♥", dislike: "👎" };
/** Un lien YouTube / Twitch pas encore complété par l'ordinateur : « ▶ Vidéo YouTube » en attendant son titre. */
const VIDEO_LINK = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com|youtu\.be|twitch\.tv|clips\.twitch\.tv)\//i;
const itemLabel = (text) => (VIDEO_LINK.test(String(text ?? "").trim()) ? `Vidéo ${/twitch/i.test(text) ? "Twitch" : "YouTube"} · titre à venir` : text);
const SCREEN_TAG = { key: "ecrans", label: "Séries & films", icon: "📺", pop: 5 };
/** Étiquettes de l'ordinateur, plus « Séries & films » si elle n'y est pas encore. */
const tags = () => {
  const list = S.data?.tags ?? [];
  return list.some((t) => t.key === SCREEN_TAG.key) ? list : [...list, SCREEN_TAG];
};
const tagOf = (key) => tags().find((t) => t.key === key) ?? { key, label: key, icon: "📌", pop: 6 };

// ---------- Navigation (gardée sur le téléphone) ----------
const N = { tab: "plus", list: null, project: null, jtab: "journee", ptab: "projets", more: null, rmonth: null, etab: "suivre", show: null, season: null, q: "", month: today().slice(0, 7), aday: today(), jday: today(), gfilter: {}, editing: false, ...lsGet("bujo-poche-nav") };
N.jday = today();
N.aday = today();
N.month = today().slice(0, 7);
// Anciennes positions (avant la nouvelle barre du bas).
if (N.tab === "journal" || N.tab === "projets") (N.more = N.tab), (N.tab = "plus");
if (N.list === "@soiree" || N.list === "@discover") (N.tab = "ecrans"), (N.etab = N.list === "@soiree" ? "soiree" : "decouvrir"), (N.list = null);
N.q = "";
const saveNav = () => lsSet("bujo-poche-nav", { tab: N.tab, list: N.list, project: N.project, jtab: N.jtab, ptab: N.ptab, gfilter: N.gfilter, more: N.more, etab: N.etab, show: N.show, season: N.season });
const isSoiree = () => N.tab === "ecrans" && N.etab === "soiree" && !N.show;
// Historique du navigateur : le geste « retour » du téléphone revient en arrière dans l'appli.
const NAV_KEYS = ["tab", "list", "project", "more", "show", "etab", "jtab", "ptab", "season", "from", "editing", "jsel", "rmonth"];
const navSnap = () => Object.fromEntries(NAV_KEYS.map((k) => [k, N[k] ?? null]));
let navIdx = 0;
/** Va à un autre écran. Changer d'onglet ne s'empile pas (le retour remonte, il ne refait pas les onglets). */
const go = (p, { replace = false } = {}) => {
  Object.assign(N, p);
  saveNav();
  render();
  window.scrollTo(0, 0);
  if (replace) history.replaceState({ bujo: navSnap(), idx: navIdx }, "");
  else history.pushState({ bujo: navSnap(), idx: ++navIdx }, "");
};
/** Bouton ‹ de l'appli : comme le geste retour s'il y a un écran avant, sinon remonte d'un niveau. */
const goBack = (fallback) => (navIdx > 0 ? history.back() : go(fallback, { replace: true }));
let ignorePop = false;
let sheetPushed = false;
window.addEventListener("popstate", (e) => {
  if (ignorePop) return void (ignorePop = false);
  // Une fenêtre ouverte : le retour la ferme d'abord.
  if (sheetPushed && !$sheet.hidden) {
    sheetPushed = false;
    closeSheet(true);
    return;
  }
  sheetPushed = false;
  const st = e.state?.bujo;
  navIdx = e.state?.idx ?? 0;
  if (!st) return;
  Object.assign(N, st);
  N.editing = !!st.editing;
  saveNav();
  render();
  window.scrollTo(0, 0);
});

// ---------- Icônes ----------
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  vulu: svg('<rect x="3.5" y="5" width="17" height="12" rx="2.5"/><path d="M8 21h8M12 17v4"/>'),
  musique: svg('<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  images: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="9.5" r="1.6"/><path d="M20.5 15.5l-5-5-8.5 9"/>'),
  jour: svg('<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>'),
  agenda: svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  listes: svg('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17"/>'),
  journal: svg('<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/>'),
  projets: svg('<path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 19l-5-3-5 3 1.4-6.2L4 9l5.8-.7z"/>'),
  ecrans: svg('<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8 21h8M12 17v4M10.5 8.8v4.4l3.8-2.2z"/>'),
  plus: svg('<circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/>'),
  accueil: svg('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10M10 20v-5h4v5"/>'),
  appart: svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>'),
  mois: svg('<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  cycle: svg('<path d="M12 3a9 9 0 1 0 9 9"/><path d="M12 7v5l3 2"/><circle cx="19" cy="5" r="2"/>'),
  reglages: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'),
  argent: svg('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 15h2"/>'),
  papiers: svg('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>'),
  contacts: svg('<circle cx="12" cy="9" r="3.5"/><path d="M5 20c1.2-3.6 4-5 7-5s5.8 1.4 7 5"/>'),
  mdp: svg('<rect x="5" y="10" width="14" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
  annee: svg('<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>'),
};
// ---------- Barre du bas : 4 onglets au choix (le reste sous ⋯) ----------
const DOCK_ALL = [
  ["accueil", "Accueil"],
  ["jour", "À faire"],
  ["projets", "Projets"],
  ["agenda", "Agenda"],
  ["listes", "Listes"],
  ["appart", "Appart"],
  ["ecrans", "Séries"],
  ["journal", "Journal"],
  ["mois", "Mon mois"],
  ["annee", "Mon année"],
];
const DOCK_KEY = "bujo-poche-dock2";
const dockKeys = () => {
  const saved = lsGet(DOCK_KEY);
  const ok = Array.isArray(saved) ? saved.filter((k) => DOCK_ALL.some(([x]) => x === k)).slice(0, 3) : [];
  return ok.length ? ok : ["accueil", "jour", "agenda"];
};
const TABS = DOCK_ALL.filter(([k]) => ["jour", "agenda", "listes", "ecrans"].includes(k));
/** Où mène un onglet de la barre, et s'il est celui qu'on regarde. */
const DOCK_ROUTE = {
  accueil: { tab: "plus", more: null, project: null },
  projets: { tab: "plus", more: "projets", ptab: "projets", project: null },
  appart: { tab: "plus", more: "projets", ptab: "appart", project: null },
  journal: { tab: "plus", more: "journal" },
  mois: { tab: "plus", more: "mois", project: null },
  annee: { tab: "plus", more: "annee", project: null },
};
const dockOn = (k) =>
  DOCK_ROUTE[k] ? N.tab === "plus" && N.more === DOCK_ROUTE[k].more && (!DOCK_ROUTE[k].ptab || N.ptab === DOCK_ROUTE[k].ptab) && (!DOCK_ROUTE[k].jtab || N.jtab === DOCK_ROUTE[k].jtab) : N.tab === k;
function dockSheet() {
  const cur = dockKeys();
  openSheet(
    "Ma barre du bas",
    `<p class="muted">Choisissez jusqu’à 3 onglets. Le bouton « Menu », toujours à droite, mène à tout le reste.</p>
     <div class="dock-pick">${DOCK_ALL.map(([k, l]) => `<label><input type="checkbox" name="d-${k}" ${cur.includes(k) ? "checked" : ""} /><span>${ICONS[k] ?? ""}${esc(l)}</span></label>`).join("")}</div>`,
    {
      submit: (f) => {
        const picked = DOCK_ALL.map(([k]) => k).filter((k) => f[`d-${k}`]);
        if (!picked.length) return alert("Choisissez au moins un onglet."), false;
        if (picked.length > 3) return alert("3 onglets au plus : décochez-en un."), false;
        lsSet(DOCK_KEY, picked);
        render();
      },
    },
  );
}

// ---------- Menu : toutes les rubriques, comme sur l'ordinateur, et une recherche « Chercher ou faire… » ----------
let MENU = [];
/** Ce qui se trouve dans le menu : les rubriques dans l'ordre de l'ordinateur, avec leur petit chiffre du jour. */
function menuSections() {
  const t = today();
  const todosT = coll("todos").filter((x) => !x.done && (!x.day || x.day <= t)).length;
  const eventsT = eventsBetween(t, t).filter((x) => x.ev.kind !== "travail").length;
  const listsT = coll("lists").filter((l) => l.kind !== "gallery").length;
  const showsT = coll("screen").filter((x) => x.kind === "show" && x.next && (!x.next.aired_at || x.next.aired_at.slice(0, 10) <= t) && !["stopped", "watch_later", "completed"].includes(x.status)).length;
  const projects = coll("projects").filter((p) => !p.archived).length;
  const due = coll("maintenance").filter((m) => (m.next ?? (m.last ? addMonths(m.last, m.everyMonths || 1) : t)) <= t).length;
  const written = coll("journal").some((j) => j.date === t && j.text?.trim());
  const nav = (p) => ({ nav: p });
  const act = (a, id) => ({ act: [a, id] });
  return [
    { k: "accueil", label: "Accueil", sub: "", ...nav({ tab: "plus", more: null, project: null }) },
    { k: "jour", label: "À faire", sub: todosT ? `${todosT}` : "", ...nav({ tab: "jour" }) },
    { k: "agenda", label: "Agenda", sub: eventsT ? `${eventsT} aujourd’hui` : "", ...nav({ tab: "agenda" }) },
    { k: "papiers", label: "Papiers & santé", off: true },
    { k: "argent", label: "Argent", off: true },
    { k: "listes", label: "Listes", sub: listsT ? `${listsT}` : "", ...nav({ tab: "listes", list: null }) },
    { k: "ecrans", label: "Écrans", sub: showsT ? `${showsT} épisode${showsT > 1 ? "s" : ""}` : "séries & films", ...nav({ tab: "ecrans", show: null }) },
    { k: "projets", label: "Projets & moodboards", sub: projects ? `${projects}` : "", ...nav({ tab: "plus", more: "projets", ptab: "projets", project: null }) },
    { k: "appart", label: "Appart", sub: due ? `${due} entretien${due > 1 ? "s" : ""}` : "", ...nav({ tab: "plus", more: "projets", ptab: "appart", project: null }) },
    { k: "journal", label: "Journal & ma journée", sub: written ? "page écrite" : "", ...nav({ tab: "plus", more: "journal", jtab: "journal" }) },
    { k: "cycle", label: "Mon cycle", sub: cycleLine(), ...act("cyclesheet") },
    { k: "mois", label: "Statistiques", sub: "mon mois, mon année", ...nav({ tab: "plus", more: "mois", rmonth: t.slice(0, 7), project: null }) },
    { k: "contacts", label: "Contacts", off: true },
    { k: "mdp", label: "Mots de passe", off: true },
    { k: "reglages", label: "Réglages", sub: "", ...nav({ tab: "plus", more: "reglages", project: null }) },
  ];
}
/** Tout ce que la recherche peut trouver : rubriques, parties, actions, listes, séries et films, projets. */
function menuIndex() {
  const t = today();
  const nav = (p) => ({ nav: p });
  const act = (a, id) => ({ act: [a, id] });
  const qa = (k) => ({ qa: k });
  const out = menuSections().filter((x) => !x.off).map((x) => ({ ...x, kind: "Rubrique", icon: ICONS[x.k] ?? "" }));
  const part = (label, icon, p, words = "") => out.push({ kind: "Partie", label, icon, words, ...nav(p) });
  part("Ma journée", "⏱️", { tab: "plus", more: "journal", jtab: "journee" }, "activites temps");
  part("Mes images", "🖼️", { tab: "plus", more: "journal", jtab: "images" }, "photos galerie souvenirs");
  part("Mon mois", "📊", { tab: "plus", more: "mois", rmonth: t.slice(0, 7), project: null }, "statistiques recap");
  part("Mon année", "🗓️", { tab: "plus", more: "annee", ryear: t.slice(0, 4), project: null }, "statistiques bilan");
  for (const [k, l] of [["suivre", "À suivre"], ["series", "Séries"], ["films", "Films"], ["soiree", "Ce soir / soirée film"], ["decouvrir", "Découvrir"]]) part(l, "🎬", { tab: "ecrans", etab: k, show: null }, "ecrans");
  const action = (label, icon, x, words = "") => out.push({ kind: "Action", label, icon, words, ...x });
  action("Ajouter une tâche", "☐", qa("tache"), "a faire todo");
  action("Ajouter un rendez-vous", "📅", qa("rdv"), "agenda rappel evenement");
  action("J’ai vu / lu", "🎬", qa("vu"), "film livre serie");
  action("Noter une activité", "⏱️", qa("activite"), "ma journee temps");
  action("Écrire une page", "📖", qa("page"), "journal");
  action("Ajouter dans une liste", "🛒", qa("liste"), "courses");
  action("Noter mes règles", "🩸", act("cyclesheet"), "cycle regles");
  action("Mes états du jour", "🌤️", nav({ tab: "agenda" }), "etat humeur fatigue");
  action("Apparence et style", "🎨", nav({ tab: "plus", more: "look", project: null }), "couleurs theme police");
  action("Ma barre du bas", "▭", act("docksheet"), "onglets dock");
  action("Rappels sur ce téléphone", "🔔", act("pushsheet"), "notifications");
  action("Synchroniser maintenant", "↻", act("more", "sync"), "synchro");
  for (const l of coll("lists")) out.push({ kind: "Liste", label: `${l.icon ?? ""} ${l.name}`.trim(), icon: "", ...nav({ tab: "listes", list: l.id, editing: false }) });
  for (const x of coll("screen")) out.push({ kind: x.kind === "show" ? "Série" : "Film", label: x.title, icon: "", show: x.id });
  for (const p of coll("projects").filter((p) => !p.archived)) out.push({ kind: "Projet", label: p.name ?? p.title ?? "Projet", icon: "", ...nav({ tab: "plus", more: "projets", ptab: "projets", project: p.id }) });
  return out;
}
const menuRow = (x, i) =>
  x.off
    ? `<div class="mn-row off"><span class="mn-ic">${ICONS[x.k] ?? ""}</span><span class="grow">${esc(x.label)}</span><small>sur l’ordinateur</small></div>`
    : `<button type="button" class="mn-row" data-act2="mgo" data-i="${i}"><span class="mn-ic">${x.icon ?? ICONS[x.k] ?? ""}</span><span class="grow">${esc(x.label)}${x.kind && x.kind !== "Rubrique" ? `<small class="mn-kind">${esc(x.kind)}</small>` : ""}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}<span class="chev">›</span></button>`;
/** Le menu en mosaïque : une tuile par rubrique, avec sa teinte, son icône et un aperçu (photos, affiches). */
const MN_TINT = { journal: 1, images: 2, agenda: 3, listes: 4, ecrans: 5, jour: 6, cycle: 3, projets: 1, appart: 4, mois: 2, musique: 6, vulu: 5 };
const MN_EXTRA = () => [
  { k: "images", label: "Mes images", sub: "", nav: { tab: "plus", more: "journal", jtab: "images", project: null } },
  { k: "vulu", label: "Vu & lu", sub: "", nav: { tab: "plus", more: "vulu", project: null } },
  { k: "musique", label: "Musique", sub: "", nav: { tab: "plus", more: "musique", project: null } },
];
function menuMosaic() {
  const at = (k) => MENU.findIndex((x) => x.k === k);
  const all = allPhotos();
  const lastPage = coll("journal").filter((j) => j.text?.trim()).sort((a, b) => b.date.localeCompare(a.date))[0];
  const pagePic = (lastPage && all.find((p) => p.date === lastPage.date)) || all[0];
  const pic = (p) => (p ? phUrl(p.src) : "");
  const posters = coll("screen").filter((x) => x.poster).sort((a, b) => String(b.lastWatchedAt ?? b.updatedAt ?? "").localeCompare(String(a.lastWatchedAt ?? a.updatedAt ?? ""))).slice(0, 3).map((x) => phUrl(x.poster)).filter(Boolean);
  const x = (k) => MENU[at(k)];
  const tile = (k, { label, sub, cls = "", img = "", extra = "" } = {}) => {
    const i = at(k);
    if (i < 0) return "";
    const n = MN_TINT[k] ?? 5;
    return `<button type="button" class="mn-tile ${cls} ${img ? "pic" : ""}" data-act2="mgo" data-i="${i}" style="--c:var(--pop${n});--d:var(--deep${n}, var(--ink))">
      ${img ? `<img class="mn-bg" src="${img}" alt="" loading="lazy" />` : ""}
      <span class="mn-tic">${ICONS[k] ?? ""}</span>${extra}
      <span class="mn-tx"><b>${esc(label ?? x(k).label)}</b><small>${esc(sub ?? x(k).sub ?? "")}</small></span></button>`;
  };
  const photosN = all.length;
  const songsAll = coll("journal").filter((j) => j.song?.title).sort((a, b) => b.date.localeCompare(a.date));
  const songsN = songsAll.length;
  const lastSong = songsAll[0]?.song;
  const wall = seenWall();
  const seenM = wall.filter((g) => g.month === today().slice(0, 7)).length;
  const wallPics = [...wall.filter((g) => g.img).map((g) => g.img), ...posters].filter((u, i, a) => a.indexOf(u) === i).slice(0, 3);
  const pagesM = coll("journal").filter((j) => j.date.startsWith(today().slice(0, 7)) && j.text?.trim()).length;
  return `<div class="mn-mosaic">
      <p class="mn-lab">Mes souvenirs</p>
      <div class="mn-grid">
        ${tile("journal", { label: "Journal", sub: pagesM ? `${pagesM} page${pagesM > 1 ? "s" : ""} ce mois` : "ma journée, mes pages", cls: "wide tall", img: pic(pagePic) })}
        ${tile("images", { label: "Mes images", sub: `${photosN} photo${photosN > 1 ? "s" : ""}`, img: pic(all[1] ?? all[0]) })}
        ${tile("musique", { label: "Musique", sub: songsN ? `${songsN} chanson${songsN > 1 ? "s" : ""} du jour` : "ma chanson du jour", img: lastSong?.cover || "" })}
        ${tile("vulu", { label: "Vu & lu", sub: seenM ? `${seenM} ce mois-ci` : "mon mur d’affiches", cls: "wide dark", extra: wallPics.length ? `<span class="mn-posters">${wallPics.map((u) => `<img src="${u}" alt="" loading="lazy" />`).join("")}</span>` : "" })}
      </div>
      <p class="mn-lab">Mon quotidien</p>
      <div class="mn-grid">${tile("agenda")}${tile("jour")}${tile("listes")}${tile("cycle")}${tile("ecrans", { label: "Séries & films", extra: "" })}${tile("mois", { label: "Mon mois", sub: "récap et année" })}</div>
      <p class="mn-lab">Mes projets</p>
      <div class="mn-grid">${tile("projets", { label: "Projets" })}${tile("appart")}</div>
      <p class="mn-pc">Sur l’ordinateur : ${MENU.filter((m) => m.off).map((m) => esc(m.label)).join(" · ")}</p>
      <div class="mn-foot">${tile("reglages", { cls: "chip", sub: "" })}${tile("accueil", { cls: "chip", sub: "" })}</div>
    </div>`;
}
function menuSheet() {
  MENU = menuSections();
  MENU.splice(MENU.findIndex((x) => x.k === "mois") + 1, 0, ...MN_EXTRA());
  openSheet(
    "Tout Bujo",
    `<input class="mn-q" data-menuq type="search" placeholder="🔍 Chercher ou faire quelque chose…" enterkeyhint="search" />
     <div class="mn-list" id="mn-list">${menuMosaic()}</div>`,
  );
  $sheet.querySelector(".sheet")?.classList.add("mn-sheet");
}
function menuSearch(q) {
  const box = $sheet.querySelector("#mn-list");
  if (!box) return;
  const f = fold(q.trim());
  if (!f) {
    MENU = menuSections();
    MENU.splice(MENU.findIndex((x) => x.k === "mois") + 1, 0, ...MN_EXTRA());
    return void (box.innerHTML = menuMosaic());
  }
  const words = f.split(/\s+/);
  MENU = menuIndex()
    .filter((x) => {
      const hay = fold(`${x.label} ${x.words ?? ""} ${x.kind ?? ""}`);
      return words.every((w) => hay.includes(w));
    })
    .slice(0, 40);
  const seenRow = q.trim().length >= 2 ? `<button type="button" class="mn-row" data-act2="mnseen" data-q="${esc(q.trim())}"><span class="mn-ic">🎬</span><span class="grow">Chercher « ${esc(q.trim())} »<small class="mn-kind">films, séries, livres${canSearchHere("film") ? " · Bingers" : ""} → J’ai vu / lu</small></span></button>` : "";
  box.innerHTML = seenRow + (MENU.map(menuRow).join("") || `<p class="muted center">Rien d’autre pour « ${esc(q)} ».</p>`);
}
function menuGo(i) {
  const x = MENU[i];
  if (!x) return;
  if (x.nav || x.show) {
    // La fenêtre du menu laisse sa place dans l'historique à l'écran choisi.
    sheetPushed = false;
    closeSheet(true);
    if (x.show) askEps(x.show);
    return go(x.show ? { tab: "ecrans", show: x.show, season: null, editing: false } : { ...x.nav, editing: false }, { replace: true });
  }
  closeSheet();
  if (x.qa) return quickAddGo(x.qa);
  const [a, id] = x.act;
  const b = document.createElement("button");
  b.dataset.act = a;
  if (id != null) b.dataset.id = id;
  b.hidden = true;
  $app.appendChild(b);
  b.click();
  b.remove();
}

// ---------- Thème (couleurs choisies dans Bujo) ----------
// ---------- Apparence propre à ce téléphone (couleurs, fond, polices, taille) ----------
const LOOK_KEY = "bujo-poche-look";
let LOOK = { theme: "", bg: "", title: "", script: "", text: "", size: 1, ...lsGet(LOOK_KEY) };
// Nouvelle apparence (tons chauds) : une fois, à la place de l'ancienne ; les autres styles restent au choix dans Apparence.
// Les raccourcis de l'accueil passent dans le menu en mosaïque (une fois ; « Organiser » peut les remettre).
if (!LOOK.homeV2) {
  if (LOOK.home?.hidden && !LOOK.home.hidden.includes("raccourcis")) LOOK.home = { ...LOOK.home, hidden: [...LOOK.home.hidden, "raccourcis"] };
  LOOK.homeV2 = 1;
  lsSet(LOOK_KEY, LOOK);
}
if (!LOOK.v3) {
  LOOK = { ...LOOK, style: "chaud", amb: undefined, title: "", script: "", text: "", v3: 1 };
  lsSet(LOOK_KEY, LOOK);
}
// Styles complets (couleurs, fond, polices). « » = le carnet d'avant, avec les couleurs de l'ordinateur.
const STYLES = [
  ["nuit", "Nuit douce", "violet nuit, cartes de verre, police rétro", ["#15131f", "#c9b8ff", "#9be7d8", "#ffb4c8"]],
  ["velours", "Velours", "vert sapin, tons chauds, années 70", ["#14201c", "#f2c46d", "#e8957a", "#a8c99a"]],
  ["neon", "Néon rétro", "nuit bleue, coucher de soleil", ["#100f1c", "#ff9fb2", "#ffc58a", "#9fd8ff"]],
  ["lait", "Lait", "verre laiteux sur un ciel pastel", ["#efeafc", "#ffb7c8", "#bfe6ff", "#221d2b"]],
  ["pate", "Pâte", "cartes pastel et objets tout doux", ["#fbf9fd", "#c9b8ff", "#ffd36e", "#ff9fb8"]],
  ["galerie", "Galerie", "mosaïque de notes, typo fine", ["#fffaf7", "#dfe6ff", "#ffd9c4", "#4f6bd8"]],
  ["", "Carnet", "crème et quadrillé, comme avant", ["#f8eedf", "#e2482f", "#f3cf6e", "#a9c6a0"]],
];
STYLES.unshift(["chaud", "Tons chauds", "beige, vieux rose, framboise, photos en grand", ["#f3eae0", "#c2305a", "#f2d9d8", "#fadbc0"]]);
/** Styles clairs (pastel) : mêmes réglages que les styles de nuit, en version lumineuse. */
const LIGHT_STYLES = new Set(["lait", "pate", "galerie", "chaud"]);
const styleOf = () => (LOOK.style === undefined ? "chaud" : LOOK.style);
const TITLE_FONTS = [
  ["", "DM Serif Display", '"DM Serif Display", Georgia, serif'],
  ["fraunces", "Fraunces", '"Bujo Fraunces", Georgia, serif'],
  ["young", "Young Serif", '"Bujo Young Serif", Georgia, serif'],
  ["instrument", "Instrument Serif", '"Bujo Instrument", Georgia, serif'],
  ["shrikhand", "Shrikhand", '"Bujo Shrikhand", Georgia, serif'],
  ["cherry", "Cherry Bomb", '"Bujo Cherry", system-ui, sans-serif'],
  ["pacifico", "Pacifico", '"Bujo Pacifico", cursive'],
  ["quicksand", "Quicksand", '"Bujo Quicksand Bold", system-ui, sans-serif'],
  ["playfair-display", "Playfair Display", '"Bujo Playfair", Georgia, serif'],
  ["gloock", "Gloock", '"Bujo Gloock", Georgia, serif'],
  ["abril-fatface", "Abril Fatface", '"Bujo Abril", Georgia, serif'],
  ["lora", "Lora", '"Bujo Lora", Georgia, serif'],
  ["syne", "Syne", '"Bujo Syne", system-ui, sans-serif'],
  ["unbounded", "Unbounded", '"Bujo Unbounded", system-ui, sans-serif'],
  ["righteous", "Righteous", '"Bujo Righteous", system-ui, sans-serif'],
  ["bagel-fat-one", "Bagel Fat One", '"Bujo Bagel", system-ui, sans-serif'],
  ["lobster", "Lobster", '"Bujo Lobster", cursive'],
  ["comfortaa", "Comfortaa", '"Bujo Comfortaa", system-ui, sans-serif'],
  ["baloo-2", "Baloo 2", '"Bujo Baloo", system-ui, sans-serif'],
  ["caveat", "Caveat", '"Bujo Caveat", cursive'],
];
const SCRIPT_FONTS = [
  ["", "Nahla Script", '"Nahla Script", "Snell Roundhand", cursive'],
  ["pacifico", "Pacifico", '"Bujo Pacifico", cursive'],
  ["instrument", "Instrument Serif", '"Bujo Instrument", Georgia, serif'],
  ["fraunces", "Fraunces", '"Bujo Fraunces", Georgia, serif'],
  ["caveat", "Caveat", '"Bujo Caveat", cursive'],
  ["dancing-script", "Dancing Script", '"Bujo Dancing", cursive'],
  ["satisfy", "Satisfy", '"Bujo Satisfy", cursive'],
  ["gaegu", "Gaegu", '"Bujo Gaegu", cursive'],
  ["patrick-hand", "Patrick Hand", '"Bujo Patrick", cursive'],
  ["kalam", "Kalam", '"Bujo Kalam", cursive'],
  ["shadows-into-light", "Shadows Into Light", '"Bujo Shadows", cursive'],
  ["lobster", "Lobster", '"Bujo Lobster", cursive'],
];
const TEXT_FONTS = [
  ["", "Police du téléphone", '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif'],
  ["inter", "Inter", '"Bujo Inter", system-ui, sans-serif'],
  ["quicksand", "Quicksand", '"Bujo Quicksand", system-ui, sans-serif'],
  ["nunito", "Nunito", '"Bujo Nunito", system-ui, sans-serif'],
  ["lexend", "Lexend", '"Bujo Lexend", system-ui, sans-serif'],
  ["dm-sans", "DM Sans", '"Bujo DM Sans", system-ui, sans-serif'],
  ["outfit", "Outfit", '"Bujo Outfit", system-ui, sans-serif'],
  ["atkinson-hyperlegible", "Atkinson", '"Bujo Atkinson", system-ui, sans-serif'],
  ["lora", "Lora", '"Bujo Lora", Georgia, serif'],
  ["patrick-hand", "Patrick Hand", '"Bujo Patrick", cursive'],
];
const BACKGROUNDS = [
  ["", "Quadrillé"],
  ["points", "Points"],
  ["lignes", "Lignes"],
  ["uni", "Uni"],
];
const SIZES = [
  [1, "Normale"],
  [1.08, "Grande"],
  [1.16, "Très grande"],
];
const fontOf = (list, k) => (list.find(([key]) => key === k) ?? list[0])[2];
function applyTheme() {
  const all = S.data?.prefs?.themes ?? [];
  const st = styleOf();
  const t = st ? null : (LOOK.theme && all.find((x) => x.key === LOOK.theme)) || S.data?.theme;
  const html = document.documentElement;
  const r = html.style;
  html.dataset.style = st || "carnet";
  // Lumières douces qui flottent derrière l'appli (au choix dans Apparence).
  html.classList.toggle("lights", LOOK.lights === "1");
  if (LOOK.lights === "1" && !document.querySelector(".lights-layer")) {
    const l = document.createElement("div");
    l.className = "lights-layer";
    l.setAttribute("aria-hidden", "true");
    l.innerHTML = Array.from({ length: 12 }, (_, i) => {
      const sz = 60 + ((i * 37) % 110);
      return `<i style="width:${sz}px;height:${sz}px;left:${(i * 53) % 100}%;top:${(i * 29 + 7) % 100}%;--c:var(--pop${(i % 6) + 1});--d:${9 + (i % 5) * 2}s;--x:${((i % 3) - 1) * 40}px;--y:${((i % 4) - 1.5) * 30}px"></i>`;
    }).join("");
    document.body.prepend(l);
  }
  html.classList.toggle("styled", !!st);
  html.classList.toggle("clair", LIGHT_STYLES.has(st));
  if (st) {
    for (const k of ["--bg", "--surface", "--ink", "--muted", "--accent", "--accent-text", "--line", "--pop1", "--pop2", "--pop3", "--pop4", "--pop5", "--pop6"]) r.removeProperty(k);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", STYLES.find(([k]) => k === st)?.[3][0] ?? "#15131f");
    // Mes couleurs pour ce style (Apparence) : par-dessus les siennes.
    const mine = LOOK.colors?.[st] ?? {};
    for (const [k, v] of Object.entries(mine)) if (v) r.setProperty(`--${k}`, v);
    if (mine.accent) r.setProperty("--accent-text", lumaOf(mine.accent) > 0.6 ? "#1b1530" : "#ffffff");
    if (mine.bg) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mine.bg);
  }
  if (t) {
    for (const [k, v] of Object.entries({ "--bg": t.bg, "--surface": t.surface, "--ink": t.ink, "--muted": t.muted, "--accent": t.accent, "--accent-text": t.accentText, "--line": t.line })) if (v) r.setProperty(k, v);
    (t.pops || []).forEach((c, i) => r.setProperty(`--pop${i + 1}`, c));
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bg);
  }
  // Mon ambiance : la palette calculée passe par-dessus le style et le thème.
  if (LOOK.amb) {
    const p = genPalette(LOOK.amb);
    for (const [k, v] of Object.entries({ "--bg": p.bg, "--surface": p.surface, "--ink": p.ink, "--muted": p.muted, "--accent": p.accent, "--accent-text": p.accentText, "--line": p.line })) r.setProperty(k, v);
    p.pops.forEach((c, i) => r.setProperty(`--pop${i + 1}`, c));
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", p.bg);
  }
  html.classList.toggle("amb-light", !!LOOK.amb && !genPalette(LOOK.amb).dark);
  // Avec un style, ses polices s'appliquent, sauf celles choisies à la main.
  const font = (v, list, k) => (st && !k ? r.removeProperty(v) : r.setProperty(v, fontOf(list, k)));
  font("--serif", TITLE_FONTS, LOOK.title);
  font("--script", SCRIPT_FONTS, LOOK.script);
  font("--sans", TEXT_FONTS, LOOK.text);
  document.documentElement.dataset.bg = LOOK.bg || "grille";
  r.setProperty("zoom", String(Number(LOOK.size) || 1));
}
// ---------- Mon ambiance : une ambiance prête, trois curseurs, ou les couleurs d'une photo ----------
const ambSwatch = (st) => {
  const p = genPalette(st);
  return p.dark ? `linear-gradient(150deg, ${p.bg}, ${p.surface} 45%, ${p.accent})` : `linear-gradient(150deg, ${p.pops[0]}, ${p.pops[1]} 50%, ${p.accent})`;
};
const AMB_SLIDERS = [
  ["warm", "❄️ Froid", "Chaud 🔥", -1, "linear-gradient(90deg,#6fa8dc,#b4a7d6,#f6b26b,#e06666)"],
  ["night", "☀️ Jour", "Nuit 🌙", 0, "linear-gradient(90deg,#fff8ef,#c8b8a8,#2a2030)"],
  ["vivid", "🌸 Doux", "Vif ⚡", 0, "linear-gradient(90deg,#efe0da,#f08a6a,#ff3d00)"],
];
function ambianceHtml() {
  const cur = LOOK.amb;
  const cards = AMBIANCES.map((a) => `<button class="amb-card ${cur?.k === a.k ? "on" : ""}" data-act="amb" data-id="${a.k}" style="background:${ambSwatch(a)}"><b>${esc(a.label)}</b><small>${esc(a.sub)}</small></button>`).join("");
  const sliders = cur
    ? `<div class="amb-sliders">${AMB_SLIDERS.map(([k, from, to, min, bg]) => `<label class="amb-sl"><span><span>${from}</span><span>${to}</span></span><input type="range" min="${min}" max="1" step="0.02" value="${cur[k]}" data-amb="${k}" style="background:${bg}" aria-label="${from} – ${to}" /></label>`).join("")}
        <label class="amb-sl"><span><span>🎨 Couleur de départ</span><span></span></span><input type="range" min="0" max="359" step="1" value="${cur.hue}" data-amb="hue" style="background:linear-gradient(90deg,#ff4d6d,#ff9f1c,#ffd60a,#7ae582,#38d9a9,#4dabf7,#845ef7,#f06595,#ff4d6d)" aria-label="Couleur de départ" /></label>
        <button class="link" data-act="amb-off">Ne plus utiliser d’ambiance</button></div>`
    : `<p class="fine">Touche une ambiance : couleurs et police changent d’un coup. Ensuite, trois curseurs pour l’ajuster.</p>`;
  return section(
    "Mon ambiance",
    `<div class="amb-grid">${cards}<label class="amb-card amb-photo ${cur?.photo ? "on" : ""}"><b>📷 Depuis une photo</b><small>les couleurs d’une image</small><input type="file" accept="image/*" data-act="ambphoto" hidden /></label></div>${sliders}`,
    "c1",
  );
}
function duosHtml() {
  const fam = (list, k) => list.find(([x]) => x === k)?.[2] ?? "inherit";
  return section(
    "Duos de polices",
    `<div class="duo-row">${FONT_DUOS.map((d) => `<button class="duo-card ${LOOK.title === d.title && LOOK.text === d.text ? "on" : ""}" data-act="duo" data-id="${d.k}"><span class="duo-t" style="font-family:${fam(TITLE_FONTS, d.title)}">Mon journal</span><span class="duo-b" style="font-family:${fam(TEXT_FONTS, d.text)}">Une belle balade au soleil.</span><small>${esc(d.label)}</small></button>`).join("")}</div>`,
    "c4",
  );
}
/** Applique des réglages d'ambiance : un fond clair passe sans style (les styles sont pensés pour la nuit). */
function setAmb(st, extra = {}) {
  const dark = genPalette(st).dark;
  const cur = styleOf();
  const style = dark ? (cur && !LIGHT_STYLES.has(cur) ? cur : "nuit") : LIGHT_STYLES.has(cur) ? cur : "lait";
  setLook({ amb: st, style, ambStyle: cur || LOOK.ambStyle, ...extra });
}
/** Les couleurs d'une image (fichier ou image du jour) → aperçu, puis Appliquer. */
async function ambPhoto(src) {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 160;
    c.height = Math.max(1, Math.round((img.height / img.width) * 160));
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const colors = photoColors(ctx.getImageData(0, 0, c.width, c.height).data);
    if (!colors.length) return toast("Pas de couleur trouvée dans cette image");
    const st = { ...photoStart(colors, LOOK.amb?.night ?? 0.1), k: "photo" };
    openSheet(
      "Les couleurs de ton image",
      `<img class="amb-pimg" src="${esc(src)}" alt="" />
       <div class="amb-dots">${colors.map((x) => `<i style="background:${x}"></i>`).join("")}</div>
       <div class="amb-prev" style="background:${ambSwatch(st)}"></div>
       <p class="fine">Tu pourras ensuite l’ajuster avec les curseurs (jour ou nuit, doux ou vif).</p>`,
      { submitLabel: "✓ Appliquer", submit: () => setAmb(st) },
    );
  } catch {
    toast("Impossible de lire cette image");
  }
}
/** Une couleur CSS (#…, rgb…, nom) → #rrggbb, pour les sélecteurs de couleur. */
function toHex(c) {
  const x = document.createElement("canvas").getContext("2d");
  x.fillStyle = "#888888";
  x.fillStyle = String(c || "").trim() || "#888888";
  const v = x.fillStyle;
  if (v.startsWith("#")) return v;
  const m = v.match(/\d+(\.\d+)?/g);
  return m ? `#${m.slice(0, 3).map((n) => Math.round(+n).toString(16).padStart(2, "0")).join("")}` : "#888888";
}
function lumaOf(hex) {
  const h = toHex(hex).slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}
const STYLE_COLORS = [
  ["accent", "Principale", "boutons, onglet choisi"],
  ["bg", "Fond", "derrière tout"],
  ["surface", "Cartes", "cartes et fenêtres"],
  ["ink", "Texte", "les écritures"],
];
function styleColorsHtml(st) {
  const cs = getComputedStyle(document.documentElement);
  const mine = LOOK.colors?.[st] ?? {};
  const inp = (k, label, hint) => `<label class="lkc"><input type="color" data-lookcolor="${k}" value="${toHex(mine[k] || cs.getPropertyValue(`--${k}`))}" /><span><b>${label}</b><small>${hint}</small></span></label>`;
  return section(
    `Mes couleurs · ${esc(STYLES.find(([k]) => k === st)?.[1] ?? "")}`,
    `${STYLE_COLORS.map(([k, l, h]) => inp(k, l, h)).join("")}
     <p class="lkc-l">Couleurs vives <small>(cartes de l’accueil, étiquettes, notes)</small></p>
     <div class="lkc-pops">${[1, 2, 3, 4, 5, 6].map((n) => `<input type="color" data-lookcolor="pop${n}" value="${toHex(mine[`pop${n}`] || cs.getPropertyValue(`--pop${n}`))}" aria-label="Couleur vive ${n}" />`).join("")}</div>
     ${Object.keys(mine).length ? `<button class="link" data-act="look-colors-reset">Revenir aux couleurs d’origine du style</button>` : ""}`,
    "c3",
  );
}
function setLook(p) {
  LOOK = { ...LOOK, ...p };
  lsSet(LOOK_KEY, LOOK);
  vibrate();
  render();
}
function viewLook() {
  const all = S.data?.prefs?.themes ?? [];
  const ambiance = section("Effet de fond", `<div class="lk-row"><button class="lk ${LOOK.lights === "1" ? "on" : ""}" data-act="look" data-k="lights" data-v="${LOOK.lights === "1" ? "" : "1"}">✨ Lumières douces en fond</button></div><p class="fine">Des lumières floues qui flottent lentement derrière l’appli.</p>`, "c5");
  const chip = (k, v, label, on, style = "") => `<button class="lk ${on ? "on" : ""}" data-act="look" data-k="${k}" data-v="${esc(String(v))}" style="${style}">${label}</button>`;
  const sw = (t) => `<span class="lk-sw">${[t.bg, t.accent, t.pops?.[1], t.pops?.[2]].map((c) => `<i style="background:${esc(c ?? "")}"></i>`).join("")}</span>`;
  const light = all.filter((t) => !t.dark);
  const dark = all.filter((t) => t.dark);
  return {
    back: true,
    title: "Apparence",
    script: "sur ce téléphone",
    body: `
      <section class="lk-preview">
        <span class="script">un petit aperçu</span>
        <h2>Jeudi 3 décembre</h2>
        <p>Café en terrasse, marché au soleil. Les séances de l’après-midi étaient douces.</p>
        <div class="chips"><span class="chip" style="--c:var(--pop1)">Courses</span><span class="chip" style="--c:var(--pop3)">The Bear</span><span class="chip" style="--c:var(--pop5)">Journal</span></div>
      </section>
      ${ambianceHtml()}
      ${duosHtml()}
      ${ambiance}
      ${!LOOK.amb && styleOf() ? styleColorsHtml(styleOf()) : ""}
      ${section(
        "Style",
        `<div class="lk-styles">${STYLES.map(([k, l, d, c]) => `<button class="lk-style ${styleOf() === k ? "on" : ""}" data-act="look" data-k="style" data-v="${k}"><span class="lk-sw">${c.map((x) => `<i style="background:${x}"></i>`).join("")}</span><b>${l}</b><small>${d}</small></button>`).join("")}</div>`,
        "c1",
      )}
      ${styleOf() ? "" : section(
        "Couleurs",
        `<div class="lk-themes">
          <button class="lk-theme ${!LOOK.theme ? "on" : ""}" data-act="look" data-k="theme" data-v="">${S.data?.theme ? sw(S.data.theme) : ""}<b>Comme sur l’ordinateur</b></button>
          ${light.map((t) => `<button class="lk-theme ${LOOK.theme === t.key ? "on" : ""}" data-act="look" data-k="theme" data-v="${esc(t.key)}">${sw(t)}<b>${esc(t.label)}</b></button>`).join("")}
        </div>
        ${dark.length ? `<details class="lk-dark"><summary>Thèmes sombres · ${dark.length}</summary><div class="lk-themes">${dark.map((t) => `<button class="lk-theme ${LOOK.theme === t.key ? "on" : ""}" data-act="look" data-k="theme" data-v="${esc(t.key)}">${sw(t)}<b>${esc(t.label)}</b></button>`).join("")}</div></details>` : ""}
        ${all.length ? "" : `<p class="fine">La liste des thèmes arrive à la prochaine synchro avec l’ordinateur (Bujo à jour).</p>`}`,
        "c2",
      )}
      ${styleOf() ? "" : section("Fond", `<div class="lk-row">${BACKGROUNDS.map(([k, l]) => chip("bg", k, `<span class="lk-bg" data-bg="${k || "grille"}"></span>${l}`, (LOOK.bg || "") === k)).join("")}</div>`, "c3")}
      ${section("Police des titres", `<div class="lk-row">${TITLE_FONTS.map(([k, l, f]) => chip("title", k, !k && styleOf() ? "Celle du style" : l, (LOOK.title || "") === k, `font-family:${!k && styleOf() ? "var(--serif)" : f};font-size:17px`)).join("")}</div>`, "c1")}
      ${section("Police manuscrite", `<div class="lk-row">${SCRIPT_FONTS.map(([k, l, f]) => chip("script", k, !k && styleOf() ? "Celle du style" : l, (LOOK.script || "") === k, `font-family:${!k && styleOf() ? "var(--script)" : f};font-size:19px`)).join("")}</div>`, "c4")}
      ${section("Police du texte", `<div class="lk-row">${TEXT_FONTS.map(([k, l, f]) => chip("text", k, !k && styleOf() ? "Celle du style" : l, (LOOK.text || "") === k, `font-family:${!k && styleOf() ? "var(--sans)" : f}`)).join("")}</div>`, "c5")}
      ${section("Taille du texte", `<div class="lk-row">${SIZES.map(([k, l]) => chip("size", k, l, (Number(LOOK.size) || 1) === k)).join("")}</div>`, "c6")}
      <button class="btn wide" data-act="docksheet">▭ Choisir les onglets de la barre du bas</button>
      <button class="btn wide" data-act="look-reset">Revenir au style Nuit douce, sans réglages</button>
      <p class="fine center">Ces réglages restent sur ce téléphone : l’ordinateur ne change pas.</p>`,
  };
}

// ---------- En-tête des écrans : arrondi, teinté, grand titre ----------
const TINTS = { agenda: 5, listes: 2, ecrans: 6, plus: 2 };
const MORE_TINTS = { journal: 4, projets: 6, mois: 3, look: 2 };
function pageHead(v) {
  const tint = N.tab === "plus" && N.more ? MORE_TINTS[N.more] ?? 2 : TINTS[N.tab] ?? 2;
  return `<header class="ph" style="--tint:var(--pop${tint})">
      <div class="ph-row">
        ${v.back ? `<button class="ph-btn" data-act="back" aria-label="Retour">${svgI('<path d="M15 5l-7 7 7 7"/>', 20)}</button>` : ""}
        <div class="ph-titles"><h1>${esc(v.title)}</h1>${v.script ? `<span class="ph-sub">${esc(v.script)}</span>` : ""}</div>
        ${statusHtml()}
        ${N.tab === "plus" && !N.more ? "" : `<button class="ph-btn" data-act="menu" aria-label="Menu : toutes les rubriques">⋯</button>`}
      </div>
      ${v.bar ? `<div class="ph-tools">${v.bar}</div>` : ""}
      ${v.head ?? ""}
    </header>`;
}

// ---------- Statut de synchronisation ----------
function statusHtml() {
  const map = {
    sync: ["sync", "↻ synchro…"],
    offline: ["offline", pending() ? "hors ligne · envoi dès que possible" : "hors ligne"],
    error: ["error", `⚠ ${esc(S.error)}`],
    idle: ["ok", pending() ? "↻ envoi…" : "✓ à jour"],
  };
  const [k, txt] = map[S.status] ?? map.idle;
  // Tout est à jour : un simple point vert (toucher = synchroniser).
  if (k === "ok" && !pending()) return `<button class="status dot" data-act="sync" aria-label="À jour — toucher pour synchroniser"></button>`;
  return `<button class="status ${k}" data-act="sync">${txt}</button>`;
}
function refreshStatus() {
  const el = $app.querySelector(".status");
  if (el) el.outerHTML = statusHtml();
}

// ---------- Affichage ----------
const HSCROLL = ".seg-s, .filters, .lst-posters, .pj-chips, .sh-acts";
let hsMemo = {};
let hsWhere = "";
/** Affiche l'écran ; si quoi que ce soit plante, un message lisible plutôt qu'une page vide. */
// Pendant qu'on écrit dans une zone de texte (journal…), l'écran n'est pas redessiné par la synchronisation :
// sinon la bulle « Coller » ou la sélection disparaissent (retour d'une autre appli, synchro toutes les 30 s).
let renderLater = false;
const typingHere = () => {
  const a = document.activeElement;
  // Seulement si un texte est en cours (après « Ajouter », le champ vidé laisse la liste se mettre à jour).
  return !!a && $app.contains(a) && !!a.value && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|)$/.test(a.getAttribute("type") ?? "")));
};
$app.addEventListener("focusout", () =>
  setTimeout(() => {
    if (renderLater && !typingHere()) (renderLater = false), render();
  }, 0),
);
/** Redessin demandé par la synchronisation ou un enregistrement : attend la fin de la saisie. */
function renderSoft() {
  if (typingHere() && !AL.locked) return void (renderLater = true);
  render();
}
// ---------- Widgets de l'écran d'accueil (appli Android) ----------
const WIDGETS = NATIVE && !!window.Capacitor?.isPluginAvailable?.("BujoWidgets");
let widgetLast = "";
let widgetTimer = 0;
let widgetBusy = false;
let widgetFirst = false;
/** La liste de courses montrée par le widget : celle qui a le plus d'articles à acheter. */
function widgetCoursesList() {
  const lists = coll("lists").filter((l) => l.kind !== "gallery" && isShoppingList(l));
  const open = (l) => coll("listItems").filter((i) => i.listId === l.id && !i.done).length;
  return lists.sort((a, b) => open(b) - open(a) || (a.order ?? 0) - (b.order ?? 0))[0] ?? null;
}
/** Ce que les widgets affichent : textes courts seulement (le reste de Bujo reste chiffré). */
function widgetData() {
  const t = today();
  const l = widgetCoursesList();
  let courses = { listId: "", name: "Courses", icon: "🛒", items: [], more: 0 };
  if (l) {
    const items = coll("listItems").filter((i) => i.listId === l.id).sort((a, b) => (a.order ?? a.createdAt ?? 0) - (b.order ?? b.createdAt ?? 0));
    const open = items.filter((i) => !i.done);
    const doneToday = items.filter((i) => i.done && i.checkedAt === t);
    const shown = [...open.slice(0, 6), ...doneToday].slice(0, 6);
    courses = { listId: l.id, name: l.name, icon: l.icon || "🛒", items: shown.map((i) => ({ id: i.id, text: itemLabel(i.text), done: !!i.done })), more: Math.max(0, open.length - shown.filter((x) => !x.done).length) };
  }
  const mine = coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0];
  const page = { date: t, written: !!(mine?.text?.trim() || mine?.boxes?.length), mood: mine?.mood || 0 };
  const c = myCycle();
  const cycle = { start: c.lastStart || "", len: c.cycleLen || 28, period: c.periodLen || 5 };
  return { courses, page, cycle };
}
function widgetPush() {
  if (!WIDGETS || !S.data || AL.locked) return;
  clearTimeout(widgetTimer);
  widgetTimer = setTimeout(() => {
    const d = widgetData();
    const js = JSON.stringify(d);
    if (js === widgetLast) return;
    widgetLast = js;
    plug("BujoWidgets")?.update(d).catch(() => (widgetLast = ""));
  }, 1200);
}
/** Ce qui a été coché ou choisi sur un widget pendant que l'appli était fermée. */
async function widgetTakePending() {
  if (!WIDGETS || !S.data || AL.locked || widgetBusy) return;
  widgetBusy = true;
  try {
    const { actions = [] } = (await plug("BujoWidgets").takePending()) ?? {};
    for (const a of actions) {
      if (a.t === "tick" && find("listItems", a.id)) patch("listItems", a.id, { done: !!a.done, checkedAt: a.done ? a.date || today() : undefined });
      if (a.t === "mood" && a.date) {
        const e = coll("journal").filter((j) => j.date === a.date).sort((x, y) => y.createdAt - x.createdAt)[0];
        if (e) patch("journal", e.id, { mood: a.mood || undefined });
        else if (a.mood) put("journal", { id: uid(), date: a.date, mood: a.mood, text: "", createdAt: Date.now() });
      }
    }
    const { go: to } = (await plug("BujoWidgets").takeLaunch()) ?? {};
    if (to) widgetGo(to);
  } catch {
    // widgets indisponibles : rien à reprendre
  } finally {
    widgetBusy = false;
  }
}
/** Ouvrir l'appli là où le widget a été touché. */
function widgetGo(to) {
  const [k, id] = String(to).split(":");
  if (k === "list" || k === "listadd") {
    go(id && find("lists", id) ? { tab: "listes", list: id, editing: false } : { tab: "listes", list: null });
    if (k === "listadd") setTimeout(() => document.querySelector("main form.inline-add input")?.focus(), 400);
  } else if (k === "journal-page") {
    go({ tab: "plus", more: "journal", jtab: "journal" });
    setTimeout(() => entrySheet(coll("journal").filter((j) => j.date === today()).sort((a, b) => b.createdAt - a.createdAt)[0]), 300);
  } else if (k === "cycle") setTimeout(cycleSheet, 200);
}
if (WIDGETS) {
  plug("BujoWidgets")?.addListener?.("launch", () => void widgetTakePending());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && setTimeout(() => void widgetTakePending(), 600));
}
function render() {
  renderLater = false;
  try {
    renderScreen();
    // Texte des rappels (envoyé par l'ordinateur) gardé chiffré pour les notifications.
    if (S.data?.prefs?.reminders) void saveReminders(S.data.prefs.reminders).catch(() => {});
    if (S.data && !AL.locked && !localBtLoaded) (localBtLoaded = true), void loadSecret("bingers").then((v) => (LOCAL_BT = v || ""));
    if (NATIVE && S.data && !AL.locked) {
      void nativeReminders();
      widgetPush();
      if (!widgetFirst) (widgetFirst = true), setTimeout(() => void widgetTakePending(), 800);
      if (shared) setTimeout(sharedSheet, 0);
      if (soirPending) setTimeout(openSoir, 0);
    }
    if (S.data) setTimeout(backfillSeen, 0);
  } catch (err) {
    console.error(err);
    showCrash(err);
  }
}
function showCrash(err) {
  $app.innerHTML = `<div class="crash"><h1>Oups</h1><p>Bujo n’a pas pu s’afficher. Vos données ne sont pas touchées.</p>
    <p class="fine">Détail (à m’envoyer) : ${esc(String(err?.message || err))}${err?.stack ? ` · ${esc(String(err.stack).split("\n").slice(0, 3).join(" ← "))}` : ""}</p>
    <button class="btn wide" data-act="safe-home">Revenir à Jour</button>
    <button class="btn wide" data-act="safe-reset">Réinitialiser l’affichage (apparence et dernier écran)</button></div>`;
}
window.addEventListener("error", (e) => {
  if (!$app.innerHTML.trim()) showCrash(e.error || e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  if (!$app.innerHTML.trim()) showCrash(e.reason);
});
function renderScreen() {
  setMarkConfig(S.data?.prefs?.marks); // mes états du jour, réglés sur l'ordinateur
  if (!AL.locked && !(N.tab === "plus" && N.more === "journal" && N.jtab === "journal")) (PJ.open = false), (PJ.mode = null), (PJ.buf = "");
  try {
    applyTheme();
  } catch (err) {
    console.error(err);
  }
  try {
    updateBadge();
  } catch {
    /* pastille non prise en charge : sans conséquence */
  }
  if (!S.cfg || !S.key || !S.data) return renderSetup();
  if (AL.locked) return void ($app.innerHTML = appLockHtml());
  // Garde la saisie en cours (la page est redessinée après chaque synchronisation).
  const a = document.activeElement;
  const keep = a && $app.contains(a) && a.dataset.k ? { k: a.dataset.k, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  const view = { jour: viewToday, agenda: viewAgenda, listes: viewLists, ecrans: viewEcrans, plus: viewPlus }[N.tab] ?? viewToday;
  let v;
  try {
    v = view();
  } catch (err) {
    // Un écran qui plante : on le dit (pour pouvoir le corriger) et on propose de revenir à « Jour », au lieu d'une page vide.
    console.error(err);
    v = {
      title: "Oups",
      script: "cet écran n’a pas pu s’afficher",
      body: `<section class="card-plain"><p>Un souci est arrivé en affichant cet écran. Vos données ne sont pas touchées.</p>
        <p class="fine">Détail (à m’envoyer) : ${esc(String(err?.message || err))} · ${esc([N.tab, N.list ? "liste" : "", N.show ? "série" : "", N.project ? "projet" : "", N.more || ""].filter(Boolean).join(" / "))}</p>
        <button class="btn wide" data-act="safe-home">Revenir à Jour</button></section>`,
    };
  }
  // Le « + » de la page (s'il y en a un) devient le bouton + du milieu de la barre ; sinon, « Ajouter… ».
  let foot = v.foot ?? "";
  const fab = foot.match(/<button class="fab"([^>]*)>[^<]*<\/button>/);
  const fabAttrs = fab ? fab[1].match(/data-act="[^"]*"(?: data-id="[^"]*")?/)?.[0] : null;
  if (fab) foot = foot.replace(fab[0], "");
  // Les rangées qui défilent sur le côté (saisons, filtres…) gardent leur position quand la page se redessine.
  const where = [N.tab, N.list, N.show, N.project, N.more, N.etab].join("|");
  if (where === hsWhere) $app.querySelectorAll(HSCROLL).forEach((el, i) => (hsMemo[i] = el.scrollLeft));
  else hsMemo = {};
  const dock = dockKeys().map((k) => DOCK_ALL.find(([x]) => x === k));
  const tabBtn = ([k, label]) => `<button class="${dockOn(k) ? "on" : ""}" data-act="tab" data-id="${k}">${ICONS[k]}<span>${label}</span></button>`;
  const half = Math.ceil((dock.length + 1) / 2);
  $app.innerHTML = `
    ${v.hero ?? pageHead(v)}
    <main class="${v.cls ?? ""}">${v.body}</main>
    ${foot}
    <nav class="dock">${dock.slice(0, half).map(tabBtn).join("")}<button class="dock-add" ${fabAttrs ?? 'data-act="quickadd"'} aria-label="Ajouter">+</button>${dock.slice(half).map(tabBtn).join("")}<button class="${!dock.some(([k]) => dockOn(k)) ? "on" : ""}" data-act="menu">${ICONS.menu}<span>Menu</span></button></nav>`;
  $app.querySelectorAll(HSCROLL).forEach((el, i) => {
    if (hsMemo[i] != null) el.scrollLeft = hsMemo[i];
    else {
      // Première fois : l'élément choisi (ex. la saison en cours) bien visible.
      const on = el.querySelector(".on");
      if (on && on.offsetLeft + on.offsetWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - 16;
    }
  });
  // Nouvel écran : le titre arrive depuis un léger flou, le contenu monte en cascade.
  if (where !== hsWhere) {
    const m = $app.querySelector("main");
    if (m) (m.classList.remove("enter"), void m.offsetWidth, m.classList.add("enter"));
    $app.querySelector(".ph-titles")?.classList.add("enter");
  }
  hsWhere = where;
  if (keep) {
    const el = $app.querySelector(`[data-k="${keep.k}"]`);
    if (el) {
      el.value = keep.v;
      el.focus();
      try {
        el.setSelectionRange(keep.s, keep.e);
      } catch {
        /* champ sans sélection */
      }
    }
  }
}

const tick = (done, act, id, extra = "") => `<button class="tick ${done ? "on" : ""}" data-act="${act}" data-id="${id}" ${extra} aria-label="${done ? "Décocher" : "Cocher"}"><span></span></button>`;
const section = (title, inner, cls = "") => `<section class="block ${cls}"><h2>${title}</h2>${inner}</section>`;
const addForm = (act, ph, k, extra = "") => `<form class="inline-add" data-act="${act}" ${extra}><input name="t" data-k="${k}" placeholder="${esc(ph)}" enterkeyhint="done" /><button aria-label="Ajouter">+</button></form>`;

// ---------- Aujourd'hui ----------
function todoRow(t) {
  const late = t.day && t.day < today() && !t.done;
  return `<li class="row ${t.done ? "done" : ""}">${tick(t.done, "todo", t.id)}<span class="grow" data-act="todotext" data-id="${t.id}">${esc(t.text)}${late ? ` <small class="late">${esc(relDays(t.day))}</small>` : ""}</span><button class="x" data-act="deltodo" data-id="${t.id}" aria-label="Retirer">✕</button></li>`;
}
// ---------- Jour : le fil de la journée (semaine en haut, tout dans l'ordre de la journée) ----------
const DAY_LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
const weekOf = (d) => {
  const mon = addDays(d, -((dateOf(d).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
};
const svgI = (d, w = 20) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// ---------- Jour : la journée en 3 moments (matin, après-midi, soir) ----------
const MOMENTS = [
  { k: "libre", label: "✨ Quand je peux", from: -1, to: -1, base: null },
  { k: "matin", label: "☀️ Matin", from: 0, to: 720, base: 540 },
  { k: "aprem", label: "🌤 Après-midi", from: 720, to: 1080, base: 840 },
  { k: "soir", label: "🌙 Soir", from: 1080, to: 1441, base: 1200 },
];
const MOMENT_DONE = { matin: "🎉 Matinée bouclée !", aprem: "🎉 Après-midi bouclé !", soir: "🎉 Soirée bouclée !", libre: "🎉 Tout ce qui restait est fait !" };
const hmToMin = (hm) => {
  const m = String(hm ?? "").match(/^(\d{1,2})\s*[:h]\s*(\d{0,2})/);
  return m ? Number(m[1]) * 60 + Number(m[2] || 0) : -1;
};
/** Le moment d'une tâche (d'après sa place) ou d'un rendez-vous (d'après son heure). */
const momentOfMin = (min) => (min == null || min < 0 ? "libre" : (MOMENTS.find((m) => m.base != null && min >= m.from && min < m.to) ?? MOMENTS[3]).k);
/** Les tâches du jour (avec celles en retard, aujourd'hui). */
const tasksOfDay = (d) => {
  const t = today();
  return coll("todos")
    .filter((x) => (d === t ? x.day && ((x.day < t && !x.done) || x.day === t) : x.day === d))
    .sort((a, b) => (a.pos ?? 9999) - (b.pos ?? 9999) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
};
/** Jours d'affilée avec au moins une tâche faite (jusqu'à aujourd'hui, ou hier si rien encore aujourd'hui). */
function streakDays() {
  const done = new Set(coll("todos").filter((x) => x.done && x.doneAt).map((x) => x.doneAt));
  let d = today();
  if (!done.has(d)) d = addDays(d, -1);
  let n = 0;
  while (done.has(d) && n < 999) (n++, (d = addDays(d, -1)));
  return n;
}
function viewToday() {
  const t = today();
  const d = N.jsel || t;
  const isToday = d === t;
  const week = weekOf(d);
  const todos = coll("todos");
  const busy = (x) => todos.some((td) => td.day === x && !td.done);
  const tasks = tasksOfDay(d);
  const doneN = tasks.filter((x) => x.done).length;
  const left = tasks.length - doneN;
  const pct = tasks.length ? doneN / tasks.length : 0;
  const streak = isToday ? streakDays() : 0;
  const cheer = !tasks.length ? (isToday ? "rien d’obligatoire aujourd’hui ✦" : "aucune tâche ce jour-là") : !left ? "tout est fait, bravo 🎉" : left <= 3 ? `encore ${left} et c’est bouclé ✦` : `${left} choses à faire, une à la fois ✦`;
  const dayName = dateOf(d).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" });
  const hero = `<div class="fil-head mo-head">
      <div class="mo-top">
        <svg class="mo-ring" viewBox="0 0 36 36" role="img" aria-label="${doneN} tâches faites sur ${tasks.length}"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--surface)" stroke-width="4"></circle><circle cx="18" cy="18" r="15" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(pct * 94.2).toFixed(1)} 94.2" transform="rotate(-90 18 18)"></circle><text x="18" y="20.6" text-anchor="middle" font-size="8.5" fill="var(--ink)" style="font-family:var(--serif)">${tasks.length ? `${doneN}/${tasks.length}` : "✦"}</text></svg>
        <div class="mo-titles">
          <span class="mo-day">À faire <small>· ${esc(dayName)}</small></span>
          <span class="script mo-cheer">${esc(cheer)}</span>
        </div>
        <div class="mo-side">
          <div class="mo-acts">${statusHtml()}<button class="icon" data-act="menu" aria-label="Plus : journal, projets, appart…">⋯</button></div>
          ${streak > 1 ? `<span class="mo-streak" title="Jours d’affilée avec au moins une tâche faite">🔥 ${streak} jours</span>` : ""}
        </div>
      </div>
      <div class="week">
        <button class="wk-nav" data-act="jweek" data-id="-7" aria-label="Semaine précédente">‹</button>
        ${week
          .map(
            (x, i) =>
              `<button class="wd ${x === d ? "on" : ""} ${x === t ? "today" : ""}" data-act="jsel" data-id="${x}" aria-label="${esc(fmtDay(x))}"><span>${DAY_LETTERS[i]}</span><b>${Number(x.slice(8))}</b><i class="${busy(x) ? "dot" : ""}"></i></button>`,
          )
          .join("")}
        <button class="wk-nav" data-act="jweek" data-id="7" aria-label="Semaine suivante">›</button>
      </div>
    </div>`;

  // Seulement les tâches, rangées par moment (les rendez-vous sont dans l'agenda, les séries dans Séries).
  const groups = Object.fromEntries(MOMENTS.map((m) => [m.k, []]));
  for (const td of tasks) groups[momentOfMin(td.pos)].push({ kind: "todo", min: td.pos ?? 9999, td });
  const late = (td) => td.day && td.day < t && !td.done;
  const row = (it) => {
    if (it.kind === "ev") {
      const ev = it.ev;
      return `<button class="mo-ev" data-act="event" data-id="${ev.id}" style="${evStyle(ev)}"><b>${esc(ev.start)}</b><span class="grow">${evIcon(ev)} ${esc(ev.title)}</span>${ev.end ? `<small>→ ${esc(ev.end)}</small>` : ""}</button>`;
    }
    if (it.kind === "show") {
      const x = it.x;
      const img = image(x.poster);
      return `<div class="mo-show" data-act="openshow-tab" data-id="${x.id}"><span class="fl-poster">${img ? `<img src="${img}" alt="" />` : ""}</span><span class="grow"><b>${esc(x.title)}</b><small>${esc(epCode(x.next))} à voir</small></span><button class="fl-seen" data-act="epseen" data-id="${x.id}">✓ Vu</button></div>`;
    }
    const td = it.td;
    return `<div class="mo-todo ${td.done ? "done" : ""}">${tick(td.done, "todo", td.id)}<span class="grow" data-act="todotext" data-id="${td.id}">${esc(td.text)}${late(td) ? ` <small class="late">${esc(relDays(td.day))}</small>` : ""}</span><button class="mo-move" data-act="todomoment" data-id="${td.id}" aria-label="Changer « ${esc(td.text)} » de moment">⇅</button></div>`;
  };
  const sections = MOMENTS.map((m) => {
    const items = groups[m.k].sort((a, b) => a.min - b.min || (a.kind === "todo") - (b.kind === "todo"));
    if (m.k === "libre" && !items.length) return "";
    const ts = items.filter((x) => x.kind === "todo");
    const dn = ts.filter((x) => x.td.done).length;
    const complete = ts.length && dn === ts.length;
    return `<section class="mo mo-${m.k} ${complete ? "complete" : ""}">
        <div class="mo-h"><b>${m.label}</b>${ts.length ? `<span>${dn} / ${ts.length}${complete ? " ✓" : ""}</span>` : ""}</div>
        ${items.map(row).join("") || `<p class="mo-empty">${m.k === "matin" ? "Rien ce matin" : m.k === "aprem" ? "Rien cet après-midi" : "Rien ce soir"}</p>`}
        ${m.k === "libre" ? `<p class="mo-hint">Touchez ⇅ pour placer une tâche le matin, l’après-midi ou le soir.</p>` : ""}
      </section>`;
  }).join("");
  const global = todos.filter((x) => !x.day && (!x.done || x.doneAt === t)).sort((a, b) => !!a.done - !!b.done || (a.order ?? a.createdAt) - (b.order ?? b.createdAt));
  return {
    hero,
    cls: "fil",
    body: `
      ${isToday ? "" : `<div class="fl-head"><h2>${esc(fmtDay(d))}</h2><button class="link" data-act="jsel" data-id="${t}">aujourd’hui ›</button></div>`}
      ${sections}
      ${addForm("addtodo", isToday ? "Ajouter une tâche pour aujourd’hui…" : `Ajouter pour ${fmtShort(d)}…`, "todo-day", `data-day="${d}"`)}
      ${section(`Sans date`, `<ul class="rows">${global.map(todoRow).join("") || `<li class="empty">Liste vide 🎉</li>`}</ul>${addForm("addtodo", "Ajouter une tâche…", "todo-all")}`, "c3")}`,
  };
}
/** Choisir le moment d'une tâche. */
function momentSheet(td) {
  if (!td) return;
  const cur = momentOfMin(td.pos);
  openSheet(
    "Quand ?",
    `<p class="muted">${esc(td.text)}</p>
     <div class="mo-pick">${MOMENTS.map((m) => `<button type="button" class="${cur === m.k ? "on" : ""}" data-act2="moment" data-k="${m.k}" data-t="${td.id}">${m.label}</button>`).join("")}</div>`,
  );
}
function setMoment(id, k) {
  const td = find("todos", id);
  if (!td) return;
  const m = MOMENTS.find((x) => x.k === k);
  if (!m || m.base == null) return patch("todos", id, { pos: undefined });
  // À la fin du moment choisi (après les autres tâches déjà placées là).
  const others = tasksOfDay(td.day || today()).filter((x) => x.id !== id && x.pos != null && x.pos >= m.from && x.pos < m.to);
  const pos = Math.min(m.to - 1, Math.max(m.base, ...others.map((x) => x.pos + 1)));
  patch("todos", id, { pos });
}
/** Petite fête quand un moment (ou la journée) est bouclé. */
/** Petites paillettes qui partent de la case cochée. */
function sparkle(el) {
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = el.getBoundingClientRect();
  const cols = ["var(--pop1)", "var(--pop2)", "var(--pop3)", "var(--pop4)", "var(--accent)", "#fff"];
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 24 + Math.random() * 30;
    const s = document.createElement("i");
    s.className = "spark";
    s.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${cols[i % cols.length]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px`;
    document.body.append(s);
    setTimeout(() => s.remove(), 800);
  }
}
function celebrate(id) {
  const td = find("todos", id);
  if (!td?.done || !td.day || td.day > today()) return;
  const tasks = tasksOfDay(today());
  if (tasks.length && tasks.every((x) => x.done)) return confetti("🎉 Journée bouclée, bravo !");
  const k = momentOfMin(td.pos);
  const same = tasks.filter((x) => momentOfMin(x.pos) === k);
  if (same.length && same.every((x) => x.done)) confetti(MOMENT_DONE[k]);
}
function confetti(msg) {
  toast(msg);
  const box = document.createElement("div");
  box.className = "confetti";
  const colors = ["var(--pop1)", "var(--pop2)", "var(--pop3)", "var(--pop4)", "var(--pop5)", "var(--accent)"];
  box.innerHTML = Array.from({ length: 36 }, (_, i) => `<i style="left:${Math.round(Math.random() * 100)}%;background:${colors[i % colors.length]};animation-delay:${(Math.random() * 0.25).toFixed(2)}s;transform:rotate(${Math.round(Math.random() * 360)}deg)"></i>`).join("");
  document.body.append(box);
  setTimeout(() => box.remove(), 1800);
  navigator.vibrate?.([20, 40, 20]);
}

/** Le bouton + du milieu : tout ajouter depuis n'importe où. */
function quickAddGo(k) {
  if (k === "tache") return newTodoSheet(N.tab === "jour" ? N.jsel : null);
  if (k === "rdv") return eventSheet();
  if (k === "vu") return consumedSheet();
  if (k === "activite") return logSheet(null, today());
  if (k === "page") return entrySheet();
  if (k === "liste") return listPickSheet();
}
/** « dentiste samedi 14h », « pain demain » : le jour et l'heure trouvés dans une phrase. */
function parsePhrase(raw) {
  const t = today();
  let txt = ` ${String(raw ?? "").trim()} `;
  let day = null;
  let time = null;
  const mt = txt.match(/\s(?:à\s*|a\s+)?(\d{1,2})\s*(?:h|:)\s*(\d{2})?(?=[\s,.!])/i);
  if (mt && Number(mt[1]) < 24) {
    time = `${mt[1].padStart(2, "0")}:${mt[2] ?? "00"}`;
    txt = txt.replace(mt[0], " ");
  }
  for (const [w, n] of [["après-demain", 2], ["apres-demain", 2], ["aujourd['’]hui", 0], ["ce soir", 0], ["demain", 1]]) {
    const re = new RegExp(`\\s${w}(?=[\\s,.!])`, "i");
    if (re.test(txt)) {
      day = addDays(t, n);
      txt = txt.replace(re, " ");
      if (w === "ce soir" && !time) time = "19:00";
      break;
    }
  }
  if (!day) {
    const wd = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
    for (let i = 0; i < 7; i++) {
      const re = new RegExp(`\\s(?:ce\\s+|le\\s+)?${wd[i]}(?:\\s+prochain)?(?=[\\s,.!])`, "i");
      if (re.test(txt)) {
        let d = addDays(t, 1);
        while (dateOf(d).getDay() !== i) d = addDays(d, 1);
        day = d;
        txt = txt.replace(re, " ");
        break;
      }
    }
  }
  if (!day) {
    const md = txt.match(/\s(?:le\s+)?(\d{1,2})[/.](\d{1,2})(?=[\s,.!])/i);
    const dm = txt.match(/\sle\s+(\d{1,2})(?=[\s,.!])/i);
    if (md) {
      let d = `${t.slice(0, 4)}-${md[2].padStart(2, "0")}-${md[1].padStart(2, "0")}`;
      if (d < t) d = `${Number(t.slice(0, 4)) + 1}${d.slice(4)}`;
      if (!Number.isNaN(dateOf(d).getTime())) (day = d), (txt = txt.replace(md[0], " "));
    } else if (dm && Number(dm[1]) >= 1 && Number(dm[1]) <= 31) {
      let d = `${t.slice(0, 7)}-${dm[1].padStart(2, "0")}`;
      if (d < t) d = addMonths(`${t.slice(0, 7)}-01`, 1).slice(0, 7) + `-${dm[1].padStart(2, "0")}`;
      day = d;
      txt = txt.replace(dm[0], " ");
    }
  }
  const title = txt.replace(/\s+/g, " ").trim().replace(/^(à|a|le)\s+/i, "");
  return { title: title ? title[0].toUpperCase() + title.slice(1) : "", day, time };
}
const phraseLabel = (p) => (p.time ? `📅 Rendez-vous · ${dayLong(p.day ?? today())} à ${hourLabel(p.time)}` : `☐ Tâche · ${p.day ? dayLong(p.day) : "sans date"}`);
function quickAddSheet() {
  const tile = (k, icon, label, c) => `<button type="button" class="ev-tile qa-tile" data-act2="qa" data-k="${k}" style="--c:${pop(c)}"><span><i>${icon}</i>${label}</span></button>`;
  openSheet(
    "Ajouter",
    `<input class="ev-title" name="phrase" placeholder="Écris : dentiste samedi 14h" autocomplete="off" enterkeyhint="done" aria-label="Écrire ce qu’il faut ajouter" />
     <p class="qa-sug" data-sum="phrase" hidden></p>
     <p class="ev-lbl">Ou choisis</p>
     <div class="ev-tiles qa-tiles">
      ${tile("tache", "☐", "Tâche", 3)}${tile("rdv", "📅", "Rendez-vous", 2)}${tile("vu", "🎬", "J’ai vu / lu", 1)}
      ${tile("activite", "⏱️", "Activité", 4)}${tile("page", "📖", "Page", 5)}${tile("liste", "🛒", "Liste", 6)}
     </div>`,
    {
      submitLabel: "Ajouter",
      sync: (form) => {
        const p = parsePhrase(form.phrase.value);
        const sug = form.querySelector(".qa-sug");
        sug.hidden = !p.title;
        sug.textContent = p.title ? `${phraseLabel(p)} : « ${p.title} »` : "";
        uiShow(form.querySelector(".sheet-actions button.primary"), !!p.title);
        uiSay(form, p.time ? `Ajouter le rendez-vous` : `Ajouter la tâche`);
      },
      submit: (f) => {
        const p = parsePhrase(f.phrase);
        if (!p.title) return false;
        if (p.time) put("events", { id: uid(), title: p.title, kind: "rdv", date: p.day ?? today(), start: p.time, repeat: "none", pop: 2 });
        else put("todos", { id: uid(), text: p.title, done: false, ...(p.day ? { day: p.day } : {}) });
        vibrate();
        toast(`✓ ${phraseLabel(p)}`);
      },
    },
  );
}
/** Le samedi qui vient (ou aujourd'hui, le week-end). */
const weekendDay = () => {
  const t = today();
  const w = dateOf(t).getDay();
  return w === 6 || w === 0 ? t : addDays(t, 6 - w);
};
function newTodoSheet(day) {
  const t = today();
  const opts = [[t, "Aujourd’hui"], [addDays(t, 1), "Demain"], ...(weekendDay() !== t && weekendDay() !== addDays(t, 1) ? [[weekendDay(), "Ce week-end"]] : []), ["", "Sans date"]];
  const has = day == null || opts.some(([v]) => v === day);
  const cur = day == null ? t : has ? day : "other";
  const tg = tags();
  openSheet(
    "Nouvelle tâche",
    `<div class="evf">
       <input class="ev-title" name="text" required autofocus placeholder="Quoi ? ex. Appeler la banque" aria-label="Tâche" />
       <div><p class="ev-lbl">Quand</p>${uiChips("when", [...opts, ["other", "📅 Autre"]], cur)}
         <input class="ev-other" type="date" name="day" value="${esc(day && !has ? day : t)}" aria-label="Autre jour" style="display:none" /></div>
       <div class="td-hour"><p class="ev-lbl">Heure (avec un rappel)</p>${uiChips("hour", [["", "Pas d’heure"], ...["09:00", "12:00", "14:00", "18:00"].map((h) => [h, hourLabel(h)]), ["other", "⏱"]], "")}
         <input class="ev-other" type="time" name="hourother" aria-label="Heure" style="display:none" /></div>
       ${tg.length ? uiRows([uiRow("tag", "Étiquette", uiChips("tag", [["", "Aucune"], ...tg.map((x) => [x.key, `${x.icon} ${esc(x.label)}`])], ""))]) : ""}
     </div>`,
    {
      submitLabel: "Ajouter",
      sync: (form, ch) => {
        const w = uiVal(form, "when");
        const h = uiVal(form, "hour");
        uiShow(form.day, w === "other");
        uiShow(form.hourother, h === "other");
        uiShow(form.querySelector(".td-hour"), w !== "");
        if (ch?.name === "when" && w === "other") setTimeout(() => form.day.showPicker?.(), 0);
        if (ch?.name === "hour" && h === "other") setTimeout(() => form.hourother.showPicker?.(), 0);
        const d = w === "other" ? form.day.value || t : w;
        const hh = h === "other" ? form.hourother.value : h;
        const tag = tg.find((x) => x.key === uiVal(form, "tag"));
        uiSum(form, "tag", tag ? `${tag.icon} ${tag.label}` : "aucune");
        uiSay(form, !d ? "Ajouter sans date" : `Ajouter pour ${dayLong(d)}${hh ? ` à ${hourLabel(hh)}` : ""}`);
      },
      submit: (f) => {
        if (!f.text.trim()) return false;
        const when = f.when === "other" ? f.day || t : f.when || undefined;
        const hh = f.hour === "other" ? f.hourother : f.hour;
        const pos = when && hh ? Number(hh.slice(0, 2)) * 60 + Number(hh.slice(3, 5)) : undefined;
        put("todos", { id: uid(), text: f.text.trim(), done: false, ...(when ? { day: when } : {}), ...(pos != null ? { pos } : {}), ...(f.tag ? { tag: f.tag } : {}) });
        vibrate();
        toast(when && when !== t ? `☐ Tâche prévue ${relDays(when)}` : "☐ Tâche ajoutée");
      },
    },
  );
}
function listPickSheet() {
  const lists = [...coll("lists")].filter((l) => l.kind !== "gallery").sort(byOrder);
  if (!lists.length) return toast("Aucune liste à cocher pour l’instant.");
  openSheet(
    "Ajouter dans une liste",
    `${fld("Liste", radios("list", lists.map((l) => [l.id, `${esc(l.icon)} ${esc(l.name)}`]), lists[0].id))}
     ${fld("Quoi ? (plusieurs : virgules)", `<input name="text" required autofocus />`)}`,
    {
      submitLabel: "Ajouter",
      submit: (f) => {
        const parts = f.text.split(",").map((x) => x.trim()).filter(Boolean);
        if (!parts.length) return false;
        let order = Date.now();
        for (const text of parts) put("listItems", { id: uid(), listId: f.list, text, done: false, order: order++ });
        vibrate();
        toast(`✓ Ajouté à ${find("lists", f.list)?.name ?? "la liste"}`);
      },
    },
  );
}


// ---------- Séries à suivre (Bingers, via l'ordinateur) ----------
const epCode = (e) => (e ? `S${e.season} · É${e.number}` : "");
function upNextHtml() {
  const t0 = today();
  const list = coll("screen")
    .filter((t) => t.kind === "show" && t.next && (!t.next.aired_at || t.next.aired_at.slice(0, 10) <= t0) && !["stopped", "watch_later", "completed"].includes(t.status))
    .sort((a, b) => (b.lastWatchedAt ?? "").localeCompare(a.lastWatchedAt ?? ""))
    .slice(0, 3);
  if (!list.length) return "";
  const waiting = coll("screenActions").length;
  return section(
    `▶ Mes séries${waiting ? ` <small>${waiting} en attente d’envoi</small>` : ""}`,
    `<ul class="rows">${list
      .map((t) => {
        const img = image(t.poster);
        return `<li class="row un" data-act="openshow-tab" data-id="${t.id}"><span class="un-img">${img ? `<img src="${img}" alt="" />` : "📺"}</span><span class="grow"><b>${esc(t.title)}</b><small class="muted d-block">${esc(epCode(t.next))}${t.next.title ? ` · ${esc(t.next.title)}` : ""}</small></span><button class="pill" data-act="epseen" data-id="${t.id}">✓ Vu</button></li>`;
      })
      .join("")}</ul><button class="link" data-act="goto-ecrans" data-id="suivre">Toutes mes séries ›</button>`,
    "c5",
  );
}

// ---------- Agenda ----------
/** Un rendez-vous dans un fil (heure, point coloré, carte). */
function filEvent(ev, time) {
  return `<span class="fl-time">${esc(time)}</span><span class="fl-rail"><i style="background:${ev.color || pop(ev.pop)}"></i></span>
    <button class="fl-card ev" data-act="event" data-id="${ev.id}" style="${evStyle(ev)}"><b>${evIcon(ev)} ${esc(ev.title)}</b>${ev.end ? `<small>jusqu’à ${esc(ev.end)}${ev.kind === "travail" ? " · travail" : ""}</small>` : ""}${ev.note ? `<small>${esc(ev.note)}</small>` : ""}</button>`;
}
function viewAgenda() {
  const [y, m] = N.month.split("-").map(Number);
  const first = `${N.month}-01`;
  const last = isoOf(new Date(y, m, 0));
  const offset = (dateOf(first).getDay() + 6) % 7;
  const start = addDays(first, -offset);
  const end = addDays(last, (7 - ((offset + daysBetween(first, last) + 1) % 7)) % 7);
  const evs = eventsBetween(start, end);
  const byDay = new Map();
  for (const e of evs) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const t = today();
  const cells = [];
  const predicted = new Set(myCycle().predicted);
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const list = (byDay.get(d) ?? []).filter(({ ev }) => ev.kind !== "travail");
    const mk = markOf(d)?.marks ?? [];
    cells.push(
      `<button class="ag-day ${d.slice(0, 7) !== N.month ? "out" : ""} ${d === t ? "today" : ""} ${d === N.aday ? "sel" : ""} ${mk.includes("vacances") ? "vac" : ""} ${predicted.has(d) ? "cyc" : ""}" data-act="aday" data-id="${d}" aria-label="${esc(fmtDay(d))}"><b>${Number(d.slice(8))}</b><span class="ag-dots">${list
        .slice(0, 3)
        .map(({ ev }) => `<i style="background:${ev.color || pop(ev.pop)}"></i>`)
        .join("")}${mk.length && !mk.includes("vacances") ? `<i class="mk"></i>` : ""}</span></button>`,
    );
  }
  const head = `<div class="ag-nav"><button class="ph-btn" data-act="month" data-id="-1" aria-label="Mois précédent">‹</button><b>${MONTHS[m - 1]} ${y}</b><button class="ph-btn" data-act="month" data-id="1" aria-label="Mois suivant">›</button></div>
    <div class="ag-wk">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<span>${x}</span>`).join("")}</div>
    <div class="ag-grid">${cells.join("")}</div>`;
  const d = N.aday;
  const dayEvs = eventsBetween(d, d).map(({ ev }) => ev);
  const dayTodos = coll("todos").filter((x) => x.day === d);
  const soon = eventsBetween(addDays(t, 1), addDays(t, 30))
    .filter((e) => e.ev.kind !== "travail")
    .slice(0, 12);
  const mk = markOf(d);
  const cur = mk?.marks ?? [];
  const markBtn = (x) => `<button class="${cur.includes(x.k) ? "on" : ""}" data-act="mark" data-id="${x.k}">${x.icon} ${esc(x.label)}</button>`;
  const shownM = DAY_MARKS.filter((x) => !x.hidden || cur.includes(x.k));
  const marksHtml = `<p class="ag-mh">Les bons moments</p><div class="ag-marks">${shownM.filter((x) => x.good || x.off).map(markBtn).join("")}</div>
    <p class="ag-mh">Les jours plus durs</p><div class="ag-marks">${shownM.filter((x) => !x.good && !x.off).map(markBtn).join("")}</div>
    ${cur.includes("vacances") ? `<p class="fine">🌴 Vacances : le travail disparaît de ce jour.</p>` : cur.includes("malade") ? `<label class="nowork"><input type="checkbox" data-act="nowork" ${mk?.noWork ? "checked" : ""} /> Pas de travail ce jour-là</label>` : ""}`;
  return {
    title: "Agenda",
    script: d === t ? "aujourd’hui" : relDays(d),
    head,
    body: `
      <div class="fl-head"><h2>${esc(fmtDay(d))}</h2>${N.month !== t.slice(0, 7) || d !== t ? `<button class="link" data-act="agenda-today">aujourd’hui ›</button>` : ""}</div>
      ${
        dayEvs.length || dayTodos.length
          ? `<div class="fl">${dayEvs.map((ev) => filEvent(ev, ev.start || "Journée")).join("")}${
              dayTodos.length ? `<span class="fl-time"></span><span class="fl-rail"><i class="sq"></i></span><div class="fl-tasks"><ul class="rows">${dayTodos.map(todoRow).join("")}</ul></div>` : ""
            }</div>`
          : `<p class="muted center">Rien de prévu ce jour-là.</p>`
      }
      ${seenDayHtml(d)}
      <section class="card-plain"><h3>État du jour</h3>${marksHtml}</section>
      ${
        soon.length
          ? `<section class="card-plain"><h3>Bientôt</h3><ul class="rows">${soon
              .map(({ ev, date }) => `<li class="row ev" data-act="event" data-id="${ev.id}"><span class="time">${esc(fmtShort(date))}</span><span class="grow">${evIcon(ev)} ${esc(ev.title)}${ev.start ? ` <small class="muted">${esc(ev.start)}</small>` : ""}</span></li>`)
              .join("")}</ul></section>`
          : ""
      }`,
    foot: `<button class="fab" data-act="newevent" aria-label="Nouvel événement">+</button>`,
  };
}

// ---------- Vu / lu : l'historique jour par jour, modifiable ----------
/** Ce qui a été vu, lu ou coché tel jour : films et livres des galeries, épisodes notés, listes cochées (sauf courses). */
function seenOfDay(d) {
  const lists = new Map(coll("lists").map((l) => [l.id, l]));
  const items = coll("listItems").filter((i) => {
    const l = lists.get(i.listId);
    return l && l.kind === "gallery" && i.doneAt === d && isFinished(l, i.status);
  });
  const names = items.map((i) => fold(itemLabel(i.text)));
  const logs = coll("dayLogs").filter((l) => l.date === d && (l.tag === SCREEN_TAG.key || l.tag === "lecture") && !names.some((n) => fold(l.text || "").startsWith(n)));
  const checks = coll("listItems").filter((i) => {
    const l = lists.get(i.listId);
    return l && l.kind !== "gallery" && i.done && i.checkedAt === d && !isShoppingList(l);
  });
  return [
    ...items.map((i) => ({ key: "i:" + i.id, icon: lists.get(i.listId).icon || "🎬", title: itemLabel(i.text), sub: lists.get(i.listId).name, img: phUrl(i.image) })),
    ...logs.map((l) => ({ key: "l:" + l.id, icon: l.tag === "lecture" ? "📚" : "📺", title: l.text, sub: l.minutes ? fmtMin(l.minutes) : "noté dans ma journée", img: logPoster(l.text) })),
    ...checks.map((i) => ({ key: "c:" + i.id, icon: lists.get(i.listId).icon || "✅", title: itemLabel(i.text), sub: `coché · ${lists.get(i.listId).name}` })),
  ];
}
// ---------- Musique : la chanson du jour (un lien Tidal, Spotify, Deezer… ou le titre tapé) ----------
const MUSIC_LINK = /https?:\/\/(?:\S+\.)?(?:tidal\.com|spotify\.com|deezer\.com|deezer\.page\.link|music\.apple\.com|music\.youtube\.com|soundcloud\.com)\/\S+/i;
const songOf = (d) => coll("journal").filter((j) => j.date === d && j.song?.title).sort((a, b) => b.createdAt - a.createdAt)[0]?.song ?? null;
/** Le titre, l'artiste et la pochette d'un lien de musique (page du morceau lue par le téléphone). */
async function songFromLink(link) {
  let url = link.trim();
  const tid = /tidal\.com\/(?:browse\/)?(?:album\/\d+\/)?track\/(\d+)/i.exec(url);
  if (tid) url = `https://tidal.com/browse/track/${tid[1]}`;
  const get = async (u, json) => {
    const r = await plug("CapacitorHttp").request({ url: u, method: "GET", headers: { Accept: json ? "application/json" : "text/html", "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36" }, responseType: "text" });
    if (r.status >= 400) throw new Error(String(r.status));
    return typeof r.data === "string" ? r.data : JSON.stringify(r.data);
  };
  let title = "", artist = "", cover = "";
  try {
    const html = await get(url);
    const meta = (p) => (new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']*)["']`, "i").exec(html) || new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${p}["']`, "i").exec(html) || [])[1] || "";
    const un = (x) => x.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "’").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
    title = un(meta("og:title") || (/<title>([^<]*)<\/title>/i.exec(html) || [])[1] || "");
    const desc = un(meta("og:description") || meta("music:musician_description") || "");
    cover = meta("og:image") || meta("twitter:image");
    title = title.replace(/\s*[|–-]\s*(TIDAL|Spotify|Deezer|Apple Music|YouTube Music|SoundCloud)\s*$/i, "").replace(/\s+on\s+TIDAL$/i, "");
    let m;
    if ((m = /^(.+?)\s+(?:by|de|par)\s+(.+)$/i.exec(title))) (title = m[1]), (artist = m[2]);
    else if ((m = /^(.+?)\s+[-–]\s+(.+)$/.exec(title))) (artist = m[1]), (title = m[2]);
    if (!artist && desc) artist = (/^(?:Listen to .+? by |Écoute[rz]? .+? de )?([^·•|,.]+)/i.exec(desc) || [])[1]?.trim() || "";
  } catch (e) {
    console.error(e);
  }
  if (cover) {
    try {
      const raw = await nhttp(cover, { image: true });
      cover = raw ? await shrinkImg(raw, 240) : "";
    } catch {
      cover = "";
    }
  }
  return { title, artist, cover };
}
async function shrinkImg(src, max) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82);
}
function songSheet(day = today(), link = "") {
  const cur = songOf(day);
  openSheet(
    "🎵 Chanson du jour",
    `<div class="song-prev"><span class="song-cover">${cur?.cover ? `<img src="${cur.cover}" alt="" />` : "🎵"}</span><span class="grow"><b data-song="t">${esc(cur?.title ?? "")}</b><small data-song="a">${esc(cur?.artist ?? "")}</small></span></div>
     ${NATIVE_HTTP ? `<label class="song-q"><span aria-hidden="true">🔎</span><input data-songq placeholder="Un titre ou un artiste…" autocomplete="off" enterkeyhint="search" aria-label="Chercher une chanson" /></label><div class="song-res" id="song-res"></div>` : ""}
     ${uiRows([uiRow("day", "Le jour", `<input type="date" name="day" value="${day}" max="${today()}" aria-label="Jour de la chanson" />`)])}
     <label class="f"><span>Ou un lien Tidal, Spotify, Deezer…</span><span class="song-link"><input name="link" value="${esc(link || cur?.link || "")}" inputmode="url" placeholder="Colle le lien du morceau" />${PASTE_BTN('input[name="link"]')}</span></label>
     ${NATIVE_HTTP ? `<button type="button" class="btn wide soft" data-act2="songfetch">🔎 Trouver le titre et la pochette</button>` : ""}
     ${fld("Titre", `<input name="title" value="${esc(cur?.title ?? "")}" placeholder="Pink + White" />`)}
     ${fld("Artiste", `<input name="artist" value="${esc(cur?.artist ?? "")}" placeholder="Frank Ocean" />`)}
     <input type="hidden" name="cover" value="${esc(cur?.cover ?? "")}" />
     ${cur?.link ? `<a class="btn wide" href="${esc(cur.link)}" target="_blank" rel="noopener">▶ ${/tidal/i.test(cur.link) ? "Écouter sur Tidal" : "Écouter"}</a>` : ""}
     ${cur ? `<button type="button" class="btn wide danger-soft" data-act2="songdel" data-id="${day}">Retirer la chanson de ce jour</button>` : ""}`,
    {
      submitLabel: "Garder la chanson",
      sync: (form) => uiSum(form, "day", calLabel(form.day.value || today()).replace(/^\S+ /, "")),
      submit: (f) => {
        const title = (f.title || "").trim();
        if (!title) return alert("Donne au moins le titre de la chanson."), false;
        const d = f.day && f.day <= today() ? f.day : today();
        const song = { title, artist: (f.artist || "").trim() || undefined, link: (f.link || "").trim() || undefined, cover: f.cover || undefined, at: Date.now() };
        const e = coll("journal").filter((j) => j.date === d).sort((a, b) => b.createdAt - a.createdAt)[0];
        if (e) patch("journal", e.id, { song });
        else put("journal", { id: uid(), date: d, text: "", song, createdAt: Date.now() });
        vibrate();
        toast(`🎵 « ${title} » gardée pour le ${fmtShort(d)}`);
      },
    },
  );
  if (link && NATIVE_HTTP) setTimeout(() => $sheet.querySelector('[data-act2="songfetch"]')?.click(), 50);
}
/** Chercher une chanson par son titre ou son artiste (base Deezer, sans clé ; iTunes si Deezer ne répond pas). */
let SONG_RES = [];
async function songSearch(q) {
  const f = q.trim();
  if (f.length < 2) return [];
  try {
    const d = await nhttp(`https://api.deezer.com/search?${new URLSearchParams({ q: f, limit: "8" })}`);
    const xs = (d.data ?? []).map((x) => ({ title: x.title_short || x.title, artist: x.artist?.name ?? "", album: x.album?.title ?? "", cover: x.album?.cover_medium || x.album?.cover || "" }));
    if (xs.length) return xs;
  } catch (e) {
    console.error(e);
  }
  try {
    const d = await nhttp(`https://itunes.apple.com/search?${new URLSearchParams({ term: f, entity: "song", limit: "8", country: "FR" })}`);
    return (d.results ?? []).map((x) => ({ title: x.trackName, artist: x.artistName, album: x.collectionName ?? "", cover: x.artworkUrl100?.replace("100x100", "300x300") ?? "" }));
  } catch (e) {
    console.error(e);
    return null;
  }
}
let songTimer = 0;
let songSeq = 0;
async function songSearchShow(q) {
  const box = $sheet.querySelector("#song-res");
  if (!box) return;
  if (q.trim().length < 2) return void (box.innerHTML = "");
  const n = ++songSeq;
  box.innerHTML = `<p class="fine">Je cherche…</p>`;
  const xs = await songSearch(q);
  if (n !== songSeq) return;
  SONG_RES = xs ?? [];
  box.innerHTML = xs === null
    ? `<p class="fine">Pas de connexion à la base de musique : tape le titre et l’artiste plus bas.</p>`
    : xs.length
      ? xs.map((x, i) => `<button type="button" class="song-r" data-act2="songpick" data-id="${i}">${x.cover ? `<img data-cover="${esc(x.cover)}" alt="" />` : `<span>🎵</span>`}<span class="grow"><b>${esc(x.title)}</b><small>${esc(x.artist)}${x.album ? ` · ${esc(x.album)}` : ""}</small></span></button>`).join("")
      : `<p class="fine">Rien trouvé pour « ${esc(q.trim())} ».</p>`;
  // Les pochettes arrivent ensuite (la page n'affiche que des images déjà chargées par le téléphone).
  for (const img of box.querySelectorAll("img[data-cover]")) {
    nhttp(img.dataset.cover, { image: true })
      .then((u) => u && n === songSeq && (img.src = u))
      .catch(() => {});
  }
}
async function songPick(i) {
  const x = SONG_RES[i];
  const form = $sheet.querySelector("form");
  if (!x || !form) return;
  form.title.value = x.title;
  form.artist.value = x.artist;
  if (!form.link.value.trim()) form.link.value = `https://listen.tidal.com/search?q=${encodeURIComponent(`${x.title} ${x.artist}`.trim())}`;
  form.querySelector('[data-song="t"]').textContent = x.title;
  form.querySelector('[data-song="a"]').textContent = x.artist;
  $sheet.querySelector("#song-res").innerHTML = "";
  $sheet.querySelector("[data-songq]").value = "";
  vibrate();
  let cover = "";
  try {
    const raw = x.cover ? await nhttp(x.cover, { image: true }) : "";
    cover = raw ? await shrinkImg(raw, 240) : "";
  } catch {
    cover = "";
  }
  form.cover.value = cover;
  form.querySelector(".song-cover").innerHTML = cover ? `<img src="${cover}" alt="" />` : "🎵";
}
async function songFetch(btn) {
  const form = btn.closest("form");
  const link = form.link.value.trim();
  if (!/^https?:\/\//.test(link)) return toast("Colle d’abord le lien du morceau.");
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Je cherche…";
  const r = await songFromLink(link);
  btn.disabled = false;
  btn.textContent = label;
  if (!r.title) return toast("Je n’ai pas trouvé le titre : tape-le à la main.");
  form.title.value = r.title;
  form.artist.value = r.artist;
  form.cover.value = r.cover;
  form.querySelector('[data-song="t"]').textContent = r.title;
  form.querySelector('[data-song="a"]').textContent = r.artist;
  form.querySelector(".song-cover").innerHTML = r.cover ? `<img src="${r.cover}" alt="" />` : "🎵";
}
function songCard(d) {
  const sg = songOf(d);
  return sg
    ? `<button class="song-card" data-act="song" data-id="${d}"><span class="song-cover">${sg.cover ? `<img src="${sg.cover}" alt="" />` : "🎵"}</span><span class="grow"><b>${esc(sg.title)}</b><small>${esc(sg.artist ?? "")}${sg.link && /tidal/i.test(sg.link) ? " · Tidal" : ""}</small></span><i aria-hidden="true">▶</i></button>`
    : `<button class="song-card empty" data-act="song" data-id="${d}"><span class="song-cover">🎵</span><span class="grow"><b>Une chanson pour ${d === today() ? "aujourd’hui" : "ce jour"} ?</b><small>colle un lien Tidal ou tape le titre</small></span><i aria-hidden="true">＋</i></button>`;
}
function viewMusique() {
  const songs = coll("journal").filter((j) => j.song?.title).sort((a, b) => b.date.localeCompare(a.date));
  const months = [...new Set(songs.map((j) => j.date.slice(0, 7)))];
  return {
    back: true,
    title: "Musique",
    script: "mes chansons du jour",
    body: `${songCard(today())}
      ${months.map((mm) => `<div class="vl-mh"><h2>${MONTHS[Number(mm.slice(5)) - 1].replace(/^./, (c) => c.toUpperCase())} ${mm.slice(0, 4)}</h2><small>${songs.filter((j) => j.date.startsWith(mm)).length}</small></div>
        <div class="mu-grid">${songs.filter((j) => j.date.startsWith(mm)).map((j) => `<button class="mu-tile" data-act="song" data-id="${j.date}">${j.song.cover ? `<img src="${j.song.cover}" alt="" loading="lazy" />` : `<span>🎵</span>`}<b>${esc(j.song.title)}</b><small>${esc(j.song.artist ?? "")} · ${Number(j.date.slice(8))} ${MONTHS_SHORT_FR[Number(j.date.slice(5, 7)) - 1]}</small></button>`).join("")}</div>`).join("") || `<p class="empty">Tes chansons du jour s’afficheront ici, avec leurs pochettes.</p>`}`,
  };
}

// ---------- Vu & lu : le mur d'affiches, ma note, le bilan du mois ----------
const NOTES = [["coeur", "♥", "Coup de cœur"], ["5", "★★★★★", "Génial"], ["4", "★★★★", "Très bien"], ["3", "★★★", "Bien"], ["2", "★★", "Moyen"], ["bof", "bof", "Bof"]];
const noteLabel = (n) => NOTES.find(([k]) => k === n)?.[1] ?? "";
const seenBase = (text) => String(text || "").split(" · ")[0].trim();
/** Tout ce que j'ai vu ou lu, regroupé par mois et par titre (les épisodes d'une série comptent ensemble). */
function seenWall() {
  const lists = new Map(coll("lists").map((l) => [l.id, l]));
  const out = new Map();
  const add = (date, text, entry, type, img) => {
    if (!date || !text) return;
    const base = seenBase(text);
    const k = `${date.slice(0, 7)}|${fold(base)}`;
    const g = out.get(k) ?? { key: k, month: date.slice(0, 7), title: base, type, n: 0, eps: 0, last: "", img: "", note: "", noteText: "", entries: [] };
    g.n++;
    if (/ · S\d+/.test(text) || type === "serie") (g.type = "serie"), g.eps++;
    if (date >= g.last) g.last = date;
    if (!g.img && img) g.img = img;
    if (entry.note && (!g.noteAt || date >= g.noteAt)) (g.note = entry.note), (g.noteText = entry.noteText || ""), (g.noteAt = date);
    g.entries.push(entry);
    out.set(k, g);
  };
  for (const i of coll("listItems")) {
    const l = lists.get(i.listId);
    if (!l || l.kind !== "gallery" || !i.doneAt || !isFinished(l, i.status)) continue;
    const type = l.source === "film" || /film|cin/i.test(l.name) ? "film" : l.source === "livre" || /livre|lecture|bd|manga|roman/i.test(l.name) ? "livre" : l.source === "serie" ? "serie" : l.source === "video" ? "video" : "autre";
    add(i.doneAt, itemLabel(i.text), { k: "i", id: i.id, date: i.doneAt, note: i.avis, noteText: i.avisText }, type, phUrl(i.image));
  }
  for (const lg of coll("dayLogs")) {
    if (lg.tag !== SCREEN_TAG.key && lg.tag !== "lecture") continue;
    const type = lg.tag === "lecture" ? "livre" : lg.kind === "movie" ? "film" : lg.kind === "video" ? "video" : / · S\d+/.test(lg.text || "") ? "serie" : "autre";
    add(lg.date, lg.text, { k: "l", id: lg.id, date: lg.date, note: lg.avis, noteText: lg.avisText }, type, logPoster(lg.text));
  }
  return [...out.values()].sort((a, b) => b.last.localeCompare(a.last));
}
const TYPE_ICON = { film: "🎬", serie: "📺", livre: "📚", video: "▶️", autre: "✨" };
function seenTile(g) {
  return `<button class="vl-tile" data-act="vlnote" data-id="${esc(g.key)}" aria-label="${esc(g.title)}">
    ${g.img ? `<img src="${g.img}" alt="" loading="lazy" />` : `<span class="vl-ph"><i>${TYPE_ICON[g.type] ?? "✨"}</i><b>${esc(g.title)}</b></span>`}
    ${g.note ? `<em class="${g.note === "coeur" ? "heart" : ""}">${noteLabel(g.note)}</em>` : g.type === "serie" && g.eps > 1 ? `<em>${g.eps} ép.</em>` : ""}
  </button>`;
}
function viewVuLu() {
  const all = seenWall();
  const t = today();
  const m = t.slice(0, 7);
  const cur = all.filter((g) => g.month === m);
  const prevM = isoOf(new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 2, 1)).slice(0, 7);
  // Bilan : ce mois-ci, ou le mois d'avant s'il ne s'est encore rien passé.
  const bm = cur.length ? m : prevM;
  const bx = all.filter((g) => g.month === bm);
  const eps = bx.filter((g) => g.type === "serie").reduce((s, g) => s + Math.max(1, g.eps), 0);
  const films = bx.filter((g) => g.type === "film").length;
  const books = bx.filter((g) => g.type === "livre").length;
  const heart = bx.find((g) => g.note === "coeur") ?? bx.find((g) => g.note === "5");
  const months = [...new Set(all.map((g) => g.month))].slice(0, 12);
  const mName = (mm) => `${MONTHS[Number(mm.slice(5)) - 1]}`.replace(/^./, (c) => c.toUpperCase()) + (mm.slice(0, 4) !== t.slice(0, 4) ? ` ${mm.slice(0, 4)}` : "");
  return {
    back: true,
    title: "Vu & lu",
    script: "mon mur d’affiches",
    cls: "vl",
    body: `
      <section class="vl-add">
        <label class="vl-q"><span aria-hidden="true">🔍</span><input data-vlq placeholder="Un titre vu ou lu aujourd’hui…" enterkeyhint="search" autocomplete="off" aria-label="Chercher un titre" /></label>
        <div class="vl-res" id="vl-res"></div>
        <button class="link" data-act="consumed">Plus de choix (autre jour, durée, nouvelle série…) ›</button>
      </section>
      ${bx.length ? `<section class="vl-bilan">
        <p class="vl-bl">Ton mois ${MONTHS[Number(bm.slice(5)) - 1].match(/^[aeiouéèh]/i) ? "d’" : "de "}${MONTHS[Number(bm.slice(5)) - 1]}</p>
        <div class="vl-stats"><div><b>${eps}</b><small>épisode${eps > 1 ? "s" : ""}</small></div><div><b>${films}</b><small>film${films > 1 ? "s" : ""}</small></div><div><b>${books}</b><small>livre${books > 1 ? "s" : ""}</small></div></div>
        ${heart ? `<button class="vl-heart" data-act="vlnote" data-id="${esc(heart.key)}">${heart.img ? `<img src="${heart.img}" alt="" />` : `<span>${TYPE_ICON[heart.type]}</span>`}<span><small>${heart.note === "coeur" ? "Coup de cœur" : "Le mieux noté"}</small><b>${esc(heart.title)}</b></span></button>` : `<p class="vl-hint">Touche une affiche pour lui mettre une note ♥</p>`}
      </section>` : ""}
      ${months.map((mm) => { const xs = all.filter((g) => g.month === mm); return `<div class="vl-mh"><h2>${mName(mm)}</h2><small>${xs.length} titre${xs.length > 1 ? "s" : ""}</small></div><div class="vl-grid">${xs.map(seenTile).join("")}</div>`; }).join("") || `<p class="empty">Ce que tu verras ou liras s’affichera ici, en affiches.</p>`}`,
  };
}
/** Recherche rapide : mes séries (épisode suivant), films et titres « à voir » de mes listes. */
function vlSearch(q) {
  const box = $app.querySelector("#vl-res");
  if (!box) return;
  const f = fold(q.trim());
  if (f.length < 2) return void (box.innerHTML = "");
  const t = today();
  const res = [];
  for (const x of coll("screen")) {
    if (!fold(x.title).includes(f)) continue;
    const img = phUrl(x.poster);
    if (x.kind === "show" && x.next && (!x.next.aired_at || x.next.aired_at.slice(0, 10) <= t))
      res.push(`<div class="vl-r">${img ? `<img src="${img}" alt="" />` : `<span>📺</span>`}<span class="grow"><b>${esc(x.title)}</b><small>Série · prochain : ${esc(epCode(x.next))}</small></span><button class="primary small" data-act="epseen" data-id="${x.id}">✓ ${esc(epCode(x.next))} vu</button></div>`);
    else if (x.kind === "movie")
      res.push(`<div class="vl-r">${img ? `<img src="${img}" alt="" />` : `<span>🎬</span>`}<span class="grow"><b>${esc(x.title)}</b><small>Film${x.status === "watched" ? " · déjà vu" : ""}</small></span><button class="primary small" data-act="vlmovie" data-id="${x.id}">✓ Vu aujourd’hui</button></div>`);
  }
  const lists = new Map(coll("lists").filter((l) => l.kind === "gallery").map((l) => [l.id, l]));
  for (const i of coll("listItems")) {
    const l = lists.get(i.listId);
    if (!l || isFinished(l, i.status) || !fold(itemLabel(i.text)).includes(f)) continue;
    const img = phUrl(i.image);
    res.push(`<div class="vl-r">${img ? `<img src="${img}" alt="" />` : `<span>${esc(l.icon || "✨")}</span>`}<span class="grow"><b>${esc(itemLabel(i.text))}</b><small>${esc(l.name)}</small></span><button class="primary small" data-act="vlitem" data-id="${i.id}">✓ ${l.source === "livre" || /livre|lecture/i.test(l.name) ? "Lu" : "Vu"} aujourd’hui</button></div>`);
  }
  box.innerHTML = res.slice(0, 6).join("") || `<p class="fine">Rien dans tes séries et listes. Touche « Plus de choix » pour le chercher partout.</p>`;
}
function vlNoteSheet(key) {
  const g = seenWall().find((x) => x.key === key);
  if (!g) return;
  const last = [...g.entries].sort((a, b) => b.date.localeCompare(a.date))[0];
  openSheet(
    esc(g.title),
    `<div class="vl-sh">${g.img ? `<img src="${g.img}" alt="" />` : `<span class="vl-ph big"><i>${TYPE_ICON[g.type]}</i></span>`}
       <p class="fine">${{ film: "Film", serie: `Série · ${Math.max(1, g.eps)} épisode${g.eps > 1 ? "s" : ""}`, livre: "Livre", video: "Vidéo", autre: "" }[g.type] ?? ""}${g.type ? " · " : ""}${esc(fmtShort(g.last))}</p></div>
     ${fld("Ma note", radios("note", [["", "—"], ...NOTES.map(([k, sym, l]) => [k, k === "coeur" ? "♥ Coup de cœur" : k === "bof" ? "bof" : sym])], g.note || ""))}
     ${fld("Ce que j’en ai pensé", `<textarea name="noteText" rows="2" placeholder="Une phrase, si tu veux">${esc(g.noteText)}</textarea>`)}
     <button type="button" class="link" data-act2="vledit" data-id="${last.k}:${last.id}">Corriger le jour ou retirer ›</button>`,
    {
      submitLabel: "Garder",
      submit: (f) => {
        const p = { avis: f.note || undefined, avisText: (f.noteText || "").trim() || undefined };
        patch(last.k === "l" ? "dayLogs" : "listItems", last.id, p);
        vibrate();
      },
    },
  );
}
function seenDayHtml(d) {
  const xs = seenOfDay(d);
  return `<section class="card-plain"><h3>🎬 Vu / lu ${d === today() ? "aujourd’hui" : "ce jour-là"}${xs.length ? ` <small class="muted">${xs.length}</small>` : ""}</h3>
    ${xs.length ? `<ul class="rows">${xs.map((x) => `<li class="row" data-act="seenedit" data-id="${esc(x.key)}">${x.img ? `<img class="seen-img" src="${x.img}" alt="" />` : `<span class="lt">${esc(x.icon)}</span>`}<span class="grow">${esc(x.title)}<small class="muted d-block">${esc(x.sub)}</small></span><span class="chev">›</span></li>`).join("")}</ul>` : `<p class="muted">Rien de noté.</p>`}
    <button class="link" data-act="seenadd" data-id="${d}">+ Ajouter un film, une série, un livre…</button></section>`;
}
/** Corriger une entrée : changer le jour, la retirer de la journée, ou la supprimer complètement. */
function seenEditSheet(key) {
  const [k, id] = key.split(":");
  const it = k === "l" ? find("dayLogs", id) : find("listItems", id);
  if (!it) return;
  const l = k === "l" ? null : find("lists", it.listId);
  const title = k === "l" ? it.text : itemLabel(it.text);
  const date = k === "i" ? it.doneAt : k === "c" ? it.checkedAt : it.date;
  const img = k === "i" ? phUrl(it.image) : k === "l" ? logPoster(it.text) : "";
  openSheet(
    esc(title),
    `${img ? `<img class="seen-big" src="${img}" alt="" />` : ""}
     <p class="fine">${k === "l" ? "Noté dans « Ma journée »" : `Dans la liste « ${esc(l?.name ?? "")} »`}</p>
     ${uiRows([uiRow("date", k === "c" ? "Coché le" : "Vu ou lu le", `<input type="date" name="date" value="${esc(date)}" max="${today()}" aria-label="Jour" />`)])}
     <button type="button" class="btn wide soft" data-act2="seenrm" data-id="${esc(key)}">Retirer de cette journée</button>
     ${k !== "c" ? `<button type="button" class="btn wide danger-soft" data-act2="seendel" data-id="${esc(key)}">🗑 Supprimer complètement (erreur)</button>` : ""}
     <p class="fine">${k === "i" ? "« Retirer » le remet dans « à voir » ; « Supprimer » l’efface de la liste." : k === "l" ? "L’épisode reste vu dans Séries & films : seule la ligne de la journée part." : "« Retirer » le décoche."}</p>`,
    {
      submitLabel: "Enregistrer le jour",
      sync: (form) => uiSum(form, "date", fmtLong(form.date.value || date).replace(/^\S+ /, "")),
      submit: (f) => {
        const nd = f.date && f.date <= today() ? f.date : date;
        if (nd === date) return;
        if (k === "i") {
          patch("listItems", id, { doneAt: nd });
          for (const lg of coll("dayLogs").filter((x) => x.date === date && fold(x.text || "") === fold(title))) patch("dayLogs", lg.id, { date: nd });
        } else if (k === "c") patch("listItems", id, { checkedAt: nd });
        else patch("dayLogs", id, { date: nd });
        toast(`✓ Déplacé au ${fmtShort(nd)}`);
      },
    },
  );
}
function seenRemove(key, hard) {
  const [k, id] = key.split(":");
  const it = k === "l" ? find("dayLogs", id) : find("listItems", id);
  if (!it) return;
  const title = k === "l" ? it.text : itemLabel(it.text);
  if (hard && !confirm(`Supprimer « ${title} » complètement ?`)) return;
  sheetPushed = false;
  closeSheet(true);
  vibrate();
  if (k === "l") remove("dayLogs", id);
  else if (k === "c") patch("listItems", id, { done: false, checkedAt: undefined });
  else {
    for (const lg of coll("dayLogs").filter((x) => x.date === it.doneAt && fold(x.text || "") === fold(title))) remove("dayLogs", lg.id);
    if (hard || it.prevStatus === "+") remove("listItems", id);
    else patch("listItems", id, { status: it.prevStatus || statusesOf(find("lists", it.listId))[0], doneAt: undefined, prevStatus: undefined });
  }
  toast(hard ? `🗑 « ${title} » supprimé` : `« ${title} » retiré de la journée`);
}

// ---------- Listes ----------
function viewLists() {
  const lists = coll("lists");
  const list = lists.find((l) => l.id === N.list);
  if (!list) {
    const toSort = deckNew().length;
    const groups = [...coll("listGroups")].sort(byOrder);
    const known = new Set(groups.map((g) => g.id));
    const orphans = lists.filter((l) => !known.has(l.groupId));
    const count = (l) => coll("listItems").filter((i) => i.listId === l.id && (l.kind === "gallery" || !i.done)).length;
    const tiles = (ls, g) =>
      [...ls]
        .sort(byOrder)
        .map((l) => `<button class="tile" data-act="openlist" data-id="${l.id}" style="--c:${pop(g?.pop)}"><span class="ti">${esc(l.icon)}</span><span class="tn">${esc(l.name)}</span>${count(l) ? `<b>${count(l)}</b>` : ""}</button>`)
        .join("");
    const blocks = groups
      .map((g) => {
        const ls = lists.filter((l) => l.groupId === g.id);
        return `<section class="group"><h2 style="--c:${pop(g.pop)}" data-act="group" data-id="${g.id}">${esc(g.name)} <small class="g-edit">✎</small></h2>${ls.length ? `<div class="tiles">${tiles(ls, g)}</div>` : `<p class="muted small">Groupe vide.</p>`}</section>`;
      })
      .join("");
    const discoverTile = toSort ? `<button class="discover-tile" data-act="goto-ecrans" data-id="decouvrir"><span>✨</span><b>Découvrir</b><small>${toSort} suggestion${toSort > 1 ? "s" : ""} à trier</small></button>` : "";
    // En vedette : la liste de courses (ou la première liste à cocher), avec un aperçu de ce qu'il reste.
    const checks = [...lists].filter((l) => l.kind !== "gallery").sort(byOrder);
    const star = checks.find((l) => /course/i.test(fold(l.name))) ?? checks[0];
    const starItems = star ? coll("listItems").filter((i) => i.listId === star.id) : [];
    const starTodo = starItems.filter((i) => !i.done).sort(byOrder);
    const starHtml = star
      ? `<button class="lst-star" data-act="openlist" data-id="${star.id}">
          <span class="lst-star-top"><span class="lst-star-ic">${esc(star.icon)}</span><span class="grow"><b>${esc(star.name)}</b><small>${starTodo.length} à prendre${starItems.length - starTodo.length ? ` · ${starItems.length - starTodo.length} dans le panier` : ""}</small></span><span class="chev">›</span></span>
          ${starTodo.length ? `<span class="lst-star-chips">${starTodo.slice(0, 5).map((i) => `<span>${esc(i.text)}</span>`).join("")}${starTodo.length > 5 ? `<span>+${starTodo.length - 5}</span>` : ""}</span>` : ""}
        </button>`
      : "";
    const posters = (l) => {
      const imgs = coll("listItems").filter((i) => i.listId === l.id && image(i.image)).sort((a, b) => (b.order ?? 0) - (a.order ?? 0)).slice(0, 2);
      return `<button class="lst-poster" data-act="openlist" data-id="${l.id}">
          <span class="lst-stack">${imgs.length ? imgs.map((i, k) => `<img class="s${k}" src="${image(i.image)}" alt="" />`).join("") : `<span class="s0 ph">${esc(l.icon)}</span>`}</span>
          <b>${esc(l.name)}</b><small>${count(l)} titre${count(l) > 1 ? "s" : ""}</small>
        </button>`;
    };
    const groupHtml = (g, ls) => {
      const gal = [...ls].filter((l) => l.kind === "gallery" && l.id !== star?.id).sort(byOrder);
      const chk = [...ls].filter((l) => l.kind !== "gallery" && l.id !== star?.id).sort(byOrder);
      if (!gal.length && !chk.length && g) return `<section class="lst-group"><h2 data-act="group" data-id="${g.id}">${esc(g.name)} <small class="g-edit">✎</small></h2><p class="muted small">Groupe vide.</p></section>`;
      if (!gal.length && !chk.length) return "";
      return `<section class="lst-group">
          <h2 ${g ? `data-act="group" data-id="${g.id}"` : ""}>${esc(g?.name ?? "Autres")} ${g ? `<small class="g-edit">✎</small>` : ""}</h2>
          ${gal.length ? `<div class="lst-posters">${gal.map(posters).join("")}</div>` : ""}
          ${chk.length ? `<div class="lst-tiles">${chk.map((l) => `<button class="lst-tile" data-act="openlist" data-id="${l.id}"><span>${esc(l.icon)}</span><b>${esc(l.name)}</b><small>${count(l) ? `${count(l)} à faire` : "rien à faire"}</small></button>`).join("")}</div>` : ""}
        </section>`;
    };
    const body2 = starHtml + discoverTile + groups.map((g) => groupHtml(g, lists.filter((l) => l.groupId === g.id))).join("") + (orphans.length ? groupHtml(null, orphans) : "");
    return {
      title: "Listes",
      script: `${lists.length} liste${lists.length > 1 ? "s" : ""}`,
      body: body2 || `<p class="empty">Aucune liste pour l’instant : touchez + pour en créer une.</p>`,
      foot: `<button class="fab" data-act="newlist" aria-label="Nouvelle liste">+</button>`,
    };
  }
  const items = coll("listItems").filter((i) => i.listId === list.id);
  if (list.kind === "gallery") return viewGallery(list, items);
  const todo = items.filter((i) => !i.done).sort(byOrder);
  const done = items.filter((i) => i.done).sort(byOrder);
  const row = (i) => `
    <li class="row big ${i.done ? "done" : ""}">${tick(i.done, "item", i.id)}<span class="grow" data-act="item" data-id="${i.id}">${esc(i.text)}${i.note ? `<small class="muted d-block">${esc(i.note)}</small>` : ""}</span>${N.editing ? `<button class="x" data-act="delitem" data-id="${i.id}" aria-label="Retirer">✕</button>` : ""}</li>`;
  const pct = items.length ? Math.round((100 * done.length) / items.length) : 0;
  return {
    back: true,
    title: `${list.icon} ${list.name}`,
    script: `${todo.length} à faire${done.length ? ` · ${done.length} coché${done.length > 1 ? "s" : ""}` : ""}`,
    head: items.length ? `<div class="ph-progress"><span style="width:${pct}%"></span></div>` : "",
    bar: `<button class="edit ${N.editing ? "on" : ""}" data-act="edit">${N.editing ? "Terminé" : "Modifier"}</button><button class="edit" data-act="editlist" aria-label="Réglages de la liste">⚙︎ Liste</button>`,
    cls: "with-add",
    body: `
      <ul class="rows card">${todo.map(row).join("") || `<li class="empty">Rien à faire ici 🎉</li>`}</ul>
      ${
        done.length
          ? `<details class="basket" ${done.length < 8 ? "open" : ""}><summary>Cochés · ${done.length}</summary>
             <ul class="rows card">${done.map(row).join("")}</ul>
             <div class="basket-actions"><button data-act="uncheck">Tout décocher</button><button data-act="clearchecked">Retirer les cochés</button></div></details>`
          : ""
      }`,
    foot: `<form class="add" data-act="additem"><input name="t" data-k="item-add" placeholder="Ajouter… (plusieurs : virgules)" enterkeyhint="done" /><button aria-label="Ajouter">+</button></form>`,
  };
}
function stars(n) {
  return n ? `<span class="stars">${"★".repeat(n)}${"☆".repeat(5 - n)}</span>` : "";
}
// ---------- Cadeaux (comme sur l'ordinateur) ----------
const ME = "Moi";
const GIFT_STEPS = ["Idée", "Acheté", "Emballé", "Offert"];
const STEP_ICON = { Idée: "💡", Acheté: "🛍", Emballé: "🎀", Offert: "🎁" };
const isGiftList = (l) => !!l?.gift || /cadeau/.test(norm(l?.name ?? ""));
const eur = (n) => `${Math.round(n * 100) / 100} €`.replace(".", ",");
const stepOf = (i) => (GIFT_STEPS.includes(i.status) ? i.status : "Idée");
const giftWho = (p) => (p === ME ? "moi" : p);
/** Mes personnes : celles réglées sur l'ordinateur, plus les prénoms déjà utilisés. */
function giftPeople() {
  const used = coll("listItems").flatMap((i) => [i.for, i.paidBy, ...(i.with ?? [])]);
  return [...new Set([...(S.data?.prefs?.giftPeople ?? []), ...used].map((x) => (x ?? "").trim()).filter((x) => x && x !== ME))].sort((a, b) => a.localeCompare(b, "fr"));
}
/** Qui doit combien, deux personnes à la fois (même calcul que sur l'ordinateur). */
function giftPairDebts(items, settled = []) {
  const pairs = new Map();
  const push = (l) => {
    const [a, b] = [l.from, l.to].sort((x, y) => x.localeCompare(y));
    const k = `${a}|${b}`;
    if (!pairs.has(k)) pairs.set(k, { a, b, lines: [] });
    pairs.get(k).lines.push(l);
  };
  for (const i of items) {
    const who = [...new Set((i.with ?? []).filter(Boolean))];
    if (!i.price || !who.length) continue;
    const payer = i.paidBy?.trim() || ME;
    for (const p of who) if (p !== payer) push({ label: i.text, calc: `${eur(i.price)} ÷ ${who.length}`, from: p, to: payer, amount: i.price / who.length });
  }
  for (const r of settled) push({ label: "Déjà remboursé", calc: r.at ? dateOf(r.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "", from: r.to, to: r.from, amount: r.amount, refund: true });
  const out = [];
  for (const { a, b, lines } of pairs.values()) {
    const net = lines.reduce((s, l) => s + (l.from === a ? l.amount : -l.amount), 0);
    if (Math.abs(net) < 0.005) continue;
    out.push(net > 0 ? { from: a, to: b, amount: Math.round(net * 100) / 100, lines } : { from: b, to: a, amount: Math.round(-net * 100) / 100, lines });
  }
  return out.sort((x, y) => y.amount - x.amount);
}
function viewGifts(list, items) {
  const g = list.gift ?? {};
  const f = N.gfilter[list.id] ?? "";
  const spent = items.filter((i) => stepOf(i) !== "Idée").reduce((s, i) => s + (i.price ?? 0), 0);
  const planned = items.reduce((s, i) => s + (i.price ?? 0), 0);
  const found = items.filter((i) => stepOf(i) !== "Idée").length;
  const days = g.date ? Math.round((+dateOf(g.date) - +dateOf(today())) / 86400000) : null;
  const when = g.occasion || g.date ? `<p class="gf-when">${esc(list.icon)} ${esc(g.occasion ?? "")}${g.occasion && g.date ? " · " : ""}${g.date ? esc(dateOf(g.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })) : ""}${days == null ? "" : `<b>${days > 1 ? ` · dans ${days} jours` : days === 1 ? " · demain" : days === 0 ? " · aujourd’hui !" : " · c’est passé"}</b>`}</p>` : "";
  const budget = g.budget ?? 0;
  const kpis = `<div class="mm-kpis gf-kpis"><span><b>${eur(spent)}</b>dépensés</span><span><b>${budget ? eur(budget) : planned ? eur(planned) : "–"}</b>${budget ? "budget" : "prévus"}</span><span><b>${found} / ${items.length}</b>trouvés</span></div>${budget ? `<div class="gf-bar ${spent > budget ? "over" : ""}"><i style="width:${Math.min(100, (100 * spent) / budget)}%"></i></div>` : ""}`;
  const debts = giftPairDebts(items, g.settled ?? []);
  const shared = items.some((i) => i.price && i.with?.length);
  const money = shared
    ? section(
        "💸 Qui doit combien",
        `<p class="fine">Chacun doit sa part (prix ÷ participants) à qui a acheté ; entre deux personnes, ça se compense. Touchez une ligne pour le calcul.</p>${
          debts
            .map(
              (d) => `<details class="gf-debt-box"><summary><span><b>${esc(d.from === ME ? "Je" : d.from)}</b> ${d.from === ME ? "dois" : "doit"} <b>${eur(d.amount)}</b> à <b>${esc(giftWho(d.to))}</b></span></summary>
                <ul class="gf-calc">${d.lines
                  .map((l) => `<li><span>${esc(l.label)} <small>${esc(l.calc)}</small></span><b class="${l.from === d.from ? "" : "minus"}">${l.from === d.from ? "+" : "−"} ${eur(l.amount)}</b></li>`)
                  .join("")}<li class="total"><span>Reste</span><b>${eur(d.amount)}</b></li></ul>
                <button class="btn wide" data-act="gfrefund" data-id="${list.id}" data-from="${esc(d.from)}" data-to="${esc(d.to)}" data-amt="${d.amount}">✓ Remboursé</button></details>`,
            )
            .join("") || `<p class="muted">Tout le monde est à jour ✦</p>`
        }`,
        "c4",
      )
    : "";
  const filters = `<div class="filters"><button class="${!f ? "on" : ""}" data-act="gfilter" data-id="">Tout · ${items.length}</button>${GIFT_STEPS.map((s) => `<button class="${f === s ? "on" : ""}" data-act="gfilter" data-id="${s}">${STEP_ICON[s]} ${items.filter((i) => stepOf(i) === s).length}</button>`).join("")}</div>`;
  const shown = items.filter((i) => !f || stepOf(i) === f).sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  const people = [...new Set(shown.map((i) => i.for?.trim() || ""))].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "fr")));
  const row = (i) => {
    const src = image(i.image);
    const st = stepOf(i);
    const sub = [i.price ? eur(i.price) : "", i.shop, i.with?.length ? `payé par ${giftWho(i.paidBy?.trim() || ME)} · ${i.with.length} pers.` : ""].filter(Boolean).join(" · ");
    return `<li class="gf-row ${st === "Offert" ? "done" : ""}"><span class="gf-img" data-act="gitem" data-id="${i.id}">${src ? `<img src="${src}" alt="" />` : esc(list.icon)}</span><span class="grow" data-act="gitem" data-id="${i.id}"><b>${esc(i.text)}</b>${sub ? `<small class="muted d-block">${esc(sub)}</small>` : ""}</span>
      <span class="gf-steps">${GIFT_STEPS.map((s) => `<button class="${st === s ? "on" : GIFT_STEPS.indexOf(s) < GIFT_STEPS.indexOf(st) ? "past" : ""}" data-act="gstep" data-id="${i.id}" data-s="${s}" aria-label="${s}">${STEP_ICON[s]}</button>`).join("")}</span></li>`;
  };
  const groups = people
    .map((p) => {
      const mine = shown.filter((i) => (i.for?.trim() || "") === p);
      const tot = mine.reduce((s, i) => s + (i.price ?? 0), 0);
      return `<h3 class="gf-who">${p ? `🎈 ${esc(p)}` : "❓ Pour qui ?"} <small>${mine.length} · ${tot ? eur(tot) : ""}</small></h3><ul class="rows card">${mine.map(row).join("")}</ul>`;
    })
    .join("");
  return {
    back: true,
    title: `${list.icon} ${list.name}`,
    bar: `<button class="edit" data-act="editlist" aria-label="Réglages de la liste">⚙︎ Liste</button>`,
    body: `${when}${kpis}${money}${filters}${groups || `<p class="empty">Pas encore d’idée : touchez + pour noter un cadeau.</p>`}`,
    foot: `<button class="fab" data-act="newgitem" aria-label="Ajouter">+</button>`,
  };
}
/** Étiquettes de personnes (une seule = boutons radio ; plusieurs = cases à cocher). */
const peopleChips = (name, cur, multi, withMe = true) => {
  const sel = new Set(Array.isArray(cur) ? cur : cur ? [cur] : []);
  const list = [...new Set([...(withMe ? [ME] : []), ...giftPeople(), ...sel])];
  return `<div class="radios pp">${list.map((p) => `<label><input type="${multi ? "checkbox" : "radio"}" name="${name}" value="${esc(p)}" ${sel.has(p) ? "checked" : ""} /><span>${p === ME ? "🙋 Moi" : esc(p)}</span></label>`).join("")}</div><input name="${name}-new" placeholder="+ une autre personne" />`;
};
function giftItemSheet(list, it) {
  const isNew = !it;
  it = it ?? { id: uid(), listId: list.id, text: "", status: N.gfilter[list.id] || "Idée", order: Date.now() };
  const src = image(it.image);
  openSheet(
    isNew ? "Nouveau cadeau" : esc(it.text),
    `${src ? `<img class="sheet-img" src="${src}" alt="" />` : ""}
     ${fld("Cadeau", `<input name="text" value="${esc(it.text)}" required ${isNew ? "autofocus" : ""} />`)}
     ${radios("status", GIFT_STEPS.map((s) => [s, `${STEP_ICON[s]} ${s}`]), stepOf(it))}
     <div class="f"><span>Pour</span>${peopleChips("for", it.for, false, false)}</div>
     <div class="two">${fld("Prix (€)", `<input name="price" type="number" step="0.01" min="0" inputmode="decimal" value="${it.price ?? ""}" />`)}${fld("Où l’acheter", `<input name="shop" value="${esc(it.shop ?? "")}" />`)}</div>
     <div class="f"><span>Acheté par</span>${peopleChips("paidBy", it.paidBy || ME, false)}</div>
     <div class="f"><span>Qui participe ? <small class="muted">(parts égales ; qui achète est coché tout seul)</small></span>${peopleChips("with", it.with ?? [], true)}</div>
     ${fld("Lien de la boutique", `<input name="link" type="url" value="${esc(it.link ?? "")}" placeholder="https://…" />`)}
     ${fld("Note", `<textarea name="note" rows="2" placeholder="Taille, couleur, idée d’emballage…">${esc(it.note ?? "")}</textarea>`)}`,
    {
      submit: (fd) => {
        const form = $sheet.querySelector("form");
        const many = [...form.querySelectorAll('input[name="with"]:checked')].map((x) => x.value);
        const extra = (fd["with-new"] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
        const forWho = (fd["for-new"] ?? "").trim() || fd.for || undefined;
        const payer = (fd["paidBy-new"] ?? "").trim() || fd.paidBy || ME;
        let withList = [...new Set([...many, ...extra])];
        if (withList.length || payer !== ME) withList = [...new Set([payer, ...withList])];
        const status = fd.status || "Idée";
        put("listItems", {
          ...it,
          text: fd.text.trim(),
          status,
          for: forWho,
          price: Number(fd.price) || undefined,
          shop: fd.shop.trim() || undefined,
          paidBy: payer === ME ? undefined : payer,
          with: withList.length ? withList : undefined,
          link: fd.link.trim() || undefined,
          note: fd.note.trim() || undefined,
          doneAt: status === "Offert" ? it.doneAt ?? today() : undefined,
        });
      },
      del: isNew ? null : () => remove("listItems", it.id),
    },
  );
}

// ---------- Chercher un film ou une série (l'ordinateur cherche chez Bingers, le téléphone choisit) ----------
const SRC_LABEL = { film: "🎬 Film", serie: "📺 Série" };
const asksOf = (source) => coll("deck").filter((c) => (c.state === "ask" || c.state === "answered") && !c.seenItem && (!source || c.source === source)).sort((a, b) => b.createdAt - a.createdAt);
/** Recherches lancées depuis « J'ai vu / lu » (la fiche choisie complète ce qui a été noté). */
const seenAsks = () => coll("deck").filter((c) => (c.state === "ask" || c.state === "answered") && c.seenItem && find("listItems", c.seenItem)).sort((a, b) => b.createdAt - a.createdAt);
const SEARCHABLE = { film: "Bingers", serie: "Bingers", livre: "la base des livres" };
const resultsOf = (askId) => coll("deck").filter((c) => c.state === "result" && c.ask === askId);
/** Recherche faite par le téléphone lui-même (clé Bingers, ou livres) : résultats gardés ici, pas envoyés à l'ordinateur. */
let LSR = { source: null, q: "", items: null, err: "" };
async function listSearchLocal(source, q) {
  LSR = { source, q, items: "wait", err: "" };
  render();
  let items = [];
  try {
    items = (await phoneSearch(source, q)).slice(0, 8);
  } catch (e) {
    LSR.err = String(e?.message || e);
  }
  if (LSR.q !== q) return;
  LSR.items = items;
  render();
  await Promise.all(
    items.map(async (c) => {
      if (!c.imageUrl) return;
      const raw = await nhttp(c.imageUrl, { image: true }).catch(() => "");
      c.img = raw ? await smallPoster(raw) : "";
      if (LSR.items === items && !typingHere()) render();
    }),
  );
  if (LSR.items === items) render();
}
function askSearch(source, q) {
  q = String(q ?? "").trim();
  if (!q || !targetList(source)) return;
  if (canSearchHere(source)) return void listSearchLocal(source, q);
  // Même recherche déjà demandée : on ne la redemande pas.
  if (asksOf(source).some((a) => fold(a.title) === fold(q))) return toast("Cette recherche est déjà demandée");
  const id = uid();
  put("deck", { id, key: `ask:${id}`, source, title: q, reason: "recherche", state: "ask", createdAt: Date.now() });
  vibrate();
  toast("🔎 Recherche envoyée à l’ordinateur");
}
function searchesHtml(source) {
  const asks = asksOf(source);
  const local = LSR.source === source && LSR.items ? `<div class="ask"><div class="ask-head"><b>« ${esc(LSR.q)} »</b><small>${SRC_LABEL[source] ?? ""}</small><button class="x" data-act="lsclear" aria-label="Retirer cette recherche">×</button></div>${
    LSR.items === "wait"
      ? `<p class="muted small">🔎 Recherche…</p>`
      : LSR.err
        ? `<p class="muted small">${esc(LSR.err)}</p>`
        : !LSR.items.length
          ? `<p class="muted small">Rien trouvé.</p>`
          : `<ul class="rows">${LSR.items.map((c, i) => `<li class="row un"><span class="un-img">${c.img ? `<img src="${c.img}" alt="" loading="lazy" />` : source === "serie" ? "📺" : source === "livre" ? "📚" : "🎬"}</span><span class="grow"><b>${esc(c.title)}</b>${c.meta ? `<small class="muted d-block">${esc(c.meta)}</small>` : ""}</span><button class="pill" data-act="lspick" data-id="${i}">+ Ajouter</button></li>`).join("")}</ul>`
  }</div>` : "";
  if (!asks.length) return local ? section("🔎 Recherche", local, "c3") : "";
  const block = (a) => {
    const res = resultsOf(a.id);
    const head = `<div class="ask-head"><b>« ${esc(a.title)} »</b><small>${SRC_LABEL[a.source] ?? ""}</small><button class="x" data-act="dropask" data-id="${a.id}" aria-label="Retirer cette recherche">✕</button></div>`;
    if (a.state === "ask") return `<div class="ask">${head}<p class="muted small">⏳ L’ordinateur cherche… (Bujo doit être ouvert sur l’ordinateur)</p></div>`;
    if (!res.length) return `<div class="ask">${head}<p class="muted small">${esc(a.note || "Rien trouvé.")}</p></div>`;
    return `<div class="ask">${head}<ul class="rows">${res
      .map((c) => {
        const img = image(c.image);
        return `<li class="row un"><span class="un-img">${img ? `<img src="${img}" alt="" loading="lazy" />` : a.source === "serie" ? "📺" : "🎬"}</span><span class="grow"><b>${esc(c.title)}</b>${c.meta ? `<small class="muted d-block">${esc(c.meta)}</small>` : ""}</span><button class="pill" data-act="pickres" data-id="${c.id}">+ Ajouter</button></li>`;
      })
      .join("")}</ul></div>`;
  };
  return section(`🔎 Recherches <small>${asks.length + (local ? 1 : 0)}</small>`, local + asks.map(block).join(""), "c3");
}
const askForm = (source) =>
  targetList(source) ? `<form class="inline-add ask-form" data-act="askfind" data-src="${source}"><input name="t" data-k="ask-${source}" placeholder="${source === "serie" ? "Chercher une série à ajouter…" : "Chercher un film à ajouter…"}" enterkeyhint="search" /><button aria-label="Chercher">🔎</button></form>` : "";

/** Combien d'affiches montrer dans la liste ouverte (et pour quel filtre). */
const GMORE = { list: null, f: null, n: 40 };
function viewGallery(list, items) {
  if (isGiftList(list)) return viewGifts(list, items);
  const st = statusesOf(list);
  const f = N.gfilter[list.id] ?? "";
  const sorted = items.filter((i) => !f || (f === "@fav" ? i.reaction === "fav" : (i.status || st[0]) === f)).sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  // Par paquets de 40 : une liste de centaines d'affiches reste rapide (le reste avec « Voir les suivants »).
  const all = sorted.filter((i) => i.reaction !== "dislike");
  const limit = GMORE.list === list.id && GMORE.f === f ? GMORE.n : 40;
  const shown = all.slice(0, limit);
  const disliked = sorted.filter((i) => i.reaction === "dislike");
  const kept = items.filter((i) => i.reaction !== "dislike");
  const favs = kept.filter((i) => i.reaction === "fav").length;
  const card = (i) => {
    const src = image(i.image);
    const s = i.status || st[0];
    return `<button class="g-card ${isFinished(list, s) ? "done" : ""}" data-act="gitem" data-id="${i.id}">
      <span class="g-img">${src ? `<img src="${src}" alt="" loading="lazy" />` : `<em>${esc(list.icon)}</em>`}${i.reaction && i.reaction !== "dislike" ? `<span class="g-react ${i.reaction}">${REACT[i.reaction]}</span>` : ""}${
        list.source === "film" || list.source === "serie" ? `<span class="g-plus ${s === "À revoir" ? "again" : isFinished(list, s) ? "seen" : ""}" data-act="gplus" data-id="${i.id}" role="button" aria-label="${s === "À revoir" ? "Remettre en Vu" : isFinished(list, s) ? "À revoir" : "Marquer vu"}">${s === "À revoir" ? "↺" : isFinished(list, s) ? "✓" : "+"}</span>` : ""
      }</span>
      <span class="g-txt"><b>${esc(itemLabel(i.text))}</b>${i.meta ? `<small>${esc(i.meta)}</small>` : ""}<span class="g-foot"><span class="tag">${esc(s)}</span>${stars(i.rating)}</span></span></button>`;
  };
  return {
    back: true,
    title: `${list.icon} ${list.name}`,
    bar: `<button class="edit" data-act="editlist" aria-label="Réglages de la liste">⚙︎ Liste</button>`,
    body: `
      ${list.source === "film" || list.source === "serie" ? askForm(list.source) + searchesHtml(list.source) : ""}
      <div class="filters"><button class="${!f ? "on" : ""}" data-act="gfilter" data-id="">Tout · ${kept.length}</button>${st
        .map((s) => `<button class="${f === s ? "on" : ""}" data-act="gfilter" data-id="${esc(s)}">${esc(s)} · ${kept.filter((i) => (i.status || st[0]) === s).length}</button>`)
        .join("")}${favs ? `<button class="${f === "@fav" ? "on" : ""}" data-act="gfilter" data-id="@fav">★ Favoris · ${favs}</button>` : ""}</div>
      <div class="gallery">${shown.map(card).join("") || `<p class="empty">Rien ici pour l’instant.</p>`}</div>
      ${all.length > shown.length ? `<button class="btn wide g-more" data-act="gmore">Voir les ${Math.min(40, all.length - shown.length)} suivants · encore ${all.length - shown.length}</button>` : ""}
      ${disliked.length ? `<details class="basket"><summary>👎 Pas aimés · ${disliked.length}</summary><div class="gallery">${disliked.map(card).join("")}</div></details>` : ""}`,
    foot: `<button class="fab" data-act="newgitem" aria-label="Ajouter">+</button>`,
  };
}

// ---------- Découvrir (façon Tinder) ----------
const SEEN = { film: "Déjà vu", serie: "Déjà vue", musique: "Déjà écouté", livre: "Déjà lu", video: "Déjà vu" };
const targetList = (source) => coll("lists").find((l) => l.kind === "gallery" && l.source === source);
const deckNew = () => coll("deck").filter((c) => c.state === "new" && targetList(c.source));
function viewDiscover() {
  const deck = deckNew();
  const card = deck[0];
  const list = card && targetList(card.source);
  const img = card && image(card.image);
  return {
    back: true,
    title: "Découvrir",
    script: deck.length ? `${deck.length} à trier` : "tout est trié",
    cls: "discover-main",
    body: card
      ? `<div class="dc-stage">
          ${deck[1] ? `<div class="dc-card under">${image(deck[1].image) ? `<img src="${image(deck[1].image)}" alt="" />` : ""}</div>` : ""}
          <article class="dc-card top" id="dc-top">
            <div class="dc-img">${img ? `<img src="${img}" alt="" draggable="false" />` : `<em>${esc(list?.icon ?? "✦")}</em>`}<span class="dc-stamp yes">ÇA ME TENTE</span><span class="dc-stamp no">NON MERCI</span></div>
            <div class="dc-body"><span class="dc-reason">${esc(card.reason)}</span><h3>${esc(card.title)}</h3>${card.meta ? `<p class="muted">${esc(card.meta)}</p>` : ""}${card.note ? `<p class="dc-note">${esc(card.note)}</p>` : ""}<p class="muted small">→ ${esc(list?.icon ?? "")} ${esc(list?.name ?? "")}</p></div>
          </article>
        </div>
        <div class="dc-actions">
          <button class="dc-btn no" data-act="swipe" data-id="no" aria-label="Pas pour moi">✕</button>
          <button class="dc-btn seen" data-act="seen" aria-label="${SEEN[card.source]}">✓<small>${SEEN[card.source]}</small></button>
          <button class="dc-btn yes" data-act="swipe" data-id="yes" aria-label="Ça me tente">♥</button>
        </div>
        <p class="fine center">Glissez la carte : à droite ça me tente, à gauche non merci.</p>`
      : `<p class="empty">Plus rien à trier ✦<br /><small>Les nouvelles suggestions se préparent dans Bujo sur l’ordinateur (Listes → ✨ Découvrir).</small></p>`,
  };
}
/** Trie la carte du dessus : ajoute à la bonne liste (à voir, ou déjà vu avec un avis). */
function decideCard(choice, reaction) {
  const card = deckNew()[0];
  if (!card) return;
  const list = targetList(card.source);
  if (choice !== "no" && list) {
    const done = choice === "seen";
    put("listItems", {
      id: uid(),
      listId: list.id,
      text: card.title,
      meta: card.meta,
      ref: card.ref,
      bingers: card.bingers,
      link: card.link,
      note: card.note?.slice(0, 600),
      image: card.image,
      status: done ? finalOf(list) : statusesOf(list)[0],
      reaction,
      order: Date.now(),
    });
  }
  patch("deck", card.id, { state: choice });
}
function flyAway(dir, then) {
  const el = document.getElementById("dc-top");
  if (!el) return then();
  el.style.transition = "transform .25s ease, opacity .25s";
  el.style.transform = dir === "yes" ? "translateX(130%) rotate(18deg)" : dir === "no" ? "translateX(-130%) rotate(-18deg)" : "translateY(60%) scale(.8)";
  el.style.opacity = "0";
  vibrate();
  setTimeout(then, 230);
}
// Glisser la carte du doigt (ou de la souris).
let swipe = null;
$app.addEventListener("pointerdown", (e) => {
  const el = e.target.closest("#dc-top");
  if (!el) return;
  swipe = { el, x: e.clientX, y: e.clientY, dx: 0, id: e.pointerId };
  el.setPointerCapture(e.pointerId);
  el.style.transition = "none";
});
$app.addEventListener("pointermove", (e) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  swipe.dx = e.clientX - swipe.x;
  const dy = (e.clientY - swipe.y) * 0.3;
  swipe.el.style.transform = `translate(${swipe.dx}px, ${dy}px) rotate(${swipe.dx / 14}deg)`;
  swipe.el.style.setProperty("--yes", Math.max(0, Math.min(1, swipe.dx / 110)));
  swipe.el.style.setProperty("--no", Math.max(0, Math.min(1, -swipe.dx / 110)));
});
const endSwipe = () => {
  if (!swipe) return;
  const { el, dx } = swipe;
  swipe = null;
  if (Math.abs(dx) > 100) {
    const dir = dx > 0 ? "yes" : "no";
    flyAway(dir, () => (isSoiree() ? soireeChoose(dir === "yes") : decideCard(dir)));
  } else {
    el.style.transition = "transform .2s";
    el.style.transform = "";
    el.style.setProperty("--yes", 0);
    el.style.setProperty("--no", 0);
  }
};
$app.addEventListener("pointerup", endSwipe);
$app.addEventListener("pointercancel", endSwipe);
function seenSheet() {
  const card = deckNew()[0];
  if (!card) return;
  openSheet(
    `${SEEN[card.source]} — et alors ?`,
    `<div class="react big">${[["fav", "★", "Favori"], ["like", "♥", "J’aime"], ["dislike", "👎", "Pas aimé"], ["", "–", "Sans avis"]].map(([k, ic, lb]) => `<button type="button" class="rx ${k}" data-act2="seen" data-id="${k}"><span class="rx-ic">${ic}</span><span class="rx-lb">${lb}</span></button>`).join("")}</div>`,
  );
}

// ---------- 🍿 Ce soir ? (choisir un programme, façon Tinder) ----------
const SO = { kind: "film", pool: [], idx: 0, maybe: [], round: 1, winner: null, started: false };
function soireePool() {
  return coll("listItems").filter((i) => {
    const l = find("lists", i.listId);
    if (!l || l.kind !== "gallery" || !(l.source === "film" || l.source === "serie") || (SO.kind !== "tout" && l.source !== SO.kind) || i.reaction === "dislike") return false;
    const st = i.status || statusesOf(l)[0];
    if (st !== statusesOf(l)[0] && st !== "À revoir") return false;
    // Seulement sur mes plateformes (choisies dans Bujo sur l'ordinateur)
    const pr = S.data?.prefs ?? {};
    if (!pr.platformsOnly) return true;
    const t = coll("screen").find((x) => x.id === i.bingers);
    const av = [...(t?.where?.streaming ?? []), ...(t?.where?.free ?? [])];
    return av.some((p) => (pr.platforms ?? []).some((m) => samePlatform(m, p)));
  });
}
const pkey = (p) => String(p).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\+/g, "plus").replace(/[^a-z0-9]/g, "").replace(/^amazon/, "");
const samePlatform = (a, b) => {
  const x = pkey(a);
  const y = pkey(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};
const shuffled = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
/** Une série de 7 titres pas encore montrés (les « peut-être » restent jusqu'au nouveau tour). */
function soireeBatch(reset) {
  if (reset) Object.assign(SO, { shown: [], maybe: [], round: 1 });
  const all = soireePool().map((i) => i.id);
  let rest = all.filter((id) => !(SO.shown ?? []).includes(id));
  if (!rest.length) (rest = all), (SO.shown = []);
  const pick = shuffled(rest).slice(0, 7);
  Object.assign(SO, { pool: pick, idx: 0, winner: null, started: true, shown: [...(SO.shown ?? []), ...pick] });
}
const soireeStart = () => soireeBatch(true);
function soireeChoose(yes) {
  const id = SO.pool[SO.idx];
  if (!id) return;
  if (yes) SO.maybe.push(id);
  SO.idx++;
  if (SO.round > 1 && SO.idx >= SO.pool.length && SO.maybe.length === 1) SO.winner = SO.maybe[0];
  render();
}
function viewSoiree() {
  if (!SO.started) soireeStart();
  const kinds = `<div class="filters">${[["film", "🎬 Films"], ["serie", "📺 Séries"], ["tout", "Les deux"]].map(([k, l]) => `<button class="${SO.kind === k ? "on" : ""}" data-act="soiree-kind" data-id="${k}">${l}</button>`).join("")}</div>`;
  const it = (id) => find("listItems", id);
  const img = (i) => image(i?.image);
  const meta = (i) => [i.meta, i.status === "À revoir" ? "à revoir" : ""].filter(Boolean).join(" · ");
  let body;
  if (SO.winner && it(SO.winner)) {
    const w = it(SO.winner);
    const t = coll("screen").find((x) => x.id === w.bingers);
    const where = t?.where?.streaming?.length ? `<p>▶ ${esc(t.where.streaming.join(", "))}</p>` : "";
    body = `<div class="so-win">${img(w) ? `<img src="${img(w)}" alt="" />` : `<em>🍿</em>`}<span class="dc-reason">Ce soir 🎉</span><h3>${esc(w.text)}</h3><p class="muted">${esc(meta(w))}</p>${where}
      <button class="btn wide" data-act="soiree-again">🍿 C’est parti</button><button class="btn wide" data-act="soiree-seen">✓ Marquer vu ce soir</button><button class="link" data-act="soiree-again">Recommencer</button></div>`;
  } else if (!SO.pool.length) {
    body = `<p class="empty">Rien à voir ou à revoir ici.<br /><small>Le bouton + d’une affiche déjà vue la met « à revoir ».</small></p>`;
  } else if (SO.idx >= SO.pool.length) {
    const left = soireePool().filter((i) => !(SO.shown ?? []).includes(i.id)).length;
    const more = SO.round === 1 && left ? `<button class="btn wide" data-act="soiree-more">+ 7 autres titres</button>` : "";
    body = SO.maybe.length
      ? `<div class="so-end"><p>${SO.maybe.length === 1 ? "Un seul « peut-être »" : `Il en reste <b>${SO.maybe.length}</b>`} 👀</p><div class="so-short">${SO.maybe.map((id) => `<span class="so-mini">${img(it(id)) ? `<img src="${img(it(id))}" alt="" />` : "🎬"}</span>`).join("")}</div>
        ${SO.maybe.length > 1 ? `<button class="btn wide" data-act="soiree-round">Nouveau tour (${SO.maybe.length})</button>` : `<button class="btn wide" data-act="soiree-pick">🎉 C’est celui-là</button>`}<button class="btn wide" data-act="soiree-draw">🎲 Tirer au sort</button>${more}</div>`
      : `<div class="so-end"><p>Rien ne vous tente dans cette série ? 😅</p><button class="btn wide" data-act="soiree-more">7 autres titres</button><button class="btn wide" data-act="soiree-draw">🎲 Tirer au sort parmi tout</button></div>`;
  } else {
    const c = it(SO.pool[SO.idx]);
    const n = SO.pool[SO.idx + 1] && it(SO.pool[SO.idx + 1]);
    body = `<div class="dc-stage">
        ${n ? `<div class="dc-card under">${img(n) ? `<img src="${img(n)}" alt="" />` : ""}</div>` : ""}
        <article class="dc-card top" id="dc-top">
          <div class="dc-img">${img(c) ? `<img src="${img(c)}" alt="" draggable="false" />` : `<em>🎬</em>`}<span class="dc-stamp yes">PEUT-ÊTRE</span><span class="dc-stamp no">PAS CE SOIR</span></div>
          <div class="dc-body"><span class="dc-reason">${SO.round === 1 ? "Série de 7" : `Tour ${SO.round}`} · ${SO.idx + 1} / ${SO.pool.length}</span><h3>${esc(c.text)}</h3><p class="muted">${esc(meta(c))}</p></div>
        </article>
      </div>
      <div class="dc-actions">
        <button class="dc-btn no" data-act="swipe" data-id="no" aria-label="Pas ce soir">✕</button>
        <button class="dc-btn yes" data-act="swipe" data-id="yes" aria-label="Peut-être">♥</button>
      </div>`;
  }
  const pr = S.data?.prefs ?? {};
  const pf = pr.platformsOnly ? `<p class="fine center">Sur vos plateformes : ${esc((pr.platforms ?? []).join(", ") || "aucune cochée")} (à changer dans Bujo sur l’ordinateur)</p>` : "";
  return { back: true, title: "Ce soir ?", script: "on regarde quoi", cls: "discover-main", body: kinds + pf + body };
}

// ---------- Écrans (séries et films, via Bingers sur l'ordinateur) ----------
const ST_LABEL = { watch_next: "En cours", progress_pending: "En cours", not_started: "Pas commencée", caught_up: "À jour", completed: "Terminée", upcoming: "Nouvel épisode bientôt", watch_later: "Pour plus tard", stopped: "Abandonnée", collecting_dust: "En pause", to_watch: "À voir", watched: "Vu" };
const cmpEp = (a, b) => a.season - b.season || a.number - b.number;
const epsOf = (t) => (t.eps ?? []).map(([season, number, title, aired], i) => ({ season, number, title, aired_at: aired, i })).sort(cmpEp);
const aired = (e) => !e.aired_at || e.aired_at.slice(0, 10) <= today();
// Vu : épisode par épisode d'après Bingers quand l'ordinateur l'a envoyé, sinon « jusqu'au plus loin regardé ».
const hasMap = (t) => !!t.seen && !!t.eps && t.seen.length === t.eps.length;
const isSeen = (t, e) => {
  if (hasMap(t)) {
    const i = e.i ?? t.eps.findIndex(([s, n]) => s === e.season && n === e.number);
    if (i >= 0) return t.seen[i] === "1";
  }
  return t.status === "completed" || (!!t.furthest && cmpEp(e, t.furthest) <= 0);
};
/** Coche / décoche ces épisodes tout de suite (Bingers confirmera). */
function seenWith(t, list, value) {
  if (!t.eps?.length) return t.seen;
  const cur = (hasMap(t) ? t.seen : epsOf(t).reduce((a, e) => ((a[e.i] = isSeen({ ...t, seen: undefined }, e) ? "1" : "0"), a), []).join("")).split("");
  for (const e of list) {
    const i = t.eps.findIndex(([s, n]) => s === Number(e.season) && n === Number(e.number));
    if (i >= 0) cur[i] = value ? "1" : "0";
  }
  return cur.join("");
}
/** Mes coches à moi (prioritaires : la synchro avec Bingers ne les défait jamais). */
function mineWith(t, list, value) {
  const m = { ...(t.seenMine ?? {}) };
  for (const e of list) m[`${Number(e.season)}.${Number(e.number)}`] = value ? 1 : 0;
  return m;
}
const fold = (x) => (x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const posterHtml = (t, cls = "un-img") => {
  const img = phUrl(t.poster);
  return `<span class="${cls}">${img ? `<img src="${img}" alt="" loading="lazy" />` : t.kind === "movie" ? "🎬" : "📺"}</span>`;
};
function showSub(t) {
  if (t.kind === "movie") return [t.year, ST_LABEL[t.status] ?? ""].filter(Boolean).join(" · ");
  const bits = [];
  if (t.rewatching) bits.push("↻ revisionnage");
  if (t.next && aired(t.next)) bits.push(`Prochain : ${epCode(t.next)}${t.next.title ? ` · ${t.next.title}` : ""}`);
  else if (t.next?.aired_at) bits.push(`${epCode(t.next)} le ${fmtShort(t.next.aired_at.slice(0, 10))}`);
  else if (t.furthest) bits.push(`Vu jusqu’à ${epCode(t.furthest)}`);
  else bits.push(ST_LABEL[t.status] ?? "");
  return bits.join(" · ");
}
const titleRow = (t, btn = "") =>
  `<li class="row un" data-act="${t.kind === "show" ? "openshow" : "movie"}" data-id="${t.id}">${posterHtml(t)}<span class="grow"><b>${esc(t.title)}</b><small class="muted d-block">${esc(showSub(t))}</small></span>${btn || `<span class="chev">›</span>`}</li>`;
const seenBtn = (t) => `<button class="pill" data-act="epseen" data-id="${t.id}">✓ Vu</button>`;
const groupBlock = (title, list, cls, { fold: folded = false, btn } = {}) => {
  if (!list.length) return "";
  const inner = `<ul class="rows">${list.map((t) => titleRow(t, btn?.(t))).join("")}</ul>`;
  return folded
    ? `<details class="basket ec-fold"><summary>${title} · ${list.length}</summary><div class="block ${cls}">${inner}</div></details>`
    : section(`${title} <small>${list.length}</small>`, inner, cls);
};
const byRecent = (a, b) => (b.lastWatchedAt ?? "").localeCompare(a.lastWatchedAt ?? "") || a.title.localeCompare(b.title);

function viewEcrans() {
  const cur = N.show && find("screen", N.show);
  if (cur?.kind === "show") return viewShow(cur);
  const all = coll("screen");
  const shows = all.filter((t) => t.kind === "show");
  const movies = all.filter((t) => t.kind === "movie");
  const toSort = deckNew().length;
  const segs = [
    ["suivre", "À suivre"],
    ["series", "Séries"],
    ["films", "Films"],
    ["soiree", "Ce soir"],
    ["decouvrir", toSort ? `Découvrir · ${toSort}` : "Découvrir"],
  ];
  const seg = `<div class="filters ec-tabs">${segs.map(([k, l]) => `<button class="${N.etab === k ? "on" : ""}" data-act="etab" data-id="${k}">${l}</button>`).join("")}</div>`;
  if (N.etab === "soiree" || N.etab === "decouvrir") {
    const v = N.etab === "soiree" ? viewSoiree() : viewDiscover();
    return { ...v, back: false, title: "Séries & films", script: N.etab === "soiree" ? "on regarde quoi ce soir ?" : v.script, head: seg, body: v.body };
  }
  const search = `<div class="search"><input type="search" data-k="esearch" data-act="esearch" value="${esc(N.q)}" placeholder="Chercher une série, un film…" enterkeyhint="search" />${N.q ? `<button data-act="eclear" aria-label="Effacer">✕</button>` : ""}</div>`;
  const waiting = coll("screenActions").length;
  const note = waiting ? `<p class="fine center">${waiting} action${waiting > 1 ? "s" : ""} en attente : Bujo sur l’ordinateur les enverra à Bingers.</p>` : "";
  let body;
  if (!all.length && !N.q.trim()) {
    body = `<p class="empty">Aucune série ni aucun film pour l’instant.<br /><small>Reliez Bingers dans Bujo sur l’ordinateur (rubrique Écrans) : tout arrivera ici à la synchro.</small></p>`;
  } else if (N.q.trim()) {
    const q = fold(N.q.trim());
    const found = all.filter((t) => fold(t.title).includes(q)).sort((a, b) => a.title.localeCompare(b.title));
    const lists = [["serie", "📺 Série"], ["film", "🎬 Film"]].filter(([src]) => targetList(src));
    const addHtml = lists.length
      ? `<div class="ec-add"><p class="muted small">Pas dans votre bibliothèque ? L’ordinateur peut chercher « ${esc(N.q.trim())} » chez Bingers (avec l’affiche) :</p><div class="ec-addb">${lists.map(([src, l]) => `<button class="btn" data-act="askq" data-id="${src}">🔎 ${l}</button>`).join("")}</div><p class="fine">ou l’ajouter tel quel : ${lists.map(([src, l]) => `<button class="link" data-act="ecadd" data-id="${src}">+ ${l}</button>`).join(" ")}</p></div>`
      : "";
    const pending = coll("listItems").filter((i) => !i.bingers && fold(i.text).includes(q) && lists.some(([src]) => targetList(src)?.id === i.listId));
    body =
      section(
        `Résultats <small>${found.length}</small>`,
        `<ul class="rows">${found.map((t) => titleRow(t)).join("") || `<li class="empty">Rien trouvé dans vos séries et films</li>`}${pending.map((i) => `<li class="row un"><span class="un-img">⏳</span><span class="grow"><b>${esc(i.text)}</b><small class="muted d-block">ajouté · en attente de l’ordinateur</small></span></li>`).join("")}</ul>${addHtml}`,
        "c3",
      );
  } else if (N.etab === "series") {
    const g = (sts) => shows.filter((t) => sts.includes(t.status)).sort(byRecent);
    const known = ["watch_next", "progress_pending", "not_started", "collecting_dust", "upcoming", "watch_later", "to_watch", "completed", "caught_up", "stopped"];
    body =
      groupBlock("En cours", [...g(["watch_next", "progress_pending", "collecting_dust"]), ...shows.filter((t) => !known.includes(t.status))], "c5") +
      groupBlock("Pas commencées", g(["not_started", "to_watch"]), "c2") +
      groupBlock("Nouvel épisode bientôt", g(["upcoming"]), "c4") +
      groupBlock("Pour plus tard", g(["watch_later"]), "c3", { fold: true }) +
      groupBlock("Terminées & à jour", g(["completed", "caught_up"]), "c1", { fold: true }) +
      groupBlock("Abandonnées", g(["stopped"]), "c6", { fold: true });
  } else if (N.etab === "films") {
    const seen = movies.filter((t) => t.status === "watched").sort(byRecent);
    const rest = movies.filter((t) => t.status !== "watched").sort((a, b) => a.title.localeCompare(b.title));
    body = groupBlock("À voir", rest, "c2") + groupBlock("Vus", seen, "c1", { fold: true }) || `<p class="empty">Aucun film.</p>`;
  } else {
    const next = shows.filter((t) => t.next && aired(t.next) && !["stopped", "watch_later", "completed"].includes(t.status)).sort(byRecent);
    const soon = shows
      .filter((t) => t.next?.aired_at && !aired(t.next) && t.status !== "stopped")
      .sort((a, b) => a.next.aired_at.localeCompare(b.next.aired_at))
      .slice(0, 12);
    body =
      (groupBlock("Prochain épisode", next, "c5", { btn: seenBtn }) || section("Prochain épisode", `<p class="muted">Rien en attente : vous êtes à jour ✦</p>`, "c5")) +
      (soon.length
        ? section(
            "Bientôt",
            `<ul class="rows">${soon.map((t) => `<li class="row un" data-act="openshow" data-id="${t.id}">${posterHtml(t)}<span class="grow"><b>${esc(t.title)}</b><small class="muted d-block">${esc(epCode(t.next))} · ${esc(relDays(t.next.aired_at.slice(0, 10)))}</small></span><span class="chev">›</span></li>`).join("")}</ul>`,
            "c4",
          )
        : "") +
      `<p class="fine center">Pour revoir des épisodes ou reprendre une série : onglet Séries, ou cherchez-la ci-dessus.</p>`;
  }
  const conso = N.etab === "suivre" && !N.q.trim() ? consumedHtml() : "";
  return { title: "Séries & films", script: "et ce que j’ai vu ou lu", head: seg + search, body: note + searchesHtml() + conso + body };
}

/** Pas encore d'épisodes pour cette série : on les demande à l'ordinateur. */
function askEps(id) {
  const t = find("screen", id);
  if (t && t.kind === "show" && !t.eps?.length && !t.wantEps) patch("screen", id, { wantEps: true });
}
function viewShow(t) {
  const eps = epsOf(t);
  const seasons = [...new Set(eps.map((e) => e.season))].sort((a, b) => a - b);
  const want = N.season ?? t.next?.season ?? t.furthest?.season ?? seasons[0];
  const s = seasons.includes(want) ? want : seasons[0];
  const list = eps.filter((e) => e.season === s);
  const airedEps = eps.filter(aired);
  const seenN = airedEps.filter((e) => isSeen(t, e)).length;
  const img = image(t.poster);
  const meta = [t.year, t.where?.streaming?.[0] ?? t.network].filter(Boolean).join(" · ");
  const hero = `<section class="sh-hero">
      ${img ? `<img class="sh-hero-img" src="${img}" alt="" />` : `<span class="sh-hero-img ph"></span>`}
      <button class="sh-back" data-act="back" aria-label="Retour">${svgI('<path d="M15 5l-7 7 7 7"/>', 22)}</button>
      <div class="sh-hero-txt">
        <span class="sh-badge">${esc(ST_LABEL[t.status] ?? t.status)}${airedEps.length ? ` · ${seenN} / ${airedEps.length}` : ""}${t.rewatching ? " · ↻ revisionnage" : ""}</span>
        <h1>${esc(t.title)}</h1>
        ${meta ? `<p>${esc(String(meta))}</p>` : ""}
      </div>
    </section>`;
  const big = t.next && aired(t.next) ? `<button class="sh-big" data-act="epseen" data-id="${t.id}">✓ ${esc(epCode(t.next))}${t.next.title ? ` « ${esc(t.next.title)} »` : ""} vu</button>` : t.next?.aired_at ? `<p class="sh-soon">Prochain épisode ${esc(epCode(t.next))} ${esc(relDays(t.next.aired_at.slice(0, 10)))}</p>` : "";
  let eplist;
  if (!eps.length) {
    eplist = `<p class="empty">⏳ Épisodes demandés à l’ordinateur.<br /><small>Ils arrivent en une minute ou deux si Bujo est ouvert sur l’ordinateur, sinon à sa prochaine ouverture.</small></p>`;
  } else {
    const unseen = list.filter((e) => aired(e) && !isSeen(t, e)).length;
    eplist = `${seasons.length > 1 ? `<div class="seg-s" role="tablist">${seasons.map((n) => `<button role="tab" aria-selected="${n === s}" class="${n === s ? "on" : ""}" data-act="season" data-id="${n}">${seasons.length > 4 ? `S${n}` : `Saison ${n}`}</button>`).join("")}</div>` : ""}
      <ul class="ep-list">${list
        .map((e) => {
          const seen = isSeen(t, e);
          const fut = !aired(e);
          const isNext = t.next && cmpEp(t.next, e) === 0;
          return `<li class="ep-row ${seen ? "seen" : ""} ${fut ? "fut" : ""} ${isNext ? "next" : ""}" data-act="ep" data-s="${e.season}" data-n="${e.number}"><span class="ep-num">${e.number}</span><span class="grow"><b>${esc(e.title || `Épisode ${e.number}`)}</b>${isNext ? `<small>à voir ensuite</small>` : e.aired_at && (fut || !seen) ? `<small>${esc(fmtShort(e.aired_at.slice(0, 10)))}</small>` : ""}</span>${
            fut ? `<span class="ep-st" aria-label="pas encore sorti">⏳</span>` : `<button class="ep-circle ${seen ? "on" : ""}" data-act="eptick" data-s="${e.season}" data-n="${e.number}" aria-label="${seen ? "Vu (toucher pour décocher)" : "Marquer vu"}">${seen ? "✓" : ""}</button>`
          }</li>`;
        })
        .join("")}</ul>
      ${unseen ? `<button class="btn wide" data-act="seasonall" data-id="${s}">✓ Toute la saison ${s} vue</button>` : ""}
      <p class="fine center">Touchez un épisode pour « revu » ou « reprendre la série ici ».</p>`;
  }
  return {
    hero,
    cls: "sh-page",
    body: `${big}${showActs(t)}${eplist}${t.overview ? `<details class="sh-sum"><summary>Résumé</summary><p>${esc(t.overview)}</p></details>` : ""}`,
  };
}

/** Une action sur un épisode : envoyée à Bingers par l'ordinateur ; ici on met à jour tout de suite. */
// ---------- Ce que j'ai vu ou lu : ajouté tout seul à « Ma journée » (avec sa durée, modifiable) ----------
const SEEN_KEY = "bujo-poche-seenlog";
/** Ce qui a déjà été ajouté aujourd'hui (pour ne pas remettre une ligne effacée à la main). */
const seenDone = () => {
  const v = lsGet(SEEN_KEY);
  return v?.date === today() ? v.keys : [];
};
function logSeen(text, minutes, tag = SCREEN_TAG.key, d = today(), kind) {
  const keys = seenDone();
  if (d === today() && !keys.includes(text)) lsSet(SEEN_KEY, { date: d, keys: [...keys, text] });
  const there = coll("dayLogs").find((l) => l.date === d && l.text === text && l.tag === tag);
  // Déjà là : la durée choisie (scènes passées…) remplace l'ancienne si on l'a donnée.
  if (there) return kind === "movie" && minutes && there.minutes !== minutes ? patch("dayLogs", there.id, { minutes: Math.round(minutes) }) : undefined;
  put("dayLogs", { id: uid(), date: d, tag, ...(kind ? { kind } : {}), minutes: Math.max(0, Math.round(minutes || 0)), text, createdAt: Date.now() });
}
function unlogSeen(text) {
  const d = today();
  for (const l of coll("dayLogs").filter((l) => l.date === d && l.text === text && (l.tag === SCREEN_TAG.key || l.tag === "lecture"))) remove("dayLogs", l.id);
}
const epLog = (t, ep) => `${t.title} · ${epCode(ep)}`;
/** La série ou le film d'une ligne « vu » de la journée (« Nobody Wants This · S1E3 ») : pour montrer son affiche. */
function screenOfLog(text) {
  const f = fold(String(text || ""));
  return coll("screen").filter((t) => f === fold(t.title) || f.startsWith(fold(t.title) + " · ")).sort((a, b) => b.title.length - a.title.length)[0] ?? null;
}
const logPoster = (text) => {
  const t = screenOfLog(text);
  return t ? phUrl(t.poster) : null;
};
/** Film, livre… terminé aujourd'hui dans une galerie : durée du film si on la connaît. */
function logConsumed(l, text, item, d = today()) {
  if (VIDEO_LINK.test(String(text ?? "").trim())) return; // titre pas encore trouvé : l'ordinateur ajoutera la ligne avec lui
  const label = itemLabel(text);
  const video = l.source === "video" || /vid[ée]o|replay|youtube|twitch/i.test(l.name);
  if (video) return logSeen(label, item?.minutes || 0, SCREEN_TAG.key, d, "video");
  const film = coll("screen").find((x) => x.kind === "movie" && fold(x.title) === fold(label));
  const book = l.source === "livre" || /livre|lecture|lu\b|bd|manga|roman/i.test(l.name);
  const isFilm = l.source === "film" || /film|cin/i.test(l.name);
  logSeen(label, item?.minutes || film?.runtime || (book ? 0 : isFilm ? 110 : 0), book ? "lecture" : SCREEN_TAG.key, d, isFilm ? "movie" : undefined);
}
/** Rattrapage : films vus et galeries terminées aujourd'hui (même cochés ailleurs ou avant la mise à jour). */
function backfillSeen() {
  if (!S.data) return;
  const d = today();
  const done = seenDone();
  for (const t of coll("screen")) {
    if (t.kind === "movie" && t.status === "watched" && t.lastWatchedAt && isoOf(new Date(t.lastWatchedAt)) === d && !done.includes(t.title)) logSeen(t.title, t.runtime || 110);
  }
  const lists = new Map(coll("lists").filter((l) => l.kind === "gallery").map((l) => [l.id, l]));
  for (const i of coll("listItems")) {
    // Une série « en cours » avec ses épisodes notés : pas de ligne en plus au nom de la série.
    const lb = itemLabel(i.text);
    if (i.doneAt === d && lists.has(i.listId) && isFinished(lists.get(i.listId), i.status) && !done.includes(lb) && !done.some((x) => String(x).startsWith(lb + " · "))) logConsumed(lists.get(i.listId), i.text, i);
  }
  // Vidéo vue avant que sa durée soit connue : la durée arrive de l'ordinateur.
  const videoMin = new Map(coll("listItems").filter((i) => i.doneAt && i.minutes).map((i) => [`${i.doneAt}|${itemLabel(i.text)}`, i.minutes]));
  for (const l of coll("dayLogs")) if (l.kind === "video" && !l.minutes && videoMin.get(`${l.date}|${l.text}`)) patch("dayLogs", l.id, { minutes: videoMin.get(`${l.date}|${l.text}`) });
}

function epAct(t, e, kind, { quiet = false, log = true } = {}) {
  if (!t) return;
  const ep = { season: Number(e.season), number: Number(e.number) };
  if (log && kind === "watch") logSeen(epLog(t, ep), t.runtime || 40, SCREEN_TAG.key, today(), "episode");
  if (kind === "unwatch") unlogSeen(epLog(t, ep));
  const eps = epsOf(t);
  const now = new Date().toISOString();
  const after = (x) => eps.find((y) => cmpEp(y, x) > 0) ?? null;
  const ended = ["Ended", "Canceled"].includes(t.catalogStatus);
  put("screenActions", { id: uid(), action: kind === "unwatch" ? "unwatch" : "watch", title: t.id, season: ep.season, episode: ep.number });
  let p = { lastWatchedAt: now };
  if (kind === "watch" && (!t.furthest || cmpEp(ep, t.furthest) > 0)) {
    const nx = eps.length ? after(ep) : null;
    p = { ...p, furthest: ep, next: nx, status: nx ? (aired(nx) ? "watch_next" : "upcoming") : eps.length ? (ended ? "completed" : "caught_up") : t.status === "not_started" ? "watch_next" : t.status };
    if (!nx && t.rewatching) p.rewatching = false;
  } else if (kind === "resume") {
    const nx = after(ep);
    p = { ...p, furthest: ep, next: nx, rewatching: true, status: nx ? "watch_next" : t.status };
  } else if (kind === "unwatch") {
    p = {};
    if (t.furthest && cmpEp(ep, t.furthest) === 0) p = { furthest: [...eps].reverse().find((y) => cmpEp(y, ep) < 0) ?? null, next: ep, status: "watch_next" };
  }
  if (kind === "watch" || kind === "unwatch") (p.seen = seenWith(t, [ep], kind === "watch")), (p.seenMine = mineWith(t, [ep], kind === "watch"));
  if (!quiet) vibrate();
  if (Object.keys(p).length) patch("screen", t.id, p);
}
/** Plusieurs épisodes vus d'un coup (saison entière, « vu jusqu'ici »). */
function watchMany(t, list) {
  const todo = list.filter((e) => aired(e) && !isSeen(t, e));
  if (!todo.length) return;
  for (const e of todo.slice(0, -1)) put("screenActions", { id: uid(), action: "watch", title: t.id, season: e.season, episode: e.number });
  epAct({ ...t, seen: seenWith(t, todo, true), seenMine: mineWith(t, todo, true) }, todo[todo.length - 1], "watch", { log: false });
}
/** Après avoir coché un épisode : proposer de cocher aussi ceux d'avant (non vus). */
function askPrevious(t, e) {
  const before = epsOf(t).filter((x) => cmpEp(x, e) < 0 && aired(x) && !isSeen(t, x));
  if (!before.length) return;
  const inSeason = before.filter((x) => x.season === e.season).length;
  const b = (k, label, cls = "") => `<button type="button" class="btn wide ${cls}" data-act2="ep" data-k="${k}" data-t="${t.id}" data-s="${e.season}" data-n="${e.number}">${label}</button>`;
  openSheet(
    `${epCode(e)} vu ✓`,
    `<p>Cocher aussi les épisodes d’avant ?</p>
     ${inSeason ? b("prevseason", `✓ Oui, les ${inSeason} d’avant dans la saison ${e.season}`) : ""}
     ${before.length > inSeason ? b("prevall", `✓ Oui, tous depuis le début (${before.length})`, "soft") : ""}
     <button type="button" class="btn wide danger-soft" data-act2="close">Non, juste celui-ci</button>`,
  );
}
function seasonAll(t, s) {
  if (t) watchMany(t, epsOf(t).filter((e) => e.season === s));
}
function episodeSheet(t, s, n) {
  if (!t) return;
  const e = epsOf(t).find((x) => x.season === Number(s) && x.number === Number(n));
  if (!e) return;
  const seen = isSeen(t, e);
  const before = epsOf(t).filter((x) => cmpEp(x, e) <= 0 && aired(x) && !isSeen(t, x)).length;
  const b = (k, label, cls = "") => `<button type="button" class="btn wide ${cls}" data-act2="ep" data-k="${k}" data-t="${t.id}" data-s="${e.season}" data-n="${e.number}">${label}</button>`;
  const body = !aired(e)
    ? `<p class="muted">Pas encore sorti${e.aired_at ? ` : prévu ${esc(fmtShort(e.aired_at.slice(0, 10)))}` : ""}.</p>`
    : seen
      ? `<p class="muted">Déjà vu.</p>
         ${b("rewatch", "↻ Revu (je viens de le revoir)")}
         ${b("resume", "▶ Reprendre la série ici", "soft")}
         <p class="fine">« Reprendre ici » : les épisodes suivants redeviennent à voir, pour resuivre la série.</p>
         ${b("unwatch", "✕ Pas vu, finalement", "danger-soft")}`
      : `${b("watch", "✓ Vu")}${before > 1 ? b("upto", `✓ Vu, avec les ${before - 1} d’avant`, "soft") : ""}`;
  openSheet(`${epCode(e)}${e.title ? ` · ${esc(e.title)}` : ""}`, `<p class="muted small">${esc(t.title)}</p>${body}`);
}
function movieSheet(t) {
  if (!t) return;
  const seen = t.status === "watched";
  const where = t.where?.streaming?.length ? `<p class="muted">▶ ${esc(t.where.streaming.join(", "))}</p>` : "";
  const b = (k, label, cls = "") => `<button type="button" class="btn wide ${cls}" data-act2="movie" data-k="${k}" data-t="${t.id}">${label}</button>`;
  openSheet(
    esc(t.title),
    `<div class="sh-head">${posterHtml(t, "sh-img")}<div class="sh-info"><span class="tag">${esc(ST_LABEL[t.status] ?? t.status)}</span>${t.year ? `<p>${t.year}</p>` : ""}${where}</div></div>
     ${showActs(t, "data-act2")}
     ${t.overview ? `<p class="sh-over">${esc(t.overview)}</p>` : ""}
     <label class="f mv-on"><span>Vu le</span><input type="date" id="mv-date" value="${today()}" max="${today()}" /></label>
     <label class="f mv-on"><span>Durée regardée (min)</span><input type="number" id="mv-min" min="1" max="600" inputmode="numeric" value="${t.runtime || 110}" /></label>
     ${seen ? b("watch", "↻ Revu") + b("unwatch", "✕ Pas vu, finalement", "danger-soft") : b("watch", "✓ Vu")}`,
  );
}
function movieAct(t, kind, date = today(), minutes) {
  if (!t) return;
  vibrate();
  const d = date && date <= today() ? date : today();
  const at = d === today() ? new Date().toISOString() : new Date(`${d}T20:00:00`).toISOString();
  put("screenActions", { id: uid(), action: kind, title: t.id, ...(kind === "watch" ? { watchedAt: at } : {}) });
  if (kind === "watch") logSeen(t.title, minutes || t.runtime || 110, SCREEN_TAG.key, d, "movie");
  else unlogSeen(t.title);
  patch("screen", t.id, kind === "watch" ? { status: "watched", lastWatchedAt: !t.lastWatchedAt || at > t.lastWatchedAt ? at : t.lastWatchedAt } : { status: "to_watch" });
}

// ---------- Plus ----------
function viewPlus() {
  if (N.more === "journal") return viewJournal();
  if (N.more === "vulu") return viewVuLu();
  if (N.more === "musique") return viewMusique();
  if (N.more === "projets") return viewProjects();
  if (N.more === "mois") return viewMonth();
  if (N.more === "annee") return viewYear();
  if (N.more === "look") return viewLook();
  if (N.more === "reglages") return viewSettings();
  const t = today();
  const pages = coll("journal").length;
  const mins = coll("dayLogs").filter((l) => l.date === t).reduce((s, l) => s + (l.minutes || 0), 0);
  const projects = coll("projects").filter((p) => !p.archived).length;
  const due = coll("maintenance").filter((m) => (m.next ?? (m.last ? addMonths(m.last, m.everyMonths || 1) : t)) <= t).length;
  const m = t.slice(0, 7);
  const filmsM = coll("listItems").filter((i) => i.doneAt?.startsWith(m)).length;
  const pagesM = coll("journal").filter((j) => j.date.startsWith(m) && (j.text?.trim() || j.boxes?.length)).length;
  const mine = coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0];
  const logsT = coll("dayLogs").filter((l) => l.date === t).length;
  const todosT = coll("todos").filter((x) => !x.done && (!x.day || x.day <= t)).length;
  const showsT = coll("screen").filter((x) => x.kind === "show" && x.next && (!x.next.aired_at || x.next.aired_at.slice(0, 10) <= t) && !["stopped", "watch_later", "completed"].includes(x.status)).length;
  const eventsT = eventsBetween(t, t).filter((x) => x.ev.kind !== "travail").length;
  const listsT = coll("lists").filter((l) => l.kind !== "gallery").length;
  const hour = new Date().getHours();
  // Tâches du jour (et en retard) puis sans date, pas encore faites.
  const openT = [...tasksOfDay(t).filter((x) => !x.done), ...coll("todos").filter((x) => !x.day && !x.done).sort((a, b) => (a.order ?? a.createdAt) - (b.order ?? b.createdAt))];
  const hmTodos = openT.slice(0, 6);
  const hmMore = openT.length - hmTodos.length;
  const tile = (attrs, icon, name, c, sub, wide = false) =>
    `<button class="hm-tile${wide === "full" ? " full" : wide ? " wide" : ""}" ${attrs} style="--c:var(--pop${c})"><span class="hm-ic">${icon}</span><span><b>${name}</b><small>${sub}</small></span></button>`;
  // ---- Les blocs de l'accueil (ordre et affichage réglables avec « ✎ Organiser ») ----
  const mon = addDays(t, -6);
  const week = `<nav class="hw-week">${Array.from({ length: 7 }, (_, i) => addDays(mon, i))
    .map((dd) => {
      const w = coll("journal").some((j) => j.date === dd && (j.text?.trim() || j.mood)) || coll("photos").some((x) => x.date === dd);
      const wd = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"][dateOf(dd).getDay()];
      return `<button class="jb ${dd === t ? "on today" : ""}" data-act="hjday" data-id="${dd}" aria-label="${esc(fmtDay(dd))}"><small>${wd}</small><b>${Number(dd.slice(8))}</b><i>${w ? "●" : ""}</i></button>`;
    })
    .join("")}</nav>`;
  const pics = dayPhotos(t);
  // La photo du jour en grand (la favorite, sinon la première), les autres en mosaïque dessous.
  const hero = pics.find((p) => p.fav) ?? pics[0];
  const hu = hero ? phUrl(hero.src) : "";
  const pend = PH_PENDING.get(t) || 0;
  const fresh = (p) => (Date.now() - (p.createdAt || 0) < 4000 ? "ph-fresh" : "");
  const rest = pics.filter((p) => p !== hero);
  const cellsAll = [
    ...rest.map((ph) => { const u = phUrl(ph.src); return `<button class="hm-pic ${fresh(ph)}" data-act="photo" data-id="${ph.id}">${u ? `<img src="${u}" alt="" loading="lazy" />` : `<span class="ph-wait"></span>`}</button>`; }),
    ...Array.from({ length: hero ? pend : Math.max(0, pend - 1) }, () => `<span class="hm-pic ph-wait" aria-label="Image en cours d’ajout"></span>`),
  ];
  const shown = cellsAll.slice(0, 3);
  const extra = cellsAll.length - shown.length;
  const addTile = `<label class="hj-btn hp-add" aria-label="Ajouter des photos du jour"><span>＋</span>${pics.length ? "" : "<small>photos</small>"}<input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${t}" hidden /></label>`;
  const mosaic = hero || pend ? `<div class="hm-pics hp-mosaic n${shown.length}">${shown.join("")}${extra > 0 ? `<button class="hp-more" data-act="more" data-id="journal-page">+${extra}</button>` : ""}${addTile}</div>` : "";
  const jour = `<section class="hp-hero ${hero ? "has" : "empty"}">
      ${hero
        ? `<button class="hp-photo ${fresh(hero)}" data-act="photo" data-id="${hero.id}" aria-label="Voir ma photo du jour">${hu ? `<img src="${hu}" alt="" />` : `<span class="ph-wait"></span>`}</button>`
        : pend
          ? `<span class="hp-photo"><span class="ph-wait"></span></span>`
          : `<label class="hp-photo hp-ask"><span><b>📷</b>Ajoute ta photo du jour</span><input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${t}" hidden /></label>`}
      <div class="hp-over">
        <div class="hp-headrow"><button class="hj-head hp-head" data-act="more" data-id="journal-page"><b>${mine?.text?.trim() ? "Ma page du jour" : "Comment ça va&nbsp;?"}</b></button><button class="hp-memes" data-act="memes">${hasMemes() ? "✎ mes mèmes" : "✨ mes mèmes"}</button></div>
        <div class="hj-moods ${hasMemes() ? "memes" : ""}">${moodButtons(t, mine)}</div>
        <textarea class="hm-jtext hj-text" data-k="home-journal" rows="2" placeholder="Une ligne sur ta journée…">${esc(mine?.text ?? "")}</textarea>
      </div>
    </section>${mosaic}`;
  const evs = eventsBetween(t, t).filter((x) => x.ev.kind !== "travail").sort((a, b) => (a.ev.start || "").localeCompare(b.ev.start || ""));
  // Aujourd'hui : une frise (heure, trait de couleur, quoi), rendez-vous puis tâches.
  const evRow = ({ ev }) => `<button class="ht-row" data-act="event" data-id="${ev.id}" style="--c:${ev.color && !/^p\d$/.test(ev.color) ? ev.color : `var(--pop${ev.color ? ev.color.slice(1) : (ev.pop ?? 5)})`}"><b class="ht-time">${ev.start ? esc(ev.start) : "Journée"}</b><i class="ht-bar"></i><span><b>${esc(ev.title)}</b><small>${ev.end ? `jusqu’à ${esc(ev.end)}` : "rendez-vous"}</small></span></button>`;
  const todoLine = (x) => `<div class="ht-row ht-todo">${tick(x.done, "todo", x.id)}<span data-act="todotext" data-id="${x.id}"><b>${esc(x.text)}</b>${x.day && x.day < t ? `<small class="late">en retard</small>` : ""}</span></div>`;
  const auj = `<section class="hc-block ht-block"><div class="hc-title"><h2>Aujourd’hui</h2><button class="link" data-act="tab" data-id="agenda">agenda ›</button></div>
      <div class="ht-card">${evs.map(evRow).join("")}${hmTodos.map(todoLine).join("")}${!evs.length && !hmTodos.length ? `<p class="ht-empty">Rien de prévu : profite.</p>` : ""}
      <button class="ht-add" data-act="qago" data-id="tache">＋ une tâche</button></div>${hmMore ? `<button class="link hc-more" data-act="tab" data-id="jour">+ ${hmMore} autre${hmMore > 1 ? "s" : ""} tâche${hmMore > 1 ? "s" : ""} ›</button>` : ""}</section>`;
  const chip = (attrs, icon, label, sub = "") => `<button class="hr-chip" ${attrs}><i>${icon}</i><span>${label}${sub ? `<small>${sub}</small>` : ""}</span></button>`;
  const raccourcis = `<section class="hr-block"><div class="hr-row">
      ${chip('data-act="more" data-id="journal-page"', "📖", "Journal", pages ? `${pages} page${pages > 1 ? "s" : ""}` : "")}
      ${chip('data-act="more" data-id="images"', "🖼", "Mes images")}
      ${chip('data-act="qago" data-id="vu"', "🎬", "J’ai vu / lu")}
      ${chip('data-act="qago" data-id="activite"', "⏱️", "Activité", mins ? fmtMin(mins) : "")}
      ${chip('data-act="cyclesheet"', "🩸", "Cycle", "")}
      ${chip('data-act="tab" data-id="listes"', "🛒", "Courses & listes")}
      ${chip('data-act="tab" data-id="ecrans"', "📺", "Séries", showsT ? `${showsT} à voir` : "")}
      ${chip('data-act="more" data-id="projets"', "🎨", "Projets", projects ? String(projects) : "")}
      ${chip('data-act="more" data-id="appart"', "🏠", "Appart", due ? `${due} à faire` : "")}
      ${chip('data-act="more" data-id="mois"', "🌙", "Mon mois")}
      ${chip('data-act="more" data-id="annee"', "📚", "Mon année")}
    </div></section>`;
  const afaire = section(
    `À faire <button class="link hm-all" data-act="tab" data-id="jour">tout voir ›</button>`,
    `<ul class="rows">${hmTodos.map(todoRow).join("") || `<li class="empty">Rien à faire 🎉</li>`}</ul>${addForm("addtodo", "Ajouter une tâche…")}`,
    "c3 hm-todo",
  );
  const chanson = `<section class="hc-block"><div class="hc-title"><h2>Chanson du jour</h2><button class="link" data-act="musique">mes chansons ›</button></div>${songCard(t)}</section>`;
  const B = { semaine: week, jour, aujourdhui: auj, chanson, raccourcis, souvenir: giftHtml(), vu: consumedHtml(), afaire };
  const L = homeLayout();
  return {
    title: `${hour >= 18 || hour < 5 ? "Bonsoir" : "Bonjour"}${styleOf() === "chaud" ? "" : " ✦"}`,
    script: fmtDay(t),
    cls: "hm hm2",
    body: `<button class="hm-org" data-act="homeorg">✎ Organiser</button>
      ${newsHtml()}
      ${L.order.filter((k) => !L.hidden.includes(k)).map((k) => B[k] ?? "").join("")}`,
  };
}
/** L'accueil : les blocs, dans l'ordre choisi (réglage de ce téléphone). */
const HOME_BLOCKS = [
  ["semaine", "La semaine en bulles"],
  ["jour", "Comment ça va ? (ma page, humeur, photos)"],
  ["aujourdhui", "Aujourd’hui (rendez-vous et tâches)"],
  ["chanson", "La chanson du jour"],
  ["raccourcis", "Raccourcis"],
  ["souvenir", "Le souvenir surprise"],
  ["vu", "J’ai vu / lu aujourd’hui"],
  ["afaire", "À faire (la liste)"],
];
function homeLayout() {
  const keys = HOME_BLOCKS.map(([k]) => k);
  const saved = LOOK.home ?? {};
  // Une partie nouvelle arrive à sa place de départ (juste après celle qui la précède), pas tout en bas.
  const order = (saved.order ?? []).filter((k) => keys.includes(k));
  keys.forEach((k, i) => {
    if (order.includes(k)) return;
    const at = i ? order.indexOf(keys[i - 1]) : -1;
    order.splice(at + 1, 0, k);
  });
  return { order, hidden: saved.hidden ?? ["afaire", "raccourcis"] };
}
function homeOrgSheet() {
  const L = homeLayout();
  const label = Object.fromEntries(HOME_BLOCKS);
  openSheet(
    "Organiser l’accueil",
    `<p class="fine">Monte, descends ou cache chaque partie.</p>
     <ul class="ho-list">${L.order
       .map(
         (k, i) => `<li class="${L.hidden.includes(k) ? "off" : ""}"><span class="grow">${esc(label[k])}</span>
           <button type="button" data-act2="horg" data-k="${k}" data-d="-1" ${i === 0 ? "disabled" : ""} aria-label="Monter">↑</button>
           <button type="button" data-act2="horg" data-k="${k}" data-d="1" ${i === L.order.length - 1 ? "disabled" : ""} aria-label="Descendre">↓</button>
           <button type="button" class="ho-eye" data-act2="horg" data-k="${k}" data-d="0" aria-label="${L.hidden.includes(k) ? "Afficher" : "Cacher"}">${L.hidden.includes(k) ? "🙈" : "👁"}</button></li>`,
       )
       .join("")}</ul>
     <button type="button" class="link" data-act2="horg" data-k="" data-d="reset">Revenir à l’ordre de départ</button>`,
  );
}
/** Réglages de ce téléphone (avant, en bas de l'accueil). */
function viewSettings() {
  return {
    title: "Réglages",
    script: "sur ce téléphone",
    back: true,
    body: `<div class="pl-list">
        <button data-act="more" data-id="look"><span>🎨</span><span class="grow">Apparence et style</span><span class="chev">›</span></button>
        <button data-act="docksheet"><span>▭</span><span class="grow">Ma barre du bas</span><span class="chev">›</span></button>
        <button data-act="pushsheet"><span>🔔</span><span class="grow">Rappels sur ce téléphone</span><span class="chev">›</span></button>
        <button data-act="btsheet"><span>🎬</span><span class="grow">Recherche Bingers<small class="muted d-block">${bingersFrom() === "pc" ? "✓ clé reçue de l’ordinateur" : bingersFrom() === "tel" ? "✓ clé entrée sur ce téléphone" : "clé pas encore reçue"}</small></span><span class="chev">›</span></button>
        <button data-act="more" data-id="sync"><span>↻</span><span class="grow">Synchroniser maintenant</span></button>
        <button class="danger" data-act="more" data-id="logout"><span>✕</span><span class="grow">Déconnecter ce téléphone</span></button>
      </div>
      <p class="fine center">Synchronisé avec Bujo sur l’ordinateur, chiffré. Contacts, argent, papiers et mots de passe restent sur l’ordinateur.</p>`,
  };
}

/** Recherche Bingers : d'où vient la clé, l'entrer à la main, et tester. */
function btSheet() {
  const from = bingersFrom();
  openSheet(
    "Recherche Bingers",
    `<p class="fine">${from === "pc" ? "✓ La clé est arrivée de l’ordinateur avec la synchro. Rien à faire." : from === "tel" ? "✓ Une clé a été entrée sur ce téléphone." : "La clé n’est pas encore arrivée de l’ordinateur. Vérifie qu’elle est dans Bujo sur l’ordinateur (Réglages → Bingers) et que l’ordinateur est à jour, puis synchronise. Ou colle-la ici."}</p>
     ${NATIVE_HTTP ? "" : `<p class="fine">⚠️ La recherche directe marche seulement dans l’appli Android Bujo, pas dans le navigateur.</p>`}
     ${from === "pc" ? "" : `<label class="f"><span>Clé Bingers (gardée chiffrée sur ce téléphone)</span><input name="bt" type="password" autocomplete="off" placeholder="colle ta clé ici" /></label>${CAN_CLIP ? `<button type="button" class="btn wide soft" data-act2="btpaste">📋 Coller la clé</button>` : ""}`}
     <button type="button" class="btn wide" data-act2="bttest">🔎 Tester la recherche</button>
     <p class="fine" data-bttest></p>
     ${from === "tel" ? `<button type="button" class="link" data-act2="btforget">Oublier la clé de ce téléphone</button>` : ""}`,
    from === "pc"
      ? {}
      : {
          submitLabel: "Enregistrer la clé",
          submit: (f) => {
            const v = String(f.bt || "").trim();
            if (!v) return false;
            LOCAL_BT = v;
            void saveSecret("bingers", v);
            toast("✓ Clé Bingers enregistrée sur ce téléphone");
            setTimeout(render, 50);
          },
        },
  );
}
async function btTest(form) {
  const out = form.querySelector("[data-bttest]");
  const typed = String(form.bt?.value || "").trim();
  const tok = typed || bingersToken();
  if (!tok) return void (out.textContent = "Il faut d’abord une clé.");
  if (!NATIVE_HTTP) return void (out.textContent = "Ouvre l’appli Android Bujo pour tester.");
  out.textContent = "Recherche de « Dune »…";
  try {
    const d = await nhttp(`https://api.bingers.app/v1/search?${new URLSearchParams({ q: "Dune", kind: "movie", limit: "3", lang: "fr" })}`, { headers: { Authorization: `Bearer ${tok}` } });
    const n = (d?.items ?? []).length;
    out.textContent = n ? `✓ Ça marche : ${n} résultat${n > 1 ? "s" : ""} trouvé${n > 1 ? "s" : ""}.` : "La recherche répond, mais sans résultat.";
  } catch (e) {
    out.textContent = /refusée|401|403/.test(String(e?.message || e)) ? "✕ Bingers refuse cette clé (elle est peut-être fausse ou expirée)." : `✕ Pas de réponse de Bingers (${String(e?.message || e).slice(0, 60)}).`;
  }
}

// ---------- Journal : les jours d'avant protégés par un code à 6 chiffres ----------
// Le code reste sur ce téléphone (seulement son empreinte). 5 erreurs : il faut le mot de passe du téléphone.
const PIN_KEY = "bujo-poche-pin";
const PINF_KEY = "bujo-poche-pinfails";
const PJ = { open: false, mode: null, buf: "", first: "", err: "", busy: false, target: null };
// Appli Android : Bujo s'ouvre avec le même code à 6 chiffres (ou l'empreinte), après 2 minutes en arrière-plan.
const AL = { locked: NATIVE, hiddenAt: 0 };
const APP_LOCK_AFTER = 120_000;
/** Bon code (ou empreinte, ou mot de passe) : ouvre l'appli ou les jours d'avant. */
function pinOk() {
  lsSet(PINF_KEY, 0);
  if (PJ.target === "app") AL.locked = false;
  else PJ.open = true;
  PJ.target = null;
  PJ.mode = null;
  PJ.err = "";
  PJ.buf = "";
}
function appLockHtml() {
  if (PJ.target !== "app") {
    PJ.target = "app";
    PJ.err = "";
    PJ.buf = "";
    PJ.mode = (lsGet(PINF_KEY) || 0) >= 5 ? "password" : lsGet(PIN_KEY) ? "ask" : "setup1";
    if (PJ.mode === "ask") setTimeout(() => void pastFinger(), 250);
  }
  return `<div class="setup lock-pastel app-lock"><div class="lp-bg" aria-hidden="true"><span class="lp-blob b1"></span><span class="lp-blob b2"></span><span class="lp-blob b3"></span><span class="lp-blob b4"></span><span class="lp-star s1">✦</span><span class="lp-star s2">✦</span></div>
    <div class="card lp-card"><div class="lp-head"><h1>Bujo</h1><span class="lp-script">dans ma poche</span></div>${pinPadHtml()}</div></div>`;
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
async function pinDigest(pin, salt, iter) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations: iter }, k, 256);
  return b64(new Uint8Array(bits));
}
const weakPin = (p) => /^(\d)\1{5}$/.test(p) || "0123456789".includes(p) || "9876543210".includes(p);
function pastStart(change = false) {
  PJ.err = "";
  PJ.buf = "";
  PJ.mode = (lsGet(PINF_KEY) || 0) >= 5 ? "password" : change || !lsGet(PIN_KEY) ? "setup1" : "ask";
  if (change) PJ.open = false;
  render();
  // Appli Android : l'empreinte d'abord (le code reste possible).
  if (PJ.mode === "ask" && NATIVE) void pastFinger();
}
/** Ouvrir les jours d'avant avec l'empreinte (ou le visage) : appli Android seulement. */
async function pastFinger() {
  const bio = plug("NativeBiometric");
  if (!bio) return;
  try {
    const a = await bio.isAvailable();
    if (!a?.isAvailable) return;
    PJ.bio = true;
    const app = PJ.target === "app";
    await bio.verifyIdentity({ reason: app ? "Ouvrir Bujo" : "Ouvrir les jours d’avant", title: "Bujo", subtitle: app ? "Déverrouiller" : "Les jours d’avant", negativeButtonText: "Code à 6 chiffres" });
    pinOk();
  } catch {
    // annulé : le code à 6 chiffres reste là
  } finally {
    PJ.bio = false;
    render();
  }
}
async function pinDigit(d) {
  if (PJ.busy) return;
  if (d === "back") {
    PJ.buf = PJ.buf.slice(0, -1);
    return render();
  }
  PJ.buf = (PJ.buf + d).slice(0, 6);
  render();
  if (PJ.buf.length < 6) return;
  const pin = PJ.buf;
  PJ.buf = "";
  if (PJ.mode === "setup1") {
    if (weakPin(pin)) PJ.err = "Code trop simple (évitez 123456, 000000…).";
    else (PJ.first = pin), (PJ.mode = "setup2"), (PJ.err = "");
    return render();
  }
  if (PJ.mode === "setup2") {
    if (pin !== PJ.first) {
      PJ.mode = "setup1";
      PJ.err = "Les deux codes ne correspondent pas. Recommencez.";
      return render();
    }
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    lsSet(PIN_KEY, { salt, iter: 150000, hash: await pinDigest(pin, salt, 150000) });
    PJ.first = "";
    pinOk();
    vibrate();
    return render();
  }
  const rec = lsGet(PIN_KEY);
  PJ.busy = true;
  const good = !!rec && (await pinDigest(pin, rec.salt, rec.iter)) === rec.hash;
  PJ.busy = false;
  if (good) {
    pinOk();
    return render();
  }
  const fails = (lsGet(PINF_KEY) || 0) + 1;
  lsSet(PINF_KEY, fails);
  if (fails >= 5) {
    PJ.mode = "password";
    PJ.err = "Trop d’erreurs : tapez le mot de passe du téléphone.";
  } else PJ.err = `Code incorrect. Encore ${5 - fails} essai${5 - fails > 1 ? "s" : ""}.`;
  vibrate();
  render();
}
function pastLockHtml() {
  const head = `<div class="jd-bar"><h2>Les jours d’avant</h2></div>`;
  if (!PJ.mode)
    return `${head}<div class="pj-lock"><p>🔒 Les pages des jours d’avant sont protégées par ton code à 6 chiffres.</p><button class="primary" data-act="pastopen">Ouvrir les jours d’avant</button></div>`;
  return head + pinPadHtml();
}
function pinPadHtml() {
  const app = PJ.target === "app";
  const cancel = app ? "" : `<button type="button" class="link" data-act="pastcancel">Annuler</button>`;
  if (PJ.mode === "password")
    return `<form class="pj-lock" data-act="pastpw"><p class="err">${esc(PJ.err || "Tapez le mot de passe du téléphone.")}</p><input name="pw" type="password" placeholder="Mot de passe du téléphone" autocomplete="current-password" /><button class="primary">Ouvrir</button>${cancel}</form>`;
  const title = PJ.mode === "setup1" ? (app ? "Choisis un code à 6 chiffres pour ouvrir Bujo (il sert aussi pour les jours d’avant)." : "Choisis un code à 6 chiffres (le même que sur l’ordinateur, si tu veux).") : PJ.mode === "setup2" ? "Tape-le une deuxième fois." : "Code à 6 chiffres";
  const dots = Array.from({ length: 6 }, (_, i) => `<i class="${i < PJ.buf.length ? "f" : ""}"></i>`).join("");
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"].map((d) => (d ? `<button type="button" data-act="pinkey" data-id="${d}">${d === "back" ? "⌫" : d}</button>` : "<span></span>")).join("");
  return `<div class="pj-lock"><p>${title}</p><div class="pj-dots ${PJ.err ? "shake" : ""}">${dots}</div>${PJ.err ? `<p class="err">${esc(PJ.err)}</p>` : ""}<div class="pj-keys">${keys}</div>${NATIVE && PJ.mode === "ask" ? `<button type="button" class="btn wide" data-act="pastfinger">👆 Avec l’empreinte</button>` : ""}${cancel}</div>`;
}
// L'appli passe en arrière-plan : les jours d'avant se referment.
document.addEventListener("visibilitychange", () => {
  if (PJ.bio) return; // fenêtre de l'empreinte
  if (document.visibilityState === "hidden") {
    AL.hiddenAt = Date.now();
    if (PJ.target !== "app") (PJ.open = false), (PJ.mode = null), (PJ.buf = "");
  } else if (NATIVE && S.key && !AL.locked && AL.hiddenAt && Date.now() - AL.hiddenAt > APP_LOCK_AFTER) {
    AL.locked = true;
    PJ.target = null;
    render();
  }
});

// ---------- Journal & ma journée ----------
function viewJournal() {
  const seg = `<div class="seg"><button class="${N.jtab === "journee" ? "on" : ""}" data-act="jtab" data-id="journee">Ma journée</button><button class="${N.jtab === "journal" ? "on" : ""}" data-act="jtab" data-id="journal">Journal</button><button class="${N.jtab === "images" ? "on" : ""}" data-act="jtab" data-id="images">Images</button></div>`;
  if (N.jtab === "images")
    return {
      back: true,
      title: "Mes images",
      script: "toutes, mois par mois",
      head: seg,
      body: photosHtml(),
      foot: `<label class="fab" aria-label="Ajouter des images">📷<input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${today()}" hidden /></label>`,
    };
  if (N.jtab === "journal") {
    const t0 = today();
    const t = N.jdate && N.jdate <= t0 ? N.jdate : t0; // le jour affiché (aujourd'hui, ou un jour d'avant choisi)
    const all = [...coll("journal")].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const mine = all.find((j) => j.date === t);
    // La page du jour : sa photo posée comme un tirage (la favorite, sinon la première).
    const dps = dayPhotos(t);
    const top = dps.find((p) => p.fav) ?? dps[0];
    const tu = top ? phUrl(top.src) : "";
    const tirage = top
      ? `<button class="jp-tirage" data-act="photo" data-id="${top.id}" aria-label="Voir la photo de cette page">${tu ? `<img src="${tu}" alt="${esc(top.caption ?? "")}" />` : `<span class="ph-wait"></span>`}${top.caption ? `<i>${esc(top.caption)}</i>` : ""}</button>`
      : `<label class="jp-tirage jp-empty"><span>📷</span><b>Ajoute la photo de cette page</b><input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${t}" hidden /></label>`;
    // Les autres pages, comme une pellicule : les jours écrits ou photographiés, du plus récent au plus ancien.
    const filmDays = [...new Set([...coll("journal").filter((j) => j.text?.trim() || j.mood).map((j) => j.date), ...coll("photos").filter((p) => p.date && !p.meme).map((p) => p.date)])]
      .filter((dd) => dd <= t0)
      .sort((x, y) => y.localeCompare(x))
      .slice(0, 30);
    const film = filmDays.length > 1
      ? `<div class="jp-film-h"><h2>Les autres pages</h2></div><div class="jp-film">${filmDays
          .map((dd) => {
            const p = dayPhotos(dd).find((x) => x.fav) ?? dayPhotos(dd)[0];
            const u = p ? phUrl(p.src) : "";
            const j = all.find((x) => x.date === dd);
            return `<button class="jp-frame ${dd === t ? "on" : ""}" data-act="jdate" data-id="${dd}" aria-label="${esc(fmtDay(dd))}">${u ? `<img src="${u}" alt="" loading="lazy" />` : `<span style="--mc:${j?.mood ? MOOD_COLORS[j.mood - 1] : "var(--pop1)"}">${Number(dd.slice(8))}</span>`}<small>${Number(dd.slice(8))} ${MONTHS_SHORT_FR[Number(dd.slice(5, 7)) - 1]}</small></button>`;
          })
          .join("")}</div>`
      : "";
    const past = all.filter((j) => j.date !== t0 && j.date !== t);
    const months = [...new Set(past.map((j) => j.date.slice(0, 7)))];
    const sel = months.includes(N.jmonth) ? N.jmonth : months[0];
    const shown = past.filter((j) => j.date.startsWith(sel ?? "-"));
    const d = new Date(t + "T12:00:00");
    // Les jours de la semaine en petites bulles (comme un agenda) : ‹ › ou glisser pour changer de semaine.
    const mon = addDays(t, -((dateOf(t).getDay() + 6) % 7));
    const strip = `<nav class="jb-week" data-swipeweek>
      <button class="jb-arrow" data-act="jbweek" data-id="-7" aria-label="Semaine d’avant">‹</button>
      ${Array.from({ length: 7 }, (_, i) => addDays(mon, i))
        .map((dd) => {
          const w = coll("journal").some((j) => j.date === dd && (j.text?.trim() || j.mood));
          const ph = coll("photos").some((p) => p.date === dd);
          const wd = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"][dateOf(dd).getDay()];
          return `<button class="jb ${dd === t ? "on" : ""} ${dd === t0 ? "today" : ""}" data-act="jdate" data-id="${dd}" ${dd > t0 ? "disabled" : ""} aria-label="${esc(fmtDay(dd))}"><small>${wd}</small><b>${Number(dd.slice(8))}</b><i>${w || ph ? "●" : ""}</i></button>`;
        })
        .join("")}
      <button class="jb-arrow" data-act="jbweek" data-id="7" ${addDays(mon, 7) > t0 ? "disabled" : ""} aria-label="Semaine d’après">›</button>
    </nav><div class="jb-sub"><span></span><label class="jb-pick"><input type="date" max="${t0}" value="${t}" data-act-change="jdate" aria-label="Aller à un autre jour" /></label></div>`;
    // Les jours « juste une humeur » qui se suivent deviennent une rangée de petites étiquettes.
    const items = [];
    for (const j of shown) {
      const last = items[items.length - 1];
      if (onlyMood(j)) Array.isArray(last) ? last.push(j) : items.push([j]);
      else items.push(j);
    }
    const fiche = (j) => {
      const jd = new Date(j.date + "T12:00:00");
      return `<button class="jf" data-act="entry" data-id="${j.id}" style="--mc:${j.mood ? MOOD_COLORS[j.mood - 1] : "#e6d6c8"}"><span class="jf-h"><b>${jd.getDate()}</b><span>${WD_SHORT[jd.getDay()]}<br>${MONTHS_SHORT_FR[jd.getMonth()]}</span><span class="sp"></span>${j.mood ? `<span class="jf-m">${MOODS[j.mood - 1]}</span>` : ""}</span><span class="jf-b" style="${j.font ? `font-family:'${esc(j.font)}',var(--serif);` : ""}${j.ink ? `color:${esc(j.ink)};` : ""}">${stickersMini(j)}${richHtml(j.text)}${(j.boxes ?? []).filter((x) => x.text?.trim()).map((x) => `<span class="jf-box">${richHtml(x.text)}</span>`).join("")}</span></button>`;
    };
    return {
      back: true,
      title: "Journal",
      script: "mes pages",
      head: seg,
      body: `
        ${strip}
        <section class="jp-page">
          ${tirage}
          <p class="jp-date">${esc(calLabel(t))}</p>
          <div class="hj-moods jp-moods ${hasMemes() ? "memes" : ""}">${moodButtons(t, mine)}</div>
          <button class="jd-text jp-text" data-act="journal-day" data-id="${t}">${mine && mine.text.trim() ? richHtml(mine.text) : `<span class="jd-ph">${t === t0 ? "Comment ça va aujourd’hui ?" : "Ce que je veux garder de ce jour…"} Touche ici pour écrire…</span>`}</button>
          ${songCard(t)}
          ${mine?.text?.trim() ? `<p class="jp-meta">Écrit le ${esc(fmtShort(isoOf(new Date(mine.createdAt || Date.now()))))}${mine.updatedAt && isoOf(new Date(mine.updatedAt)) !== isoOf(new Date(mine.createdAt || 0)) ? ` · retouché le ${esc(fmtShort(isoOf(new Date(mine.updatedAt))))}` : ""}</p>` : ""}
        </section>
        ${photoStripHtml(t)}
        ${seenDayHtml(t)}
        <div class="jd-under"><button class="link" data-act="newentry">+ une page pour un autre jour</button><button class="link" data-act="memes">${hasMemes() ? "✎ mes mèmes" : "✨ mes mèmes"}</button></div>
        ${film}
        <div class="jd-bar"><h2>Toutes mes pages</h2><span class="sp"></span>${months
          .slice(0, 4)
          .map((m) => `<button class="${m === sel ? "on" : ""}" data-act="jmonth" data-id="${m}">${MONTHS_SHORT_FR[Number(m.slice(5)) - 1]}</button>`)
          .join("")}${months.length > 4 ? `<select data-act-change="jmonth">${months.slice(4).map((m) => `<option value="${m}" ${m === sel ? "selected" : ""}>${MONTHS_SHORT_FR[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</option>`).join("")}<option value="" ${months.slice(4).includes(sel) ? "" : "selected"} disabled>plus…</option></select>` : ""}</div>
        <div class="jd-grid">${
          items
            .map((it) =>
              Array.isArray(it)
                ? `<div class="jd-tags">${it.map((j) => `<button class="jd-tag" data-act="entry" data-id="${j.id}"><i style="background:${j.mood ? MOOD_COLORS[j.mood - 1] : "var(--muted)"}"></i>${WD_SHORT[new Date(j.date + "T12:00:00").getDay()]} ${Number(j.date.slice(8))} ${j.mood ? MOODS[j.mood - 1] : ""}</button>`).join("")}</div>`
                : fiche(it),
            )
            .join("") || `<p class="empty">Les pages écrites s’afficheront ici.</p>`
        }</div>`,
    };
  }
  const d = N.jday;
  const pageD = coll("journal").filter((j) => j.date === d).sort((x, y) => y.createdAt - x.createdAt)[0];
  const logs = coll("dayLogs").filter((l) => l.date === d).sort((a, b) => a.createdAt - b.createdAt);
  const total = logs.reduce((s, l) => s + (l.minutes || 0), 0);
  const rest = logs.filter((l) => l.tag === "repos").reduce((s, l) => s + (l.minutes || 0), 0);
  // Ce qui a été coché ce jour-là : tâches, et éléments des listes (sauf ce qui est déjà noté comme activité).
  const listOf = new Map(coll("lists").map((l) => [l.id, l]));
  const logged = logs.map((l) => String(l.text || "").toLowerCase());
  const tickedT = coll("todos").filter((x) => x.done && x.doneAt === d).map((x) => ({ text: x.text, icon: "✅", where: "À faire" }));
  const tickedI = coll("listItems")
    .filter((i) => {
      const l = listOf.get(i.listId);
      if (!l) return false;
      const hit = (i.done && i.checkedAt === d) || (i.doneAt === d && isFinished(l, i.status));
      return hit && !logged.some((t) => t.includes(String(i.text || "").toLowerCase()));
    })
    .map((i) => ({ text: itemLabel(i.text), icon: listOf.get(i.listId).icon || "✅", where: listOf.get(i.listId).name }));
  const ticked = [...tickedT, ...tickedI];
  return {
    back: true,
    title: "Ma journée",
    script: "ce que j’ai fait",
    head: seg,
    body: `
      <div class="daynav"><button data-act="jday" data-id="-1" aria-label="Jour précédent">‹</button><span><b>${esc(fmtDay(d))}</b>${d !== today() ? `<button class="link" data-act="jday" data-id="0">aujourd’hui</button>` : ""}</span><button data-act="jday" data-id="1" aria-label="Jour suivant">›</button></div>
      <section class="jp-inday">
        <div class="jp-inday-h"><h2>📖 Ma page</h2><button class="link" data-act="jdate" data-id="${d}">voir la page ›</button></div>
        <div class="hj-moods jp-moods ${hasMemes() ? "memes" : ""}">${moodButtons(d, pageD)}</div>
        <button class="jd-text jp-text" data-act="journal-day" data-id="${d}">${pageD?.text?.trim() ? richHtml(pageD.text) : `<span class="jd-ph">${d === today() ? "Comment ça va aujourd’hui ?" : "Ce que je veux garder de ce jour…"} Touche ici pour écrire…</span>`}</button>
      </section>
      <section class="block c4">
        <h2>${total ? `${fmtMin(total)} notées` : "Rien de noté"}${rest ? ` <small>dont ${fmtMin(rest)} de repos ☁️</small>` : ""}</h2>
        <ul class="rows">${
          logs
            .map((l) => {
              const tg = tagOf(l.tag);
              return `<li class="row log" data-act="log" data-id="${l.id}" style="--c:${pop(tg.pop)}">${(l.tag === SCREEN_TAG.key || l.tag === "lecture") && logPoster(l.text) ? `<img class="seen-img" src="${logPoster(l.text)}" alt="" />` : `<span class="lt">${esc(tg.icon)}</span>`}<span class="grow">${esc(l.text || tg.label)}<small class="muted d-block">${esc(tg.label)}</small></span><span class="pill soft">${fmtMin(l.minutes || 0)}</span></li>`;
            })
            .join("") || `<li class="empty">Notez ce que vous avez fait, même les pauses : tout compte.</li>`
        }</ul>
      </section>
      ${ticked.length ? `<section class="block c3"><h2>Coché ${d === today() ? "aujourd’hui" : "ce jour-là"} <small>${ticked.length}</small></h2><ul class="rows">${ticked.map((x) => `<li class="row"><span class="lt">${esc(x.icon)}</span><span class="grow">${esc(x.text)}<small class="muted d-block">dans « ${esc(x.where)} »</small></span></li>`).join("")}</ul></section>` : ""}`,
    foot: `<button class="fab" data-act="newlog" data-id="${d}" aria-label="Noter une activité">+</button>`,
  };
}

// ---------- Projets & appart ----------
function viewProjects() {
  const seg = `<div class="seg"><button class="${N.ptab === "projets" ? "on" : ""}" data-act="ptab" data-id="projets">Projets</button><button class="${N.ptab === "appart" ? "on" : ""}" data-act="ptab" data-id="appart">Appart</button></div>`;
  if (N.ptab === "appart") {
    const t = today();
    const items = coll("maintenance")
      .map((m) => ({ m, due: m.next ?? (m.last ? addMonths(m.last, m.everyMonths || 1) : t) }))
      .sort((a, b) => a.due.localeCompare(b.due));
    return {
      back: true,
      title: "Appart",
      script: "entretien & garanties",
      head: seg,
      body: `<ul class="rows card">${
        items
          .map(
            ({ m, due }) =>
              `<li class="row"><span class="grow" data-act="maint" data-id="${m.id}">${esc(m.title)}<small class="d-block ${due < t ? "late" : "muted"}">tous les ${m.everyMonths || 1} mois · ${due <= t ? (m.last ? "à faire " + relDays(due) : "à faire") : "prochain " + relDays(due)}</small></span><button class="pill" data-act="maintdone" data-id="${m.id}">Fait ✓</button></li>`,
          )
          .join("") || `<li class="empty">Aucun entretien noté.</li>`
      }</ul>${appartExtras()}`,
      foot: `<button class="fab" data-act="newmaint" aria-label="Ajouter un entretien">+</button>`,
    };
  }
  const p = find("projects", N.project);
  if (p) return viewProject(p);
  const all = coll("projects");
  const kindOf = (pr) => (pr.kind === "piece" ? "Pièce" : pr.kind === "creatif" ? "Créatif" : "Projet");
  const ring = (pct) => `<svg class="pj-ring" viewBox="0 0 36 36" role="img" aria-label="${Math.round(pct * 100)} %"><circle cx="18" cy="18" r="14" fill="none" stroke="color-mix(in srgb, var(--ink) 10%, transparent)" stroke-width="4"></circle><circle cx="18" cy="18" r="14" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(pct * 88).toFixed(1)} 88" transform="rotate(-90 18 18)"></circle></svg>`;
  const card = (pr, big) => {
    const imgs = (pr.board ?? []).filter((b) => b.type === "image" && boardPic(b.src)).slice(0, 3);
    const steps = pr.steps ?? [];
    const done = steps.filter((x) => x.done).length;
    const sub = `${kindOf(pr)}${steps.length ? ` · ${done} / ${steps.length}` : ""}`;
    if (big)
      return `<button class="pj-big" data-act="project" data-id="${pr.id}" style="--c:${pop(pr.pop)}">
          <span class="pj-collage n${imgs.length}">${imgs.map((b) => `<img src="${boardPic(b.src)}" alt="" />`).join("") || `<em>✦</em>`}</span>
          <span class="pj-foot"><span><b>${esc(pr.name)}</b><small>${sub}${steps.length ? " étapes" : ""}</small></span>${steps.length ? ring(done / steps.length) : ""}</span>
        </button>`;
    return `<button class="pj-card" data-act="project" data-id="${pr.id}" style="--c:${pop(pr.pop)}"><span class="pj-img">${imgs[0] ? `<img src="${boardPic(imgs[0].src)}" alt="" />` : `<em>✦</em>`}</span><b>${esc(pr.name)}</b><small>${sub}</small></button>`;
  };
  const active = all.filter((x) => !x.archived).sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
  const archived = all.filter((x) => x.archived);
  return {
    back: true,
    title: "Projets",
    script: `${active.length} en cours`,
    head: seg,
    body: `${active.length ? card(active[0], true) : `<p class="empty">Aucun projet pour l’instant.</p>`}
      ${active.length > 1 ? `<div class="pj-grid">${active.slice(1).map((x) => card(x, false)).join("")}</div>` : ""}
      <button class="pj-new" data-act="newproject"><span>+</span>Nouveau projet</button>
      ${archived.length ? `<details class="basket"><summary>Projets terminés · ${archived.length}</summary><div class="pj-grid">${archived.map((x) => card(x, false)).join("")}</div></details>` : ""}`,
  };
}
// ---------- Moodboard : épingles Pinterest et photos ajoutées depuis le téléphone ----------
const PIN_FIND = /https?:\/\/(?:[a-z0-9-]+\.)*(?:pinterest\.[a-z]{2,3}(?:\.[a-z]{2})?|pin\.it)\/\S+/i;
const pinLink = (text) => String(text ?? "").match(PIN_FIND)?.[0] ?? null;
/** Image d'un élément du tableau : référence chiffrée, photo du téléphone (data URL), ou épingle en attente. */
const boardPic = (src) => (src?.startsWith("data:image/") ? src : image(src));
/** En haut à gauche du tableau de l'ordinateur (visible sans faire défiler), par-dessus le reste, un peu de travers. */
function boardSpot(p) {
  const items = p.board ?? [];
  return { x: 30 + Math.round(Math.random() * 360), y: 30 + Math.round(Math.random() * 160), z: (items.length ? Math.max(...items.map((b) => b.z ?? 0)) : 0) + 1, rot: Math.round(Math.random() * 6 - 3) };
}
function addToBoard(p, item) {
  vibrate();
  put("projects", { ...p, board: [...(p.board ?? []), { id: uid(), type: "image", w: 240, frame: "polaroid", ...boardSpot(p), ...item }] });
  document.querySelector(".collage")?.scrollIntoView({ behavior: "smooth", block: "start" });
  toast(item.src?.startsWith("pin:") ? "📌 Épingle ajoutée en haut du tableau : l’image arrive à la synchro de l’ordinateur" : "📷 Photo ajoutée en haut du tableau");
}
function pinSheet(p) {
  openSheet(
    "📌 Épingle Pinterest",
    `${fld("Lien de l’épingle", `<input name="url" type="url" inputmode="url" placeholder="https://pin.it/…" required autofocus />`)}
     <p class="fine">Dans Pinterest : Partager → Copier le lien, puis collez-le ici. L’image arrive à la synchro suivante, quand Bujo est ouvert sur l’ordinateur.</p>`,
    {
      submitLabel: "Ajouter",
      submit: (f) => {
        const l = pinLink(f.url);
        if (!l) return alert("Ce n’est pas un lien d’épingle Pinterest (pin.it/… ou pinterest.fr/pin/…)."), false;
        addToBoard(p, { h: 320, src: `pin:${l}` });
      },
    },
  );
}
/** Photo de la galerie ou de l'appareil photo, réduite (JPEG ~1000 px) avant d'être ajoutée. */
// ---------- Images du jour ----------
/** Adresse affichable d'une image : « data: » (pas encore reprise par l'ordinateur) ou « img:… » (paquet chiffré). */
const phUrl = (src) => (src?.startsWith("data:") ? src : image(src));
/** Une photo du téléphone → JPEG réduit (côté le plus long : max). */
async function fileToJpeg(file, max = 1280, q = 0.82) {
  const url = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => res("");
    r.readAsDataURL(file);
  });
  const img = await new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = url;
  });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext("2d");
  g.fillStyle = "#fffaf3";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}
/** Photos en cours de préparation, par jour : des cases qui scintillent en attendant. */
const PH_PENDING = new Map();
const phWait = (d) => Array.from({ length: PH_PENDING.get(d) || 0 }, () => `<span class="ph-wait" aria-label="Image en cours d’ajout"></span>`).join("");
async function addDayPhotos(files, day, { own = false } = {}) {
  const list = [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!list.length) return;
  const d = day == null ? today() : day;
  PH_PENDING.set(d, (PH_PENDING.get(d) || 0) + list.length);
  render();
  toast(`📷 Ajout de ${list.length} image${list.length > 1 ? "s" : ""}…`);
  let n = 0;
  for (const f of list) {
    try {
      // « Date de chaque photo » : celle du fichier (souvent le jour de la prise de vue), jamais dans le futur.
      const fd = own && f.lastModified ? isoOf(new Date(f.lastModified)) : d;
      put("photos", { id: uid(), date: fd > today() ? today() : fd, src: await fileToJpeg(f), createdAt: Date.now() });
      n++;
    } catch {
      // image illisible : ignorée
    }
    PH_PENDING.set(d, Math.max(0, (PH_PENDING.get(d) || 1) - 1));
    if (!PH_PENDING.get(d)) PH_PENDING.delete(d);
    render(); // tout de suite, même si un champ de texte est ouvert
  }
  vibrate();
  toast(n ? `✓ ${n} image${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""}` : "Cette image ne s’ouvre pas.");
}
const dayPhotos = (d) => coll("photos").filter((p) => p.date === d).sort((a, b) => a.createdAt - b.createdAt);
const allPhotos = () => [...coll("photos")].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
/** Une rangée d'images sous la page d'un jour, avec 📷 pour en ajouter. */
function photoStripHtml(d) {
  const list = dayPhotos(d);
  return `<div class="phs"><p class="phs-l">Mes images du jour${list.length ? ` · ${list.length}` : ""}</p><div class="phs-row">${list
    .map((p) => {
      const u = phUrl(p.src);
      return `<button type="button" class="phs-th ${Date.now() - (p.createdAt || 0) < 4000 ? "ph-fresh" : ""}" data-act="photo" data-id="${p.id}">${u ? `<img src="${u}" alt="${esc(p.caption ?? "")}" loading="lazy" />` : `<span>🖼️</span>`}${p.fav ? "<i>⭐</i>" : ""}</button>`;
    })
    .join("")}${phWait(d)}<label class="phs-add">📷<small>ajouter</small><input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${d}" hidden /></label></div></div>`;
}
/** Grille d'images (mois ou galerie), avec le jour sur chaque image. */
const photoCell = (p, cls = "") => {
  const u = phUrl(p.src);
  return `<button type="button" class="phc ${cls}" data-act="photo" data-id="${p.id}">${u ? `<img src="${u}" alt="${esc(p.caption ?? "")}" loading="lazy" />` : `<span>🖼️</span>`}${p.date ? `<i>${Number(p.date.slice(8))}</i>` : ""}${p.fav ? "<b>⭐</b>" : ""}</button>`;
};
/**
 * Toutes les images de l'appli : photos du jour, images des moodboards, images des listes.
 * Chacune avec un jour (celui de la photo, sinon celui où elle a été ajoutée ou cochée).
 */
function allImages() {
  const out = [];
  for (const p of coll("photos").filter((x) => !x.meme)) out.push({ k: "p" + p.id, src: "jour", url: phUrl(p.src), date: p.date || "", fav: !!p.fav, act: "photo", id: p.id, label: p.caption || "" });
  for (const pr of coll("projects").filter((x) => !x.archived)) {
    const d = isoOf(new Date(pr.updatedAt || pr.createdAt || Date.now()));
    for (const b of (pr.board ?? []).filter((x) => x.type === "image" && x.src)) out.push({ k: "b" + b.id, src: "mood", url: boardPic(b.src), date: d, act: "imgopen", id: "b:" + pr.id + ":" + b.id, label: pr.name });
  }
  const lists = new Map(coll("lists").map((l) => [l.id, l]));
  for (const it of coll("listItems").filter((x) => x.image && lists.has(x.listId))) {
    const l = lists.get(it.listId);
    const d = it.doneAt || it.checkedAt || isoOf(new Date(it.createdAt || Date.now()));
    out.push({ k: "l" + it.id, src: l.kind === "gallery" && !l.gift ? "affiche" : "liste", url: phUrl(it.image), date: d, act: "imgopen", id: "l:" + it.id, label: `${itemLabel(it.text)} · ${l.name}` });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
const IMG_FILTERS = [
  ["", "Tout"],
  ["jour", "📷 Du jour"],
  ["mood", "🎨 Moodboards"],
  ["liste", "📚 Listes"],
  ["affiche", "🎬 Affiches"],
  ["fav", "⭐ Favorites"],
];
// « Tout » (et les mosaïques des mois) : sans les affiches ni les images des projets, qui ont leur filtre.
const imgKeep = (f) => (x) => (f === "fav" ? x.fav : f ? x.src === f : x.src !== "affiche" && x.src !== "mood");
const imgCell = (x) => `<button type="button" class="phc" data-act="${x.act}" data-id="${esc(x.id)}">${x.url ? `<img src="${x.url}" alt="${esc(x.label)}" loading="lazy" />` : `<span class="ph-wait" style="width:100%;height:100%" aria-label="Image en cours de chargement"></span>`}${x.src === "mood" ? "<b>🎨</b>" : x.src !== "jour" ? "<b>📚</b>" : x.fav ? "<b>⭐</b>" : ""}</button>`;
const monthName = (mm) => {
  const n = MONTHS[Number(mm.slice(5)) - 1];
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} ${mm.slice(0, 4)}`;
};
function photosHtml() {
  const f = N.imsrc || "";
  const every = allImages();
  // « Tout » : sans les affiches des films et livres (trop nombreuses), qui ont leur filtre.
  const list = every.filter(imgKeep(f));
  const free = list.filter((x) => !x.date);
  const months = new Map();
  for (const x of list.filter((x) => x.date)) months.set(x.date.slice(0, 7), [...(months.get(x.date.slice(0, 7)) ?? []), x]);
  const chips = `<div class="ev-chips ph-filter">${IMG_FILTERS.map(([k, l]) => {
    const n = every.filter(imgKeep(k)).length;
    return n || !k ? `<button class="chip ${f === k ? "on" : ""}" data-act="imsrc" data-id="${k}">${l} · ${n}</button>` : "";
  }).join("")}</div>`;
  // Le dossier « Sans jour » : ouvert comme un mois.
  if (N.immonth === "free") {
    return `${chips}
      <div class="im-mhead"><button class="link" data-act="immonth" data-id="">‹ Tous les mois</button><b>📌 Sans jour</b></div>
      ${free.length ? `<div class="phg">${free.map(imgCell).join("")}</div>` : `<p class="empty">Aucune image sans jour.</p>`}
      <label class="ph-free-add" style="margin-top:14px">📌 Ajouter des images sans jour<input type="file" accept="image/*" multiple data-act="dayphotos" data-day="" hidden /></label>`;
  }
  const m = N.immonth && months.has(N.immonth) ? N.immonth : null;
  if (m) {
    const days = new Map();
    for (const x of months.get(m)) days.set(x.date, [...(days.get(x.date) ?? []), x]);
    const keys = [...months.keys()];
    const k = keys.indexOf(m);
    return `${chips}
      <div class="im-mhead"><button class="im-nav" data-act="immonth" data-id="${keys[k + 1] ?? ""}" ${keys[k + 1] ? "" : "disabled"} aria-label="Mois d’avant">‹</button><button class="link" data-act="immonth" data-id="">Tous les mois</button><b>${monthName(m)}</b><button class="im-nav" data-act="immonth" data-id="${keys[k - 1] ?? ""}" ${keys[k - 1] ? "" : "disabled"} aria-label="Mois d’après">›</button></div>
      ${[...days.entries()].map(([d, xs]) => `<section class="phm"><h3 style="text-transform:none">${esc(fmtDay(d))} <small>${xs.length}</small></h3><div class="phg">${xs.map(imgCell).join("")}</div></section>`).join("")}`;
  }
  const mosaic = (xs) => {
    const pick = [...xs.filter((x) => x.fav), ...xs.filter((x) => !x.fav)].slice(0, 5);
    return `<div class="im-mosaic n${pick.length}">${pick.map((x) => `<i>${x.url ? `<img src="${x.url}" alt="" loading="lazy" />` : ""}</i>`).join("")}</div>`;
  };
  return `${chips}
    <div class="ph-adds"><button class="ph-free-add" data-act="datedphotos">📅 Ajouter des photos d’un autre jour</button><label class="ph-free-add">📌 Sans jour<input type="file" accept="image/*" multiple data-act="dayphotos" data-day="" hidden /></label></div>
    ${free.length ? `<button class="im-month im-free" data-act="immonth" data-id="free"><span class="im-mt"><b>📌 Sans jour</b><small>${free.length} image${free.length > 1 ? "s" : ""} ›</small></span>${mosaic(free)}</button>` : ""}
    ${[...months.entries()].map(([mm, xs]) => `<button class="im-month" data-act="immonth" data-id="${mm}"><span class="im-mt"><b>${monthName(mm)}</b><small>${xs.length} image${xs.length > 1 ? "s" : ""} ›</small></span>${mosaic(xs)}</button>`).join("") || (free.length ? "" : `<p class="empty">Pas encore d’image. Ajoute-en avec 📷 sous ta page du jour.</p>`)}`;
}
/** Une image d'un moodboard ou d'une liste, en grand, avec un bouton pour y aller. */
function imgOpenSheet(id) {
  const [kind, a, b] = id.split(":");
  if (kind === "b") {
    const pr = find("projects", a);
    const it = pr?.board?.find((x) => x.id === b);
    if (!it) return;
    return openSheet(esc(pr.name), `<img class="im-big" src="${boardPic(it.src)}" alt="" /><p class="fine">🎨 Dans le moodboard du projet « ${esc(pr.name)} »</p><button type="button" class="btn wide" data-act2="imgo" data-id="p:${esc(pr.id)}">Ouvrir le projet ›</button>`);
  }
  const it = find("listItems", a);
  const l = it && find("lists", it.listId);
  if (!it || !l) return;
  return openSheet(esc(itemLabel(it.text)), `<img class="im-big" src="${phUrl(it.image)}" alt="" /><p class="fine">${esc(l.icon || "📚")} Dans la liste « ${esc(l.name)} »</p><button type="button" class="btn wide" data-act2="imgo" data-id="l:${esc(l.id)}">Ouvrir la liste ›</button>`);
}
/** Une image en grand : légende, favorite, souvenirs, date, voir la page, supprimer. */
/**
 * Ressortir une image de Bujo : dans l'appli Android, la fenêtre « Partager » (Galerie / Photos, WhatsApp, mail…) ;
 * ailleurs, le partage du navigateur, sinon un téléchargement.
 */
async function sharePhoto(src, name) {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    const dataUrl = c.toDataURL("image/jpeg", 0.92);
    const FS = plug("Filesystem"), SH = plug("Share");
    if (NATIVE && FS && SH) {
      const w = await FS.writeFile({ path: name, data: dataUrl.split(",")[1], directory: "CACHE" });
      await SH.share({ title: "Image Bujo", files: [w.uri], dialogTitle: "Enregistrer ou partager l’image" });
      return;
    }
    const bin = atob(dataUrl.split(",")[1]);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: "image/jpeg" });
    const file = new File([blob], name, { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [file] })) return void (await navigator.share({ files: [file], title: "Image Bujo" }));
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = name;
    a.click();
  } catch (e) {
    if (!/cancel|abort/i.test(String(e?.message || e))) toast("Impossible de partager cette image");
  }
}
function photoSheet(p) {
  if (!p) return;
  const u = phUrl(p.src);
  openSheet(
    "",
    `<div class="evf">
       <div class="ph-big">${u ? `<img src="${u}" alt="${esc(p.caption ?? "")}" />` : `<span>🖼️ L’image arrive…</span>`}</div>
       ${u ? `<button type="button" class="btn wide soft" data-act2="phshare" data-id="${p.id}">📤 Enregistrer / partager</button>` : ""}
       <input class="ev-title" name="caption" value="${esc(p.caption ?? "")}" placeholder="Une légende (facultatif)" aria-label="Légende" />
       <div class="ev-chips">
         <label class="evc"><input type="checkbox" name="fav" ${p.fav ? "checked" : ""} /><span>⭐ Favorite</span></label>
         <label class="evc"><input type="checkbox" name="gift" ${p.noGift ? "" : "checked"} /><span>🎁 Dans les souvenirs</span></label>
       </div>
       ${p.date ? `<div class="ui-stat"><div>${esc(fmtLong(p.date))}<small>le jour de l’image</small></div><button type="button" class="ui-big" data-act2="phpage" data-id="${p.date}" style="--c:var(--pop5)">📖 Voir la page</button></div>` : `<p class="fine">📌 Image sans jour</p>`}
       ${uiRows([uiRow("date", p.date ? "Changer le jour" : "La rattacher à un jour", `<input type="date" name="date" value="${esc(p.date)}" max="${today()}" aria-label="Jour de l’image" /><label class="evc"><input type="checkbox" name="noday" ${p.date ? "" : "checked"} /><span>📌 Sans jour</span></label>`)])}
     </div>`,
    {
      submitLabel: "Enregistrer",
      sync: (form) => uiSum(form, "date", form.noday.checked || !form.date.value ? "sans jour" : fmtLong(form.date.value).replace(/^\S+ /, "")),
      submit: (f) => put("photos", { ...p, caption: f.caption.trim() || undefined, fav: f.fav ? true : undefined, noGift: f.gift ? undefined : true, date: f.noday ? "" : f.date && f.date <= today() ? f.date : p.date }),
      del: () => remove("photos", p.id),
    },
  );
}
/** L'étagère des lectures de l'année : chaque livre lu monte, dans l'ordre où il a été fini. */
function shelfHtml(y) {
  const lists = new Set(coll("lists").filter((l) => l.source === "livre").map((l) => l.id));
  const books = coll("listItems")
    .filter((i) => lists.has(i.listId) && i.doneAt?.startsWith(y) && isFinished(find("lists", i.listId), i.status))
    .sort((a, b) => a.doneAt.localeCompare(b.doneAt));
  if (!books.length) return "";
  const h = (t) => 58 + ([...t].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % 38);
  return section(
    `📚 Mes lectures de ${y} <small>${books.length} livre${books.length > 1 ? "s" : ""}</small>`,
    `<div class="shelf">${books.map((b, i) => `<button class="book" data-act="gitembook" data-id="${b.id}" style="--c:var(--pop${(i % 6) + 1});--h:${h(b.text)}%;--i:${i}" title="${esc(b.text)}"><span>${esc(itemLabel(b.text))}</span></button>`).join("")}</div>`,
    "c4",
  );
}
/** Journal : afficher un autre jour (sa page, ses images). */
function openJDay(d) {
  N.jdate = d >= today() ? null : d;
  vibrate();
  render();
}
/** « Quoi de neuf » : les dernières nouveautés, une fois, avec de quoi les essayer. */
function newsHtml() {
  if (lsGet("bujo-poche-news") === NEWS_ID) return "";
  const item = (icon, txt, act, id = "") => `<button class="nw-item" data-act="${act}" ${id ? `data-id="${id}"` : ""}><span>${icon}</span><span>${txt}</span><span class="chev">›</span></button>`;
  return `<section class="nw"><div class="nw-head"><b>✨ Quoi de neuf</b><button class="link" data-act="newsok">OK, vu</button></div>
    ${item("🏠", "Un nouvel accueil : « ✎ Organiser » pour ranger ou cacher les parties", "homeorg")}
    ${item("🫧", "Le journal : touche une bulle pour aller à un autre jour", "more", "journal-page")}
    ${item("🎨", "Mon ambiance : une ambiance en un appui, trois curseurs, ou les couleurs d’une photo", "more", "look")}
    ${item("🔤", "23 nouvelles polices et des duos tout prêts (Apparence)", "more", "look")}
  </section>`;
}
/** Une version plus récente est en ligne : on recharge (pas pendant une saisie ni une fenêtre ouverte). */
async function checkUpdate() {
  if (!navigator.onLine) return;
  try {
    const txt = await (await fetch(`sw.js?v=${Date.now()}`, { cache: "no-store" })).text();
    const v = txt.match(/const CACHE = "([^"]+)"/)?.[1];
    if (!v || v === APP_VERSION) return;
    if (!$sheet.hidden || typingHere()) return;
    (await navigator.serviceWorker?.getRegistration?.())?.update?.().catch(() => {});
    toast("✨ Nouvelle version de Bujo : mise à jour…");
    setTimeout(() => location.reload(), 900);
  } catch {
    // pas de réseau : on réessaiera
  }
}
/** Souvenir surprise de l'accueil : une image (ou une page) d'un autre jour, à ouvrir comme un cadeau. */
function giftHtml() {
  const t = today();
  const photos = coll("photos").filter((p) => p.date && p.date < t && !p.noGift);
  const pages = coll("journal").filter((j) => j.date < t && j.text?.trim());
  if (!photos.length && !pages.length) return "";
  const yearAgo = `${Number(t.slice(0, 4)) - 1}${t.slice(4)}`;
  const seed = [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const pick = (days, k) => (days.includes(yearAgo) ? yearAgo : days.length ? days[(seed >>> k) % days.length] : null);
  // Onglet photo : une image d'un autre jour. Onglet page : une page du journal, avec la photo de ce jour au premier plan.
  const photoDays = [...new Set(photos.map((p) => p.date))].sort();
  const pd = pick(photoDays, 0);
  const dayPics = photos.filter((p) => p.date === pd);
  const pic = dayPics.length ? dayPics[(seed >>> 3) % dayPics.length] : null;
  const pageDays = [...new Set(pages.map((j) => j.date))].sort();
  const withPic = pageDays.filter((d) => photos.some((p) => p.date === d));
  const gd = pick(withPic.length ? withPic : pageDays, 2);
  const page = gd ? pages.find((j) => j.date === gd) : null;
  const pagePics = photos.filter((p) => p.date === gd);
  const pagePic = pagePics.length ? pagePics[(seed >>> 5) % pagePics.length] : null;
  const opened = lsGet("bujo-poche-gift") === t;
  const label = pd === yearAgo || gd === yearAgo ? "Il y a un an" : "Un souvenir";
  if (!opened) return `<button class="gift-box" data-act="opengift"><span class="gift-ic">🎁</span><span><b>${label}</b><small>Un souvenir t’attend · touche pour ouvrir</small></span></button>`;
  const tab = pic && page ? lsGet("bujo-poche-gifttab") || "photo" : pic ? "photo" : "page";
  const tabs = pic && page ? `<div class="gift-tabs"><button class="${tab === "photo" ? "on" : ""}" data-act="gifttab" data-id="photo">🖼 Photo</button><button class="${tab === "page" ? "on" : ""}" data-act="gifttab" data-id="page">📖 Page</button></div>` : "";
  const clean = (x) => x.replace(/<[^>]+>|[*#=_]/g, " ").replace(/\s+/g, " ").trim();
  if (tab === "photo" && pic) {
    const u = phUrl(pic.src);
    return `<div class="gift-wrap">${tabs}<button class="gift-open ${u ? "pic" : ""}" data-act="photo" data-id="${pic.id}" ${u ? `style="background-image:linear-gradient(180deg,transparent 40%,rgba(0,0,0,.6)),url(${u})"` : ""}>
      <span class="gift-lab">🎁 ${pd === yearAgo ? "Il y a un an" : "Un souvenir"}</span>
      <span class="gift-bot"><b>${esc(pic.caption || "")}</b><small>${esc(fmtLong(pd))}</small></span>
    </button></div>`;
  }
  const pu = pagePic ? phUrl(pagePic.src) : "";
  return `<div class="gift-wrap">${tabs}<button class="gift-page" data-act="phpage" data-id="${gd}">
      ${pu ? `<img class="gift-polaroid" src="${pu}" alt="" />` : ""}
      <span class="gift-lab">📖 ${gd === yearAgo ? "Il y a un an" : "Une page de ton journal"}</span>
      <span class="gift-txt">${esc(clean(page.text).slice(0, 180))}</span>
      <small>${esc(fmtLong(gd))} · lire la page ›</small>
    </button></div>`;
}
async function photoToBoard(p, file) {
  // Lu en data URL (la page n'autorise que « data: » pour les images).
  const url = await new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => res("");
    r.readAsDataURL(file);
  });
  try {
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext("2d");
    g.fillStyle = "#fffaf3";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    addToBoard(p, { h: Math.round((240 * c.height) / c.width), src: c.toDataURL("image/jpeg", 0.8) });
  } catch {
    alert("Cette image ne s’ouvre pas.");
  }
}
/** Petit message en bas de l'écran. */
function toast(msg) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 3200);
}
function viewProject(p) {
  // Les derniers ajouts d'abord (épingles en attente, photos du téléphone, puis le reste du plus récent au plus ancien).
  const fresh = (b) => (b.src?.startsWith("pin:") || b.src?.startsWith("data:") ? 1 : 0);
  const board = [...(p.board ?? [])].sort((a, b) => fresh(b) - fresh(a) || (b.z ?? 0) - (a.z ?? 0));
  const steps = p.steps ?? [];
  const done = steps.filter((x) => x.done).length;
  const imgs = board.filter((b) => b.type === "image" && boardPic(b.src)).slice(0, 3);
  const view = N.pview || (board.length ? "tableau" : "etapes");
  const kind = p.kind === "piece" ? "Pièce" : p.kind === "creatif" ? "Projet créatif" : "Projet";
  const hero = `<section class="pj-hero" style="--c:${pop(p.pop)}">
      ${imgs.map((b, i) => `<img class="pj-h${i}" src="${boardPic(b.src)}" alt="" />`).join("")}
      <button class="sh-back" data-act="back" aria-label="Retour">${svgI('<path d="M15 5l-7 7 7 7"/>', 22)}</button>
      <div class="sh-hero-txt"><span class="sh-badge">${kind}${steps.length ? ` · ${done} / ${steps.length} étapes` : ""}</span><h1>${esc(p.name)}</h1></div>
    </section>`;
  const chips = `<div class="pj-chips">
      <button class="sa on" data-act="addpin">📌 Épingle</button>
      <label class="sa">📷 Photo<input type="file" accept="image/*" data-act="addphoto" hidden /></label>
      <button class="sa" data-act="boardnote">📝 Note</button>
      <button class="sa" data-act="editproject">Modifier</button>
    </div>`;
  const tabs = `<div class="seg-s">${[
    ["tableau", `Tableau${board.length ? ` · ${board.length}` : ""}`],
    ["etapes", `Étapes${steps.length ? ` · ${done}/${steps.length}` : ""}`],
    ["notes", "Notes"],
  ]
    .map(([k, l]) => `<button class="${view === k ? "on" : ""}" data-act="pview" data-id="${k}">${l}</button>`)
    .join("")}</div>`;
  const collage = board.length
    ? `<section class="collage">${board
        .map((b, i) =>
          b.type === "image"
            ? b.src?.startsWith("pin:")
              ? `<figure class="pin-wait" style="--r:${b.rot ?? 0}deg"><span>📌</span><small>Épingle en attente de l’ordinateur</small></figure>`
              : `<figure style="--r:${b.rot ?? (i % 2 ? 2 : -2)}deg">${boardPic(b.src) ? `<img src="${boardPic(b.src)}" alt="" loading="lazy" />` : `<span class="ph"></span>`}</figure>`
            : b.type === "sticker"
              ? `<figure class="sticker" style="--r:${b.rot ?? 0}deg">${
                  b.sticker?.startsWith("emoji:")
                    ? `<span class="st-emoji">${esc(b.sticker.slice(6))}</span>`
                    : (stickerSvg(b.sticker, b.color || "#ee7a5a", b.color2 || "#f3cf6e") ?? "").replace(/id="(\w+)"/g, `id="$1-${b.id}"`).replace(/url\(#(\w+)\)/g, `url(#$1-${b.id})`)
                }</figure>`
              : `<figure class="note sh-${esc(b.shape ?? "postit")}" style="--r:${b.rot ?? 0}deg;--c:${pop(b.pop ?? 3)};${b.font ? `font-family:'${esc(b.font)}',var(--serif);` : ""}">${esc(b.text)}</figure>`,
        )
        .join("")}</section>`
    : `<p class="muted center">Le tableau est vide : ajoutez une épingle, une photo ou une note.</p>`;
  const stepsHtml = `<ul class="rows card">${steps.map((x) => `<li class="row ${x.done ? "done" : ""}">${tick(x.done, "step", x.id)}<span class="grow" data-act="step" data-id="${x.id}">${esc(x.text)}</span><button class="x" data-act="delstep" data-id="${x.id}" aria-label="Retirer">✕</button></li>`).join("") || `<li class="empty">Pas encore d’étapes</li>`}</ul>
    ${addForm("addstep", "Ajouter une étape…", "step-add")}`;
  const notes = `<textarea class="notes" data-k="pnotes" data-act="pnotes" rows="10" placeholder="Idées, mesures, liens…">${esc(p.notes ?? "")}</textarea>`;
  return { hero, cls: "sh-page", body: chips + tabs + (view === "tableau" ? collage : view === "etapes" ? stepsHtml : notes) };
}

// ---------- Écrans : favori, j'aime / pas aimé, plus tard, abandonner ----------
const itemOfTitle = (t) => coll("listItems").find((i) => i.bingers === t.id);
/** Boutons d'avis et de suivi (attr : data-act sur la page, data-act2 dans une fenêtre). */
function showActs(t, attr = "data-act") {
  const it = itemOfTitle(t);
  const r = it?.reaction;
  const b = (k, label, on, cls = "") => `<button type="button" class="sa ${on ? "on" : ""} ${cls}" ${attr}="showact" data-id="${k}" data-t="${t.id}">${label}</button>`;
  const stopped = t.status === "stopped";
  return `<div class="sh-acts">${b("fav", "★ Favori", !!t.favorite || r === "fav")}${b("like", "♥ J’aime", r === "like" || r === "fav")}${b("dislike", "👎 Pas aimé", r === "dislike")}${
    t.kind === "show" ? b("later", "🕒 Plus tard", t.status === "watch_later") + b("stop", stopped ? "▶ Reprendre" : "✋ Abandonner", stopped, stopped ? "" : "warn") : ""
  }</div>`;
}
function showAct(t, k) {
  if (!t) return;
  const it = itemOfTitle(t);
  const q = (a) => put("screenActions", { id: uid(), title: t.id, ...a });
  vibrate();
  if (k === "fav") {
    const on = !(t.favorite || it?.reaction === "fav");
    q({ action: "favorite", value: on });
    patch("screen", t.id, { favorite: on || undefined });
    if (it) patch("listItems", it.id, { reaction: on ? "fav" : "like" });
  } else if (k === "like" || k === "dislike") {
    if (!it) return toast("Pas encore de carte dans vos listes pour ce titre : réessayez après la synchro de l’ordinateur.");
    const cur = it.reaction === "fav" ? "like" : it.reaction;
    const next = cur === k ? undefined : k;
    if (it.reaction === "fav" || t.favorite) (q({ action: "favorite", value: false }), patch("screen", t.id, { favorite: undefined }));
    patch("listItems", it.id, { reaction: next });
  } else if (k === "later") {
    const on = t.status !== "watch_later";
    q({ action: "for_later", value: on });
    patch("screen", t.id, { status: on ? "watch_later" : t.next ? "watch_next" : t.furthest ? "caught_up" : "not_started" });
    toast(on ? "🕒 Rangée dans « Pour plus tard »" : "▶ De retour dans vos séries");
  } else if (k === "stop") {
    const on = t.status !== "stopped";
    if (on && !confirm(`Abandonner « ${t.title} » ?`)) return;
    q({ action: "stop", value: on });
    patch("screen", t.id, { status: on ? "stopped" : t.next ? "watch_next" : t.furthest ? "caught_up" : "not_started" });
    toast(on ? "✋ Série abandonnée (rangée dans « Abandonnées »)" : "▶ Série reprise");
  }
}

// ---------- Projets : créer, modifier, archiver, supprimer ; note sur le tableau ----------
const PROJECT_KINDS = [
  ["piece", "🛋️ Pièce de chez moi"],
  ["creatif", "🎨 Projet créatif"],
  ["autre", "✦ Autre projet"],
];
function projectSheet(p) {
  const isNew = !p;
  p = p ?? { id: uid(), name: "", kind: N.ptab === "appart" ? "piece" : "creatif", pop: 1 + Math.floor(Math.random() * 6), steps: [], notes: "", board: [] };
  openSheet(
    isNew ? "Nouveau projet" : "Modifier le projet",
    `${fld("Nom", `<input name="name" value="${esc(p.name)}" required ${isNew ? "autofocus" : ""} placeholder="ex. Coin lecture, pull en laine…" />`)}
     ${fld("Type", radios("kind", PROJECT_KINDS, p.kind ?? "autre"))}
     ${fld("Couleur", popRadios(p.pop ?? 1))}
     ${isNew ? "" : `<label class="nowork"><input type="checkbox" name="archived" ${p.archived ? "checked" : ""} /> Projet terminé (rangé à part)</label>`}`,
    {
      submitLabel: isNew ? "Créer" : "Enregistrer",
      submit: (f) => {
        put("projects", { ...p, name: f.name.trim(), kind: f.kind || p.kind, pop: Number(f.pop) || p.pop, archived: f.archived ? true : undefined });
        if (isNew) go({ project: p.id });
      },
      del: isNew
        ? null
        : () => {
            remove("projects", p.id);
            go({ project: null }, { replace: true });
          },
    },
  );
}
function noteSheet(p) {
  openSheet("📝 Note sur le tableau", `${fld("Texte", `<textarea name="text" rows="4" required autofocus placeholder="Une idée, une couleur, une mesure…"></textarea>`)}${fld("Couleur", popRadios(3))}`, {
    submitLabel: "Ajouter",
    submit: (f) => {
      if (!f.text.trim()) return false;
      vibrate();
      put("projects", { ...p, board: [...(p.board ?? []), { id: uid(), type: "note", text: f.text.trim(), pop: Number(f.pop) || 3, shape: "postit", w: 200, h: 160, ...boardSpot(p) }] });
      toast("📝 Note ajoutée en haut du tableau");
    },
  });
}

// ---------- Listes et groupes : créer, modifier, supprimer ----------
const SOURCES = [
  ["", "Sans recherche"],
  ["film", "🎬 Films"],
  ["serie", "📺 Séries"],
  ["livre", "📚 Livres"],
  ["musique", "🎵 Musique"],
  ["video", "▶ Vidéos & replays"],
];
function listSheet(l) {
  const isNew = !l;
  const groups = [...coll("listGroups")].sort(byOrder);
  l = l ?? { id: uid(), name: "", icon: "📝", kind: "check", groupId: groups[0]?.id ?? "", order: Date.now() };
  const n = coll("listItems").filter((i) => i.listId === l.id).length;
  openSheet(
    isNew ? "Nouvelle liste" : "Modifier la liste",
    `<div class="two icon-name">${fld("Icône", `<input name="icon" value="${esc(l.icon)}" maxlength="8" />`)}${fld("Nom", `<input name="name" value="${esc(l.name)}" required ${isNew ? "autofocus" : ""} placeholder="ex. Courses, Cadeaux…" />`)}</div>
     ${fld("Format", radios("kind", [["check", "☑ À cocher"], ["gallery", "🖼 Galerie (statuts, avis)"]], l.kind))}
     ${fld("Type de galerie", `<select name="source">${SOURCES.map(([v, t]) => `<option value="${v}" ${(l.source ?? "") === v ? "selected" : ""}>${t}</option>`).join("")}</select>`)}
     ${fld("Groupe", `<select name="groupId">${groups.map((g) => `<option value="${g.id}" ${l.groupId === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}<option value="@new" ${groups.length ? "" : "selected"}>+ Nouveau groupe…</option></select>`)}
     ${fld("Nom du nouveau groupe", `<input name="newgroup" placeholder="seulement si « Nouveau groupe »" />`)}
     ${!isNew && n ? `<p class="fine">Supprimer la liste retire aussi ses ${n} élément${n > 1 ? "s" : ""}.</p>` : ""}`,
    {
      submitLabel: isNew ? "Créer" : "Enregistrer",
      submit: (f) => {
        let gid = f.groupId;
        if (gid === "@new" || !gid) {
          const g = { id: uid(), name: f.newgroup.trim() || "Mes listes", pop: 1 + Math.floor(Math.random() * 6), order: Date.now() };
          put("listGroups", g);
          gid = g.id;
        }
        put("lists", { ...l, name: f.name.trim(), icon: f.icon.trim() || "📝", kind: f.kind || "check", source: f.kind === "gallery" ? f.source || undefined : undefined, groupId: gid });
        if (isNew) go({ list: l.id });
      },
      del: isNew
        ? null
        : () => {
            const ids = coll("listItems").filter((i) => i.listId === l.id).map((i) => i.id);
            if (ids.length) remove("listItems", ids);
            remove("lists", l.id);
            go({ list: null, editing: false }, { replace: true });
          },
    },
  );
}
function groupSheet(g) {
  const used = coll("lists").filter((l) => l.groupId === g.id).length;
  openSheet(
    "Groupe de listes",
    `${fld("Nom", `<input name="name" value="${esc(g.name)}" required />`)}${fld("Couleur", popRadios(g.pop ?? 1))}${used ? `<p class="fine">Pour supprimer ce groupe, déplacez ou supprimez d’abord ses ${used} liste${used > 1 ? "s" : ""}.</p>` : ""}`,
    {
      submit: (f) => put("listGroups", { ...g, name: f.name.trim(), pop: Number(f.pop) || g.pop }),
      del: used ? null : () => remove("listGroups", g.id),
    },
  );
}

// ---------- Appart : idées d'entretien et garanties ----------
const warrantyEnd = (w) => (w.bought ? addMonths(w.bought, Math.round((Number(w.years) || 0) * 12)) : null);
function warrantySheet(w) {
  const isNew = !w;
  w = w ?? { id: uid(), item: "", years: 2 };
  openSheet(
    isNew ? "Nouvelle garantie" : "Garantie",
    `${fld("Appareil / objet", `<input name="item" value="${esc(w.item)}" required ${isNew ? "autofocus" : ""} placeholder="ex. Lave-linge" />`)}
     <div class="two">${fld("Date d’achat", `<input type="date" name="bought" value="${esc(w.bought ?? "")}" />`)}${fld("Garantie (années)", `<input type="number" name="years" inputmode="decimal" min="0" step="0.5" value="${esc(w.years ?? 2)}" />`)}</div>
     <div class="two">${fld("Magasin", `<input name="shop" value="${esc(w.shop ?? "")}" />`)}${fld("Prix (€)", `<input type="number" name="price" inputmode="decimal" step="0.01" value="${esc(w.price ?? "")}" />`)}</div>
     ${fld("Notes", `<textarea name="note" rows="2">${esc(w.note ?? "")}</textarea>`)}
     ${w.files?.length ? `<p class="fine">📎 ${w.files.length} fichier${w.files.length > 1 ? "s" : ""} (facture, notice) : sur l’ordinateur.</p>` : ""}`,
    {
      submit: (f) =>
        put("warranties", { ...w, item: f.item.trim(), bought: f.bought || undefined, years: Number(f.years) || 0, shop: f.shop.trim() || undefined, price: f.price === "" ? undefined : Number(String(f.price).replace(",", ".")), note: f.note.trim() || undefined }),
      del: isNew ? null : () => remove("warranties", w.id),
    },
  );
}
function appartExtras() {
  const t = today();
  const used = new Set(coll("maintenance").map((m) => fold(m.title)));
  const ideas = (S.data?.prefs?.appartIdeas ?? []).filter((i) => !used.has(fold(i.title)));
  const ws = [...coll("warranties")].sort((a, b) => (warrantyEnd(a) ?? "9").localeCompare(warrantyEnd(b) ?? "9"));
  return `${ideas.length ? section("Idées d’entretien", `<div class="chips">${ideas.map((i) => `<button class="chip idea-add" data-act="idea" data-id="${esc(i.title)}" data-n="${i.months}">+ ${esc(i.title)}</button>`).join("")}</div>`, "c2") : ""}
    ${section(
      `Garanties <small>${ws.length || ""}</small>`,
      `<ul class="rows">${
        ws
          .map((w) => {
            const end = warrantyEnd(w);
            return `<li class="row" data-act="warranty" data-id="${w.id}"><span class="grow">${esc(w.item)}<small class="d-block ${end && end < t ? "late" : "muted"}">${end ? (end < t ? `garantie finie ${relDays(end)}` : `garantie jusqu’au ${dateOf(end).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}`) : "date d’achat à préciser"}${w.shop ? ` · ${esc(w.shop)}` : ""}</small></span><span class="chev">›</span></li>`;
          })
          .join("") || `<li class="empty">Aucune garantie notée.</li>`
      }</ul><button class="btn wide" data-act="newwarranty">+ Garantie</button>`,
      "c3",
    )}`;
}

// ---------- Aujourd'hui j'ai vu / lu ----------
// ---------- Appli Android (coque) : rappels programmés sur le téléphone, partage vers Bujo ----------
// Dans l'appli Android, le téléphone programme lui-même ses rappels (sans service extérieur).
const LN_KEY = "bujo-poche-ln";
const numId = (s) => {
  let h = 7;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 2000000000 || 1;
};
let lnBusy = false;
/** Le rappel du soir (réglage de ce téléphone) : « Ta journée en une phrase ? », sauf les soirs où la page est déjà écrite. */
const soirPref = () => ({ on: LOOK.soir?.on !== false, at: LOOK.soir?.at || "21:30" });
function soirReminders() {
  const p = soirPref();
  if (!p.on) return [];
  const t = today();
  return Array.from({ length: 7 }, (_, i) => addDays(t, i))
    .filter((d) => !coll("journal").some((j) => j.date === d && j.text?.trim()))
    .map((d) => {
      const n = coll("photos").filter((x) => x.date === d && !x.meme).length;
      return {
        id: `soir:${d}`,
        at: new Date(`${d}T${p.at}:00`).getTime(),
        title: "Ta journée en une phrase ?",
        body: d === t && n ? (n === 1 ? "Ta photo d’aujourd’hui t’attend." : `Tes ${n} photos d’aujourd’hui t’attendent.`) : "Une ligne suffit, ou une photo.",
        extra: { go: "soir" },
      };
    });
}
/** Le soir : les photos du jour déjà là, une phrase, et c'est gardé. */
function soirSheet() {
  const t = today();
  const mine = coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0];
  const ps = dayPhotos(t);
  openSheet(
    "Ta journée en une phrase",
    `${ps.length ? `<div class="soir-pics">${ps.slice(0, 4).map((p) => { const u = phUrl(p.src); return u ? `<img src="${u}" alt="" />` : ""; }).join("")}</div>` : `<label class="soir-add">📷 Ajouter les photos du jour<input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${t}" hidden /></label>`}
     <p class="jp-date">${esc(calLabel(t))}</p>
     <div class="hj-moods jp-moods ${hasMemes() ? "memes" : ""}">${moodButtons(t, mine)}</div>
     <textarea name="phrase" rows="3" class="soir-text" placeholder="Une ligne sur ta journée…" autofocus>${esc(mine?.text ?? "")}</textarea>
     <button type="button" class="link" data-act2="soirplus">Écrire plus ›</button>`,
    {
      submitLabel: "Garder ma journée",
      submit: (f) => {
        const txt = (f.phrase || "").trim();
        if (!txt) return false;
        const cur = coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0];
        if (cur) patch("journal", cur.id, { text: txt });
        else put("journal", { id: uid(), date: t, text: txt, createdAt: Date.now() });
        vibrate();
        toast("✓ Ta journée est gardée");
      },
    },
  );
}
function soirSettingsSheet() {
  const p = soirPref();
  openSheet(
    "Rappel du soir",
    `<p class="fine">Chaque soir, une notification : « Ta journée en une phrase ? ». Pas les soirs où ta page est déjà écrite.</p>
     <label class="evc"><input type="checkbox" name="on" ${p.on ? "checked" : ""} /><span>🌙 Recevoir le rappel du soir</span></label>
     ${fld("À quelle heure", `<input type="time" name="at" value="${p.at}" />`)}`,
    {
      submit: (f) => {
        LOOK.soir = { on: !!f.on, at: f.at || "21:30" };
        lsSet(LOOK_KEY, LOOK);
        void nativeReminders(true);
        toast(f.on ? `🌙 Rappel du soir à ${(f.at || "21:30").replace(":", " h ")}` : "Rappel du soir arrêté");
      },
    },
  );
}
async function nativeReminders(force = false) {
  const LN = plug("LocalNotifications");
  // Les tâches sont recalculées ici : une tâche ajoutée sur le téléphone a son rappel, même ordinateur éteint.
  const ta = S.data?.prefs?.tasksAt;
  const mine = ta === null ? [] : taskReminders(coll("todos"), today(), { morning: ta || "09:00" });
  const list = [...(S.data?.prefs?.reminders ?? []).filter((r) => !/^taches?:/.test(r.id)), ...mine, ...soirReminders()]
    .filter((r) => r.at > Date.now() + 30_000)
    .sort((a, b) => a.at - b.at)
    .slice(0, 120);
  if (!LN || lnBusy) return;
  const key = JSON.stringify(list.map((r) => [r.id, r.at, r.title, r.body]));
  if (!force && lsGet(LN_KEY) === key) return;
  lnBusy = true;
  try {
    const perm = await LN.checkPermissions();
    if (perm.display !== "granted") {
      if (!force && lsGet(LN_KEY + "-asked")) return;
      lsSet(LN_KEY + "-asked", 1);
      if ((await LN.requestPermissions()).display !== "granted") return;
    }
    const pending = await LN.getPending();
    if (pending.notifications?.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    if (list.length)
      await LN.schedule({
        notifications: list.map((r) => ({ id: numId(r.id), title: r.title, body: r.body, schedule: { at: new Date(r.at), allowWhileIdle: true }, smallIcon: "ic_stat_bujo", iconColor: "#C2305A", ...(r.extra ? { extra: r.extra } : {}) })),
      });
    lsSet(LN_KEY, key);
  } catch (e) {
    console.error(e);
  } finally {
    lnBusy = false;
  }
}

// Partager vers Bujo (YouTube, Twitch, liens, textes) depuis n'importe quelle appli.
let shared = null;
const LINK = /https?:\/\/\S+/i;
/** Date lue dans le nom d'une photo (IMG_20240512_…, PXL_20240512…, 2024-05-12…), sinon rien. */
function dateInName(name) {
  const m = /(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])/.exec(name || "");
  const d = m ? `${m[1]}-${m[2]}-${m[3]}` : "";
  return d && d <= today() ? d : "";
}
/** Photos partagées depuis la galerie : on demande le jour, puis elles vont dans « Mes images ». */
async function sharedPhotos(imgs) {
  const FS = plug("Filesystem");
  if (!FS) return toast("Installe la dernière version de l’appli Bujo pour partager des photos.");
  const files = [];
  for (const f of imgs) {
    try {
      const { data } = await FS.readFile({ path: f.uri });
      const bin = atob(data);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const dn = dateInName(f.name);
      const file = new File([u8], f.name || "photo.jpg", { type: f.mimeType, lastModified: dn ? new Date(`${dn}T12:00:00`).getTime() : Date.now() });
      file.__dn = dn;
      files.push({ file, url: `data:${f.mimeType};base64,${data}` });
    } catch (e) {
      console.error(e);
    }
  }
  if (!files.length) return toast("Ces photos ne s’ouvrent pas.");
  const t = today();
  const named = files.filter((x) => x.file.__dn);
  const opts = [
    ...(named.length ? [["own", named.length === files.length && new Set(named.map((x) => x.file.__dn)).size === 1 ? `📷 Le jour de la photo (${fmtLong(named[0].file.__dn).replace(/^\S+ /, "")}${named[0].file.__dn.slice(0, 4) !== t.slice(0, 4) ? " " + named[0].file.__dn.slice(0, 4) : ""})` : "📷 Le jour de chaque photo"]] : []),
    [t, "Aujourd’hui"],
    [addDays(t, -1), "Hier"],
    ["pick", "📅 Un autre jour"],
    ["free", "📌 Sans jour"],
  ];
  openSheet(
    `📷 ${files.length} photo${files.length > 1 ? "s" : ""} partagée${files.length > 1 ? "s" : ""}`,
    `<div class="sh-pics">${files.slice(0, 8).map((x) => `<img src="${x.url}" alt="" />`).join("")}${files.length > 8 ? `<span>+${files.length - 8}</span>` : ""}</div>
     ${fld("Le jour", radios("when", opts, opts[0][0]))}
     ${uiRows([uiRow("day", "Autre jour", `<input type="date" name="day" value="${addDays(t, -2)}" max="${t}" aria-label="Jour des photos" />`)])}
     <p class="fine">Elles vont dans « Mes images »${named.length && named.length < files.length ? " ; celles sans date connue prennent la date d’aujourd’hui" : ""}.</p>`,
    {
      submitLabel: "Ajouter",
      sync: (form) => {
        uiSum(form, "day", calLabel(form.day.value || today()).replace(/^\S+ /, ""));
        // Toucher la date choisit « Un autre jour ».
        if (form.__wired) return;
        form.__wired = true;
        form.day?.addEventListener("input", () => {
          const r = form.querySelector('input[name="when"][value="pick"]');
          if (r) r.checked = true;
        });
      },
      submit: (f) => {
        const list = files.map((x) => x.file);
        if (f.when === "own") return void addDayPhotos(list, t, { own: true });
        if (f.when === "free") return void addDayPhotos(list, "");
        const d = f.when === "pick" ? (f.day && f.day <= t ? f.day : t) : f.when;
        void addDayPhotos(list, d);
      },
    },
  );
}
function sharedSheet() {
  if (!shared || !S.data) return;
  const s = shared;
  shared = null;
  const text = (s.texts ?? []).join(" ").trim();
  const url = (text.match(LINK) ?? [""])[0].replace(/[).,]+$/, "");
  const video = url && VIDEO_LINK.test(url);
  const vList = coll("lists").find((l) => l.kind === "gallery" && l.source === "video");
  const imgs = (s.files ?? []).filter((f) => (f.mimeType || "").startsWith("image/") && f.uri);
  if (imgs.length) return void sharedPhotos(imgs);
  const mus = (text.match(MUSIC_LINK) ?? [""])[0].replace(/[).,]+$/, "");
  if (mus) return songSheet(today(), mus);
  if (!text) return toast("Seuls les liens et les textes peuvent être partagés vers Bujo pour l’instant.");
  if (video && vList) {
    const t = today();
    openSheet(
      "▶️ Vidéo partagée",
      `<p class="muted small">${esc(s.title || url)}</p>
       ${fld("Je l’ai", radios("what", [["seen", "✓ Vue"], ["later", "⏳ À regarder plus tard"]], "seen"))}
       ${fld("Vue", radios("day", [[t, "Aujourd’hui"], [addDays(t, -1), "Hier"], [addDays(t, -2), "Avant-hier"]], t))}
       ${fld("Durée (min, si tu la connais)", `<input name="min" type="number" inputmode="numeric" min="1" max="600" placeholder="trouvée par l’ordinateur" />`)}
       <p class="fine">Elle va dans « ${esc(vList.name)} ». Bujo sur l’ordinateur retrouve son titre et sa durée ; vue, elle compte dans le temps de la journée.</p>`,
      {
        submitLabel: "Ajouter",
        submit: (f) => {
          const seen = f.what !== "later";
          const d = f.day && f.day <= t ? f.day : t;
          const minutes = Number(f.min) || undefined;
          const same = coll("listItems").find((i) => i.listId === vList.id && (i.text === url || i.link === url));
          const p = seen ? { status: finalOf(vList), doneAt: d, ...(minutes ? { minutes } : {}) } : { status: statusesOf(vList)[0] };
          if (same) patch("listItems", same.id, p);
          else put("listItems", { id: uid(), listId: vList.id, text: url, order: Date.now(), ...p, ...(seen ? { prevStatus: "+" } : {}) });
          vibrate();
          toast(seen ? "▶️ Vidéo vue ajoutée : l’ordinateur trouvera son titre et sa durée" : "⏳ Vidéo à regarder ajoutée");
        },
      },
    );
    return;
  }
  // Autre lien ou texte : dans une liste au choix.
  const lists = [...coll("lists")].filter((l) => !isGiftList(l)).sort(byOrder);
  if (!lists.length) return toast("Aucune liste pour l’instant.");
  openSheet(
    "📥 Partagé vers Bujo",
    `${fld("Texte", `<textarea name="text" rows="3">${esc(s.title && url ? `${s.title} ${url}` : text)}</textarea>`)}
     ${fld("Dans", radios("list", lists.map((l) => [l.id, `${esc(l.icon)} ${esc(l.name)}`]), lists[0].id))}`,
    {
      submitLabel: "Ajouter",
      submit: (f) => {
        const l = find("lists", f.list);
        const t2 = (f.text || "").trim();
        if (!l || !t2) return false;
        put("listItems", l.kind === "gallery" ? { id: uid(), listId: l.id, text: t2, status: statusesOf(l)[0], ...(url ? { link: url } : {}), order: Date.now() } : { id: uid(), listId: l.id, text: t2, done: false, order: Date.now() });
        vibrate();
        toast(`✓ Ajouté à ${l.name}`);
      },
    },
  );
}
// Toucher le rappel du soir ouvre « Ta journée en une phrase ».
let soirPending = false;
function openSoir() {
  if (!S.data) return void (soirPending = true);
  soirPending = false;
  soirSheet();
}
if (NATIVE) {
  try {
    plug("LocalNotifications")?.addListener("localNotificationActionPerformed", (e) => {
      if (e?.notification?.extra?.go === "soir") openSoir();
    });
  } catch (e) {
    console.error(e);
  }
  try {
    plug("CapacitorShareTarget")?.addListener("shareReceived", (ev) => {
      shared = ev;
      sharedSheet();
    });
  } catch (e) {
    console.error(e);
  }
}

// ---------- Mon cycle (même calcul que sur l'ordinateur ; durées réglées sur l'ordinateur) ----------
const myCycle = () => computeCycle(coll("dayMarks"), S.data?.prefs?.cycle, today());
const fmtLong = (d) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
function cycleLine() {
  const c = myCycle();
  if (c.now) return `règles en cours · jour ${c.day}`;
  if (!c.next) return "noter mes règles";
  if (c.late) return `en retard de ${c.late} jour${c.late > 1 ? "s" : ""}`;
  const n = Math.round((new Date(c.next + "T12:00:00") - new Date(today() + "T12:00:00")) / 864e5);
  return `règles dans ${n} jour${n > 1 ? "s" : ""} · jour ${c.day} du cycle`;
}
function cycleSheet() {
  const c = myCycle();
  const t = today();
  const len = c.cycleLen || CYCLE_DEFAULT.length;
  const day = c.day || 0;
  const R = 42;
  const C = 2 * Math.PI * R;
  const done = Math.min(1, day / len) * C;
  const predFrom = Math.max(0, (len - (c.periodLen || 5)) / len) * C;
  const centre = c.now
    ? `<small>règles</small><b>jour ${c.day}</b>`
    : c.next
      ? `<small>jour</small><b>${day || "–"}</b><em>${c.late ? `en retard de ${c.late} j` : (() => {
          const n = Math.round((dateOf(c.next) - dateOf(t)) / 864e5);
          return n <= 0 ? "règles prévues aujourd’hui" : `règles dans ${n} jour${n > 1 ? "s" : ""}`;
        })()}</em>`
      : `<small>Mon cycle</small><em>note tes dernières règles</em>`;
  const recent = [...c.periods].reverse().slice(0, 4);
  openSheet(
    "Mon cycle",
    `<div class="evf">
       <div class="ui-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${R}" class="rg-bg"/>${c.next || c.now ? `<circle cx="50" cy="50" r="${R}" class="rg-pred" stroke-dasharray="${C - predFrom} ${C}" stroke-dashoffset="${-predFrom}"/><circle cx="50" cy="50" r="${R}" class="rg-on" stroke-dasharray="${done} ${C}"/>` : ""}</svg><div class="rg-c">${centre}</div></div>
       <div class="ui-stat"><div>${len} jours<small>mon cycle${c.learned ? " (calculé)" : ""}</small></div><div>${c.next ? fmtLong(c.next).replace(/^\S+ /, "") : "–"}<small>prochaines règles${c.margin ? ` (± ${c.margin} j)` : ""}</small></div></div>
       <div><p class="ev-lbl">Mes règles ont commencé</p>${uiChips("startq", [[t, "Aujourd’hui"], [addDays(t, -1), "Hier"], [addDays(t, -2), "Avant-hier"], ["other", "📅 Autre jour"]], t)}
         <input class="ev-other" type="date" name="start" value="${addDays(t, -3)}" max="${t}" aria-label="Autre jour" style="display:none" /></div>
       ${uiRows([uiRow("len", "Pendant", `<input type="number" name="len" min="1" max="10" inputmode="numeric" value="${c.periodLen}" aria-label="Nombre de jours" />`), recent.length ? uiRow("recent", "Dernières fois", `<p class="fine">${recent.map((p) => `${new Date(p.start + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} (${p.len} j)`).join(" · ")}</p>`) : ""])}
     </div>`,
    {
      submitLabel: "🩸 Mes règles ont commencé",
      sync: (form, ch) => {
        const q = uiVal(form, "startq");
        uiShow(form.start, q === "other");
        if (ch?.name === "startq" && q === "other") setTimeout(() => form.start.showPicker?.(), 0);
        const d = q === "other" ? form.start.value || t : q;
        uiSum(form, "len", `${Number(form.len.value) || c.periodLen} jours`);
        uiSum(form, "recent", recent.length ? `${recent.length}` : "");
        uiSay(form, `🩸 Noter · ${dayLong(d)}`);
      },
      submit: (f) => {
        const raw = f.startq === "other" ? f.start : f.startq;
        const start = raw && raw <= t ? raw : t;
        const n = Math.max(1, Math.min(10, Number(f.len) || c.periodLen || CYCLE_DEFAULT.period));
        for (let i = 0; i < n; i++) {
          const d = addDays(start, i);
          const cur = coll("dayMarks").find((m) => m.date === d);
          if (cur) {
            if (!cur.marks?.includes(REGLES)) patch("dayMarks", cur.id, { marks: [...(cur.marks ?? []), REGLES] });
          } else put("dayMarks", { id: `dm-${d}`, date: d, marks: [REGLES] });
        }
        vibrate();
        toast("🩸 Noté : la prévision se met à jour");
      },
    },
  );
}

// ---------- Rappels sur ce téléphone (notifications, via le service Cloudflare réglé sur l'ordinateur) ----------
const urlB64ToBytes = (s) => {
  const raw = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
async function pushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return { can: false };
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return { can: true, reg, sub, perm: Notification.permission };
}
async function pushCall(path, body) {
  const p = S.data?.prefs?.push;
  const r = await fetch(p.url.replace(/\/+$/, "") + path, { method: "POST", headers: { authorization: `Bearer ${p.secret}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `erreur ${r.status}`);
  return r.json();
}
async function pushSheet() {
  if (NATIVE) {
    const n = (S.data?.prefs?.reminders ?? []).filter((r) => r.at > Date.now()).length;
    const perm = await plug("LocalNotifications")?.checkPermissions().catch(() => null);
    const ok = perm?.display === "granted";
    return openSheet(
      "Rappels sur ce téléphone",
      ok
        ? `<p>✓ Les rappels sont programmés sur ce téléphone : ${n} dans les 14 prochains jours. Pas besoin d’Internet ni de Cloudflare.</p><button type="button" class="btn wide soft" data-act2="soirset">🌙 Rappel du soir : ${soirPref().on ? soirPref().at.replace(":", " h ") : "arrêté"}</button><button type="button" class="btn wide" data-act2="lnnow">↻ Reprogrammer maintenant</button>`
        : `<p>Autorise les notifications pour recevoir les rappels (${n} prévus dans les 14 prochains jours).</p><button type="button" class="btn wide primary" data-act2="lnnow">🔔 Autoriser</button>`,
    );
  }
  const p = S.data?.prefs?.push;
  const st = await pushState().catch(() => ({ can: false }));
  const n = (S.data?.prefs?.reminders ?? []).filter((r) => r.at > Date.now()).length;
  const body = !p
    ? `<p>À régler d’abord sur l’ordinateur : <b>Réglages → Rappels & cycle → Rappels sur le téléphone</b>. Ensuite, synchronise et reviens ici.</p>`
    : !st.can
      ? `<p>Ce navigateur ne permet pas les notifications. Ouvre Bujo depuis l’icône installée sur l’écran d’accueil (avec Chrome).</p>`
      : st.sub
        ? `<p>✓ Les rappels arrivent sur ce téléphone. ${n} rappel${n > 1 ? "s" : ""} prévu${n > 1 ? "s" : ""} dans les 14 prochains jours.</p>
           <p class="fine">Le service ne connaît que les heures ; le texte est déchiffré ici, sur le téléphone.</p>
           <button type="button" class="btn wide" data-act2="pushtest">🔔 Essai</button>
           <button type="button" class="btn wide danger-soft" data-act2="pushoff">Ne plus recevoir les rappels ici</button>`
        : st.perm === "denied"
          ? `<p>Les notifications sont bloquées pour Bujo. Ouvre les réglages Android → Applis → Chrome (ou Bujo) → Notifications, autorise-les, puis reviens ici.</p>`
          : `<p>Reçois ici les rappels de Bujo : rendez-vous, papiers, anniversaires, prélèvements, cycle. ${n} rappel${n > 1 ? "s" : ""} prévu${n > 1 ? "s" : ""} dans les 14 prochains jours.</p>
             <button type="button" class="btn wide primary" data-act2="pushon">🔔 Activer</button>`;
  openSheet("Rappels sur ce téléphone", body);
}
async function pushOn() {
  const p = S.data?.prefs?.push;
  if (!p) return;
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return toast("Notifications refusées : rien n’a changé.");
  const { reg } = await pushState();
  try {
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(p.vapidPublic) }));
    await pushCall("/subscribe", { sub: sub.toJSON() });
    toast("🔔 Rappels activés sur ce téléphone");
  } catch (e) {
    toast(`⚠️ ${String(e?.message || e)}`);
  }
  pushSheet();
}
async function pushOff() {
  const { sub } = await pushState();
  if (sub) {
    await pushCall("/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  toast("Rappels coupés sur ce téléphone");
  pushSheet();
}

function consumedSheet(onDay) {
  const lists = coll("lists").filter((l) => l.kind === "gallery");
  if (!lists.length) return toast("Aucune galerie (Films, Livres…) pour l’instant.");
  const ids = new Set(lists.map((l) => l.id));
  const opts = [...new Set(coll("listItems").filter((i) => ids.has(i.listId) && !isFinished(find("lists", i.listId), i.status)).map((i) => i.text))].slice(0, 400);
  const t = today();
  const first = lists.find((l) => l.source === "film") ?? lists[0];
  openSheet(
    "J’ai vu / lu",
    `<div class="evf">
       ${uiTiles("list", lists.map((l, n) => [l.id, esc(l.icon || "✨"), esc(l.name), pop((n % 6) + 1)]), first.id, "scroll")}
       <input class="ev-title" name="text" list="consumed-opts" required placeholder="Titre, ou un lien YouTube" aria-label="Titre" /><datalist id="consumed-opts">${opts.map((x) => `<option value="${esc(x)}"></option>`).join("")}</datalist>
       <input type="hidden" name="chosen" value="" />
       <div class="cs" data-bk style="display:none"><button type="button" class="cs-go" data-act2="csearch">🔎 Chercher dans <b data-bkname>Bingers</b></button><div class="cs-res" data-csres></div></div>
       <div data-eps style="display:none"><p class="ev-lbl">Quels épisodes ?</p><div data-epsbox></div><input type="hidden" name="eps" value="" /></div>
       <div><p class="ev-lbl">Quand</p>${uiChips("day", [[t, "Aujourd’hui"], [addDays(t, -1), "Hier"], [addDays(t, -2), "Avant-hier"], ["other", "📅 Autre"]], !onDay || onDay === t ? t : [addDays(t, -1), addDays(t, -2)].includes(onDay) ? onDay : "other")}
         <input class="ev-other" type="date" name="dayother" max="${t}" value="${onDay && onDay < addDays(t, -2) ? onDay : addDays(t, -3)}" aria-label="Autre jour" style="display:none" /></div>
       ${uiStars(0)}
       ${uiRows([uiRow("min", "Durée", `<input name="min" type="number" inputmode="numeric" min="1" max="600" placeholder="en minutes (les vidéos YouTube la trouvent toutes seules)" />`)])}
     </div>`,
    {
      submitLabel: "Ajouter",
      sync: (form, ch) => {
        const d = uiVal(form, "day");
        uiShow(form.dayother, d === "other");
        if (ch?.name === "day" && d === "other") setTimeout(() => form.dayother.showPicker?.(), 0);
        const day = d === "other" ? form.dayother.value || t : d;
        const l = find("lists", uiVal(form, "list"));
        const txt = form.text.value.trim();
        const known = l && coll("listItems").find((i) => i.listId === l.id && fold(i.text) === fold(txt));
        const bk = form.querySelector("[data-bk]");
        uiShow(bk, !!(l && SEARCHABLE[l.source] && txt.length >= 2 && !VIDEO_LINK.test(txt) && !known?.image && !known?.bingers));
        if (l && SEARCHABLE[l.source]) form.querySelector("[data-bkname]").textContent = SEARCHABLE[l.source];
        // Une autre liste, ou un autre titre tapé : la recherche d'avant ne vaut plus.
        if ((CS.ask || CS.local) && (ch?.name === "list" || (ch?.name === "text" && fold(txt) !== fold(CS.q)))) csReset(form);
        uiSum(form, "min", form.min.value ? minLabel(Number(form.min.value)) : "facultatif");
        // Une série : choisir la saison et les épisodes (reliés à Séries & films quand la série y est suivie).
        const isShow = l?.source === "serie" && txt.length >= 2;
        uiShow(form.querySelector("[data-eps]"), isShow);
        if (isShow) epsPicker(form, csShowName(form) || txt);
        const nEps = (form.eps.value ? form.eps.value.split(",").length : 0) + epsManual(form).length;
        uiSay(form, nEps ? `Ajouter · ${nEps} épisode${nEps > 1 ? "s" : ""} vu${nEps > 1 ? "s" : ""} ${dayLong(day)}` : `Ajouter · ${(l ? finalOf(l) : "vu").toLowerCase()} ${dayLong(day)}`);
      },
      submit: (f) => {
        const text = f.text.trim();
        const isLink = VIDEO_LINK.test(text);
        // Un lien vidéo va toujours dans la liste des vidéos (si elle existe).
        const l = (isLink && lists.find((x) => x.source === "video")) || find("lists", f.list);
        if (!l || !text) return false;
        const day = f.day === "other" ? f.dayother : f.day;
        const d = day && day <= t ? day : t;
        const minutes = Number(f.min) || undefined;
        const rating = Number(f.rating) || undefined;
        // La fiche choisie dans les résultats (titre, année, affiche, Bingers).
        const loc = f.chosen?.startsWith("L") && Array.isArray(CS.local) ? CS.local[Number(f.chosen.slice(1))] : null;
        const pick = loc ? { title: loc.title, meta: loc.meta, ref: loc.ref, bingers: loc.bingers, image: loc.img || undefined } : f.chosen ? find("deck", f.chosen) : null;
        const name = pick?.title || text;
        const it = coll("listItems").find((i) => i.listId === l.id && ((pick?.bingers && i.bingers === pick.bingers) || fold(i.text) === fold(name) || fold(i.text) === fold(text)));
        const fiche = pick ? { text: pick.title, ...(pick.meta ? { meta: pick.meta } : {}), ...(pick.ref ? { ref: pick.ref } : {}), ...(pick.bingers ? { bingers: pick.bingers } : {}), ...(pick.image ? { image: pick.image } : {}) } : {};
        // Des épisodes choisis : la série est « en cours », et chaque épisode est noté dans la journée.
        const show = l.source === "serie" ? showByName(name, pick?.bingers) : null;
        const picked = l.source === "serie" ? (f.eps ? f.eps.split(",").map((x) => x.split(":").map(Number)) : []) : [];
        const manual = l.source === "serie" ? epsManualVals(f) : [];
        const withEps = picked.length + manual.length > 0;
        const st = statusesOf(l);
        const p = { status: withEps ? (st.includes("En cours") ? "En cours" : finalOf(l)) : finalOf(l), doneAt: d, ...(minutes ? { minutes } : {}), ...(rating ? { rating } : {}) };
        const itemId = it?.id ?? uid();
        if (it) patch("listItems", it.id, { ...fiche, ...p, prevStatus: it.doneAt === t ? it.prevStatus : it.status ?? "" });
        else put("listItems", { id: itemId, listId: l.id, text: name, order: Date.now(), ...fiche, ...p, prevStatus: "+" });
        if (withEps) {
          for (const [sn, en] of picked) {
            if (show) {
              epAct(show, { season: sn, number: en }, "watch", { log: false, quiet: true });
              logSeen(epLog(show, { season: sn, number: en }), show.runtime || 40, SCREEN_TAG.key, d, "episode");
            }
          }
          for (const [sn, en] of manual) logSeen(`${name} · ${epCode({ season: sn, number: en })}`, minutes || 40, SCREEN_TAG.key, d, "episode");
        } else logConsumed(l, name, { ...(it ?? {}), minutes: minutes ?? it?.minutes }, d);
        // Recherche faite : on la range. Pas encore de réponse : le choix se fera plus tard sur l'accueil.
        if (CS.ask) {
          if (pick || resultsOf(CS.ask).length === 0 && find("deck", CS.ask)?.state === "answered") remove("deck", [CS.ask, ...resultsOf(CS.ask).map((x) => x.id)]);
          else patch("deck", CS.ask, { seenItem: itemId });
        }
        csStop();
        CS.ask = null;
        CS.local = null;
        vibrate();
        const when = dayLong(d);
        toast(isLink ? `▶️ Vidéo ajoutée (${when}) : l’ordinateur trouvera son titre et sa durée` : `✓ « ${name} » : ${finalOf(l).toLowerCase()} ${when}`);
      },
    },
  );
}
// ---------- « J'ai vu » une série : quels épisodes ----------
/** La série suivie dans Séries & films qui porte ce nom (ou cette fiche Bingers). */
function showByName(name, bingers) {
  const f = fold(String(name || ""));
  return coll("screen").find((t) => t.kind === "show" && ((bingers && t.id === bingers) || fold(t.title) === f)) ?? null;
}
/**
 * Suivre une série depuis le téléphone : ajoutée chez Bingers, ses épisodes chargés,
 * puis elle apparaît dans Séries & films (et l'ordinateur la retrouve à la synchro).
 */
async function followShow(form, name, btn) {
  const say = (txt) => btn && (btn.textContent = txt);
  btn && (btn.disabled = true);
  try {
    // La fiche Bingers : celle choisie dans les résultats, sinon la première trouvée pour ce titre.
    const v = form.chosen?.value || "";
    let hit = v.startsWith("L") && Array.isArray(CS.local) ? CS.local[Number(v.slice(1))] : null;
    if (!hit?.bingers) {
      say("🔎 Recherche de la série…");
      const res = await phoneSearch("serie", name);
      hit = res.find((x) => fold(x.title) === fold(name)) ?? res[0];
    }
    if (!hit?.bingers) throw new Error("Série introuvable chez Bingers");
    const id = hit.bingers;
    const auth = { Authorization: `Bearer ${bingersToken()}` };
    const known = find("screen", id);
    if (!known) {
      say("📺 Ajout chez Bingers…");
      await nhttp("https://api.bingers.app/v1/library/actions", { headers: auth, body: { actions: [{ action: "follow", title: id }] } });
    }
    say("⏳ Chargement des épisodes…");
    const d = await nhttp(`https://api.bingers.app/v1/titles/${encodeURIComponent(id)}/episodes`, { headers: auth });
    const raw = Array.isArray(d) ? d : Array.isArray(d.items) ? d.items : Array.isArray(d.episodes) ? d.episodes : (d.seasons ?? []).flatMap((s) => (s.episodes ?? []).map((e) => ({ ...e, season: e.season ?? s.number ?? s.season })));
    const eps = raw
      .map((e) => [Number(e.season ?? e.season_number), Number(e.number ?? e.episode ?? e.episode_number), e.title ?? e.name ?? "", e.aired_at ?? e.air_date ?? ""])
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let poster = known?.poster || hit.img || "";
    if (!poster && hit.imageUrl) {
      const r = await nhttp(hit.imageUrl, { image: true }).catch(() => "");
      poster = r ? await smallPoster(r) : "";
    }
    const first = eps.find((e) => !e[3] || String(e[3]).slice(0, 10) <= today());
    if (known) patch("screen", id, { eps, wantEps: false });
    else put("screen", { id, kind: "show", title: hit.title || name, status: "watch_next", eps, ...(poster ? { poster } : {}), ...(first ? { next: { season: first[0], number: first[1], title: first[2] || undefined, aired_at: first[3] || undefined } } : {}), createdAt: Date.now() });
    vibrate();
    toast(known ? "✓ Épisodes chargés" : `✓ « ${hit.title || name} » suivie dans Séries & films`);
    if (hit.title && form.text.value.trim() !== hit.title) form.text.value = hit.title;
    form.querySelector("[data-epsbox]").dataset.key = "";
    sheetSync?.(form);
  } catch (e) {
    toast(`✕ ${String(e?.message || e)}`);
    say("📺 Réessayer de suivre la série");
    btn && (btn.disabled = false);
  }
}
/** Le nom de la fiche choisie dans les résultats de recherche (sinon le titre tapé). */
function csShowName(form) {
  const v = form.chosen?.value || "";
  if (v.startsWith("L") && Array.isArray(CS.local)) return CS.local[Number(v.slice(1))]?.title || "";
  return v ? find("deck", v)?.title || "" : "";
}
const epsManual = (form) => epsManualVals({ sn: form.sn?.value, en: form.en?.value });
/** « 3 », « 3-5 », « 3, 5, 7 » → [[saison, épisode], …] */
function epsManualVals(f) {
  const sn = Number(f.sn) || 0;
  if (!sn || !String(f.en || "").trim()) return [];
  const out = [];
  for (const part of String(f.en).split(/[,\s]+/).filter(Boolean)) {
    const [a, b] = part.split("-").map(Number);
    if (!a) continue;
    for (let n = a; n <= (b && b >= a ? Math.min(b, a + 40) : a); n++) out.push([sn, n]);
  }
  return out;
}
/** Le choix des épisodes : saisons et épisodes de la série suivie, sinon saison + numéros à la main. */
function epsPicker(form, name) {
  const box = form.querySelector("[data-epsbox]");
  const t = showByName(name);
  const key = t ? `t:${t.id}:${form.dataset.season || ""}` : `m:${fold(name)}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (!t || !epsOf(t).length) {
    if (!t) form.eps.value = "";
    const canFollow = NATIVE_HTTP && !!bingersToken();
    box.innerHTML = `${
      t
        ? `<p class="fine">📺 « ${esc(t.title)} » est suivie, mais sa liste d’épisodes n’est pas encore arrivée.</p>${canFollow ? `<button type="button" class="btn wide soft" data-act2="follow" data-name="${esc(name)}">↻ Charger les épisodes depuis Bingers</button>` : ""}`
        : canFollow
          ? `<button type="button" class="btn wide eps-follow" data-act2="follow" data-name="${esc(name)}">📺 Suivre « ${esc(name)} » dans Séries & films</button><p class="fine">La série est ajoutée chez Bingers, avec toutes ses saisons : tu coches ensuite les épisodes vus.</p>`
          : `<p class="fine">Cette série n’est pas suivie dans Séries & films. Pour la suivre d’ici, il faut l’appli Android et la clé Bingers (Réglages → Recherche Bingers).</p>`
    }
      <details class="eps-hand"><summary>ou noter la saison et les épisodes à la main</summary><div class="eps-man"><label>Saison <input name="sn" type="number" inputmode="numeric" min="1" max="60" placeholder="1" /></label><label>Épisodes <input name="en" inputmode="numeric" placeholder="3, ou 3-5" /></label></div></details>`;
    return;
  }
  const eps = epsOf(t);
  const seasons = [...new Set(eps.map((e) => e.season))].sort((a, b) => a - b);
  const cur = Number(form.dataset.season) || t.next?.season || t.furthest?.season || seasons[0];
  const chosen = new Set(form.eps.value ? form.eps.value.split(",") : []);
  if (!form.dataset.season && t.next && !chosen.size) chosen.add(`${t.next.season}:${t.next.number}`);
  form.eps.value = [...chosen].join(",");
  box.innerHTML = `<p class="fine">📺 Relié à « ${esc(t.title)} » dans Séries & films${t.next ? ` · à voir ensuite : ${esc(epCode(t.next))}` : ""}</p>
    ${seasons.length > 1 ? `<div class="eps-s">${seasons.map((n) => `<button type="button" class="${n === cur ? "on" : ""}" data-act2="epss" data-s="${n}">S${n}</button>`).join("")}</div>` : ""}
    <div class="eps-g">${eps
      .filter((e) => e.season === cur)
      .map((e) => `<button type="button" class="${chosen.has(`${e.season}:${e.number}`) ? "on" : ""} ${isSeen(t, e) ? "seen" : ""}" data-act2="epse" data-k="${e.season}:${e.number}" ${aired(e) ? "" : "disabled"} title="${esc(e.title || "")}">${e.number}</button>`)
      .join("")}</div>`;
}

// Recherche de la fiche dans la fenêtre « J'ai vu / lu ».
// Appli Android : le téléphone cherche lui-même (Bingers, base des livres). Sinon : l'ordinateur cherche, on choisit dès que ça arrive.
const CS = { ask: null, q: "", timer: 0, until: 0, local: null, src: "", err: "" };
const NATIVE_HTTP = NATIVE && !!window.Capacitor?.isPluginAvailable?.("CapacitorHttp");
/** Requête faite par Android (pas de blocage des sites) : JSON, ou image en « data: ». */
async function nhttp(url, { headers = {}, image = false, body } = {}) {
  const r = await plug("CapacitorHttp").request({ url, method: body ? "POST" : "GET", headers: { Accept: image ? "image/*" : "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, ...(body ? { data: body } : {}), responseType: image ? "blob" : "json", connectTimeout: 15000, readTimeout: 20000 });
  if (r.status >= 400) throw Object.assign(new Error(r.status === 401 ? "Clé Bingers refusée" : r.status === 403 ? "La clé Bingers ne peut pas écrire (il faut une clé en lecture et écriture)" : r.status === 429 ? "Bingers demande de patienter un peu" : `Erreur ${r.status}`), { status: r.status });
  if (!image) return typeof r.data === "string" ? JSON.parse(r.data || "{}") : r.data;
  const h = r.headers ?? {};
  const ct = h["Content-Type"] || h["content-type"] || "image/jpeg";
  return typeof r.data === "string" ? (r.data.startsWith("data:") ? r.data : `data:${ct};base64,${r.data}`) : "";
}
/** Clé Bingers : envoyée par l'ordinateur (synchro chiffrée), sinon entrée dans les Réglages de ce téléphone. */
let LOCAL_BT = "";
let localBtLoaded = false;
const bingersToken = () => S.data?.prefs?.bingers?.token || LOCAL_BT;
const bingersFrom = () => (S.data?.prefs?.bingers?.token ? "pc" : LOCAL_BT ? "tel" : "");
const canSearchHere = (source) => NATIVE_HTTP && (source === "livre" || !!bingersToken());
/** Chercher depuis le téléphone : films et séries dans Bingers, livres dans Open Library (puis Google Livres). */
async function phoneSearch(source, q) {
  if (source === "film" || source === "serie") {
    const kind = source === "film" ? "movie" : "show";
    const u = `https://api.bingers.app/v1/search?${new URLSearchParams({ q, kind, limit: "8", lang: "fr" })}`;
    const d = await nhttp(u, { headers: { Authorization: `Bearer ${bingersToken()}` } });
    return (d.items ?? []).map((x) => ({
      title: x.title,
      meta: [x.year, x.original_title, (x.genres ?? []).slice(0, 2).join(", ")].filter(Boolean).join(" · "),
      ref: x.ids?.tmdb ? `https://www.themoviedb.org/${kind === "movie" ? "movie" : "tv"}/${x.ids.tmdb}` : x.url ?? undefined,
      bingers: x.id,
      imageUrl: x.poster ?? undefined,
    }));
  }
  const ol = await nhttp(`https://openlibrary.org/search.json?${new URLSearchParams({ q, limit: "8", fields: "key,title,author_name,first_publish_year,cover_i" })}`);
  const books = (ol.docs ?? []).map((d) => ({
    title: d.title,
    meta: [(d.author_name ?? []).slice(0, 2).join(", "), d.first_publish_year].filter(Boolean).join(" · "),
    ref: d.key ? `https://openlibrary.org${d.key}` : undefined,
    imageUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined,
  }));
  if (books.length) return books;
  const gb = await nhttp(`https://www.googleapis.com/books/v1/volumes?${new URLSearchParams({ q, maxResults: "8", langRestrict: "fr" })}`);
  return (gb.items ?? []).map((v) => ({
    title: v.volumeInfo?.title,
    meta: [(v.volumeInfo?.authors ?? []).slice(0, 2).join(", "), v.volumeInfo?.publishedDate?.slice(0, 4)].filter(Boolean).join(" · "),
    ref: v.volumeInfo?.infoLink,
    imageUrl: v.volumeInfo?.imageLinks?.thumbnail?.replace(/^http:/, "https:"),
  })).filter((x) => x.title);
}
/** Petite affiche (300 px) à partir d'une image « data: ». */
function smallPoster(src) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 300 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * k));
      c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      res(c.toDataURL("image/jpeg", 0.78));
    };
    im.onerror = () => res("");
    im.src = src;
  });
}
function csStop() {
  clearInterval(CS.timer);
  CS.timer = 0;
}
function csReset(form) {
  if (CS.ask) remove("deck", [CS.ask, ...resultsOf(CS.ask).map((x) => x.id)]);
  CS.ask = null;
  CS.local = null;
  CS.err = "";
  CS.q = "";
  csStop();
  if (form) {
    form.chosen.value = "";
    const box = form.querySelector("[data-csres]");
    if (box) box.innerHTML = "";
    const go = form.querySelector(".cs-go");
    if (go) go.hidden = false;
  }
}
const csCard = (c, val, chosen, src) =>
  `<button type="button" class="sa-pick ${chosen === val ? "on" : ""}" data-act2="cpick" data-id="${val}">${c.img ? `<img src="${c.img}" alt="" loading="lazy" />` : `<span class="sa-ph">${src === "livre" ? "📚" : src === "serie" ? "📺" : "🎬"}</span>`}<b>${esc(c.title)}</b>${c.meta ? `<small>${esc(c.meta)}</small>` : ""}</button>`;
function csDraw() {
  const form = $sheet.querySelector("form");
  const box = form?.querySelector("[data-csres]");
  if (box && CS.local) {
    if (CS.local === "wait") return void (box.innerHTML = `<p class="cs-wait">⏳ Recherche de « ${esc(CS.q)} »…</p>`);
    if (!CS.local.length) return void (box.innerHTML = `<p class="cs-wait">${CS.err ? `⚠️ ${esc(CS.err)}. ` : "Rien trouvé. "}Tu peux ajouter le titre tel quel.</p>`);
    const chosen = form.chosen.value;
    return void (box.innerHTML = `<p class="cs-l">Choisis le bon :</p><div class="sa-res">${CS.local.map((c, i) => csCard(c, `L${i}`, chosen, CS.src)).join("")}</div>`);
  }
  if (!box || !CS.ask) return csStop();
  const a = find("deck", CS.ask);
  const res = resultsOf(CS.ask);
  const src = a?.source;
  if (!a || a.state === "ask") {
    box.innerHTML = `<p class="cs-wait">⏳ L’ordinateur cherche « ${esc(CS.q)} »… <small>(Bujo doit être ouvert sur l’ordinateur)</small></p>`;
    return;
  }
  csStop();
  if (!res.length) return void (box.innerHTML = `<p class="cs-wait">${esc(a.note || "Rien trouvé.")} Tu peux ajouter le titre tel quel.</p>`);
  const chosen = form.chosen.value;
  box.innerHTML = `<p class="cs-l">Choisis le bon :</p><div class="sa-res">${res.map((c) => csCard({ ...c, img: phUrl(c.image) }, c.id, chosen, src)).join("")}</div>`;
}
/** Recherche faite par le téléphone lui-même : résultats tout de suite, affiches chargées ensuite. */
async function csLocal(form, source, q) {
  Object.assign(CS, { local: "wait", q, src: source, err: "" });
  form.querySelector(".cs-go").hidden = true;
  csDraw();
  let list = [];
  try {
    list = (await phoneSearch(source, q)).slice(0, 8);
  } catch (e) {
    CS.err = String(e?.message || e);
  }
  if (CS.q !== q) return; // une autre recherche entre-temps
  CS.local = list;
  csDraw();
  await Promise.all(
    list.map(async (c) => {
      if (!c.imageUrl) return;
      const raw = await nhttp(c.imageUrl, { image: true }).catch(() => "");
      c.img = raw ? await smallPoster(raw) : "";
      if (CS.local === list) csDraw();
    }),
  );
}
/** Lance la recherche, puis regarde toutes les 4 s si l'ordinateur a répondu (2 minutes au plus). */
function csStart(form) {
  const l = find("lists", uiVal(form, "list"));
  const q = form.text.value.trim();
  if (!l || !SEARCHABLE[l.source] || q.length < 2) return;
  if (CS.ask || CS.local) csReset(form);
  if (canSearchHere(l.source)) return void csLocal(form, l.source, q);
  const id = uid();
  put("deck", { id, key: `ask:${id}`, source: l.source, title: q, reason: "recherche", state: "ask", createdAt: Date.now() });
  Object.assign(CS, { ask: id, q, until: Date.now() + 120_000 });
  form.querySelector(".cs-go").hidden = true;
  csDraw();
  void sync();
  CS.timer = setInterval(async () => {
    if ($sheet.hidden || !CS.ask || Date.now() > CS.until) {
      csStop();
      if (Date.now() > CS.until) {
        const box = $sheet.querySelector("[data-csres]");
        if (box) box.innerHTML = `<p class="cs-wait">L’ordinateur n’a pas encore répondu. Ajoute le titre : tu pourras choisir la fiche plus tard sur l’accueil.</p>`;
      }
      return;
    }
    await sync();
    csDraw();
  }, 4000);
}
/** « Laquelle ? » : les fiches trouvées pour ce que j'ai noté vu / lu. */
function seenAsksHtml() {
  return seenAsks()
    .map((a) => {
      const it = find("listItems", a.seenItem);
      const res = resultsOf(a.id);
      const head = `<div class="sa-head"><b>« ${esc(it.text)} »</b><button class="x" data-act="dropask" data-id="${a.id}" aria-label="Ne pas chercher la fiche">✕</button></div>`;
      if (a.state === "ask") return `<div class="sa">${head}<p class="muted small">⏳ L’ordinateur cherche la fiche dans ${SEARCHABLE[a.source] ?? "Bingers"}… (Bujo doit être ouvert sur l’ordinateur)</p></div>`;
      if (!res.length) return `<div class="sa">${head}<p class="muted small">${esc(a.note || "Rien trouvé.")}</p></div>`;
      return `<div class="sa">${head}<p class="muted small">Laquelle est la bonne ?</p><div class="sa-res">${res
        .map((c) => {
          const img = image(c.image);
          return `<button class="sa-pick" data-act="pickseen" data-id="${c.id}">${img ? `<img src="${img}" alt="" loading="lazy" />` : `<span class="sa-ph">${a.source === "livre" ? "📚" : a.source === "serie" ? "📺" : "🎬"}</span>`}<b>${esc(c.title)}</b>${c.meta ? `<small>${esc(c.meta)}</small>` : ""}</button>`;
        })
        .join("")}</div></div>`;
    })
    .join("");
}
/** Liste de courses (pas des choses vues ou lues) : pas dans « J'ai vu / lu ». */
const isShoppingList = (l) => /cours|achat|shopping|supermarch|[ée]picerie|march[ée]|pharmacie|bricolage/i.test(l?.name ?? "") || ["🛒", "🧺", "🛍️", "🛍"].includes(l?.icon);
function consumedHtml() {
  const t = today();
  const xs = seenOfDay(t);
  return `<section class="hc-block vl-today"><div class="hc-title"><h2>Vu &amp; lu aujourd’hui</h2><button class="link" data-act="vulu">le mur ›</button></div>
    ${seenAsksHtml()}
    <div class="vl-row">${xs.map((x) => `<button class="vl-mini" data-act="seenedit" data-id="${esc(x.key)}">${x.img ? `<img src="${x.img}" alt="" />` : `<span>${esc(x.icon)}</span>`}<small>${esc(x.title)}</small></button>`).join("")}<button class="vl-mini vl-plus" data-act="consumed"><span>＋</span><small>un titre</small></button></div></section>`;
}

// ---------- Bilans (mois et année) : états du jour, séries & films ----------
/** États du jour sur une période : jours bons / mixtes / plus durs, et nombre de jours par état. */
function markStats(inP) {
  const counts = new Map();
  let good = 0, hard = 0, mixed = 0;
  for (const d of coll("dayMarks").filter((d) => inP(d.date))) {
    const ks = (d.marks ?? []).map((k) => DAY_MARKS.find((x) => x.k === k)).filter(Boolean);
    if (!ks.length) continue;
    for (const x of ks) counts.set(x.k, (counts.get(x.k) ?? 0) + 1);
    const g = ks.some((x) => x.good || x.off), h = ks.some((x) => !x.good && !x.off);
    if (g && h) mixed++;
    else if (g) good++;
    else hard++;
  }
  return { good, hard, mixed, total: good + hard + mixed, counts };
}
/** Cercle (bons / mixtes / plus durs) + les 3 états les plus fréquents en carrés. */
function marksStatsHtml(st, prev, prevLabel) {
  if (!st.total) return "";
  const pct = (n) => (100 * n) / st.total;
  const segs = [["var(--pop3)", st.good], ["var(--pop2)", st.mixed], ["var(--pop1)", st.hard]];
  let at = 0;
  const arcs = segs
    .filter(([, n]) => n)
    .map(([c, n]) => {
      const len = Math.max(0, pct(n) - (segs.filter(([, k]) => k).length > 1 ? 2 : 0));
      const a = `<circle cx="21" cy="21" r="15.9" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${(25 - at).toFixed(2)}"/>`;
      at += pct(n);
      return a;
    })
    .join("");
  const goodPct = Math.round(pct(st.good + st.mixed / 2));
  const prevPct = prev?.total ? Math.round((100 * (prev.good + prev.mixed / 2)) / prev.total) : null;
  const trend = prevPct == null ? "" : `<p class="ms-prev">${esc(prevLabel)} : ${prevPct} % ${goodPct > prevPct ? "↑" : goodPct < prevPct ? "↓" : "="}</p>`;
  const top = [...st.counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => {
    const x = DAY_MARKS.find((y) => y.k === k);
    return `<div class="ms-sq ${x.good || x.off ? "g" : "h"}"><b>${x.icon} ${n}</b><span>${esc(x.label)}</span></div>`;
  }).join("");
  const leg = (c, label, n) => (n ? `<span><i style="background:${c}"></i>${label} <b>${n}</b></span>` : "");
  return `<div class="ms-ring"><svg viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="15.9" fill="none" stroke="color-mix(in srgb, var(--ink) 8%, transparent)" stroke-width="5"/>${arcs}</svg><div class="ms-mid"><b>${goodPct} %</b><small>de bons jours</small></div></div>
    <div class="ms-leg">${leg("var(--pop3)", "bons moments", st.good)}${leg("var(--pop2)", "mixtes", st.mixed)}${leg("var(--pop1)", "plus durs", st.hard)}</div>
    ${trend}<div class="ms-top">${top}</div>`;
}
// Même clé que sur l'ordinateur (une séance = même titre, même jour, comptée une fois).
const vfold = (x) => (x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
const vkey = (d, k, title, se, n) => (k === "episode" ? `${d}|ep|${vfold(title)}|${se}|${n}` : `${d}|mv|${vfold(title)}`);
const EP_PARTS = /^(.*) · S(\d+) · É(\d+)$/;
/** Visionnages d'une période : ceux de l'ordinateur (Bingers, listes…), plus Ma journée et les films cochés ici. */
function screenViewsP(inP) {
  const out = new Map();
  for (const [d, mv, key, label, min] of S.data?.prefs?.views ?? []) if (inP(d)) out.set(key, { d, k: mv === 2 ? "video" : mv ? "movie" : "episode", label, min });
  for (const t of coll("screen")) {
    if (t.kind !== "movie" || t.status !== "watched" || !t.lastWatchedAt) continue;
    const d = isoOf(new Date(t.lastWatchedAt));
    const key = vkey(d, "movie", t.title);
    if (inP(d) && !out.has(key)) out.set(key, { d, k: "movie", label: t.title, min: t.runtime || 110 });
  }
  for (const l of coll("dayLogs")) {
    if (l.tag !== SCREEN_TAG.key || !inP(l.date)) continue;
    if (l.kind === "video") {
      out.set(`${l.date}|vd|${vfold(l.text)}`, { d: l.date, k: "video", label: l.text, min: l.minutes || 0 });
      continue;
    }
    const m = EP_PARTS.exec(l.text);
    out.set(m ? vkey(l.date, "episode", m[1], Number(m[2]), Number(m[3])) : vkey(l.date, "movie", l.text), { d: l.date, k: m ? "episode" : "movie", label: m ? m[1] : l.text, show: m?.[1], min: l.minutes || 0 });
  }
  return [...out.values()];
}
/** Séries & films vus sur une période (toutes sources réunies). */
function screenStatsHtml(inP, when) {
  const views = screenViewsP(inP);
  const eps = views.filter((v) => v.k === "episode");
  const filmViews = views.filter((v) => v.k === "movie");
  const vids = views.filter((v) => v.k === "video");
  const mins = views.reduce((s, v) => s + (v.min || 0), 0);
  if (!views.length) return section("Séries & films", `<p class="muted">Rien de vu ${esc(when)}.</p>`, "c5");
  const byName = new Map(coll("screen").filter((t) => t.kind === "movie").map((t) => [vfold(t.title), t]));
  const films = new Map();
  for (const v of filmViews) films.set(vfold(v.label), byName.get(vfold(v.label)) ?? { title: v.label, kind: "movie" });
  const showOf = (v) => v.show ?? String(v.label).replace(/ · S\d+ · É\d+$/, "");
  const shows = new Map();
  for (const v of eps) shows.set(showOf(v), (shows.get(showOf(v)) ?? 0) + 1);
  const again = filmViews.length - films.size;
  const posters = [...films.values()].map((t) => `<div class="ms-film">${posterHtml(t, "ms-poster")}<small>${esc(t.title)}</small></div>`).join("");
  return section(
    "Séries & films",
    `<div class="mm-kpis ms-kpis"><span><b>${films.size}</b>film${films.size > 1 ? "s" : ""}${again > 0 ? ` <small>(+${again} revu${again > 1 ? "s" : ""})</small>` : ""}</span><span><b>${eps.length}</b>épisode${eps.length > 1 ? "s" : ""}</span><span><b>${mins ? fmtMin(mins) : "–"}</b>devant l’écran</span></div>
     ${posters ? `<div class="ms-films">${posters}</div>` : ""}
     ${vids.length ? `<p class="ms-vids">▶️ ${vids.length} vidéo${vids.length > 1 ? "s" : ""} et replay${vids.length > 1 ? "s" : ""}${vids.some((v) => !v.min) ? ` · ${vids.filter((v) => !v.min).length} sans durée` : ""}</p>` : ""}
     ${shows.size ? `<div class="chips">${[...shows].sort((a, b) => b[1] - a[1]).map(([x, n]) => `<span class="chip">📺 ${esc(x)} · ${n}</span>`).join("")}</div>` : ""}`,
    "c5",
  );
}

// ---------- Mon année ----------
function viewYear() {
  const y = N.ryear || today().slice(0, 4);
  const inY = (d) => !!d && String(d).startsWith(y);
  const moodsBy = Array.from({ length: 12 }, () => []);
  const seenDay = new Map();
  for (const j of coll("journal").filter((j) => inY(j.date) && j.mood).sort((a, b) => a.createdAt - b.createdAt)) seenDay.set(j.date, j.mood);
  for (const [d, md] of seenDay) moodsBy[Number(d.slice(5, 7)) - 1].push(md);
  const all = [...seenDay.values()];
  const avg = all.length ? all.reduce((s, x) => s + x, 0) / all.length : 0;
  const moodRow = moodsBy
    .map((ms, i) => {
      const a = ms.length ? ms.reduce((s, x) => s + x, 0) / ms.length : 0;
      return `<button class="my-m" data-act="yearmonth" data-id="${y}-${String(i + 1).padStart(2, "0")}"><i style="height:${a ? Math.round(18 + (a / 5) * 62) : 6}%;background:${a ? MOOD_COLORS[Math.round(a) - 1] : "color-mix(in srgb, var(--ink) 10%, transparent)"}"></i><span>${a ? MOODS[Math.round(a) - 1] : "·"}</span><small>${MONTHS[i].slice(0, 3)}</small></button>`;
    })
    .join("");
  const pages = coll("journal").filter((j) => inY(j.date) && (j.text?.trim() || j.boxes?.length)).length;
  const todosDone = coll("todos").filter((x) => x.done && inY(x.doneAt)).length;
  const lists = new Map(coll("lists").map((l) => [l.id, l]));
  const byList = new Map();
  for (const i of coll("listItems").filter((i) => inY(i.doneAt) && lists.get(i.listId)?.kind === "gallery")) byList.set(i.listId, [...(byList.get(i.listId) ?? []), i]);
  const consumed = [...byList].map(([id, items]) => `<details class="mm-list"><summary>${esc(lists.get(id).icon)} ${esc(lists.get(id).name)} <b>${items.length}</b></summary><div class="chips">${items.map((i) => `<span class="chip">${esc(itemLabel(i.text))}${i.rating ? ` · ${"★".repeat(i.rating)}` : ""}</span>`).join("")}</div></details>`).join("");
  const per = new Map();
  for (const l of coll("dayLogs").filter((l) => inY(l.date))) per.set(l.tag, (per.get(l.tag) ?? 0) + (l.minutes || 0));
  const top = Math.max(1, ...per.values());
  const bars = [...per].sort((a, b) => b[1] - a[1]).map(([k, mins]) => `<div class="mm-bar" style="--c:${pop(tagOf(k).pop)}"><span>${tagOf(k).icon} ${esc(tagOf(k).label)}</span><i style="width:${Math.round((100 * mins) / top)}%"></i><b>${fmtMin(mins)}</b></div>`).join("");
  const py = String(Number(y) - 1);
  const marks = marksStatsHtml(markStats(inY), markStats((d) => !!d && String(d).startsWith(py)), `en ${py}`);
  return {
    back: true,
    title: "Mon année",
    script: y,
    body: `
      <div class="daynav"><button data-act="ryear" data-id="-1" aria-label="Année précédente">‹</button><span><b>${y}</b>${y !== today().slice(0, 4) ? `<button class="link" data-act="ryear" data-id="0">cette année</button>` : ""}</span><button data-act="ryear" data-id="1" aria-label="Année suivante">›</button></div>
      <div class="mm-kpis"><span><b>${all.length ? MOODS[Math.round(avg) - 1] : "–"}</b>humeur moyenne</span><span><b>${pages}</b>page${pages > 1 ? "s" : ""} écrite${pages > 1 ? "s" : ""}</span><span><b>${todosDone}</b>tâche${todosDone > 1 ? "s" : ""} faite${todosDone > 1 ? "s" : ""}</span></div>
      ${(() => {
        const ps = coll("photos").filter((p) => inY(p.date));
        if (!ps.length) return "";
        const cells = MONTHS_SHORT_FR.map((mn, i) => {
          const mm = `${y}-${String(i + 1).padStart(2, "0")}`;
          const of = ps.filter((p) => p.date.startsWith(mm));
          const best = of.find((p) => p.fav) ?? of[Math.floor(of.length / 2)];
          const u = best ? phUrl(best.src) : "";
          return `<button class="phy ${best ? "" : "none"}" ${best ? `data-act="yearmonth" data-id="${mm}"` : "disabled"}>${u ? `<img src="${u}" alt="" loading="lazy" />` : ""}<i>${mn}</i>${of.length ? `<b>${of.length}</b>` : ""}</button>`;
        }).join("");
        return section(`🖼️ ${y} en images <small>${ps.length} · ${new Set(ps.map((p) => p.date)).size} jours</small>`, `<div class="phyg">${cells}</div>`, "c5");
      })()}
      ${shelfHtml(y)}
      ${section("Humeur, mois par mois", `<div class="my-moods">${moodRow}</div><p class="fine center">Touche un mois pour voir son bilan.</p>`, "c2")}
      ${marks ? section("États du jour", marks, "c6") : ""}
      ${screenStatsHtml(inY, "cette année")}
      ${section("Vu, lu, écouté", consumed || `<p class="muted">Rien de terminé cette année.</p>`, "c5")}
      ${section("Ma journée", bars || `<p class="muted">Aucune activité notée.</p>`, "c4")}`,
  };
}

// ---------- Mon mois : récap et statistiques ----------
function viewMonth() {
  const m = N.rmonth || today().slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const inM = (d) => !!d && String(d).startsWith(m);
  const days = new Date(y, mo, 0).getDate();
  // Humeur, jour par jour
  const moodOf = new Map();
  for (const j of coll("journal").filter((j) => inM(j.date) && j.mood).sort((a, b) => a.createdAt - b.createdAt)) moodOf.set(j.date, j.mood);
  const moods = [...moodOf.values()];
  const avg = moods.length ? moods.reduce((s, x) => s + x, 0) / moods.length : 0;
  const offset = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
  const head = ["L", "M", "M", "J", "V", "S", "D"].map((d) => `<span class="mm-wd">${d}</span>`).join("") + `<span></span>`.repeat(offset);
  const cells = head + Array.from({ length: days }, (_, i) => {
    const d = `${m}-${String(i + 1).padStart(2, "0")}`;
    const md = moodOf.get(d);
    const mk = markOf(d);
    return `<span class="mm-day ${d === today() ? "today" : ""}" title="${esc(fmtDay(d))}"><b>${i + 1}</b>${md ? MOODS[md - 1] : mk ? markIcons((mk.marks ?? []).slice(0, 1)) : "·"}</span>`;
  }).join("");
  // Vu, lu, écouté
  const lists = new Map(coll("lists").map((l) => [l.id, l]));
  const byList = new Map();
  for (const i of coll("listItems").filter((i) => inM(i.doneAt) && lists.get(i.listId)?.kind === "gallery")) byList.set(i.listId, [...(byList.get(i.listId) ?? []), i]);
  const consumed = [...byList].map(([id, items]) => `<details class="mm-list"><summary>${esc(lists.get(id).icon)} ${esc(lists.get(id).name)} <b>${items.length}</b></summary>${items.some((i) => image(i.image)) ? `<div class="mm-thumbs">${items.filter((i) => image(i.image)).slice(0, 12).map((i) => `<img src="${image(i.image)}" alt="${esc(i.text)}" title="${esc(i.text)}" />`).join("")}</div>` : ""}<div class="chips">${items.map((i) => `<span class="chip">${esc(itemLabel(i.text))}${i.rating ? ` · ${"★".repeat(i.rating)}` : ""}</span>`).join("")}</div></details>`).join("");
  // Temps noté par étiquette
  const per = new Map();
  for (const l of coll("dayLogs").filter((l) => inM(l.date))) per.set(l.tag, (per.get(l.tag) ?? 0) + (l.minutes || 0));
  const top = Math.max(1, ...per.values());
  const bars = [...per]
    .sort((a, b) => b[1] - a[1])
    .map(([k, mins]) => `<div class="mm-bar" style="--c:${pop(tagOf(k).pop)}"><span>${tagOf(k).icon} ${esc(tagOf(k).label)}</span><i style="width:${Math.round((100 * mins) / top)}%"></i><b>${fmtMin(mins)}</b></div>`)
    .join("");
  // Tâches faites, états du jour
  const todosDone = coll("todos").filter((x) => x.done && inM(x.doneAt)).length;
  const prevM = addMonths(`${m}-01`, -1).slice(0, 7);
  const marks = marksStatsHtml(markStats(inM), markStats((d) => !!d && String(d).startsWith(prevM)), "le mois dernier");
  const pages = coll("journal").filter((j) => inM(j.date) && (j.text?.trim() || j.boxes?.length)).length;
  return {
    back: true,
    title: "Mon mois",
    script: `${MONTHS[mo - 1]} ${y}`,
    body: `
      <div class="daynav"><button data-act="rmonth" data-id="-1" aria-label="Mois précédent">‹</button><span><b>${MONTHS[mo - 1]} ${y}</b>${m !== today().slice(0, 7) ? `<button class="link" data-act="rmonth" data-id="0">ce mois-ci</button>` : ""}</span><button data-act="rmonth" data-id="1" aria-label="Mois suivant">›</button></div>
      <div class="mm-kpis"><span><b>${moods.length ? MOODS[Math.round(avg) - 1] : "–"}</b>humeur moyenne</span><span><b>${pages}</b>page${pages > 1 ? "s" : ""} écrite${pages > 1 ? "s" : ""}</span><span><b>${todosDone}</b>tâche${todosDone > 1 ? "s" : ""} faite${todosDone > 1 ? "s" : ""}</span></div>
      ${(() => {
        const ps = allPhotos().filter((p) => inM(p.date)).reverse();
        if (!ps.length) return "";
        const nd = new Set(ps.map((p) => p.date)).size;
        return section(`🖼️ Mes images <small>${ps.length} · ${nd} jour${nd > 1 ? "s" : ""}</small>`, `<div class="phmo">${ps.slice(0, 24).map((p, i) => photoCell(p, p.fav || i === 0 ? "big" : "")).join("")}</div>`, "c5");
      })()}
      ${section("Humeur", `<div class="mm-cal">${cells}</div>`, "c2")}
      ${marks ? section("États du jour", marks, "c6") : ""}
      ${screenStatsHtml(inM, "ce mois-ci")}
      ${section("Vu, lu, écouté", consumed || `<p class="muted">Rien de terminé ce mois-ci.</p>`, "c5")}
      ${section("Ma journée", bars || `<p class="muted">Aucune activité notée.</p>`, "c4")}`,
  };
}

// ---------- Fenêtres (en bas de l'écran) ----------
let sheetSubmit = null;
let sheetDelete = null;
function openSheet(title, body, { submit, del, submitLabel = "Enregistrer", sync } = {}) {
  sheetSync = sync ?? null;
  sheetSubmit = submit;
  sheetDelete = del;
  if (!sheetPushed) {
    sheetPushed = true;
    history.pushState({ bujo: navSnap(), idx: navIdx, sheet: 1 }, "");
  }
  $sheet.innerHTML = `
    <div class="veil" data-sheet="close"></div>
    <form class="sheet" data-sheet="form">
      <div class="grab"></div>
      <h2>${title}</h2>
      ${body}
      <div class="sheet-actions">
        ${del ? `<button type="button" class="danger" data-sheet="delete">Supprimer</button>` : ""}
        <button type="button" class="ghost" data-sheet="close">Annuler</button>
        ${submit ? `<button class="primary">${submitLabel}</button>` : ""}
      </div>
    </form>`;
  $sheet.hidden = false;
  document.body.classList.add("sheet-open");
  if (sheetSync) sheetSync($sheet.querySelector("form"));
  setTimeout(() => $sheet.querySelector("[autofocus]")?.focus(), 60);
}
function closeSheet(fromPop = false) {
  // Fenêtre « J'ai vu / lu » fermée sans ajouter : la recherche lancée est retirée.
  if (CS.ask || CS.local) csReset();
  $sheet.hidden = true;
  $sheet.innerHTML = "";
  document.body.classList.remove("sheet-open");
  sheetSubmit = sheetDelete = sheetSync = null;
  // Fermée par un bouton : on retire son entrée d'historique (sauf si une autre fenêtre s'ouvre juste après).
  if (!fromPop && sheetPushed)
    setTimeout(() => {
      if ($sheet.hidden && sheetPushed) {
        sheetPushed = false;
        ignorePop = true;
        history.back();
      }
    }, 0);
}
$sheet.addEventListener("input", (e) => {
  if (e.target.matches?.("[data-menuq]")) menuSearch(e.target.value);
});
$sheet.addEventListener("click", (e) => {
  const jw = e.target.closest("[data-jw]");
  if (jw) {
    const ta = $sheet.querySelector('.jw-page textarea[name="text"]');
    const k = jw.dataset.jw;
    const { selectionStart: a, selectionEnd: b, value } = ta;
    if (k.endsWith(" ")) {
      const start = value.lastIndexOf("\n", a - 1) + 1;
      const has = value.startsWith(k, start);
      ta.value = has ? value.slice(0, start) + value.slice(start + k.length) : value.slice(0, start) + k + value.slice(start);
      const c = a + (has ? -k.length : k.length);
      ta.focus();
      ta.setSelectionRange(c, c);
    } else {
      const sel = value.slice(a, b) || "texte";
      ta.value = value.slice(0, a) + k + sel + k + value.slice(b);
      ta.focus();
      ta.setSelectionRange(a + k.length, a + k.length + sel.length);
    }
    return;
  }
  const el = e.target.closest("[data-sheet]");
  if (!el) return;
  if (el.dataset.sheet === "close") closeSheet();
  else if (el.dataset.sheet === "delete" && confirm("Supprimer ?")) {
    sheetDelete?.();
    closeSheet();
  }
});
// Avis : favori allume aussi « j'aime » ; décocher « j'aime » retire le favori ; « pas aimé » est seul.
$sheet.addEventListener("change", (e) => {
  if (e.target.dataset.react === undefined) return;
  const box = (k) => $sheet.querySelector(`[name="r-${k}"]`);
  const k = e.target.name.slice(2);
  if (e.target.checked) {
    if (k === "fav") box("like").checked = true;
    if (k === "dislike") box("fav").checked = box("like").checked = false;
    else box("dislike").checked = false;
  } else if (k === "like") box("fav").checked = false;
});
$sheet.addEventListener("submit", (e) => {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target));
  if (sheetSubmit?.(fd) !== false) closeSheet();
});
// ---------- Style commun des fenêtres : tuiles, pastilles, lignes repliées, bouton qui dit ce qui va se passer ----------
let sheetSync = null;
const uiTiles = (name, opts, cur, cls = "") =>
  `<div class="ev-tiles ${cls}">${opts.map(([v, ic, label, c]) => `<label class="ev-tile" style="--c:${c}"><input type="radio" name="${name}" value="${esc(v)}" ${String(cur) === String(v) ? "checked" : ""} /><span><i>${ic}</i>${label}</span></label>`).join("")}</div>`;
const uiChips = (name, opts, cur) =>
  `<div class="ev-chips">${opts.map(([v, label, c]) => `<label class="evc ${c ? "col" : ""}" ${c ? `style="--c:${c}"` : ""}><input type="radio" name="${name}" value="${esc(v)}" ${String(cur) === String(v) ? "checked" : ""} /><span>${label}</span></label>`).join("")}</div>`;
/* ---------- Choisir un jour : un calendrier à la place du champ date du téléphone ---------- */
const CAL_VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
const calLabel = (v) => (v ? `${fmtLong(v)}${v.slice(0, 4) !== today().slice(0, 4) ? ` ${v.slice(0, 4)}` : ""}` : "Choisir un jour");
function calEnhance(root) {
  const list = root.matches?.('input[type="date"]') ? [root] : [...(root.querySelectorAll?.('input[type="date"]') ?? [])];
  for (const inp of list) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `${inp.className} cal-btn`.trim();
    b.style.cssText = inp.style.cssText;
    b.setAttribute("aria-label", inp.getAttribute("aria-label") || "Choisir un jour");
    inp.type = "hidden";
    const refresh = () => (b.innerHTML = `<span aria-hidden="true">📅</span><b>${esc(calLabel(CAL_VALUE.get.call(inp)))}</b><i aria-hidden="true">›</i>`);
    Object.defineProperty(inp, "value", { configurable: true, get: () => CAL_VALUE.get.call(inp), set: (v) => (CAL_VALUE.set.call(inp, v), refresh()) });
    inp.showPicker = () => openCal(inp);
    new MutationObserver(() => (b.style.display = inp.style.display)).observe(inp, { attributes: true, attributeFilter: ["style"] });
    b.addEventListener("click", (e) => (e.preventDefault(), openCal(inp)));
    inp.after(b);
    refresh();
    // Une rangée qui ne contient que ce jour : la toucher ouvre tout de suite le calendrier.
    const row = inp.closest("details.ev-row");
    if (row && row.querySelectorAll(".ev-rbody input:not([type=hidden]), .ev-rbody select, .ev-rbody textarea, .ev-rbody button:not(.cal-btn)").length === 0) {
      row.querySelector("summary")?.addEventListener("click", (e) => (e.preventDefault(), openCal(inp)));
      b.style.display = "none";
    }
  }
}
new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && calEnhance(n)))).observe(document.body, { childList: true, subtree: true });
function openCal(inp) {
  const t = today();
  const max = inp.max || "";
  const min = inp.min || "";
  const ok = (d) => (!max || d <= max) && (!min || d >= min);
  let cur = (inp.value || (max && max < t ? max : t)).slice(0, 7);
  let years = false;
  document.querySelector(".cal-layer")?.remove();
  const el = document.createElement("div");
  el.className = "cal-layer";
  const close = () => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 180);
  };
  const pick = (d) => {
    inp.value = d;
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    vibrate();
    close();
  };
  const shift = (k) => {
    const [y, m] = cur.split("-").map(Number);
    const x = new Date(y, m - 1 + k, 1);
    cur = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`;
  };
  const draw = () => {
    const [y, m] = cur.split("-").map(Number);
    const off = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const n = new Date(y, m, 0).getDate();
    let cells = "<i></i>".repeat(off);
    for (let k = 1; k <= n; k++) {
      const d = `${cur}-${String(k).padStart(2, "0")}`;
      cells += `<button type="button" data-d="${d}" class="${d === t ? "today" : ""} ${d === inp.value ? "on" : ""}" ${ok(d) ? "" : "disabled"}>${k}</button>`;
    }
    const top = Math.max(Number((max || t).slice(0, 4)), Number(t.slice(0, 4)) + (max ? 0 : 2));
    const ys = Array.from({ length: 30 }, (_, i) => top - i).filter((x) => !min || x >= Number(min.slice(0, 4)));
    const quick = [[t, "Aujourd’hui"], [addDays(t, -1), "Hier"], [addDays(t, 1), "Demain"]].filter(([d]) => ok(d)).slice(0, 2);
    el.innerHTML = `<div class="cal-veil" data-c="x"></div>
      <div class="cal-card" role="dialog" aria-label="Choisir un jour">
        <div class="cal-head">
          <button type="button" data-c="prev" aria-label="Mois précédent" ${years ? "hidden" : ""}>‹</button>
          <button type="button" class="cal-title" data-c="years" aria-label="Choisir l’année">${years ? "Quelle année ?" : monthName(cur)} <small>▾</small></button>
          <button type="button" data-c="next" aria-label="Mois suivant" ${years ? "hidden" : ""}>›</button>
        </div>
        ${years
          ? `<div class="cal-years">${ys.map((x) => `<button type="button" data-y="${x}" class="${x === y ? "on" : ""}">${x}</button>`).join("")}</div>`
          : `<div class="cal-wd">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<span>${x}</span>`).join("")}</div><div class="cal-grid">${cells}</div>`}
        <div class="cal-quick">${quick.map(([d, l]) => `<button type="button" data-d="${d}">${l}</button>`).join("")}<button type="button" data-c="x" class="cal-cancel">Annuler</button></div>
      </div>`;
  };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-d],[data-c],[data-y]");
    if (!b || b.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    if (b.dataset.d) return pick(b.dataset.d);
    if (b.dataset.y) {
      cur = `${b.dataset.y}${cur.slice(4)}`;
      years = false;
      return draw();
    }
    const c = b.dataset.c;
    if (c === "x") return close();
    if (c === "prev") shift(-1);
    if (c === "next") shift(1);
    if (c === "years") years = !years;
    draw();
  });
  // Glisser à gauche / à droite : mois suivant / précédent.
  let x0 = null;
  el.addEventListener("touchstart", (e) => (x0 = e.touches[0].clientX), { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 == null || years) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) (shift(dx < 0 ? 1 : -1), draw());
  });
  draw();
  document.body.appendChild(el);
}
const uiRow = (k, label, body) => `<details class="ev-row"><summary>${label}<span class="ev-sum" data-sum="${k}"></span></summary><div class="ev-rbody">${body}</div></details>`;
const uiRows = (rows) => `<div class="ev-rows">${rows.filter(Boolean).join("")}</div>`;
const uiVal = (form, n) => form.querySelector(`[name="${n}"]:checked`)?.value ?? form.querySelector(`[name="${n}"]`)?.value ?? "";
const uiSum = (form, k, txt) => {
  const el = form.querySelector(`[data-sum="${k}"]`);
  if (el) el.textContent = txt;
};
const uiSay = (form, txt) => {
  const b = form.querySelector(".sheet-actions button.primary");
  if (b) b.textContent = txt;
};
const uiShow = (el, on) => el && (el.style.display = on ? "" : "none");
const uiStars = (cur) =>
  `<div class="ui-stars" role="radiogroup" aria-label="Ma note">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="st-${n}" name="rating" value="${n}" ${Number(cur) === n ? "checked" : ""} /><label for="st-${n}" aria-label="${n} étoile${n > 1 ? "s" : ""}">★</label>`).join("")}<input type="radio" name="rating" value="0" ${!cur ? "checked" : ""} hidden /></div>`;
const minLabel = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`);
const hourLabel = (h) => h.replace(":", " h ").replace(/ 00$/, "").replace(/^0/, "");
$sheet.addEventListener("change", (e) => {
  if (sheetSync && e.target.closest?.("form")) sheetSync(e.target.closest("form"), e.target);
});
$sheet.addEventListener("input", (e) => {
  if (e.target.dataset?.songq === undefined) return;
  clearTimeout(songTimer);
  songTimer = setTimeout(() => void songSearchShow(e.target.value), 350);
});
$app.addEventListener("input", (e) => {
  if (e.target.dataset?.vlq === undefined) return;
  clearTimeout(vlTimer);
  vlTimer = setTimeout(() => vlSearch(e.target.value), 120);
});
let vlTimer = 0;
$sheet.addEventListener("change", (e) => {
  if (e.target.dataset?.act !== "memeadd") return;
  void addMemes(e.target.files, Number(e.target.dataset.mood));
  e.target.value = "";
});
$sheet.addEventListener("change", (e) => {
  if (e.target.dataset?.act !== "datedpick") return;
  const form = e.target.closest("form");
  const day = form.day.value && form.day.value <= today() ? form.day.value : today();
  void addDayPhotos(e.target.files, day, { own: form.own.checked });
  e.target.value = "";
  sheetPushed = false;
  closeSheet(true);
});
$sheet.addEventListener("change", (e) => {
  if (e.target.dataset?.act !== "dayphotos") return;
  const day = e.target.dataset.day;
  if (e.target.dataset.close) {
    // Depuis le + de l'agenda : les photos partent, la fenêtre se ferme.
    void addDayPhotos(e.target.files, day);
    e.target.value = "";
    sheetPushed = false;
    return closeSheet(true);
  }
  void addDayPhotos(e.target.files, day).then(() => {
    const strip = $sheet.querySelector(".phs");
    if (strip) strip.outerHTML = photoStripHtml(day);
  });
  e.target.value = "";
});
$sheet.addEventListener("input", (e) => {
  if (sheetSync && e.target.matches?.('input:not([type="radio"]):not([type="checkbox"]), textarea')) sheetSync(e.target.closest("form"), e.target);
});
// Un groupe de boutons n'est pas dans un <label> : sinon un toucher dans le vide cocherait le premier.
const fld = (label, input) => (input.includes('class="radios') ? `<div class="f"><span>${label}</span>${input}</div>` : `<label class="f"><span>${label}</span>${input}</label>`);
const radios = (name, opts, cur, cls = "") =>
  `<div class="radios ${cls}">${opts.map(([v, label, style]) => `<label ${style ? `style="${style}"` : ""}><input type="radio" name="${name}" value="${esc(v)}" ${String(cur) === String(v) ? "checked" : ""} /><span>${label}</span></label>`).join("")}</div>`;
const popRadios = (cur) =>
  radios(
    "pop",
    [1, 2, 3, 4, 5, 6].map((n) => [n, "", `--c:${pop(n)}`]),
    cur,
    "pops",
  );

// Fenêtre « Ajouter » de l'agenda : le type en tuiles, le jour et l'heure en pastilles, le reste replié.
const EV_KINDS = [
  ["rdv", "📅", "Rendez-vous", 2],
  ["tache", "☐", "Tâche", 3],
  ["rappel", "🔔", "Rappel", 4],
  ["anniversaire", "🎂", "Anniversaire", 1],
  ["evenement", "✨", "Événement", 5],
  ["travail", "💼", "Travail", 6],
];
const EV_HOURS = ["09:00", "12:00", "14:00", "18:00"];
const dayChipLabel = (d) => {
  const t = today();
  if (d === t) return "Aujourd’hui";
  if (d === addDays(t, 1)) return "Demain";
  const w = WD_SHORT[dateOf(d).getDay()];
  return `${w[0].toUpperCase()}${w.slice(1)}. ${Number(d.slice(8))}${d.slice(0, 7) !== t.slice(0, 7) ? ` ${MONTHS_SHORT_FR[Number(d.slice(5, 7)) - 1]}` : ""}`;
};
const dayLong = (d) => {
  const t = today();
  if (d === t) return "aujourd’hui";
  if (d === addDays(t, 1)) return "demain";
  if (d === addDays(t, -1)) return "hier";
  if (d === addDays(t, -2)) return "avant-hier";
  return fmtDay(d).toLowerCase();
};
function eventSheet(ev) {
  const isNew = !ev;
  const t = today();
  ev = ev ?? { id: uid(), title: "", date: N.tab === "agenda" && N.aday ? N.aday : t, repeat: "none", pop: 5, kind: "rdv" };
  const kinds = EV_KINDS.filter(([k]) => isNew || k !== "tache");
  const days = [...new Set([t, addDays(t, 1), ev.date])];
  const start = ev.start ?? "";
  const hours = EV_HOURS.includes(start) || !start ? EV_HOURS : [...EV_HOURS, start].sort();
  const chip = (name, v, label, on, extra = "") => `<label class="evc"><input type="radio" name="${name}" value="${esc(v)}" ${on ? "checked" : ""} ${extra} /><span>${label}</span></label>`;
  const row = (k, label, body) => `<details class="ev-row"><summary>${label}<span class="ev-sum" data-sum="${k}"></span></summary><div class="ev-rbody">${body}</div></details>`;
  openSheet(
    isNew ? "Ajouter" : "Modifier",
    `<div class="evf" data-evform data-new="${isNew ? 1 : ""}">
       <div class="ev-tiles">${kinds.map(([k, ic, label, c]) => `<label class="ev-tile" style="--c:${pop(c)}"><input type="radio" name="kind" value="${k}" ${(ev.kind ?? "rdv") === k ? "checked" : ""} /><span><i>${ic}</i>${label}</span></label>`).join("")}</div>
       <input class="ev-title" name="title" value="${esc(ev.title)}" required ${isNew && N.tab !== "agenda" ? "autofocus" : ""} placeholder="Quoi ?" aria-label="Titre" />
       ${isNew && N.tab === "agenda" ? `<div class="ev-extras"><label class="ev-photos">📷 Photos du ${esc(fmtShort(ev.date))}<input type="file" accept="image/*" multiple data-act="dayphotos" data-day="${ev.date}" data-close="1" hidden /></label>${ev.date <= today() ? `<button type="button" class="ev-photos" data-act2="songday" data-id="${ev.date}">🎵 Chanson de ce jour</button>` : ""}</div>` : ""}
       <div class="ev-when">
         <p class="ev-lbl">Quand</p>
         <div class="ev-chips">${days.map((d) => chip("dateq", d, dayChipLabel(d), d === ev.date)).join("")}${chip("dateq", "other", "📅 Autre")}</div>
         <input class="ev-other" type="date" name="dateother" value="${esc(ev.date)}" aria-label="Autre jour" />
         <div class="ev-time">
           <div class="ev-chips">${chip("timeq", "", "Journée", !start)}${hours.map((h) => chip("timeq", h, h.replace(":", " h ").replace(/ 00$/, "").replace(/^0/, ""), h === start)).join("")}${chip("timeq", "other", "⏱ Autre")}</div>
           <input class="ev-other" type="time" name="starto" value="${esc(start)}" aria-label="Heure" />
         </div>
       </div>
       <div class="ev-rows">
         ${row("end", "Fin", `<input type="time" name="end" value="${esc(ev.end ?? "")}" aria-label="Heure de fin" />`)}
         ${row("repeat", "Répéter", `<select name="repeat">${[["none", "Non"], ["weekly", "Chaque semaine"], ["monthly", "Chaque mois"], ["yearly", "Chaque année"]].map(([v, l]) => `<option value="${v}" ${ev.repeat === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
         ${row("color", "Couleur et motif", `${radios("color", [...[1, 2, 3, 4, 5, 6].map((n) => [`p${n}`, "", `--c:${pop(n)}`]), ...EXTRA_COLORS.map((c) => [c, "", `--c:${c}`])], ev.color || `p${ev.pop ?? 5}`, "pops")}${radios("pattern", PATTERNS.map((p) => [p.k, esc(p.label), evStyle({ ...ev, pattern: p.k })]), ev.pattern ?? "", "pats")}`)}
         ${row("dom", "Domaine", `<div class="radios">${DOMAINS.map((d) => `<label><input type="checkbox" name="dom-${d.k}" ${ev.domains?.includes(d.k) ? "checked" : ""} /><span>${d.icon} ${esc(d.label)}</span></label>`).join("")}</div>`)}
         ${row("note", "Note", `<textarea name="note" rows="2">${esc(ev.note ?? "")}</textarea>`)}
       </div>
       <p class="fine ev-hint" data-for="travail">Travail : une plage horaire (ex. 9 h – 16 h), répétée chaque semaine. Elle disparaît les jours de vacances.</p>
     </div>`,
    {
      submitLabel: isNew ? "Ajouter" : "Enregistrer",
      submit: (f) => {
        const kind = f.kind || "rdv";
        const date = f.dateq === "other" ? f.dateother || t : f.dateq || ev.date;
        const st = f.timeq === "other" ? f.starto : f.timeq;
        if (!f.title.trim()) return false;
        // Une tâche va directement dans la to-do, au jour choisi.
        if (kind === "tache") return void put("todos", { id: uid(), text: f.title.trim(), done: false, day: date });
        put("events", {
          ...ev,
          title: f.title.trim(),
          kind,
          date,
          repeat: kind === "anniversaire" && f.repeat === "none" ? "yearly" : f.repeat,
          start: kind === "anniversaire" ? undefined : st || undefined,
          end: kind === "anniversaire" || !st ? undefined : f.end || undefined,
          pop: f.color?.startsWith("p") ? Number(f.color.slice(1)) : ev.pop || 5,
          color: f.color && !f.color.startsWith("p") ? f.color : undefined,
          pattern: f.pattern || undefined,
          domains: (() => {
            const ds = DOMAINS.filter((d) => f[`dom-${d.k}`]).map((d) => d.k);
            return kind === "travail" && !ds.length ? ["ortho"] : ds;
          })(),
          note: f.note.trim() || undefined,
        });
      },
      del: isNew ? null : () => remove("events", ev.id),
    },
  );
  evFormSync();
}
/** Met la fenêtre « Ajouter » à jour : ce qui se montre selon le type, les résumés des lignes, le texte du bouton. */
function evFormSync(changed) {
  const box = $sheet.querySelector("[data-evform]");
  if (!box) return;
  const form = box.closest("form");
  const val = (n) => form.querySelector(`[name="${n}"]:checked`)?.value ?? form.querySelector(`[name="${n}"]`)?.value ?? "";
  const kind = val("kind") || "rdv";
  box.dataset.kind = kind;
  if (changed?.name === "kind" && kind === "travail" && form.repeat.value === "none") form.repeat.value = "weekly";
  const dq = val("dateq");
  const tq = val("timeq");
  box.dataset.dother = dq === "other" ? 1 : "";
  box.dataset.tother = tq === "other" ? 1 : "";
  if (changed?.name === "dateq" && dq === "other") setTimeout(() => form.dateother.showPicker?.() ?? form.dateother.focus(), 0);
  if (changed?.name === "timeq" && tq === "other") setTimeout(() => form.starto.showPicker?.() ?? form.starto.focus(), 0);
  const date = dq === "other" ? form.dateother.value || today() : dq;
  const st = tq === "other" ? form.starto.value : tq;
  const noTime = kind === "tache" || kind === "anniversaire";
  const sum = (k, txt) => {
    const el = box.querySelector(`[data-sum="${k}"]`);
    if (el) el.textContent = txt;
  };
  sum("end", form.end.value ? form.end.value.replace(":", " h ") : st ? "facultatif" : "—");
  sum("repeat", form.repeat.selectedOptions[0]?.textContent ?? "");
  const pat = PATTERNS.find((p) => p.k === val("pattern"));
  sum("color", pat && pat.k ? pat.label : "uni");
  const sw = box.querySelector('[data-sum="color"]');
  const c = val("color");
  if (sw) sw.style.setProperty("--c", c.startsWith("p") ? pop(Number(c.slice(1))) : c || pop(5));
  const doms = DOMAINS.filter((d) => form[`dom-${d.k}`]?.checked);
  sum("dom", doms.length ? doms.map((d) => d.icon).join(" ") : "aucun");
  sum("note", form.note.value.trim() ? "écrite" : "facultatif");
  const btn = form.querySelector(".sheet-actions button.primary");
  if (btn) {
    const when = `${dayLong(date)}${!noTime && st ? ` à ${st.replace(":", " h ").replace(/ 00$/, "")}` : ""}`;
    btn.textContent = box.dataset.new ? (kind === "tache" ? `Ajouter la tâche · ${dayLong(date)}` : `Ajouter · ${when}`) : "Enregistrer";
  }
}
$sheet.addEventListener("change", (e) => {
  if (e.target.closest?.("[data-evform]")) evFormSync(e.target);
});
$sheet.addEventListener("input", (e) => {
  if (e.target.closest?.("[data-evform]") && e.target.name === "note") evFormSync(e.target);
});
function logSheet(log, date) {
  const isNew = !log;
  log = log ?? { id: uid(), date, tag: tags()[0]?.key ?? "autre", minutes: 30, text: "" };
  const mins = [15, 30, 45, 60, 90, 120];
  const custom = !mins.includes(log.minutes);
  openSheet(
    isNew ? "Noter une activité" : "Activité",
    `<div class="evf">
       ${uiTiles("tag", tags().map((x) => [x.key, x.icon, esc(x.label), pop(x.pop)]), log.tag, "compact")}
       <div><p class="ev-lbl">Combien de temps</p>${uiChips("minutes", [...mins.map((m) => [m, minLabel(m)]), ["other", "⏱ Autre"]], custom ? "other" : log.minutes)}
         <input class="ev-other" type="number" name="custom" inputmode="numeric" min="1" placeholder="en minutes" value="${custom ? log.minutes : ""}" aria-label="Durée en minutes" style="display:none" /></div>
       <input name="text" value="${esc(log.text)}" placeholder="Quoi ? (facultatif) ex. ménage, balade…" aria-label="Quoi" />
     </div>`,
    {
      submitLabel: isNew ? "Noter" : "Enregistrer",
      sync: (form, ch) => {
        const m = uiVal(form, "minutes");
        uiShow(form.custom, m === "other");
        if (ch?.name === "minutes" && m === "other") setTimeout(() => form.custom.focus(), 0);
        const n = m === "other" ? Number(form.custom.value) || 0 : Number(m);
        const tg = tagOf(uiVal(form, "tag") || log.tag);
        const what = form.text.value.trim() || tg.label.toLowerCase();
        uiSay(form, isNew ? (n ? `Noter ${minLabel(n)} · ${what}` : "Choisis une durée") : "Enregistrer");
      },
      submit: (f) => {
        const minutes = f.minutes === "other" ? Number(f.custom) || 0 : Number(f.minutes) || 0;
        if (!minutes) return alert("Choisissez une durée."), false;
        put("dayLogs", { ...log, tag: f.tag || log.tag, minutes, text: f.text.trim() || (f.tag === "repos" ? "Pause" : tagOf(f.tag || log.tag).label) });
      },
      del: isNew ? null : () => remove("dayLogs", log.id),
    },
  );
}
function entrySheet(j, date) {
  const isNew = !j;
  j = j ?? { id: uid(), date: date || today(), text: "" };
  const d = new Date(j.date + "T12:00:00");
  openSheet(
    isNew ? "Nouvelle page" : `${WD_SHORT[d.getDay()]}. ${d.getDate()} ${MONTHS_SHORT_FR[d.getMonth()]}`,
    `<div class="jw">
       <div class="jw-top"><input type="date" name="date" value="${esc(j.date)}" required aria-label="Date" />${radios("mood", [["", "–"], ...MOODS.map((m, i) => [i + 1, m])], j.mood ?? "", "moods-r jw-moods")}</div>
       <div class="jw-page paper-${esc(j.paper ?? "lignes")}" style="${j.font ? `font-family:'${esc(j.font)}',var(--serif);` : ""}${j.ink ? `color:${esc(j.ink)};` : ""}">
         <textarea name="text" placeholder="Ce que j’ai envie de garder de cette journée…" ${isNew || !j.text ? "autofocus" : ""}>${esc(j.text)}</textarea>
       </div>
       <div class="jw-tools">${[["**", "<b>B</b>", "Gras"], ["*", "<i>I</i>", "Italique"], ["==", '<span class="jw-hl">surligner</span>', "Surligner"], ["# ", "Titre", "Titre"], ["- ", "• liste", "Liste"]]
         .map(([k, lb, t]) => `<button type="button" data-jw="${esc(k)}" aria-label="${t}">${lb}</button>`)
         .join("")}${PASTE_BTN('textarea[name="text"]')}</div>
       ${isNew ? "" : photoStripHtml(j.date)}
       ${(j.boxes ?? []).map((b, i) => fld(`Zone de texte ${i + 1}`, `<textarea name="box-${esc(b.id)}" rows="3" class="paper">${esc(b.text)}</textarea>`)).join("")}
       <details class="jw-more"><summary>Papier et encre</summary>
         ${fld("Papier", radios("paper", [["lignes", "Lignes"], ["carreaux", "Carreaux"], ["points", "Pointillés"], ["uni", "Uni"], ["kraft", "Kraft"], ["rose", "Rose"]], j.paper ?? "lignes"))}
         ${fld("Encre", radios("ink", ["", "#2b1d1f", "#3e4a89", "#7a2638", "#3f6b4f", "#8a5a00", "#6d4c9b"].map((c) => [c, "", `--c:${c || "var(--ink)"}`]), j.ink ?? "", "pops"))}
       </details>
     </div>`,
    {
      submit: (f) => {
        if (!f.text.trim() && !f.mood && !(j.boxes ?? []).some((b) => (f[`box-${b.id}`] ?? "").trim()) && !j.stickers?.length) return;
        const boxes = j.boxes?.map((b) => ({ ...b, text: f[`box-${b.id}`] ?? b.text }));
        put("journal", { ...j, createdAt: j.createdAt ?? Date.now(), date: f.date || today(), mood: Number(f.mood) || undefined, text: f.text, paper: f.paper && f.paper !== "lignes" ? f.paper : undefined, ink: f.ink || undefined, ...(boxes ? { boxes } : {}) });
      },
      del: isNew ? null : () => remove("journal", j.id),
    },
  );
}
function galleryItemSheet(list, it) {
  const st = statusesOf(list);
  const isNew = !it;
  it = it ?? { id: uid(), listId: list.id, text: "", status: N.gfilter[list.id] || st[0], order: Date.now() };
  const src = image(it.image);
  const link = it.link || it.ref;
  const fin = finalOf(list);
  const stColor = (s2, n) => (isFinished(list, s2) ? "var(--pop3)" : n === 0 ? "var(--pop2)" : /abandon|pas aim|arr[eê]t/i.test(s2) ? "var(--pop1)" : "var(--pop4)");
  openSheet(
    isNew ? "Ajouter" : "",
    `<div class="evf gi">
     ${src || !isNew ? `<div class="ui-hero" ${src ? `style="background-image:linear-gradient(180deg,transparent 35%,var(--surface)),url(${src})"` : ""}><div><b>${esc(it.text)}</b>${it.meta ? `<small>${esc(it.meta)}</small>` : ""}</div></div>` : ""}
     ${isNew ? `<input class="ev-title" name="text" value="${esc(it.text)}" required autofocus placeholder="Titre" aria-label="Titre" />` : ""}
     ${uiChips("status", st.map((s2, n) => [s2, esc(s2), stColor(s2, n)]), it.status || st[0])}
     ${!isFinished(list, it.status) && !isNew ? `<button type="button" class="ui-big" data-act2="seennow" data-fin="${esc(fin)}" style="--c:var(--pop3)">✓ ${esc(fin)} aujourd’hui</button>` : ""}
     <div class="react">${[["fav", "★", "Favori"], ["like", "♥", "J’aime"], ["dislike", "👎", "Pas aimé"]].map(([k, ic, lb]) => `<label class="rx ${k}"><input type="checkbox" name="r-${k}" ${it.reaction === k || (k === "like" && it.reaction === "fav") ? "checked" : ""} data-react /><span class="rx-ic">${ic}</span><span class="rx-lb">${lb}</span></label>`).join("")}</div>
     ${uiStars(it.rating ?? 0)}
     ${uiRows([
       isNew ? "" : uiRow("title", "Titre et détail", `<input name="text" value="${esc(it.text)}" required aria-label="Titre" /><input name="meta" value="${esc(it.meta ?? "")}" placeholder="auteur·rice, artiste, année…" aria-label="Détail" />`),
       isNew ? uiRow("title", "Détail", `<input name="meta" value="${esc(it.meta ?? "")}" placeholder="auteur·rice, artiste, année…" aria-label="Détail" />`) : "",
       list.source === "film" || list.source === "video" ? uiRow("seen", `${esc(fin)} le`, `<div class="seen-fields">${fld(`${finalOf(list)} le`, `<input name="seenOn" type="date" max="${today()}" value="${esc(it.doneAt ?? today())}" />`)}${fld("Durée (min)", `<input name="min" type="number" inputmode="numeric" min="1" max="600" value="${it.minutes ?? ""}" placeholder="${list.source === "video" ? "trouvée toute seule" : "1 h 50 par défaut"}" />`)}</div><p class="fine">Date et durée comptent quand le statut est « ${esc(finalOf(list))} ».</p>`) : "",
       uiRow("note", "Commentaire", `<textarea name="note" rows="3">${esc(it.note ?? "")}</textarea>`),
     ])}
     ${link ? `<a class="btn wide" href="${esc(/^(https?:|tidal:)/i.test(link) ? link : "https://" + link)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien ↗</a>` : ""}
     </div>`,
    {
      submitLabel: isNew ? "Ajouter" : "Enregistrer",
      sync: (form) => {
        const meta = form.meta?.value.trim();
        uiSum(form, "title", meta || "");
        const seen = form.seenOn?.value;
        uiSum(form, "seen", seen ? fmtLong(seen) : "");
        uiSum(form, "note", form.note.value.trim() ? "écrit" : "facultatif");
      },
      submit: (f) => {
        const reaction = f["r-fav"] ? "fav" : f["r-like"] ? "like" : f["r-dislike"] ? "dislike" : undefined;
        // Films et séries : noter ou donner un avis = vu (sauf si déjà vu ou à revoir).
        if ((list.source === "film" || list.source === "serie") && (reaction || Number(f.rating)) && !isFinished(list, f.status)) f.status = finalOf(list);
        const wasDone = isFinished(list, it.status);
        const isDone = isFinished(list, f.status);
        const seenOn = f.seenOn && f.seenOn <= today() ? f.seenOn : undefined;
        const minutes = f.min !== undefined ? Number(f.min) || undefined : it.minutes;
        const doneAt = isDone ? seenOn ?? (wasDone ? it.doneAt ?? today() : today()) : undefined;
        const next = put("listItems", {
          ...it,
          text: f.text.trim(),
          meta: f.meta.trim() || undefined,
          status: f.status,
          rating: Number(f.rating) || undefined,
          reaction,
          note: f.note.trim() || undefined,
          doneAt,
          minutes,
        });
        // Vu (ou vu un autre jour) : dans la journée de ce jour-là, avec sa durée.
        if (isDone && (doneAt !== it.doneAt || minutes !== it.minutes)) {
          if (it.doneAt && it.doneAt !== doneAt) for (const lg of coll("dayLogs").filter((x) => x.date === it.doneAt && x.text === itemLabel(it.text) && x.tag === SCREEN_TAG.key)) remove("dayLogs", lg.id);
          logConsumed(list, next.text, next, doneAt);
        }
      },
      del: isNew ? null : () => remove("listItems", it.id),
    },
  );
}
function checkItemSheet(it) {
  openSheet(
    "Modifier",
    `${fld("Texte", `<input name="text" value="${esc(it.text)}" required autofocus />`)}${fld("Note", `<input name="note" value="${esc(it.note ?? "")}" />`)}`,
    { submit: (f) => patch("listItems", it.id, { text: f.text.trim(), note: f.note.trim() || undefined }), del: () => remove("listItems", it.id) },
  );
}
function maintSheet(m) {
  const isNew = !m;
  m = m ?? { id: uid(), title: "", everyMonths: 6 };
  const freq = [1, 2, 3, 6, 12];
  const every = m.everyMonths || 6;
  const t = today();
  openSheet(
    isNew ? "Nouvel entretien" : "Entretien",
    `<div class="evf">
       <input class="ev-title" name="title" value="${esc(m.title)}" required placeholder="Quoi ? ex. détartrer la bouilloire" ${isNew ? "autofocus" : ""} aria-label="Quoi" />
       <div><p class="ev-lbl">Tous les</p>${uiChips("everyq", [...freq.map((n) => [n, n === 1 ? "mois" : n === 12 ? "an" : `${n} mois`]), ["other", "Autre"]], freq.includes(every) ? every : "other")}
         <input class="ev-other" type="number" name="every" inputmode="numeric" min="1" value="${every}" aria-label="Tous les combien de mois" style="display:none" /></div>
       <div class="ui-stat"><div data-st="last">–<small>dernière fois</small></div><div data-st="next">–<small>prochaine fois</small></div></div>
       <button type="button" class="ui-big" data-act2="maintnow" style="--c:var(--pop3)">✓ Fait aujourd’hui</button>
       ${uiRows([uiRow("last", "Dernière fois", `<input type="date" name="last" value="${esc(m.last ?? "")}" max="${t}" aria-label="Dernière fois" />`), uiRow("note", "Note", `<textarea name="note" rows="2">${esc(m.note ?? "")}</textarea>`)])}
     </div>`,
    {
      sync: (form) => {
        const q = uiVal(form, "everyq");
        uiShow(form.every, q === "other");
        const n = q === "other" ? Math.max(1, Number(form.every.value) || 1) : Number(q);
        const last = form.last.value;
        const ago = last ? Math.round((dateOf(t) - dateOf(last)) / 864e5) : null;
        const st = (k, txt, small) => {
          const el = form.querySelector(`[data-st="${k}"]`);
          if (el) el.innerHTML = `${esc(txt)}<small>${small}</small>`;
        };
        st("last", ago == null ? "jamais" : ago === 0 ? "aujourd’hui" : ago < 31 ? `il y a ${ago} j` : `il y a ${Math.round(ago / 30)} mois`, "dernière fois");
        st("next", last ? fmtLong(addMonths(last, n)).replace(/^\S+ /, "") : "dès que possible", "prochaine fois");
        uiSum(form, "last", last ? fmtLong(last).replace(/^\S+ /, "") : "jamais");
        uiSum(form, "note", form.note.value.trim() ? "écrite" : "facultatif");
      },
      submit: (f) => {
        const every2 = f.everyq === "other" ? Math.max(1, Number(f.every) || 1) : Number(f.everyq) || 6;
        put("maintenance", { ...m, title: f.title.trim(), everyMonths: every2, last: f.last || undefined, next: f.last !== (m.last ?? "") ? undefined : m.next, note: f.note.trim() || undefined });
      },
      del: isNew ? null : () => remove("maintenance", m.id),
    },
  );
}
function stepSheet(p, s) {
  openSheet("Étape", fld("Texte", `<input name="text" value="${esc(s.text)}" required autofocus />`), {
    submit: (f) => put("projects", { ...p, steps: p.steps.map((x) => (x.id === s.id ? { ...x, text: f.text.trim() } : x)) }),
    del: () => put("projects", { ...p, steps: p.steps.filter((x) => x.id !== s.id) }),
  });
}
$sheet.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act2]");
  if (!el) return;
  if (el.dataset.act2 === "seen") {
    const r = el.dataset.id || undefined;
    closeSheet();
    return flyAway("seen", () => decideCard("seen", r));
  }
  if (el.dataset.act2 === "ep" || el.dataset.act2 === "movie") {
    const t = find("screen", el.dataset.t);
    const k = el.dataset.k;
    const mvDate = $sheet.querySelector("#mv-date")?.value;
    const mvMin = Number($sheet.querySelector("#mv-min")?.value) || undefined;
    closeSheet();
    if (el.dataset.act2 === "movie") return movieAct(t, k, mvDate, mvMin);
    const e = { season: Number(el.dataset.s), number: Number(el.dataset.n) };
    if (k === "upto") return watchMany(t, epsOf(t).filter((x) => cmpEp(x, e) <= 0));
    if (k === "prevseason" || k === "prevall") return watchMany(t, epsOf(t).filter((x) => cmpEp(x, e) < 0 && (k === "prevall" || x.season === e.season)));
    if (k === "watch") {
      epAct(t, e, "watch");
      return askPrevious(find("screen", t.id), epsOf(t).find((x) => cmpEp(x, e) === 0) ?? e);
    }
    return epAct(t, e, k);
  }
  if (el.dataset.act2 === "close") return closeSheet();
  if (el.dataset.act2 === "moment") {
    closeSheet();
    vibrate();
    return setMoment(el.dataset.t, el.dataset.k);
  }
  if (el.dataset.act2 === "epss" || el.dataset.act2 === "epse") {
    const form = el.closest("form");
    if (el.dataset.act2 === "epss") form.dataset.season = el.dataset.s;
    else {
      const set = new Set(form.eps.value ? form.eps.value.split(",") : []);
      set.has(el.dataset.k) ? set.delete(el.dataset.k) : set.add(el.dataset.k);
      form.eps.value = [...set].join(",");
      form.dataset.season = el.dataset.k.split(":")[0];
    }
    form.querySelector("[data-epsbox]").dataset.key = "";
    vibrate();
    return sheetSync?.(form);
  }
  if (el.dataset.act2 === "follow") return void followShow(el.closest("form"), el.dataset.name, el);
  if (el.dataset.act2 === "soirset") return soirSettingsSheet();
  if (el.dataset.act2 === "soirplus") {
    const txt = $sheet.querySelector('textarea[name="phrase"]')?.value.trim();
    const t = today();
    const cur = coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (txt && txt !== (cur?.text ?? "").trim()) {
      if (cur) patch("journal", cur.id, { text: txt });
      else put("journal", { id: uid(), date: t, text: txt, createdAt: Date.now() });
    }
    closeSheet();
    return entrySheet(coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0], t);
  }
  if (el.dataset.act2 === "songfetch") return void songFetch(el);
  if (el.dataset.act2 === "songpick") return void songPick(Number(el.dataset.id));
  if (el.dataset.act2 === "songday") {
    sheetPushed = false;
    closeSheet(true);
    return songSheet(el.dataset.id);
  }
  if (el.dataset.act2 === "songdel") {
    const e = coll("journal").filter((j) => j.date === el.dataset.id && j.song).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (e) patch("journal", e.id, { song: undefined });
    sheetPushed = false;
    closeSheet(true);
    return toast("Chanson retirée");
  }
  if (el.dataset.act2 === "vledit") {
    closeSheet();
    return seenEditSheet(el.dataset.id);
  }
  if (el.dataset.act2 === "memedel") {
    if (!confirm("Retirer ce mème ?")) return;
    remove("photos", el.dataset.id);
    return memesSheet();
  }
  if (el.dataset.act2 === "phshare") {
    const p = find("photos", el.dataset.id);
    const u = p && phUrl(p.src);
    if (u) void sharePhoto(u, `bujo-${p.date || "image"}-${p.id.slice(0, 4)}.jpg`);
    return;
  }
  if (el.dataset.act2 === "bttest") return void btTest(el.closest("form"));
  if (el.dataset.act2 === "btpaste") {
    const f = el.closest("form");
    return void plug("Clipboard")?.read().then((r) => r?.value && (f.bt.value = r.value.trim()));
  }
  if (el.dataset.act2 === "btforget") {
    LOCAL_BT = "";
    void saveSecret("bingers", "");
    closeSheet();
    setTimeout(render, 50);
    return toast("Clé oubliée sur ce téléphone");
  }
  if (el.dataset.act2 === "seenrm" || el.dataset.act2 === "seendel") return seenRemove(el.dataset.id, el.dataset.act2 === "seendel");
  if (el.dataset.act2 === "mnseen") {
    const q = el.dataset.q || "";
    sheetPushed = false;
    closeSheet(true);
    consumedSheet();
    const f = $sheet.querySelector("form");
    if (f && q) {
      f.text.value = q;
      f.text.dispatchEvent(new Event("input", { bubbles: true }));
      setTimeout(() => f.querySelector('[data-act2="csearch"]') && csStart(f), 60);
    }
    return;
  }
  if (el.dataset.act2 === "imgo") {
    const [k, v] = el.dataset.id.split(":");
    sheetPushed = false;
    closeSheet(true);
    return k === "p" ? go({ tab: "plus", more: "projets", ptab: "projets", project: v }) : go({ tab: "listes", list: v, editing: false });
  }
  if (el.dataset.act2 === "horg") {
    const L = homeLayout();
    const { k, d } = el.dataset;
    if (d === "reset") setLook({ home: undefined });
    else if (d === "0") setLook({ home: { order: L.order, hidden: L.hidden.includes(k) ? L.hidden.filter((x) => x !== k) : [...L.hidden, k] } });
    else {
      const o = [...L.order];
      const i = o.indexOf(k);
      const j = i + Number(d);
      if (j < 0 || j >= o.length) return;
      [o[i], o[j]] = [o[j], o[i]];
      setLook({ home: { order: o, hidden: L.hidden } });
    }
    vibrate();
    closeSheet(true);
    return homeOrgSheet();
  }
  if (el.dataset.act2 === "qa") {
    closeSheet();
    return quickAddGo(el.dataset.k);
  }
  if (el.dataset.act2 === "mgo") return menuGo(Number(el.dataset.i));
  if (el.dataset.act2 === "csearch") return csStart(el.closest("form"));
  if (el.dataset.act2 === "cpick") {
    const form = el.closest("form");
    const v = el.dataset.id;
    const c = v.startsWith("L") ? CS.local?.[Number(v.slice(1))] : find("deck", v);
    form.chosen.value = form.chosen.value === v ? "" : v;
    if (form.chosen.value && c) form.text.value = c.title;
    CS.q = form.text.value.trim();
    vibrate();
    csDraw();
    return sheetSync?.(form);
  }
  if (el.dataset.act2 === "phpage") {
    sheetPushed = false;
    closeSheet(true);
    N.jdate = el.dataset.id && el.dataset.id < today() ? el.dataset.id : null;
    return go({ tab: "plus", more: "journal", jtab: "journal" }, { replace: true });
  }
  if (el.dataset.act2 === "seennow" || el.dataset.act2 === "maintnow") {
    const form = el.closest("form");
    if (el.dataset.act2 === "seennow") {
      const r = [...form.querySelectorAll('[name="status"]')].find((x) => x.value === el.dataset.fin);
      if (r) r.checked = true;
      if (form.seenOn) form.seenOn.value = today();
    } else form.last.value = today();
    vibrate();
    return form.requestSubmit();
  }
  if (el.dataset.act2 === "showact") {
    showAct(find("screen", el.dataset.t), el.dataset.id);
    const t = find("screen", el.dataset.t);
    return t?.kind === "movie" ? movieSheet(t) : closeSheet();
  }
  if (el.dataset.act2 === "sync") {
    closeSheet();
    sync();
  } else if (el.dataset.act2 === "lnnow") void nativeReminders(true).then(() => (toast("🔔 Rappels programmés"), pushSheet()));
  else if (el.dataset.act2 === "pushon") void pushOn();
  else if (el.dataset.act2 === "pushoff") void pushOff();
  else if (el.dataset.act2 === "pushtest") void pushCall("/test", {}).then((r) => toast(r.sent ? "🔔 Essai envoyé : la notification arrive" : "Aucun téléphone réveillé")).catch((e) => toast(`⚠️ ${String(e?.message || e)}`));
  else if (el.dataset.act2 === "logout" && confirm("Déconnecter ce téléphone ? Tout reste dans Bujo ; il faudra relier le téléphone de nouveau.")) forgetAll();
});

// ---------- Bulles de la semaine du Journal : glisser pour changer de semaine ----------
let wsw = null;
$app.addEventListener("pointerdown", (e) => {
  const nav = e.target.closest("[data-swipeweek]");
  if (nav) wsw = { x: e.clientX, y: e.clientY, id: e.pointerId };
});
$app.addEventListener("pointerup", (e) => {
  if (!wsw || e.pointerId !== wsw.id) return;
  const dx = e.clientX - wsw.x;
  const dy = e.clientY - wsw.y;
  wsw = null;
  if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx)) return;
  const cur = N.jdate || today();
  const next = addDays(cur, dx < 0 ? 7 : -7);
  openJDay(next > today() ? today() : next);
});
// ---------- Glisser une tâche : à droite = faite, à gauche = demain ----------
let swp = null;
$app.addEventListener("pointerdown", (e) => {
  const row = e.target.closest("li.row, .mo-todo");
  const tk = row?.querySelector('.tick[data-act="todo"]');
  if (!tk || e.target.closest("button, input, a") || e.button > 0) return;
  swp = { row, id: tk.dataset.id, x: e.clientX, y: e.clientY, dx: 0, on: false, pid: e.pointerId };
});
$app.addEventListener("pointermove", (e) => {
  if (!swp || e.pointerId !== swp.pid) return;
  const dx = e.clientX - swp.x;
  const dy = e.clientY - swp.y;
  if (!swp.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (swp = null); // on fait défiler la page
    if (Math.abs(dx) < 12) return;
    swp.on = true;
    swp.row.setPointerCapture?.(e.pointerId);
    swp.row.classList.add("swiping");
  }
  swp.dx = dx;
  swp.row.style.transform = `translateX(${dx}px)`;
  swp.row.dataset.sw = dx > 0 ? "done" : "later";
  swp.row.style.setProperty("--sw", Math.min(1, Math.abs(dx) / 110).toFixed(2));
});
const swipeEnd = () => {
  if (!swp) return;
  const { row, id, dx, on } = swp;
  swp = null;
  if (!on) return;
  row.classList.remove("swiping");
  const x = find("todos", id);
  if (Math.abs(dx) > 100 && x) {
    row.style.transform = `translateX(${dx > 0 ? 110 : -110}%)`;
    vibrate();
    setTimeout(() => {
      if (dx > 0) {
        if (!x.done) sparkle(row.querySelector(".tick"));
        patch("todos", id, { done: !x.done, doneAt: !x.done ? today() : undefined });
        celebrate(id);
      } else {
        patch("todos", id, { day: addDays(today(), 1), pos: undefined });
        toast("→ Passée à demain");
      }
    }, 180);
  } else {
    row.style.transform = "";
    delete row.dataset.sw;
  }
};
$app.addEventListener("pointerup", swipeEnd);
$app.addEventListener("pointercancel", swipeEnd);

// ---------- Glisser une tâche dans le fil de la journée ----------
$app.addEventListener("pointerdown", (e) => {
  const handle = e.target.closest(".fl-drag");
  if (!handle) return;
  e.preventDefault();
  const item = handle.closest(".fl-item");
  const list = item?.parentElement;
  if (!item || !list) return;
  const startY = e.clientY;
  const startTop = item.offsetTop;
  let moved = false;
  let lastY = e.clientY;
  item.classList.add("dragging");
  handle.setPointerCapture?.(e.pointerId);
  const place = (y) => {
    const sibs = [...list.children].filter((x) => x !== item && x.classList.contains("fl-item"));
    const before = sibs.find((x) => {
      const r = x.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    if (before) {
      if (item.nextElementSibling !== before) list.insertBefore(item, before);
    } else if (list.lastElementChild !== item) list.appendChild(item);
    item.style.transform = `translateY(${y - startY - (item.offsetTop - startTop)}px)`;
  };
  const move = (ev) => {
    lastY = ev.clientY;
    if (Math.abs(ev.clientY - startY) > 4) moved = true;
    if (ev.clientY < 140) window.scrollBy(0, -10);
    else if (ev.clientY > innerHeight - 140) window.scrollBy(0, 10);
    place(ev.clientY);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    item.classList.remove("dragging");
    item.style.transform = "";
    if (!moved) return;
    vibrate();
    // Nouvelle place de chaque tâche : réparties entre les rendez-vous qui les entourent.
    const nodes = [...list.children].filter((x) => x.classList.contains("fl-item"));
    const changes = [];
    for (let i = 0; i < nodes.length; ) {
      if (nodes[i].dataset.kind !== "todo") {
        i++;
        continue;
      }
      let j = i;
      while (j < nodes.length && nodes[j].dataset.kind === "todo") j++;
      const lo = i > 0 ? Math.max(0, Number(nodes[i - 1].dataset.min)) : 0;
      const hi = j < nodes.length ? Number(nodes[j].dataset.min) : 1440;
      const n = j - i;
      for (let k = 0; k < n; k++) {
        const pos = hi > lo ? lo + ((hi - lo) * (k + 1)) / (n + 1) : lo + (k + 1) * 0.001;
        changes.push([nodes[i + k].dataset.id, Math.round(pos * 1000) / 1000]);
      }
      i = j;
    }
    for (const [id, pos] of changes) if (find("todos", id)?.pos !== pos) patch("todos", id, { pos });
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  void lastY;
});

// ---------- Actions ----------
$app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.tagName === "FORM" || el.tagName === "TEXTAREA") return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const t = today();
  switch (act) {
    case "menu":
      return menuSheet();
    case "tab":
      // Onglets qui mènent dans « Mon carnet » (projets, appart, journal, mon mois).
      if (DOCK_ROUTE[id]) return go({ ...DOCK_ROUTE[id], editing: false }, { replace: true });
      // Toucher l'onglet où l'on est déjà : on remonte à sa page principale.
      if (id === "jour") N.jsel = null;
      if (id === N.tab) return go(id === "listes" ? { list: null, editing: false } : id === "ecrans" ? { show: null, q: "" } : id === "plus" ? { more: null, project: null } : {}, { replace: true });
      return go({ tab: id, editing: false }, { replace: true });
    case "back":
      if (N.tab === "listes") return goBack({ list: null, editing: false });
      if (N.tab === "ecrans") return goBack(N.from && N.from !== "ecrans" ? { tab: N.from, from: null, show: null } : { show: null });
      return goBack(N.project ? { project: null } : { more: null });
    case "esearch":
      return;
    case "ecadd": {
      const l = targetList(id);
      const text = N.q.trim();
      if (!l || !text) return;
      vibrate();
      put("listItems", { id: uid(), listId: l.id, text, status: statusesOf(l)[0], order: Date.now() });
      return render();
    }
    case "showact":
      return showAct(find("screen", el.dataset.t), id);
    case "newproject":
      return projectSheet();
    case "editproject":
      return projectSheet(find("projects", N.project));
    case "boardnote":
      return noteSheet(find("projects", N.project));
    case "newlist":
      return listSheet();
    case "editlist":
      return listSheet(find("lists", N.list));
    case "group":
      return groupSheet(find("listGroups", id));
    case "idea":
      vibrate();
      put("maintenance", { id: uid(), title: id, everyMonths: Number(el.dataset.n) || 6 });
      return toast(`🔧 « ${id} » ajouté à l’entretien`);
    case "warranty":
      return warrantySheet(find("warranties", id));
    case "newwarranty":
      return warrantySheet();
    case "cyclesheet":
      return cycleSheet();
    case "btsheet":
      return btSheet();
    case "seenedit":
      return seenEditSheet(id);
    case "seenadd":
      return consumedSheet(id || undefined);
    case "qago":
      return quickAddGo(id);
    case "homeorg":
      return homeOrgSheet();
    case "hjday":
      N.jdate = id < today() ? id : null;
      return go({ tab: "plus", more: "journal", jtab: "journal" });
    case "pushsheet":
      return void pushSheet();
    case "consumed":
      return consumedSheet();
    case "unconsume": {
      // Erreur : retiré de la journée. Ajouté par là (prevStatus « + ») → supprimé ; sinon il reprend son statut d'avant.
      const i = find("listItems", id);
      if (!i) return;
      unlogSeen(itemLabel(i.text));
      if (i.prevStatus === "+") remove("listItems", id);
      else patch("listItems", id, { status: i.prevStatus || statusesOf(find("lists", i.listId))[0], doneAt: undefined, prevStatus: undefined });
      return toast(`« ${itemLabel(i.text)} » retiré d’aujourd’hui`);
    }
    case "pastopen":
      return pastStart();
    case "scanqr":
      return void scanQr();
    case "pastelink":
      return void pasteLink();
    case "pastfinger":
      return void pastFinger();
    case "pastchange":
      return pastStart(true);
    case "pastcancel":
      PJ.mode = null;
      PJ.err = "";
      PJ.buf = "";
      return render();
    case "pastlock":
      PJ.open = false;
      PJ.mode = null;
      return render();
    case "pinkey":
      return pinDigit(id);
    case "yearmonth":
      return go({ more: "mois", rmonth: id, project: null });
    case "ryear":
      N.ryear = id === "0" ? today().slice(0, 4) : String(Number(N.ryear || today().slice(0, 4)) + Number(id));
      return render();
    case "rmonth":
      N.rmonth = id === "0" ? today().slice(0, 7) : addMonths(`${N.rmonth || today().slice(0, 7)}-01`, Number(id)).slice(0, 7);
      return render();
    case "addpin":
      return pinSheet(find("projects", N.project));
    case "addphoto":
      return;
    case "eclear":
      return go({ q: "" }, { replace: true });
    case "openshow-tab":
      askEps(id);
      return go({ from: N.tab, tab: "ecrans", show: id, season: null });
    case "goto-ecrans":
      return go({ tab: "ecrans", etab: id, show: null });
    case "more":
      if (id === "journal" || id === "journee") return go({ more: "journal", jtab: id });
      // Accueil → la page du jour dans le Journal.
      if (id === "journal-page") return go({ tab: "plus", more: "journal", jtab: "journal" });
      if (id === "images") return go({ tab: "plus", more: "journal", jtab: "images", immonth: null });
      if (id === "projets" || id === "appart") return go({ more: "projets", ptab: id, project: null });
      if (id === "mois") return go({ more: "mois", rmonth: today().slice(0, 7), project: null });
      if (id === "annee") return go({ more: "annee", ryear: today().slice(0, 4), project: null });
      if (id === "look") return go({ more: "look", project: null });
      if (id === "reglages") return go({ tab: "plus", more: "reglages", project: null });
      if (id === "sync") return sync();
      if (id === "logout") return confirm("Déconnecter ce téléphone ? Tout reste dans Bujo ; il faudra relier le téléphone de nouveau.") && forgetAll();
      return;
    case "etab":
      if (id === "soiree") (SO.started = false), (SO.round = 1);
      return go({ etab: id, show: null }, { replace: true });
    case "openshow":
      askEps(id);
      return go({ show: id, season: null });
    case "season":
      N.season = Number(id);
      saveNav();
      return render();
    case "eptick": {
      const sh = find("screen", N.show);
      const e = epsOf(sh ?? {}).find((x) => x.season === Number(el.dataset.s) && x.number === Number(el.dataset.n));
      if (!sh || !e) return;
      if (isSeen(sh, e)) return epAct(sh, e, "unwatch");
      epAct(sh, e, "watch");
      return askPrevious(sh, e);
    }
    case "ep":
      return episodeSheet(find("screen", N.show), el.dataset.s, el.dataset.n);
    case "seasonall":
      return seasonAll(find("screen", N.show), Number(id));
    case "movie":
      return movieSheet(find("screen", id));
    case "look":
      // Choisir un style ou un thème à la main : on quitte l'ambiance.
      return setLook({ [el.dataset.k]: el.dataset.k === "size" ? Number(el.dataset.v) : el.dataset.v, ...(["style", "theme"].includes(el.dataset.k) ? { amb: undefined } : {}) });
    case "look-reset":
      LOOK = { style: "nuit", theme: "", bg: "", title: "", script: "", text: "", size: 1 };
      lsSet(LOOK_KEY, LOOK);
      return render();
    case "todomoment":
      return momentSheet(find("todos", id));
    case "docksheet":
      return dockSheet();
    case "safe-reset":
      try {
        localStorage.removeItem(LOOK_KEY);
        localStorage.removeItem("bujo-poche-nav");
      } catch {
        /* rien à effacer */
      }
      LOOK = { theme: "", bg: "", title: "", script: "", text: "", size: 1 };
      return location.reload();
    case "safe-home":
      N.jsel = null;
      return go({ tab: "jour", list: null, show: null, project: null, more: null, editing: false }, { replace: true });
    case "quickadd":
      return quickAddSheet();
    case "jsel":
      N.jsel = id === today() ? null : id;
      return render();
    case "jweek":
      N.jsel = addDays(N.jsel || today(), Number(id));
      return render();
    case "sync":
      return sync();
    // Aujourd'hui
    case "todo": {
      const x = find("todos", id);
      if (x) (vibrate(), !x.done && sparkle(el), patch("todos", id, { done: !x.done, doneAt: !x.done ? t : undefined }), celebrate(id));
      return;
    }
    case "deltodo":
      return remove("todos", id);
    case "todotext": {
      const x = find("todos", id);
      if (x)
        openSheet(
          "Modifier la tâche",
          `${fld("Texte", `<input name="text" value="${esc(x.text)}" required autofocus />`)}
           ${fld("Quand", radios("when", [["", "Sans date"], ["today", "Aujourd’hui"], ["tomorrow", "Demain"], ["date", "Autre jour"]], !x.day ? "" : x.day === t ? "today" : x.day === addDays(t, 1) ? "tomorrow" : "date"))}
           ${fld("Autre jour", `<input type="date" name="day" value="${esc(x.day ?? "")}" />`)}`,
          {
          submit: (f) => patch("todos", id, { text: f.text.trim(), day: f.when === "today" ? t : f.when === "tomorrow" ? addDays(t, 1) : f.when === "date" ? f.day || x.day || t : undefined }),
          del: () => remove("todos", id),
        });
      return;
    }
    case "mood": {
      const day = el.dataset.day || t;
      const entry = coll("journal").filter((j) => j.date === day).sort((a, b) => b.createdAt - a.createdAt)[0];
      const m = Number(id);
      vibrate();
      const meme = el.dataset.meme || undefined;
      if (entry) patch("journal", entry.id, entry.mood === m ? { mood: undefined, meme: undefined } : { mood: m, meme });
      else put("journal", { id: uid(), date: day, mood: m, meme, text: "", createdAt: Date.now() });
      return;
    }
    case "jdate":
      return openJDay(id);
    case "memes":
      return memesSheet();
    case "song":
      return songSheet(id || today());
    case "musique":
      return go({ tab: "plus", more: "musique", project: null });
    case "vulu":
      return go({ tab: "plus", more: "vulu", project: null });
    case "vlnote":
      return vlNoteSheet(id);
    case "vlmovie": {
      const x = find("screen", id);
      if (!x) return;
      movieAct(x, "watch");
      toast(`✓ « ${x.title} » vu aujourd’hui`);
      return;
    }
    case "vlitem": {
      const it = find("listItems", id);
      const l = it && find("lists", it.listId);
      if (!l) return;
      vibrate();
      patch("listItems", it.id, { status: finalOf(l), doneAt: t, prevStatus: it.status ?? "" });
      logConsumed(l, it.text, it, t);
      toast(`✓ « ${itemLabel(it.text)} » ajouté à aujourd’hui`);
      return;
    }
    case "soir":
      return soirSheet();
    case "jbweek": {
      const cur = N.jdate || today();
      const next = addDays(cur, Number(id));
      return openJDay(next > today() ? today() : next);
    }
    case "journal-day":
      return entrySheet(coll("journal").filter((j) => j.date === id).sort((a, b) => b.createdAt - a.createdAt)[0], id);
    case "journal-today":
      return entrySheet(coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0]);
    case "epseen": {
      const t = find("screen", id);
      if (!t?.next) return;
      vibrate();
      return epAct(t, { season: t.next.season, number: t.next.number }, "watch");
    }
    case "maintdone":
      vibrate();
      return patch("maintenance", id, { last: t, next: undefined });
    case "maint":
      return maintSheet(find("maintenance", id));
    case "newmaint":
      return maintSheet();
    // Agenda
    case "month": {
      const d = addMonths(`${N.month}-01`, Number(id));
      return go({ month: d.slice(0, 7), aday: d.slice(0, 7) === t.slice(0, 7) ? t : d }, { replace: true });
    }
    case "aday":
      if (id.slice(0, 7) !== N.month) N.month = id.slice(0, 7);
      N.aday = id;
      return render();
    case "agenda-today":
      return go({ month: t.slice(0, 7), aday: t }, { replace: true });
    case "event":
      return eventSheet(find("events", id));
    case "mark": {
      const m = markOf(N.aday);
      const cur = m?.marks ?? [];
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      vibrate();
      if (!next.length) return m && remove("dayMarks", m.id);
      return put("dayMarks", { ...(m ?? { id: dayMarkId(N.aday), date: N.aday }), marks: next, noWork: next.includes("malade") ? m?.noWork : undefined });
    }
    case "nowork": {
      const m = markOf(N.aday);
      if (m) patch("dayMarks", m.id, { noWork: el.checked });
      return;
    }
    case "newevent":
      return eventSheet();
    // Listes
    case "imsrc":
      N.imsrc = id || "";
      return render();
    case "immonth":
      N.immonth = id || null;
      render();
      return window.scrollTo({ top: 0, behavior: "smooth" });
    case "imgopen":
      return imgOpenSheet(id);
    case "openlist":
      if (id === "@soiree") (SO.started = false), (SO.round = 1);
      return go({ list: id, editing: false });
    case "gplus": {
      const it = find("listItems", id);
      const l = it && find("lists", it.listId);
      if (!it || !l) return;
      vibrate();
      const st = it.status || statusesOf(l)[0];
      return patch("listItems", id, st === "À revoir" ? { status: finalOf(l) } : isFinished(l, st) ? { status: "À revoir" } : { status: finalOf(l), doneAt: today() });
    }
    case "soiree-kind":
      SO.kind = id;
      soireeStart();
      return render();
    case "soiree-again":
      SO.round = 1;
      soireeStart();
      return render();
    case "soiree-round":
      SO.round++;
      Object.assign(SO, { pool: shuffled(SO.maybe), maybe: [], idx: 0, winner: null });
      return render();
    case "soiree-more":
      soireeBatch(false);
      return render();
    case "soiree-pick":
      SO.winner = SO.maybe[0];
      return render();
    case "soiree-draw":
      SO.winner = (SO.maybe.length ? SO.maybe : soireePool().map((i) => i.id))[Math.floor(Math.random() * (SO.maybe.length || soireePool().length))];
      return render();
    case "soiree-seen": {
      const w = find("listItems", SO.winner);
      const l = w && find("lists", w.listId);
      if (w && l) patch("listItems", w.id, { status: finalOf(l), doneAt: today() });
      SO.round = 1;
      soireeStart();
      return render();
    }
    case "swipe":
      return flyAway(id, () => (isSoiree() ? soireeChoose(id === "yes") : decideCard(id)));
    case "seen":
      return seenSheet();
    case "edit":
      N.editing = !N.editing;
      return render();
    case "item": {
      if (N.editing) return checkItemSheet(find("listItems", id));
      const x = find("listItems", id);
      if (x) (vibrate(), !x.done && el.classList.contains("tick") && sparkle(el), patch("listItems", id, { done: !x.done, checkedAt: !x.done ? today() : undefined }), !x.done && toast("✓ Noté dans ta journée"));
      return;
    }
    case "delitem":
      return remove("listItems", id);
    case "uncheck":
      for (const x of coll("listItems").filter((i) => i.listId === N.list && i.done)) patch("listItems", x.id, { done: false, checkedAt: undefined });
      return;
    case "clearchecked": {
      const ids = coll("listItems").filter((i) => i.listId === N.list && i.done).map((i) => i.id);
      if (ids.length && confirm(`Retirer les ${ids.length} éléments cochés ?`)) remove("listItems", ids);
      return;
    }
    case "gfilter":
      N.gfilter = { ...N.gfilter, [N.list]: id };
      saveNav();
      render();
      // On revient en haut des affiches pour voir tout de suite le changement.
      if ((document.querySelector(".gallery")?.getBoundingClientRect().top ?? 0) < 0) document.querySelector("main .filters")?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    case "askq":
      askSearch(id, N.q);
      N.q = "";
      return render();
    case "dropask": {
      const ids = [id, ...resultsOf(id).map((c) => c.id)];
      remove("deck", ids);
      return render();
    }
    case "photo":
      return photoSheet(find("photos", id));
    case "phfav":
      N.phfav = id === "1";
      return render();
    case "amb": {
      const a = AMBIANCES.find((x) => x.k === id);
      if (!a) return;
      return setAmb({ hue: a.hue, warm: a.warm, night: a.night, vivid: a.vivid, k: a.k }, { title: a.font });
    }
    case "amb-off":
      return setLook({ amb: undefined, style: LOOK.ambStyle ?? LOOK.style });
    case "duo": {
      const d = FONT_DUOS.find((x) => x.k === id);
      if (d) setLook({ title: d.title, text: d.text });
      return;
    }
    case "look-colors-reset": {
      const st = styleOf();
      const colors = { ...(LOOK.colors ?? {}) };
      delete colors[st];
      return setLook({ colors });
    }
    case "newsok":
      lsSet("bujo-poche-news", NEWS_ID);
      return render();
    case "datedphotos":
      return openSheet(
        "Photos d’un autre jour",
        `<p class="fine">Pour tes rétrospectives et les souvenirs de l’accueil.</p>
         ${uiRows([uiRow("day", "Le jour", `<input type="date" name="day" value="${addDays(today(), -1)}" max="${today()}" aria-label="Jour des photos" />`)])}
         <label class="evc"><input type="checkbox" name="own" /><span>📷 Garder la date de chaque photo (quand le téléphone la connaît)</span></label>
         <label class="btn wide">🖼 Choisir les photos<input type="file" accept="image/*" multiple data-act="datedpick" hidden /></label>`,
        { sync: (form) => uiSum(form, "day", form.own.checked ? "date de chaque photo" : calLabel(form.day.value || today()).replace(/^\S+ /, "")) },
      );
    case "gifttab":
      lsSet("bujo-poche-gifttab", id);
      return render();
    case "opengift":
      lsSet("bujo-poche-gift", today());
      vibrate();
      return render();
    case "phpage":
      N.jdate = id && id < today() ? id : null;
      return go({ tab: "plus", more: "journal", jtab: "journal" });
    case "pickseen": {
      const c = find("deck", id);
      const a = c && find("deck", c.ask);
      const it = a && find("listItems", a.seenItem);
      if (!c || !it) return;
      patch("listItems", it.id, { text: c.title, meta: c.meta ?? it.meta, ref: c.ref ?? it.ref, bingers: c.bingers ?? it.bingers, image: c.image ?? it.image });
      remove("deck", [a.id, ...resultsOf(a.id).map((x) => x.id)]);
      vibrate();
      toast(`✓ Fiche ajoutée : ${c.title}`);
      return render();
    }
    case "lsclear":
      LSR = { source: null, q: "", items: null, err: "" };
      return render();
    case "lspick": {
      const c = Array.isArray(LSR.items) ? LSR.items[Number(id)] : null;
      const l = c && targetList(LSR.source);
      if (!c || !l) return;
      const dup = coll("listItems").find((i) => i.listId === l.id && ((c.bingers && i.bingers === c.bingers) || fold(i.text) === fold(c.title)));
      if (!dup) put("listItems", { id: uid(), listId: l.id, text: c.title, ...(c.meta ? { meta: c.meta } : {}), ...(c.ref ? { ref: c.ref } : {}), ...(c.bingers ? { bingers: c.bingers } : {}), ...(c.img ? { image: c.img } : {}), status: statusesOf(l)[0], order: Date.now() });
      vibrate();
      toast(dup ? `Déjà dans ${l.name}` : `✓ Ajouté à ${l.name}`);
      LSR = { source: null, q: "", items: null, err: "" };
      return render();
    }
    case "pickres": {
      const c = find("deck", id);
      const l = c && targetList(c.source);
      if (!c || !l) return;
      // Déjà dans la liste (même fiche Bingers) : on ne l'ajoute pas deux fois.
      const dup = coll("listItems").find((i) => i.listId === l.id && ((c.bingers && i.bingers === c.bingers) || fold(i.text) === fold(c.title)));
      if (!dup) put("listItems", { id: uid(), listId: l.id, text: c.title, meta: c.meta, ref: c.ref, bingers: c.bingers, image: c.image, status: statusesOf(l)[0], order: Date.now() });
      vibrate();
      toast(dup ? `Déjà dans ${l.name}` : `✓ Ajouté à ${l.name}`);
      remove("deck", [c.ask, ...resultsOf(c.ask).map((x) => x.id)]);
      return render();
    }
    case "gmore": {
      const f = N.gfilter[N.list] ?? "";
      const n = GMORE.list === N.list && GMORE.f === f ? GMORE.n : 40;
      Object.assign(GMORE, { list: N.list, f, n: n + 40 });
      return render();
    }
    case "gitembook": {
      const it = find("listItems", id);
      return it && galleryItemSheet(find("lists", it.listId), it);
    }
    case "gitem":
      return isGiftList(find("lists", N.list)) ? giftItemSheet(find("lists", N.list), find("listItems", id)) : galleryItemSheet(find("lists", N.list), find("listItems", id));
    case "newgitem":
      return isGiftList(find("lists", N.list)) ? giftItemSheet(find("lists", N.list)) : galleryItemSheet(find("lists", N.list));
    case "gstep": {
      const i = find("listItems", id);
      if (!i) return;
      vibrate();
      return patch("listItems", id, { status: el.dataset.s, doneAt: el.dataset.s === "Offert" ? i.doneAt ?? today() : undefined });
    }
    case "gfrefund": {
      const l = find("lists", id);
      if (!l) return;
      vibrate();
      const g = l.gift ?? {};
      return put("lists", { ...l, gift: { ...g, settled: [...(g.settled ?? []), { id: uid(), from: el.dataset.from, to: el.dataset.to, amount: Number(el.dataset.amt), at: today() }] } });
    }
    // Journal
    case "jtab":
      return go({ jtab: id }, { replace: true });
    case "jmonth":
      N.jmonth = id;
      return render();
    case "jday":
      N.jday = id === "0" ? t : addDays(N.jday, Number(id));
      return render();
    case "newlog":
      return logSheet(null, id || t);
    case "log":
      return logSheet(find("dayLogs", id));
    case "newentry":
      return entrySheet();
    case "entry":
      return entrySheet(find("journal", id));
    // Projets
    case "ptab":
      return go({ ptab: id, project: null }, { replace: true });
    case "project":
      N.pview = null;
      return go({ project: id });
    case "pview":
      N.pview = id;
      return render();
    case "step": {
      const p = find("projects", N.project);
      if (!p) return;
      const s = p.steps.find((x) => x.id === id);
      if (el.tagName === "SPAN") return stepSheet(p, s);
      vibrate();
      return put("projects", { ...p, steps: p.steps.map((x) => (x.id === id ? { ...x, done: !x.done } : x)) });
    }
    case "delstep": {
      const p = find("projects", N.project);
      if (p) put("projects", { ...p, steps: p.steps.filter((x) => x.id !== id) });
      return;
    }
  }
});
// Page du jour écrite sur l'accueil : enregistrée un instant après la dernière touche (la même page que dans le Journal).
let homeJournalTimer = 0;
function saveHomeJournal(text) {
  const t = today();
  const mine = coll("journal").filter((j) => j.date === t).sort((a, b) => b.createdAt - a.createdAt)[0];
  if (mine) {
    if (mine.text !== text) patch("journal", mine.id, { text });
  } else if (text.trim()) put("journal", { id: uid(), date: t, text, createdAt: Date.now() });
  const s = document.getElementById("hm-jsaved");
  if (s) s.textContent = "✓ enregistré";
}
$app.addEventListener("input", (e) => {
  if (e.target.dataset.k === "home-journal") {
    clearTimeout(homeJournalTimer);
    const text = e.target.value;
    homeJournalTimer = setTimeout(() => saveHomeJournal(text), 700);
    return;
  }
  if (e.target.dataset.act === "esearch") {
    N.q = e.target.value;
    render();
  }
});
// Mes couleurs : aperçu en direct pendant le choix, enregistrées quand le sélecteur se ferme.
$app.addEventListener("input", (e) => {
  const ak = e.target.dataset?.amb;
  if (ak && LOOK.amb) {
    const st = { ...LOOK.amb, [ak]: Number(e.target.value), ...(ak === "hue" ? { photo: undefined, k: undefined } : {}) };
    const p = genPalette(st);
    const r = document.documentElement.style;
    for (const [k, v] of Object.entries({ "--bg": p.bg, "--surface": p.surface, "--ink": p.ink, "--muted": p.muted, "--accent": p.accent, "--accent-text": p.accentText, "--line": p.line })) r.setProperty(k, v);
    p.pops.forEach((c, i) => r.setProperty(`--pop${i + 1}`, c));
    return;
  }
  const k = e.target.dataset?.lookcolor;
  if (k) document.documentElement.style.setProperty(`--${k}`, e.target.value);
});
$app.addEventListener("change", (e) => {
  if (e.target.dataset.amb && LOOK.amb) {
    const ak = e.target.dataset.amb;
    return setAmb({ ...LOOK.amb, [ak]: Number(e.target.value), ...(ak === "hue" ? { photo: undefined, k: undefined } : {}) });
  }
  if (e.target.dataset.act === "ambphoto" && e.target.files?.[0]) {
    const f = e.target.files[0];
    e.target.value = "";
    return void ambPhoto(URL.createObjectURL(f));
  }
  if (e.target.dataset.lookcolor) {
    const st = styleOf();
    if (!st) return;
    return setLook({ colors: { ...(LOOK.colors ?? {}), [st]: { ...(LOOK.colors?.[st] ?? {}), [e.target.dataset.lookcolor]: e.target.value } } });
  }
  if (e.target.dataset.actChange === "jdate" && e.target.value) return openJDay(e.target.value);
  if (e.target.dataset.act === "dayphotos") {
    void addDayPhotos(e.target.files, e.target.dataset.day);
    e.target.value = "";
    return;
  }
  if (e.target.dataset.act === "addphoto") {
    const p = find("projects", N.project);
    const f = e.target.files?.[0];
    if (p && f) photoToBoard(p, f);
    e.target.value = "";
    return;
  }
  if (e.target.dataset.actChange === "jmonth" && e.target.value) {
    N.jmonth = e.target.value;
    return render();
  }
  if (e.target.dataset.act === "pnotes") {
    const p = find("projects", N.project);
    if (p && p.notes !== e.target.value) put("projects", { ...p, notes: e.target.value });
  }
});

$app.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const act = f.dataset.act;
  if (act === "connect") return doConnect(f);
  if (act === "pastpw") {
    const okPw = await checkPassword(f.pw.value);
    if (!okPw) {
      PJ.err = "Mot de passe incorrect.";
      return render();
    }
    pinOk();
    return render();
  }
  const raw = f.t?.value ?? "";
  if (act === "askfind") {
    f.t.value = ""; // vidé avant : la page se redessine dès que la demande est enregistrée
    askSearch(f.dataset.src, raw);
    return render();
  }
  const parts = raw.split(/\n|,(?=\s*\S)/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return;
  if (act === "additem") {
    let order = Math.max(0, ...coll("listItems").filter((i) => i.listId === N.list).map((i) => i.order ?? 0)) + 1;
    for (const text of parts) put("listItems", { id: uid(), listId: N.list, text, done: false, order: order++ });
  } else if (act === "addtodo") {
    for (const text of parts) put("todos", { id: uid(), text, done: false, ...(f.dataset.day ? { day: f.dataset.day === "1" ? today() : f.dataset.day } : {}) });
  } else if (act === "addstep") {
    const p = find("projects", N.project);
    if (p) put("projects", { ...p, steps: [...(p.steps ?? []), ...parts.map((text) => ({ id: uid(), text, done: false }))] });
  }
  const k = f.t.dataset.k;
  f.t.value = "";
  render(); // l'ajout apparaît tout de suite (le redessin attendait la fin de la saisie)
  setTimeout(() => {
    const input = $app.querySelector(`[data-k="${k}"]`);
    if (input) (input.value = ""), input.focus();
  }, 0);
});

// ---------- Connexion ----------
function renderSetup() {
  const hash = new URLSearchParams(location.hash.slice(1));
  let fromQr = null;
  try {
    if (hash.get("c")) fromQr = JSON.parse(unb64url(hash.get("c")));
  } catch {
    fromQr = null;
  }
  const known = S.cfg && !S.key;
  $app.innerHTML = `
    <div class="setup lock-pastel">
      <div class="lp-bg" aria-hidden="true"><span class="lp-blob b1"></span><span class="lp-blob b2"></span><span class="lp-blob b3"></span><span class="lp-blob b4"></span><span class="lp-blob b5"></span><span class="lp-star s1">✦</span><span class="lp-star s2">✦</span><span class="lp-star s3">✦</span><span class="lp-star s4">✦</span></div>
      <form class="card lp-card" data-act="connect">
        <div class="lp-head"><h1>Bujo</h1><span class="lp-script">dans ma poche</span><small>${known ? "Bon retour" : "Bienvenue"} · ${esc(new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }))}</small></div>
        ${S.relink ? `<p class="note">${esc(S.relink)}</p>` : ""}
        ${
          fromQr || known
            ? `<p>Entrez le <b>mot de passe du téléphone</b> choisi dans Bujo (Réglages → Téléphone).</p>${
                NATIVE && !fromQr
                  ? `<details class="qr-again"><summary>Mot de passe refusé ? ${CAN_SCAN ? "Scanner le QR code" : "Coller le lien du QR code"}</summary>
                       <p class="fine">Sur l’ordinateur : Réglages → Téléphone → Relier mon téléphone.${CAN_SCAN ? "" : " Scannez le QR code avec l’appareil photo, appuyez sur <b>Copier</b>, puis collez ici."}</p>
                       ${CAN_SCAN ? `<button type="button" class="btn wide qr-scan" data-act="scanqr">📷 Scanner le QR code</button>` : ""}<div class="qr-paste"><input name="link" placeholder="${CAN_SCAN ? "Ou coller le lien du QR code" : "Coller le lien du QR code"}" autocapitalize="off" autocomplete="off" /><button type="button" class="btn" data-act="pastelink">Coller</button></div>
                     </details>`
                  : ""
              }`
            : NATIVE
            ? `<p>Dans Bujo sur l’ordinateur : <b>Réglages → Téléphone → Relier mon téléphone</b>.</p>
               ${CAN_SCAN ? "" : `<ol class="fine qr-steps"><li>Scannez le QR code avec l’appareil photo (ou Google Lens).</li><li>Appuyez sur <b>Copier</b> le lien (ou appui long sur le lien), sans l’ouvrir.</li><li>Revenez ici et collez-le.</li></ol>`}
               ${CAN_SCAN ? `<button type="button" class="btn wide qr-scan" data-act="scanqr">📷 Scanner le QR code</button>` : ""}<div class="qr-paste"><input name="link" placeholder="${CAN_SCAN ? "Ou coller le lien du QR code" : "Coller le lien du QR code"}" autocapitalize="off" autocomplete="off" /><button type="button" class="btn" data-act="pastelink">Coller</button></div>
               <details><summary>Ou relier à la main</summary>
                 <input name="owner" placeholder="Compte GitHub" autocapitalize="off" />
                 <input name="repo" placeholder="Dépôt des données (ex. bujo-donnees)" autocapitalize="off" />
                 <input name="token" placeholder="Clé d’accès GitHub" autocapitalize="off" />
               </details>`
            : `<p>Dans Bujo sur l’ordinateur : <b>Réglages → Téléphone → Relier mon téléphone</b>, puis scannez le QR code avec l’appareil photo.</p>
               <details><summary>Ou relier à la main</summary>
                 <input name="owner" placeholder="Compte GitHub" autocapitalize="off" />
                 <input name="repo" placeholder="Dépôt des données (ex. bujo-donnees)" autocapitalize="off" />
                 <input name="token" placeholder="Clé d’accès GitHub" autocapitalize="off" />
               </details>`
        }
        <input name="pw" type="password" placeholder="Mot de passe du téléphone" autocomplete="current-password" />
        <button class="primary">Ouvrir mon Bujo</button>
        <p class="err" hidden></p>
      </form>
      <p class="fine lp-foot">🔒 chiffré · GitHub ne voit qu’un contenu illisible</p>
    </div>`;
  $app.querySelector("form").__qr = fromQr;
}
/** Le lien du QR code collé (appli Android : on ne peut pas l'ouvrir dans l'appli) → compte, dépôt, clé. */
function qrFromLink(v) {
  const m = String(v || "").match(/[#&]c=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const q = JSON.parse(unb64url(m[1]));
    return q?.o && q?.r && q?.t ? q : null;
  } catch {
    return null;
  }
}
async function doConnect(f) {
  const err = f.querySelector(".err");
  const btn = f.querySelector("button.primary");
  err.hidden = true;
  btn.disabled = true;
  btn.textContent = "Ouverture…";
  try {
    const pw = f.pw.value;
    const linked = f.__qr ?? qrFromLink(f.link?.value);
    if (S.cfg && !linked) await reconnect(pw);
    else {
      const q = linked ?? { o: f.owner?.value.trim(), r: f.repo?.value.trim(), t: f.token?.value.trim() };
      if (!q.o || !q.r || !q.t) throw new Error(f.link?.value.trim() ? "Ce lien n’est pas celui du QR code de Bujo : recopiez-le en entier." : NATIVE ? "Collez d’abord le lien du QR code affiché par Bujo (Réglages → Téléphone)." : "Scannez le QR code affiché par Bujo (Réglages → Téléphone).");
      await connect({ owner: q.o, repo: q.r }, q.t, pw);
    }
    history.replaceState(null, "", location.pathname); // la clé d'accès ne reste pas dans l'adresse
    AL.locked = false; // le mot de passe complet vient d'être tapé
    render();
  } catch (ex) {
    err.textContent = ex instanceof TypeError ? "Pas de connexion Internet pour la première ouverture." : ex.message;
    err.hidden = false;
    btn.disabled = false;
    btn.textContent = "Ouvrir mon Bujo";
  }
}

/** Scanne le QR code de l'ordinateur avec l'appareil photo, dans l'appli. */
async function scanQr() {
  const input = $app.querySelector('input[name="link"]');
  if (!input) return;
  try {
    const r = await plug("CapacitorBarcodeScanner").scanBarcode({ hint: 0, scanInstructions: "Visez le QR code affiché par Bujo sur l’ordinateur", scanButton: false, scanText: " ", cameraDirection: 1, scanOrientation: 3 });
    const text = String(r?.ScanResult || "").trim();
    if (!text) return;
    input.value = text;
    const ok = !!qrFromLink(text);
    input.classList.toggle("ok", ok);
    if (!ok) return void toast("Ce QR code n’est pas celui de Bujo (Réglages → Téléphone sur l’ordinateur).");
    vibrate();
    toast("✓ QR code lu : tapez le mot de passe du téléphone");
    $app.querySelector('input[name="pw"]')?.focus();
  } catch (e) {
    if (!/cancel|annul/i.test(String(e?.message || e))) toast("L’appareil photo n’a pas pu s’ouvrir : autorisez-le pour Bujo dans les réglages du téléphone.");
  }
}
async function pasteLink() {
  const input = $app.querySelector('input[name="link"]');
  if (!input) return;
  try {
    const t = await navigator.clipboard.readText();
    if (t) input.value = t.trim();
  } catch {
    // presse-papiers non lisible : appui long dans le champ → Coller
  }
  if (!input.value) return void (input.focus(), toast("Appui long dans le champ, puis « Coller »."));
  input.classList.toggle("ok", !!qrFromLink(input.value));
  $app.querySelector('input[name="pw"]')?.focus();
}

// ---------- Raccourcis de l'icône (appui long sur Android) et pastille ----------
/** « ?ouvrir=… » : ouvre directement un écran ou une fenêtre, puis nettoie l'adresse. */
function openFromShortcut() {
  const what = new URLSearchParams(location.search).get("ouvrir");
  if (!what || !S.data) return;
  history.replaceState(history.state, "", location.pathname);
  if (what === "tache") return go({ tab: "jour" }, { replace: true }), newTodoSheet();
  if (what === "agenda") return go({ tab: "agenda" }, { replace: true });
  if (what === "soiree") return (SO.started = false), go({ tab: "ecrans", etab: "soiree", show: null }, { replace: true });
  if (what === "courses") {
    const l = [...coll("lists")].filter((x) => x.kind !== "gallery").sort(byOrder);
    const c = l.find((x) => /course/i.test(fold(x.name))) ?? l[0];
    return go({ tab: "listes", list: c?.id ?? null }, { replace: true });
  }
}
/** Pastille sur l'icône : les tâches du jour qui restent (si le téléphone le permet). */
let lastBadge = -1;
function updateBadge() {
  if (!S.data || !("setAppBadge" in navigator)) return;
  const t = today();
  const n = coll("todos").filter((x) => !x.done && x.day && x.day <= t).length;
  if (n === lastBadge) return;
  lastBadge = n;
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge?.())?.catch?.(() => {});
}

// ---------- Démarrage ----------
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  bind(renderSoft, refreshStatus);
  await restore();
  render();
  history.replaceState({ bujo: navSnap(), idx: 0 }, "");
  openFromShortcut();
  if (S.key) sync();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && (sync(), void checkUpdate()));
  setTimeout(() => void checkUpdate(), 4000);
  window.addEventListener("online", () => sync());
  setInterval(() => document.visibilityState === "visible" && sync(), 30000);
}
start();
