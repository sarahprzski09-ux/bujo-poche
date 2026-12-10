// Bujo — agenda : domaines (facultatifs, plusieurs possibles), motifs des bulles et couleurs en plus.
// Partagé par l'application (ordinateur) et l'appli du téléphone.

export const DOMAINS = [
  { k: "ortho", label: "Ortho", icon: "🗣️" },
  { k: "sante", label: "Santé", icon: "🩺" },
  { k: "maison", label: "Maison", icon: "🏡" },
  { k: "papiers", label: "Papiers", icon: "🗂️" },
  { k: "travail", label: "Travail", icon: "💼" },
  { k: "proches", label: "Proches", icon: "💌" },
  { k: "sorties", label: "Sorties", icon: "🎟️" },
  { k: "creatif", label: "Créatif", icon: "🎨" },
  { k: "sport", label: "Sport", icon: "🧘" },
  { k: "voyage", label: "Voyage", icon: "✈️" },
  { k: "argent", label: "Argent", icon: "💶" },
  { k: "beaute", label: "Beauté", icon: "💅" },
  { k: "repos", label: "Repos", icon: "☁️" },
];
export const domainIcons = (ks) => (ks ?? []).map((k) => DOMAINS.find((d) => d.k === k)?.icon ?? "").join("");

/** Couleurs en plus des 6 du thème. */
export const EXTRA_COLORS = ["#B80950", "#e2482f", "#f28c38", "#e9b949", "#6fae7b", "#3e8e8a", "#4f7fd1", "#8a6fd1", "#d66fa8", "#a1785c", "#5b5b6b", "#2b1d1f"];

/** Motifs des bulles (dessinés par-dessus la couleur). */
const W = "rgba(255,255,255,.45)";
export const PATTERNS = [
  { k: "", label: "Uni", css: "none" },
  { k: "rayures", label: "Rayures", css: `repeating-linear-gradient(135deg, ${W} 0 4px, transparent 4px 9px)` },
  { k: "pois", label: "Pois", css: `radial-gradient(${W} 1.6px, transparent 1.9px) 0 0 / 8px 8px` },
  { k: "carreaux", label: "Vichy", css: `linear-gradient(90deg, ${W} 50%, transparent 0) 0 0 / 10px 10px, linear-gradient(${W} 50%, transparent 0) 0 0 / 10px 10px` },
  { k: "lignes", label: "Lignes", css: `repeating-linear-gradient(0deg, ${W} 0 1.5px, transparent 1.5px 6px)` },
  { k: "vagues", label: "Vagues", css: `radial-gradient(circle at 50% 0, transparent 4px, ${W} 4.5px 5.5px, transparent 6px) 0 0 / 12px 7px` },
  { k: "zigzag", label: "Zigzag", css: `linear-gradient(135deg, ${W} 25%, transparent 25%) -5px 0 / 10px 10px, linear-gradient(225deg, ${W} 25%, transparent 25%) -5px 0 / 10px 10px` },
  { k: "etoiles", label: "Étoiles", css: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14'%3E%3Cpath d='M7 1.5l1.5 3.6 3.9.3-3 2.5.9 3.8L7 9.6l-3.3 2.1.9-3.8-3-2.5 3.9-.3z' fill='rgba(255,255,255,.55)'/%3E%3C/svg%3E") 0 0 / 14px 14px` },
  { k: "coeurs", label: "Cœurs", css: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14'%3E%3Cpath d='M7 12S2 8.8 2 5.6A2.6 2.6 0 0 1 7 4.4a2.6 2.6 0 0 1 5 1.2C12 8.8 7 12 7 12z' fill='rgba(255,255,255,.55)'/%3E%3C/svg%3E") 0 0 / 14px 14px` },
];
export const patternCss = (k) => PATTERNS.find((p) => p.k === (k ?? ""))?.css ?? "none";

/** États du jour (petit bouton ⌄ sous chaque jour) : pour se souvenir et faire des statistiques plus tard. */
const BASE_MARKS = [
  { k: "vacances", label: "Vacances", icon: "🌴", off: true }, // le travail disparaît
  // Les bons moments
  { k: "belle", label: "Belle journée", icon: "✨", good: true },
  { k: "nouvelle", label: "Bonne nouvelle", icon: "🎉", good: true },
  { k: "fierte", label: "Fière de moi", icon: "🏆", good: true },
  { k: "productif", label: "Pic de productivité", icon: "⚡", good: true },
  { k: "biendormi", label: "Bien dormi", icon: "😌", good: true },
  { k: "balade", label: "Balade, nature", icon: "🌳", good: true },
  { k: "creative", label: "Journée créative", icon: "🎨", good: true },
  { k: "rire", label: "Fou rire", icon: "😂", good: true },
  { k: "sociale", label: "Journée sociale", icon: "🫶", good: true },
  { k: "famille", label: "Famille", icon: "🏡", good: true },
  { k: "decouverte", label: "Découverte", icon: "🧭", good: true },
  { k: "plaisir", label: "Je me suis fait plaisir", icon: "🎁", good: true },
  { k: "cocon", label: "Journée cocon", icon: "🧸", good: true },
  { k: "calme", label: "Calme, sereine", icon: "🧘", good: true },
  { k: "lecture", label: "Lecture", icon: "📚", good: true },
  { k: "cuisine", label: "Bien mangé, cuisine", icon: "🍳", good: true },
  { k: "soin", label: "Prendre soin de moi", icon: "🛁", good: true },
  { k: "soleil", label: "Beau temps", icon: "☀️", good: true },
  { k: "boulot", label: "Bonne journée de travail", icon: "💼", good: true },
  // Les jours plus durs
  { k: "malade", label: "Malade", icon: "🤒", askOff: true }, // propose de retirer le travail
  { k: "regles", label: "Règles", icon: "🩸" },
  { k: "fatigue", label: "Fatigue", icon: "😴" },
  { k: "migraine", label: "Migraine", icon: "🤕" },
  { k: "douleur", label: "Douleurs", icon: "🩹" },
  { k: "stress", label: "Stress", icon: "🌀" },
  { k: "sommeil", label: "Mauvaise nuit", icon: "🌙" },
];
/** Liste en usage (la même partout) : ceux de Bujo, plus les miens, rangés comme je veux. `hidden` : plus proposé. */
export const DAY_MARKS = BASE_MARKS.map((m) => ({ ...m }));
let markCfgKey = "";
/**
 * Mes états du jour : `custom` (ajoutés : k, label, icon), `cat` (k → "good" | "hard"), `hidden` (k cachés), `order` (k dans l'ordre).
 * Modifie DAY_MARKS sur place, pour que tout ce qui l'utilise suive.
 */
export function setMarkConfig(cfg) {
  const key = JSON.stringify(cfg ?? null);
  if (key === markCfgKey) return;
  markCfgKey = key;
  const cat = cfg?.cat ?? {};
  const hidden = new Set(cfg?.hidden ?? []);
  const custom = (cfg?.custom ?? []).filter((m) => m && m.k && m.label && !BASE_MARKS.some((b) => b.k === m.k));
  const ed = cfg?.edit ?? {};
  const list = [...BASE_MARKS, ...custom.map((m) => ({ k: m.k, label: String(m.label), icon: m.icon || "•", mine: true }))].map((m0) => {
    const m = { ...m0, icon: ed[m0.k]?.icon || m0.icon, label: ed[m0.k]?.label || m0.label };
    if (m.off) return { ...m, hidden: hidden.has(m.k) || undefined };
    const c = cat[m.k];
    return { ...m, good: c ? c === "good" : !!m.good, hidden: hidden.has(m.k) || undefined };
  });
  // Ordre choisi (glisser-déposer) ; les autres gardent leur place d'origine, après.
  const order = cfg?.order ?? [];
  const pos = (k, i) => {
    const o = order.indexOf(k);
    return o < 0 ? 1000 + i : o;
  };
  const sorted = list.map((m, i) => [m, pos(m.k, i)]).sort((a, b) => a[1] - b[1]).map(([m]) => m);
  DAY_MARKS.splice(0, DAY_MARKS.length, ...sorted);
}
/** Les états proposés dans les menus (sans les cachés). */
export const shownMarks = () => DAY_MARKS.filter((m) => !m.hidden);
export const markIcons = (ks) => (ks ?? []).map((k) => DAY_MARKS.find((m) => m.k === k)?.icon ?? "").join("");
/** Pas de travail ce jour-là : vacances, ou « malade » avec la case cochée. */
export const workOff = (m) => !!m && ((m.marks ?? []).includes("vacances") || (!!m.noWork && (m.marks ?? []).includes("malade")));
export const dayMarkId = (date) => `dm-${date}`;
