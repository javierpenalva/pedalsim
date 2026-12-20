// PedalSim: une todas las piezas (ruta, física, rodillo, 3D, interfaz).

import { Route, parseTrackFile, demoRoute } from "./route.js";
import { Physics, Gearbox, GEAR_PRESETS } from "./physics.js";
import { Simulator, MODES, LEVEL_MIN, LEVEL_MAX } from "./simulator.js";
import { FtmsTrainer, BkoolTrainer, HeartRateMonitor, MockTrainer, bluetoothAvailable } from "./trainers.js";
import { MiniMap, Profile, Recorder, gradeColor } from "./widgets.js";
import { store } from "./store.js";
import { WorkoutPlayer, buildWorkout, stepPower } from "./workouts.js";
import { summarize, improvements } from "./analytics.js";
import { award, levelInfo, JERSEYS, FRAMES } from "./gamification.js";
import { linkSession, fullWeeks } from "./coach.js";
import { generateRoute } from "./designer.js";
import { Dashboard } from "./dashboard.js";
import { drawWorkout } from "./charts.js";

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
  refGear: "50/19", loop: false,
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
const profile = new Profile($("profile"));
let scene = null;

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
  $("lvlN").textContent = `Nv ${li.level}`;
  $("lvlBar").style.width = `${Math.round(li.progress * 100)}%`;
  $("lvlPill").title = `Nivel ${li.level} · ${li.title} · faltan ${li.toNext} XP`;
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
  else if (trainer.connected) { pill.textContent = `🔗 ${trainer.name}`; pill.className = "pill on"; }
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
  const t = $("connKind").value === "bkool" ? new BkoolTrainer(log) : new FtmsTrainer(log);
  t.addEventListener("data", onTrainerData);
  t.addEventListener("connected", setConnPill);
  t.addEventListener("disconnected", setConnPill);
  try {
    await t.connect({ showAll: $("showAll").checked });
    trainer = t;
    lastSent = { type: null, value: null, t: 0 };
    sim.setInput({ power: 0, cadence: 0 });
    setConnPill();
    toast(`Conectado a ${t.name}`);
  } catch (e) {
    if (e.name === "NotFoundError") log("No se eligió ningún dispositivo", "warn");
    else log("No se pudo conectar: " + e.message, "error");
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
  if (route.synthetic) {
    try { localStorage.setItem("pedalsim.lastRoute", JSON.stringify({ spec: { ...route.spec, mode: "distance", km: route.total / 1000, name: route.name } })); } catch { /* */ }
  }
  if (!keepPosition) sim.dist = Math.min(route.total - 10, Math.max(0, (parseFloat($("startKm").value) || 0) * 1000));
  minimap.setRoute(route);
  profile.setRoute(route);
  scene?.setRoute(route);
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
    box.innerHTML = `<span class="muted">En esta versión (sin ordenador), descarga la ruta desde Strava (web o app → la ruta → ⋯ → <b>Exportar GPX</b>) y ábrela con «📂 Abrir GPX».</span>`;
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
    $("gLabel").textContent = levelText();
    $("gPos").textContent = "dureza";
    $("gDev").textContent = sim.level === 0 ? "como la pendiente real" : `${sim.level > 0 ? "+" : "−"}${Math.abs(sim.level)} % de pendiente`;
    $("gBar").style.width = `${((sim.level - LEVEL_MIN) / (LEVEL_MAX - LEVEL_MIN)) * 100}%`;
    return;
  }
  $("gLabel").textContent = gearbox.label;
  const p = gearbox.position;
  $("gPos").textContent = gearbox.sequential ? `${p.index} / ${p.count}` : `plato ${p.front}/${p.fronts} · piñón ${p.index}/${p.count}`;
  $("gDev").textContent = `${fmt1(gearbox.development)} m por pedalada`;
  $("gBar").style.width = `${(p.index / p.count) * 100}%`;
}
gearbox.addEventListener("shift", () => {
  updateGearUi();
  const g = $("gear");
  g.classList.remove("flash"); void g.offsetWidth; g.classList.add("flash");
  saveSettings();
});
function shift(dir) {
  if (sim.mode !== "sim-level") return gearbox.shift(dir);
  const n = Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, sim.level + dir));
  if (n === sim.level) return;
  sim.level = settings.level = n;
  updateGearUi();
  const g = $("gear");
  g.classList.remove("flash"); void g.offsetWidth; g.classList.add("flash");
  saveSettings();
}
function shiftFront(dir) { if (sim.mode !== "sim-level") gearbox.shiftFront(dir); }

/** Botón con icono + texto (en el móvil solo se ve el icono) */
function setBtn(b, icon, text) {
  b.innerHTML = `<span class="ic">${icon}</span><span class="tx"> ${text}</span>`;
}

function setStartButton() {
  const b = $("btnStart");
  setBtn(b, sim.running ? "⏸" : "▶", sim.running ? "Pausa" : sim.elapsed > 0 ? "Seguir" : "Empezar");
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

function restart() {
  if (!sim.route) return;
  loadRoute(sim.route);
}

// ---------- sesiones: entrenamientos, guardado, medallas ----------
const player = new WorkoutPlayer();
let session = { plannedId: null, workoutId: null };
let lastRecording = null;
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
  if (reason === "done") { toast("💪 ¡Entrenamiento completado!", 2500); finishSession(true); }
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
  updateLevelPill();
  applyRewards();

  lastRecording = Object.assign(new Recorder(), { samples: recorder.samples.slice(), start: recorder.start });
  recorder.reset();
  log(`Sesión guardada: ${fmtTime(s.durationS)}, ${s.tss} TSS, +${res.xp} XP`, "ok");
  showFinish(s, { imps, res, ftpMsg, planned });
  session = { plannedId: null, workoutId: null };
  // vuelve al principio de la ruta, sin guardar otra vez
  sim.setRoute(sim.route);
  setStartButton();
}

function showFinish(s, { imps, res, ftpMsg, planned }) {
  $("finishTitle").textContent = s.completed ? "🏁 ¡Sesión completada!" : "💾 Sesión guardada";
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
  if (res.levelUp) html += `<div class="rw-block">🎉 <b>¡Subes al nivel ${res.levelUp}!</b></div>`;
  if (ftpMsg) html += `<div class="rw-block">📈 ${ftpMsg}</div>`;
  if (planned) html += `<div class="rw-block">✅ Sesión del plan cumplida: <b>${escapeHtml(planned.title)}</b></div>`;
  if (imps.length) html += `<div class="rw-block"><b>Mejoras</b><ul class="imps">${imps.map((i) => `<li>${escapeHtml(i.text)}</li>`).join("")}</ul></div>`;
  if (res.newBadges.length) html += `<div class="rw-block"><b>Medallas nuevas</b><div class="rw-badges">${res.newBadges.map((b) => `<span title="${escapeHtml(b.desc)}">${b.icon} ${escapeHtml(b.name)} <small>+${b.xp}</small></span>`).join("")}</div></div>`;
  if (res.unlocked.length) html += `<div class="rw-block">🎁 Desbloqueado: <b>${res.unlocked.map(escapeHtml).join(", ")}</b> (elígelo en Medallas)</div>`;
  $("finishRewards").innerHTML = html;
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
function cycleCamera() {
  if (!scene) return;
  const name = scene.nextCamera();
  setBtn($("btnCam"), "🎥", name);
}
function toggleProfile() {
  profile.window = profile.window ? 0 : 3000;
  $("btnProfile").textContent = profile.window ? "⛰ Próximos 3 km" : "⛰ Ruta completa";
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
    case "p": case "P": toggleProfile(); break;
    case "m": case "M": $("panel").classList.toggle("open"); break;
    case "h": case "H": case "?": $("help").classList.toggle("hidden"); break;
    case "t": case "T": dash.isOpen ? dash.close() : dash.open(); break;
    case "+": player.active && player.adjust(0.05); break;
    case "-": player.active && player.adjust(-0.05); break;
    case "f": case "F":
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
      break;
    case "Escape": $("help").classList.add("hidden"); $("finish").classList.add("hidden"); dash.close(); break;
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
  $("btnHelp").onclick = () => $("help").classList.remove("hidden");
  $("btnHelpClose").onclick = () => $("help").classList.add("hidden");
  $("btnStart").onclick = toggleRun;
  $("btnEnd").onclick = () => {
    if (recorder.length < 60) { toast("Aún no hay nada que guardar"); return; }
    if (confirm("¿Terminar y guardar la sesión?")) finishSession(false);
  };
  $("btnCoach").onclick = () => dash.open();
  $("lvlPill").onclick = () => dash.open("badges");
  $("btnFinishProgress").onclick = () => { $("finish").classList.add("hidden"); dash.open("progress"); };
  $("wkPlus").onclick = () => player.adjust(0.05);
  $("wkMinus").onclick = () => player.adjust(-0.05);
  $("wkSkip").onclick = () => player.skip();
  $("wkStop").onclick = () => player.stop("stop");
  $("btnCam").onclick = cycleCamera;
  $("btnProfile").onclick = toggleProfile;
  $("gUp").onclick = () => shift(1);
  $("gDown").onclick = () => shift(-1);
  $("btnDemo").onclick = () => loadRoute(demoRoute());
  $("btnRestart").onclick = restart;
  $("fileInput").onchange = (e) => e.target.files[0] && loadFile(e.target.files[0]);
  $("btnTcx").onclick = () => recorder.length ? recorder.download(sim.route?.name)
    : lastRecording ? lastRecording.download(sim.route?.name) : toast("Aún no hay nada grabado");
  $("btnFinishTcx").onclick = () => lastRecording?.download(sim.route?.name);
  $("btnFinishClose").onclick = () => $("finish").classList.add("hidden");
  $("btnClearLog").onclick = () => { $("log").innerHTML = ""; };
  $("connKind").value = localStorage.getItem("pedalsim.connKind") || "bkool";
  $("connKind").onchange = updateConnHelp;
  updateConnHelp();
  $("btnConnect").onclick = connectTrainer;
  $("btnDisconnect").onclick = disconnectTrainer;
  $("btnHr").onclick = async () => {
    const hr = new HeartRateMonitor(log);
    hr.addEventListener("data", (e) => sim.setInput(e.detail));
    try { await hr.connect(); } catch (e) { if (e.name !== "NotFoundError") log("Pulsómetro: " + e.message, "error"); }
  };
  if (!bluetoothAvailable()) {
    $("btNote").textContent = "⚠ Este navegador no permite Bluetooth. Usa Chrome o Edge y abre la app con python server.py (http://localhost:8000).";
    $("btnConnect").disabled = true; $("btnHr").disabled = true;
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
  $("btnResetSettings").onclick = () => {
    settings = { ...DEFAULTS, gears: { ...DEFAULTS.gears } };
    gearbox.configure(settings.gears);
    applySettings(); saveSettings(); fill(); updateGearUi();
  };
}

// ---------- HUD ----------
let hudT = 0;
function updateHud(dt) {
  hudT += dt;
  if (hudT < 0.1) return;
  hudT = 0;
  const i = sim.input;
  const stale = trainer.kind !== "mock" && performance.now() - lastData > 4000;
  $("hPower").textContent = stale ? "--" : Math.round(i.power);
  $("hCad").textContent = stale ? "--" : Math.round(i.cadence);
  $("hSpeed").textContent = fmt1(sim.v * 3.6);
  const g = sim.grade * 100;
  $("hGrade").textContent = fmt1(g);
  $("hGrade").style.color = gradeColor(sim.grade);
  $("hHr").textContent = i.hr ? Math.round(i.hr) : "--";
  document.body.classList.toggle("nohr", !i.hr);
  if (sim.route) {
    $("hDist").textContent = fmt2(sim.dist / 1000);
    $("hDistTot").textContent = `/ ${fmt1(sim.route.total / 1000)} km`;
  }
  $("hTime").textContent = fmtTime(sim.elapsed);
  $("hAvg").textContent = `media ${Math.round(sim.avgPower)} W`;
  $("hAsc").textContent = Math.round(sim.stats.ascent);
  updateWorkoutHud();
  $("gTarget").textContent = player.active ? `Entrenamiento: ${Math.round(sim.targetPower)} W (ERG)` : sim.mode === "erg-gears"
    ? `Rodillo: ${Math.round(sim.targetPower)} W${sim.engaged ? "" : " · rueda libre"}`
    : `Rodillo: ${fmt1(sim.trainerGrade * 100)} %`;

  // próxima subida
  const c = sim.route?.nextClimb(sim.dist);
  const box = $("climb");
  if (c && c.start - sim.dist < 5000) {
    box.classList.remove("hidden");
    const inClimb = c.start <= sim.dist + 1;
    box.innerHTML = inClimb
      ? `⛰ Subiendo: quedan <b>${fmt2((c.start + c.length - sim.dist) / 1000)} km</b> al ${fmt1(sim.route.avgGrade(sim.dist, c.start + c.length) * 100)} %`
      : `⛰ Subida en ${fmt2((c.start - sim.dist) / 1000)} km: <b>${fmt1(c.length / 1000)} km al ${fmt1(c.avg * 100)} %</b>`;
  } else box.classList.add("hidden");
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
    sim.ergOverride = player.active ? player.power : null;
    sim.tick(h);
    if (sim.running && sim.route) {
      const [lat, lon] = sim.route.latLonAt(sim.dist);
      recorder.add(sim.elapsed, {
        lat, lon, ele: sim.route.eleAt(sim.dist), dist: sim.dist, speed: sim.v,
        power: sim.input.power, cad: sim.input.cadence, hr: sim.input.hr,
      });
    }
  }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  scene?.update(dt, sim.dist, sim.v, sim.input.cadence);
  minimap.update(sim.dist);
  profile.draw(sim.dist);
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
    if (now && !was) toast("📱 Móvil conectado como mando");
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
    store, physics, toast, startWorkout, rideRoute, applyRewards,
    get settings() { return settings; },
    saveSettings: () => { applySettings(); saveSettings(); },
    onFtpChange: () => { if (player.active) player.ftp = ftpNow(); },
  });
  bindUi();
  applySettings();
  updateGearUi();
  setConnPill();
  updateLevelPill();
  try {
    const { Scene3D } = await import("./scene3d.js");
    scene = new Scene3D($("scene"));
    applySettings();
    applyRewards();
  } catch (e) {
    log("No se pudo cargar la vista 3D (¿sin internet?): " + e.message, "error");
  }
  // última ruta usada o la de demostración
  let loaded = false;
  try {
    const lastRoute = JSON.parse(localStorage.getItem("pedalsim.lastRoute") || "null");
    if (lastRoute?.spec) { loadRoute(generateRoute(lastRoute.spec, physics, ftpNow())); loaded = true; }
    else if (lastRoute) { loadTrackText(lastRoute.text, lastRoute.name); loaded = !!sim.route; }
  } catch { /* nada */ }
  if (!loaded) loadRoute(demoRoute());
  remoteInit();

  const params = new URLSearchParams(location.search);
  if (params.get("strava") === "ok") { toast("Strava conectado"); history.replaceState(null, "", "/"); }
  if (params.get("strava") === "error") { toast("No se pudo conectar con Strava"); history.replaceState(null, "", "/"); }
  stravaStatus();
  log("PedalSim listo. Pulsa H para ver los atajos.");
  setInterval(simStep, 50);
  requestAnimationFrame(frame);
}
init();
