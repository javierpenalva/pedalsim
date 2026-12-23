// Pantalla de pedaleo por páginas (Rodar · Entreno · Ruta · Subida · Esfuerzo), al estilo de un ciclocomputador.
// En el móvil se pasan deslizando el dedo; en pantallas anchas, Rodar ocupa la izquierda y el resto va en una columna.

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const f1 = (x) => x.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f0 = (x) => Math.round(x).toLocaleString("es-ES");
const km = (m) => f1(Math.max(0, m) / 1000);
export const hms = (s) => {
  if (!Number.isFinite(s)) return "--";
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + ":" + String(ss).padStart(2, "0");
};

/** Color de pendiente (en tanto por uno). Bajadas y llano en gris. */
export function gcol(g) {
  const p = g * 100;
  if (p < 1) return "#7a8591";
  if (p < 3) return "#3fb950";
  if (p < 6) return "#d9c22e";
  if (p < 9) return "#f0883e";
  if (p < 12) return "#e5484d";
  return "#b0417a";
}

/** Zonas de potencia (Coggan, Z7 unida a Z6) */
const ZONES = [
  { z: "Z1", name: "Recuperación", max: 0.55, c: "#7d8590" },
  { z: "Z2", name: "Resistencia", max: 0.75, c: "#3b82f6" },
  { z: "Z3", name: "Tempo", max: 0.9, c: "#22c55e" },
  { z: "Z4", name: "Umbral", max: 1.05, c: "#eab308" },
  { z: "Z5", name: "VO2máx", max: 1.2, c: "#f97316" },
  { z: "Z6", name: "Anaeróbico", max: Infinity, c: "#ef4444" },
];
const zoneOf = (p, ftp) => ZONES.findIndex((z) => p / ftp < z.max);

function el(svg, tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  svg.appendChild(n);
  return n;
}
const W = (svg) => svg.clientWidth || svg.parentElement.clientWidth || 340;

export class RideUI {
  constructor({ physics, getFtp, getWeight, onPage }) {
    this.physics = physics;
    this.getFtp = getFtp;
    this.getWeight = getWeight;
    this.onPage = onPage;
    this.pager = $("pager");
    this.page = 0;
    this.resetStats();
    this.wide = matchMedia("(min-width: 1000px)");
    this.wide.addEventListener("change", () => { this._layout(); this.redraw(); });
    this.pager.addEventListener("scroll", () => this._onScroll(), { passive: true });
    window.addEventListener("resize", () => this.redraw());
    this._layout();
  }

  // ---------- páginas ----------
  get pages() { return [...this.pager.querySelectorAll(".pg")].filter((p) => !p.classList.contains("hidden")); }
  get isWide() { return this.wide.matches; }
  /** ¿Se ve la vista 3D? (para no gastar batería dibujándola cuando estás en otra página) */
  get sceneVisible() { return this.isWide || this.page === 0; }

  _layout() {
    const dots = $("dots");
    dots.innerHTML = this.pages.map((p, i) => `<button aria-label="${p.dataset.title}" data-i="${i}"${i === this.page ? ' class="on"' : ""}></button>`).join("");
    dots.querySelectorAll("button").forEach((b) => (b.onclick = () => this.goTo(+b.dataset.i)));
    this._title();
  }
  _title() {
    const p = this.pages[this.page];
    $("pgTitle").textContent = this.isWide ? (this.route?.name || "PedalSim") : p?.dataset.title || "";
    document.body.dataset.page = p?.classList[1] || "";
  }
  goTo(i) {
    const p = this.pages[i];
    if (!p || this.isWide) return;
    this.pager.scrollTo({ left: p.offsetLeft, behavior: "smooth" });
  }
  _onScroll() {
    if (this.isWide) return;
    const i = Math.round(this.pager.scrollLeft / (this.pager.clientWidth || 1));
    if (i === this.page) return;
    this.page = i;
    $("dots").querySelectorAll("button").forEach((b, k) => b.classList.toggle("on", k === i));
    this._title();
    this.onPage?.(i);
    clearTimeout(this._rt);
    this._rt = setTimeout(() => this.redraw(), 120);
  }
  /** Muestra u oculta la página de entrenamiento */
  setWorkout(on) {
    const pg = this.pager.querySelector(".pg-wk");
    if (pg.classList.contains("hidden") !== on) return;
    const cur = this.pages[this.page];
    pg.classList.toggle("hidden", !on);
    this._layout();
    // si empieza un entrenamiento, se va a su página; si acaba, se queda donde estaba
    const idx = on ? this.pages.indexOf(pg) : Math.max(0, this.pages.indexOf(cur));
    requestAnimationFrame(() => { if (!this.isWide) this.pager.scrollTo({ left: this.pages[idx]?.offsetLeft || 0 }); });
  }

  // ---------- ruta ----------
  setRoute(route) {
    this.route = route;
    route.nextClimb(0);
    this.climbs = route._climbs || [];
    // desnivel positivo acumulado (para «por subir»)
    const up = new Float64Array(route.n);
    for (let i = 1; i < route.n; i++) up[i] = up[i - 1] + Math.max(0, route.ele[i] - route.ele[i - 1]);
    this.upCum = up;
    $("rtName").textContent = route.name;
    $("rtTotal").textContent = f1(route.total / 1000);
    this._climbKey = null;
    this._title();
    this.redraw();
  }
  _upAt(d) { const r = this.route; return this.upCum[Math.min(r.n - 1, Math.max(0, Math.round(d / r.step)))]; }

  /** Tiempo estimado para ir de d0 a d1 a una potencia constante */
  _eta(d0, d1, power) {
    const r = this.route;
    if (d1 <= d0) return 0;
    const P = Math.max(80, power);
    const step = Math.max(100, (d1 - d0) / 300);
    let t = 0;
    for (let d = d0; d < d1; d += step) {
      const len = Math.min(step, d1 - d);
      const v = Math.min(16.7, Math.max(1.2, this.physics.steadySpeed(P, r.avgGrade(d, d + len))));
      t += len / v;
    }
    return t;
  }

  // ---------- estadísticas de esfuerzo ----------
  resetStats() {
    this.sec = [];         // potencia media de cada segundo
    this._acc = 0; this._accT = 0;
    this.np4 = 0; this.npN = 0;
    this.tiz = ZONES.map(() => 0);
    this._lastElapsed = 0;
  }
  /** Se llama en cada paso de la simulación mientras ruedas */
  tick(h, power) {
    this._acc += power * h; this._accT += h;
    this.tiz[Math.max(0, zoneOf(power, this.getFtp()))] += h;
    if (this._accT >= 1) {
      this.sec.push(this._acc / this._accT);
      this._acc = 0; this._accT = 0;
      if (this.sec.length > 3600 * 6) this.sec.splice(0, 3600);
      if (this.sec.length >= 30) {
        const last = this.sec.slice(-30);
        this.np4 += (last.reduce((a, b) => a + b, 0) / 30) ** 4; this.npN++;
      }
    }
  }
  get p3() { const s = this.sec.slice(-3); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0; }
  get np() { return this.npN ? (this.np4 / this.npN) ** 0.25 : 0; }

  // ---------- actualización de datos (unas 4 veces por segundo) ----------
  update(sim, { stale = false } = {}) {
    if (sim.elapsed < this._lastElapsed - 1) this.resetStats();
    this._lastElapsed = sim.elapsed;
    const r = this.route;
    const d = sim.dist;
    const inp = sim.input;
    const pw = stale ? null : inp.power;
    const ftp = this.getFtp();
    const g = sim.grade;
    const v = sim.v;

    $("tbTime").textContent = hms(sim.elapsed);
    document.body.classList.toggle("riding", sim.running);
    document.body.classList.toggle("nohr", !inp.hr);

    // franja común
    const core = `<div><span class="lbl">Watts</span><b class="num">${pw == null ? "--" : f0(pw)}</b></div>
      <div><span class="lbl">rpm</span><b class="num">${stale ? "--" : f0(inp.cadence)}</b></div>
      <div><span class="lbl">km/h</span><b class="num">${f1(v * 3.6)}</b></div>
      <div><span class="lbl">Pend.</span><b class="num" style="color:${gcol(g)}">${f1(g * 100)}<span class="unit">%</span></b></div>`;
    document.querySelectorAll("[data-core]").forEach((c) => (c.innerHTML = core));

    // Rodar
    const zi = pw == null ? 0 : Math.max(0, zoneOf(pw, ftp));
    $("rPw").textContent = pw == null ? "--" : f0(pw);
    $("rCad").textContent = stale ? "--" : f0(inp.cadence);
    $("rSpd").textContent = f1(v * 3.6);
    $("rZone").style.background = ZONES[zi].c;
    const gp = $("rGrade");
    gp.textContent = `Pendiente ${f1(g * 100)} %`;
    gp.style.background = gcol(g);
    const gp2 = $("rGrade2");
    if (gp2) { gp2.textContent = `${f1(g * 100)} %`; gp2.style.background = gcol(g); }
    $("rHr").textContent = inp.hr ? f0(inp.hr) : "--";
    if (!r) return;
    $("rLeft").textContent = km(r.total - d);

    const climbIdx = this.climbs.findIndex((c) => c.start + c.length > d);
    const c = this.climbs[climbIdx];
    const inClimb = c && c.start <= d;
    const avgP = sim.avgPower || pw || 150;
    if (inClimb) {
      this._card("Cima en", km(c.start + c.length - d), "km", "Por subir", f0(r.eleAt(c.start + c.length) - r.eleAt(d)), "m");
    } else if (c && c.start - d < 5000) {
      this._card("Subida en", km(c.start - d), "km", `${f1(c.length / 1000)} km al`, f1(c.avg * 100), "%");
    } else {
      this._card("Meta en", km(r.total - d), "km", "Por subir", f0(this._upAt(r.total) - this._upAt(d)), "m");
    }

    // Ruta
    $("rtLeft").textContent = km(r.total - d);
    const pct = Math.min(100, (d / r.total) * 100);
    $("rtPct").textContent = `${Math.floor(pct)} %`;
    $("rtBar").style.width = `${pct}%`;
    $("rtDone").textContent = km(d);
    $("rtUp").textContent = f0(sim.stats.ascent);
    $("rtUpLeft").textContent = f0(this._upAt(r.total) - this._upAt(d));
    $("rtAvg").textContent = f1(sim.elapsed > 5 ? d / sim.elapsed * 3.6 : 0);
    $("rtAlt").textContent = f0(r.eleAt(d));
    const now = performance.now();
    if (!this._etaT || now - this._etaT > 2000) {
      this._etaT = now;
      this._etaTotal = this._eta(d, r.total, avgP);
      this._etaTop = c ? this._eta(d, c.start + c.length, avgP) : NaN;
    }
    $("rtEta").textContent = hms(this._etaTotal);
    this._next(d, climbIdx, inClimb);

    // Subida
    $("clNone").classList.toggle("hidden", !!c);
    $("clBox").classList.toggle("hidden", !c);
    if (c) {
      const top = c.start + c.length;
      const gainTot = r.eleAt(top) - r.eleAt(c.start);
      $("clName").textContent = `Subida ${climbIdx + 1} de ${this.climbs.length}`;
      $("clInfo").textContent = `${f1(c.length / 1000)} km · ${f1(c.avg * 100)} % · ${f0(gainTot)} m`;
      const from = inClimb ? d : c.start;
      $("clL1").textContent = inClimb ? "A la cima" : "Empieza en";
      $("clV1").textContent = km(inClimb ? top - d : c.start - d);
      $("clL2").textContent = "Por subir";
      $("clV2").textContent = f0(r.eleAt(top) - r.eleAt(from));
      const cp = inClimb ? ((d - c.start) / c.length) * 100 : 0;
      $("clBar").style.width = `${cp}%`;
      $("clDone").textContent = inClimb ? `${km(d - c.start)} km hechos` : "Aún no has empezado";
      $("clPct").textContent = `${Math.floor(cp)} %`;
      $("clNow").textContent = `${f1(g * 100)} %`;
      $("clNow").style.color = gcol(g);
      $("clAvg").textContent = `${f1(r.avgGrade(from, top) * 100)} %`;
      const segs = this._segs(c).filter((s) => s.b > d);
      const hard = segs.reduce((m, s) => (s.g > m.g ? s : m), { g: -1 });
      $("clMax").textContent = hard.g >= 0 ? `${f1(hard.g * 100)} %` : "--";
      $("clTime").textContent = hms(this._etaTop);
      $("clVam").textContent = f0(inClimb ? Math.max(0, v * g * 3600) : 0);
      $("clTop").textContent = f0(r.eleAt(top));
      if (hard.g >= 0) {
        $("clHard").classList.remove("hidden");
        $("clHardG").textContent = `${f1(hard.g * 100)} %`;
        $("clHardG").style.background = gcol(hard.g);
        const inHard = hard.a <= d;
        $("clHardT").innerHTML = inHard
          ? `Estás en la rampa más dura<br><small>${km(hard.b - d)} km hasta que afloje</small>`
          : `Rampa más dura en <b>${km(hard.a - d)} km</b><br><small>${km(hard.b - hard.a)} km de largo</small>`;
      } else $("clHard").classList.add("hidden");
    }

    // Esfuerzo
    $("efPw").textContent = pw == null ? "--" : f0(pw);
    const Z = ZONES[zi];
    $("efZone").textContent = `${Z.z} · ${Z.name}`;
    $("efFtp").textContent = `${f0(((pw || 0) / ftp) * 100)} % de tu FTP · ${f0(ftp)} W`;
    $("ef3").textContent = f0(this.p3);
    $("efAvg").textContent = f0(sim.avgPower);
    $("efNp").textContent = this.npN ? f0(this.np) : "--";
    $("efWkg").textContent = f1((pw || 0) / this.getWeight());
    $("efHr").textContent = inp.hr ? f0(inp.hr) : "--";
    $("efCad").textContent = stale ? "--" : f0(inp.cadence);
    $("efKcal").textContent = f0(sim.stats.energyJ / 1000);
    const IF = this.np / ftp;
    $("efTss").textContent = f0((sim.elapsed * this.np * IF) / (ftp * 3600) * 100 || 0);

    // gráficas: posiciones cada vez, redibujado completo de vez en cuando
    this._drawZones(pw || 0, ftp);
    if (!this._drawT || now - this._drawT > 1000) { this._drawT = now; this._drawLive(sim); }
    this._mark(d);
  }

  _card(l1, v1, u1, l2, v2, u2) {
    $("rCardL1").textContent = l1; $("rCardV1").textContent = v1; $("rCardU1").textContent = u1;
    $("rCardL2").textContent = l2; $("rCardV2").textContent = v2; $("rCardU2").textContent = u2;
  }

  _next(d, ci, inClimb) {
    const r = this.route;
    const items = [];
    if (inClimb) {
      const c = this.climbs[ci];
      items.push(["top", "Cima", `${f0(r.eleAt(c.start + c.length))} m de altitud`, c.start + c.length - d]);
    }
    this.climbs.forEach((c, i) => {
      if (c.start <= d) return;
      const gain = r.eleAt(c.start + c.length) - r.eleAt(c.start);
      items.push(["up", `Subida ${i + 1} · ${f1(c.length / 1000)} km al ${f1(c.avg * 100)} %`, `+${f0(gain)} m`, c.start - d]);
    });
    items.push(["flag", "Meta", `llegada en ≈ ${hms(this._etaTotal)}`, r.total - d]);
    const IC = {
      top: '<path d="M3 19 9.5 8l4 6 2.5-4L21 19z"/>',
      up: '<path d="M4 17l7-7 3 3 6-6M20 12V7h-5"/>',
      flag: '<path d="M5 21V4M5 4h12l-2.5 4L17 12H5"/>',
    };
    const html = items.slice(0, 4).map(([ic, t, s, dd]) =>
      `<li><svg viewBox="0 0 24 24">${IC[ic]}</svg><div>${t}<small>${s}</small></div><b>${km(dd)} km</b></li>`).join("");
    if (html !== this._nextHtml) { $("rtNext").innerHTML = html; this._nextHtml = html; }
  }

  /** Tramos de una subida para el perfil por colores */
  _segs(c) {
    const r = this.route;
    const len = c.length <= 3000 ? 250 : c.length <= 12000 ? 500 : 1000;
    const out = [];
    for (let a = c.start; a < c.start + c.length - 1; a += len) {
      const b = Math.min(c.start + c.length, a + len);
      out.push({ a, b, g: r.avgGrade(a, b) });
    }
    return out;
  }

  // ---------- dibujo ----------
  redraw() {
    if (!this.route) return;
    this._drawRoute();
    this._climbKey = null;
    this._drawT = 0;
  }

  /** Perfil (relleno por pendiente) entre d0 y d1 con tramos dados; devuelve las escalas */
  _profile(svg, d0, d1, segs, { padTop = 14, padBot = 16, labels = false, axisKm = false, dim = true } = {}) {
    const r = this.route;
    svg.innerHTML = "";
    const w = W(svg), h = +svg.getAttribute("height");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const n = 160;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k <= n; k++) { const e = r.eleAt(d0 + ((d1 - d0) * k) / n); lo = Math.min(lo, e); hi = Math.max(hi, e); }
    if (hi - lo < 20) hi = lo + 20;
    const X = (x) => ((x - d0) / (d1 - d0)) * w;
    const Y = (e) => padTop + (1 - (e - lo) / (hi - lo)) * (h - padTop - padBot);
    const base = h - padBot;
    const area = (a, b) => {
      const pts = [`${X(a)},${base}`];
      const m = Math.max(2, Math.ceil(((b - a) / (d1 - d0)) * n));
      for (let k = 0; k <= m; k++) { const x = a + ((b - a) * k) / m; pts.push(`${X(x)},${Y(r.eleAt(x))}`); }
      pts.push(`${X(b)},${base}`);
      return pts.join(" ");
    };
    for (const s of segs) el(svg, "polygon", { points: area(s.a, s.b), fill: gcol(s.g) });
    // parte ya hecha en gris, recortada hasta la posición
    const id = "c" + Math.random().toString(36).slice(2, 8);
    const cp = el(el(svg, "defs", {}), "clipPath", { id });
    const rect = el(cp, "rect", { x: 0, y: 0, width: 0, height: h });
    if (dim) el(svg, "polygon", { points: area(d0, d1), fill: "var(--fill)", "clip-path": `url(#${id})` });
    el(svg, "line", { x1: 0, x2: w, y1: base + 0.5, y2: base + 0.5, stroke: "var(--line)" });
    if (labels) for (const s of segs) {
      const xm = (X(s.a) + X(s.b)) / 2;
      if (X(s.b) - X(s.a) < 22) continue;
      el(svg, "text", { x: xm, y: Math.min(Y(r.eleAt(s.a)), Y(r.eleAt(s.b))) - 6, class: "seg-lbl", "data-b": s.b }, f1(s.g * 100));
    }
    if (axisKm) {
      const span = (d1 - d0) / 1000, stepKm = span > 8 ? 2 : 1;
      for (let k = 0; k <= span + 1e-6; k += stepKm) el(svg, "text", { x: Math.min(X(d0 + k * 1000), w - 6), y: h - 2, class: "ax", "text-anchor": k === 0 ? "start" : "middle" }, k === 0 ? "0 km" : k);
    } else {
      el(svg, "text", { x: 0, y: h - 2, class: "ax" }, `${f0(lo)} m`);
      el(svg, "text", { x: w, y: h - 2, class: "ax", "text-anchor": "end" }, `${f0(hi)} m`);
    }
    const line = el(svg, "line", { x1: 0, x2: 0, y1: 0, y2: base, stroke: "var(--fg)", "stroke-width": 1.5 });
    const dot = el(svg, "circle", { cx: 0, cy: 0, r: 6, fill: "#ff5b1f", stroke: "var(--card)", "stroke-width": 2.5 });
    return { X, Y, rect, line, dot, d0, d1, svg };
  }

  _gradeSegs(d0, d1, n) {
    const r = this.route, out = [];
    for (let k = 0; k < n; k++) {
      const a = d0 + ((d1 - d0) * k) / n, b = d0 + ((d1 - d0) * (k + 1)) / n;
      out.push({ a, b, g: r.avgGrade(a, b) });
    }
    return out;
  }

  _drawRoute() {
    const r = this.route, svg = $("rtProfile");
    this.pRoute = this._profile(svg, 0, r.total, this._gradeSegs(0, r.total, 120), { padTop: 26 });
    const { X, Y } = this.pRoute;
    this.climbs.forEach((c, i) => {
      const y = Math.max(4, Y(Math.max(r.eleAt(c.start), r.eleAt(c.start + c.length))) - 9);
      el(svg, "path", { d: `M${X(c.start)},${y + 5}V${y}H${X(c.start + c.length)}V${y + 5}`, fill: "none", stroke: "#838d98", "stroke-width": 1 });
      el(svg, "text", { x: (X(c.start) + X(c.start + c.length)) / 2, y: y - 4, class: "seg-lbl" }, `S${i + 1}`);
    });
  }

  _drawLive(sim) {
    const r = this.route, d = sim.dist;
    // mini perfil de Rodar: de 200 m atrás a 1,8 km delante
    const a = Math.max(0, d - 200), b = Math.min(r.total, a + 2000);
    this.pMini = this._profile($("rMini"), a, b, this._gradeSegs(a, b, 40), { padTop: 4, padBot: 2, dim: true });
    $("rMini").querySelectorAll("text").forEach((t) => t.remove());
    // perfil de la subida (solo cuando cambia de subida o de tamaño)
    const c = this.climbs.find((x) => x.start + x.length > d);
    const key = c ? `${c.start}|${W($("clProfile"))}` : "none";
    if (c && key !== this._climbKey) {
      this._climbKey = key;
      this.pClimb = this._profile($("clProfile"), c.start, c.start + c.length, this._segs(c), { labels: true, axisKm: true, padTop: 22 });
    }
    if (!c) this.pClimb = null;
    // potencia de los últimos 10 minutos
    this._drawPower();
    this._drawTiz();
  }

  _mark(d) {
    for (const p of [this.pRoute, this.pMini, this.pClimb]) {
      if (!p) continue;
      const x = Math.max(0, Math.min(p.X(d), p.X(p.d1)));
      const y = p.Y(this.route.eleAt(Math.min(p.d1, Math.max(p.d0, d))));
      p.rect.setAttribute("width", x);
      p.line.setAttribute("x1", x); p.line.setAttribute("x2", x); p.line.setAttribute("y1", y);
      p.dot.setAttribute("cx", x); p.dot.setAttribute("cy", y);
      const vis = d >= p.d0 - 1 && d <= p.d1 + 1;
      p.line.style.display = p.dot.style.display = vis ? "" : "none";
      p.svg.querySelectorAll(".seg-lbl[data-b]").forEach((t) => t.classList.toggle("done", +t.dataset.b <= d));
    }
  }

  _drawZones(pw, ftp) {
    const svg = $("efZones"), w = W(svg);
    if (svg._w !== w) {
      svg._w = w; svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${w} 22`);
      const edges = [0, 0.55, 0.75, 0.9, 1.05, 1.2, 1.5];
      svg._rects = ZONES.map((z, i) => el(svg, "rect", { x: (edges[i] / 1.5) * w + (i ? 1 : 0), y: 9, width: ((edges[i + 1] - edges[i]) / 1.5) * w - 2, height: 8, rx: 2, fill: z.c }));
      svg._tri = el(svg, "path", { d: "M-6,0h12l-6,7z", fill: "var(--fg)" });
    }
    const zi = Math.max(0, zoneOf(pw, ftp));
    svg._rects.forEach((r, i) => r.setAttribute("opacity", i === zi ? 1 : 0.3));
    svg._tri.setAttribute("transform", `translate(${Math.min(1.5, pw / ftp) / 1.5 * w},0)`);
  }

  _drawPower() {
    const svg = $("efChart"), w = W(svg), h = 112, pb = 14, ftp = this.getFtp();
    svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const s = this.sec.slice(-600);
    const pts = [];
    for (let i = 0; i < s.length; i += 5) { const blk = s.slice(i, i + 5); pts.push(blk.reduce((a, b) => a + b, 0) / blk.length); }
    const top = Math.max(ftp * 1.3, ...pts, 50) * 1.05;
    const X = (i) => w - ((pts.length - 1 - i) / 119) * w;
    const Y = (v) => 6 + (1 - v / top) * (h - pb - 6);
    el(svg, "line", { x1: 0, x2: w, y1: Y(ftp), y2: Y(ftp), stroke: "#838d98", "stroke-dasharray": "3 4" });
    el(svg, "text", { x: 0, y: Y(ftp) - 5, class: "ax" }, `FTP ${f0(ftp)}`);
    if (pts.length > 1) {
      const line = pts.map((v, i) => `${X(i)},${Y(v)}`).join(" ");
      el(svg, "polygon", { points: `${X(0)},${h - pb} ${line} ${w},${h - pb}`, fill: "rgba(234,179,8,.14)" });
      el(svg, "polyline", { points: line, fill: "none", stroke: "#eab308", "stroke-width": 2, "stroke-linejoin": "round" });
    }
    el(svg, "line", { x1: 0, x2: w, y1: h - pb + 0.5, y2: h - pb + 0.5, stroke: "var(--line)" });
    el(svg, "text", { x: 0, y: h - 2, class: "ax" }, "−10 min");
    el(svg, "text", { x: w, y: h - 2, class: "ax", "text-anchor": "end" }, "ahora");
  }

  _drawTiz() {
    const svg = $("efTiz"), w = W(svg);
    svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${w} 118`);
    const max = Math.max(1, ...this.tiz);
    ZONES.forEach((z, i) => {
      const y = i * 19 + 4, s = this.tiz[i];
      el(svg, "text", { x: 0, y: y + 11, class: "zl" }, z.z);
      if (s >= 1) el(svg, "rect", { x: 30, y: y + 2, width: Math.max(4, (s / max) * (w - 90)), height: 11, rx: 3, fill: z.c });
      el(svg, "text", { x: w, y: y + 11, class: "ax", "text-anchor": "end" }, s >= 1 ? hms(s) : "—");
    });
  }
}
