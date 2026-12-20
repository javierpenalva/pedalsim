// Gráficas SVG ligeras con información al pasar el ratón.
// Colores de serie (tema oscuro, orden fijo): 1 azul, 2 naranja, 3 aguamarina.

export const SERIES = ["#338ced", "#e76624", "#00a888"];
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function tooltip(host) {
  let t = host.querySelector(".viz-tip");
  if (!t) {
    t = document.createElement("div");
    t.className = "viz-tip hidden";
    host.appendChild(t);
  }
  return {
    show(html, x, y) {
      t.innerHTML = html;
      t.classList.remove("hidden");
      const w = host.clientWidth;
      t.style.left = `${Math.min(Math.max(0, x + 12), w - t.offsetWidth - 4)}px`;
      t.style.top = `${Math.max(0, y - t.offsetHeight - 8)}px`;
    },
    hide() { t.classList.add("hidden"); },
  };
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function legend(host, series) {
  if (series.length < 2) return;
  const lg = document.createElement("div");
  lg.className = "viz-legend";
  lg.innerHTML = series.map((s, i) => `<span><i style="background:${s.color || SERIES[i]}"></i>${s.name}</span>`).join("");
  host.appendChild(lg);
}

/**
 * Líneas. opts: {labels: [texto eje x], series: [{name, values:[número|null], color?}],
 *                unit, height, fmt(v), zero: incluir el 0, tipLabels: textos largos del eje x}
 */
export function lineChart(host, opts) {
  host.innerHTML = "";
  host.classList.add("viz");
  legend(host, opts.series);
  const W = host.clientWidth || 600, H = opts.height || 200;
  const m = { l: 40, r: 12, t: 10, b: 24 };
  const svg = el("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
  const all = opts.series.flatMap((s) => s.values.filter((v) => v != null));
  let lo = Math.min(...all, opts.zero === false ? Infinity : 0), hi = Math.max(...all, 1);
  if (opts.zero === false && all.length) { const pad = Math.max(5, (hi - lo) * 0.15); lo = Math.max(0, Math.floor((lo - pad) / 10) * 10); hi = Math.ceil((hi + pad) / 10) * 10; }
  else { if (lo < 0) lo = -niceMax(-lo); hi = niceMax(Math.max(hi, 4)); }
  const n = opts.labels.length;
  const X = (i) => m.l + (n > 1 ? (i / (n - 1)) * (W - m.l - m.r) : (W - m.l - m.r) / 2);
  const Y = (v) => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
  // rejilla y ejes
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: v === 0 ? "viz-zero" : "viz-grid" }, svg);
    el("text", { x: m.l - 6, y: Y(v) + 4, class: "viz-axis", "text-anchor": "end" }, svg).textContent = Math.round(v);
  }
  const every = Math.ceil(n / 8);
  opts.labels.forEach((lb, i) => {
    if (i % every && !(i === n - 1 && (n - 1) % every > every / 2)) return;
    el("text", { x: X(i), y: H - 6, class: "viz-axis", "text-anchor": "middle" }, svg).textContent = lb;
  });
  // series
  opts.series.forEach((s, si) => {
    let d = "";
    s.values.forEach((v, i) => { if (v == null) return; d += `${d ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; });
    el("path", { d, fill: "none", stroke: s.color || SERIES[si], "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    if (s.dots) s.values.forEach((v, i) => v != null && el("circle", { cx: X(i), cy: Y(v), r: 4, fill: s.color || SERIES[si], stroke: "var(--viz-surface)", "stroke-width": 2 }, svg));
  });
  // cruz y ficha
  const tip = tooltip(host);
  const cross = el("line", { y1: m.t, y2: H - m.b, class: "viz-cross", visibility: "hidden" }, svg);
  const hit = el("rect", { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: "transparent" }, svg);
  const fmt = opts.fmt || ((v) => `${Math.round(v)}${opts.unit ? " " + opts.unit : ""}`);
  hit.addEventListener("mousemove", (e) => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - m.l) / (W - m.l - m.r)) * (n - 1))));
    cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
    const rows = opts.series.map((s, si) => s.values[i] == null ? "" :
      `<div><i style="background:${s.color || SERIES[si]}"></i>${s.name}: <b>${fmt(s.values[i])}</b></div>`).join("");
    tip.show(`<div class="viz-tip-h">${(opts.tipLabels || opts.labels)[i]}</div>${rows}`, X(i), e.clientY - r.top);
  });
  hit.addEventListener("mouseleave", () => { cross.setAttribute("visibility", "hidden"); tip.hide(); });
}

/** Barras de una serie. opts: {labels, values, unit, height, color, tipLabels, fmt} */
export function barChart(host, opts) {
  host.innerHTML = "";
  host.classList.add("viz");
  const W = host.clientWidth || 600, H = opts.height || 180;
  const m = { l: 40, r: 8, t: 10, b: 24 };
  const svg = el("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, host);
  const hi = niceMax(Math.max(...opts.values, 1));
  const n = opts.values.length;
  const slot = (W - m.l - m.r) / n;
  const bw = Math.max(4, Math.min(36, slot - 2));
  const Y = (v) => m.t + (1 - v / hi) * (H - m.t - m.b);
  for (let k = 0; k <= 4; k++) {
    const v = (hi * k) / 4;
    el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: k ? "viz-grid" : "viz-zero" }, svg);
    el("text", { x: m.l - 6, y: Y(v) + 4, class: "viz-axis", "text-anchor": "end" }, svg).textContent = Number.isInteger(v) ? v : v.toFixed(1);
  }
  const tip = tooltip(host);
  const fmt = opts.fmt || ((v) => `${Math.round(v)} ${opts.unit || ""}`);
  const every = Math.ceil(n / 12);
  opts.values.forEach((v, i) => {
    const x = m.l + i * slot + (slot - bw) / 2;
    const h = Math.max(0, Y(0) - Y(v));
    if (h > 0) {
      const r = Math.min(4, bw / 2, h);
      // barra con las esquinas de arriba redondeadas, apoyada en la base
      el("path", {
        d: `M${x},${Y(0)} V${Y(v) + r} Q${x},${Y(v)} ${x + r},${Y(v)} H${x + bw - r} Q${x + bw},${Y(v)} ${x + bw},${Y(v) + r} V${Y(0)} Z`,
        fill: opts.color || SERIES[0],
      }, svg);
    }
    if (i % every === 0 || i === n - 1) el("text", { x: x + bw / 2, y: H - 6, class: "viz-axis", "text-anchor": "middle" }, svg).textContent = opts.labels[i];
    const hit = el("rect", { x: m.l + i * slot, y: m.t, width: slot, height: H - m.t - m.b, fill: "transparent" }, svg);
    hit.addEventListener("mousemove", (e) => {
      const rr = svg.getBoundingClientRect();
      tip.show(`<div class="viz-tip-h">${(opts.tipLabels || opts.labels)[i]}</div><b>${fmt(v)}</b>`, x + bw / 2, e.clientY - rr.top);
    });
    hit.addEventListener("mouseleave", () => tip.hide());
  });
}

// colores de zona de entrenamiento (convención habitual en ciclismo)
export function zoneColor(frac) {
  if (frac < 0.56) return "#9e9e9e";
  if (frac < 0.76) return "#338ced";
  if (frac < 0.88) return "#00a888";
  if (frac < 0.95) return "#f2a600";
  if (frac < 1.06) return "#e76624";
  if (frac < 1.21) return "#eb6263";
  return "#b05cd6";
}
export const ZONES = [
  ["Z1 Recuperación", "#9e9e9e"], ["Z2 Resistencia", "#338ced"], ["Z3 Tempo", "#00a888"],
  ["Sweet Spot", "#f2a600"], ["Z4 Umbral", "#e76624"], ["Z5 VO2", "#eb6263"], ["Z6+ Anaeróbico", "#b05cd6"],
];

/** Dibuja la forma de un entrenamiento en un canvas. progress (0..1) marca por dónde vas */
export function drawWorkout(canvas, workout, ftp, progress = null, stepPower) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext("2d");
  g.scale(dpr, dpr);
  const total = workout.duration;
  let maxP = 0;
  for (const s of workout.steps) maxP = Math.max(maxP, stepPower(s, 0, ftp), stepPower(s, s.d, ftp));
  maxP = Math.max(maxP, ftp * 1.2);
  let t = 0;
  for (const s of workout.steps) {
    const x0 = (t / total) * w, x1 = ((t + s.d) / total) * w;
    const n = s.p0 != null ? 8 : 1;
    for (let k = 0; k < n; k++) {
      const a = x0 + ((x1 - x0) * k) / n, b = x0 + ((x1 - x0) * (k + 1)) / n;
      const p = stepPower(s, ((k + 0.5) / n) * s.d, ftp);
      const y = h - (p / maxP) * h;
      g.fillStyle = zoneColor(p / ftp);
      g.fillRect(a, y, Math.max(1, b - a - (k === n - 1 && x1 - x0 > 3 ? 1 : 0)), h - y);
    }
    t += s.d;
  }
  // línea del FTP
  g.strokeStyle = "rgba(255,255,255,0.35)"; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(0, h - (ftp / maxP) * h); g.lineTo(w, h - (ftp / maxP) * h); g.stroke();
  g.setLineDash([]);
  if (progress != null) {
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(0, 0, progress * w, h);
    g.fillStyle = "#fff"; g.fillRect(progress * w - 1, 0, 2, h);
  }
}
