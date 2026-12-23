/**
 * Vistas de mapa de la ruta real: satélite con relieve, mapa ciclista, OpenStreetMap y topográfico.
 * Usa MapLibre GL (se descarga solo al elegir una de estas vistas) y servicios abiertos sin clave.
 */
const LIB = "https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl";

const abc = (u) => ["a", "b", "c"].map((s) => u.replace("{s}", s));
const OSM = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const ign = (host, layer, style, set) => `${host}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&FORMAT=image/jpeg&TILEMATRIXSET=${set}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

/** Fondos: teselas, zoom máximo del servicio y atribución obligatoria */
const BASES = {
  osm: { tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], max: 19, by: OSM },
  cycle: { tiles: abc("https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png"), max: 19, by: `CyclOSM · ${OSM}` },
  topo: { tiles: abc("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"), max: 16, by: `OpenTopoMap (CC-BY-SA) · ${OSM}` },
  satES: { tiles: [ign("https://www.ign.es/wmts/pnoa-ma", "OI.OrthoimageCoverage", "default", "GoogleMapsCompatible")], max: 19, by: "PNOA © Instituto Geográfico Nacional" },
  satFR: { tiles: [ign("https://data.geopf.fr/wmts", "ORTHOIMAGERY.ORTHOPHOTOS", "normal", "PM")], max: 19, by: "Ortofoto © IGN-F/Géoplateforme" },
  sat: { tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"], max: 14, by: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> de EOX (Copernicus 2020)' },
};
const CYCLEWAYS = "https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png";

export const VIEWS = {
  "3d": { name: "Simulación 3D", sub: "La carretera recreada, con tu ciclista", color: "#ee4d10", icon: "M3 19 9 8l4 6 3-4 5 9zM17 5.5h.01" },
  sat: { name: "Satélite en relieve", sub: "Fotos aéreas reales sobre las montañas", color: "#2563eb", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" },
  cycle: { name: "Mapa ciclista", sub: "CyclOSM: carriles, puertos y firme", color: "#16a34a", icon: "M6 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM18 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM6 17l4-8h5l3 8M10 9l3 8M14 5h2" },
  osm: { name: "OpenStreetMap", sub: "El mapa de calles y pueblos", color: "#7c3aed", icon: "M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7zM9 4v13M15 7v13" },
  topo: { name: "Topográfico", sub: "Curvas de nivel y cumbres", color: "#b45309", icon: "M3 18c4 0 5-9 9-9s5 9 9 9M7 18c2 0 3-5 5-5s3 5 5 5M12 5h.01" },
};

/** Qué ortofoto cubre la ruta: España y Francia tienen fotos de gran detalle; el resto, satélite */
export function satelliteFor(lat, lon) {
  const canary = lat > 27 && lat < 30 && lon > -19 && lon < -13;
  const balearic = lat > 38.5 && lat < 40.2 && lon > 1 && lon < 4.5;
  // frontera de los Pirineos, aproximada por una recta de Hendaya a Portbou
  const border = lon > -1.79 && lon < 3.2 ? 43.35 - (lon + 1.79) * 0.185 : lon <= -1.79 ? 43.9 : 41;
  const portugal = lon < -7.4 && lat < 41.9 || lon < -6.9 && lat < 41.6 && lat > 37;
  if (canary || balearic || (lat > 35.9 && lat < border && lon > -9.4 && lon < 3.35 && !portugal)) return "satES";
  if (lat >= border && lat > 42.3 && lat < 51.1 && lon > -5.2 && lon < 7.05) return "satFR";
  return "sat";
}

let libP;
function loadLib() {
  return (libP ??= new Promise((ok, ko) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = `${LIB}.css`;
    const js = document.createElement("script");
    js.src = `${LIB}.js`; js.crossOrigin = "anonymous";
    js.onload = () => ok(window.maplibregl);
    js.onerror = () => { libP = null; ko(new Error("no se pudo descargar el mapa (¿sin conexión?)")); };
    document.head.append(css, js);
  }));
}

const CAMS = ["Detrás de ti", "Desde arriba", "Toda la ruta"];

export class MapView {
  constructor(el, attrEl) {
    this.el = el;
    this.attrEl = attrEl;
    this.cam = 0;
    this.dz = 0; // zoom que añade el usuario con + y −
    this.kind = null;
  }

  /** Muestra una vista ("sat", "cycle"…). Devuelve cuando el mapa está creado */
  async show(kind, { cycleways = false } = {}) {
    this.kind = kind;
    this.cycleways = cycleways;
    this.el.classList.remove("hidden");
    if (!this.map) {
      const lib = await loadLib();
      if (this.map || !this.kind) return;
      this.map = new lib.Map({
        container: this.el, interactive: false, attributionControl: false, maxPitch: 75, fadeDuration: 150,
        pixelRatio: Math.min(window.devicePixelRatio, 2), center: [-3.7, 40.4], zoom: 5,
        style: {
          version: 8,
          sources: { dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 13, encoding: "terrarium" } },
          layers: [{ id: "bg", type: "background", paint: { "background-color": "#dfe6ea" } }],
          terrain: { source: "dem", exaggeration: 1.15 },
          sky: { "sky-color": "#5b9be0", "horizon-color": "#d9e6f2", "fog-color": "#d9e6f2", "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.75 },
        },
      });
      const dot = document.createElement("div");
      dot.className = "map-rider";
      this.marker = new lib.Marker({ element: dot, opacityWhenCovered: "1" }).setLngLat([0, 0]).addTo(this.map);
      this.map.on("load", () => { this.ready = true; this._apply(); });
      return;
    }
    this.map.resize();
    this._apply();
  }

  hide() { this.kind = null; this.el.classList.add("hidden"); }

  setRoute(route) { this.route = route; this._last = null; this._apply(); }

  nextCamera() { this.cam = (this.cam + 1) % CAMS.length; this.dz = 0; this._last = null; return CAMS[this.cam]; }
  zoom(d) { this.dz = Math.max(-4, Math.min(3, this.dz + d)); this._last = null; }

  _apply() {
    if (!this.ready || !this.kind || !this.route) return;
    const m = this.map, r = this.route;
    const baseId = this.kind === "sat" ? satelliteFor(r.lat[0], r.lon[0]) : this.kind;
    const key = `${baseId}|${this.cycleways}`;
    if (key !== this._key) {
      this._key = key;
      const ras = (b) => ({ type: "raster", tiles: b.tiles, tileSize: 256, maxzoom: b.max });
      const b = BASES[baseId], wide = baseId.startsWith("sat") && baseId !== "sat";
      for (const id of ["base", "wide", "ways"]) if (m.getLayer(id)) { m.removeLayer(id); m.removeSource(id); }
      const before = m.getLayer("route-edge") ? "route-edge" : undefined;
      const add = (id, src, extra = {}) => { m.addSource(id, src); m.addLayer({ id, type: "raster", source: id, ...extra }, before); };
      if (wide) add("wide", ras(BASES.sat)); // de lejos, satélite; de cerca, la ortofoto del país
      add("base", ras(b), { minzoom: baseId === "satES" ? 11 : 0 });
      if (this.cycleways) add("ways", ras({ tiles: [CYCLEWAYS], max: 17 }), { paint: { "raster-opacity": 0.8 } });
      this.attrEl.innerHTML = [b.by, wide && BASES.sat.by, this.cycleways && "Waymarked Trails"].filter(Boolean).join(" · ");
      this._last = null;
    }
    this._drawRoute();
  }

  _drawRoute() {
    const m = this.map, r = this.route;
    if (this._line === r) return;
    this._line = r;
    const every = Math.max(1, Math.round(10 / r.step)), pts = [];
    for (let i = 0; i < r.n; i += every) pts.push([r.lon[i], r.lat[i]]);
    pts.push([r.lon[r.n - 1], r.lat[r.n - 1]]);
    const line = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } };
    const ends = { type: "FeatureCollection", features: [[pts[0], "#16a34a"], [pts[pts.length - 1], "#111827"]].map(([c, color]) => ({ type: "Feature", properties: { color }, geometry: { type: "Point", coordinates: c } })) };
    if (m.getSource("route")) { m.getSource("route").setData(line); m.getSource("ends").setData(ends); }
    else {
      m.addSource("route", { type: "geojson", data: line, lineMetrics: true, tolerance: 0.1 });
      m.addSource("ends", { type: "geojson", data: ends });
      const round = { "line-cap": "round", "line-join": "round" };
      const width = (a, b) => ["interpolate", ["linear"], ["zoom"], 10, a, 17, b];
      m.addLayer({ id: "route-edge", type: "line", source: "route", layout: round, paint: { "line-color": "#ffffff", "line-width": width(5, 13) } });
      m.addLayer({ id: "route", type: "line", source: "route", layout: round, paint: { "line-width": width(3, 8), "line-gradient": this._gradient(0) } });
      m.addLayer({ id: "ends", type: "circle", source: "ends", paint: { "circle-radius": 7, "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
    }
    this.bounds = pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
    this._last = null;
  }

  _gradient(f) { return ["step", ["line-progress"], "#2563eb", Math.max(1e-6, Math.min(1, f)), "#ff4d00"]; }

  /** En cada fotograma: mueve la cámara y el punto si algo ha cambiado */
  update(dt, dist) {
    const m = this.map, r = this.route;
    if (!this.ready || !r || !this.kind) return;
    this._acc = (this._acc || 0) + dt;
    if (this._acc < 0.033) return; // 30 por segundo bastan
    const step = this._acc;
    this._acc = 0;
    const target = r.headingAt(dist, 60) * 180 / Math.PI;
    if (this._brg == null || this._last == null) this._brg = target;
    const turn = ((target - this._brg + 540) % 360) - 180;
    const [lat, lon] = r.latLonAt(dist);
    // el relieve llega después que el mapa: al cambiar la altura hay que recolocar cámara y punto
    const ele = m.queryTerrainElevation([lon, lat]) || 0;
    if (this._last === dist && Math.abs(turn) < 0.3 && Math.abs(ele - (this._ele || 0)) < 1) return;
    this._ele = ele;
    const first = this._last == null;
    this._last = dist;
    this._brg += turn * (1 - Math.exp(-step * 1.5));
    this.marker.setLngLat([lon, lat]);
    if (first || Math.abs(dist - (this._doneAt || 0)) > 15) {
      this._doneAt = dist;
      if (m.getLayer("route")) m.setPaintProperty("route", "line-gradient", this._gradient(dist / r.total));
    }
    if (this.cam === 2) {
      if (first && this.bounds) {
        const c = m.cameraForBounds(this.bounds, { padding: { top: 84, bottom: 40, left: 40, right: 66 }, bearing: 0, pitch: 0 });
        if (c) m.jumpTo({ center: c.center, zoom: c.zoom + this.dz, bearing: 0, pitch: 0 });
      }
      return;
    }
    const sat = this.kind === "sat";
    m.jumpTo({
      center: [lon, lat], bearing: this._brg,
      pitch: this.cam === 1 ? 0 : sat ? 66 : 52,
      zoom: (this.cam === 1 ? 15.2 : sat ? (this._key?.startsWith("sat|") ? 14 : 15.8) : 14.8) + this.dz,
    });
  }

  resize() { this.map?.resize(); this._last = null; }
}
