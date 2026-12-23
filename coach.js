// Entrenador: arma un plan de 4 semanas (3 de carga + 1 de descarga) según tu objetivo,
// tus días disponibles y tu forma, y te da consejos cada día. Funciona sin internet.

import { WORKOUTS, buildWorkout, workoutTss } from "./workouts.js?v=20261223f";
import { fitnessSeries, formState, estimateFtp, dayKey, parseDay, addDays } from "./analytics.js?v=20261223f";
import { PROFILES } from "./designer.js?v=20261223f";

export const GOALS = {
  ftp: { name: "Subir mi potencia (FTP)", desc: "Intervalos de calidad + base aeróbica" },
  fondo: { name: "Aguantar más (gran fondo)", desc: "Mucha zona 2, tempo y salidas largas" },
  escalar: { name: "Subir mejor los puertos", desc: "Sweet spot, VO2 y rutas de montaña" },
  salud: { name: "Salud y forma física", desc: "Constancia, intensidad moderada y rutas variadas" },
};

// Sesiones posibles. kind workout → entrenamiento ERG; kind route → ruta del diseñador a ritmo libre
const SLOTS = {
  sweetspot: { kind: "workout", workoutId: "sweetspot", hard: true },
  umbral: { kind: "workout", workoutId: "umbral", hard: true },
  vo2: { kind: "workout", workoutId: "vo2", hard: true },
  piramide: { kind: "workout", workoutId: "piramide", hard: true },
  tempo: { kind: "workout", workoutId: "tempo", hard: false },
  resistencia: { kind: "workout", workoutId: "resistencia", hard: false },
  recuperacion: { kind: "workout", workoutId: "recuperacion", hard: false },
  sprints: { kind: "workout", workoutId: "sprints", hard: false },
  larga_z2: { kind: "workout", workoutId: "resistencia", hard: false, long: true },
  ruta_ondulada: { kind: "route", profile: "ondulado", mPerMin: 6, hard: false, title: "Ruta rompepiernas" },
  ruta_llana: { kind: "route", profile: "llano", mPerMin: 0.8, hard: false, title: "Ruta llana a ritmo cómodo" },
  ruta_puerto: { kind: "route", profile: "puerto", mPerMin: 9, climbGrade: 6.5, hard: true, title: "Ruta con puerto" },
  larga_ondulada: { kind: "route", profile: "ondulado", mPerMin: 5, hard: false, long: true, title: "Salida larga ondulada" },
  larga_montana: { kind: "route", profile: "puertos", mPerMin: 11, climbGrade: 7, hard: true, long: true, title: "Etapa de montaña" },
};

const TEMPLATES = {
  ftp: ["sweetspot", "resistencia", "larga_z2", "umbral", "vo2", "tempo", "recuperacion"],
  fondo: ["resistencia", "tempo", "larga_ondulada", "sweetspot", "ruta_llana", "resistencia", "recuperacion"],
  escalar: ["sweetspot", "ruta_puerto", "larga_montana", "vo2", "resistencia", "tempo", "recuperacion"],
  salud: ["resistencia", "ruta_ondulada", "larga_ondulada", "tempo", "ruta_llana", "sprints", "recuperacion"],
};

const WEEK_LOAD = [1.0, 1.1, 1.2, 0.65];

function makeItem(slotId, date, minutes, ftp) {
  const s = SLOTS[slotId];
  const m = Math.max(20, Math.round(minutes / 5) * 5);
  const base = { id: `p${date}-${slotId}`, date, slot: slotId, kind: s.kind, minutes: m, hard: !!s.hard, done: null };
  if (s.kind === "workout") {
    const wk = buildWorkout(s.workoutId, m, ftp);
    return { ...base, workoutId: s.workoutId, title: s.long ? `${WORKOUTS[s.workoutId].name} (larga)` : WORKOUTS[s.workoutId].name, tss: workoutTss(wk, ftp) };
  }
  const ascent = Math.round((m * s.mPerMin) / 10) * 10;
  return {
    ...base,
    title: s.title,
    spec: { mode: "time", minutes: m, ascent, profile: s.profile, climbGrade: s.climbGrade || 6, loop: s.profile !== "final", seed: Math.floor(Math.random() * 1e6) },
    tss: Math.round((m / 60) * (s.hard ? 0.8 : 0.7) ** 2 * 100),
    desc: `${PROFILES[s.profile].name}, +${ascent} m. Rueda a tu aire: ${s.hard ? "aprieta en las subidas" : "ritmo de conversación"}.`,
  };
}

/** Genera el plan de 4 semanas desde `start` (lunes de esta semana por defecto) */
export function generatePlan(profile, sessions, start = new Date()) {
  const ftp = profile.ftp || 200;
  const days = [...(profile.days || [2, 4, 6])].sort((a, b) => a - b);
  const tpl = TEMPLATES[profile.goal] || TEMPLATES.ftp;
  const n = Math.min(days.length, tpl.length);
  const today = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const recentTest = sessions.some((s) => s.rampResult && new Date(s.date) > addDays(today, -42));
  const items = [];

  for (let w = 0; w < 4; w++) {
    const load = WEEK_LOAD[w];
    let chosen = tpl.slice(0, n);
    if (w === 3) {
      // semana de descarga: nada duro salvo un recordatorio corto de intensidad
      chosen = chosen.map((id, i) => (SLOTS[id].hard ? (i === 0 ? "tempo" : "resistencia") : id));
    }
    // la sesión larga va al último día disponible; el resto, en orden, separando las duras
    const longIdx = chosen.findIndex((id) => SLOTS[id].long);
    let order = chosen.filter((_, i) => i !== longIdx);
    const hard = order.filter((id) => SLOTS[id].hard), easy = order.filter((id) => !SLOTS[id].hard);
    order = [];
    while (hard.length || easy.length) { if (hard.length) order.push(hard.shift()); if (easy.length) order.push(easy.shift()); }
    if (longIdx >= 0) order.push(chosen[longIdx]);

    days.slice(0, n).forEach((dow, i) => {
      const date = addDays(monday, w * 7 + dow - 1);
      if (date < today) return;
      const slot = order[i];
      let minutes = (profile.minutes || 60) * load;
      if (SLOTS[slot].long) minutes = Math.min(240, (profile.minutes || 60) * 1.6 * load);
      items.push(makeItem(slot, dayKey(date), minutes, ftp));
    });
  }
  // test de rampa al principio si no hay uno reciente, y al final de la descarga
  if (items.length) {
    if (!recentTest) items[0] = testItem(items[0].date, ftp);
    const lastIdx = items.length - 1;
    if (parseDay(items[lastIdx].date) >= addDays(monday, 21)) items[lastIdx] = testItem(items[lastIdx].date, ftp);
  }
  return { created: new Date().toISOString(), goal: profile.goal, start: dayKey(monday), items };
}

function testItem(date, ftp) {
  const wk = buildWorkout("rampa", 30, ftp);
  return {
    id: `p${date}-rampa`, date, slot: "rampa", kind: "workout", workoutId: "rampa", minutes: Math.round(wk.duration / 60),
    title: "Test de rampa (FTP)", hard: true, tss: 45, done: null,
    desc: "Para medir tu FTP y ajustar todas las intensidades del plan.",
  };
}

export function itemStatus(it, today = dayKey(new Date())) {
  if (it.done) return "done";
  if (it.skipped) return "skipped";
  if (it.date < today) return "missed";
  if (it.date === today) return "today";
  return "future";
}

/** Cambia la sesión de un día por recuperación (cuando hay mucha fatiga) */
export function swapToRecovery(plan, itemId, ftp) {
  const i = plan.items.findIndex((x) => x.id === itemId);
  if (i < 0) return;
  const old = plan.items[i];
  plan.items[i] = { ...makeItem("recuperacion", old.date, Math.min(45, old.minutes), ftp), id: old.id + "-rec" };
}

/** Rehace el plan a partir de hoy conservando lo ya hecho */
export function replan(plan, profile, sessions) {
  const today = dayKey(new Date());
  const kept = (plan?.items || []).filter((it) => it.date < today || it.done);
  const fresh = generatePlan(profile, sessions);
  fresh.items = [...kept, ...fresh.items.filter((it) => it.date >= today && !kept.some((k) => k.date === it.date))];
  return fresh;
}

/** Marca como hecha la sesión del plan que corresponde a una sesión grabada */
export function linkSession(plan, session) {
  if (!plan) return null;
  const day = dayKey(session.date);
  let it = session.plannedId ? plan.items.find((x) => x.id === session.plannedId) : null;
  if (!it) {
    // sin vínculo explícito: la del mismo día, si la sesión duró al menos la mitad
    it = plan.items.find((x) => x.date === day && !x.done && session.durationS >= x.minutes * 30);
  }
  if (it) it.done = session.id;
  return it;
}

/** Semanas del plan completadas al 100 % */
export function fullWeeks(plan) {
  if (!plan) return 0;
  const byWeek = {};
  const start = parseDay(plan.start);
  for (const it of plan.items) {
    const w = Math.floor(Math.round((parseDay(it.date) - start) / 864e5) / 7);
    byWeek[w] = byWeek[w] || { total: 0, done: 0, past: true };
    byWeek[w].total++;
    if (it.done) byWeek[w].done++;
  }
  return Object.values(byWeek).filter((w) => w.total && w.done === w.total).length;
}

/** Consejos del día: lista de {icon, text, action?} */
export function advice({ plan, sessions, profile, nearest }) {
  const out = [];
  const h = new Date().getHours();
    const fs = fitnessSeries(sessions, 42);
  const last = fs[fs.length - 1] || { ctl: 0, atl: 0, tsb: 0 };
  const st = formState(last.tsb);

  if (!sessions.length) {
    out.push({ icon: "#8b949e", text: "Primer paso: un <b>test de rampa</b> para conocer tu FTP. Si prefieres, empieza con una ruta tranquila." });
  } else {
    out.push({ icon: st.icon, text: `Estado: <b>${st.label}</b> (forma ${Math.round(last.ctl)}, fatiga ${Math.round(last.atl)}). ${st.tip}` });
  }

  const today = dayKey(new Date());
  const todayItem = plan?.items.find((it) => it.date === today);
  if (!plan) out.push({ icon: "#ff5b1f", text: "Sin plan todavía. Elige tus días y tu objetivo y pulsa <b>Crear plan</b>.", action: "plan" });
  else if (todayItem && !todayItem.done) {
    out.push({ icon: "#ff5b1f", text: `Hoy toca: <b>${todayItem.title}</b> (${todayItem.minutes} min).`, action: "today", item: todayItem.id });
    if (todayItem.hard && last.tsb < -25) {
      out.push({ icon: "#e5484d", text: "Vas muy cargado para una sesión dura. Te propongo cambiarla por recuperación.", action: "swap", item: todayItem.id });
    }
  } else if (todayItem?.done) out.push({ icon: "#3fb950", text: "Sesión de hoy hecha. Toca descansar." });
  else if (plan) {
    const next = plan.items.find((it) => it.date > today && !it.done);
    out.push({ icon: "#8b949e", text: `Hoy es día de descanso${next ? `. Próxima sesión: <b>${next.title}</b> el ${parseDay(next.date).toLocaleDateString("es-ES", { weekday: "long", day: "numeric" })}` : ""}. Una ruta suave también vale.` });
  }

  if (plan) {
    const weekAgo = dayKey(addDays(new Date(), -7));
    const missed = plan.items.filter((it) => it.date >= weekAgo && it.date < today && !it.done && !it.skipped).length;
    if (missed >= 2) out.push({ icon: "#d9c22e", text: `Te has saltado ${missed} sesiones esta semana. Puedo reajustar el plan desde hoy.`, action: "replan" });
  }

  const est = estimateFtp(sessions);
  if (est && est.ftp > (profile.ftp || 0) * 1.02) {
    out.push({ icon: "#3fb950", text: `Según tu ${est.source}, tu FTP podría ser <b>${est.ftp} W</b> (ahora tienes ${profile.ftp} W).`, action: "ftp", value: est.ftp });
  }
  for (const { b, p } of nearest || []) {
    if (p > 0.6) out.push({ icon: "#eab308", text: `Estás cerca de la medalla <b>${b.name}</b>: ${b.desc.toLowerCase()} (${Math.round(p * 100)} %).` });
  }
  return out;
}
