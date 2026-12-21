/**
 * Salidas para Strava: guarda la grabación de cada sesión (IndexedDB, las últimas 30),
 * crea el archivo TCX y lo envía:
 *   - con el servidor del PC conectado a Strava: subida directa (marcada como rodillo);
 *   - en el iPhone / sin servidor: menú Compartir de iOS (Guardar en Archivos, AirDrop…)
 *     o descarga normal.
 */

const DB = "pedalsim-tracks", STORE = "tracks", KEEP = 30;

function db() {
  return new Promise((ok, ko) => {
    if (!window.indexedDB) return ko(new Error("Este navegador no guarda grabaciones"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((ok, ko) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(out?.result ?? out);
    t.onerror = () => ko(t.error);
  });
};

/** Guarda la grabación de una sesión (muestras compactas: columnas en vez de objetos) */
export async function saveTrack(id, { name, start, samples }) {
  const cols = { t: [], lat: [], lon: [], ele: [], dist: [], speed: [], power: [], cad: [], hr: [] };
  for (const s of samples) for (const k in cols) cols[k].push(s[k] == null ? null : Math.round(s[k] * 1e6) / 1e6);
  await tx("readwrite", (st) => st.put({ id, name, start: (start || new Date()).toISOString(), cols }));
  // conserva solo las últimas KEEP
  const keys = (await tx("readonly", (st) => st.getAllKeys())) || [];
  const old = keys.sort().slice(0, Math.max(0, keys.length - KEEP));
  if (old.length) await tx("readwrite", (st) => old.forEach((k) => st.delete(k)));
}

export async function loadTrack(id) {
  const r = await tx("readonly", (st) => st.get(id));
  if (!r) return null;
  const n = r.cols.t.length;
  const samples = Array.from({ length: n }, (_, i) => Object.fromEntries(Object.keys(r.cols).map((k) => [k, r.cols[k][i]])));
  return { name: r.name, start: new Date(r.start), samples };
}

export async function trackIds() {
  try { return new Set((await tx("readonly", (st) => st.getAllKeys())) || []); } catch { return new Set(); }
}

/** Archivo TCX con potencia, cadencia, pulso, velocidad y recorrido */
export function toTCX({ name = "PedalSim", start, samples }) {
  start = start || new Date();
  const iso = (sec) => new Date(start.getTime() + sec * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const last = samples[samples.length - 1] || { t: 0, dist: 0 };
  const d0 = samples[0]?.dist || 0;
  const n = (v, d = 1) => Number(v || 0).toFixed(d);
  const pts = samples.map((p) => {
    const pos = p.lat != null && p.lon != null
      ? `<Position><LatitudeDegrees>${n(p.lat, 7)}</LatitudeDegrees><LongitudeDegrees>${n(p.lon, 7)}</LongitudeDegrees></Position>` : "";
    return `<Trackpoint><Time>${iso(p.t)}</Time>${pos}${p.ele != null ? `<AltitudeMeters>${n(p.ele)}</AltitudeMeters>` : ""}`
      + `<DistanceMeters>${n((p.dist || 0) - d0)}</DistanceMeters>${p.hr ? `<HeartRateBpm><Value>${Math.round(p.hr)}</Value></HeartRateBpm>` : ""}`
      + `<Cadence>${Math.min(254, Math.round(p.cad || 0))}</Cadence>`
      + `<Extensions><ns3:TPX><ns3:Speed>${n(p.speed, 2)}</ns3:Speed><ns3:Watts>${Math.round(p.power || 0)}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`;
  }).join("\n");
  const watts = samples.map((p) => p.power || 0);
  const avgW = Math.round(watts.reduce((a, b) => a + b, 0) / (watts.length || 1));
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Biking"><Id>${iso(0)}</Id>
<Lap StartTime="${iso(0)}"><TotalTimeSeconds>${last.t || samples.length}</TotalTimeSeconds><DistanceMeters>${n((last.dist || 0) - d0)}</DistanceMeters>
<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>
<Extensions><ns3:LX><ns3:AvgWatts>${avgW}</ns3:AvgWatts></ns3:LX></Extensions>
<Track>
${pts}
</Track></Lap>
<Notes>${String(name).replace(/[<&>]/g, "")} · PedalSim (rodillo)</Notes>
<Creator xsi:type="Device_t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>PedalSim</Name></Creator>
</Activity></Activities></TrainingCenterDatabase>`;
}

const fileName = (start) => `pedalsim-${(start || new Date()).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.tcx`;

/**
 * Entrega el archivo: menú Compartir (iPhone/iPad) o descarga.
 * Devuelve "share", "download" o "cancel".
 */
export async function deliverTCX(rec) {
  const text = toTCX(rec);
  const name = fileName(rec.start);
  const file = new File([text], name, { type: "application/vnd.garmin.tcx+xml" });
  const touch = navigator.maxTouchPoints > 0;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: rec.name || "PedalSim" });
      return "share";
    } catch (e) {
      if (e.name === "AbortError") return "cancel";
      // iOS solo deja compartir justo después de pulsar: si se ha perdido, hay que pulsar otra vez
      if (e.name === "NotAllowedError") return "retry";
      // si compartir falla, prueba la descarga normal
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return "download";
}

/** Estado de Strava en el servidor del PC (null si no hay servidor) */
export async function stravaUploadStatus() {
  try {
    const r = await fetch("/api/strava/status", { cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** Sube la sesión a Strava a través del servidor del PC. Devuelve la URL de la actividad. */
export async function uploadToStrava(rec, { title, description, onStep } = {}) {
  const r = await fetch("/api/strava/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tcx: toTCX(rec), name: title || rec.name || "PedalSim", description: description || "", external_id: fileName(rec.start) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `error ${r.status}`);
  // Strava procesa el archivo unos segundos: preguntamos hasta que hay actividad
  for (let i = 0; i < 20; i++) {
    if (j.activity_id) return `https://www.strava.com/activities/${j.activity_id}`;
    if (j.error) throw new Error(j.error);
    onStep?.(j.status || "Procesando…");
    await new Promise((ok) => setTimeout(ok, 2000));
    const s = await fetch(`/api/strava/upload/${j.id}`, { cache: "no-store" });
    Object.assign(j, await s.json().catch(() => ({})));
  }
  return "https://www.strava.com/athlete/training";
}
