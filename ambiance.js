// Ambiances : une palette complète calculée à partir de quelques réglages simples.
// Partagé par le téléphone et l'ordinateur.
//   hue   : couleur de départ (0-359)
//   warm  : -1 froid … 0 … 1 chaud (la couleur glisse vers le bleu ou vers l'orangé)
//   night : 0 jour (fond clair) … 1 nuit (fond sombre)
//   vivid : 0 doux … 1 vif (couleurs vives plus ou moins saturées)

/** Les ambiances prêtes. `font` : clé de police de titre (la même sur le téléphone et l'ordinateur). */
export const AMBIANCES = [
  { k: "ete", label: "Matin d’été", sub: "doux et chaud", hue: 18, warm: 0.5, night: 0.04, vivid: 0.5, font: "gloock" },
  { k: "orage", label: "Nuit d’orage", sub: "sombre et calme", hue: 215, warm: -0.4, night: 0.92, vivid: 0.35, font: "instrument" },
  { k: "matcha", label: "Thé matcha", sub: "naturel", hue: 95, warm: 0.1, night: 0.1, vivid: 0.3, font: "lora" },
  { k: "bonbon", label: "Bonbon", sub: "vif et joyeux", hue: 335, warm: 0.2, night: 0.03, vivid: 0.95, font: "bagel-fat-one" },
  { k: "velours", label: "Velours", sub: "profond", hue: 318, warm: 0, night: 0.88, vivid: 0.6, font: "playfair-display" },
  { k: "kraft", label: "Carnet kraft", sub: "papier", hue: 32, warm: 0.3, night: 0.14, vivid: 0.18, font: "caveat" },
  { k: "lagon", label: "Lagon", sub: "frais", hue: 178, warm: -0.3, night: 0.08, vivid: 0.6, font: "comfortaa" },
  { k: "lavande", label: "Nuit lavande", sub: "douce et sombre", hue: 262, warm: 0, night: 0.84, vivid: 0.5, font: "fraunces" },
];

/** Duos de polices prêts : titre + texte. */
export const FONT_DUOS = [
  { k: "chic", label: "Carnet chic", title: "gloock", text: "lora" },
  { k: "bonbon", label: "Bonbon", title: "bagel-fat-one", text: "nunito" },
  { k: "moderne", label: "Moderne", title: "unbounded", text: "dm-sans" },
  { k: "main", label: "Fait main", title: "caveat", text: "patrick-hand" },
  { k: "magazine", label: "Magazine", title: "playfair-display", text: "lexend" },
  { k: "rond", label: "Tout rond", title: "comfortaa", text: "outfit" },
];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (h) => ((h % 360) + 360) % 360;

/** HSL (0-360, 0-100, 0-100) → #rrggbb */
export function hsl(h, s, l) {
  s = clamp(s, 0, 100) / 100;
  l = clamp(l, 0, 100) / 100;
  const k = (n) => (n + wrap(h) / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}

/** #rrggbb → [h, s, l] */
export function toHsl(hex) {
  const m = String(hex).replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

/** Clair (> 0.6) ou foncé : pour choisir un texte lisible sur une couleur. */
export function luma(hex) {
  const m = String(hex).replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** La teinte, poussée vers le chaud (35°) ou le froid (215°). */
function warmHue(h, warm) {
  const target = warm >= 0 ? 35 : 215;
  let d = wrap(target - h);
  if (d > 180) d -= 360;
  return wrap(h + d * Math.abs(warm) * 0.55);
}

/**
 * La palette complète d'une ambiance.
 * `photo` (facultatif) : des couleurs tirées d'une image, qui deviennent les couleurs vives.
 */
export function genPalette({ hue = 262, warm = 0, night = 0.85, vivid = 0.5, photo } = {}) {
  const h = warmHue(hue, warm);
  const dark = night >= 0.5;
  const bgL = dark ? lerp(20, 9, (night - 0.5) * 2) : lerp(97, 86, night * 2);
  const bgS = dark ? lerp(28, 34, vivid) : lerp(30, 70, vivid) * (1 - night);
  const bg = hsl(h, bgS, bgL);
  const surface = dark ? hsl(h, bgS * 0.9, bgL + 7) : hsl(h, bgS * 0.6, Math.min(100, bgL + (night < 0.2 ? 3 : 8)));
  const sidebar = dark ? hsl(h, bgS, bgL - 3) : hsl(h, bgS * 1.1, bgL - 4);
  const subtle = dark ? hsl(h, bgS * 0.8, bgL + 4) : hsl(h, bgS * 0.9, bgL - 6);
  const ink = dark ? hsl(h, 40, 93) : hsl(h, 35, 15);
  const muted = dark ? hsl(h, 16, 68) : hsl(h, 18, 40);
  const line = dark ? hsl(h, 18, bgL + 13) : hsl(h, 22, bgL - 11);
  const accent = hsl(h, lerp(48, 88, vivid), dark ? 70 : lerp(56, 50, vivid));
  const popS = lerp(40, 92, vivid);
  const popL = dark ? lerp(76, 66, vivid) : lerp(80, 62, vivid);
  let pops = [0, 38, 75, 150, 205, 290].map((d) => hsl(h + d, popS, popL));
  let acc = accent;
  if (photo?.length) {
    const ps = photo.map(toHsl).sort((a, b) => b[1] - a[1]);
    // Les couleurs de la photo, ramenées à une clarté qui se lit bien.
    pops = [...ps, ...ps].slice(0, 6).map(([ph, s], i) => hsl(ph + (i >= ps.length ? 25 : 0), clamp(s * lerp(0.7, 1.2, vivid), 25, 95), popL));
    acc = hsl(ps[0][0], clamp(ps[0][1], 45, 90), dark ? 70 : 50);
  }
  return { dark, bg, surface, sidebar, subtle, ink, muted, line, accent: acc, accentText: luma(acc) > 0.6 ? "#1b1530" : "#ffffff", pops };
}

/** Les réglages d'une ambiance prête (ou {} si inconnue). */
export const ambianceOf = (k) => AMBIANCES.find((a) => a.k === k) ?? null;

/**
 * Les couleurs marquantes d'une image (pixels RGBA).
 * Regroupe les pixels proches et garde jusqu'à 5 couleurs bien distinctes, les plus présentes et colorées d'abord.
 */
export function photoColors(data, max = 5) {
  const bins = new Map();
  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    b.n++;
    b.r += data[i];
    b.g += data[i + 1];
    b.b += data[i + 2];
    bins.set(key, b);
  }
  const cands = [...bins.values()]
    .map((b) => {
      const hex = "#" + [b.r, b.g, b.b].map((x) => Math.round(x / b.n).toString(16).padStart(2, "0")).join("");
      const [, s, l] = toHsl(hex);
      return { hex, score: b.n * (0.35 + s / 100) * (l > 8 && l < 94 ? 1 : 0.2) };
    })
    .sort((a, b) => b.score - a.score);
  const out = [];
  for (const c of cands) {
    const [h, s, l] = toHsl(c.hex);
    const far = out.every((o) => {
      const [h2, s2, l2] = toHsl(o);
      const dh = Math.min(Math.abs(h - h2), 360 - Math.abs(h - h2));
      return dh * (Math.min(s, s2) / 100) + Math.abs(l - l2) + Math.abs(s - s2) * 0.3 > 22;
    });
    if (far) out.push(c.hex);
    if (out.length >= max) break;
  }
  return out;
}

/** Réglages de départ pour une photo : la teinte de la couleur la plus vive. */
export function photoStart(colors, night = 0.1) {
  const ps = colors.map(toHsl).sort((a, b) => b[1] - a[1]);
  return { hue: Math.round(ps[0]?.[0] ?? 262), warm: 0, night, vivid: 0.55, photo: colors };
}
