/**
 * Metas concretas con fecha: FTP, W/kg, tiempo en un puerto, sesión larga, distancia y constancia.
 * Cada meta se mide con tus sesiones y tu perfil; se calcula si vas a buen ritmo para llegar.
 */
import { weekly } from "./analytics.js?v=20261221j";
import { CLIMBS, climbRoute } from "./climbs.js?v=20261221j";
import { estimateTime } from "./designer.js?v=20261221j";

const DAY = 86400000;
const n = (x, d = 0) => Number(x).toLocaleString("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d });
export const hm = (s) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m}:${String(ss).padStart(2, "0")}`;
};

/** Tipos de meta. `plan` es el objetivo del entrenador que mejor la trabaja. */
export const GOAL_TYPES = {
  ftp: { name: "Potencia (FTP)", plan: "ftp", unit: "W", hint: "Ej.: 250 W" },
  wkg: { name: "Vatios por kilo", plan: "escalar", unit: "W/kg", hint: "Ej.: 3,5 W/kg" },
  climb: { name: "Tiempo en un puerto", plan: "escalar", unit: "", hint: "Ej.: 1:30:00" },
  long: { name: "Aguantar más tiempo", plan: "fondo", unit: "min", hint: "Ej.: 180 min en una sesión" },
  distance: { name: "Distancia en una sesión", plan: "fondo", unit: "km", hint: "Ej.: 100 km" },
  weekly: { name: "Constancia", plan: null, unit: "salidas/semana", hint: "Ej.: 3 salidas a la semana" },
};

export function goalTitle(g) {
  switch (g.type) {
    case "ftp": return `FTP de ${g.target} W`;
    case "wkg": return `${n(g.target, 1)} W/kg`;
    case "climb": return `${CLIMBS.find((c) => c.id === g.climbId)?.name || "Puerto"} en menos de ${hm(g.target)}`;
    case "long": return `Aguantar ${hm(g.target * 60)} seguidos`;
    case "distance": return `${g.target} km en una sesión`;
    case "weekly": return `${g.target} salidas a la semana durante ${g.weeks} semanas`;
    default: return "Meta";
  }
}

const climbName = (c) => `${c.name} (${c.from})`;

/** Potencia constante que hace falta para subir el puerto en `secs` (búsqueda binaria) */
function powerForTime(route, physics, secs) {
  let lo = 50, hi = 800;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (estimateTime(route, physics, mid) > secs) lo = mid; else hi = mid;
  }
  return Math.round(hi);
}

/** Valor actual de la meta (mismas unidades que `target`) */
function current(g, ctx) {
  const { sessions, profile, weight } = ctx;
  switch (g.type) {
    case "ftp": return profile.ftp;
    case "wkg": return profile.ftp / weight;
    case "climb": {
      const c = CLIMBS.find((x) => x.id === g.climbId);
      const t = sessions.filter((s) => s.completed && s.route === climbName(c)).map((s) => s.durationS);
      return t.length ? Math.min(...t) : null;
    }
    case "long": return Math.max(0, ...sessions.filter((s) => s.date >= g.created).map((s) => s.durationS / 60));
    case "distance": return Math.max(0, ...sessions.filter((s) => s.date >= g.created).map((s) => s.distM / 1000));
    case "weekly": {
      // semanas seguidas cumplidas desde que se creó la meta (la actual cuenta si ya se ha cumplido)
      const w = weekly(sessions, 52).filter((x) => +x.start + 7 * DAY > Date.parse(g.created));
      let run = 0;
      for (let i = w.length - 1; i >= 0; i--) {
        if (w[i].rides >= g.target) run++;
        else if (i === w.length - 1) continue; // esta semana aún no ha terminado
        else break;
      }
      return run;
    }
    default: return 0;
  }
}

/**
 * Estado de la meta: valor actual, % de avance, si se ha conseguido y si vas a tiempo.
 * ctx = { sessions, profile, weight, physics }
 */
export function evaluate(g, ctx) {
  const cur = current(g, ctx);
  const now = Date.now();
  const t0 = Date.parse(g.created), t1 = Date.parse(g.deadline);
  const timeFrac = Math.min(1, Math.max(0, (now - t0) / Math.max(DAY, t1 - t0)));
  const daysLeft = Math.ceil((t1 - now) / DAY);
  let pct = 0, done = false, curTxt = "--", extra = "";

  switch (g.type) {
    case "ftp": case "wkg": {
      const start = g.start ?? cur;
      done = cur >= g.target;
      pct = g.target > start ? (cur - start) / (g.target - start) : done ? 1 : 0;
      curTxt = g.type === "ftp" ? `${Math.round(cur)} W` : `${n(cur, 2)} W/kg`;
      const needW = g.type === "ftp" ? g.target : g.target * ctx.weight;
      if (!done) extra = `Te faltan ${Math.round(needW - ctx.profile.ftp)} W de FTP.`;
      break;
    }
    case "climb": {
      const c = CLIMBS.find((x) => x.id === g.climbId);
      done = cur != null && cur <= g.target;
      curTxt = cur != null ? `Tu mejor: ${hm(cur)}` : "Aún no lo has subido";
      if (ctx.physics && c) {
        const route = c._route || (c._route = climbRoute(c));
        const est = estimateTime(route, ctx.physics, ctx.profile.ftp * 0.9);
        const need = powerForTime(route, ctx.physics, g.target);
        // el avance se mide por el FTP: desde el que tenías al crear la meta hasta el que hace falta
        const needFtp = need / 0.9, f0 = Math.min(g.startFtp ?? ctx.profile.ftp, needFtp - 1);
        pct = done ? 1 : (ctx.profile.ftp - f0) / (needFtp - f0);
        extra = done ? "" : `Con tu FTP lo subirías en ≈ ${hm(est)}. Para bajar de ${hm(g.target)} necesitas mantener ≈ ${need} W (${n(need / ctx.weight, 1)} W/kg), es decir, un FTP de ≈ ${Math.round(need / 0.9)} W.`;
      }
      break;
    }
    case "long": case "distance": {
      done = cur >= g.target;
      pct = cur / g.target;
      curTxt = g.type === "long" ? `Tu sesión más larga: ${hm(cur * 60)}` : `Tu sesión más larga: ${n(cur, 1)} km`;
      break;
    }
    case "weekly": {
      done = cur >= g.weeks;
      pct = cur / g.weeks;
      curTxt = `${cur} de ${g.weeks} semanas cumplidas`;
      break;
    }
  }
  pct = Math.max(0, Math.min(1, pct || 0));
  // ritmo: el avance debería ir al menos como el tiempo que ha pasado (con margen)
  let pace = "ok";
  if (done) pace = "done";
  else if (daysLeft < 0) pace = "late";
  else if (pct < timeFrac - 0.25) pace = "behind";
  else if (pct < timeFrac - 0.1) pace = "tight";
  const paceTxt = { done: "¡Conseguida!", late: "Plazo cumplido sin llegar", behind: "Vas retrasado", tight: "Vas justo", ok: "Vas a buen ritmo" }[pace];
  return { cur, pct, done, curTxt, extra, pace, paceTxt, daysLeft, timeFrac };
}

/** Consejo del entrenador para la meta */
export function goalAdvice(g, ev, ctx) {
  if (ev.done) return "Meta conseguida. Ponte otra un poco más ambiciosa.";
  const lastRamp = ctx.sessions.filter((s) => s.rampResult).map((s) => s.date).sort().pop();
  const daysSinceTest = lastRamp ? (Date.now() - Date.parse(lastRamp)) / DAY : Infinity;
  if (["ftp", "wkg", "climb"].includes(g.type) && daysSinceTest > 28) return "Haz un test de rampa: tu FTP es la referencia para medir esta meta y no se ha comprobado en las últimas 4 semanas.";
  if (g.type === "climb" && ctx.sessions.every((s) => !s.route?.startsWith(CLIMBS.find((c) => c.id === g.climbId)?.name))) return "Sube el puerto una vez para tener tu tiempo de referencia; luego el rival fantasma te dirá si mejoras.";
  if (ev.pace === "behind") return "Vas por detrás: sé constante con el plan y no te saltes las sesiones duras. Si no llegas, mejor mover la fecha que forzar.";
  if (g.type === "long" || g.type === "distance") return "Alarga poco a poco la salida larga de la semana (un 10-15 % cada vez).";
  if (g.type === "weekly") return "Si un día no puedes, una sesión corta de 30 min también cuenta.";
  return "Sigue el plan: está orientado a esta meta.";
}
