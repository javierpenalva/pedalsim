// Entrenamientos estructurados (en % de tu FTP) y el reproductor que los ejecuta en modo ERG.
//
// Un paso es {d: segundos, p: fracción de FTP} o una rampa {d, p0, p1}, o vatios fijos {d, w}.

const Z = { rec: 0.5, z2: 0.68, tempo: 0.83, ss: 0.9, thr: 1.0, vo2: 1.15, an: 1.35 };

const warm = (min = 8) => [
  { d: min * 60, p0: 0.45, p1: 0.72, label: "Calentamiento" },
];
const cool = (min = 6) => [{ d: min * 60, p0: 0.62, p1: 0.42, label: "Vuelta a la calma" }];
const fill = (sec, label = "Resistencia") => (sec >= 60 ? [{ d: Math.round(sec), p: Z.z2, label }] : []);
const total = (steps) => steps.reduce((s, x) => s + x.d, 0);

/** Repite un bloque [trabajo, descanso] n veces (sin el último descanso) */
function reps(n, work, rest) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ ...work, label: `${work.label} ${i + 1}/${n}` });
    if (i < n - 1 && rest) out.push({ ...rest });
  }
  return out;
}

export const WORKOUTS = {
  recuperacion: {
    name: "Recuperación activa", type: "rec", color: "#78909c",
    desc: "Pedaleo muy suave para recuperar las piernas. Cadencia alta y sin esfuerzo.",
    build: (min) => [{ d: 5 * 60, p0: 0.4, p1: 0.5, label: "Suave" }, { d: Math.max(5, min - 8) * 60, p: Z.rec, label: "Recuperación" }, { d: 3 * 60, p: 0.42, label: "Final" }],
  },
  resistencia: {
    name: "Resistencia (zona 2)", type: "z2", color: "#43a047",
    desc: "La base de todo: ritmo cómodo en el que puedes hablar. Mejora tu motor aeróbico.",
    build: (min) => {
      const core = Math.max(10, min - 14);
      const blocks = Math.max(1, Math.round(core / 15));
      const per = (core * 60) / blocks;
      const out = [...warm(8)];
      for (let i = 0; i < blocks; i++) out.push({ d: per, p: i % 2 ? 0.7 : 0.66, label: "Zona 2" });
      return [...out, ...cool(6)];
    },
  },
  tempo: {
    name: "Tempo", type: "tempo", color: "#fdd835",
    desc: "Bloques a ritmo sostenido, exigente pero controlado. Mejora la resistencia a ritmo alto.",
    build: (min) => {
      const avail = (min - 16) * 60;
      const n = Math.max(2, Math.min(4, Math.floor(avail / (20 * 60))));
      const work = Math.max(8 * 60, Math.floor((avail - (n - 1) * 300) / n / 60) * 60);
      const core = reps(n, { d: work, p: Z.tempo, label: "Tempo" }, { d: 300, p: 0.6, label: "Recupera" });
      return [...warm(10), ...core, ...fill(min * 60 - 16 * 60 - total(core)), ...cool(6)];
    },
  },
  sweetspot: {
    name: "Sweet Spot", type: "ss", color: "#fb8c00",
    desc: "Intervalos al 88–93 % de tu FTP: la forma más eficiente de subir el umbral.",
    build: (min) => {
      const avail = (min - 16) * 60;
      const work = min >= 75 ? 15 * 60 : min >= 55 ? 12 * 60 : 10 * 60;
      const n = Math.max(2, Math.min(5, Math.floor((avail + 240) / (work + 240))));
      const core = reps(n, { d: work, p: Z.ss, label: "Sweet Spot" }, { d: 240, p: 0.55, label: "Recupera" });
      return [...warm(10), ...core, ...fill(avail - total(core)), ...cool(6)];
    },
  },
  umbral: {
    name: "Umbral", type: "thr", color: "#e53935",
    desc: "Bloques largos a tu FTP. Duro: es el ritmo que podrías aguantar una hora.",
    build: (min) => {
      const avail = (min - 18) * 60;
      const work = min >= 80 ? 20 * 60 : min >= 60 ? 12 * 60 : 8 * 60;
      const n = Math.max(2, Math.min(4, Math.floor((avail + 300) / (work + 300))));
      const core = reps(n, { d: work, p: Z.thr, label: "Umbral" }, { d: 300, p: 0.55, label: "Recupera" });
      return [...warm(12), ...core, ...fill(avail - total(core)), ...cool(6)];
    },
  },
  vo2: {
    name: "VO2 máx", type: "vo2", color: "#8e24aa",
    desc: "Series cortas muy intensas. Suben tu techo aeróbico. Se sufre, pero son cortas.",
    build: (min) => {
      const avail = (min - 18) * 60;
      const n = Math.max(3, Math.min(8, Math.floor((avail + 180) / 360)));
      const core = reps(n, { d: 180, p: Z.vo2, label: "VO2" }, { d: 180, p: 0.5, label: "Recupera" });
      return [...warm(12), { d: 60, p: 1.0, label: "Activación" }, { d: 120, p: 0.55, label: "Recupera" }, ...core, ...fill(avail - total(core) - 180), ...cool(6)];
    },
  },
  piramide: {
    name: "Pirámide", type: "vo2", color: "#5e35b1",
    desc: "1-2-3-4-3-2-1 minutos por encima del umbral, con la misma recuperación.",
    build: (min) => {
      const core = [];
      for (const m of [1, 2, 3, 4, 3, 2, 1]) {
        core.push({ d: m * 60, p: 1.08, label: `Pirámide ${m}'` });
        core.push({ d: m * 60, p: 0.55, label: "Recupera" });
      }
      core.pop();
      return [...warm(10), ...core, ...fill((min - 16) * 60 - total(core)), ...cool(6)];
    },
  },
  sprints: {
    name: "Sprints", type: "an", color: "#d81b60",
    desc: "Esprints de 15 segundos a tope sobre una base de resistencia. Potencia y técnica.",
    build: (min) => {
      const n = min >= 60 ? 8 : 6;
      const core = reps(n, { d: 15, p: 1.8, label: "¡Sprint!" }, { d: 165, p: 0.55, label: "Recupera" });
      return [...warm(12), ...fill(5 * 60), ...core, ...fill((min - 23) * 60 - total(core)), ...cool(6)];
    },
  },
  rampa: {
    name: "Test de rampa (FTP)", type: "test", color: "#00897b", test: "ramp",
    desc: "Cada minuto sube la potencia hasta que no puedas más. Tu FTP será el 75 % de tu mejor minuto. Pedalea hasta el final de verdad.",
    build: (min, ftp = 200) => {
      const start = Math.max(60, Math.round((ftp * 0.4) / 10) * 10);
      const inc = Math.max(10, Math.round((ftp * 0.08) / 5) * 5);
      const out = [{ d: 300, p0: 0.35, p1: 0.45, label: "Calentamiento" }];
      for (let i = 0; i < 30; i++) out.push({ d: 60, w: start + i * inc, label: `Escalón ${i + 1}` });
      return out;
    },
  },
};

export function buildWorkout(id, minutes, ftp) {
  const w = WORKOUTS[id];
  if (!w) throw new Error("Entrenamiento desconocido: " + id);
  const steps = w.build(Math.max(20, minutes), ftp).filter((s) => s.d > 0);
  return { id, ...w, minutes, steps, duration: total(steps) };
}

/** Potencia de un paso en el segundo t dentro del paso */
export function stepPower(step, tIn, ftp, intensity = 1) {
  if (step.w != null) return step.w; // los vatios fijos (test) no se escalan
  const p = step.p != null ? step.p : step.p0 + (step.p1 - step.p0) * Math.min(1, tIn / step.d);
  return p * ftp * intensity;
}

/** TSS estimado de un entrenamiento */
export function workoutTss(wk, ftp) {
  if (wk.test) return 45; // el test acaba cuando no puedes más: unos 20-25 min de verdad
  let s = 0;
  for (const st of wk.steps) {
    const mid = stepPower(st, st.d / 2, ftp) / ftp;
    s += st.d * mid * mid;
  }
  return Math.round((s / 3600) * 100);
}

export class WorkoutPlayer extends EventTarget {
  constructor() {
    super();
    this.active = null;
  }

  start(workout, ftp) {
    this.active = workout;
    this.ftp = ftp;
    this.t = 0;
    this.idx = 0;
    this.tIn = 0;
    this.intensity = 1;
    this.lowCad = 0;
    this.result = null;
    this.dispatchEvent(new Event("change"));
  }

  stop(reason = "stop") {
    if (!this.active) return;
    const w = this.active;
    this.active = null;
    this.dispatchEvent(new CustomEvent("end", { detail: { workout: w, reason, t: this.t } }));
  }

  get step() { return this.active?.steps[this.idx]; }
  get next() { return this.active?.steps[this.idx + 1]; }
  get stepLeft() { return this.step ? this.step.d - this.tIn : 0; }
  get left() { return this.active ? this.active.duration - this.t : 0; }
  get power() { return this.step ? Math.round(stepPower(this.step, this.tIn, this.ftp, this.intensity)) : 0; }

  adjust(delta) {
    this.intensity = Math.max(0.5, Math.min(1.5, Math.round((this.intensity + delta) * 100) / 100));
    this.dispatchEvent(new Event("change"));
  }

  skip() {
    if (!this.active) return;
    this.t += this.stepLeft;
    this.idx++;
    this.tIn = 0;
    if (this.idx >= this.active.steps.length) this.stop("done");
    else this.dispatchEvent(new Event("change"));
  }

  /** Avanza el reloj del entrenamiento (solo mientras la sesión está en marcha) */
  tick(dt, cadence) {
    if (!this.active) return;
    this.t += dt;
    this.tIn += dt;
    // test de rampa: termina cuando ya no puedes mantener la cadencia
    if (this.active.test === "ramp" && this.idx >= 4) {
      this.lowCad = cadence < 50 ? this.lowCad + dt : 0;
      if (this.lowCad > 8) { this.stop("ramp-fail"); return; }
    }
    while (this.active && this.tIn >= this.step.d) {
      this.tIn -= this.step.d;
      this.idx++;
      if (this.idx >= this.active.steps.length) { this.stop("done"); return; }
      this.dispatchEvent(new Event("change"));
    }
  }
}
