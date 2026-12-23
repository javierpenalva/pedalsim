// PedalSim: une todas las piezas (ruta, física, rodillo, 3D, interfaz).

import { Route, parseTrackFile, demoRoute } from "./route.js?v=20261223f";
import { Physics, Gearbox, GEAR_PRESETS } from "./physics.js?v=20261223f";
import { Simulator, MODES, LEVEL_MIN, LEVEL_MAX } from "./simulator.js?v=20261223f";
import { FtmsTrainer, BkoolTrainer, HeartRateMonitor, MockTrainer, bluetoothAvailable } from "./trainers.js?v=20261223f";
import { MiniMap, Recorder } from "./widgets.js?v=20261223f";
import { MapView, VIEWS } from "./mapview.js?v=20261223f";
import { RideUI } from "./pages.js?v=20261223f";
import { store } from "./store.js?v=20261223f";
import { WorkoutPlayer, buildWorkout, stepPower } from "./workouts.js?v=20261223f";
import { summarize, improvements } from "./analytics.js?v=20261223f";
import { award, levelInfo, JERSEYS, FRAMES } from "./gamification.js?v=20261223f";
import { linkSession, fullWeeks } from "./coach.js?v=20261223f";
import { generateRoute } from "./designer.js?v=20261223f";
import { Dashboard } from "./dashboard.js?v=20261223f";
import { drawWorkout } from "./charts.js?v=20261223f";
import { saveTrack, loadTrack, deliverTCX, stravaUploadStatus, uploadToStrava } from "./export.js?v=20261223f";
import { Ghost } from "./ghost.js?v=20261223f";
import { evaluate as evalGoal, goalTitle } from "./goals.js?v=20261223f";
import { TerrainAlerts } from "./alerts.js?v=20261223f";
import { CLIMBS, climbRoute } from "./climbs.js?v=20261223f";

const $ = (id) => document.getElementById(id);
const fmt1 = (x) => x.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (x) => x.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtTime = (s) => {
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

// ---------- registro ----------
// ¿Hay servidor de PedalSim (PC) o es la versión publicada (iPhone/iPad, sin ordenador)?
let SERVER = false;
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_TOUCH = matchMedia("(pointer: coarse)").matches;

function log(msg, level = "info") {
  const li = document.createElement("li");
  li.className = level;
  li.textContent = `${new Date().toLocaleTimeString("es-ES")}  ${msg}`;
  $("log").prepend(li);
  while ($("log").children.length > 300) $("log").lastChild.remove();
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(msg);
  // copia en data/registro.txt para poder revisar problemas de conexión (solo con el servidor del PC)
  if (SERVER) fetch("/api/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ level, msg: String(msg) }) }).catch(() => {});
}
let toastTimer;
function toast(msg, ms = 1600) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), ms);
}

// ---------- ajustes ----------
const DEFAULTS = {
  mode: "sim-level", level: 0, difficulty: 1, riderKg: 75, bikeKg: 9, cda: 0.32, crr: 0.004,
  minPower: 25, maxPower: 900, gears: { preset: "compact", wheelCirc: 2.105, sequential: true },
  refGear: "50/19", loop: false, voice: true, warmup: true,
};
let settings;
try { settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("pedalsim.settings") || "{}") }; }
catch { settings = { ...DEFAULTS }; }
// v2: el modo por defecto pasa a ser «pendiente + dureza»
if (!settings.v2) { settings.mode = "sim-level"; settings.v2 = true; }
const saveSettings = () => localStorage.setItem("pedalsim.settings", JSON.stringify({ ...settings, gears: gearbox.toJSON() }));

// ---------- piezas ----------
const physics = new Physics(settings);
const gearbox = new Gearbox(settings.gears);
const sim = new Simulator({ physics, gearbox });
const recorder = new Recorder();
const minimap = new MiniMap($("minimap"));
let scene = null;
const mapView = new MapView($("mapview"), $("mapAttr"));

function applySettings() {
  physics.set(settings);
  sim.mode = settings.mode;
  sim.level = settings.level || 0;
  if ($("gLabel")) updateGearUi();
  sim.difficulty = settings.difficulty;
  sim.minPower = settings.minPower;
  sim.maxPower = settings.maxPower;
  sim.loop = settings.loop;
  const [a, b] = String(settings.refGear).split("/").map(Number);
  sim.refRatio = a > 0 && b > 0 ? a / b : 50 / 19;
}

function applyRewards() {
  const g = store.get("game");
  scene?.rider.setLook(JERSEYS[g.jersey] || JERSEYS.rojo, (FRAMES[g.frame] || FRAMES.azul).color);
  updateLevelPill();
}

function updateLevelPill() {
  const li = levelInfo(store.get("game").xp || 0);
  $("btnCoach").title = `Entrenador, progreso y medallas (T) · nivel ${li.level}, ${li.title}`;
}

// ---------- rodillo ----------
const mock = new MockTrainer();
let trainer = mock;
let lastData = 0;

function onTrainerData(e) {
  if (e.currentTarget !== trainer && !(e.currentTarget instanceof HeartRateMonitor)) return;
  sim.setInput(e.detail);
  lastData = performance.now();
}
mock.addEventListener("data", onTrainerData);

function setConnPill() {
  const pill = $("connPill");
  if (trainer.kind === "mock") { pill.textContent = "Simulado"; pill.className = "pill warn"; }
  else if (trainer.connected) { pill.textContent = trainer.name || "Rodillo"; pill.className = "pill on"; }
  else { pill.textContent = "Reconectando…"; pill.className = "pill warn"; }
  $("btnConnect").disabled = trainer.kind !== "mock";
  $("btnDisconnect").disabled = trainer.kind === "mock";
  $("mockBox").style.opacity = trainer.kind === "mock" ? 1 : 0.45;
}

const CONN_HELP = {
  bkool: "Cierra QZ en el móvil (si no, tiene la bici ocupada), enciende la Bkool y pulsa Conectar: aparecerá como «BKOOLFITNESSBIKE». Si no sale, marca «Mostrar todos los dispositivos». Si algo falla, el Registro dirá qué ofrece la bici.",
  ftms: "Con QZ: abre QZ, conéctalo a la Bkool y deja que anuncie el rodillo virtual. Después pulsa Conectar y elige el dispositivo de QZ.",
};
function updateConnHelp() {
  const k = $("connKind").value;
  localStorage.setItem("pedalsim.connKind", k);
  $("connHelp").textContent = CONN_HELP[k];
}

async function connectTrainer() {
  if (!bluetoothAvailable()) {
    toast(IS_IOS ? "Abre PedalSim en la app Bluefy para usar Bluetooth" : "Este navegador no tiene Bluetooth", 4000);
    return;
  }
  log("Buscando rodillo…");
  toast("Buscando rodillo…", 1500);
  // Si en unos segundos no ha pasado nada (ni lista ni error), lo decimos en pantalla
  let settled = false;
  setTimeout(() => {
    if (settled) return;
    log("La lista de dispositivos no se ha abierto en 8 s", "warn");
    toast("No se abre la lista. Marca «Mostrar todos los dispositivos» y pulsa Conectar otra vez", 6000);
  }, 8000);
  const t = $("connKind").value === "bkool" ? new BkoolTrainer(log) : new FtmsTrainer(log);
  $("btnConnect").disabled = true; // evita abrir dos listas con dos toques
  t.addEventListener("data", onTrainerData);
  t.addEventListener("connected", setConnPill);
  t.addEventListener("disconnected", setConnPill);
  try {
    await t.connect({ showAll: $("showAll").checked, onPicked: () => { settled = true; } });
    settled = true;
    trainer = t;
    lastSent = { type: null, value: null, t: 0 };
    sim.setInput({ power: 0, cadence: 0 });
    setConnPill();
    toast(`Conectado a ${t.name}`);
    // si conecta pero no llega ningún dato, decirlo en vez de quedarse en cero sin más
    const tc = performance.now();
    setTimeout(() => {
      if (trainer !== t || lastData > tc) return;
      log("Conectado, pero no llega ningún dato del rodillo en 15 s (¿estás pedaleando?)", "warn");
      toast("La bici está conectada pero no envía datos. Pedalea unos segundos; si sigue igual, mándame el Registro del menú.", 7000);
    }, 15000);
  } catch (e) {
    settled = true;
    try { t.disconnect(); } catch { /* ya estaba desconectado */ }
    setConnPill();
    if (e.name === "NotFoundError" && /cancel/i.test(e.message || "cancel")) log("No se eligió ningún dispositivo", "warn");
    else {
      log(`No se pudo conectar: ${e.name}: ${e.message}`, "error");
      toast(`No se pudo conectar: ${e.message || e.name}`, 4000);
    }
  }
}

async function disconnectTrainer() {
  if (trainer.kind === "mock") return;
  await trainer.disconnect();
  trainer = mock;
  sim.setInput({ power: 0, cadence: 0 });
  setConnPill();
}

// Envío de órdenes al rodillo, sin saturar el Bluetooth
let lastSent = { type: null, value: null, t: 0 };
sim.addEventListener("command", (e) => {
  const c = e.detail;
  const now = performance.now();
  const dt = now - lastSent.t;
  if (c.type === "power") {
    const changed = lastSent.type !== "power" || Math.abs(c.value - lastSent.value) >= 3;
    if ((changed && dt > 400) || dt > 2000) {
      trainer.setTargetPower(c.value);
      lastSent = { type: "power", value: c.value, t: now };
    }
  } else {
    const changed = lastSent.type !== "grade" || Math.abs(c.value - lastSent.value) >= 0.001;
    if ((changed && dt > 800) || dt > 3000) {
      trainer.setSimulation(c.value, c.crr ?? physics.crr, c.cw ?? 0.5 * physics.rho * physics.cda);
      lastSent = { type: "grade", value: c.value, t: now };
    }
  }
});

// ---------- rutas ----------
function loadRoute(route, { keepPosition = false } = {}) {
  // si había una sesión de más de 2 minutos sin guardar, se guarda antes de cambiar de ruta
  if (recorder.length >= 120) finishSession(false);
  if (!keepPosition && player.active) player.stop("silent");
  sim.setRoute(route);
  recorder.reset();
  if (route.climbId) {
    try { localStorage.setItem("pedalsim.lastRoute", JSON.stringify({ climb: route.climbId })); } catch { /* */ }
  } else if (route.synthetic && route.spec) {
    try { localStorage.setItem("pedalsim.lastRoute", JSON.stringify({ spec: { ...route.spec, mode: "distance", km: route.total / 1000, name: route.name } })); } catch { /* */ }
  }
  if (!keepPosition) sim.dist = Math.min(route.total - 10, Math.max(0, (parseFloat($("startKm").value) || 0) * 1000));
  minimap.setRoute(route);
  ui.setRoute(route);
  scene?.setRoute(route);
  mapView.setRoute(route);
  applyView();
  loadGhost(route);
  alerts.reset();
  warm = { skipped: false, done: sim.dist > 50 };
  setStartButton();
  $("routeInfo").innerHTML = `<strong>${escapeHtml(route.name)}</strong><br>
    ${fmt1(route.total / 1000)} km · ${Math.round(route.ascent)} m de desnivel +<br>
    <span class="muted">Altitud ${Math.round(route.minEle)}–${Math.round(route.maxEle)} m</span>`;
  log(`Ruta cargada: ${route.name} (${fmt1(route.total / 1000)} km, +${Math.round(route.ascent)} m)`, "ok");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function loadTrackText(text, name) {
  try {
    const { name: n, points } = parseTrackFile(text, name);
    loadRoute(new Route(n, points));
    try { localStorage.setItem("pedalsim.lastRoute", JSON.stringify({ name, text })); } catch { /* demasiado grande */ }
  } catch (e) {
    log("No pude leer la ruta: " + e.message, "error");
    toast("No pude leer ese archivo");
  }
}

async function loadFile(file) {
  loadTrackText(await file.text(), file.name);
}

// ---------- Strava ----------
let stravaKind = "routes";
async function stravaStatus() {
  const box = $("stravaBox");
  if (!SERVER) {
    box.innerHTML = `<span class="muted"><b>Rutas:</b> en Strava, abre la ruta → ⋯ → Exportar GPX y ábrela aquí con «Abrir GPX».<br><b>Tus salidas:</b> al terminar pulsa «Enviar a Strava» y guarda el archivo; luego súbelo en strava.com/upload/select desde Safari o el ordenador.</span>`;
    return;
  }
  try {
    const r = await fetch("/api/strava/status");
    if (!r.ok) throw new Error();
    const s = await r.json();
    if (!s.configured) {
      box.innerHTML = `Para ver tus rutas aquí, rellena <code>strava_config.json</code> con los datos de tu app de Strava (instrucciones en el README) y reinicia el servidor.`;
      return;
    }
    if (!s.connected) {
      box.innerHTML = `<a href="/strava/login"><button class="primary">Conectar con Strava</button></a>`;
      return;
    }
    box.innerHTML = `Conectado como <strong>${escapeHtml(s.athlete || "")}</strong> <button id="btnStravaOut" class="ghost">Salir</button>`;
    $("btnStravaOut").onclick = async () => { await fetch("/api/strava/logout"); stravaStatus(); $("stravaLists").classList.add("hidden"); };
    $("stravaLists").classList.remove("hidden");
    stravaList(stravaKind);
  } catch {
    box.innerHTML = `<span class="muted">Strava solo funciona abriendo la app con <code>python server.py</code>.</span>`;
  }
}

async function stravaList(kind) {
  stravaKind = kind;
  document.querySelectorAll("[data-slist]").forEach((b) => b.classList.toggle("active", b.dataset.slist === kind));
  const ul = $("stravaList");
  ul.innerHTML = "<li class='muted'>Cargando…</li>";
  const url = { routes: "/api/strava/routes", activities: "/api/strava/activities", segments: "/api/strava/starred-segments" }[kind];
  try {
    const r = await fetch(url);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || r.status);
    ul.innerHTML = "";
    if (!data.length) ul.innerHTML = "<li class='muted'>No hay nada aquí todavía</li>";
    for (const it of data) {
      const li = document.createElement("li");
      const extra = kind === "segments" ? `${fmt1((it.average_grade || 0))} % de media`
        : `+${Math.round(it.elevation_gain || 0)} m${it.date ? " · " + it.date.slice(0, 10) : ""}`;
      li.innerHTML = `${escapeHtml(it.name)}<small>${fmt1((it.distance || 0) / 1000)} km · ${extra}</small>`;
      li.onclick = () => stravaLoad(kind, it);
      ul.appendChild(li);
    }
  } catch (e) {
    ul.innerHTML = `<li class='muted'>Error: ${escapeHtml(e.message)}</li>`;
  }
}

async function stravaLoad(kind, it) {
  toast("Descargando de Strava…");
  try {
    if (kind === "routes") {
      const r = await fetch(`/api/strava/route/${it.id}/gpx`);
      if (!r.ok) throw new Error((await r.json()).error);
      loadTrackText(await r.text(), it.name);
    } else {
      const path = kind === "activities" ? "activity" : "segment";
      const r = await fetch(`/api/strava/${path}/${it.id}/streams`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      if (data.points.length < 2) throw new Error("sin datos GPS");
      loadRoute(new Route(it.name, data.points));
    }
  } catch (e) {
    log("Strava: " + e.message, "error");
    toast("No pude descargar la ruta");
  }
}

// ---------- marcha y sesión ----------
function levelText(n = sim.level) { return n > 0 ? `+${n}` : `${n}`; }
function updateGearUi() {
  if (sim.mode === "sim-level") {
    $("gName").textContent = "Dureza";
    $("gLabel").textContent = levelText();
    return;
  }
  $("gName").textContent = "Marcha";
  $("gLabel").textContent = gearbox.label;
}
function flashGear() {
  const g = document.querySelector("#dock .lvl");
  g.classList.remove("flash"); void g.offsetWidth; g.classList.add("flash");
}
gearbox.addEventListener("shift", () => {
  updateGearUi();
  flashGear();
  saveSettings();
});
function shift(dir) {
  if (sim.mode !== "sim-level") return gearbox.shift(dir);
  const n = Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, sim.level + dir));
  if (n === sim.level) return;
  sim.level = settings.level = n;
  updateGearUi();
  flashGear();
  saveSettings();
}
function shiftFront(dir) { if (sim.mode !== "sim-level") gearbox.shiftFront(dir); }

const ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4.2" height="16" rx="1.2"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.2"/></svg>';
function setStartButton() {
  const b = $("btnStart");
  b.innerHTML = sim.running ? ICON_PAUSE : `${ICON_PLAY}<span>${sim.elapsed > 0 ? "Seguir" : "Empezar"}</span>`;
  b.setAttribute("aria-label", sim.running ? "Pausa" : "Empezar");
  document.body.classList.toggle("riding", sim.running);
  document.body.classList.toggle("started", sim.elapsed > 0);
}
function toggleRun() {
  if (!sim.route) return;
  if (sim.finished) { sim.finished = false; sim.dist = 0; sim.elapsed = 0; recorder.reset(); }
  sim.running = !sim.running;
  setStartButton();
  keepAwake(sim.running);
  toast(sim.running ? "¡Adelante!" : "Pausa", 900);
}

// Pantalla siempre encendida mientras ruedas (iPhone/iPad/Android). Si el navegador no lo permite, se avisa una vez.
let wakeLock = null, wakeWarned = false;
async function keepAwake(on) {
  try {
    if (on && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch {
    if (on && IS_TOUCH && !wakeWarned) {
      wakeWarned = true;
      log("Este navegador no puede mantener la pantalla encendida: pon Ajustes → Pantalla → Bloqueo automático en «Nunca» mientras entrenas.", "warn");
      toast("Pon el bloqueo automático en «Nunca»", 3000);
    }
  }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && sim.running) keepAwake(true); });

// ---------- calentamiento automático ----------
// Los primeros 5 minutos de una ruta, el rodillo va en potencia fija suave (45 → 70 % del FTP)
// y la pendiente no cuenta. Luego manda la ruta.
const WARM_S = 300;
let warm = { skipped: false, done: false };
function warmupPower() {
  if (settings.warmup === false || warm.skipped || player.active || !sim.running || !sim.route) return null;
  const t = sim.elapsed;
  if (t >= WARM_S) {
    if (!warm.done) { warm.done = true; alerts.say("Calentamiento terminado. Ahora manda la ruta."); updateWarmHud(); }
    return null;
  }
  if (warm.done) return null;
  return Math.round(ftpNow() * (0.45 + (0.25 * t) / WARM_S));
}
function warmActive() { return warmupPower() != null; }
function updateWarmHud() {
  const on = settings.warmup !== false && !warm.skipped && !warm.done && !player.active && !!sim.route && sim.elapsed < WARM_S;
  $("rWarm").classList.toggle("hidden", !on);
  if (on) $("rWarmT").textContent = fmtTime(WARM_S - sim.elapsed);
}

// ---------- avisos de terreno ----------
const alerts = new TerrainAlerts({ toast, log: (m) => log(m) });

// ---------- rival fantasma ----------
const ghost = new Ghost();
let ghostBase = 0, ghostOff = false;
function loadGhost(route) {
  ghostOff = false;
  ghostBase = sim.dist;
  scene?.setGhost(null);
  $("rGhost").classList.add("hidden");
  $("rtGhostBox").classList.add("hidden");
  if (!settings.ghost && settings.ghost !== undefined) { ghost.clear(); return; }
  ghost.load(route.name, store.get("sessions") || []).then((ok) => {
    if (ok && sim.route === route) { toast(`Rival fantasma: ${ghost.label}`, 2500); log(`Rival fantasma cargado: ${ghost.label}`); }
  }).catch(() => ghost.clear());
}
function ghostDist() {
  if (!ghost.active || ghostOff || !sim.route) return null;
  if (sim.elapsed < 0.3) ghostBase = sim.dist;
  return ghostBase + ghost.at(sim.elapsed);
}
function updateGhostHud() {
  const on = ghost.active && !ghostOff;
  $("rGhost").classList.toggle("hidden", !on);
  $("rtGhostBox").classList.toggle("hidden", !on);
  if (!on) return;
  ghostDist();
  const g = ghost.gap(sim.elapsed, sim.dist - ghostBase);
  let txt, cls, sub;
  if (g.finished) { txt = "¡Por delante!"; cls = "ahead"; sub = `ya habías pasado su meta`; }
  else if (g.seconds != null && Math.abs(g.seconds) >= 1) {
    const s = Math.abs(g.seconds), t = s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${Math.round(s)} s`;
    txt = `${g.seconds > 0 ? "+" : "−"}${t}`; cls = g.seconds > 0 ? "ahead" : "behind";
    sub = `${g.seconds > 0 ? "por delante" : "por detrás"} · ${Math.round(Math.abs(g.meters))} m`;
  } else { txt = "empate"; cls = ""; sub = "vais juntos"; }
  $("rGhost").innerHTML = `Fantasma <b>${txt}</b>`;
  $("rGhost").className = `chip ghost-chip ${cls}`;
  $("rtGhostGap").textContent = txt;
  $("rtGhostGap").className = `num ${cls}`;
  $("rtGhostSub").textContent = sub;
  $("rtGhostWho").textContent = ghost.label;
}

function restart() {
  if (!sim.route) return;
  loadRoute(sim.route);
}

// ---------- sesiones: entrenamientos, guardado, medallas ----------
const player = new WorkoutPlayer();
let session = { plannedId: null, workoutId: null };
let lastRecording = null;   // { id, name, start, samples, session }

// ---------- Strava: subir o compartir la sesión ----------
function stravaTitle(s) {
  return s?.workoutId ? `${$("wkName")?.textContent || "Entrenamiento"} · PedalSim` : `${s?.route || "Rodillo"} · PedalSim`;
}
function stravaDescription(s) {
  if (!s) return "Rodillo virtual con PedalSim";
  return `${fmt2(s.distM / 1000)} km · +${s.ascentM} m · ${s.avgPower} W medios · NP ${s.np} W · TSS ${s.tss}\nRodillo virtual con PedalSim`;
}
const STRAVA_UPLOAD_HELP = "Guárdalo en Archivos y súbelo en <b>strava.com/upload/select</b> (en Safari o en el ordenador; la app de Strava no sube archivos)";

/**
 * Envía la sesión a Strava. Con el servidor del PC conectado a Strava la sube directamente;
 * si no, abre el menú Compartir (iPhone) o descarga el archivo.
 * Devuelve true si ha terminado, "retry" si iOS pide volver a pulsar.
 */
async function sendToStrava(rec, s, out) {
  const say = (html) => { if (out) out.innerHTML = html; };
  if (!rec?.samples?.length) { toast("Aún no hay nada grabado"); return true; }
  if (SERVER) {
    const st = await stravaUploadStatus();
    if (st?.canUpload) {
      say("Subiendo a Strava…");
      try {
        const url = await uploadToStrava(rec, { title: stravaTitle(s), description: stravaDescription(s), onStep: (m) => say(`Strava: ${escapeHtml(m)}`) });
        if (s) { s.strava = url; store.save("sessions"); }
        say(`Subida a Strava: <a href="${url}" target="_blank" rel="noopener">ver la actividad</a>`);
        toast("Sesión subida a Strava");
        log("Subida a Strava: " + url, "ok");
      } catch (e) {
        say(`No se pudo subir: ${escapeHtml(e.message)}`);
        log("Strava: " + e.message, "error");
      }
      return true;
    }
    if (st?.connected) say("Para subirla directamente, vuelve a conectar Strava (Rutas → Strava → Salir → Conectar) y acepta el permiso de subir actividades. De momento te dejo el archivo.");
  }
  const how = await deliverTCX(rec);
  if (how === "retry") { say("Pulsa otra vez para compartir el archivo."); return "retry"; }
  if (how === "share") say(`Archivo listo. ${STRAVA_UPLOAD_HELP}.`);
  if (how === "download") say(`Archivo descargado. ${STRAVA_UPLOAD_HELP}.`);
  return true;
}

/** Desde el historial: carga la grabación guardada y la envía */
async function sendSessionToStrava(id, btn) {
  const s = store.get("sessions").find((x) => x.id === id);
  if (btn._rec) { const r = await sendToStrava(btn._rec, s, null); if (r !== "retry") btn.textContent = "Strava"; return; }
  const rec = await loadTrack(id).catch(() => null);
  if (!rec) { toast("Esta sesión no tiene grabación guardada"); return; }
  btn._rec = rec;
  const r = await sendToStrava(rec, s, null);
  if (r === "retry") { btn.textContent = "Compartir"; toast("Pulsa «Compartir» para enviar el archivo"); }
}
const ftpNow = () => store.get("profile").ftp || 200;

function startWorkout(id, minutes, plannedId) {
  const wk = buildWorkout(id, minutes, ftpNow());
  // de paisaje, una ruta suave que dure lo mismo (se repite si hace falta)
  const route = generateRoute({ mode: "time", minutes: Math.max(20, wk.duration / 60), profile: "ondulado", ascent: Math.round(wk.duration / 60) * 2, seed: Math.floor(Math.random() * 1e6) }, physics, ftpNow());
  route.name = `${wk.name} · ${Math.round(wk.duration / 60)} min`;
  loadRoute(route);
  session = { plannedId, workoutId: id };
  player.start(wk, ftpNow());
  sim.loop = true;
  $("wkHud").classList.remove("hidden");
  $("wkName").textContent = wk.name;
  $("panel").classList.remove("open");
  toast(`${wk.name}: pulsa ▶ Empezar cuando estés listo`, 2500);
  log(`Entrenamiento preparado: ${wk.name} (${Math.round(wk.duration / 60)} min)`, "ok");
}

function rideRoute(route, plannedId) {
  loadRoute(route);
  session = { plannedId, workoutId: null };
  $("panel").classList.remove("open");
  toast(`${route.name}: pulsa ▶ Empezar cuando estés listo`, 2500);
}

player.addEventListener("end", (e) => {
  const { reason, workout } = e.detail;
  sim.ergOverride = null;
  sim.loop = settings.loop;
  $("wkHud").classList.add("hidden");
  if (reason === "silent") return;
  if (reason === "done") { toast("Entrenamiento completado", 2500); finishSession(true); }
  else if (reason === "ramp-fail") finishSession(true, { ramp: true });
  else toast(`Has dejado «${workout.name}». Sigues rodando libre.`, 2500);
});

/** Mejor media de 60 s de la grabación (para el test de rampa) */
function best60(samples) {
  const p = samples.map((s) => s.power || 0);
  let s = 0, best = 0;
  for (let i = 0; i < p.length; i++) { s += p[i]; if (i >= 60) s -= p[i - 60]; if (i >= 59) best = Math.max(best, s / 60); }
  return Math.round(best);
}

function finishSession(completed, { ramp = false } = {}) {
  sim.running = false;
  setStartButton();
  if (recorder.length < 60) {
    toast("Sesión de menos de 1 minuto: no se guarda");
    recorder.reset();
    return;
  }
  if (player.active) player.stop("silent");
  const profile = store.get("profile");
  const game = store.get("game");
  const sessions = store.get("sessions");
  const route = sim.route;
  const rampResult = ramp ? Math.round(best60(recorder.samples) * 0.75) : null;
  const s = summarize(recorder.samples, {
    route: route?.name || "Libre",
    routeKey: route ? `${route.name}|${Math.round(route.total / 100)}` : null,
    synthetic: !!route?.synthetic,
    workoutId: session.workoutId,
    plannedId: session.plannedId,
    completed,
    ascent: sim.stats.ascent,
    ftp: profile.ftp,
    rampResult,
  });
  const imps = improvements(s, sessions);
  s.improvements = imps;
  sessions.push(s);
  store.save("sessions");

  const plan = store.get("plan");
  const planned = linkSession(plan, s);
  if (plan) { game.fullWeeks = fullWeeks(plan); store.save("plan"); }

  // test de rampa: actualiza el FTP
  let ftpMsg = "";
  if (rampResult) {
    const old = profile.ftp;
    game.ftpFirst = game.ftpFirst || old;
    profile.ftp = rampResult;
    profile.ftpSource = "test de rampa";
    if (rampResult > old) game.ftpUps = (game.ftpUps || 0) + 1;
    ftpMsg = `Tu nuevo FTP: <b>${rampResult} W</b> (${(rampResult / settings.riderKg).toFixed(2)} W/kg; antes ${old} W). Todos los entrenamientos se ajustan a este valor.`;
    store.save("profile");
  }
  if (!game.ftpFirst) game.ftpFirst = profile.ftp;

  const res = award(game, s, sessions, { ...profile, weight: settings.riderKg }, {
    prs: imps.filter((i) => i.kind === "power" && i.old > 0).length,
    routePr: imps.some((i) => i.kind === "route"),
  });
  store.save("game");
  // metas conseguidas con esta sesión
  const goalsDone = [];
  for (const g of profile.goals || []) {
    if (g.achieved) continue;
    try {
      if (evalGoal(g, { sessions, profile, weight: settings.riderKg || 75, physics }).done) { g.achieved = new Date().toISOString(); goalsDone.push(g); }
    } catch (e) { log("Meta: " + e.message, "warn"); }
  }
  if (goalsDone.length) { store.save("profile"); alerts.say(`¡Meta conseguida: ${goalTitle(goalsDone[0])}!`); }
  updateLevelPill();
  applyRewards();

  lastRecording = { id: s.id, name: route?.name || "PedalSim", start: recorder.start, samples: recorder.samples.slice(), session: s };
  saveTrack(s.id, lastRecording).catch((e) => log("No se pudo guardar la grabación para Strava: " + e.message, "warn"));
  recorder.reset();
  log(`Sesión guardada: ${fmtTime(s.durationS)}, ${s.tss} TSS, +${res.xp} XP`, "ok");
  showFinish(s, { imps, res, ftpMsg, planned, goalsDone });
  session = { plannedId: null, workoutId: null };
  // vuelve al principio de la ruta, sin guardar otra vez
  sim.setRoute(sim.route);
  setStartButton();
}

function showFinish(s, { imps, res, ftpMsg, planned, goalsDone = [] }) {
  $("finishTitle").textContent = s.completed ? "Ruta completada" : "Sesión guardada";
  $("finishStats").innerHTML = [
    ["Tiempo", fmtTime(s.durationS)],
    ["Distancia", `${fmt2(s.distM / 1000)} km`],
    ["Potencia media", `${s.avgPower} W`],
    ["Potencia normalizada", `${s.np} W`],
    ["Carga (TSS)", s.tss],
    ["Desnivel +", `${s.ascentM} m`],
    ["Cadencia media", `${s.avgCad} rpm`],
    ["Energía", `${s.kj} kJ`],
  ].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join("");
  const li = levelInfo(store.get("game").xp);
  let html = `<div class="rw-block"><span class="xp-big">+${res.xp} XP</span> · Nivel ${li.level} (${li.title}), faltan ${li.toNext} XP para el siguiente</div>`;
  if (res.levelUp) html += `<div class="rw-block"><b>Subes al nivel ${res.levelUp}!</b></div>`;
  if (ftpMsg) html += `<div class="rw-block">${ftpMsg}</div>`;
  for (const g of goalsDone) html += `<div class="rw-block goal-won"><b>¡Meta conseguida!</b> ${escapeHtml(goalTitle(g))}</div>`;
  if (planned) html += `<div class="rw-block">Sesión del plan cumplida: <b>${escapeHtml(planned.title)}</b></div>`;
  if (imps.length) html += `<div class="rw-block"><b>Mejoras</b><ul class="imps">${imps.map((i) => `<li>${escapeHtml(i.text)}</li>`).join("")}</ul></div>`;
  if (res.newBadges.length) html += `<div class="rw-block"><b>Medallas nuevas</b><div class="rw-badges">${res.newBadges.map((b) => `<span title="${escapeHtml(b.desc)}">${b.icon} ${escapeHtml(b.name)} <small>+${b.xp}</small></span>`).join("")}</div></div>`;
  if (res.unlocked.length) html += `<div class="rw-block">Desbloqueado: <b>${res.unlocked.map(escapeHtml).join(", ")}</b> (elígelo en Medallas)</div>`;
  $("finishRewards").innerHTML = html;
  $("finishStrava").textContent = "";
  $("finish").classList.remove("hidden");
}

sim.addEventListener("finished", () => { setStartButton(); log("Ruta completada", "ok"); finishSession(true); });

function updateWorkoutHud() {
  if (!player.active) return;
  const st = player.step, nx = player.next;
  $("wkStep").textContent = st.label;
  $("wkTarget").textContent = `${player.power} W`;
  $("wkStepLeft").textContent = fmtTime(player.stepLeft);
  $("wkLeft").textContent = `quedan ${fmtTime(player.left)}`;
  $("wkInt").textContent = `${Math.round(player.intensity * 100)} %`;
  $("wkNext").textContent = nx ? `Después: ${nx.label} · ${Math.round(stepPower(nx, 0, player.ftp, player.intensity))} W` : "Último bloque";
  drawWorkout($("wkCanvas"), player.active, player.ftp, player.t / player.active.duration, (s, t, f) => stepPower(s, t, f, player.intensity));
}

// ---------- piloto automático (solo con el rodillo simulado) ----------
let autoShiftT = 0;
function autopilot(dt) {
  if (trainer.kind !== "mock" || !mock.autopilot || !sim.running) return;
  autoShiftT += dt;
  if (autoShiftT < 1.2) return;
  autoShiftT = 0;
  if (sim.mode === "erg-gears") {
    if (sim.targetPower > 290) shift(-1);
    else if (sim.targetPower < 140 && sim.engaged) shift(1);
    else if (!sim.engaged && sim.input.cadence > 20) shift(1);
  }
}

// ---------- mando de juegos ----------
const padPrev = {};
function pollGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p) continue;
    const pressed = (i) => p.buttons[i] && p.buttons[i].pressed;
    const edge = (i) => { const k = p.index + ":" + i; const now = pressed(i); const was = padPrev[k]; padPrev[k] = now; return now && !was; };
    if (edge(5)) shift(1);
    if (edge(4)) shift(-1);
    if (edge(7)) shiftFront(1);
    if (edge(6)) shiftFront(-1);
    if (edge(12)) shift(1);   // cruceta arriba
    if (edge(13)) shift(-1);  // cruceta abajo
    if (edge(0)) toggleRun();
    if (edge(3)) cycleCamera();
  }
}

// ---------- teclado ----------
/** Vista que toca ahora: las rutas inventadas solo existen en la simulación 3D */
function currentView() { return !sim.route?.onMap || !VIEWS[settings.view] ? "3d" : settings.view; }
function applyView() {
  const v = currentView(), isMap = v !== "3d";
  document.body.classList.toggle("map-on", isMap);
  if (!isMap) { mapView.hide(); return; }
  mapView.show(v, { cycleways: !!settings.cycleways }).catch((e) => {
    log(`Mapa: ${e.message}`, "error"); toast(`No se puede mostrar el mapa: ${e.message}`, 4000);
    settings.view = "3d"; applyView();
  });
}
function setView(v) { settings.view = v; saveSettings(); applyView(); minimap.setBase(v); }
function openViews() {
  const fake = !sim.route?.onMap, cur = currentView();
  $("viewNote").classList.toggle("hidden", !fake);
  $("viewList").innerHTML = Object.entries(VIEWS).map(([k, x]) => `<button class="grow" data-view="${k}"${fake && k !== "3d" ? " disabled" : ""}>
    <span class="gi" style="background:${x.color}"><svg viewBox="0 0 24 24"><path d="${x.icon}"/></svg></span>
    <span class="gt"><b>${x.name}</b><small>${x.sub}</small></span>${k === cur ? '<svg class="chev tick" viewBox="0 0 24 24" aria-label="Elegida"><path d="M5 12.5 10 17.5 19.5 7"/></svg>' : ""}</button>`).join("");
  $("viewList").querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { $("viewSheet").classList.add("hidden"); setView(b.dataset.view); }));
  $("viewWays").checked = !!settings.cycleways;
  $("viewSheet").classList.remove("hidden");
}
function applyTheme() {
  const pref = settings.theme || "light";
  const t = pref === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : pref;
  document.documentElement.dataset.theme = t;
  document.querySelector("meta[name=theme-color]").content = t === "dark" ? "#0a0c0f" : "#f2f4f7";
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.classList.toggle("active", b.dataset.themeSet === pref));
}
function cycleCamera() {
  if (document.body.classList.contains("map-on")) { toast(mapView.nextCamera(), 900); return; }
  if (!scene) return;
  toast(scene.nextCamera(), 900);
}
function setMockCad(v) {
  mock.targetCadence = Math.max(0, Math.min(130, v));
  $("mockCad").value = mock.targetCadence;
  $("mockCadVal").textContent = mock.targetCadence;
}
window.addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea")) return;
  const k = e.key;
  if (dash?.isOpen && !["Escape", "t", "T"].includes(k)) return;
  const handled = true;
  switch (k) {
    case " ": toggleRun(); break;
    case "ArrowUp": case "ArrowRight": case "PageDown": case "e": case "E": case "AudioVolumeUp": shift(1); break;
    case "ArrowDown": case "ArrowLeft": case "PageUp": case "d": case "D": case "AudioVolumeDown": shift(-1); break;
    case "q": case "Q": shiftFront(1); break;
    case "a": case "A": shiftFront(-1); break;
    case "w": case "W": setMockCad(mock.targetCadence + 5); break;
    case "s": case "S": setMockCad(mock.targetCadence - 5); break;
    case "x": case "X": setMockCad(0); break;
    case "c": case "C": cycleCamera(); break;
    case "v": case "V": openViews(); break;
    case "m": case "M": $("panel").classList.toggle("open"); break;
    case "h": case "H": case "?": $("help").classList.toggle("hidden"); break;
    case "t": case "T": dash && (dash.isOpen ? dash.close() : dash.open()); break;
    case "+": player.active && player.adjust(0.05); break;
    case "-": player.active && player.adjust(-0.05); break;
    case "f": case "F":
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
      break;
    case "Escape": $("help").classList.add("hidden"); $("finish").classList.add("hidden"); $("viewSheet").classList.add("hidden"); dash?.close(); break;
    default: return;
  }
  if (handled) e.preventDefault();
});

// ---------- interfaz del panel ----------
function bindUi() {
  document.querySelectorAll(".tabs:not(.small) button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".tabs:not(.small) button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === b.dataset.tab));
  }));
  document.querySelectorAll("[data-slist]").forEach((b) => b.addEventListener("click", () => stravaList(b.dataset.slist)));
  $("btnMenu").onclick = () => $("panel").classList.toggle("open");
  $("btnClose").onclick = () => $("panel").classList.remove("open");
  $("btnKeys").onclick = () => $("help").classList.remove("hidden");
  $("btnHelpClose").onclick = () => $("help").classList.add("hidden");
  $("btnStart").onclick = () => { alerts.unlock(); toggleRun(); };
  $("btnEnd").onclick = () => {
    if (recorder.length < 60) { toast("Aún no hay nada que guardar"); return; }
    if (confirm("¿Terminar y guardar la sesión?")) finishSession(false);
  };
  $("btnCoach").onclick = () => dash.open();
  $("btnFinishProgress").onclick = () => { $("finish").classList.add("hidden"); dash.open("progress"); };
  $("wkPlus").onclick = () => player.adjust(0.05);
  $("wkMinus").onclick = () => player.adjust(-0.05);
  $("wkSkip").onclick = () => player.skip();
  $("wkStop").onclick = () => player.stop("stop");
  $("btnCam").onclick = cycleCamera;
  $("btnView").onclick = openViews;
  $("btnZoomIn").onclick = () => mapView.zoom(0.7);
  $("btnZoomOut").onclick = () => mapView.zoom(-0.7);
  $("viewClose").onclick = () => $("viewSheet").classList.add("hidden");
  $("viewSheet").onclick = (e) => { if (e.target === $("viewSheet")) $("viewSheet").classList.add("hidden"); };
  $("viewRoutes").onclick = () => { $("viewSheet").classList.add("hidden"); dash.open("climbs"); };
  $("viewWays").onchange = (e) => { settings.cycleways = e.target.checked; saveSettings(); applyView(); };
  document.querySelectorAll("[data-theme-set]").forEach((b) => (b.onclick = () => { settings.theme = b.dataset.themeSet; saveSettings(); applyTheme(); }));
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  window.addEventListener("resize", () => mapView.resize());
  applyTheme();
  $("gUp").onclick = () => shift(1);
  $("gDown").onclick = () => shift(-1);
  $("btnDemo").onclick = () => loadRoute(demoRoute());
  $("btnRestart").onclick = restart;
  $("fileInput").onchange = (e) => e.target.files[0] && loadFile(e.target.files[0]);
  $("btnTcx").onclick = () => recorder.length
    ? deliverTCX({ name: sim.route?.name, start: recorder.start, samples: recorder.samples })
    : lastRecording ? deliverTCX(lastRecording) : toast("Aún no hay nada grabado");
  $("btnFinishTcx").onclick = () => sendToStrava(lastRecording, lastRecording?.session, $("finishStrava"));
  $("btnFinishClose").onclick = () => $("finish").classList.add("hidden");
  $("btnGhostOff").onclick = () => { ghostOff = true; scene?.setGhost(null); updateGhostHud(); toast("Rival fantasma quitado"); };
  $("btnClearLog").onclick = () => { $("log").innerHTML = ""; };
  $("connKind").value = localStorage.getItem("pedalsim.connKind") || "bkool";
  $("connKind").onchange = updateConnHelp;
  updateConnHelp();
  $("btnConnect").onclick = connectTrainer;
  $("btnDisconnect").onclick = disconnectTrainer;
  $("btnHr").onclick = async () => {
    const hr = new HeartRateMonitor(log);
    hr.addEventListener("data", (e) => sim.setInput(e.detail));
    if (!bluetoothAvailable()) { toast(IS_IOS ? "Abre PedalSim en la app Bluefy para usar Bluetooth" : "Este navegador no tiene Bluetooth", 4000); return; }
    try { await hr.connect(); toast("Pulsómetro conectado"); } catch (e) {
      if (e.name !== "NotFoundError") { log("Pulsómetro: " + e.message, "error"); toast(`Pulsómetro: ${e.message || e.name}`, 4000); }
    }
  };
  log(`Bluetooth en este navegador: ${bluetoothAvailable() ? "sí" : "no"}${navigator.bluetooth ? "" : " (falta navigator.bluetooth)"}${window.isSecureContext ? "" : " (página no segura)"}`);
  if (!bluetoothAvailable()) {
    $("btNote").textContent = IS_IOS
      ? "Safari no permite Bluetooth: abre esta dirección en la app Bluefy."
      : "Este navegador no permite Bluetooth. Usa Chrome o Edge.";
  }

  // rodillo simulado
  $("mockCad").oninput = (e) => setMockCad(+e.target.value);
  $("mockPow").oninput = (e) => { mock.simPower = +e.target.value; $("mockPowVal").textContent = e.target.value; };
  $("autopilot").onchange = (e) => {
    mock.autopilot = e.target.checked;
    if (mock.autopilot && !sim.running && sim.route) toggleRun();
  };

  // arrastrar y soltar
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) loadFile(f);
  });

  // ajustes
  const sMode = $("sMode");
  for (const [k, v] of Object.entries(MODES)) sMode.add(new Option(v, k));
  const sGears = $("sGears");
  for (const [k, v] of Object.entries(GEAR_PRESETS)) sGears.add(new Option(v.name, k));
  const modeHelp = {
    "erg-gears": "La app calcula la potencia según tu cadencia, la marcha y la pendiente y se la pide al rodillo. Es lo más parecido a ir en bici: si pedaleas más rápido en la misma marcha, cuesta más.",
    "sim-gears": "Se envía al rodillo una pendiente que sube o baja según la marcha. Más sencillo; útil si el modo ERG va con retraso.",
    sim: "Se envía la pendiente real, sin marchas.",
  };
  const fill = () => {
    sMode.value = settings.mode;
    $("modeHelp").textContent = modeHelp[settings.mode];
    $("sDiff").value = Math.round(settings.difficulty * 100);
    $("sDiffVal").textContent = Math.round(settings.difficulty * 100);
    $("sRider").value = settings.riderKg; $("sBike").value = settings.bikeKg;
    $("sCda").value = settings.cda; $("sCrr").value = settings.crr;
    $("sMinP").value = settings.minPower; $("sMaxP").value = settings.maxPower;
    sGears.value = gearbox.presetKey; $("sWheel").value = gearbox.wheelCirc;
    $("sRef").value = settings.refGear; $("sSeq").checked = gearbox.sequential;
    $("sLoop").checked = settings.loop;
    $("sVoice").checked = settings.voice !== false;
    $("sWarm").checked = settings.warmup !== false;
  };
  fill();
  const num = (id, key) => $(id).addEventListener("change", (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v)) { settings[key] = v; applySettings(); saveSettings(); }
  });
  num("sRider", "riderKg"); num("sBike", "bikeKg"); num("sCda", "cda"); num("sCrr", "crr");
  num("sMinP", "minPower"); num("sMaxP", "maxPower");
  sMode.onchange = () => { settings.mode = sMode.value; $("modeHelp").textContent = modeHelp[settings.mode]; applySettings(); saveSettings(); lastSent.t = 0; };
  $("sDiff").oninput = (e) => { settings.difficulty = e.target.value / 100; $("sDiffVal").textContent = e.target.value; applySettings(); saveSettings(); };
  const regear = () => {
    gearbox.configure({ preset: sGears.value, wheelCirc: parseFloat($("sWheel").value) || 2.105, sequential: $("sSeq").checked });
    updateGearUi(); saveSettings();
  };
  sGears.onchange = regear; $("sWheel").onchange = regear; $("sSeq").onchange = regear;
  $("sRef").onchange = (e) => { settings.refGear = e.target.value; applySettings(); saveSettings(); };
  $("sLoop").onchange = (e) => { settings.loop = e.target.checked; applySettings(); saveSettings(); };
  $("sWarm").onchange = (e) => { settings.warmup = e.target.checked; saveSettings(); updateWarmHud(); };
  $("rWarm").onclick = () => { warm.skipped = true; updateWarmHud(); toast("Calentamiento saltado"); };
  $("sVoice").onchange = (e) => { settings.voice = e.target.checked; saveSettings(); if (e.target.checked) { alerts.unlock(); alerts.say("Avisos de voz activados."); } };
  $("btnResetSettings").onclick = () => {
    settings = { ...DEFAULTS, gears: { ...DEFAULTS.gears } };
    gearbox.configure(settings.gears);
    applySettings(); saveSettings(); fill(); updateGearUi();
  };
}

// ---------- pantalla de pedaleo ----------
const ui = new RideUI({
  physics,
  getFtp: () => ftpNow(),
  getWeight: () => settings.riderKg || 75,
  onPage: () => minimap.invalidate(),
});
let hudT = 0;
function updateHud(dt) {
  hudT += dt;
  if (hudT < 0.25) return;
  hudT = 0;
  const stale = trainer.kind !== "mock" && performance.now() - lastData > 4000;
  ui.setWorkout(!!player.active);
  ui.update(sim, { stale });
  updateWorkoutHud();
  updateGhostHud();
  updateWarmHud();
  alerts.voice = settings.voice !== false;
  alerts.update(sim);
  $("gTarget").textContent = player.active ? `ERG ${Math.round(sim.targetPower)} W` : warmActive() ? `calentando ${Math.round(sim.targetPower)} W` : sim.mode === "erg-gears"
    ? `${Math.round(sim.targetPower)} W${sim.engaged ? "" : " · libre"}`
    : `rodillo ${fmt1(sim.trainerGrade * 100)} %`;
  setConnPillStale(stale);
}
function setConnPillStale(stale) {
  if (trainer.kind !== "mock" && trainer.connected) $("connPill").className = stale ? "pill warn" : "pill on";
}

// ---------- bucle principal ----------
// La simulación va en su propio temporizador (20 veces por segundo) y usa el tiempo real,
// así no se frena aunque la ventana quede en segundo plano (por ejemplo, si miras QZ).
let simLast = performance.now();
function simStep() {
  const now = performance.now();
  let dt = Math.min(2, (now - simLast) / 1000);
  simLast = now;
  pollGamepad();
  while (dt > 0) {
    const h = Math.min(0.1, dt);
    dt -= h;
    autopilot(h);
    if (player.active && sim.running) player.tick(h, sim.input.cadence);
    sim.ergOverride = player.active ? player.power : warmupPower();
    sim.tick(h);
    if (sim.running) ui.tick(h, sim.input.power);
    if (sim.running && sim.route) {
      const [lat, lon] = sim.route.latLonAt(sim.dist);
      recorder.add(sim.elapsed, {
        lat, lon, ele: sim.route.eleAt(sim.dist), dist: sim.dist, speed: sim.v,
        power: sim.input.power, cad: sim.input.cadence, hr: sim.input.hr,
      });
    }
  }
}

let last = performance.now(), lastMapDist = -1;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  // el 3D no se dibuja si no se ve (otra página en el móvil o el panel del trofeo encima): ahorra batería
  if (ui.sceneVisible && !dash?.isOpen && !document.hidden) { 
    if (document.body.classList.contains("map-on")) mapView.update(dt, sim.dist);
    else { scene?.setGhost(ghostDist()); scene?.update(dt, sim.dist, sim.v, sim.input.cadence); }
  }
  if (sim.dist !== lastMapDist) { lastMapDist = sim.dist; minimap.update(sim.dist); }
  updateHud(dt);
  requestAnimationFrame(frame);
}


// ---------- mando desde el móvil (ver server.py --movil) ----------
const remote = { on: false, phoneSeen: null, info: null, id: Math.random().toString(36).slice(2), lost: false };

// Solo una pestaña de PedalSim manda: si se abre otra, esta se aparta (pausa, deja de guardar y suelta el mando).
function retireTab(msg) {
  if (remote.lost) return;
  remote.lost = true;
  sim.running = false;
  store.frozen = true;
  try { trainer.kind !== "mock" && trainer.disconnect(); } catch { /* */ }
  const d = document.createElement("div");
  d.className = "retired";
  d.innerHTML = `<div><h2>PedalSim está abierto en otra pestaña</h2><p>${msg}</p><button onclick="location.reload()">Usar esta pestaña</button></div>`;
  document.body.appendChild(d);
}
try {
  const bc = new BroadcastChannel("pedalsim");
  bc.onmessage = (e) => { if (e.data?.type === "hello" && e.data.id !== remote.id) retireTab("Esta pestaña se ha pausado para que no se pisen los datos ni las órdenes del móvil. Usa la otra o pulsa el botón."); };
  bc.postMessage({ type: "hello", id: remote.id });
} catch { /* navegador sin BroadcastChannel */ }
function remoteState() {
  const pos = gearbox.position;
  const i = sim.input;
  return {
    t: Date.now(), route: sim.route?.name, running: sim.running, elapsed: sim.elapsed,
    power: i.power, cad: i.cadence, hr: i.hr, speed: sim.v * 3.6, grade: sim.grade * 100,
    dist: sim.dist / 1000, total: sim.route ? sim.route.total / 1000 : 0,
    target: player.active ? player.power : sim.mode === "erg-gears" ? sim.targetPower : null,
    gear: sim.mode === "sim-level"
      ? { label: `Dureza ${levelText()}`, index: sim.level - LEVEL_MIN + 1, count: LEVEL_MAX - LEVEL_MIN + 1, dev: null, level: true }
      : { label: gearbox.label, index: pos.index, count: pos.count, dev: gearbox.development },
    workout: player.active ? {
      name: player.active.name, step: player.step.label, target: player.power,
      stepLeft: player.stepLeft, left: player.left, intensity: player.intensity,
      next: player.next ? `${player.next.label} · ${Math.round(stepPower(player.next, 0, player.ftp, player.intensity))} W` : null,
    } : null,
  };
}
function remoteCommand({ cmd, arg }) {
  switch (cmd) {
    case "shift": shift(arg > 0 ? 1 : -1); break;
    case "front": shiftFront(arg > 0 ? 1 : -1); break;
    case "toggle": toggleRun(); break;
    case "camera": cycleCamera(); break;
    case "end": if (recorder.length > 5) finishSession(false); else toast("Aún no hay nada que guardar"); break;
    case "wkPlus": player.active && player.adjust(0.05); break;
    case "wkMinus": player.active && player.adjust(-0.05); break;
    case "wkSkip": player.active && player.skip(); break;
  }
}
async function remotePush() {
  try {
    const r = await fetch("/api/remote/state", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...remoteState(), id: remote.id }) });
    if (r.status === 409) return retireTab("Otra página de PedalSim (quizá en otro navegador) tiene el mando del móvil.");
    const j = await r.json();
    const was = remote.phoneSeen != null && remote.phoneSeen < 5;
    remote.phoneSeen = j.phoneSeen;
    const now = j.phoneSeen != null && j.phoneSeen < 5;
    if (now && !was) toast("Móvil conectado como mando");
  } catch { /* servidor parado */ }
}
async function remoteLoop() {
  // espera órdenes (el servidor responde en cuanto llega una, o a los 8 s)
  while (!remote.lost) {
    try {
      const r = await fetch(`/api/remote/cmds?id=${remote.id}`, { cache: "no-store" });
      if (r.status === 409) { retireTab("Otra página de PedalSim tiene el mando del móvil."); break; }
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      for (const c of j.cmds) remoteCommand(c);
      if (j.cmds.length) remotePush();
    } catch { await new Promise((res) => setTimeout(res, 3000)); }
  }
}
async function remoteInit() {
  if (!SERVER) {
    document.querySelector('[data-tab="tMobile"]')?.classList.add("hidden");
    return;
  }
  try {
    const info = await (await fetch("/api/remote/info")).json();
    remote.info = info;
    const box = $("mobileInfo");
    if (!info.lan) {
      box.innerHTML = `<p>El mando está <b>apagado</b>. Cierra PedalSim y arráncalo con <code>Iniciar PedalSim.bat</code>
        (o <code>python server.py --movil</code>).</p>`;
      return;
    }
    const urls = info.urls.length ? info.urls : ["(no encuentro la IP del PC: mírala con ipconfig)"];
    box.innerHTML = `<p>En el móvil abre:</p>${urls.map((u) => `<p class="big-url">${u}</p>`).join("")}
      <p>PIN: <b class="pin">${info.pin}</b></p><p class="muted">El PIN se mantiene entre arranques; para cambiarlo, borra data/pin.txt.</p>`;
    remote.on = true;
    setInterval(() => { if (!remote.lost) remotePush(); }, 500);
    remoteLoop();
  } catch { $("mobileInfo").innerHTML = "<p>No se pudo consultar el servidor.</p>"; }
}

// ---------- arranque ----------
export const VERSION = "20261223f";
window.addEventListener("error", (e) => { log(`Error: ${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`, "error"); toast(`Error: ${e.message}`, 5000); });
window.addEventListener("unhandledrejection", (e) => { const m = e.reason?.message || String(e.reason); log(`Error: ${m}`, "error"); toast(`Error: ${m}`, 5000); });
let dash;
async function init() {
  SERVER = await fetch("/api/ping", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => !!j?.pedalsim).catch(() => false);
  document.body.classList.toggle("touch", IS_TOUCH);
  document.body.classList.toggle("ios", IS_IOS);
  if (IS_IOS) $("fileInput").removeAttribute("accept"); // iOS no reconoce .gpx por tipo y lo deja en gris
  // Sin servidor, los datos viven en el navegador: pedimos que no se borren
  if (!SERVER && navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  await store.load({ server: SERVER });
  dash = new Dashboard({
    store, physics, toast, startWorkout, rideRoute, applyRewards, sendSessionToStrava, openFile: (f) => loadFile(f),
    get settings() { return settings; },
    saveSettings: () => { applySettings(); saveSettings(); },
    onFtpChange: () => { if (player.active) player.ftp = ftpNow(); },
  });
  bindUi();
  if (matchMedia("(max-width: 999px)").matches) $("panel").classList.remove("open");
  applySettings();
  updateGearUi();
  setConnPill();
  updateLevelPill();
  try {
    const { Scene3D } = await import("./scene3d.js?v=20261223f");
    scene = new Scene3D($("scene"));
    if (location.search.includes("perf")) window.__ps = { scene, sim, ui, mapView };
    applySettings();
    applyRewards();
  } catch (e) {
    log("No se pudo cargar la vista 3D (¿sin internet?): " + e.message, "error");
  }
  // última ruta usada o la de demostración
  let loaded = false;
  try {
    const lastRoute = JSON.parse(localStorage.getItem("pedalsim.lastRoute") || "null");
    const climb = lastRoute?.climb && CLIMBS.find((c) => c.id === lastRoute.climb);
    if (climb) { loadRoute(climbRoute(climb)); loaded = true; }
    else if (lastRoute?.spec) { loadRoute(generateRoute(lastRoute.spec, physics, ftpNow())); loaded = true; }
    else if (lastRoute?.text) { loadTrackText(lastRoute.text, lastRoute.name); loaded = !!sim.route; }
  } catch { /* nada */ }
  if (!loaded) loadRoute(demoRoute());
  remoteInit();

  const params = new URLSearchParams(location.search);
  if (params.get("strava") === "ok") { toast("Strava conectado"); history.replaceState(null, "", "/"); }
  if (params.get("strava") === "error") { toast("No se pudo conectar con Strava"); history.replaceState(null, "", "/"); }
  stravaStatus();
  log(`PedalSim listo (versión ${VERSION}).`);
  $("appVer").textContent = `v${VERSION}`;
  setInterval(simStep, 50);
  requestAnimationFrame(frame);
}
init();
