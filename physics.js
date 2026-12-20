// Modelo físico del ciclista y cambio de marchas virtual.

export const G = 9.81;

export class Physics {
  constructor(p = {}) {
    this.set(p);
  }

  set(p) {
    this.riderKg = p.riderKg ?? 75;
    this.bikeKg = p.bikeKg ?? 9;
    this.crr = p.crr ?? 0.004;    // rodadura (asfalto bueno)
    this.cda = p.cda ?? 0.32;     // aerodinámica (manos arriba ~0.36, abajo ~0.30)
    this.rho = p.rho ?? 1.2;      // densidad del aire
    this.eta = p.eta ?? 0.975;    // rendimiento de la transmisión
    this.windMs = p.windMs ?? 0;  // viento de cara (+) o de cola (-)
  }

  get mass() { return this.riderKg + this.bikeKg; }
  /** Masa efectiva: incluye la inercia de las ruedas (~ +1,2 kg) */
  get massEff() { return this.mass + 1.2; }

  /** Fuerza que se opone al avance (N) a velocidad v (m/s) con pendiente grade (0.05 = 5 %) */
  resistForce(v, grade) {
    const th = Math.atan(grade);
    const air = v + this.windMs;
    return (
      this.mass * G * (this.crr * Math.cos(th) + Math.sin(th)) +
      0.5 * this.rho * this.cda * air * Math.abs(air)
    );
  }

  /** Potencia en los pedales necesaria para mantener v constante */
  powerForSpeed(v, grade) {
    return (this.resistForce(v, grade) * v) / this.eta;
  }

  /** Avanza la velocidad dt segundos con una potencia dada (integración en subpasos) */
  step(v, power, grade, dt) {
    const sub = Math.max(1, Math.ceil(dt / 0.05));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) {
      const drive = (Math.max(0, power) * this.eta) / Math.max(v, 1.0);
      const a = (drive - this.resistForce(v, grade)) / this.massEff;
      v = Math.max(0, v + a * h);
    }
    return v;
  }

  /** Velocidad de equilibrio para una potencia (búsqueda binaria) */
  steadySpeed(power, grade) {
    let lo = 0, hi = 30;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (this.powerForSpeed(mid, grade) > power) hi = mid; else lo = mid;
    }
    return lo;
  }
}

export const GEAR_PRESETS = {
  compact: { name: "Compacto 50/34 · 11-32 (11v)", rings: [34, 50], cogs: [32, 28, 24, 21, 19, 17, 15, 14, 13, 12, 11] },
  semi: { name: "Semicompacto 52/36 · 11-30 (11v)", rings: [36, 52], cogs: [30, 27, 24, 21, 19, 17, 15, 14, 13, 12, 11] },
  pro: { name: "Clásico 53/39 · 11-28 (12v)", rings: [39, 53], cogs: [28, 25, 23, 21, 19, 17, 16, 15, 14, 13, 12, 11] },
  oneby: { name: "1x 42 · 10-44 (12v)", rings: [42], cogs: [44, 38, 32, 28, 24, 21, 18, 16, 14, 12, 11, 10] },
  mtb: { name: "MTB 1x 32 · 10-51 (12v)", rings: [32], cogs: [51, 45, 39, 33, 28, 24, 21, 18, 15, 13, 11, 10] },
};

/**
 * Caja de cambios virtual.
 * rings: platos de menor a mayor. cogs: piñones de mayor a menor (índice alto = más duro).
 * Modo secuencial: todas las combinaciones útiles ordenadas por desarrollo, con 2 botones.
 */
export class Gearbox extends EventTarget {
  constructor(cfg = {}) {
    super();
    this.configure(cfg);
  }

  configure(cfg) {
    const preset = GEAR_PRESETS[cfg.preset] || GEAR_PRESETS.compact;
    this.presetKey = cfg.preset in GEAR_PRESETS ? cfg.preset : "compact";
    this.rings = cfg.rings || preset.rings;
    this.cogs = cfg.cogs || preset.cogs;
    this.wheelCirc = cfg.wheelCirc ?? 2.105; // 700x25c
    this.sequential = cfg.sequential ?? true;
    this.front = Math.min(this.rings.length - 1, cfg.front ?? this.rings.length - 1);
    this.rear = Math.min(this.cogs.length - 1, cfg.rear ?? Math.floor(this.cogs.length / 2));
    this._buildSequence();
    this.seqIdx = this._nearestSeq(this.ratio);
    if (this.sequential) this._applySeq();
  }

  _buildSequence() {
    // combinaciones sin cruces extremos, ordenadas por desarrollo y sin casi-duplicados
    const all = [];
    const nf = this.rings.length, nr = this.cogs.length;
    for (let f = 0; f < nf; f++) {
      for (let r = 0; r < nr; r++) {
        if (nf > 1) {
          if (f === 0 && r >= nr - 2) continue;  // plato pequeño con piñones pequeños
          if (f === nf - 1 && r <= 1) continue;  // plato grande con piñones grandes
        }
        all.push({ f, r, ratio: this.rings[f] / this.cogs[r] });
      }
    }
    all.sort((a, b) => a.ratio - b.ratio);
    this.seq = [];
    for (const g of all) {
      const last = this.seq[this.seq.length - 1];
      if (last && g.ratio / last.ratio < 1.035) continue; // casi igual que la anterior
      this.seq.push(g);
    }
  }

  _nearestSeq(ratio) {
    let best = 0;
    for (let i = 0; i < this.seq.length; i++) {
      if (Math.abs(this.seq[i].ratio - ratio) < Math.abs(this.seq[best].ratio - ratio)) best = i;
    }
    return best;
  }

  _applySeq() {
    const g = this.seq[this.seqIdx];
    this.front = g.f;
    this.rear = g.r;
  }

  get ratio() { return this.rings[this.front] / this.cogs[this.rear]; }
  get development() { return this.ratio * this.wheelCirc; }
  get label() { return `${this.rings[this.front]}×${this.cogs[this.rear]}`; }
  get position() {
    return this.sequential
      ? { index: this.seqIdx + 1, count: this.seq.length }
      : { index: this.rear + 1, count: this.cogs.length, front: this.front + 1, fronts: this.rings.length };
  }

  speedAtCadence(rpm) { return (rpm / 60) * this.development; }
  cadenceAtSpeed(v) { return (v / this.development) * 60; }

  _changed(dir) {
    this.dispatchEvent(new CustomEvent("shift", { detail: { dir } }));
  }

  /** dir +1 = más duro, -1 = más blando */
  shift(dir) {
    if (this.sequential) {
      const n = Math.max(0, Math.min(this.seq.length - 1, this.seqIdx + dir));
      if (n === this.seqIdx) return false;
      this.seqIdx = n;
      this._applySeq();
    } else {
      const n = Math.max(0, Math.min(this.cogs.length - 1, this.rear + dir));
      if (n === this.rear) return false;
      this.rear = n;
    }
    this._changed(dir);
    return true;
  }

  shiftFront(dir) {
    if (this.sequential) {
      // en secuencial, el "plato" salta 4 posiciones
      return this.shift(dir * 4);
    }
    const n = Math.max(0, Math.min(this.rings.length - 1, this.front + dir));
    if (n === this.front) return false;
    const oldRatio = this.ratio;
    this.front = n;
    // como un cambio real con compensación: busca el piñón que deja un desarrollo parecido pero un poco distinto
    let best = this.rear;
    for (let r = 0; r < this.cogs.length; r++) {
      const ratio = this.rings[n] / this.cogs[r];
      if (Math.abs(ratio - oldRatio * (dir > 0 ? 1.08 : 0.92)) <
          Math.abs(this.rings[n] / this.cogs[best] - oldRatio * (dir > 0 ? 1.08 : 0.92))) best = r;
    }
    this.rear = best;
    this._changed(dir);
    return true;
  }

  toJSON() {
    return { preset: this.presetKey, wheelCirc: this.wheelCirc, sequential: this.sequential, front: this.front, rear: this.rear };
  }
}
