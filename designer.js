// Diseñador de rutas: genera recorridos inventados a partir de distancia o tiempo,
// desnivel, tipo de perfil y pendiente. Misma semilla = misma ruta.

import { Route } from "./route.js?v=20261221i";

export const PROFILES = {
  llano: { name: "Llano", desc: "Casi sin cuestas", ascentPerKm: 3 },
  ondulado: { name: "Ondulado / rompepiernas", desc: "Repechos cortos encadenados", ascentPerKm: 12 },
  puerto: { name: "Un puerto", desc: "Aproximación, subida larga y bajada", ascentPerKm: 18 },
  puertos: { name: "Etapa de montaña", desc: "Varios puertos seguidos", ascentPerKm: 25 },
  final: { name: "Final en alto", desc: "Llano o rompepiernas y subida hasta meta", ascentPerKm: 15 },
};

export const TEMPLATES = [
  { label: "Paseo llano · 30 min", spec: { mode: "time", minutes: 30, ascent: 40, profile: "llano" } },
  { label: "Rompepiernas · 1 h", spec: { mode: "time", minutes: 60, ascent: 450, profile: "ondulado" } },
  { label: "Puerto de 1ª · 25 km", spec: { mode: "distance", km: 25, ascent: 900, profile: "puerto", climbGrade: 7 } },
  { label: "Etapa reina · 60 km", spec: { mode: "distance", km: 60, ascent: 2000, profile: "puertos", climbGrade: 7.5 } },
  { label: "Final en alto · 1 h", spec: { mode: "time", minutes: 60, ascent: 400, profile: "final", climbGrade: 7 } },
];

export const DEFAULT_SPEC = {
  name: "", mode: "distance", km: 20, minutes: 60, ascent: 300, profile: "ondulado",
  climbGrade: 6, maxGrade: 14, loop: true, seed: 1,
};

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Pendientes (cada `dx` m) según el tipo de perfil, antes de escalar */
function rawGrades(dist, spec, R, dx) {
  const n = Math.max(10, Math.round(dist / dx));
  const g = new Float64Array(n);
  const waves = (lmin, lmax, k, amp) => {
    const list = [];
    for (let i = 0; i < k; i++) list.push({ l: lmin + R() * (lmax - lmin), ph: R() * 6.28, a: amp * (0.5 + R()) });
    return (d) => list.reduce((s, w) => s + w.a * Math.cos((d / w.l) * 6.28 + w.ph) * (6.28 / w.l), 0);
  };
  const rolling = spec.profile === "llano" ? waves(900, 3500, 4, 6) : waves(350, 2200, 5, 14);
  const texture = waves(120, 400, 3, 0.8);
  const cg = (spec.climbGrade || 6) / 100;

  // subidas explícitas: lista de {start, len} en metros
  const climbs = [];
  if (["puerto", "puertos", "final"].includes(spec.profile)) {
    const k = spec.profile === "puertos" ? Math.max(2, Math.min(4, Math.round(dist / 18000))) : 1;
    const mainAscent = spec.ascent * 0.85 / k;
    let len = mainAscent / cg;
    const maxShare = spec.profile === "final" ? 0.7 : 0.55;
    if (len * k > dist * maxShare) len = (dist * maxShare) / k;
    if (spec.profile === "final") climbs.push({ start: dist - len - 150, len });
    else {
      const slot = dist / k;
      for (let i = 0; i < k; i++) climbs.push({ start: i * slot + slot * (0.18 + R() * 0.1), len });
    }
  }
  const inClimb = (d) => climbs.find((c) => d >= c.start && d < c.start + c.len);
  const afterClimb = (d) => climbs.find((c) => d >= c.start + c.len && d < c.start + c.len + c.len * 1.3);

  for (let i = 0; i < n; i++) {
    const d = i * dx;
    const c = inClimb(d);
    if (c) {
      // subida con rampas y descansillos
      const t = (d - c.start) / c.len;
      g[i] = 1 + 0.25 * Math.sin(t * 17 + c.start) + 0.15 * Math.sin(t * 41) + texture(d) * 2;
      g[i] = Math.max(0.3, g[i]) * 5; // peso alto: dominan el desnivel
    } else if (spec.profile !== "final" && afterClimb(d)) {
      g[i] = -4 + texture(d) * 2; // bajada del puerto
    } else {
      g[i] = rolling(d) * (climbs.length ? 6 : 30) + texture(d) * 3;
    }
  }
  return { g, climbs };
}

function ascentOf(g, dx) {
  let up = 0;
  for (const x of g) if (x > 0) up += x * dx;
  return up;
}

/** Ajusta las pendientes: suma cero si es circuito, desnivel exacto y tope de pendiente */
function fitGrades(g, dx, spec) {
  const maxG = (spec.maxGrade || 14) / 100;
  for (let iter = 0; iter < 6; iter++) {
    if (spec.loop && spec.profile !== "final") {
      let pos = 0, neg = 0;
      for (const x of g) if (x > 0) pos += x; else neg -= x;
      if (neg > 0) for (let i = 0; i < g.length; i++) if (g[i] < 0) g[i] *= pos / neg;
    }
    const k = spec.ascent / (ascentOf(g, dx) || 1);
    for (let i = 0; i < g.length; i++) g[i] = Math.max(-maxG, Math.min(maxG, g[i] * k));
  }
  return g;
}

/** Trazado en planta: curvas suaves, horquillas en las subidas fuertes y cierre si es circuito */
function path(dist, grades, dx, spec, R) {
  const n = grades.length;
  const xs = new Float64Array(n + 1), ys = new Float64Array(n + 1);
  let h = R() * 6.28;
  const turn = spec.loop ? (2 * Math.PI) / dist : 0;
  const w = [0, 1, 2].map(() => ({ l: 250 + R() * 900, ph: R() * 6.28 }));
  let hairpinDir = 1, sinceHairpin = 0;
  for (let i = 0; i < n; i++) {
    const d = i * dx;
    // curvas que se compensan (seno de periodo corto): serpentea sin dar vueltas sobre sí misma
    let k = turn + w.reduce((s, q) => s + Math.sin(d / q.l + q.ph), 0) * 0.0011;
    sinceHairpin += dx;
    if (grades[i] > 0.07 && sinceHairpin > 450 + R() * 500) {
      // horquilla: giro de ~170° en ~60 m
      sinceHairpin = -60;
      hairpinDir *= -1;
    }
    if (sinceHairpin < 0) k += (hairpinDir * Math.PI * 0.95) / 60;
    h += k * dx;
    xs[i + 1] = xs[i] + Math.sin(h) * dx;
    ys[i + 1] = ys[i] + Math.cos(h) * dx;
  }
  if (spec.loop && spec.profile !== "final") {
    const ex = xs[n], ey = ys[n];
    for (let i = 0; i <= n; i++) { xs[i] -= (ex * i) / n; ys[i] -= (ey * i) / n; }
  }
  return { xs, ys };
}

function buildRoute(dist, spec) {
  const R = rng(spec.seed);
  const dx = 20;
  const { g } = rawGrades(dist, spec, R, dx);
  fitGrades(g, dx, spec);
  const { xs, ys } = path(dist, g, dx, spec, R);
  const lat0 = 40.0, lon0 = -4.0;
  const ky = 111195, kx = ky * Math.cos((lat0 * Math.PI) / 180);
  // la altitud se integra sobre la longitud real de cada tramo (el cierre del circuito la cambia un poco)
  const e0 = 300 + R() * 500;
  const ele = [e0];
  for (let i = 0; i < g.length; i++) {
    const L = Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]);
    ele.push(ele[i] + g[i] * L);
  }
  if (spec.loop && spec.profile !== "final") {
    const drift = ele[ele.length - 1] - e0;
    for (let i = 0; i < ele.length; i++) ele[i] -= (drift * i) / (ele.length - 1);
  }
  const pts = ele.map((e, i) => ({ lat: lat0 + ys[i] / ky, lon: lon0 + xs[i] / kx, ele: e }));
  const name = spec.name?.trim() || `${PROFILES[spec.profile].name} · ${(dist / 1000).toFixed(0)} km · +${Math.round(spec.ascent)} m`;
  const route = new Route(name, pts, { smoothMeters: 20 });
  route.synthetic = true;
  route.spec = { ...spec };
  return route;
}

/** Tiempo estimado (s) de una ruta rodando a una potencia constante */
export function estimateTime(route, physics, power) {
  let t = 0;
  const step = 50;
  for (let d = 0; d < route.total; d += step) {
    const g = route.avgGrade(d, d + step);
    const v = Math.min(70 / 3.6, Math.max(1.2, physics.steadySpeed(power, g)));
    t += Math.min(step, route.total - d) / v;
  }
  return t;
}

/**
 * Genera la ruta. En modo tiempo ajusta la distancia para que dure lo pedido
 * a un ritmo de resistencia (75 % de tu FTP).
 */
export function generateRoute(specIn, physics, ftp = 200) {
  const spec = { ...DEFAULT_SPEC, ...specIn };
  if (spec.mode === "time") {
    const P = ftp * 0.75;
    let dist = (spec.minutes * 60) * physics.steadySpeed(P, 0) * 0.9;
    let route;
    for (let i = 0; i < 5; i++) {
      route = buildRoute(dist, spec);
      const t = estimateTime(route, physics, P);
      const err = (spec.minutes * 60) / t;
      if (Math.abs(err - 1) < 0.02) break;
      dist *= err;
    }
    return route;
  }
  return buildRoute(spec.km * 1000, spec);
}

/** Exporta una ruta a GPX */
export function routeToGpx(route) {
  const esc = (s) => String(s).replace(/[<&>]/g, "");
  let pts = "";
  const every = Math.max(1, Math.round(10 / route.step));
  for (let i = 0; i < route.n; i += every) {
    pts += `<trkpt lat="${route.lat[i].toFixed(7)}" lon="${route.lon[i].toFixed(7)}"><ele>${route.ele[i].toFixed(1)}</ele></trkpt>\n`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PedalSim" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${esc(route.name)}</name><trkseg>
${pts}</trkseg></trk></gpx>`;
}

/**
 * Ruta a partir de una lista de pendientes (una cada `dx` m): la usan los puertos famosos.
 * El trazado en planta es inventado (curvas y horquillas); el perfil es el que se pasa.
 */
export function routeFromGrades(name, g, { dx = 20, e0 = 500, seed = 1 } = {}) {
  const R = rng(seed);
  const dist = g.length * dx;
  const { xs, ys } = path(dist, g, dx, { loop: false, profile: "climb" }, R);
  const lat0 = 40.0, lon0 = -4.0;
  const ky = 111195, kx = ky * Math.cos((lat0 * Math.PI) / 180);
  const ele = [e0];
  for (let i = 0; i < g.length; i++) ele.push(ele[i] + g[i] * Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]));
  const pts = ele.map((e, i) => ({ lat: lat0 + ys[i] / ky, lon: lon0 + xs[i] / kx, ele: e }));
  const route = new Route(name, pts, { smoothMeters: 20, maxGrade: 0.3 });
  route.synthetic = true;
  return route;
}
