// Mon cycle (partagé : ordinateur et téléphone) : calculé à partir des jours notés « Règles » (états du jour),
// en partant de mes réglages. Au début : la durée réglée à la main. Puis, à chaque nouvelles règles notées,
// la moyenne de mes vrais cycles prend le relais (complètement à partir de 3 cycles connus ; les 6 derniers comptent).

export const REGLES = "regles";
export const CYCLE_DEFAULT = { length: 28, period: 5 };

const pad = (n) => String(n).padStart(2, "0");
const dateOf = (iso) => new Date(iso + "T12:00:00");
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (iso, n) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
const daysBetween = (a, b) => Math.round((dateOf(b).getTime() - dateOf(a).getTime()) / 86400000);
const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/** Séries de jours notés « Règles » (un jour sans note au milieu ne coupe pas la série). */
export function periodsOf(marks) {
  const days = [...new Set((marks ?? []).filter((m) => m.marks?.includes(REGLES)).map((m) => m.date))].sort();
  const out = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (last && daysBetween(addDays(last.start, last.len - 1), d) <= 2) last.len = daysBetween(last.start, d) + 1;
    else out.push({ start: d, len: 1 });
  }
  return out;
}

/** Prévision : durée du cycle et des règles, prochaines règles, jour du cycle, jours prévus. */
export function computeCycle(marks, settings, today) {
  const manual = { length: settings?.length || CYCLE_DEFAULT.length, period: settings?.period || CYCLE_DEFAULT.period };
  const periods = periodsOf(marks);
  const gaps = periods
    .slice(1)
    .map((p, i) => daysBetween(periods[i].start, p.start))
    .filter((g) => g >= 18 && g <= 60)
    .slice(-6);
  // Règles : les séries terminées (pas celle en cours, encore incomplète).
  const lens = periods
    .filter((p) => daysBetween(p.start, today) >= p.len)
    .map((p) => p.len)
    .filter((l) => l >= 1 && l <= 10)
    .slice(-6);
  const blend = (base, real) => (real.length === 0 ? base : real.length < 3 ? Math.round((base * (3 - real.length) + real.reduce((a, b) => a + b, 0)) / 3) : Math.round(avg(real)));
  const cycleLen = blend(manual.length, gaps);
  const periodLen = blend(manual.period, lens);
  const sd = gaps.length >= 2 ? Math.sqrt(avg(gaps.map((g) => (g - avg(gaps)) ** 2))) : 0;
  const margin = Math.min(5, Math.round(sd));
  const last = periods[periods.length - 1];
  const lastStart = last?.start;
  // En cours : depuis le premier jour noté, pendant la durée habituelle (même si les jours suivants ne sont pas encore notés).
  const since = last ? daysBetween(last.start, today) : -1;
  const now = !!last && since >= 0 && since < Math.max(last.len, periodLen);
  let next;
  let late = 0;
  if (lastStart) {
    next = addDays(lastStart, cycleLen);
    if (next < today) late = daysBetween(next, today);
  }
  const predicted = next && !now ? Array.from({ length: periodLen }, (_, i) => addDays(late ? today : next, i)) : [];
  return {
    periods,
    cycleLen,
    periodLen,
    learned: gaps.length,
    manual,
    margin,
    lastStart,
    next,
    day: lastStart && lastStart <= today ? daysBetween(lastStart, today) + 1 : undefined,
    now,
    late,
    predicted,
  };
}

/** Note des règles commencées tel jour, pendant `len` jours (états du jour « Règles »). */
export function markPeriod(marks, start, len) {
  const out = [...(marks ?? [])];
  for (let i = 0; i < len; i++) {
    const d = addDays(start, i);
    const k = out.findIndex((m) => m.date === d);
    if (k >= 0) {
      if (!out[k].marks.includes(REGLES)) out[k] = { ...out[k], marks: [...out[k].marks, REGLES] };
    } else out.push({ id: `dm-${d}`, date: d, marks: [REGLES], createdAt: Date.now() });
  }
  return out;
}
