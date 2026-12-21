// Análisis de sesiones: potencia normalizada, TSS, mejores esfuerzos, forma física y récords.

export const BEST_DURATIONS = [5, 60, 300, 1200, 3600];
export const DURATION_NAMES = { 5: "5 s", 60: "1 min", 300: "5 min", 1200: "20 min", 3600: "60 min" };

export const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
export const parseDay = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** Mejor media móvil de `win` segundos */
function bestAvg(arr, win) {
  if (arr.length < win) return null;
  let s = 0;
  for (let i = 0; i < win; i++) s += arr[i];
  let best = s;
  for (let i = win; i < arr.length; i++) {
    s += arr[i] - arr[i - win];
    if (s > best) best = s;
  }
  return Math.round(best / win);
}

/** Potencia normalizada: media de 30 s elevada a la cuarta */
export function normalizedPower(p) {
  if (p.length < 30) return Math.round(p.reduce((a, b) => a + b, 0) / (p.length || 1));
  let s = 0, acc = 0, n = 0;
  for (let i = 0; i < p.length; i++) {
    s += p[i];
    if (i >= 30) s -= p[i - 30];
    if (i >= 29) { acc += (s / 30) ** 4; n++; }
  }
  return Math.round((acc / n) ** 0.25);
}

/**
 * Resumen de una sesión a partir de las muestras de 1 s del grabador.
 * meta: {route, routeKey, synthetic, workoutId, completed, ascent, ftp, plannedId, rampResult}
 */
export function summarize(samples, meta) {
  const power = samples.map((s) => Math.max(0, s.power || 0));
  const cad = samples.map((s) => s.cad || 0).filter((c) => c > 0);
  const hr = samples.map((s) => s.hr || 0).filter((h) => h > 0);
  const dur = samples.length;
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
  const np = normalizedPower(power);
  const ftp = meta.ftp || 200;
  const IF = np / ftp;
  const best = {};
  for (const d of BEST_DURATIONS) best[d] = bestAvg(power, d);
  const last = samples[samples.length - 1] || {};
  const start = new Date(Date.now() - dur * 1000);
  return {
    id: `s${Date.now()}`,
    date: start.toISOString(),
    hour: start.getHours(),
    route: meta.route,
    routeKey: meta.routeKey,
    synthetic: !!meta.synthetic,
    workoutId: meta.workoutId || null,
    plannedId: meta.plannedId || null,
    completed: !!meta.completed,
    durationS: dur,
    distM: Math.round(last.dist ? last.dist - (samples[0]?.dist || 0) : 0),
    ascentM: Math.round(meta.ascent || 0),
    avgPower: avg(power),
    np,
    maxPower: power.length ? Math.max(...power) : 0,
    avgCad: avg(cad),
    avgHr: avg(hr),
    maxHr: hr.length ? Math.max(...hr) : 0,
    kj: Math.round(power.reduce((a, b) => a + b, 0) / 1000),
    if: Math.round(IF * 100) / 100,
    tss: Math.round(((dur * np * IF) / (ftp * 3600)) * 100),
    ftp,
    best,
    rampResult: meta.rampResult || null,
  };
}

/** Récords previos (antes de una sesión) para comparar */
export function records(sessions) {
  const r = { best: {}, bestSession: {}, longestKm: 0, mostAscent: 0, longestS: 0, routeTimes: {} };
  for (const s of sessions) {
    for (const d of BEST_DURATIONS) {
      const v = s.best?.[d];
      if (v && v > (r.best[d] || 0)) { r.best[d] = v; r.bestSession[d] = s.id; }
    }
    r.longestKm = Math.max(r.longestKm, s.distM / 1000);
    r.mostAscent = Math.max(r.mostAscent, s.ascentM);
    r.longestS = Math.max(r.longestS, s.durationS);
    if (s.completed && s.routeKey) {
      const prev = r.routeTimes[s.routeKey];
      if (!prev || s.durationS < prev.t) r.routeTimes[s.routeKey] = { t: s.durationS, date: s.date };
    }
  }
  return r;
}

const fmtT = (s) => {
  const m = Math.floor(s / 60), ss = Math.round(s % 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m}:${String(ss).padStart(2, "0")}`;
};

/** Qué ha mejorado esta sesión respecto al historial anterior */
export function improvements(session, previous) {
  const r = records(previous);
  const out = [];
  if (!previous.length) return out;
  for (const d of BEST_DURATIONS) {
    const v = session.best?.[d];
    const old = r.best[d];
    if (v && old && v > old) out.push({ kind: "power", d, value: v, old, text: `Récord de ${DURATION_NAMES[d]}: ${v} W (antes ${old} W, +${v - old} W)` });
    else if (v && !old && d >= 300) out.push({ kind: "power", d, value: v, old: 0, text: `Primer registro de ${DURATION_NAMES[d]}: ${v} W` });
  }
  const km = session.distM / 1000;
  if (km > r.longestKm && km > 5) out.push({ kind: "distance", value: km, text: `Tu salida más larga: ${km.toFixed(1)} km` });
  if (session.ascentM > r.mostAscent && session.ascentM > 100) out.push({ kind: "ascent", value: session.ascentM, text: `Tu salida con más desnivel: ${session.ascentM} m` });
  const rt = r.routeTimes[session.routeKey];
  if (session.completed && rt && session.durationS < rt.t) {
    out.push({ kind: "route", value: session.durationS, text: `Mejor tiempo en «${session.route}»: ${fmtT(session.durationS)} (${fmtT(rt.t - session.durationS)} menos)` });
  }
  return out;
}

/** Estimación de FTP a partir del historial (últimos 90 días) */
export function estimateFtp(sessions, now = new Date()) {
  const since = addDays(now, -90).toISOString();
  let est = 0, src = null;
  for (const s of sessions) {
    if (s.date < since) continue;
    if (s.rampResult && s.rampResult > est) { est = s.rampResult; src = "test de rampa"; }
    const b20 = s.best?.[1200];
    if (b20 && b20 * 0.95 > est) { est = Math.round(b20 * 0.95); src = "mejor esfuerzo de 20 min"; }
    const b60 = s.best?.[3600];
    if (b60 && b60 > est) { est = b60; src = "mejor esfuerzo de 60 min"; }
  }
  return est ? { ftp: est, source: src } : null;
}

/** Carga diaria y forma: CTL (forma, 42 d), ATL (fatiga, 7 d), TSB (frescura) */
export function fitnessSeries(sessions, days = 90, now = new Date()) {
  const byDay = {};
  for (const s of sessions) byDay[dayKey(s.date)] = (byDay[dayKey(s.date)] || 0) + (s.tss || 0);
  const first = sessions.length ? new Date(Math.min(...sessions.map((s) => +new Date(s.date)))) : now;
  const start = addDays(now, -days);
  const begin = first < start ? first : start;
  let ctl = 0, atl = 0;
  const out = [];
  for (let d = new Date(begin.getFullYear(), begin.getMonth(), begin.getDate()); d <= now; d = addDays(d, 1)) {
    const tss = byDay[dayKey(d)] || 0;
    const tsb = ctl - atl; // la frescura de hoy usa los valores de ayer
    ctl += (tss - ctl) / 42;
    atl += (tss - atl) / 7;
    if (d >= start) out.push({ day: dayKey(d), tss, ctl, atl, tsb });
  }
  return out;
}

export function formState(tsb) {
  if (tsb > 15) return { label: "Muy fresco", tip: "Estás descansado: buen momento para un test o una sesión dura.", icon: "#3fb950" };
  if (tsb > 5) return { label: "Fresco", tip: "Tienes energía de sobra: aprovecha las sesiones de calidad.", icon: "#3fb950" };
  if (tsb > -10) return { label: "En forma", tip: "Equilibrio entre carga y descanso. Sigue el plan.", icon: "#3b82f6" };
  if (tsb > -25) return { label: "Cargado", tip: "Estás acumulando trabajo: es normal en semanas de carga. Duerme bien.", icon: "#f0883e" };
  return { label: "Muy cansado", tip: "Demasiada fatiga: hoy mejor recuperación o descanso.", icon: "#e5484d" };
}

/** Totales por semana (lunes a domingo) de las últimas n semanas */
export function weekly(sessions, n = 12, now = new Date()) {
  const monday = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const thisMon = monday(now);
  const weeks = [];
  for (let i = n - 1; i >= 0; i--) weeks.push({ start: addDays(thisMon, -7 * i), hours: 0, km: 0, tss: 0, rides: 0, ascent: 0 });
  for (const s of sessions) {
    const m = monday(new Date(s.date));
    const w = weeks.find((x) => +x.start === +m);
    if (!w) continue;
    w.hours += s.durationS / 3600; w.km += s.distM / 1000; w.tss += s.tss || 0; w.rides++; w.ascent += s.ascentM;
  }
  return weeks;
}

/** Totales de toda la vida (para medallas) */
export function totals(sessions) {
  const t = { rides: sessions.length, km: 0, hours: 0, ascent: 0, kj: 0, workouts: {}, streak: 0, bestStreak: 0 };
  for (const s of sessions) {
    t.km += s.distM / 1000; t.hours += s.durationS / 3600; t.ascent += s.ascentM; t.kj += s.kj || 0;
    if (s.workoutId) t.workouts[s.workoutId] = (t.workouts[s.workoutId] || 0) + 1;
  }
  // racha de días seguidos con sesión
  const days = [...new Set(sessions.map((s) => dayKey(s.date)))].sort();
  let run = 0, prev = null;
  for (const k of days) {
    run = prev && dayKey(addDays(parseDay(prev), 1)) === k ? run + 1 : 1;
    t.bestStreak = Math.max(t.bestStreak, run);
    prev = k;
  }
  const today = dayKey(new Date()), yest = dayKey(addDays(new Date(), -1));
  t.streak = prev === today || prev === yest ? run : 0;
  return t;
}

/** Resumen de una semana comparado con la anterior (offset 0 = esta semana, 1 = la pasada) */
export function weekSummary(sessions, offset = 0, now = new Date()) {
  const w = weekly(sessions, offset + 2, now);
  const cur = w[w.length - 1 - offset], prev = w[w.length - 2 - offset];
  const inWeek = sessions.filter((s) => { const d = new Date(s.date); return d >= cur.start && d < addDays(cur.start, 7); });
  const best = inWeek.reduce((b, s) => (!b || (s.best?.[1200] || 0) > (b.best?.[1200] || 0) ? s : b), null);
  const longest = inWeek.reduce((b, s) => (!b || s.durationS > b.durationS ? s : b), null);
  return { cur, prev, sessions: inWeek, best20: best?.best?.[1200] || 0, longest };
}
