// Guardado de datos: en la carpeta data/ del PC (a través de server.py) y copia en el navegador.
// Si el servidor no está, se usa solo el navegador.

const KEYS = ["profile", "sessions", "plan", "game", "routes"];

export const DEFAULT_PROFILE = {
  ftp: 200,             // potencia umbral funcional (W)
  ftpSource: "estimada",
  maxHr: 185,
  goal: "ftp",          // ftp | fondo | escalar | salud
  daysPerWeek: 3,
  minutes: 60,          // duración habitual de una sesión
  days: [2, 4, 6],      // 1 = lunes … 7 = domingo
};

class Store {
  constructor() {
    this.data = {
      profile: { ...DEFAULT_PROFILE },
      sessions: [],
      plan: null,
      game: { xp: 0, badges: {}, jersey: "rojo", frame: "azul", seenLevel: 1 },
      routes: [],
    };
    this.server = false;
    this._timers = {};
  }

  async load({ server = true } = {}) {
    for (const k of KEYS) {
      let v = null;
      if (server) try {
        const r = await fetch(`/api/data/${k}`);
        if (r.ok) { v = await r.json(); this.server = true; }
      } catch { /* sin servidor */ }
      if (v == null) {
        try { v = JSON.parse(localStorage.getItem(`pedalsim.${k}`) || "null"); } catch { v = null; }
      }
      if (v != null) {
        this.data[k] = Array.isArray(this.data[k]) ? v
          : (this.data[k] && typeof this.data[k] === "object" && v && typeof v === "object" && !Array.isArray(v))
            ? { ...this.data[k], ...v } : v;
      }
    }
    return this;
  }

  get(k) { return this.data[k]; }

  set(k, v) {
    this.data[k] = v;
    this.save(k);
  }

  /** Guarda con un pequeño retraso para agrupar cambios seguidos */
  save(k) {
    if (this.frozen) return; // otra pestaña de PedalSim manda ahora
    clearTimeout(this._timers[k]);
    this._timers[k] = setTimeout(() => this._write(k), 300);
  }

  async _write(k) {
    const body = JSON.stringify(this.data[k]);
    try { localStorage.setItem(`pedalsim.${k}`, body); } catch { /* lleno */ }
    if (this.server) {
      try {
        await fetch(`/api/data/${k}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
      } catch (e) { console.warn("No se pudo guardar en el PC:", e); }
    }
  }

  /** Exporta todo en un archivo (copia de seguridad) */
  exportAll() {
    const blob = new Blob([JSON.stringify(this.data, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pedalsim-copia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  async importAll(text) {
    const d = JSON.parse(text);
    for (const k of KEYS) if (k in d) { this.data[k] = d[k]; await this._write(k); }
  }
}

export const store = new Store();
