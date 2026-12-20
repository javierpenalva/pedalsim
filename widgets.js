// Minimapa (Leaflet + OpenStreetMap), perfil de altura y grabación TCX.

// ---------- minimapa ----------
export class MiniMap {
  constructor(el) {
    this.el = el;
    this.ok = typeof window.L !== "undefined";
    if (!this.ok) { el.innerHTML = "<p class='muted pad'>Mapa no disponible (sin conexión a internet)</p>"; return; }
    this.map = L.map(el, { zoomControl: false, attributionControl: true }).setView([40.4, -3.7], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "© OpenStreetMap",
    }).addTo(this.map);
    this.follow = true;
    this.map.on("dragstart", () => { this.follow = false; });
  }

  setRoute(route) {
    if (!this.ok) return;
    // las rutas inventadas no están en ningún sitio real: sin mapa de fondo
    if (!this.tiles) this.map.eachLayer((l) => { if (l instanceof L.TileLayer) this.tiles = l; });
    if (route.synthetic) { this.tiles?.remove(); this.el.classList.add("synthetic"); }
    else { if (this.tiles && !this.map.hasLayer(this.tiles)) this.tiles.addTo(this.map); this.el.classList.remove("synthetic"); }
    if (this.line) this.line.remove();
    if (this.done) this.done.remove();
    if (this.marker) this.marker.remove();
    const pts = [];
    const every = Math.max(1, Math.round(20 / route.step));
    for (let i = 0; i < route.n; i += every) pts.push([route.lat[i], route.lon[i]]);
    this.line = L.polyline(pts, { color: "#ff5722", weight: 4 }).addTo(this.map);
    this.done = L.polyline([], { color: "#1565c0", weight: 5 }).addTo(this.map);
    this.marker = L.circleMarker(pts[0], { radius: 7, color: "#fff", weight: 2, fillColor: "#1565c0", fillOpacity: 1 }).addTo(this.map);
    this.map.fitBounds(this.line.getBounds(), { padding: [10, 10] });
    this.route = route;
    this._lastDone = 0;
    this.follow = true;
    setTimeout(() => this.map.invalidateSize(), 50);
  }

  update(dist) {
    if (!this.ok || !this.route) return;
    const ll = this.route.latLonAt(dist);
    this.marker.setLatLng(ll);
    if (Math.abs(dist - this._lastDone) > 50) {
      this._lastDone = dist;
      const pts = [];
      const every = Math.max(1, Math.round(20 / this.route.step));
      const end = Math.floor(dist / this.route.step);
      for (let i = 0; i <= end; i += every) pts.push([this.route.lat[i], this.route.lon[i]]);
      pts.push(ll);
      this.done.setLatLngs(pts);
    }
    if (this.follow) this.map.panTo(ll, { animate: false });
  }

  zoomToRider() { if (this.ok) { this.follow = true; this.map.setZoom(15); } }
  invalidate() { if (this.ok) this.map.invalidateSize(); }
}

// ---------- perfil de altura ----------
export function gradeColor(g) {
  const p = g * 100;
  if (p < -2) return "#4fc3f7";
  if (p < 2) return "#8bc34a";
  if (p < 4) return "#ffeb3b";
  if (p < 6) return "#ffa726";
  if (p < 9) return "#ef5350";
  if (p < 12) return "#b71c1c";
  return "#4a0000";
}

export class Profile {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.window = 0; // 0 = ruta completa; >0 = metros por delante (vista de detalle)
  }

  setRoute(route) { this.route = route; this._bg = null; }

  _resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this._bg = null;
    }
    return { w: this.canvas.width, h: this.canvas.height, dpr };
  }

  draw(dist) {
    const r = this.route;
    if (!r) return;
    const { w, h, dpr } = this._resize();
    const g = this.ctx;
    let d0 = 0, d1 = r.total;
    if (this.window > 0) {
      d0 = Math.max(0, dist - this.window * 0.15);
      d1 = Math.min(r.total, d0 + this.window);
      d0 = Math.max(0, d1 - this.window);
    }
    // altitudes del tramo visible
    let lo = Infinity, hi = -Infinity;
    const N = Math.min(600, Math.floor(w / dpr / 2));
    const samples = [];
    for (let i = 0; i <= N; i++) {
      const d = d0 + ((d1 - d0) * i) / N;
      const e = r.eleAt(d);
      samples.push([d, e, r.gradeAt(d)]);
      lo = Math.min(lo, e); hi = Math.max(hi, e);
    }
    const eMin = lo, eMax = hi;
    const span = Math.max(this.window > 0 ? 40 : 80, hi - lo);
    lo -= span * 0.08; hi = lo + span * 1.25;
    const pad = 4 * dpr;
    const X = (d) => ((d - d0) / (d1 - d0 || 1)) * w;
    const Y = (e) => h - pad - ((e - lo) / (hi - lo)) * (h - 2 * pad);

    g.clearRect(0, 0, w, h);
    // relleno coloreado por pendiente
    for (let i = 0; i < N; i++) {
      const [da, ea, ga] = samples[i];
      const [db, eb] = samples[i + 1];
      g.fillStyle = gradeColor(ga);
      g.globalAlpha = da < dist ? 0.55 : 0.95;
      g.beginPath();
      g.moveTo(X(da), h); g.lineTo(X(da), Y(ea)); g.lineTo(X(db) + 0.6, Y(eb)); g.lineTo(X(db) + 0.6, h);
      g.fill();
    }
    g.globalAlpha = 1;
    // contorno
    g.strokeStyle = "rgba(255,255,255,0.8)"; g.lineWidth = 1.5 * dpr;
    g.beginPath();
    samples.forEach(([d, e], i) => (i ? g.lineTo(X(d), Y(e)) : g.moveTo(X(d), Y(e))));
    g.stroke();
    // marcas de km
    g.fillStyle = "rgba(255,255,255,0.75)"; g.font = `${10 * dpr}px system-ui`;
    const stepKm = (d1 - d0) > 40000 ? 10000 : (d1 - d0) > 8000 ? 2000 : (d1 - d0) > 2500 ? 500 : 100;
    for (let k = Math.ceil(d0 / stepKm) * stepKm; k <= d1; k += stepKm) {
      g.fillRect(X(k), h - 6 * dpr, 1 * dpr, 6 * dpr);
      const lbl = stepKm >= 1000 ? `${k / 1000}` : `${(k / 1000).toFixed(1)}`;
      g.fillText(lbl, X(k) + 3 * dpr, h - 3 * dpr);
    }
    // posición
    const px = X(dist);
    g.strokeStyle = "#fff"; g.lineWidth = 2 * dpr;
    g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke();
    g.fillStyle = "#1565c0"; g.strokeStyle = "#fff";
    g.beginPath(); g.arc(px, Y(r.eleAt(dist)), 5 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
    // altitud min/max
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.fillText(`${Math.round(eMax)} m`, 4 * dpr, Y(eMax) - 4 * dpr > 12 * dpr ? Y(eMax) - 4 * dpr : 12 * dpr);
    g.fillText(`${Math.round(eMin)} m`, 4 * dpr, h - 12 * dpr);
  }
}

// ---------- grabación ----------
export class Recorder {
  constructor() { this.reset(); }
  reset() { this.samples = []; this.start = null; this._last = -1; }

  /** Guarda una muestra por segundo de tiempo de simulación */
  add(t, s) {
    if (this.start == null) this.start = new Date();
    const sec = Math.floor(t);
    if (sec === this._last) return;
    this._last = sec;
    this.samples.push({ t: sec, ...s });
  }

  get length() { return this.samples.length; }

  toTCX(name = "PedalSim") {
    const start = this.start || new Date();
    const iso = (sec) => new Date(start.getTime() + sec * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const s = this.samples;
    const last = s[s.length - 1] || { t: 0, dist: 0 };
    const pts = s.map((p) => `
        <Trackpoint>
          <Time>${iso(p.t)}</Time>
          <Position><LatitudeDegrees>${p.lat.toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${p.lon.toFixed(7)}</LongitudeDegrees></Position>
          <AltitudeMeters>${p.ele.toFixed(1)}</AltitudeMeters>
          <DistanceMeters>${p.dist.toFixed(1)}</DistanceMeters>${p.hr ? `
          <HeartRateBpm><Value>${Math.round(p.hr)}</Value></HeartRateBpm>` : ""}
          <Cadence>${Math.round(p.cad || 0)}</Cadence>
          <Extensions><ns3:TPX><ns3:Speed>${p.speed.toFixed(2)}</ns3:Speed><ns3:Watts>${Math.round(p.power || 0)}</ns3:Watts></ns3:TPX></Extensions>
        </Trackpoint>`).join("");
    return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Biking">
      <Id>${iso(0)}</Id>
      <Lap StartTime="${iso(0)}">
        <TotalTimeSeconds>${last.t}</TotalTimeSeconds>
        <DistanceMeters>${(last.dist || 0).toFixed(1)}</DistanceMeters>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>${pts}
        </Track>
      </Lap>
      <Notes>${name.replace(/[<&>]/g, "")} · PedalSim (rodillo virtual)</Notes>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;
  }

  download(name) {
    const blob = new Blob([this.toTCX(name)], { type: "application/vnd.garmin.tcx+xml" });
    const a = document.createElement("a");
    const stamp = (this.start || new Date()).toISOString().slice(0, 16).replace(/[:T]/g, "-");
    a.href = URL.createObjectURL(blob);
    a.download = `pedalsim-${stamp}.tcx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}
