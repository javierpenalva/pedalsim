// Medallas, experiencia, niveles y recompensas (maillots y cuadros para el ciclista 3D).

import { totals, records } from "./analytics.js?v=20261221j";

// ctx = { t: totales, s: sesión actual (o null), all: sesiones, game, profile }
// progress() devuelve 0..1 para la barra de las medallas pendientes
export const BADGES = [
  // primeras veces
  { id: "first", icon: "🚲", name: "Primera pedalada", desc: "Completa tu primera sesión", xp: 50, cat: "Inicio", progress: (c) => Math.min(1, c.t.rides) },
  { id: "designer", icon: "🗺️", name: "Trazador", desc: "Rueda una ruta hecha con el diseñador", xp: 50, cat: "Inicio", progress: (c) => (c.all.some((s) => s.synthetic && !s.workoutId) ? 1 : 0) },
  { id: "workout1", icon: "📋", name: "Disciplinado", desc: "Completa un entrenamiento estructurado", xp: 60, cat: "Inicio", progress: (c) => (c.all.some((s) => s.workoutId && s.completed) ? 1 : 0) },
  { id: "ramp", icon: "📈", name: "Conócete", desc: "Haz un test de rampa", xp: 100, cat: "Inicio", progress: (c) => (c.all.some((s) => s.rampResult) ? 1 : 0) },
  { id: "plan1", icon: "🎯", name: "Alumno aplicado", desc: "Completa una sesión del plan del entrenador", xp: 60, cat: "Inicio", progress: (c) => (c.all.some((s) => s.plannedId) ? 1 : 0) },
  // constancia
  { id: "rides10", icon: "🔟", name: "Habitual", desc: "10 sesiones", xp: 100, cat: "Constancia", progress: (c) => c.t.rides / 10 },
  { id: "rides50", icon: "🏅", name: "Comprometido", desc: "50 sesiones", xp: 300, cat: "Constancia", progress: (c) => c.t.rides / 50 },
  { id: "rides100", icon: "💯", name: "Centenario", desc: "100 sesiones", xp: 600, cat: "Constancia", progress: (c) => c.t.rides / 100 },
  { id: "streak3", icon: "🔥", name: "En racha", desc: "3 días seguidos", xp: 80, cat: "Constancia", progress: (c) => c.t.bestStreak / 3 },
  { id: "streak7", icon: "☄️", name: "Semana de hierro", desc: "7 días seguidos", xp: 250, cat: "Constancia", progress: (c) => c.t.bestStreak / 7 },
  { id: "week", icon: "📅", name: "Semana completa", desc: "Cumple todas las sesiones de una semana del plan", xp: 200, cat: "Constancia", progress: (c) => (c.game.fullWeeks || 0) >= 1 ? 1 : 0 },
  { id: "month", icon: "🗓️", name: "Un mes sin fallar", desc: "4 semanas completas del plan", xp: 600, cat: "Constancia", progress: (c) => (c.game.fullWeeks || 0) / 4 },
  // distancia
  { id: "km100", icon: "🛣️", name: "100 km", desc: "Acumula 100 km", xp: 100, cat: "Distancia", progress: (c) => c.t.km / 100 },
  { id: "km500", icon: "🧭", name: "500 km", desc: "Acumula 500 km", xp: 250, cat: "Distancia", progress: (c) => c.t.km / 500 },
  { id: "km1000", icon: "🌍", name: "1.000 km", desc: "Acumula 1.000 km", xp: 500, cat: "Distancia", progress: (c) => c.t.km / 1000 },
  { id: "km5000", icon: "🚀", name: "5.000 km", desc: "Acumula 5.000 km", xp: 1500, cat: "Distancia", progress: (c) => c.t.km / 5000 },
  { id: "ride50", icon: "🏁", name: "Medio centenar", desc: "50 km en una salida", xp: 150, cat: "Distancia", progress: (c) => records(c.all).longestKm / 50 },
  { id: "ride100", icon: "👑", name: "Centenario de un día", desc: "100 km en una salida", xp: 400, cat: "Distancia", progress: (c) => records(c.all).longestKm / 100 },
  { id: "hours3", icon: "⏳", name: "Fondista", desc: "3 horas en una sesión", xp: 300, cat: "Distancia", progress: (c) => records(c.all).longestS / 10800 },
  // montaña
  { id: "asc500", icon: "⛰️", name: "Primer puerto", desc: "500 m de desnivel en una salida", xp: 100, cat: "Montaña", progress: (c) => records(c.all).mostAscent / 500 },
  { id: "asc1000", icon: "🏔️", name: "Escalador", desc: "1.000 m de desnivel en una salida", xp: 250, cat: "Montaña", progress: (c) => records(c.all).mostAscent / 1000 },
  { id: "asc2000", icon: "🦅", name: "Etapa reina", desc: "2.000 m de desnivel en una salida", xp: 500, cat: "Montaña", progress: (c) => records(c.all).mostAscent / 2000 },
  { id: "everest", icon: "🗻", name: "Everest", desc: "Acumula 8.848 m de desnivel", xp: 800, cat: "Montaña", progress: (c) => c.t.ascent / 8848 },
  { id: "space", icon: "🛰️", name: "Al espacio", desc: "Acumula 100 km de desnivel", xp: 3000, cat: "Montaña", progress: (c) => c.t.ascent / 100000 },
  // potencia y mejora
  { id: "pr", icon: "⚡", name: "Superación", desc: "Bate uno de tus récords de potencia", xp: 80, cat: "Mejora", progress: (c) => (c.game.prs || 0) >= 1 ? 1 : 0 },
  { id: "pr10", icon: "🌩️", name: "Imparable", desc: "Bate 10 récords de potencia", xp: 300, cat: "Mejora", progress: (c) => (c.game.prs || 0) / 10 },
  { id: "ftpup", icon: "📊", name: "Más fuerte", desc: "Sube tu FTP", xp: 200, cat: "Mejora", progress: (c) => (c.game.ftpUps || 0) >= 1 ? 1 : 0 },
  { id: "ftp5", icon: "💪", name: "+5 % de FTP", desc: "Sube un 5 % tu primer FTP registrado", xp: 400, cat: "Mejora", progress: (c) => c.game.ftpFirst ? Math.max(0, (c.profile.ftp / c.game.ftpFirst - 1) / 0.05) : 0 },
  { id: "w4kg", icon: "🧗", name: "4 W/kg", desc: "Llega a 4 W/kg de FTP", xp: 800, cat: "Mejora", progress: (c) => (c.profile.ftp / (c.profile.weight || 75)) / 4 },
  { id: "sprint1000", icon: "💥", name: "Kilovatio", desc: "1.000 W en un esprint de 5 s", xp: 300, cat: "Mejora", progress: (c) => (records(c.all).best[5] || 0) / 1000 },
  { id: "routepr", icon: "⏱️", name: "Contra el crono", desc: "Mejora tu tiempo en una ruta repetida", xp: 150, cat: "Mejora", progress: (c) => (c.game.routePrs || 0) >= 1 ? 1 : 0 },
  // curiosas
  { id: "early", icon: "🌅", name: "Madrugador", desc: "Sesión antes de las 8:00", xp: 60, cat: "Curiosas", progress: (c) => (c.all.some((s) => s.hour < 8) ? 1 : 0) },
  { id: "night", icon: "🦉", name: "Búho", desc: "Sesión después de las 22:00", xp: 60, cat: "Curiosas", progress: (c) => (c.all.some((s) => s.hour >= 22) ? 1 : 0) },
  { id: "allwk", icon: "🎨", name: "Todoterreno", desc: "Haz 5 tipos de entrenamiento distintos", xp: 200, cat: "Curiosas", progress: (c) => Object.keys(c.t.workouts).length / 5 },
  { id: "kj1000", icon: "🍕", name: "Pizza quemada", desc: "1.000 kJ en una sesión (unas 1.000 kcal)", xp: 200, cat: "Curiosas", progress: (c) => Math.max(0, ...c.all.map((s) => s.kj || 0)) / 1000 },
];

export const LEVELS = ["Novato", "Cicloturista", "Grupetta", "Gregario", "Rodador", "Escalador", "Contrarrelojista", "Capitán de ruta", "Líder", "Campeón", "Leyenda"];

/** XP total para alcanzar el nivel n (1 = inicio) */
export const xpForLevel = (n) => Math.round(250 * (n - 1) ** 1.6);

export function levelInfo(xp) {
  let n = 1;
  while (xpForLevel(n + 1) <= xp) n++;
  const cur = xpForLevel(n), next = xpForLevel(n + 1);
  return {
    level: n,
    title: LEVELS[Math.min(LEVELS.length - 1, Math.floor((n - 1) / 2))],
    progress: (xp - cur) / (next - cur),
    toNext: next - xp,
  };
}

/** XP de una sesión: tiempo, desnivel y esfuerzo */
export function sessionXp(s) {
  return Math.round(s.durationS / 60 + s.ascentM / 10 + (s.tss || 0) * 0.5 + (s.completed ? 20 : 0));
}

// Recompensas: se desbloquean con nivel o con medallas
export const JERSEYS = {
  rojo: { name: "Rojo clásico", base: "#d32f2f", need: null },
  azul: { name: "Azul", base: "#1e88e5", need: null },
  verde: { name: "Verde regularidad", base: "#2e7d32", need: { level: 3 } },
  naranja: { name: "Naranja", base: "#ef6c00", need: { badge: "rides10" } },
  lunares: { name: "Montaña (lunares)", base: "#ffffff", pattern: "dots", accent: "#d50000", need: { badge: "asc1000" } },
  rayas: { name: "Rayas de equipo", base: "#263238", pattern: "stripes", accent: "#00bcd4", need: { badge: "streak7" } },
  amarillo: { name: "Amarillo de líder", base: "#ffd600", need: { level: 6 } },
  rosa: { name: "Rosa", base: "#f48fb1", need: { badge: "km1000" } },
  arcoiris: { name: "Arcoíris de campeón", base: "#ffffff", pattern: "rainbow", need: { level: 10 } },
  negro: { name: "Negro carbono", base: "#111111", pattern: "stripes", accent: "#ffd600", need: { badge: "rides100" } },
};

export const FRAMES = {
  azul: { name: "Azul", color: "#1e88e5", need: null },
  blanco: { name: "Blanco", color: "#eeeeee", need: { level: 2 } },
  rojo: { name: "Rojo", color: "#c62828", need: { badge: "pr" } },
  verde: { name: "Verde", color: "#00c853", need: { badge: "km500" } },
  negro: { name: "Carbono", color: "#1a1a1a", need: { level: 5 } },
  oro: { name: "Oro", color: "#d4af37", need: { badge: "km5000" } },
};

export function isUnlocked(item, game) {
  if (!item.need) return true;
  if (item.need.level) return levelInfo(game.xp || 0).level >= item.need.level;
  if (item.need.badge) return !!game.badges?.[item.need.badge];
  return false;
}

export function needText(item) {
  if (!item.need) return "";
  if (item.need.level) return `Nivel ${item.need.level}`;
  const b = BADGES.find((x) => x.id === item.need.badge);
  return b ? `Medalla «${b.name}»` : "";
}

/**
 * Procesa una sesión nueva: suma XP y concede medallas.
 * Devuelve {xp, newBadges, levelUp, unlocked} para enseñarlo al terminar.
 */
export function award(game, session, allSessions, profile, extra = {}) {
  const before = levelInfo(game.xp || 0).level;
  game.badges = game.badges || {};
  if (extra.prs) game.prs = (game.prs || 0) + extra.prs;
  if (extra.routePr) game.routePrs = (game.routePrs || 0) + 1;
  let xp = sessionXp(session) + (extra.prs || 0) * 25;
  const ctx = { t: totals(allSessions), s: session, all: allSessions, game, profile };
  const newBadges = [];
  for (const b of BADGES) {
    if (game.badges[b.id]) continue;
    let p = 0;
    try { p = b.progress(ctx); } catch { p = 0; }
    if (p >= 1) {
      game.badges[b.id] = new Date().toISOString();
      newBadges.push(b);
      xp += b.xp;
    }
  }
  game.xp = (game.xp || 0) + xp;
  const after = levelInfo(game.xp).level;
  const unlocked = [...Object.entries(JERSEYS), ...Object.entries(FRAMES)]
    .filter(([, it]) => it.need && isUnlocked(it, game) && !(game.seenUnlocks || []).includes(it.name))
    .map(([, it]) => it.name);
  game.seenUnlocks = [...(game.seenUnlocks || []), ...unlocked];
  return { xp, newBadges, levelUp: after > before ? after : null, unlocked };
}

/** Medallas pendientes más cercanas (para motivar) */
export function nearestBadges(game, allSessions, profile, n = 3) {
  const ctx = { t: totals(allSessions), s: null, all: allSessions, game, profile };
  return BADGES.filter((b) => !game.badges?.[b.id])
    .map((b) => { let p = 0; try { p = Math.min(0.99, b.progress(ctx)); } catch { /* */ } return { b, p }; })
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p)
    .slice(0, n);
}
