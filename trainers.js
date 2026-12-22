// Conexión con el rodillo: FTMS por Web Bluetooth (QZ o bici con FTMS),
// pulsómetro Bluetooth y un rodillo simulado para probar sin bici.
//
// Todos emiten el evento "data" con {power, cadence, speedKmh, hr} y aceptan
// setTargetPower(w) y setSimulation(grade, crr, cw).

const FTMS = 0x1826;
const IBD = 0x2ad2;           // Indoor Bike Data
const CONTROL = 0x2ad9;       // Fitness Machine Control Point
const FEATURE = 0x2acc;
const STATUS = 0x2ada;
const POWER_RANGE = 0x2ad8;
const HRS = 0x180d;
const HR_MEAS = 0x2a37;
const CPS = 0x1818;           // Cycling Power (alternativa para leer datos)

const RESULT = { 1: "OK", 2: "no soportado", 3: "parámetro inválido", 4: "fallo", 5: "control no permitido" };
const OPNAME = { 0: "Pedir control", 1: "Reset", 5: "Potencia objetivo", 7: "Iniciar", 8: "Parar", 0x11: "Simulación" };

export function bluetoothAvailable() {
  return !!(navigator.bluetooth && window.isSecureContext);
}

/** UUID corto (0x180d) → forma larga en texto; algunos navegadores (Bluefy) solo aceptan texto */
const uuid = (u) => (typeof u === "number" ? `0000${u.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb` : u);
/** UUID en forma larga y minúsculas: el iPhone (Bluefy) puede darlos en mayúsculas o cortos («2A63») */
export function normUuid(u) {
  if (typeof u === "number") return uuid(u);
  let x = String(u || "").trim().toLowerCase();
  if (/^(0x)?[0-9a-f]{4}$/.test(x)) return uuid(parseInt(x.replace("0x", ""), 16));
  if (/^[0-9a-f]{8}$/.test(x)) return `${x}-0000-1000-8000-00805f9b34fb`;
  if (/^[0-9a-f]{32}$/.test(x)) x = `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  return x;
}
const sameUuid = (a, b) => normUuid(a) === normUuid(b);

/**
 * Abre la lista de dispositivos. Si el navegador rechaza las opciones (y no es que el usuario
 * haya cancelado), lo intenta con opciones más simples y deja constancia en el registro.
 */
async function pickDevice(tries, log) {
  let last;
  for (const [i, o] of tries.entries()) {
    const opts = { ...o, optionalServices: (o.optionalServices || []).map(uuid) };
    if (opts.filters) opts.filters = opts.filters.map((f) => (f.services ? { ...f, services: f.services.map(uuid) } : f));
    try {
      return await navigator.bluetooth.requestDevice(opts);
    } catch (e) {
      if (e.name === "NotFoundError" && /cancel/i.test(e.message || "cancel")) throw e;
      last = e;
      log(`Búsqueda Bluetooth ${i + 1}/${tries.length} rechazada: ${e.name}: ${e.message}`, "warn");
    }
  }
  throw last;
}

/** Lee el paquete Indoor Bike Data de FTMS */
export function parseIndoorBikeData(dv) {
  const flags = dv.getUint16(0, true);
  let o = 2;
  const out = {};
  if (!(flags & 0x0001)) { out.speedKmh = dv.getUint16(o, true) / 100; o += 2; } // bit 0 invertido
  if (flags & 0x0002) o += 2;                                                     // velocidad media
  if (flags & 0x0004) { out.cadence = dv.getUint16(o, true) / 2; o += 2; }
  if (flags & 0x0008) o += 2;                                                     // cadencia media
  if (flags & 0x0010) { out.distance = dv.getUint16(o, true) | (dv.getUint8(o + 2) << 16); o += 3; }
  if (flags & 0x0020) { out.resistance = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0040) { out.power = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0080) o += 2;                                                     // potencia media
  if (flags & 0x0100) o += 5;                                                     // energía
  if (flags & 0x0200) { out.hr = dv.getUint8(o); o += 1; }
  return out;
}

/** Escribe en una característica; usa writeValue si el navegador (p. ej. Bluefy) no tiene las variantes nuevas */
async function gattWrite(ch, bytes, withoutResponse = false) {
  if (withoutResponse && ch.writeValueWithoutResponse) return ch.writeValueWithoutResponse(bytes);
  if (!withoutResponse && ch.writeValueWithResponse) return ch.writeValueWithResponse(bytes);
  return ch.writeValue(bytes);
}

function parseHeartRate(dv) {
  const flags = dv.getUint8(0);
  return flags & 1 ? dv.getUint16(1, true) : dv.getUint8(1);
}

/** Cola de escrituras: una operación GATT a la vez; de cada tipo solo se envía la última */
class WriteQueue {
  constructor(char, log) {
    this.char = char;
    this.log = log;
    this.pending = new Map();
    this.busy = false;
  }
  push(key, bytes) {
    this.pending.set(key, bytes);
    this._run();
  }
  async _run() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.pending.size) {
        const [key, bytes] = this.pending.entries().next().value;
        this.pending.delete(key);
        try {
          await gattWrite(this.char, bytes);
        } catch (e) {
          this.log(`Error al escribir (${key}): ${e.message}`, "warn");
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    } finally {
      this.busy = false;
    }
  }
}

export class FtmsTrainer extends EventTarget {
  constructor(log = console.log) {
    super();
    this.log = log;
    this.device = null;
    this.connected = false;
    this.kind = "ftms";
    this.lastData = {};
    this._wantControl = false;
  }

  get name() { return this.device?.name || "Rodillo FTMS"; }

  async connect({ showAll = false, onPicked } = {}) {
    if (!bluetoothAvailable()) throw new Error("Este navegador no tiene Web Bluetooth (usa Chrome o Edge en http://localhost)");
    this.device = await pickDevice(showAll
      ? [{ acceptAllDevices: true, optionalServices: [FTMS, HRS, CPS] }]
      : [{ filters: [{ services: [FTMS] }], optionalServices: [HRS, CPS] }, { acceptAllDevices: true, optionalServices: [FTMS, HRS, CPS] }], this.log);
    onPicked?.();
    this.device.addEventListener("gattserverdisconnected", () => this._onDisconnect());
    await this._setup();
  }

  async _setup() {
    this.log(`Conectando con ${this.name}…`);
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(FTMS);
    const chars = await svc.getCharacteristics();
    const has = (u) => chars.find((c) => sameUuid(c.uuid, uuid(u)));
    this.log(`Características FTMS: ${chars.map((c) => c.uuid.slice(4, 8)).join(", ")}`);

    const feat = has(FEATURE);
    if (feat) {
      try {
        const dv = await feat.readValue();
        const target = dv.getUint32(4, true);
        this.features = {
          power: !!(target & (1 << 3)),
          sim: !!(target & (1 << 13)),
          resistance: !!(target & (1 << 2)),
        };
        this.log(`El rodillo admite: potencia objetivo ${this.features.power ? "sí" : "no"}, simulación ${this.features.sim ? "sí" : "no"}, resistencia ${this.features.resistance ? "sí" : "no"}`);
      } catch (e) { this.log("No pude leer las capacidades: " + e.message, "warn"); }
    }
    const pr = has(POWER_RANGE);
    if (pr) {
      try {
        const dv = await pr.readValue();
        this.powerRange = { min: dv.getInt16(0, true), max: dv.getInt16(2, true) };
        this.log(`Rango de potencia: ${this.powerRange.min}–${this.powerRange.max} W`);
      } catch { /* opcional */ }
    }

    const data = has(IBD);
    if (!data) throw new Error("El dispositivo no envía Indoor Bike Data (0x2AD2)");
    data.addEventListener("characteristicvaluechanged", (e) => {
      const d = parseIndoorBikeData(e.target.value);
      this.lastData = { ...this.lastData, ...d };
      this.dispatchEvent(new CustomEvent("data", { detail: d }));
    });
    await data.startNotifications();

    const st = has(STATUS);
    if (st) {
      try {
        st.addEventListener("characteristicvaluechanged", (e) => {
          const op = e.target.value.getUint8(0);
          if (op === 0xff) { this.log("El rodillo ha cedido el control a otra app", "warn"); this._requestControl(); }
        });
        await st.startNotifications();
      } catch { /* opcional */ }
    }

    this.control = has(CONTROL);
    if (this.control) {
      this.control.addEventListener("characteristicvaluechanged", (e) => {
        const dv = e.target.value;
        if (dv.getUint8(0) !== 0x80) return;
        const op = dv.getUint8(1), res = dv.getUint8(2);
        if (res !== 1 || op === 0 || op === 7) this.log(`Rodillo: ${OPNAME[op] ?? "op " + op} → ${RESULT[res] ?? res}`, res === 1 ? "info" : "warn");
        if (res === 5) setTimeout(() => this._requestControl(), 500);
      });
      await this.control.startNotifications();
      this.queue = new WriteQueue(this.control, this.log);
      await this._requestControl();
    } else {
      this.log("Sin punto de control: solo puedo leer datos, no mover la resistencia", "warn");
    }

    // pulso a través del mismo dispositivo, si lo ofrece (QZ suele hacerlo)
    try {
      const hrs = await server.getPrimaryService(HRS);
      const hr = await hrs.getCharacteristic(HR_MEAS);
      hr.addEventListener("characteristicvaluechanged", (e) =>
        this.dispatchEvent(new CustomEvent("data", { detail: { hr: parseHeartRate(e.target.value) } })));
      await hr.startNotifications();
      this.log("Pulso disponible a través del rodillo");
    } catch { /* no hay pulso */ }

    this.connected = true;
    this.dispatchEvent(new Event("connected"));
    this.log(`Conectado a ${this.name}`, "ok");
  }

  async _requestControl() {
    if (!this.queue) return;
    this.queue.push("control", new Uint8Array([0x00]));
    this.queue.push("start", new Uint8Array([0x07]));
  }

  setTargetPower(w) {
    if (!this.queue) return;
    const b = new DataView(new ArrayBuffer(3));
    b.setUint8(0, 0x05);
    b.setInt16(1, Math.round(w), true);
    this.queue.push("target", new Uint8Array(b.buffer));
  }

  /** grade en tanto por uno (0.05 = 5 %) */
  setSimulation(grade, crr = 0.004, cw = 0.39, windMs = 0) {
    if (!this.queue) return;
    const b = new DataView(new ArrayBuffer(7));
    b.setUint8(0, 0x11);
    b.setInt16(1, Math.round(windMs * 1000), true);
    b.setInt16(3, Math.round(grade * 10000), true);    // resolución 0,01 %
    b.setUint8(5, Math.max(0, Math.min(255, Math.round(crr * 10000))));
    b.setUint8(6, Math.max(0, Math.min(255, Math.round(cw * 100))));
    this.queue.push("target", new Uint8Array(b.buffer));
  }

  async disconnect() {
    this._manual = true;
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }

  async _onDisconnect() {
    this.connected = false;
    this.queue = null;
    this.dispatchEvent(new Event("disconnected"));
    if (this._manual) { this._manual = false; this.log("Desconectado"); return; }
    this.log("Se ha perdido la conexión, reintentando…", "warn");
    if (this._reconnecting) return;
    this._reconnecting = true;
    try {
      for (let i = 1; i <= 5; i++) {
        await new Promise((r) => setTimeout(r, 1500 * i));
        if (this._manual) { this._manual = false; return; } // se pulsó Desconectar mientras reintentaba
        try { await this._setup(); return; } catch (e) { this.log(`Reintento ${i}: ${e.message}`, "warn"); }
      }
      this.log("No he podido reconectar. Pulsa Conectar otra vez.", "error");
    } finally { this._reconnecting = false; }
  }
}

/**
 * Bkool directa, sin QZ. Bkool no usa FTMS sino un servicio propio en el que se escriben
 * páginas del estándar ANT+ FE-C (potencia objetivo 0x31, pendiente 0x33…).
 * Protocolo tomado del controlador de Bkool de QZ (qdomyos-zwift, src/devices/bkoolbike),
 * que es de código abierto. La Smart Bike v1 se anuncia como «BKOOLFITNESSBIKE».
 *
 * Datos que llegan: potencia por Cycling Power Measurement (0x2A63) y cadencia por la
 * característica propia f03ee006 (valor/36).
 */
const BK_BASE = (n) => `f03ee${n.toString(16).padStart(3, "0")}-4910-473c-be46-960948c2f59c`;
// La Smart Bike v1 anuncia el servicio propio f03eee01-… (visto en Windows); las características
// las nombra QZ como f03ee002 (control) y f03ee006 (cadencia). Aceptamos las dos grafías.
const BK_ALT = (n) => `f03eee${n.toString(16).padStart(2, "0")}-4910-473c-be46-960948c2f59c`;
const BK_WRITES = [BK_BASE(2), BK_ALT(2)];
const BK_CADENCES = [BK_BASE(6), BK_ALT(6)];
const CP_MEAS = 0x2a63;

const hex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
const toHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, "0")).join(" ");

/** Comandos FE-C tal y como los envía QZ (exportados para las pruebas) */
export const BkoolProtocol = {
  model(name = "") {
    const n = name.toUpperCase();
    if (n === "BKOOLSMARTPRO2") return "pro2";
    if (n.startsWith("BKOOLFITNESSBIKE") || n.startsWith("BKOOLFBIKE")) return "bike";
    return "pro";
  },
  init(model) {
    if (model === "pro2") return [hex("3025ffffffff0000"), hex("372523ff67094200"), this.grade(0, model), hex("3225ffffff297f64")];
    const p = [hex("3025ffffffffff00"), hex("3225ffffff1e7f00"), hex("3325ffffff204e00"), hex("374c1dff800c4621")];
    if (model === "bike") p.push(hex("37c819ffe00a4621"), hex("37c819ffe00a4621"), hex("3225ffffff257f00"));
    else p.push(hex("37ee16ff800c4621"));
    return p;
  },
  /** página 0x31: potencia objetivo en cuartos de vatio */
  power(w) {
    const q = Math.max(0, Math.min(65535, Math.round(w * 4)));
    return new Uint8Array([0x31, 0x25, 0xff, 0xff, 0xff, 0xff, q & 0xff, q >> 8]);
  },
  /** página 0x33: pendiente en % ((pct + 200) × 100) y rodadura */
  grade(pct, model) {
    const g = Math.max(0, Math.min(40000, Math.round((pct + 200) * 100)));
    return new Uint8Array([0x33, 0x25, 0xff, 0xff, 0xff, g & 0xff, g >> 8, model === "pro2" ? 0x50 : 0xa0]);
  },
  /** cadencia de f03ee006: 5 bytes, uint16 LE en 2-3, dividido entre 36 (o byte 4 en la Pro 2) */
  cadence(dv, model) {
    if (dv.byteLength !== 5) return -1;
    if (model === "pro2") { const r = dv.getUint8(4); return r <= 200 ? r : -1; }
    const raw = dv.getUint16(2, true);
    if (raw === 0) return 0;
    const c = raw / 36;
    return c <= 200 ? c : -1;
  },
};

export class BkoolTrainer extends EventTarget {
  constructor(log = console.log) {
    super();
    this.log = log;
    this.kind = "bkool";
    this.connected = false;
    this.device = null;
    this.lastData = {};
    this._q = [];
    this._busy = false;
  }

  get name() { return this.device?.name || "Bkool"; }

  async connect({ showAll = false, onPicked } = {}) {
    if (!bluetoothAvailable()) throw new Error("Este navegador no tiene Web Bluetooth (usa Chrome o Edge en http://localhost)");
    // Lo justo: el servicio propio de la Bkool (f03eee01, y la otra grafía por si acaso) + potencia
    const optionalServices = [BK_ALT(1), BK_BASE(1), CPS, 0x1816, HRS, FTMS];
    const byName = { filters: [{ namePrefix: "Bkool" }], optionalServices };
    const all = { acceptAllDevices: true, optionalServices };
    // último intento: solo los servicios estándar (algún navegador rechaza los UUID largos)
    const std = { acceptAllDevices: true, optionalServices: [CPS, 0x1816, HRS, FTMS] };
    this.device = await pickDevice(showAll ? [all, std] : [byName, all, std], this.log);
    onPicked?.();
    this.log(`Elegido: ${this.device.name || "(sin nombre)"}`);
    this.device.addEventListener("gattserverdisconnected", () => this._onDisconnect());
    await this._setup();
  }

  async _setup() {
    this.model = BkoolProtocol.model(this.device.name);
    this.log(`Conectando con ${this.name} (modelo: ${{ bike: "Smart Bike", pro: "Smart Pro", pro2: "Smart Pro 2" }[this.model]})…`);
    const server = await this.device.gatt.connect();
    const services = await server.getPrimaryServices();
    this.writeChar = null;
    this._guessWrite = null;
    let power = false, cad = false;
    for (const s of services) {
      let chars = [];
      try { chars = await s.getCharacteristics(); } catch { continue; }
      // diagnóstico: así sabemos qué ofrece la bici si algo falla
      this.log(`Servicio ${s.uuid.slice(0, 8)}: ${chars.map((c) => c.uuid.slice(0, 8) + "[" + ["read", "write", "writeWithoutResponse", "notify", "indicate"].filter((p) => c.properties[p]).map((p) => p[0] + (p === "writeWithoutResponse" ? "n" : "")).join("") + "]").join(", ")}`);
      for (const c of chars) {
        const cu = normUuid(c.uuid), su = normUuid(s.uuid);
        if (BK_WRITES.includes(cu)) this.writeChar = c;
        else if (!this.writeChar && su.startsWith("f03ee") && (c.properties.write || c.properties.writeWithoutResponse)) {
          this._guessWrite = c; // por si la característica de control tuviera otro nombre
        }
        if (!(c.properties.notify || c.properties.indicate)) continue;
        c.addEventListener("characteristicvaluechanged", (e) => this._onValue(cu, e.target.value));
        try { await c.startNotifications(); } catch (e) { this.log(`No pude suscribirme a ${c.uuid.slice(0, 8)}: ${e.message}`, "warn"); continue; }
        if (cu === uuid(CP_MEAS)) power = true;
        if (BK_CADENCES.includes(cu)) cad = true;
      }
    }
    if (!this.writeChar && this._guessWrite) {
      this.writeChar = this._guessWrite;
      this.log(`Uso ${this.writeChar.uuid.slice(0, 8)} como canal de control de Bkool`, "warn");
    }
    this.log(`Potencia: ${power ? "sí" : "no"} · cadencia Bkool: ${cad ? "sí" : "no"} · control: ${this.writeChar ? "sí" : "no"}`, this.writeChar ? "info" : "warn");
    if (!this.writeChar) {
      this.log("No encuentro el canal de control de Bkool (f03ee002): solo podré leer datos. Mándame este registro.", "warn");
    } else {
      this._withoutResponse = this.writeChar.properties.writeWithoutResponse && !this.writeChar.properties.write;
      for (const p of BkoolProtocol.init(this.model)) this._push("init", p, p[0] === 0x37 ? 400 : 120, true);
    }
    this._cadT = 0;
    clearInterval(this._cadTimer);
    this._cadTimer = setInterval(() => {
      if (this.lastData.cadence > 0 && performance.now() - this._cadT > 3000) this._emit({ cadence: 0 });
    }, 1000);
    this.connected = true;
    this.dispatchEvent(new Event("connected"));
    this.log(`Conectado a ${this.name} sin QZ`, "ok");
  }

  _emit(d) {
    this.lastData = { ...this.lastData, ...d };
    this.dispatchEvent(new CustomEvent("data", { detail: d }));
  }

  _onValue(id, dv) {
    const uuid = normUuid(id);
    this._dataT = performance.now();
    if (uuid === normUuid(CP_MEAS)) {
      if (dv.byteLength >= 4) this._emit({ power: dv.getInt16(2, true) });
    } else if (BK_CADENCES.includes(uuid)) {
      const c = BkoolProtocol.cadence(dv, this.model);
      if (c >= 0) { this._cadT = performance.now(); this._emit({ cadence: c }); }
    } else if (uuid === normUuid(HR_MEAS)) {
      this._emit({ hr: parseHeartRate(dv) });
    } else if (!this._seen?.has(uuid)) {
      (this._seen ??= new Set()).add(uuid);
      this.log(`Datos en ${uuid.slice(0, 8)}: ${toHex(new Uint8Array(dv.buffer))}`);
    }
  }

  /** cola: una escritura a la vez; las órdenes de control (potencia/pendiente) se sustituyen por la última */
  _push(key, bytes, gap = 120, keep = false) {
    if (!keep) this._q = this._q.filter((x) => x.key !== key);
    this._q.push({ key, bytes, gap });
    this._run();
  }

  async _run() {
    if (this._busy) return;
    this._busy = true;
    try {
      while (this._q.length && this.writeChar) {
        const { key, bytes, gap } = this._q.shift();
        try {
          await gattWrite(this.writeChar, bytes, this._withoutResponse);
          if (key === "init") this.log(`Bkool ← ${toHex(bytes)}`);
        } catch (e) {
          this.log(`Error al escribir en la Bkool (${key}): ${e.message}`, "warn");
        }
        await new Promise((r) => setTimeout(r, gap));
      }
    } finally {
      this._busy = false;
    }
  }

  setTargetPower(w) { this._push("ctl", BkoolProtocol.power(w)); }

  /** grade en tanto por uno (0.05 = 5 %) */
  setSimulation(grade) { this._push("ctl", BkoolProtocol.grade(grade * 100, this.model)); }

  async disconnect() {
    this._manual = true;
    clearInterval(this._cadTimer);
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }

  async _onDisconnect() {
    this.connected = false;
    this.writeChar = null;
    this._q = [];
    clearInterval(this._cadTimer);
    this.dispatchEvent(new Event("disconnected"));
    if (this._manual) { this._manual = false; this.log("Desconectado"); return; }
    this.log("Se ha perdido la conexión con la Bkool, reintentando…", "warn");
    if (this._reconnecting) return;
    this._reconnecting = true;
    try {
      for (let i = 1; i <= 5; i++) {
        await new Promise((r) => setTimeout(r, 1500 * i));
        if (this._manual) { this._manual = false; return; } // se pulsó Desconectar mientras reintentaba
        try { await this._setup(); return; } catch (e) { this.log(`Reintento ${i}: ${e.message}`, "warn"); }
      }
      this.log("No he podido reconectar. Pulsa Conectar otra vez.", "error");
    } finally { this._reconnecting = false; }
  }
}

export class HeartRateMonitor extends EventTarget {
  constructor(log = console.log) { super(); this.log = log; }
  async connect() {
    this.device = await pickDevice([{ filters: [{ services: [HRS] }] }, { acceptAllDevices: true, optionalServices: [HRS] }], this.log);
    const server = await this.device.gatt.connect();
    const ch = await (await server.getPrimaryService(HRS)).getCharacteristic(HR_MEAS);
    ch.addEventListener("characteristicvaluechanged", (e) =>
      this.dispatchEvent(new CustomEvent("data", { detail: { hr: parseHeartRate(e.target.value) } })));
    await ch.startNotifications();
    this.log(`Pulsómetro conectado: ${this.device.name}`, "ok");
  }
}

/**
 * Rodillo simulado: tú controlas la cadencia (teclas W/S o el deslizador) y,
 * en modo SIM, la potencia. En ERG entrega la potencia que se le pide, con algo de retardo,
 * como un rodillo de verdad.
 */
export class MockTrainer extends EventTarget {
  constructor() {
    super();
    this.kind = "mock";
    this.connected = true;
    this.name = "Rodillo simulado";
    this.targetCadence = 0;
    this.simPower = 180;
    this.autopilot = false;
    this.cadence = 0;
    this.power = 0;
    this.hr = 70;
    this._erg = null;
    this._t = 0;
    this._timer = setInterval(() => this._tick(0.25), 250);
  }

  setTargetPower(w) { this._erg = w; }
  setSimulation() { this._erg = null; }

  _tick(dt) {
    this._t += dt;
    let tc = this.targetCadence;
    if (this.autopilot) tc = 86 + 4 * Math.sin(this._t / 7) + (Math.random() - 0.5) * 3;
    this.cadence += (tc - this.cadence) * Math.min(1, dt * 1.5);
    if (this.cadence < 1) this.cadence = 0;
    let target;
    if (this.cadence < 10) target = 0;
    else if (this._erg != null) target = this._erg;
    else target = this.autopilot ? 210 : this.simPower;
    this.power += (target - this.power) * Math.min(1, dt * 1.2); // retardo del freno
    const hrTarget = 75 + this.power * 0.33;
    this.hr += (hrTarget - this.hr) * dt * 0.05;
    this.dispatchEvent(new CustomEvent("data", {
      detail: {
        power: Math.round(this.power + (this.cadence > 10 ? (Math.random() - 0.5) * 8 : 0)),
        cadence: Math.round(this.cadence),
        hr: Math.round(this.hr),
      },
    }));
  }

  disconnect() { clearInterval(this._timer); this.connected = false; }
}
