/**
 * Avisos de terreno: subidas que vienen, rampas fuertes, último kilómetro, cima y meta.
 * Se dicen en voz alta (si está activado) y salen en pantalla.
 */
const n1 = (x) => x.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const kmTxt = (m) => (m >= 1000 ? `${n1(m / 1000)} kilómetros` : `${Math.round(m / 50) * 50} metros`);

export class TerrainAlerts {
  constructor({ toast, log }) {
    this.toast = toast;
    this.log = log;
    this.voice = true;
    this.reset();
  }

  reset() { this.fired = new Set(); this.lastRamp = -1e9; this._d = null; }

  /** iOS solo deja hablar después de un toque: se llama al pulsar Empezar */
  unlock() {
    if (this._unlocked || !window.speechSynthesis) return;
    try {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      speechSynthesis.speak(u);
      this._unlocked = true;
    } catch { /* sin voz */ }
  }

  say(text) {
    this.toast(text, 3500);
    this.log?.(`Aviso: ${text}`);
    if (!this.voice || !window.speechSynthesis) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "es-ES";
      const v = speechSynthesis.getVoices().find((x) => x.lang?.startsWith("es"));
      if (v) u.voice = v;
      u.rate = 1.05;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* sin voz */ }
  }

  _once(key, text) {
    if (this.fired.has(key)) return;
    this.fired.add(key);
    this.say(text);
  }

  /** Llamar a menudo mientras se rueda */
  update(sim) {
    const r = sim.route;
    if (!r || !sim.running) return;
    const d = sim.dist;
    // si se ha saltado hacia atrás (reinicio, otra ruta), se vuelven a permitir los avisos
    if (this._d != null && d < this._d - 50) this.reset();
    // al empezar a mitad de ruta no se avisa de lo que ya ha pasado
    const first = this._d == null;
    this._d = d;
    if (first) return;

    // subidas
    const c = r.nextClimb(d);
    if (c) {
      const top = c.start + c.length;
      // si la cima es la meta, el «último kilómetro» de la ruta sobra
      if (r.total - top < 400) this.fired.add("f1");
      const what = `${kmTxt(c.length)} al ${n1(c.avg * 100)} %`;
      const toStart = c.start - d;
      const k = `c${Math.round(c.start)}`;
      if (toStart > 0) {
        if (c.length >= 1000 && toStart <= 1000 && toStart > 600) this._once(`${k}-1k`, `Subida en 1 kilómetro: ${what}.`);
        else if (toStart <= 300) this._once(`${k}-300`, `En ${Math.round(toStart / 50) * 50 || 50} metros empieza una subida de ${what}.`);
      } else {
        const left = top - d;
        if (-toStart < 80) this._once(`${k}-go`, `Empieza la subida: ${what}.`);
        if (c.length >= 4000 && left <= c.length / 2 && left > c.length / 2 - 150) this._once(`${k}-half`, `Mitad de la subida. Quedan ${kmTxt(left)}.`);
        if (c.length >= 2000 && left <= 1000 && left > 850) this._once(`${k}-1k-top`, "Último kilómetro de subida.");
        if (left <= 30) this._once(`${k}-top`, "Cima. Buen trabajo.");
      }
    }

    // rampa fuerte a la vista (no más de una vez por minuto)
    if (sim.elapsed - this.lastRamp > 60 && d + 250 < r.total) {
      const ahead = r.avgGrade(d + 100, d + 250);
      const now = r.avgGrade(Math.max(0, d - 50), d + 50);
      if (ahead >= 0.1 && now < ahead - 0.03) {
        this.lastRamp = sim.elapsed;
        this.say(`Rampa al ${Math.round(ahead * 100)} % en 100 metros.`);
      }
    }

    // meta
    if (!sim.loop) {
      const left = r.total - d;
      if (r.total > 10000 && left <= 5000 && left > 4800) this._once("f5", "Quedan 5 kilómetros.");
      if (r.total > 3000 && left <= 1000 && left > 850) this._once("f1", "Último kilómetro.");
      if (r.total > 1000 && left <= 200 && left > 100) this._once("f200", "Últimos 200 metros. ¡A tope!");
    }
  }
}
