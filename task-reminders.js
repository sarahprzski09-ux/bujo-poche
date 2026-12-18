// Rappels des tâches (le même calcul sur l'ordinateur et dans l'appli Android).
// - Le matin (9 h par défaut), s'il y a des tâches ce jour-là (et celles en retard, le jour même).
// - À l'heure choisie, pour une tâche placée dans le fil de la journée.

const addDaysIso = (iso, n) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const atTime = (d, hm) => new Date(`${d}T${hm}:00`).getTime();
const hmOf = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * @param {{ id: string, text: string, done: boolean, day?: string, pos?: number }[]} todos
 * @param {string} today AAAA-MM-JJ
 * @param {{ days?: number, morning?: string, now?: number }} [o]
 */
export function taskReminders(todos, today, o = {}) {
  const days = o.days ?? 14;
  const morning = o.morning || "09:00";
  const now = o.now ?? Date.now();
  const open = (todos ?? []).filter((t) => !t.done && t.day);
  const out = [];
  for (let i = 0; i <= days; i++) {
    const d = addDaysIso(today, i);
    // Celles en retard comptent aussi aujourd'hui et demain matin (l'appli ne recalcule qu'à l'ouverture).
    const list = open.filter((t) => (i <= 1 ? t.day <= d : t.day === d));
    if (list.length) {
      const names = list.slice(0, 3).map((t) => t.text.trim()).join(" · ");
      const late = list.filter((t) => t.day < d).length;
      out.push({
        id: `taches:${d}`,
        at: atTime(d, morning),
        title: `☐ ${list.length} tâche${list.length > 1 ? "s" : ""} aujourd’hui`,
        body: `${names}${list.length > 3 ? ` · +${list.length - 3}` : ""}${late ? ` (dont ${late} en retard)` : ""}`,
      });
    }
    for (const t of list) if (t.day === d && typeof t.pos === "number") out.push({ id: `tache:${t.id}:${d}`, at: atTime(d, hmOf(t.pos)), title: `☐ ${t.text.trim()}`, body: "C’est l’heure prévue" });
  }
  return out.filter((r) => r.at > now - 60_000);
}
