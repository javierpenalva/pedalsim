// Carga de rutas (GPX, TCX, puntos de Strava), remuestreo, suavizado y pendientes.

const R_EARTH = 6371000;
const toRad = (d) => (d * Math.PI) / 180;

export function haversine(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

function gaussianSmooth(arr, sigmaSamples) {
  if (sigmaSamples <= 0) return arr.slice();
  const r = Math.ceil(sigmaSamples * 3);
  const k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const w = Math.exp(-(i * i) / (2 * sigmaSamples * sigmaSamples));
    k.push(w);
    sum += w;
  }
  const out = new Float64Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let acc = 0;
    let wsum = 0;
    for (let j = -r; j <= r; j++) {
      const idx = i + j;
      if (idx < 0 || idx >= arr.length) continue;
      const w = k[j + r];
      acc += arr[idx] * w;
      wsum += w;
    }
    out[i] = acc / wsum;
  }
  return out;
}

/** Lee GPX o TCX desde texto y devuelve {name, points:[{lat,lon,ele}]} */
export function parseTrackFile(text, fileName = "ruta") {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("El archivo no es un XML válido");
  const points = [];
  let name = "";

  // GPX: trkpt, rtept o wpt (por ese orden de preferencia)
  for (const tag of ["trkpt", "rtept"]) {
    const els = doc.getElementsByTagName(tag);
    if (els.length > 1) {
      for (const el of els) {
        const ele = el.getElementsByTagName("ele")[0];
        points.push({
          lat: parseFloat(el.getAttribute("lat")),
          lon: parseFloat(el.getAttribute("lon")),
          ele: ele ? parseFloat(ele.textContent) : NaN,
        });
      }
      break;
    }
  }
  // TCX
  if (!points.length) {
    for (const tp of doc.getElementsByTagName("Trackpoint")) {
      const la = tp.getElementsByTagName("LatitudeDegrees")[0];
      const lo = tp.getElementsByTagName("LongitudeDegrees")[0];
      const al = tp.getElementsByTagName("AltitudeMeters")[0];
      if (!la || !lo) continue;
      points.push({
        lat: parseFloat(la.textContent),
        lon: parseFloat(lo.textContent),
        ele: al ? parseFloat(al.textContent) : NaN,
      });
    }
  }
  const nameEl = doc.querySelector("trk > name, rte > name, metadata > name, Course > Name, Activity > Id");
  name = (nameEl && nameEl.textContent.trim()) || fileName.replace(/\.(gpx|tcx)$/i, "");
  if (points.length < 2) throw new Error("No he encontrado puntos de ruta en el archivo");
  return { name, points };
}

export class Route {
  /**
   * @param {string} name
   * @param {{lat:number,lon:number,ele:number}[]} rawPoints
   * @param {object} opts step (m), smoothMeters (sigma de suavizado de altitud), maxGrade
   */
  constructor(name, rawPoints, opts = {}) {
    this.name = name;
    this.step = opts.step ?? 5;
    const smoothMeters = opts.smoothMeters ?? 30;
    this.maxGrade = opts.maxGrade ?? 0.25;

    // 1) limpiar: quitar puntos inválidos y duplicados, rellenar altitudes ausentes
    const pts = rawPoints.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    let lastEle = pts.find((p) => Number.isFinite(p.ele))?.ele ?? 0;
    const clean = [];
    for (const p of pts) {
      const ele = Number.isFinite(p.ele) ? p.ele : lastEle;
      lastEle = ele;
      const prev = clean[clean.length - 1];
      if (prev && haversine(prev.lat, prev.lon, p.lat, p.lon) < 0.5) continue;
      clean.push({ lat: p.lat, lon: p.lon, ele });
    }
    if (clean.length < 2) throw new Error("La ruta tiene muy pocos puntos");

    // 2) distancia acumulada
    const cum = [0];
    for (let i = 1; i < clean.length; i++) {
      cum.push(cum[i - 1] + haversine(clean[i - 1].lat, clean[i - 1].lon, clean[i].lat, clean[i].lon));
    }
    this.total = cum[cum.length - 1];

    // 3) remuestreo cada `step` metros
    const n = Math.max(2, Math.floor(this.total / this.step) + 1);
    this.n = n;
    this.lat = new Float64Array(n);
    this.lon = new Float64Array(n);
    const eleRaw = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.min(i * this.step, this.total);
      while (j < cum.length - 2 && cum[j + 1] < d) j++;
      const seg = cum[j + 1] - cum[j] || 1;
      const t = Math.min(1, Math.max(0, (d - cum[j]) / seg));
      this.lat[i] = clean[j].lat + (clean[j + 1].lat - clean[j].lat) * t;
      this.lon[i] = clean[j].lon + (clean[j + 1].lon - clean[j].lon) * t;
      eleRaw[i] = clean[j].ele + (clean[j + 1].ele - clean[j].ele) * t;
    }

    // 4) suavizado de altitud y pendiente
    this.ele = gaussianSmooth(eleRaw, smoothMeters / this.step);
    const g = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      g[i] = (this.ele[b] - this.ele[a]) / ((b - a) * this.step || 1);
    }
    this.grade = gaussianSmooth(g, 10 / this.step).map((x) =>
      Math.max(-this.maxGrade, Math.min(this.maxGrade, x)),
    );

    // 5) coordenadas locales en metros (x = este, y = norte)
    this.lat0 = this.lat[0];
    this.lon0 = this.lon[0];
    const kx = (Math.PI / 180) * R_EARTH * Math.cos(toRad(this.lat0));
    const ky = (Math.PI / 180) * R_EARTH;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = (this.lon[i] - this.lon0) * kx;
      this.y[i] = (this.lat[i] - this.lat0) * ky;
    }

    // 6) estadísticas
    let up = 0;
    let ref = this.ele[0];
    for (let i = 1; i < n; i++) {
      const diff = this.ele[i] - ref;
      if (diff > 1) { up += diff; ref = this.ele[i]; }
      else if (diff < -1) ref = this.ele[i];
    }
    this.ascent = up;
    this.minEle = Infinity;
    this.maxEle = -Infinity;
    for (const e of this.ele) {
      if (e < this.minEle) this.minEle = e;
      if (e > this.maxEle) this.maxEle = e;
    }
  }

  /** ¿Existe de verdad en el mapa? (las de demostración y las del diseñador, no) */
  get onMap() { return !this.synthetic && !this.demo; }

  _idx(d) {
    const f = Math.min(Math.max(d, 0), this.total) / this.step;
    const i = Math.min(this.n - 2, Math.floor(f));
    return [i, Math.min(1, f - i)];
  }

  _lerp(arr, d) {
    const [i, t] = this._idx(d);
    return arr[i] + (arr[i + 1] - arr[i]) * t;
  }

  eleAt(d) { return this._lerp(this.ele, d); }
  gradeAt(d) { return this._lerp(this.grade, d); }
  xAt(d) { return this._lerp(this.x, d); }
  yAt(d) { return this._lerp(this.y, d); }
  latLonAt(d) { return [this._lerp(this.lat, d), this._lerp(this.lon, d)]; }

  /** Rumbo (radianes, 0 = norte, horario) suavizado sobre una ventana */
  headingAt(d, window = 15) {
    const x1 = this.xAt(d - window), y1 = this.yAt(d - window);
    const x2 = this.xAt(d + window), y2 = this.yAt(d + window);
    return Math.atan2(x2 - x1, y2 - y1);
  }

  /** Pendiente media entre d0 y d1 */
  avgGrade(d0, d1) {
    d1 = Math.min(d1, this.total);
    if (d1 - d0 < 1) return this.gradeAt(d0);
    return (this.eleAt(d1) - this.eleAt(d0)) / (d1 - d0);
  }

  /** Subida en curso o la siguiente desde d: {start, length, avg} o null */
  nextClimb(d) {
    if (!this._climbs) this._climbs = this._findClimbs();
    return this._climbs.find((c) => c.start + c.length > d) || null;
  }

  /** Lista de subidas importantes de toda la ruta (se calcula una vez) */
  _findClimbs(minLen = 400, minAvg = 0.03) {
    const s = this.step;
    const out = [];
    let i = 0;
    while (i < this.n) {
      if (this.grade[i] >= minAvg) {
        let k = i;
        // la subida termina cuando la media de los próximos 100 m baja del 1 %
        while (k < this.n - 1) {
          const ahead = Math.min(this.n - 1, k + Math.round(100 / s));
          const avg = (this.ele[ahead] - this.ele[k]) / ((ahead - k) * s || 1);
          if (avg < 0.01) break;
          k++;
        }
        const len = (k - i) * s;
        const avg = (this.ele[k] - this.ele[i]) / (len || 1);
        if (len >= minLen && avg >= minAvg) out.push({ start: i * s, length: len, avg });
        i = k + 1;
      } else i++;
    }
    return out;
  }
}

/** Ruta de demostración inventada (unos 14 km con un puerto) para probar sin GPX */
export function demoRoute() {
  const pts = [];
  const lat0 = 38.2, lon0 = -1.3;
  const kx = (Math.PI / 180) * R_EARTH * Math.cos(toRad(lat0));
  const ky = (Math.PI / 180) * R_EARTH;
  let x = 0, y = 0, h = 0.4;
  const step = 10;
  const total = 14000;
  for (let d = 0; d <= total; d += step) {
    // trazado sinuoso
    h += step * (0.0022 * Math.sin(d / 700) + 0.0018 * Math.sin(d / 230 + 1) + 0.0035 * Math.sin(d / 95) * (d > 4000 && d < 9000 ? 1 : 0.2));
    x += Math.sin(h) * step;
    y += Math.cos(h) * step;
    // perfil: llano, puerto de 5 km al 6 %, descenso, rizos
    let ele = 200 + 8 * Math.sin(d / 600);
    if (d > 3000 && d <= 8000) ele += (d - 3000) * 0.06 + 6 * Math.sin(d / 180);
    else if (d > 8000 && d <= 11000) ele += 300 - (d - 8000) * 0.085;
    else if (d > 11000) ele += 45 + 10 * Math.sin(d / 300);
    pts.push({ lat: lat0 + y / ky, lon: lon0 + x / kx, ele });
  }
  const route = new Route("Demo: Puerto inventado (14 km)", pts);
  route.demo = true;
  return route;
}
