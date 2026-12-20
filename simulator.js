// Núcleo de la simulación: avanza por la ruta y decide qué pedir al rodillo.
//
// Modos:
//  - "erg-gears": marchas virtuales realistas. La app calcula la potencia que
//    corresponde a tu cadencia, la marcha y la pendiente, y se la pide al rodillo (ERG).
//  - "sim-gears": se envía al rodillo una pendiente "equivalente" escalada por la marcha (SIM).
//  - "sim": se envía la pendiente tal cual (SIM), sin marchas.
//  - "sim-level": pendiente de la ruta + un nivel de dureza que subes o bajas con ▲/▼
//    (como hace QZ: cada toque suma o resta pendiente). No necesita la cadencia.

export const LEVEL_MIN = -5, LEVEL_MAX = 10, LEVEL_STEP = 0.01; // 1 punto de dureza = 1 % de pendiente

export const MODES = {
  "sim-level": "Pendiente + dureza ▲▼ (recomendado)",
  "erg-gears": "Marchas virtuales (ERG)",
  "sim-gears": "Pendiente + marchas (SIM)",
  sim: "Solo pendiente (SIM)",
};

export class Simulator extends EventTarget {
  constructor({ physics, gearbox }) {
    super();
    this.physics = physics;
    this.gearbox = gearbox;
    this.route = null;
    this.mode = "erg-gears";
    this.difficulty = 1.0;      // 1 = pendiente real; 0.5 = la mitad (como "dificultad" de otras apps)
    this.minPower = 25;         // potencia mínima que se pide en ERG
    this.maxPower = 900;
    this.refRatio = 50 / 19;    // marcha de referencia para el modo sim-gears
    this.loop = false;
    this.level = 0;             // dureza extra en el modo sim-level
    this.reset();
  }

  reset() {
    this.dist = 0;
    this.v = 0;
    this.elapsed = 0;
    this.running = false;
    this.finished = false;
    this.targetPower = 0;
    this.trainerGrade = 0;
    this._gradeSent = 0;
    this.engaged = false;
    this.input = { power: 0, cadence: 0, hr: 0, speedKmh: 0 };
    this.stats = { energyJ: 0, powerSum: 0, powerN: 0, cadSum: 0, cadN: 0, hrSum: 0, hrN: 0, maxPower: 0, ascent: 0 };
    this._lastEle = null;
  }

  setRoute(route) {
    this.route = route;
    this.reset();
  }

  /** Datos que llegan del rodillo (real o simulado) */
  setInput(d) {
    if (d.power != null) this.input.power = d.power;
    if (d.cadence != null) this.input.cadence = d.cadence;
    if (d.hr != null) this.input.hr = d.hr;
    if (d.speedKmh != null) this.input.speedKmh = d.speedKmh;
  }

  /** Pendiente que "siente" el rodillo (con el factor de dificultad) */
  feltGrade(grade) {
    return grade >= 0 ? grade * this.difficulty : grade * Math.max(this.difficulty, 0.5);
  }

  tick(dt) {
    if (!this.route) return;
    const p = this.physics;
    const route = this.route;
    const realGrade = route.gradeAt(this.dist);
    const grade = this.feltGrade(realGrade);
    const cad = this.input.cadence;
    let command = null;

    if (!this.running) {
      // en pausa: resistencia suave para poder calentar
      if (this.mode === "erg-gears" || this.ergOverride != null) command = { type: "power", value: this.minPower + 40 };
      else command = { type: "grade", value: this.mode === "sim-level" ? this.level * LEVEL_STEP : 0 };
      this.targetPower = command.type === "power" ? command.value : 0;
      this.dispatchEvent(new CustomEvent("command", { detail: command }));
      return;
    }

    if (this.ergOverride != null) {
      // entrenamiento estructurado: manda el entrenamiento; la ruta es paisaje
      this.v = p.step(this.v, this.input.power, realGrade, dt);
      this.engaged = cad > 15;
      this.targetPower = this.ergOverride;
      command = { type: "power", value: Math.round(this.ergOverride) };
    } else if (this.mode === "erg-gears") {
      const vp = this.gearbox.speedAtCadence(cad);           // velocidad que marcan tus piernas
      const vFree = p.step(this.v, 0, realGrade, dt);         // velocidad si dejas de pedalear
      if (cad < 15 || vFree >= vp) {
        // rueda libre (no pedaleas o vas más rápido de lo que dan las piernas)
        this.engaged = false;
        this.v = vFree;
        this.targetPower = this.minPower;
      } else {
        // pedaleando "enganchado": la velocidad tiende a la de la cadencia
        this.engaged = true;
        const tau = 1.5; // s, suaviza los acelerones
        const a = Math.max(-1.5, Math.min(0.7, (vp - this.v) / tau));
        const vNext = this.v + a * dt;
        // potencia para mantener la velocidad + potencia para acelerar (limitada, para no dar golpes)
        const steady = (p.resistForce(vp, grade) * vp) / p.eta;
        const accel = Math.max(-150, Math.min(250, (p.massEff * a * vp) / p.eta));
        const target = steady + accel;
        this.targetPower = Math.max(this.minPower, Math.min(this.maxPower, target));
        this.v = Math.max(0, vNext);
      }
      command = { type: "power", value: Math.round(this.targetPower) };
    } else {
      // modos SIM: la velocidad sale de la potencia medida
      this.v = p.step(this.v, this.input.power, realGrade, dt);
      this.engaged = this.input.power > 5;
      let g = grade;
      if (this.mode === "sim-gears") {
        const k = this.gearbox.ratio / this.refRatio;
        g = (grade + p.crr) * k - p.crr;
      } else if (this.mode === "sim-level") {
        g = grade + this.level * LEVEL_STEP;
      }
      this.trainerGrade = Math.max(-0.1, Math.min(0.2, g));
      command = { type: "grade", value: this.trainerGrade, crr: p.crr, cw: 0.5 * p.rho * p.cda };
      this.targetPower = 0;
    }

    // avanzar
    this.dist += this.v * dt;
    this.elapsed += dt;
    const pw = this.input.power;
    const st = this.stats;
    st.energyJ += Math.max(0, pw) * dt;
    if (cad > 0 || pw > 0) {
      st.powerSum += pw * dt; st.powerN += dt;
      if (cad > 0) { st.cadSum += cad * dt; st.cadN += dt; }
    }
    if (this.input.hr > 0) { st.hrSum += this.input.hr * dt; st.hrN += dt; }
    st.maxPower = Math.max(st.maxPower, pw);
    const ele = route.eleAt(this.dist);
    if (this._lastEle != null && ele > this._lastEle) st.ascent += ele - this._lastEle;
    this._lastEle = ele;

    if (this.dist >= route.total) {
      if (this.loop) {
        this.dist -= route.total;
        this._lastEle = route.eleAt(this.dist);
      } else {
        this.dist = route.total;
        this.running = false;
        this.finished = true;
        this.dispatchEvent(new Event("finished"));
      }
    }
    if (command) this.dispatchEvent(new CustomEvent("command", { detail: command }));
  }

  get grade() { return this.route ? this.route.gradeAt(this.dist) : 0; }
  get avgPower() { return this.stats.powerN ? this.stats.powerSum / this.stats.powerN : 0; }
  get avgCadence() { return this.stats.cadN ? this.stats.cadSum / this.stats.cadN : 0; }
  get avgHr() { return this.stats.hrN ? this.stats.hrSum / this.stats.hrN : 0; }
  get avgSpeed() { return this.elapsed ? this.dist / this.elapsed : 0; }
}
