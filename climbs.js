/**
 * Puertos famosos: perfil kilómetro a kilómetro (pendiente media de cada km, aproximada
 * a partir de las altimetrías publicadas). El trazado en planta es inventado; la subida,
 * su longitud, su desnivel y dónde están las rampas se parecen a la real.
 */
import { routeFromGrades } from "./designer.js?v=20261221k";

export const CLIMBS = [
  { id: "angliru", name: "Angliru", from: "desde Riosa", region: "Asturias", len: 12.5, gain: 1245, top: 1573,
    km: [7.6, 7.0, 6.2, 9.4, 7.2, 3.0, 10.1, 13.9, 11.4, 17.4, 15.6, 12.6, 7.0],
    note: "El más duro de la Vuelta: 6 km finales por encima del 13 % y rampas del 23 % en la Cueña les Cabres." },
  { id: "covadonga", name: "Lagos de Covadonga", from: "desde Cangas de Onís", region: "Asturias", len: 12.6, gain: 925, top: 1134,
    km: [4.5, 6.5, 7.0, 9.5, 9.5, 7.5, 6.5, 6.0, 4.0, 7.0, 10.5, 8.0, 2.5],
    note: "La Huesera (km 4-5) y el Mirador de la Reina; descanso antes de la última rampa a los lagos." },
  { id: "covatilla", name: "La Covatilla", from: "desde Béjar", region: "Salamanca", len: 9.8, gain: 700, top: 1980,
    km: [5.5, 6.0, 6.5, 7.0, 9.5, 10.0, 8.5, 6.5, 6.0, 5.0],
    note: "Constante hasta el km 4 y luego dos kilómetros al 10 % antes de suavizar hacia la estación." },
  { id: "espuna", name: "Sierra Espuña", from: "desde Alhama de Murcia", region: "Murcia", len: 19.5, gain: 1000, top: 1200,
    km: [3.0, 4.0, 4.5, 5.0, 5.5, 6.0, 5.0, 4.5, 6.0, 6.5, 6.0, 5.5, 4.0, 5.0, 6.0, 6.5, 5.5, 5.0, 4.5, 4.0],
    note: "Subida larga y tendida por el parque regional: ideal para trabajar ritmo de fondo." },
  { id: "calobra", name: "Sa Calobra", from: "desde el puerto de Sa Calobra", region: "Mallorca", len: 9.4, gain: 670, top: 682,
    km: [6.0, 7.0, 7.5, 7.5, 8.0, 7.0, 7.0, 7.5, 6.5, 5.0],
    note: "La serpiente de Mallorca: pendiente muy regular entre horquillas y el famoso nudo de corbata arriba." },
  { id: "tourmalet", name: "Tourmalet", from: "desde Sainte-Marie-de-Campan", region: "Pirineos", len: 17.2, gain: 1268, top: 2115,
    km: [4.0, 5.0, 5.5, 6.5, 7.5, 8.0, 8.5, 9.0, 8.5, 8.5, 9.0, 9.5, 8.0, 8.5, 9.0, 10.0, 9.0, 8.5],
    note: "Empieza suave y se endurece: los últimos 10 km no bajan del 8 %." },
  { id: "alpe", name: "Alpe d'Huez", from: "desde Le Bourg-d'Oisans", region: "Alpes", len: 13.8, gain: 1120, top: 1850,
    km: [10.4, 10.0, 9.0, 7.8, 8.0, 8.5, 7.5, 9.0, 8.0, 7.8, 8.0, 7.5, 6.0, 5.0],
    note: "Las 21 curvas: lo más duro está al principio, luego un 8 % constante." },
  { id: "galibier", name: "Galibier", from: "desde Valloire", region: "Alpes", len: 18.1, gain: 1245, top: 2642,
    km: [4.5, 5.0, 6.0, 4.5, 5.5, 6.5, 7.0, 6.5, 6.5, 7.0, 6.5, 7.0, 7.5, 7.5, 8.0, 8.5, 9.0, 10.0, 11.0],
    note: "Muy largo y en altura: el último kilómetro, pasado el túnel, es el más duro." },
  { id: "ventoux", name: "Mont Ventoux", from: "desde Bédoin", region: "Provenza", len: 21.5, gain: 1610, top: 1910,
    km: [3.5, 4.5, 5.0, 5.5, 7.5, 9.5, 9.5, 9.0, 10.0, 9.0, 9.5, 9.0, 9.5, 8.5, 6.0, 7.5, 7.0, 8.0, 7.0, 7.5, 9.0, 10.0],
    note: "El bosque (km 6-14) es un muro al 9-10 %; arriba, el paisaje lunar y el viento." },
  { id: "mortirolo", name: "Mortirolo", from: "desde Mazzo", region: "Dolomitas", len: 12.4, gain: 1300, top: 1852,
    km: [8.0, 10.5, 11.5, 12.0, 11.0, 13.0, 12.5, 11.0, 10.5, 10.0, 9.0, 8.5, 7.0],
    note: "Sin respiro: casi todo por encima del 10 % por una carretera estrecha." },
  { id: "zoncolan", name: "Zoncolan", from: "desde Ovaro", region: "Alpes Cárnicos", len: 10.1, gain: 1210, top: 1730,
    km: [6.0, 8.0, 13.0, 14.0, 15.0, 14.0, 13.0, 15.0, 12.0, 9.0, 6.0],
    note: "Uno de los más duros del mundo: 6 km seguidos por encima del 13 %." },
  { id: "hautacam", name: "Hautacam", from: "desde Argelès-Gazost", region: "Pirineos", len: 13.6, gain: 1060, top: 1520,
    km: [5.0, 6.0, 8.0, 9.5, 10.0, 8.0, 9.0, 7.5, 9.0, 8.0, 6.5, 8.0, 7.5, 7.0],
    note: "Irregular, con rampas del 10 % que rompen el ritmo; final en alto clásico del Tour." },
  { id: "stelvio", name: "Stelvio", from: "desde Prato allo Stelvio", region: "Alpes italianos", len: 24.3, gain: 1808, top: 2757,
    km: [5.0, 5.5, 6.0, 6.5, 6.5, 7.0, 7.0, 7.5, 7.5, 8.0, 8.5, 8.0, 8.0, 8.5, 8.0, 8.5, 8.0, 8.5, 9.0, 8.0, 8.5, 8.5, 8.0, 8.0, 8.0],
    note: "48 horquillas y 24 km: un puerto para medir bien las fuerzas." },
];

/** Pendiente media de cada km (%), ajustada para que el desnivel total sea el real */
export function climbKms(c) {
  const n = Math.ceil(c.len - 1e-9);
  const lens = Array.from({ length: n }, (_, i) => Math.min(1, c.len - i));
  const raw = lens.map((L, i) => (c.km[i] ?? c.km[c.km.length - 1]) * L * 10);
  const k = c.gain / raw.reduce((a, b) => a + b, 0);
  return lens.map((L, i) => ({ len: L, pct: (c.km[i] ?? c.km[c.km.length - 1]) * k }));
}

export function climbMax(c) { return Math.max(...climbKms(c).map((x) => x.pct)); }

/** Crea la ruta del puerto: 600 m de aproximación llana y la subida */
export function climbRoute(c) {
  const dx = 20;
  const kms = climbKms(c);
  let seed = 0;
  for (const ch of c.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  let s = seed || 1;
  const R = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const g = [];
  for (let i = 0; i < 600 / dx; i++) g.push(0.005);
  kms.forEach((k, i) => {
    const next = kms[i + 1]?.pct ?? k.pct;
    const steps = Math.round((k.len * 1000) / dx);
    let wob = 0;
    for (let j = 0; j < steps; j++) {
      // variación suave dentro del km (las rampas reales no son planas) sin cambiar la media
      wob = wob * 0.9 + (R() - 0.5) * 0.5;
      const f = j / steps;
      const base = k.pct + (f > 0.8 ? (next - k.pct) * (f - 0.8) * 2.5 * 0.3 : 0);
      g.push((base + wob) / 100);
    }
    // corrige la media del km para que cuadre el desnivel
    const seg = g.slice(g.length - steps);
    const err = k.pct / 100 - seg.reduce((a, b) => a + b, 0) / steps;
    for (let j = g.length - steps; j < g.length; j++) g[j] += err;
  });
  const route = routeFromGrades(`${c.name} (${c.from})`, g, { dx, e0: c.top - c.gain, seed });
  route.climbId = c.id;
  return route;
}
