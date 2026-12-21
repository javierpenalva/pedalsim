// Ventana del entrenador: plan, entrenamientos, progreso, medallas y diseñador de rutas.

import { GOALS, generatePlan, replan, itemStatus, swapToRecovery, advice } from "./coach.js?v=20261221k";
import { WORKOUTS, buildWorkout, workoutTss, stepPower } from "./workouts.js?v=20261221k";
import { weekSummary, fitnessSeries, formState, weekly, totals, records, BEST_DURATIONS, DURATION_NAMES, dayKey, parseDay, addDays } from "./analytics.js?v=20261221k";
import { BADGES, levelInfo, JERSEYS, FRAMES, isUnlocked, needText, nearestBadges, xpForLevel } from "./gamification.js?v=20261221k";
import { PROFILES, TEMPLATES, DEFAULT_SPEC, generateRoute, estimateTime, routeToGpx } from "./designer.js?v=20261221k";
import { lineChart, barChart, drawWorkout, ZONES, SERIES } from "./charts.js?v=20261221k";
import { Profile } from "./widgets.js?v=20261221k";
import { trackIds } from "./export.js?v=20261221k";
import { libraryItems, routeStats, profileSvg, LEVELS } from "./library.js?v=20261221k";
import { CLIMBS, climbKms, climbMax, climbRoute } from "./climbs.js?v=20261221k";
import { GOAL_TYPES, goalTitle, evaluate, goalAdvice, hm } from "./goals.js?v=20261221k";
import { gcol, hms } from "./pages.js?v=20261221k";

const n1 = (x) => Number(x).toLocaleString("es-ES", { maximumFractionDigits: 1 });
const hmsIn = (s) => { s = Math.round(s); return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
/** "1:30:00", "1:30" (h:mm) o "95" (minutos) → segundos */
const parseHms = (t) => {
  const p = String(t).split(":").map((x) => parseFloat(x));
  if (p.some((x) => !Number.isFinite(x))) return NaN;
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 3600 + p[1] * 60;
  return p[0] * 60;
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDur = (s) => {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
};
const num = (x, d = 0) => Number(x).toLocaleString("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d });
const DOW = ["L", "M", "X", "J", "V", "S", "D"];

export class Dashboard {
  /**
   * app: { store, physics, settings, toast, startWorkout(id, min, plannedId), rideRoute(route, plannedId),
   *        applyRewards(), saveSettings() }
   */
  constructor(app) {
    this.app = app;
    this.root = document.getElementById("dash");
    this.body = document.getElementById("dashBody");
    this.tab = "coach";
    this.selected = null;
    this.spec = { ...DEFAULT_SPEC, seed: Math.floor(Math.random() * 1e6) };
    this.root.querySelectorAll("[data-dtab]").forEach((b) => b.addEventListener("click", () => this.show(b.dataset.dtab)));
    document.getElementById("dashClose").onclick = () => this.close();
    document.getElementById("dashBack").onclick = () => this.show("climbs");
  }

  get store() { return this.app.store; }
  get profile() { return this.store.get("profile"); }
  get sessions() { return this.store.get("sessions"); }
  get game() { return this.store.get("game"); }
  get ftp() { return this.profile.ftp || 200; }

  open(tab = this.tab) { this.root.classList.remove("hidden"); this.show(tab); }
  close() { this.root.classList.add("hidden"); }
  get isOpen() { return !this.root.classList.contains("hidden"); }

  show(tab) {
    this.tab = tab;
    const tabOf = tab === "designer" ? "climbs" : tab;
    this.root.querySelectorAll("[data-dtab]").forEach((b) => { b.classList.toggle("active", b.dataset.dtab === tabOf); b.setAttribute("aria-current", b.dataset.dtab === tabOf ? "page" : "false"); });
    document.getElementById("dashTitle").textContent = { coach: "Plan", workouts: "Entrenos", climbs: "Rutas", designer: "Crear ruta", progress: "Progreso", badges: "Medallas" }[tab];
    document.getElementById("dashBack").classList.toggle("hidden", tab !== "designer");
    this.root.dataset.tab = tab;
    this.body.scrollTop = 0;
    ({ coach: () => this.renderCoach(), workouts: () => this.renderWorkouts(), progress: () => this.renderProgress(),
      badges: () => this.renderBadges(), designer: () => this.renderDesigner(), climbs: () => this.renderClimbs() })[tab]();
  }

  refresh() { if (this.isOpen) this.show(this.tab); }

  // ================= METAS =================
  goalCtx() {
    return { sessions: this.sessions, profile: this.profile, weight: this.app.settings.riderKg || 75, physics: this.app.physics };
  }

  goalsHtml() {
    const goals = this.profile.goals || [];
    const ctx = this.goalCtx();
    const cards = goals.map((g) => {
      const ev = evaluate(g, ctx);
      const left = ev.done ? (g.achieved ? `Conseguida el ${new Date(g.achieved).toLocaleDateString("es-ES")}` : "Conseguida")
        : ev.daysLeft >= 0 ? `Quedan ${ev.daysLeft} días (hasta el ${new Date(g.deadline).toLocaleDateString("es-ES")})` : `El plazo acabó el ${new Date(g.deadline).toLocaleDateString("es-ES")}`;
      const action = !ev.done && g.type === "climb" ? `<button class="small primary" data-gride="${g.climbId}">Subir el puerto</button>`
        : !ev.done && ["ftp", "wkg"].includes(g.type) && /test de rampa/i.test(goalAdvice(g, ev, ctx)) ? `<button class="small primary" data-gtest="1">Hacer test de rampa</button>` : "";
      return `<div class="card goal-card pace-${ev.pace}">
        <div class="goal-head"><b>${esc(goalTitle(g))}</b><span class="goal-pace">${ev.paceTxt}</span></div>
        <div class="goal-bar" role="progressbar" aria-valuenow="${Math.round(ev.pct * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.round(ev.pct * 100)}%"></i><s style="left:${Math.round(ev.timeFrac * 100)}%" title="Dónde deberías ir hoy"></s></div>
        <div class="goal-meta"><span>${esc(ev.curTxt)}</span><span class="muted">${left}</span></div>
        ${ev.extra ? `<p class="muted">${esc(ev.extra)}</p>` : ""}
        <p class="goal-tip">${esc(goalAdvice(g, ev, ctx))}</p>
        <div class="row">${action}<button class="ghost small" data-gdel="${g.id}">Borrar meta</button></div>
      </div>`;
    }).join("");
    const in8 = new Date(Date.now() + 56 * 86400000).toISOString().slice(0, 10);
    return `<h3>Tus metas</h3>
      ${cards || `<div class="card muted">Ponte una meta concreta con fecha: el entrenador orienta el plan hacia ella y te dice si vas a tiempo.</div>`}
      <details class="card goal-new" ${goals.length ? "" : "open"}>
        <summary>Nueva meta</summary>
        <label>Tipo<select id="gType">${Object.entries(GOAL_TYPES).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join("")}</select></label>
        <label id="gClimbL" class="hidden">Puerto<select id="gClimb">${CLIMBS.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.from)})</option>`).join("")}</select></label>
        <div class="grid2">
          <label><span id="goalTargetL">Objetivo</span><input id="goalTarget" inputmode="decimal" autocomplete="off"></label>
          <label id="gWeeksL" class="hidden">Durante (semanas)<input id="gWeeks" type="number" min="2" max="52" value="8"></label>
          <label>Fecha límite<input id="gDate" type="date" value="${in8}"></label>
        </div>
        <p class="muted" id="gHint"></p>
        <div class="row"><button class="primary" id="gSave">Guardar meta</button></div>
      </details>`;
  }

  bindGoals() {
    const $b = (id) => this.body.querySelector("#" + id);
    if (!$b("gType")) return;
    const kg = this.app.settings.riderKg || 75;
    const sync = () => {
      const t = $b("gType").value;
      $b("gClimbL").classList.toggle("hidden", t !== "climb");
      $b("gWeeksL").classList.toggle("hidden", t !== "weekly");
      $b("goalTargetL").textContent = { ftp: "FTP (W)", wkg: "W/kg", climb: "Tiempo (h:mm:ss)", long: "Minutos", distance: "Kilómetros", weekly: "Salidas por semana" }[t];
      // propuesta razonable a partir de lo que ya haces
      const ftp = this.profile.ftp;
      let sug = "";
      if (t === "ftp") sug = Math.round(ftp * 1.08 / 5) * 5;
      else if (t === "wkg") sug = n1(Math.ceil((ftp / kg) * 10 + 2) / 10);
      else if (t === "climb") {
        const c = CLIMBS.find((x) => x.id === $b("gClimb").value);
        const est = estimateTime(c._route || (c._route = climbRoute(c)), this.app.physics, ftp * 0.9);
        sug = hmsIn(est * 0.93);
      } else if (t === "long") sug = Math.max(60, Math.round((Math.max(0, ...this.sessions.map((x) => x.durationS)) / 60) * 1.25 / 15) * 15);
      else if (t === "distance") sug = Math.max(30, Math.round((Math.max(0, ...this.sessions.map((x) => x.distM)) / 1000) * 1.25 / 5) * 5);
      else if (t === "weekly") sug = Math.max(2, this.profile.days.length || 3);
      $b("goalTarget").value = sug;
      $b("gHint").textContent = `${GOAL_TYPES[t].hint}. Te propongo un objetivo algo por encima de lo que haces ahora.`;
    };
    $b("gType").onchange = sync;
    $b("gClimb").onchange = sync;
    sync();
    $b("gSave").onclick = () => {
      const type = $b("gType").value;
      const raw = $b("goalTarget").value.trim().replace(",", ".");
      let target = type === "climb" ? parseHms(raw) : parseFloat(raw);
      if (!(target > 0)) { this.app.toast("Pon un objetivo válido"); return; }
      const deadline = $b("gDate").value;
      if (!deadline || Date.parse(deadline) <= Date.now()) { this.app.toast("La fecha límite tiene que ser futura"); return; }
      if (type === "ftp" || type === "distance" || type === "weekly" || type === "long") target = Math.round(target);
      const g = {
        id: `g${Date.now()}`, type, target, created: new Date().toISOString(), deadline: new Date(deadline + "T23:59:00").toISOString(),
        climbId: type === "climb" ? $b("gClimb").value : undefined,
        weeks: type === "weekly" ? Math.max(2, +$b("gWeeks").value || 8) : undefined,
        start: type === "ftp" ? this.profile.ftp : type === "wkg" ? this.profile.ftp / kg : undefined,
        startFtp: this.profile.ftp,
      };
      (this.profile.goals ||= []).push(g);
      // el plan se orienta a la meta
      const pg = GOAL_TYPES[type].plan;
      let msg = "Meta guardada";
      if (pg && this.profile.goal !== pg) {
        this.profile.goal = pg;
        const plan = this.store.get("plan");
        if (plan) { this.store.set("plan", replan(plan, this.profile, this.sessions)); msg += ". He ajustado tu plan a ella"; }
        else msg += ". Crea el plan y irá orientado a ella";
      }
      this.store.save("profile");
      this.app.toast(msg, 3000);
      this.renderCoach();
    };
    this.body.querySelectorAll("[data-gdel]").forEach((b) => b.onclick = () => {
      if (!confirm("¿Borrar esta meta?")) return;
      this.profile.goals = (this.profile.goals || []).filter((g) => g.id !== b.dataset.gdel);
      this.store.save("profile");
      this.renderCoach();
    });
    this.body.querySelectorAll("[data-gride]").forEach((b) => b.onclick = () => {
      const c = CLIMBS.find((x) => x.id === b.dataset.gride);
      this.close();
      this.app.rideRoute(climbRoute(c), null);
    });
    this.body.querySelectorAll("[data-gtest]").forEach((b) => b.onclick = () => { this.close(); this.app.startWorkout("rampa", 30, null); });
  }

  // ================= RESUMEN SEMANAL =================
  weekCard() {
    const S = this.sessions;
    if (!S.length) return "";
    const today = new Date();
    // el lunes y el martes, si esta semana aún no hay nada, se enseña la pasada
    const thisW = weekSummary(S, 0, today);
    const off = !thisW.cur.rides && [1, 2].includes(today.getDay()) ? 1 : 0;
    const w = off ? weekSummary(S, 1, today) : thisW;
    const c = w.cur, p = w.prev;
    const delta = (a, b, fmt) => {
      if (!b) return "";
      const d = a - b;
      if (Math.abs(d) < 1e-9) return `<small class="muted">igual</small>`;
      return `<small class="${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${fmt(Math.abs(d))}</small>`;
    };
    const h = (x) => `${Math.floor(x)} h ${String(Math.round((x % 1) * 60)).padStart(2, "0")} min`;
    const end = addDays(c.start, 6);
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const d = addDays(c.start, i);
      const done = w.sessions.some((s) => dayKey(s.date) === dayKey(d));
      return `<i class="wd ${done ? "on" : ""}" title="${d.toLocaleDateString("es-ES", { weekday: "long" })}">${"LMXJVSD"[i]}</i>`;
    }).join("");
    return `<h3>${off ? "La semana pasada" : "Esta semana"} <small class="muted">${c.start.getDate()}/${c.start.getMonth() + 1} – ${end.getDate()}/${end.getMonth() + 1}</small></h3>
      <div class="card week-card">
        <div class="wdays">${days}</div>
        <div class="week-stats">
          <div><span class="lbl">Salidas</span><b>${c.rides}</b>${delta(c.rides, p.rides, (x) => x)}</div>
          <div><span class="lbl">Tiempo</span><b>${h(c.hours)}</b>${delta(c.hours, p.hours, (x) => h(x))}</div>
          <div><span class="lbl">Distancia</span><b>${num(c.km, 1)} km</b>${delta(c.km, p.km, (x) => `${num(x, 1)} km`)}</div>
          <div><span class="lbl">Desnivel</span><b>${num(c.ascent, 0)} m</b>${delta(c.ascent, p.ascent, (x) => `${num(x, 0)} m`)}</div>
          <div><span class="lbl">Carga (TSS)</span><b>${Math.round(c.tss)}</b>${delta(c.tss, p.tss, (x) => Math.round(x))}</div>
          <div><span class="lbl">Mejor 20 min</span><b>${w.best20 ? `${w.best20} W` : "--"}</b></div>
        </div>
        <p class="muted">${!c.rides ? "Todavía no has rodado esta semana." : p.rides ? `Comparado con la semana anterior (${p.rides} ${p.rides === 1 ? "salida" : "salidas"}).` : "La semana anterior no hubo salidas."}${w.longest ? ` La más larga: ${esc(w.longest.route || "")}, ${fmtDur(w.longest.durationS)}.` : ""}</p>
      </div>`;
  }

  // ================= PUERTOS =================
  /** Mejor tiempo terminado en cada ruta (por nombre) */
  bestTimes() {
    const best = {};
    for (const x of this.sessions) if (x.completed && x.route) best[x.route] = Math.min(best[x.route] ?? Infinity, x.durationS);
    return best;
  }

  renderClimbs() {
    const F = this.libF || (this.libF = { group: "all", dur: "all", level: "all", up: "all", sort: "est" });
    const kg = this.app.settings.riderKg || 75;
    const P = Math.round(this.ftp * 0.75);
    const items = libraryItems(this.store.get("routes") || []);
    const best = this.bestTimes();
    const DUR = [["all", "Cualquier duración"], ["30", "Hasta 30 min"], ["60", "30 min - 1 h"], ["120", "1 - 2 h"], ["999", "Más de 2 h"]];
    const LVL = [["all", "Cualquier dureza"], ...LEVELS.map((l, i) => [String(i), l])];
    const UP = [["all", "Cualquier desnivel"], ["300", "Menos de 300 m"], ["800", "300 - 800 m"], ["1500", "800 - 1500 m"], ["9999", "Más de 1500 m"]];
    const SORT = [["est", "Más cortas"], ["up", "Más desnivel"], ["level", "Más duras"], ["km", "Menos km"]];
    const pick = (key, opts, icon) => {
      const cur = opts.find(([v]) => v === F[key]) || opts[0];
      const on = key !== "sort" && F[key] !== "all";
      return `<label class="pchip ${on ? "on" : ""}">${icon ? `<span class="pi">${icon}</span>` : ""}<span>${esc(cur[1])}</span><svg viewBox="0 0 24 24" class="pv"><path d="M7 10l5 5 5-5"/></svg>
        <select data-f="${key}" aria-label="${key}">${opts.map(([v, l]) => `<option value="${v}" ${v === F[key] ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    };
    const anyF = F.dur !== "all" || F.level !== "all" || F.up !== "all";
    this.body.innerHTML = `
      <div class="seg ios-seg" role="tablist">${[["all", "Todas"], ["puertos", "Puertos"], ["tipo", "Tipo"], ["mias", "Mías"]].map(([v, l]) => `<button role="tab" data-g="${v}" class="${F.group === v ? "active" : ""}" aria-selected="${F.group === v}">${l}</button>`).join("")}</div>
      <div class="pchips">${pick("sort", SORT, "↕")}${pick("dur", DUR)}${pick("level", LVL)}${pick("up", UP)}${anyF ? `<button class="pchip clear" id="libClear">Quitar filtros</button>` : ""}</div>
      <div class="glist">
        <button class="grow" id="libNew"><span class="gi" style="background:var(--accent)"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span><span class="gt"><b>Crear una ruta</b><small>Elige distancia, desnivel y tipo de recorrido</small></span><svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
        <label class="grow"><span class="gi" style="background:#2f81f7"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></span><span class="gt"><b>Abrir un GPX</b><small>Una ruta real de Strava, Wikiloc…</small></span><svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg><input type="file" id="libGpx" accept=".gpx,.tcx,.xml" hidden></label>
      </div>
      <p class="caption">Tiempos calculados a ${P} W (75 % de tu FTP, ${num(P / kg, 1)} W/kg).</p>
      <div id="libList" class="wk-grid"><div class="card muted">Calculando rutas…</div></div>`;
    this.body.querySelectorAll("[data-g]").forEach((b) => b.onclick = () => { F.group = b.dataset.g; this.renderClimbs(); });
    this.body.querySelectorAll("select[data-f]").forEach((sel) => sel.onchange = () => { F[sel.dataset.f] = sel.value; this.renderClimbs(); });
    const clr = this.body.querySelector("#libClear");
    if (clr) clr.onclick = () => { F.dur = F.level = F.up = "all"; this.renderClimbs(); };
    this.body.querySelector("#libNew").onclick = () => this.show("designer");
    this.body.querySelector("#libGpx").onchange = (e) => { const f = e.target.files[0]; if (f) { this.close(); this.app.openFile?.(f); } };
    const list = this.body.querySelector("#libList");
    const stats = new Map();
    let k = 0;
    const draw = () => {
      const inRange = (v, key, edges) => F[key] === "all" || (() => { const hi = +F[key]; const lo = edges[edges.indexOf(hi) - 1] ?? 0; return v > lo && v <= hi; })();
      const rows = items.map((it) => ({ it, st: stats.get(it.id) })).filter(({ it, st }) =>
        (F.group === "all" || it.group === F.group)
        && inRange(st.est / 60, "dur", [30, 60, 120, 999])
        && (F.level === "all" || st.level === +F.level)
        && inRange(st.up, "up", [300, 800, 1500, 9999]));
      const key = { est: (x) => x.st.est, up: (x) => -x.st.up, level: (x) => -x.st.score, km: (x) => x.st.km }[F.sort];
      rows.sort((a, b) => key(a) - key(b));
      list.innerHTML = rows.length ? rows.map(({ it, st }) => {
        const name = it.climbId ? `${it.name} (${CLIMBS.find((c) => c.id === it.climbId).from})` : st.route.name;
        return `<div class="card climb-card">
          <div class="climb-head"><div><h4>${esc(it.name)}</h4><span class="muted">${esc(it.sub)}</span></div><span class="lvl lvl${st.level}">${LEVELS[st.level]}</span></div>
          ${profileSvg(st.route, gcol)}
          <div class="climb-stats"><div><b>${hms(st.est)}</b><small>tiempo</small></div><div><b>${num(st.km, 1)}</b><small>km</small></div><div><b>+${num(st.up, 0)}</b><small>m</small></div><div><b>${num(st.maxG * 100, 0)} %</b><small>máx.</small></div></div>
          ${it.note ? `<p class="muted">${esc(it.note)}</p>` : ""}
          ${best[name] ? `<span class="climb-best">Tu mejor tiempo: <b>${hms(best[name])}</b> · correrás contra él</span>` : ""}
          <button class="primary big" data-lib="${it.id}">▶ Rodar esta ruta</button>
        </div>`;
      }).join("") : `<div class="card muted">Ninguna ruta cumple esos filtros. Prueba a quitar alguno o crea una a medida con «Crear una ruta».</div>`;
      list.querySelectorAll("[data-lib]").forEach((b) => b.onclick = () => {
        const it = items.find((x) => x.id === b.dataset.lib);
        const st = stats.get(it.id);
        this.close();
        this.app.rideRoute(it.climbId ? climbRoute(CLIMBS.find((c) => c.id === it.climbId)) : st.route, null);
      });
    };
    // se calculan poco a poco para no bloquear la pantalla
    const next = () => {
      if (this.tab !== "climbs" || !list.isConnected) return;
      const t0 = performance.now();
      while (k < items.length && performance.now() - t0 < 30) {
        stats.set(items[k].id, routeStats(items[k], this.app.physics, this.ftp, P));
        k++;
      }
      if (k < items.length) { list.innerHTML = `<div class="card muted">Calculando rutas… ${k} de ${items.length}</div>`; setTimeout(next, 0); }
      else draw();
    };
    next();
  }

  // ================= ENTRENADOR =================
  renderCoach() {
    const p = this.profile, plan = this.store.get("plan");
    const nearest = nearestBadges(this.game, this.sessions, { ...p, weight: this.app.settings.riderKg });
    const tips = advice({ plan, sessions: this.sessions, profile: p, nearest });
    const btn = (t) => ({
      plan: `<button data-act="newplan" class="primary">Crear plan</button>`,
      today: `<button data-act="start" data-id="${t.item}" class="primary">▶ Empezar ahora</button>`,
      swap: `<button data-act="swap" data-id="${t.item}">Cambiar por recuperación</button>`,
      replan: `<button data-act="replan">Ajustar plan</button>`,
      ftp: `<button data-act="setftp" data-v="${t.value}">Usar ${t.value} W</button>`,
    })[t.action] || "";

    this.body.innerHTML = `
      <div class="dgrid ${plan ? "has-plan" : ""}">
        <div class="dcol">
          ${this.weekCard()}
          ${this.goalsHtml()}
          <h3>Tu entrenador</h3>
          ${tips.map((t) => `<div class="tip"><span class="tip-i" style="background:${t.icon || "var(--line)"}"></span><div>${t.text}${t.action ? `<div class="tip-a">${btn(t)}</div>` : ""}</div></div>`).join("")}
          <h3>Tu perfil</h3>
          <div class="card">
            <label>Objetivo<select id="cGoal">${Object.entries(GOALS).map(([k, g]) => `<option value="${k}" ${p.goal === k ? "selected" : ""}>${g.name}</option>`).join("")}</select></label>
            <p class="muted">${esc(GOALS[p.goal]?.desc)}</p>
            <label>Días que puedes entrenar</label>
            <div class="days">${DOW.map((d, i) => `<label class="day"><input type="checkbox" value="${i + 1}" ${p.days.includes(i + 1) ? "checked" : ""}><span>${d}</span></label>`).join("")}</div>
            <div class="grid2">
              <label>Duración habitual<select id="cMin">${[30, 45, 60, 75, 90, 120].map((m) => `<option ${p.minutes === m ? "selected" : ""} value="${m}">${m} min</option>`).join("")}</select></label>
              <label>FTP (W)<input type="number" id="cFtp" min="50" max="600" value="${p.ftp}"></label>
              <label>Peso (kg)<input type="number" id="cKg" min="30" max="160" step="0.5" value="${this.app.settings.riderKg}"></label>
              <label>Pulso máximo<input type="number" id="cHr" min="120" max="220" value="${p.maxHr}"></label>
            </div>
            <p class="muted">${num(p.ftp / this.app.settings.riderKg, 2)} W/kg · FTP ${esc(p.ftpSource || "")}. Si no lo sabes, deja 200 W y haz el test de rampa.</p>
            <div class="row"><button data-act="newplan" class="primary">${plan ? "Rehacer plan desde hoy" : "Crear plan de 4 semanas"}</button></div>
          </div>
        </div>
        <div class="dcol wide">
          <h3>Plan ${plan ? `· ${esc(GOALS[plan.goal]?.name || "")}` : ""}</h3>
          ${plan ? this.calendarHtml(plan) : `<div class="card muted">Elige tus días y tu objetivo y crea el plan.</div>`}
          <div id="cDetail"></div>
        </div>
      </div>`;

    // perfil
    const save = () => { this.store.save("profile"); };
    this.body.querySelector("#cGoal").onchange = (e) => { p.goal = e.target.value; save(); this.renderCoach(); };
    this.body.querySelectorAll(".days input").forEach((c) => c.onchange = () => {
      p.days = [...this.body.querySelectorAll(".days input:checked")].map((x) => +x.value);
      p.daysPerWeek = p.days.length; save();
    });
    this.body.querySelector("#cMin").onchange = (e) => { p.minutes = +e.target.value; save(); };
    this.body.querySelector("#cFtp").onchange = (e) => { p.ftp = Math.round(+e.target.value) || p.ftp; p.ftpSource = "manual"; save(); this.app.onFtpChange?.(); };
    this.body.querySelector("#cHr").onchange = (e) => { p.maxHr = +e.target.value || p.maxHr; save(); };
    this.body.querySelector("#cKg").onchange = (e) => { const v = +e.target.value; if (v > 30) { this.app.settings.riderKg = v; this.app.saveSettings(); } };

    this.body.querySelectorAll("[data-act]").forEach((b) => b.onclick = () => this.coachAction(b.dataset.act, b.dataset));
    this.bindGoals();
    this.body.querySelectorAll(".cal-item").forEach((c) => c.onclick = () => {
      this.selected = c.dataset.id;
      this.body.querySelectorAll(".cal-item").forEach((x) => x.classList.toggle("sel", x.dataset.id === c.dataset.id));
      this.renderDetail();
      if (matchMedia("(max-width: 700px)").matches) this.body.querySelector("#cDetail")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    if (plan) {
      if (!this.selected) this.selected = plan.items.find((i) => itemStatus(i) === "today" || itemStatus(i) === "future")?.id;
      this.renderDetail();
    }
  }

  coachAction(act, data) {
    const plan = this.store.get("plan");
    if (act === "newplan") {
      if (!this.profile.days.length) { this.app.toast("Marca al menos un día"); return; }
      this.store.set("plan", plan ? replan(plan, this.profile, this.sessions) : generatePlan(this.profile, this.sessions));
      this.selected = null;
      this.app.toast("Plan listo");
    } else if (act === "replan") {
      this.store.set("plan", replan(plan, this.profile, this.sessions));
      this.app.toast("Plan ajustado");
    } else if (act === "swap") {
      swapToRecovery(plan, data.id, this.ftp); this.store.save("plan");
    } else if (act === "setftp") {
      this.profile.ftp = +data.v; this.profile.ftpSource = "estimada por el entrenador"; this.store.save("profile");
      this.app.onFtpChange?.();
    } else if (act === "start") {
      this.startItem(plan.items.find((i) => i.id === data.id));
      return;
    } else if (act === "skip") {
      const it = plan.items.find((i) => i.id === data.id); it.skipped = !it.skipped; this.store.save("plan");
    }
    this.renderCoach();
  }

  startItem(it) {
    if (!it) return;
    this.close();
    if (it.kind === "workout") this.app.startWorkout(it.workoutId, it.minutes, it.id);
    else this.app.rideRoute(generateRoute(it.spec, this.app.physics, this.ftp), it.id);
  }

  calendarHtml(plan) {
    const start = parseDay(plan.start);
    const today = dayKey(new Date());
    const byDate = Object.fromEntries(plan.items.map((i) => [i.date, i]));
    let html = `<div class="cal"><div class="cal-h"></div>${DOW.map((d) => `<div class="cal-h">${d}</div>`).join("")}`;
    for (let w = 0; w < 4; w++) {
      const items = plan.items.filter((i) => { const d = parseDay(i.date); return d >= addDays(start, w * 7) && d < addDays(start, w * 7 + 7); });
      const done = items.filter((i) => i.done).length;
      html += `<div class="cal-w">S${w + 1}<small>${w === 3 ? "descarga" : "carga"}</small><small>${done}/${items.length}</small></div>`;
      for (let d = 0; d < 7; d++) {
        const date = dayKey(addDays(start, w * 7 + d));
        const it = byDate[date];
        const cls = date === today ? " is-today" : "";
        if (!it) { html += `<div class="cal-d${cls}"><span class="cal-n">${parseDay(date).getDate()}</span></div>`; continue; }
        const st = itemStatus(it, today);
        const color = it.kind === "workout" ? WORKOUTS[it.workoutId]?.color : "#26a69a";
        const icon = { done: "✓", missed: "✕", skipped: "–", today: "›", future: "" }[st];
        html += `<div class="cal-d${cls}"><span class="cal-n">${parseDay(date).getDate()}</span>
          <div class="cal-item st-${st} ${this.selected === it.id ? "sel" : ""}" data-id="${it.id}" style="--c:${color}">
            <b>${icon} ${esc(it.title)}</b><small>${it.minutes} min · ${it.tss} TSS</small></div></div>`;
      }
    }
    const tss = plan.items.reduce((s, i) => s + i.tss, 0);
    // en el iPhone, en vez de la cuadrícula: una agenda por semanas
    const from = dayKey(addDays(new Date(), -7));
    let agenda = "", lastW = -1;
    for (const it of plan.items) {
      if (it.date < from) continue;
      const d = parseDay(it.date);
      const w = Math.floor((d - start) / 864e5 / 7);
      if (w !== lastW) { agenda += `<div class="ag-week">Semana ${w + 1} · ${w === 3 ? "descarga" : "carga"}</div>`; lastW = w; }
      const st = itemStatus(it, today);
      const color = it.kind === "workout" ? WORKOUTS[it.workoutId]?.color : "#26a69a";
      const icon = { done: "✓ ", missed: "✕ ", skipped: "– ", today: "", future: "" }[st];
      agenda += `<button class="grow ag-item cal-item st-${st} ${this.selected === it.id ? "sel" : ""}" data-id="${it.id}" style="--c:${color}">
        <span class="ad"><small>${d.toLocaleDateString("es-ES", { weekday: "short" })}</small><b>${d.getDate()}</b></span>
        <span class="gt"><b>${icon}${esc(it.title)}</b><small>${it.minutes} min · carga ${it.tss}</small></span>
        ${st === "today" ? `<span class="ag-today">Hoy</span>` : `<svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>`}</button>`;
    }
    return `${html}</div><div class="glist agenda">${agenda}</div><p class="caption">Carga total prevista: ${tss} TSS en 4 semanas. Pulsa una sesión para ver el detalle.</p>`;
  }

  renderDetail() {
    const box = this.body.querySelector("#cDetail");
    const plan = this.store.get("plan");
    const it = plan?.items.find((i) => i.id === this.selected);
    if (!box || !it) return;
    const st = itemStatus(it);
    const wk = it.kind === "workout" ? buildWorkout(it.workoutId, it.minutes, this.ftp) : null;
    const desc = it.desc || (wk ? wk.desc : "");
    box.innerHTML = `<div class="card">
      <h3 style="margin-top:0">${esc(it.title)} · ${parseDay(it.date).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}</h3>
      <p>${esc(desc)}</p>
      ${wk ? `<canvas class="wk-canvas" id="cWk"></canvas><div class="zones">${ZONES.map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>` : ""}
      <p class="muted">${it.minutes} min · ${it.tss} TSS previstos${st === "done" ? " · hecha" : st === "missed" ? " · no se hizo" : ""}</p>
      <div class="row">
        ${st !== "done" ? `<button data-act="start" data-id="${it.id}" class="primary">▶ Empezar</button>` : ""}
        ${st !== "done" ? `<button data-act="skip" data-id="${it.id}">${it.skipped ? "Recuperar" : "Saltar"}</button>` : ""}
        ${it.hard && st !== "done" ? `<button data-act="swap" data-id="${it.id}">Cambiar por recuperación</button>` : ""}
      </div></div>`;
    if (wk) drawWorkout(box.querySelector("#cWk"), wk, this.ftp, null, stepPower);
    box.querySelectorAll("[data-act]").forEach((b) => b.onclick = () => this.coachAction(b.dataset.act, b.dataset));
    this.body.querySelectorAll(".cal-item").forEach((c) => c.classList.toggle("sel", c.dataset.id === this.selected));
  }

  // ================= ENTRENAMIENTOS =================
  renderWorkouts() {
    const mins = this._wkMin || 60;
    this.body.innerHTML = `
      <div class="seg ios-seg" role="tablist" aria-label="Duración">${[30, 45, 60, 75, 90, 120].map((m) => `<button data-min="${m}" class="${m === mins ? "active" : ""}">${m < 60 ? m + "′" : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}′` : m / 60 + " h"}</button>`).join("")}</div>
      <p class="caption">Con tu FTP de ${this.ftp} W. El rodillo marca la potencia por ti (modo ERG); en marcha puedes subir o bajar la intensidad un 5 %.</p>
      <div class="zones">${ZONES.map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>
      <div class="wk-grid">${Object.entries(WORKOUTS).map(([id, w]) => {
        const wk = buildWorkout(id, mins, this.ftp);
        return `<div class="card wk-card"><h4><i class="dot" style="background:${w.color}"></i>${w.name}</h4>
          <canvas class="wk-canvas" data-wk="${id}"></canvas>
          <p class="muted">${esc(w.desc)}</p>
          <span class="muted">${fmtDur(wk.duration)} · carga ${workoutTss(wk, this.ftp)} TSS</span>
          <button class="primary big" data-start="${id}">▶ Empezar</button></div>`;
      }).join("")}</div>`;
    this.body.querySelectorAll("[data-min]").forEach((b) => b.onclick = () => { this._wkMin = +b.dataset.min; this.renderWorkouts(); });
    this.body.querySelectorAll("[data-wk]").forEach((c) => drawWorkout(c, buildWorkout(c.dataset.wk, mins, this.ftp), this.ftp, null, stepPower));
    this.body.querySelectorAll("[data-start]").forEach((b) => b.onclick = () => { this.close(); this.app.startWorkout(b.dataset.start, mins, null); });
  }

  // ================= PROGRESO =================
  renderProgress() {
    const S = this.sessions;
    const t = totals(S);
    const fs = fitnessSeries(S, 90);
    const last = fs[fs.length - 1] || { ctl: 0, atl: 0, tsb: 0 };
    const st = formState(last.tsb);
    const kg = this.app.settings.riderKg;
    const tile = (l, v, u = "") => `<div class="stat"><span>${l}</span><b>${v}</b><small>${u}</small></div>`;
    const imps = S.flatMap((s) => (s.improvements || []).map((x) => ({ ...x, date: s.date }))).reverse().slice(0, 25);

    this.body.innerHTML = `
      <div class="stats">
        ${tile("Sesiones", t.rides)}${tile("Distancia", num(t.km, 0), "km")}${tile("Tiempo", num(t.hours, 1), "horas")}
        ${tile("Desnivel", num(t.ascent, 0), "m")}${tile("FTP", this.ftp, `${num(this.ftp / kg, 2)} W/kg`)}
        ${tile("Estado", `<i class="dot" style="background:${st.icon}"></i>${st.label}`, `forma ${Math.round(last.ctl)} · fatiga ${Math.round(last.atl)}`)}
        ${tile("Racha", t.streak, `días (mejor: ${t.bestStreak})`)}
      </div>
      ${S.length ? "" : `<div class="card">Todavía no hay sesiones. Cuando termines una, aquí verás tu evolución, tus récords y tus mejoras.</div>`}
      <div class="charts">
        <div class="card"><h4>Horas por semana</h4><div id="chWeek"></div></div>
        <div class="card"><h4>Forma, fatiga y frescura (90 días)</h4><div id="chFit"></div>
          <p class="muted">Forma = carga media de 6 semanas. Fatiga = de 1 semana. Frescura = forma − fatiga: si baja mucho de −25, toca descansar.</p></div>
        <div class="card"><h4>Curva de potencia</h4><div id="chCurve"></div></div>
        <div class="card"><h4>Evolución del FTP</h4><div id="chFtp"></div></div>
      </div>
      <h3>Mejoras conseguidas</h3>
      <div class="card">${imps.length ? `<ul class="imps">${imps.map((i) => `<li><span class="muted">${new Date(i.date).toLocaleDateString("es-ES")}</span> ${esc(i.text)}</li>`).join("")}</ul>` : `<span class="muted">Aquí aparecerán tus récords: potencia, distancia, desnivel y mejores tiempos en rutas repetidas.</span>`}</div>
      <h3>Historial</h3>
      ${S.length ? `<div class="glist hist-list">${[...S].reverse().map((s) => `<div class="grow static"><span class="gt"><b>${esc(s.workoutId ? WORKOUTS[s.workoutId]?.name : s.route)}${s.rampResult ? ` · FTP ${s.rampResult} W` : ""}</b>
        <small>${new Date(s.date).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })} · ${fmtDur(s.durationS)} · ${num(s.distM / 1000, 1)} km · +${s.ascentM} m · ${s.avgPower} W · ${s.tss} TSS</small>
        <span class="hist-act">${s.strava ? `<a class="small" href="${esc(s.strava)}" target="_blank" rel="noopener">Ver en Strava</a>` : `<button class="small hidden" data-strava="${s.id}">Enviar a Strava</button>`}<button class="ghost small" data-del="${s.id}">Borrar</button></span></span></div>`).join("")}</div>` : ""}
      <div class="card tablewrap hist-table"><table class="tbl"><thead><tr><th>Fecha</th><th>Sesión</th><th>Tiempo</th><th>km</th><th>+m</th><th>W med.</th><th>NP</th><th>TSS</th><th></th></tr></thead><tbody>
        ${[...S].reverse().map((s) => `<tr><td>${new Date(s.date).toLocaleDateString("es-ES")}</td><td>${esc(s.workoutId ? WORKOUTS[s.workoutId]?.name : s.route)}${s.rampResult ? ` · <b>FTP ${s.rampResult} W</b>` : ""}</td>
          <td>${fmtDur(s.durationS)}</td><td>${num(s.distM / 1000, 1)}</td><td>${s.ascentM}</td><td>${s.avgPower}</td><td>${s.np}</td><td>${s.tss}</td>
          <td class="nowrap">${s.strava ? `<a class="small" href="${esc(s.strava)}" target="_blank" rel="noopener">En Strava</a>` : `<button class="small hidden" data-strava="${s.id}" title="Enviar a Strava">Strava</button>`}
            <button class="ghost small" data-del="${s.id}" title="Borrar sesión">Borrar</button></td></tr>`).join("")}
      </tbody></table></div>
      <div class="row"><button id="pExport">Copia de seguridad</button><label class="file">Restaurar copia<input type="file" id="pImport" accept=".json"></label>
      <span class="muted">${this.store.server ? "Tus datos se guardan en la carpeta data/ del PC." : "Sin servidor: los datos solo están en este navegador."}</span></div>`;

    if (S.length) {
      const wk = weekly(S, 12);
      barChart(this.body.querySelector("#chWeek"), {
        labels: wk.map((w) => `${w.start.getDate()}/${w.start.getMonth() + 1}`),
        tipLabels: wk.map((w) => `Semana del ${w.start.toLocaleDateString("es-ES")} · ${w.rides} sesiones, ${num(w.km, 0)} km`),
        values: wk.map((w) => Math.round(w.hours * 10) / 10), fmt: (v) => `${num(v, 1)} h`,
      });
      const lbl = fs.map((d) => { const x = parseDay(d.day); return `${x.getDate()}/${x.getMonth() + 1}`; });
      lineChart(this.body.querySelector("#chFit"), {
        labels: lbl, tipLabels: fs.map((d) => parseDay(d.day).toLocaleDateString("es-ES")),
        series: [
          { name: "Forma", values: fs.map((d) => Math.round(d.ctl)) },
          { name: "Fatiga", values: fs.map((d) => Math.round(d.atl)) },
          { name: "Frescura", values: fs.map((d) => Math.round(d.tsb)) },
        ],
      });
      const r = records(S);
      const since = addDays(new Date(), -30).toISOString();
      const r30 = records(S.filter((s) => s.date >= since));
      lineChart(this.body.querySelector("#chCurve"), {
        labels: BEST_DURATIONS.map((d) => DURATION_NAMES[d]),
        series: [
          { name: "Mejor de siempre", values: BEST_DURATIONS.map((d) => r.best[d] || null), dots: true },
          { name: "Últimos 30 días", values: BEST_DURATIONS.map((d) => r30.best[d] || null), dots: true },
        ],
        unit: "W", zero: false,
      });
      const ftpPts = S.filter((s) => s.ftp);
      lineChart(this.body.querySelector("#chFtp"), {
        labels: ftpPts.map((s) => new Date(s.date).toLocaleDateString("es-ES", { day: "numeric", month: "numeric" })),
        tipLabels: ftpPts.map((s) => new Date(s.date).toLocaleDateString("es-ES")),
        series: [{ name: "FTP", values: ftpPts.map((s) => s.rampResult || s.ftp), dots: true }],
        unit: "W", zero: false,
      });
    }
    // botón Strava solo en las sesiones con grabación guardada
    trackIds().then((ids) => this.body.querySelectorAll("[data-strava]").forEach((b) => {
      if (!ids.has(b.dataset.strava)) return;
      b.classList.remove("hidden");
      b.onclick = () => this.app.sendSessionToStrava(b.dataset.strava, b);
    }));
    this.body.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
      if (!confirm("¿Borrar esta sesión del historial? No se puede deshacer.")) return;
      this.store.set("sessions", this.sessions.filter((s) => s.id !== b.dataset.del));
      this.renderProgress();
    });
    this.body.querySelector("#pExport").onclick = () => this.store.exportAll();
    this.body.querySelector("#pImport").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f || !confirm("Esto sustituye todos tus datos por los de la copia. ¿Seguir?")) return;
      try { await this.store.importAll(await f.text()); this.app.toast("Copia restaurada"); this.app.applyRewards(); this.renderProgress(); }
      catch (err) { this.app.toast("Copia no válida: " + err.message); }
    };
  }

  // ================= MEDALLAS =================
  renderBadges() {
    const g = this.game;
    const li = levelInfo(g.xp || 0);
    const ctx = { t: totals(this.sessions), all: this.sessions, game: g, profile: { ...this.profile, weight: this.app.settings.riderKg } };
    const cats = [...new Set(BADGES.map((b) => b.cat))];
    const got = BADGES.filter((b) => g.badges?.[b.id]).length;
    const reward = (kind, list, cur) => Object.entries(list).map(([id, it]) => {
      const ok = isUnlocked(it, g);
      const sw = kind === "jersey" ? jerseySwatch(it) : `background:${it.color}`;
      return `<button class="reward ${cur === id ? "sel" : ""} ${ok ? "" : "locked"}" data-${kind}="${id}" ${ok ? "" : "disabled"} title="${esc(it.name)}${ok ? "" : " · " + esc(needText(it))}">
        <span class="sw" style="${sw}"></span><small>${esc(it.name)}</small>${ok ? "" : `<em>${esc(needText(it))}</em>`}</button>`;
    }).join("");

    this.body.innerHTML = `
      <div class="level card">
        <div class="lvl-n">${li.level}</div>
        <div style="flex:1"><b>Nivel ${li.level} · ${li.title}</b>
          <div class="bar"><div style="width:${Math.round(li.progress * 100)}%"></div></div>
          <span class="muted">${num(g.xp || 0)} XP · faltan ${num(li.toNext)} XP para el nivel ${li.level + 1} · ${got}/${BADGES.length} medallas</span></div>
      </div>
      <p class="muted">Ganas XP con cada minuto, cada 10 m de desnivel, la carga de la sesión, los récords y las medallas. Los niveles y medallas desbloquean maillots y cuadros para tu ciclista.</p>
      <h3>Maillot</h3><div class="rewards">${reward("jersey", JERSEYS, g.jersey)}</div>
      <h3>Cuadro</h3><div class="rewards">${reward("frame", FRAMES, g.frame)}</div>
      ${cats.map((c) => `<h3>${c}</h3><div class="badges">${BADGES.filter((b) => b.cat === c).map((b) => {
        const when = g.badges?.[b.id];
        let p = 0; try { p = Math.min(1, b.progress(ctx)); } catch { /* */ }
        return `<div class="badge ${when ? "got" : ""}"><span class="b-i">${b.icon}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small>
          ${when ? `<em>${new Date(when).toLocaleDateString("es-ES")} · +${b.xp} XP</em>` : `<div class="bar"><div style="width:${Math.round(p * 100)}%"></div></div><em>${Math.round(p * 100)} % · +${b.xp} XP</em>`}</div>`;
      }).join("")}</div>`).join("")}
      <p class="muted">XP para cada nivel: ${[2, 3, 5, 10, 15, 20].map((n) => `nivel ${n} = ${num(xpForLevel(n))}`).join(" · ")}</p>`;

    this.body.querySelectorAll("[data-jersey]").forEach((b) => b.onclick = () => { g.jersey = b.dataset.jersey; this.store.save("game"); this.app.applyRewards(); this.renderBadges(); });
    this.body.querySelectorAll("[data-frame]").forEach((b) => b.onclick = () => { g.frame = b.dataset.frame; this.store.save("game"); this.app.applyRewards(); this.renderBadges(); });
  }

  // ================= DISEÑADOR =================
  renderDesigner() {
    const s = this.spec;
    const lib = this.store.get("routes");
    this.body.innerHTML = `
      <div class="dgrid">
        <div class="dcol">
          <h3>Plantillas</h3>
          <div class="chips">${TEMPLATES.map((t, i) => `<button class="chip" data-tpl="${i}">${esc(t.label)}</button>`).join("")}</div>
          <h3>Tu ruta</h3>
          <div class="card">
            <label>Nombre (opcional)<input type="text" id="dName" value="${esc(s.name)}" placeholder="Se pone solo"></label>
            <label>Duración por</label>
            <div class="seg ios-seg"><button data-mode="distance" class="${s.mode === "distance" ? "active" : ""}">Distancia</button><button data-mode="time" class="${s.mode === "time" ? "active" : ""}">Tiempo</button></div>
            ${s.mode === "distance"
              ? `<label>Distancia: <b id="dKmV">${s.km}</b> km<input type="range" id="dKm" min="3" max="200" step="1" value="${s.km}"></label>`
              : `<label>Tiempo: <b id="dMinV">${s.minutes}</b> min <span class="muted">(rodando al 75 % de tu FTP)</span><input type="range" id="dMin" min="10" max="300" step="5" value="${s.minutes}"></label>`}
            <label>Tipo de recorrido<select id="dProf">${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}" ${s.profile === k ? "selected" : ""}>${p.name} — ${p.desc}</option>`).join("")}</select></label>
            <label>Desnivel positivo: <b id="dAscV">${s.ascent}</b> m <button class="ghost small" id="dSuggest" title="Desnivel típico para este tipo y longitud">sugerir</button>
              <input type="range" id="dAsc" min="0" max="5000" step="10" value="${s.ascent}"></label>
            ${["puerto", "puertos", "final"].includes(s.profile) ? `<label>Pendiente media de las subidas: <b id="dCgV">${s.climbGrade}</b> %<input type="range" id="dCg" min="3" max="12" step="0.5" value="${s.climbGrade}"></label>` : ""}
            <label>Pendiente máxima: <b id="dMgV">${s.maxGrade}</b> %<input type="range" id="dMg" min="4" max="25" step="1" value="${s.maxGrade}"></label>
            <label class="check"><input type="checkbox" id="dLoop" ${s.loop ? "checked" : ""} ${s.profile === "final" ? "disabled" : ""}> Circuito (acaba donde empieza)</label>
            <div class="row"><button id="dSeed">Otra variante</button></div>
          </div>
        </div>
        <div class="dcol wide">
          <h3>Vista previa</h3>
          <div class="card">
            <div class="prev"><canvas id="dProfile"></canvas><svg id="dMap"></svg></div>
            <div id="dStats" class="stats small"></div>
            <div id="dClimbs" class="muted"></div>
            <div class="row"><button class="primary" id="dRide">Rodar ahora</button><button id="dSave">Guardar en mis rutas</button><button id="dGpx">Descargar GPX</button></div>
          </div>
          <h3>Mis rutas</h3>
          <div class="card">${lib.length ? `<ul class="list">${lib.map((r) => `<li><div class="row" style="margin:0"><span style="flex:1">${esc(r.name)}<small>${num(r.km, 1)} km · +${r.ascent} m · ${PROFILES[r.spec.profile]?.name || ""}</small></span>
            <button data-ride="${r.id}" class="primary small">Rodar</button><button data-edit="${r.id}" class="small">Editar</button><button data-rdel="${r.id}" class="ghost small">🗑</button></div></li>`).join("")}</ul>` : `<span class="muted">Guarda aquí las rutas que te gusten para repetirlas y mejorar tu tiempo.</span>`}</div>
        </div>
      </div>`;

    const regen = () => { clearTimeout(this._dT); this._dT = setTimeout(() => this.previewRoute(), 150); };
    const bindRange = (id, key, lbl) => {
      const e = this.body.querySelector(id);
      if (!e) return;
      e.oninput = () => { s[key] = +e.value; this.body.querySelector(lbl).textContent = e.value; regen(); };
    };
    bindRange("#dKm", "km", "#dKmV"); bindRange("#dMin", "minutes", "#dMinV"); bindRange("#dAsc", "ascent", "#dAscV");
    bindRange("#dCg", "climbGrade", "#dCgV"); bindRange("#dMg", "maxGrade", "#dMgV");
    this.body.querySelector("#dName").oninput = (e) => { s.name = e.target.value; regen(); };
    this.body.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => { s.mode = b.dataset.mode; this.renderDesigner(); });
    this.body.querySelector("#dProf").onchange = (e) => { s.profile = e.target.value; if (s.profile === "final") s.loop = false; this.suggestAscent(); this.renderDesigner(); };
    this.body.querySelector("#dSuggest").onclick = () => { this.suggestAscent(); this.renderDesigner(); };
    this.body.querySelector("#dLoop").onchange = (e) => { s.loop = e.target.checked; regen(); };
    this.body.querySelector("#dSeed").onclick = () => { s.seed = Math.floor(Math.random() * 1e6); this.previewRoute(); };
    this.body.querySelectorAll("[data-tpl]").forEach((b) => b.onclick = () => {
      Object.assign(s, DEFAULT_SPEC, TEMPLATES[+b.dataset.tpl].spec, { seed: Math.floor(Math.random() * 1e6), name: "" });
      if (s.profile === "final") s.loop = false;
      this.renderDesigner();
    });
    this.body.querySelector("#dRide").onclick = () => { if (this.route) { this.close(); this.app.rideRoute(this.route, null); } };
    this.body.querySelector("#dSave").onclick = () => this.saveRoute();
    this.body.querySelector("#dGpx").onclick = () => {
      if (!this.route) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([routeToGpx(this.route)], { type: "application/gpx+xml" }));
      a.download = `${this.route.name.replace(/[^\w\- áéíóúñ]/gi, "").slice(0, 60) || "ruta"}.gpx`;
      a.click();
    };
    const find = (id) => lib.find((r) => r.id === id);
    this.body.querySelectorAll("[data-ride]").forEach((b) => b.onclick = () => {
      const r = find(b.dataset.ride);
      this.close();
      this.app.rideRoute(generateRoute(r.spec, this.app.physics, this.ftp), null);
    });
    this.body.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => { this.spec = { ...find(b.dataset.edit).spec }; this.renderDesigner(); });
    this.body.querySelectorAll("[data-rdel]").forEach((b) => b.onclick = () => {
      if (!confirm("¿Borrar esta ruta de tu lista?")) return;
      this.store.set("routes", lib.filter((r) => r.id !== b.dataset.rdel));
      this.renderDesigner();
    });
    this.previewRoute();
  }

  suggestAscent() {
    const s = this.spec;
    const km = s.mode === "distance" ? s.km : (s.minutes / 60) * 27;
    s.ascent = Math.round((km * PROFILES[s.profile].ascentPerKm) / 10) * 10;
  }

  previewRoute() {
    let route;
    try { route = generateRoute(this.spec, this.app.physics, this.ftp); }
    catch (e) { this.body.querySelector("#dStats").textContent = "No se pudo generar: " + e.message; return; }
    this.route = route;
    const cv = this.body.querySelector("#dProfile");
    if (!cv) return;
    const pr = new Profile(cv);
    pr.setRoute(route);
    pr.draw(-1);
    // planta
    const svg = this.body.querySelector("#dMap");
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (let i = 0; i < route.n; i++) { minx = Math.min(minx, route.x[i]); maxx = Math.max(maxx, route.x[i]); miny = Math.min(miny, route.y[i]); maxy = Math.max(maxy, route.y[i]); }
    const span = Math.max(maxx - minx, maxy - miny) || 1, pad = span * 0.06;
    let d = "";
    const every = Math.max(1, Math.round(route.n / 600));
    for (let i = 0; i < route.n; i += every) d += `${d ? "L" : "M"}${(route.x[i] - minx).toFixed(0)},${(maxy - route.y[i]).toFixed(0)}`;
    svg.setAttribute("viewBox", `${-pad} ${-pad} ${span + 2 * pad} ${span + 2 * pad}`);
    svg.innerHTML = `<path d="${d}" fill="none" stroke="#ff5722" stroke-width="${span / 90}" stroke-linejoin="round"/>
      <circle cx="${route.x[0] - minx}" cy="${maxy - route.y[0]}" r="${span / 45}" fill="#338ced"/>
      <circle cx="${route.x[route.n - 1] - minx}" cy="${maxy - route.y[route.n - 1]}" r="${span / 60}" fill="#fff"/>`;
    let mg = 0;
    for (const g of route.grade) mg = Math.max(mg, g);
    const t = estimateTime(route, this.app.physics, this.ftp * 0.75);
    const tile = (l, v) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`;
    this.body.querySelector("#dStats").innerHTML =
      tile("Distancia", `${num(route.total / 1000, 1)} km`) + tile("Desnivel", `+${Math.round(route.ascent)} m`) +
      tile("Pend. máx.", `${num(mg * 100, 1)} %`) + tile("Tiempo estimado", fmtDur(t)) +
      tile("Altitud", `${Math.round(route.minEle)}–${Math.round(route.maxEle)} m`);
    const climbs = route._findClimbs();
    this.body.querySelector("#dClimbs").innerHTML = climbs.length
      ? "Subidas: " + climbs.map((c, i) => `<b>${i + 1}</b> km ${num(c.start / 1000, 1)}: ${num(c.length / 1000, 1)} km al ${num(c.avg * 100, 1)} %`).join(" · ")
      : "Sin subidas largas.";
  }

  saveRoute() {
    if (!this.route) return;
    const r = this.route;
    // se guarda como distancia fija para que siempre salga idéntica aunque cambie tu FTP
    const spec = { ...this.spec, mode: "distance", km: Math.round(r.total / 100) / 10, name: r.name };
    const lib = this.store.get("routes");
    lib.unshift({ id: `r${Date.now()}`, name: r.name, km: r.total / 1000, ascent: Math.round(r.ascent), spec, created: new Date().toISOString() });
    this.store.set("routes", lib);
    this.app.toast("Ruta guardada");
    this.renderDesigner();
  }
}

export function jerseySwatch(it) {
  if (it.pattern === "dots") return `background:radial-gradient(circle, ${it.accent} 28%, transparent 30%) 0 0/10px 10px, ${it.base}`;
  if (it.pattern === "stripes") return `background:repeating-linear-gradient(0deg, ${it.base} 0 6px, ${it.accent} 6px 9px)`;
  if (it.pattern === "rainbow") return "background:linear-gradient(#fff 0 30%, #1565c0 30% 40%, #e53935 40% 50%, #111 50% 60%, #fdd835 60% 70%, #43a047 70% 80%, #fff 80%)";
  return `background:${it.base}`;
}
