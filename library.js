/**
 * Biblioteca de rutas: puertos famosos, rutas tipo y tus rutas guardadas, con su
 * distancia, desnivel, dureza y tiempo estimado a tu ritmo, para filtrar y ordenar.
 */
import { CLIMBS, climbRoute } from "./climbs.js?v=20261221i";
import { TEMPLATES, generateRoute, estimateTime } from "./designer.js?v=20261221i";

export const LEVELS = ["Suave", "Media", "Dura", "Muy dura", "Extrema"];

/** Rutas tipo con semilla fija: siempre salen iguales */
const TYPICAL = [
  { id: "t-llano30", name: "Llano de rodar", sub: "30 km casi sin cuestas", spec: { mode: "distance", km: 30, ascent: 90, profile: "llano", seed: 11 } },
  { id: "t-ondulado40", name: "Rompepiernas", sub: "40 km de repechos", spec: { mode: "distance", km: 40, ascent: 520, profile: "ondulado", seed: 23 } },
  { id: "t-puerto25", name: "Puerto de 1ª", sub: "25 km con un puerto al 7 %", spec: { mode: "distance", km: 25, ascent: 900, profile: "puerto", climbGrade: 7, seed: 31 } },
  { id: "t-final35", name: "Final en alto", sub: "35 km y meta arriba", spec: { mode: "distance", km: 35, ascent: 650, profile: "final", climbGrade: 7, loop: false, seed: 47 } },
  { id: "t-reina60", name: "Etapa reina", sub: "60 km de montaña", spec: { mode: "distance", km: 60, ascent: 2000, profile: "puertos", climbGrade: 7.5, seed: 59 } },
  { id: "t-fondo90", name: "Gran fondo", sub: "90 km ondulados", spec: { mode: "distance", km: 90, ascent: 1100, profile: "ondulado", seed: 71 } },
  { id: "t-recup20", name: "Recuperación", sub: "20 km llanos y suaves", spec: { mode: "distance", km: 20, ascent: 30, profile: "llano", seed: 83 } },
];

/** Todas las rutas disponibles. `saved` = rutas guardadas del diseñador. */
export function libraryItems(saved = []) {
  const items = [];
  for (const c of CLIMBS) {
    items.push({ id: `c-${c.id}`, group: "puertos", name: c.name, sub: `${c.from} · ${c.region}`, note: c.note, climbId: c.id, make: () => climbRoute(c) });
  }
  for (const t of TYPICAL) {
    items.push({ id: t.id, group: "tipo", name: t.name, sub: t.sub, spec: t.spec, make: (physics, ftp) => { const r = generateRoute({ ...t.spec, name: t.name }, physics, ftp); return r; } });
  }
  for (const r of saved) {
    items.push({ id: `s-${r.id}`, group: "mias", name: r.spec?.name || r.name || "Mi ruta", sub: "Guardada en el diseñador", spec: r.spec, make: (physics, ftp) => generateRoute(r.spec, physics, ftp) });
  }
  return items;
}

const cache = new Map();

/** Datos de una ruta (se calculan una vez): km, desnivel, pendiente máx., dureza y tiempo estimado */
export function routeStats(item, physics, ftp, power) {
  const key = `${item.id}|${JSON.stringify(item.spec || "")}|${Math.round(power)}`;
  if (cache.has(key)) return cache.get(key);
  const route = item._route || (item._route = item.make(physics, ftp));
  let up = 0, maxG = 0;
  for (let i = 1; i < route.n; i++) { const d = route.ele[i] - route.ele[i - 1]; if (d > 0) up += d; }
  // pendiente máxima sostenida 200 m (las puntas de 5 m no cuentan)
  for (let d = 0; d + 200 <= route.total; d += 50) maxG = Math.max(maxG, route.avgGrade(d, d + 200));
  const km = route.total / 1000;
  // índice de dureza (parecido al FIETS de los puertos): lo empinado (desnivel² / distancia)
  // más la carga total de subir (desnivel), y un extra si hay rampas muy fuertes
  const score = (up * up) / (Math.max(1, km) * 10000) + up / 400 + (maxG > 0.15 ? 1.5 : 0);
  const level = score < 1 ? 0 : score < 3 ? 1 : score < 6 ? 2 : score < 11 ? 3 : 4;
  const est = estimateTime(route, physics, power);
  const st = { km, up, maxG, level, score, est, route };
  cache.set(key, st);
  return st;
}

/** Perfil en SVG coloreado por pendiente */
export function profileSvg(route, gcol, W = 300, H = 56) {
  const N = 60, step = route.total / N;
  let eMin = Infinity, eMax = -Infinity;
  for (let i = 0; i <= N; i++) { const e = route.eleAt(i * step); eMin = Math.min(eMin, e); eMax = Math.max(eMax, e); }
  const span = Math.max(30, eMax - eMin);
  const Y = (e) => H - 3 - ((e - eMin) / span) * (H - 8);
  let out = "";
  for (let i = 0; i < N; i++) {
    const d0 = i * step, d1 = d0 + step;
    const x0 = (i / N) * W, x1 = ((i + 1) / N) * W;
    out += `<path d="M${x0.toFixed(1)},${H} L${x0.toFixed(1)},${Y(route.eleAt(d0)).toFixed(1)} L${x1.toFixed(1)},${Y(route.eleAt(d1)).toFixed(1)} L${x1.toFixed(1)},${H}Z" fill="${gcol(route.avgGrade(d0, d1))}"/>`;
  }
  return `<svg class="climb-mini" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${out}</svg>`;
}
