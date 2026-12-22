/**
 * Rival fantasma: tu mejor vez en esta ruta (o la última, si nunca la terminaste),
 * reproducida segundo a segundo a partir de la grabación guardada.
 */
import { loadTrack, trackIds } from "./export.js?v=20261222f";

export class Ghost {
  constructor() { this.clear(); }

  clear() { this.d = null; this.label = ""; this.total = 0; this._for = null; }

  get active() { return !!this.d; }

  /** Busca la mejor sesión con grabación en la ruta `name` */
  async load(name, sessions) {
    this.clear();
    this._for = name;
    if (!name) return false;
    const ids = await trackIds();
    const mine = sessions.filter((s) => s.route === name && ids.has(s.id) && s.durationS >= 60);
    if (!mine.length) return false;
    const done = mine.filter((s) => s.completed).sort((a, b) => a.durationS - b.durationS);
    const pick = done[0] || mine.sort((a, b) => b.date.localeCompare(a.date))[0];
    const rec = await loadTrack(pick.id).catch(() => null);
    if (!rec || this._for !== name || rec.samples.length < 60) return false;
    // distancia recorrida desde la salida, en cada segundo
    const d0 = rec.samples[0].dist || 0;
    const d = new Float64Array(rec.samples[rec.samples.length - 1].t + 1);
    let k = 0;
    for (let t = 0; t < d.length; t++) {
      while (k + 1 < rec.samples.length && rec.samples[k + 1].t <= t) k++;
      d[t] = (rec.samples[k].dist || 0) - d0;
    }
    this.d = d;
    this.total = pick.durationS;
    this.label = done[0] ? `tu mejor (${new Date(pick.date).toLocaleDateString("es-ES")})` : "tu última vez";
    return true;
  }

  /** Metros recorridos por el fantasma a los `t` s */
  at(t) {
    const d = this.d;
    if (!d) return 0;
    if (t >= d.length - 1) return d[d.length - 1];
    const i = Math.floor(t), f = t - i;
    return d[i] + (d[i + 1] - d[i]) * f;
  }

  /**
   * Diferencia con el fantasma: metros (positivo = vas por delante) y segundos
   * (cuánto antes/después pasó él por donde vas tú).
   */
  gap(t, myDist) {
    if (!this.d) return null;
    const meters = myDist - this.at(t);
    // ¿cuándo pasó el fantasma por mi distancia?
    const d = this.d;
    let lo = 0, hi = d.length - 1;
    if (myDist > d[hi]) return { meters, seconds: null, finished: true };
    while (lo < hi) { const m = (lo + hi) >> 1; if (d[m] < myDist) lo = m + 1; else hi = m; }
    return { meters, seconds: lo - t, finished: false };
  }
}
