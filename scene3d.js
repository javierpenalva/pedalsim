// Vista 3D de la ruta con Three.js: carretera con la forma y la altitud reales,
// terreno generado alrededor (colinas, árboles), postes, hitos kilométricos y ciclista animado.

import * as THREE from "three";

// ---------- ruido para el terreno ----------
function hash2(ix, iy) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function valueNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}
function fbm(x, y, oct = 4) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * valueNoise(x * f, y * f); f *= 2.03; amp *= 0.5; }
  return s;
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------- texturas ----------
// Fotos y plantas escaneadas de Poly Haven (CC0), reducidas para el móvil
const IMG = "", IMG_V = "?v=20261223f";
const loadImage = (name) => new Promise((ok, ko) => {
  const im = new Image();
  im.onload = () => ok(im); im.onerror = () => ko(new Error(`No se pudo cargar ${name}`));
  im.src = IMG + name + IMG_V;
});
function flatTexture(r, g, b) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}
async function photoTexture(name, { repeat = true, mip = true } = {}) {
  const t = new THREE.Texture(await loadImage(name));
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (!mip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true;
  return t;
}

/** Carretera: asfalto (foto si ya ha llegado), rodadas, líneas y arcén que se funde con la hierba */
function drawRoad(c, asphalt, verge) {
  const W = c.width, H = c.height, k = W / 256;
  const g = c.getContext("2d");
  const rnd = seeded(31);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "#8a7a5c"; g.fillRect(0, 0, W, H);
  if (verge) for (const x of [0, W - 34 * k]) g.drawImage(verge, 0, 0, 68, 512, x, 0, 34 * k, H);
  g.fillStyle = "#55575a"; g.fillRect(30 * k, 0, 196 * k, H);
  if (asphalt) {
    for (const x of [30, 128]) g.drawImage(asphalt, x * k, 0, 98 * k, H);
    g.fillStyle = "rgba(118,120,124,0.32)"; g.fillRect(30 * k, 0, 196 * k, H);
  }
  // rodadas algo más oscuras
  for (const x of [58, 98, 158, 198]) {
    const gr = g.createLinearGradient((x - 12) * k, 0, (x + 12) * k, 0);
    gr.addColorStop(0, "rgba(20,20,22,0)"); gr.addColorStop(0.5, "rgba(20,20,22,0.2)"); gr.addColorStop(1, "rgba(20,20,22,0)");
    g.fillStyle = gr; g.fillRect((x - 12) * k, 0, 24 * k, H);
  }
  // líneas pintadas, un poco gastadas
  g.fillStyle = "rgba(236,236,228,0.92)";
  g.fillRect(38 * k, 0, 5 * k, H); g.fillRect(213 * k, 0, 5 * k, H); g.fillRect(125.5 * k, 0, 5 * k, H * 0.4);
  g.fillStyle = "rgba(90,92,95,0.5)";
  for (let i = 0; i < 700; i++) {
    const x = [38, 213, 125.5][i % 3];
    g.fillRect((x + rnd() * 5) * k, rnd() * H, 1 + rnd() * 1.6, 1 + rnd() * 3);
  }
  // el borde se deshace en la hierba
  g.globalCompositeOperation = "destination-out";
  for (let y = 0; y < H; y += 2) for (const left of [true, false]) {
    const w = (9 + 6 * Math.sin((y / H) * Math.PI * 8) + rnd() * 9) * k;
    const gr = g.createLinearGradient(left ? 0 : W, 0, left ? w : W - w, 0);
    gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(left ? 0 : W - w, y, w, 2);
  }
  g.globalCompositeOperation = "source-over";
}

// Plantas: planos cruzados con la foto de cada especie. Celdas del atlas (4 × 2)
const PLANT = { fir: [0, 1], tree: [2, 3], bush: [4, 5], grass: [6, 7] };
function plantGeometry(planes) {
  const pos = [], uv = [], nor = [], idx = [];
  for (let k = 0; k < planes; k++) {
    const a = (k / planes) * Math.PI, x = Math.cos(a) * 0.5, z = Math.sin(a) * 0.5, v = k * 4;
    pos.push(-x, 0, -z, x, 0, z, x, 1, z, -x, 1, -z);
    uv.push(0, 0, 0.25, 0, 0.25, 0.5, 0, 0.5);
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
/** Cada planta elige su celda del atlas; así todas las de una baldosa se pintan de una vez */
function usePlantCells(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = "attribute vec2 aCell;\n" + sh.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv += aCell;\n#endif");
    // la luz no depende de por qué cara se mire el plano
    sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;");
  };
  return mat;
}

function textSprite(text, { bg = "#ffffff", fg = "#1b5e20", w = 256, h = 128, font = "bold 64px system-ui" } = {}) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = fg; g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// colores del terreno (se crean una vez, no por vértice)
const TC = { dry: new THREE.Color("#7d7a6a"), rock: new THREE.Color("#8f8577"), snow: new THREE.Color("#f2f4f6"), dirt: new THREE.Color("#8a7a5c") };

/**
 * Añade a una baldosa un «faldón» vertical de 30 m por los cuatro bordes: así, cuando una baldosa
 * con detalle linda con otra más simple, no se ven rendijas entre las dos.
 */
function withSkirt(geo, res) {
  const pos = geo.attributes.position.array, nrm = geo.attributes.normal.array, col = geo.attributes.color.array;
  const n = res + 1, edges = [[], [], [], []];
  for (let k = 0; k < n; k++) {
    edges[0].push(k); edges[1].push(res * n + k); edges[2].push(k * n); edges[3].push(k * n + res);
  }
  const extra = edges.length * n * 2;
  const base = pos.length / 3;
  const P = new Float32Array(pos.length + extra * 3), N = new Float32Array(P.length), C = new Float32Array(P.length);
  P.set(pos); N.set(nrm); C.set(col);
  const idx = Array.from(geo.index.array);
  let v = base;
  for (const e of edges) {
    const start = v;
    for (const i of e) {
      for (const drop of [0, 30]) {
        P[v * 3] = pos[i * 3]; P[v * 3 + 1] = pos[i * 3 + 1] - drop; P[v * 3 + 2] = pos[i * 3 + 2];
        N.set(nrm.subarray(i * 3, i * 3 + 3), v * 3); C.set(col.subarray(i * 3, i * 3 + 3), v * 3);
        v++;
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const a = start + k * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  g.setAttribute("color", new THREE.BufferAttribute(C, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  geo.dispose();
  return g;
}

// ---------- utilidades geométricas ----------
// deforma un poco una geometría para que no parezca de laboratorio
function jitter(geo, amt, seed) {
  const r = seeded(seed), p = geo.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, [(r() - 0.5) * amt, (r() - 0.5) * amt, (r() - 0.5) * amt]);
    const d = seen.get(k);
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  geo.computeVertexNormals();
}
const _up = new THREE.Vector3(0, 1, 0);
function placeTube(mesh, a, b) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(_up, dir.normalize());
  mesh.scale.set(1, len, 1);
}

// ---------- ciclista ----------
class Rider {
  constructor(jersey = "#d32f2f") {
    this.group = new THREE.Group();
    const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const frameMat = this.frameMat = std("#1e88e5", 0.35, 0.3);
    const tireMat = std("#17181a", 0.9), carbonMat = std("#24262a", 0.45, 0.2), metalMat = std("#b9bec4", 0.35, 0.7);
    const skinMat = std("#d9a07a", 0.65), shortsMat = std("#15161a", 0.75), sockMat = std("#f1f2f4", 0.8), shoeMat = std("#f4f5f7", 0.4);
    this.jerseyMat = std(jersey, 0.7);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const add = (geo, mat, pos, parent = this.group) => {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.copy(pos);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    // tubo de longitud 1 (r0 abajo, r1 arriba) que placeTube estira entre dos puntos
    const tube = (r0, mat, r1 = r0) => add(new THREE.CylinderGeometry(r1, r0, 1, 14), mat);
    const ball = (r, mat, pos) => add(new THREE.SphereGeometry(r, 16, 12), mat, pos);
    const curve = (pts, r, mat) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 8), mat);

    // ruedas (el ciclista mira hacia +Z)
    this.wheels = [];
    for (const z of [0.52, -0.5]) {
      const axis = new THREE.Group(), w = new THREE.Group();
      add(new THREE.TorusGeometry(0.338, 0.014, 10, 48), tireMat, null, w);
      add(new THREE.TorusGeometry(0.308, 0.021, 6, 48), carbonMat, null, w).scale.z = 0.55;
      add(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10), metalMat, null, w).rotation.x = Math.PI / 2;
      for (let k = 0; k < 9; k++) {
        const sp = add(new THREE.BoxGeometry(0.0035, 0.58, 0.0035), metalMat, null, w);
        sp.rotation.z = (k * Math.PI) / 9; sp.castShadow = false;
      }
      axis.rotation.y = Math.PI / 2;
      axis.position.set(0, 0.352, z);
      axis.add(w);
      this.group.add(axis);
      this.wheels.push(w);
    }
    // cuadro
    const bb = V(0, 0.29, -0.02), seat = V(0, 0.76, -0.19), headLow = V(0, 0.68, 0.43), headTop = V(0, 0.83, 0.385);
    const ax = (x, z) => V(x, 0.352, z);
    placeTube(tube(0.019, frameMat), bb, seat);
    placeTube(tube(0.027, frameMat, 0.023), bb, headLow);
    placeTube(tube(0.018, frameMat), seat, headTop);
    placeTube(tube(0.024, frameMat), headLow, headTop);
    for (const s of [-1, 1]) {
      placeTube(tube(0.012, frameMat, 0.008), V(s * 0.02, bb.y, bb.z), ax(s * 0.045, -0.5));
      placeTube(tube(0.009, frameMat, 0.007), V(s * 0.015, 0.72, -0.18), ax(s * 0.045, -0.5));
      curve([V(s * 0.022, 0.67, 0.435), V(s * 0.042, 0.55, 0.465), V(s * 0.045, 0.352, 0.52)], 0.012, carbonMat);
    }
    placeTube(tube(0.014, carbonMat), seat, V(0, 0.93, -0.25));                       // tija
    const saddle = add(new THREE.SphereGeometry(0.5, 16, 10), carbonMat, V(0, 0.945, -0.22));
    saddle.scale.set(0.13, 0.05, 0.27);
    placeTube(tube(0.016, carbonMat), headTop, V(0, 0.88, 0.49));                     // potencia
    for (const s of [-1, 1]) {
      // manillar de carretera: recto, manetas y curva
      curve([V(0, 0.88, 0.49), V(s * 0.15, 0.88, 0.49), V(s * 0.2, 0.875, 0.53), V(s * 0.205, 0.855, 0.58),
        V(s * 0.208, 0.79, 0.59), V(s * 0.21, 0.75, 0.54), V(s * 0.21, 0.745, 0.48)], 0.014, carbonMat);
      placeTube(tube(0.017, carbonMat, 0.013), V(s * 0.205, 0.87, 0.56), V(s * 0.205, 0.92, 0.62));
    }
    const ring = add(new THREE.TorusGeometry(0.095, 0.006, 6, 32), metalMat, V(0.045, bb.y, bb.z));
    ring.rotation.y = Math.PI / 2;
    placeTube(tube(0.034, std("#e8ebee", 0.5)), V(0, 0.42, 0.06), V(0, 0.58, 0.2));   // bidón
    this.bb = bb;

    // cuerpo
    this.hip = V(0, 1.0, -0.2);
    const chest = V(0, 1.34, 0.17);
    const pelvis = ball(0.15, shortsMat, V(0, 1.0, -0.19)); pelvis.scale.set(1.08, 0.85, 1.05);
    const torso = tube(0.135, this.jerseyMat, 0.165);
    placeTube(torso, V(0, 1.02, -0.17), chest); torso.scale.x = 1.12; torso.scale.z = 0.82;
    const upper = ball(0.165, this.jerseyMat, V(0, 1.345, 0.18)); upper.scale.set(1.2, 0.72, 0.85);
    placeTube(tube(0.055, skinMat, 0.05), V(0, 1.38, 0.24), V(0, 1.5, 0.34));          // cuello
    const face = ball(0.095, skinMat, V(0, 1.555, 0.375)); face.scale.set(0.88, 1.12, 1);
    const helmet = add(new THREE.SphereGeometry(0.125, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), this.jerseyMat, V(0, 1.585, 0.35));
    helmet.scale.set(0.92, 0.92, 1.28); helmet.rotation.x = 0.1;
    for (const x of [-0.055, 0, 0.055]) {                                            // ventilaciones
      const vent = add(new THREE.CapsuleGeometry(0.011, 0.13, 4, 8), tireMat, V(x, 1.692 - Math.abs(x) * 0.28, 0.33));
      vent.rotation.x = Math.PI / 2 - 0.05;
    }
    const glasses = add(new THREE.BoxGeometry(0.155, 0.035, 0.03), tireMat, V(0, 1.572, 0.462)); glasses.castShadow = false;
    for (const s of [-1, 1]) {
      const sh = V(s * 0.175, 1.355, 0.2), elbow = V(s * 0.215, 1.12, 0.36), hand = V(s * 0.205, 0.925, 0.56);
      ball(0.066, this.jerseyMat, sh);
      const mid = sh.clone().lerp(elbow, 0.65);
      placeTube(tube(0.06, this.jerseyMat, 0.05), sh, mid);
      placeTube(tube(0.043, skinMat, 0.038), mid, elbow);
      ball(0.039, skinMat, elbow);
      placeTube(tube(0.038, skinMat, 0.026), elbow, hand);
      ball(0.036, tireMat, hand).scale.set(0.9, 0.8, 1.35);                           // guante
    }
    // piernas (se animan)
    this.legs = [-1, 1].map((s) => ({
      side: s,
      thigh: tube(0.088, shortsMat, 0.06), knee: ball(0.057, skinMat),
      shin: tube(0.056, skinMat, 0.034), sock: tube(0.036, sockMat, 0.033),
      shoe: (() => { const m = ball(0.05, shoeMat); m.scale.set(0.82, 0.72, 2.5); return m; })(),
      crank: tube(0.011, carbonMat),
    }));
    this.crankAngle = 0;
    this.wheelAngle = 0;
    this.updateLegs();
  }

  /** Maillot ({base, pattern, accent}) y color del cuadro: recompensas desbloqueables */
  setLook(jersey, frameColor) {
    if (frameColor) this.frameMat.color.set(frameColor);
    if (!jersey) return;
    if (this.jerseyMat.map) { this.jerseyMat.map.dispose(); this.jerseyMat.map = null; }
    if (jersey.pattern) {
      const c = document.createElement("canvas");
      c.width = 128; c.height = 128;
      const g = c.getContext("2d");
      g.fillStyle = jersey.base; g.fillRect(0, 0, 128, 128);
      if (jersey.pattern === "dots") {
        g.fillStyle = jersey.accent;
        for (let y = 8; y < 128; y += 21) for (let x = (y / 21) % 2 ? 18 : 6; x < 128; x += 24) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
      } else if (jersey.pattern === "stripes") {
        g.fillStyle = jersey.accent;
        for (let y = 10; y < 128; y += 32) g.fillRect(0, y, 128, 9);
      } else if (jersey.pattern === "rainbow") {
        ["#1565c0", "#e53935", "#111111", "#fdd835", "#43a047"].forEach((col, i) => { g.fillStyle = col; g.fillRect(0, 44 + i * 8, 128, 8); });
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      this.jerseyMat.map = t;
      this.jerseyMat.color.set("#ffffff");
    } else this.jerseyMat.color.set(jersey.base);
    this.jerseyMat.needsUpdate = true;
  }

  updateLegs() {
    const L1 = 0.46, L2 = 0.47, crankL = 0.17;
    for (const leg of this.legs) {
      const a = this.crankAngle + (leg.side > 0 ? 0 : Math.PI);
      const x = leg.side * 0.11;
      const pedal = new THREE.Vector3(x, this.bb.y + Math.sin(a) * crankL, this.bb.z + Math.cos(a) * crankL);
      const hip = new THREE.Vector3(x, this.hip.y - 0.05, this.hip.z);
      // cinemática inversa de dos segmentos en el plano YZ
      const dy = pedal.y - hip.y, dz = pedal.z - hip.z;
      const d = Math.min(L1 + L2 - 0.001, Math.hypot(dy, dz));
      const base = Math.atan2(dy, dz);
      const ang = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
      const knee = new THREE.Vector3(x, hip.y + Math.sin(base + ang) * L1, hip.z + Math.cos(base + ang) * L1);
      const ankle = pedal.clone(); ankle.y += 0.075; ankle.z -= 0.075;
      placeTube(leg.thigh, hip, knee);
      leg.knee.position.copy(knee);
      placeTube(leg.shin, knee, ankle);
      placeTube(leg.sock, knee.clone().lerp(ankle, 0.72), ankle);
      leg.shoe.position.set(pedal.x, pedal.y + 0.035, pedal.z - 0.02);
      leg.shoe.rotation.x = 0.12 - Math.sin(a) * 0.12;
      placeTube(leg.crank, new THREE.Vector3(x * 0.6, this.bb.y, this.bb.z), new THREE.Vector3(x * 0.6, pedal.y, pedal.z));
    }
  }

  animate(dt, cadence, speed) {
    this.crankAngle -= (cadence / 60) * Math.PI * 2 * dt;
    this.wheelAngle -= (speed / 0.335) * dt;
    for (const w of this.wheels) w.rotation.z = this.wheelAngle;
    this.updateLegs();
  }
}

// ---------- escena ----------
export class Scene3D {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    // en móviles, sombras más baratas (la batería lo agradece)
    this.renderer.shadowMap.type = matchMedia("(pointer: coarse)").matches ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const horizon = new THREE.Color("#c3d1df");
    this.scene.background = horizon;
    this.scene.fog = new THREE.Fog(horizon, 180, 1750);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 6000);
    this.cameraMode = 0;
    this.cameraModes = ["Persecución", "Primera persona", "Lateral", "Dron"];

    // luces
    this.scene.add(new THREE.HemisphereLight("#e6f0fc", "#7d8258", 1.5));
    this.sun = new THREE.DirectionalLight("#fff1d8", 2.5);
    this.sun.castShadow = true;
    const mobile = matchMedia("(pointer: coarse)").matches;
    this.sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    const sc = this.sun.shadow.camera;
    // cubre al ciclista y los árboles cercanos a la carretera
    sc.left = -35; sc.right = 35; sc.top = 35; sc.bottom = -35; sc.near = 1; sc.far = 220;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    this.sunOffset = new THREE.Vector3(60, 95, 35);

    this._buildSky();
    this.rider = new Rider();
    this.scene.add(this.rider.group);

    this.routeGroup = new THREE.Group();
    this.scene.add(this.routeGroup);
    this.tiles = new Map();
    this.tileQueue = [];
    this.tileSize = 800;
    this.tileRes = 64;
    this.tileRadius = 2;

    this.plantGeo = { near: plantGeometry(3), far: plantGeometry(2) };
    this.rockGeo = new THREE.DodecahedronGeometry(0.8, 1).scale(1, 0.6, 1.2).translate(0, 0.2, 0);
    jitter(this.rockGeo, 0.22, 4);
    this.rockMat = new THREE.MeshLambertMaterial({ color: "#a9a59c" });
    // hasta que llega la foto no se pintan (serían rectángulos blancos)
    this.plantMat = usePlantCells(new THREE.MeshLambertMaterial({ alphaTest: 0.38, side: THREE.DoubleSide, visible: false }));
    this.plantDepth = usePlantCells(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.38, side: THREE.DoubleSide }));
    this.ground = { tGrass: { value: flatTexture(145, 135, 93) }, tRock: { value: flatTexture(79, 73, 69) } };
    this.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.terrainMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.ground);
      sh.vertexShader = "varying vec3 vWp; varying vec3 vWn;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vWp = position; vWn = normal;");
      sh.fragmentShader = "uniform sampler2D tGrass, tRock; varying vec3 vWp; varying vec3 vWn;\n" + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
        // dos escalas de la misma foto para que no se note la repetición
        vec3 gr = (texture2D(tGrass, vWp.xz / 5.0).rgb * 0.6 + texture2D(tGrass, vWp.zx / 37.0).rgb * 0.4) / vec3(0.568, 0.53, 0.366);
        vec3 an = abs(normalize(vWn));
        vec3 side = mix(texture2D(tRock, vWp.xy / 9.0).rgb, texture2D(tRock, vWp.zy / 9.0).rgb, smoothstep(0.35, 0.65, an.x / (an.x + an.z + 0.001)));
        vec3 rk = (side * 0.6 + texture2D(tRock, vWp.xz / 53.0).rgb * 0.4) / vec3(0.309, 0.288, 0.272);
        float st = smoothstep(0.1, 0.28, 1.0 - normalize(vWn).y);
        vec3 det = mix(gr * mix(vec3(1.0), gr, 0.6) * 0.82, rk, st);
        // la nieve y la tierra clara no se tiñen con el verde de la foto
        diffuseColor.rgb *= mix(det, vec3(dot(det, vec3(0.3333)) * 0.4 + 0.6), smoothstep(0.35, 0.7, vColor.b));`);
    };
    this._loadPhotos();
    this.farRes = 32;

    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camInit = false;

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  /** Fotos del cielo, el suelo y las plantas: la escena funciona sin ellas y mejora cuando llegan */
  _loadPhotos() {
    const aniso = Math.min(matchMedia("(pointer: coarse)").matches ? 3 : 8, this.renderer.capabilities.getMaxAnisotropy());
    const fail = (e) => console.warn(e.message);
    photoTexture("sky.jpg", { mip: false }).then((t) => { t.wrapT = THREE.ClampToEdgeWrapping; const u = this.sky.material.uniforms; u.map.value = t; u.has.value = 1; }).catch(fail);
    photoTexture("grass.jpg").then((t) => { t.anisotropy = aniso; this.ground.tGrass.value = t; }).catch(fail);
    photoTexture("rock.jpg").then((t) => { this.ground.tRock.value = t; if (this._wallMat) { this._wallMat.map = t; this._wallMat.needsUpdate = true; } }).catch(fail);
    photoTexture("plants.webp", { repeat: false }).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      for (const m of [this.plantMat, this.plantDepth]) { m.map = t; m.visible = true; m.needsUpdate = true; }
    }).catch(fail);
    Promise.all([loadImage("asphalt.jpg"), loadImage("verge.jpg")]).then((im) => {
      this._roadImgs = im;
      if (this._roadTex) { drawRoad(this._roadTex.image, ...im); this._roadTex.needsUpdate = true; }
    }).catch(fail);
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(5000, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        horizon: { value: new THREE.Color("#c3d1df").convertLinearToSRGB() }, top: { value: new THREE.Color("#3f80cf").convertLinearToSRGB() },
        map: { value: null }, has: { value: 0 },
      },
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ",
      // foto panorámica de medio cielo; el sol de la foto (u≈0,6) coincide con la luz de la escena
      fragmentShader: `uniform vec3 horizon, top; uniform sampler2D map; uniform float has; varying vec3 vP;
        void main(){
          vec3 d = normalize(vP);
          float e = asin(clamp(d.y, 0.0, 1.0)) / 1.5707963;
          vec3 c = mix(horizon, top, pow(clamp(d.y * 2.2, 0.0, 1.0), 0.7));
          if (has > 0.5) c = pow(texture2D(map, vec2(fract(atan(d.z, d.x) / 6.2831853 + 0.516), e)).rgb, vec3(0.86));
          gl_FragColor = vec4(mix(horizon, c, smoothstep(0.0, 0.09, e)), 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -2;
    this.scene.add(this.sky);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // vista casi cuadrada (móvil en vertical): bajamos el encuadre para que se vea más cielo y montaña
    if (w / h < 1.1) this.camera.setViewOffset(w, h, 0, -h * 0.14, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  nextCamera() {
    this.cameraMode = (this.cameraMode + 1) % this.cameraModes.length;
    this._camInit = false;
    return this.cameraModes[this.cameraMode];
  }

  // --- coordenadas: x = este, z = -norte, y = altitud relativa
  _p(d, lift = 0) {
    const r = this.route;
    return new THREE.Vector3(r.xAt(d), r.eleAt(d) - this.eleBase + lift, -r.yAt(d));
  }

  setRoute(route) {
    this.route = route;
    this.eleBase = route.minEle;
    // limpiar lo anterior
    for (const t of this.tiles.values()) this._disposeTile(t);
    this.tiles.clear();
    this.tileQueue = [];
    this._center = null;
    // liberar geometrías, materiales y texturas de la ruta anterior (si no, la memoria de vídeo crece en cada cambio de ruta)
    this.routeGroup.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); }
    });
    this.scene.remove(this.routeGroup);
    this.routeGroup = new THREE.Group();
    this.scene.add(this.routeGroup);

    this.hillAmp = Math.max(25, Math.min(140, 25 + (route.maxEle - route.minEle) * 0.25));
    this._buildIndex();
    this._buildRoad();
    this._buildRoadside();
    this._camInit = false;
  }

  _buildIndex() {
    // índice espacial de puntos de la ruta (cada 10 m) para el terreno
    const r = this.route;
    this.cell = 100;
    this.index = new Map();
    const every = Math.max(1, Math.round(10 / r.step));
    for (let i = 0; i < r.n; i += every) {
      const x = r.x[i], z = -r.y[i];
      const key = `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
      if (!this.index.has(key)) this.index.set(key, []);
      this.index.get(key).push(i);
    }
    // puntos gruesos para zonas lejos de la ruta
    this.coarse = [];
    const ce = Math.max(1, Math.round(250 / r.step));
    for (let i = 0; i < r.n; i += ce) this.coarse.push(i);
  }

  _buildRoad() {
    const r = this.route;
    const half = 5.2; // 10,4 m: 7 m de asfalto y arcenes
    const n = r.n;
    const pos = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2);
    const idx = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      let dx = r.x[b] - r.x[a], dz = -(r.y[b] - r.y[a]);
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const nx = -dz, nz = dx; // perpendicular
      const y = r.ele[i] - this.eleBase + 0.25;
      pos.set([r.x[i] + nx * half, y, -r.y[i] + nz * half, r.x[i] - nx * half, y, -r.y[i] - nz * half], i * 6);
      const v = (i * r.step) / 12;
      uv.set([0, v, 1, v], i * 4);
      if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 1024;
    drawRoad(cv, ...(this._roadImgs || []));
    const tex = this._roadTex = new THREE.CanvasTexture(cv);
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // el orden de los vértices depende del sentido: dibujamos las dos caras
    mat.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.routeGroup.add(mesh);

    // muro de piedra bajo los dos bordes: sujeta la calzada donde una herradura pasa por encima de otra
    const wp = new Float32Array(n * 4 * 3), wn = new Float32Array(n * 4 * 3), wu = new Float32Array(n * 4 * 2), wi = [];
    for (let i = 0; i < n; i++) {
      for (let e = 0; e < 2; e++) {
        const o = i * 6 + e * 3, q = i * 6 + (1 - e) * 3, x = pos[o], y = pos[o + 1] - 0.04, z = pos[o + 2];
        const nx = (x - pos[q]) / (2 * half), nz = (z - pos[q + 2]) / (2 * half), v = i * 4 + e * 2;
        wp.set([x, y, z, x - nx * 0.6, y - 11, z - nz * 0.6], v * 3);
        wn.set([nx, 0, nz, nx, 0, nz], v * 3);
        wu.set([(i * r.step) / 5, 0, (i * r.step) / 5, 2.2], v * 2);
        if (i < n - 1) wi.push(v, v + 1, v + 4, v + 1, v + 5, v + 4);
      }
    }
    const wall = new THREE.BufferGeometry();
    wall.setAttribute("position", new THREE.BufferAttribute(wp, 3));
    wall.setAttribute("normal", new THREE.BufferAttribute(wn, 3));
    wall.setAttribute("uv", new THREE.BufferAttribute(wu, 2));
    wall.setIndex(wi);
    this.routeGroup.add(new THREE.Mesh(wall, new THREE.MeshLambertMaterial({ map: this.ground.tRock.value, color: "#ffffff", emissive: "#2b2925", side: THREE.DoubleSide })));
    this._wallMat = this.routeGroup.children[this.routeGroup.children.length - 1].material;
  }

  _buildRoadside() {
    const r = this.route;
    // quitamiedos: en tramos de montaña (pendiente o curvas) por el lado que cae al valle
    const STEP = 4, ns = Math.floor(r.total / STEP);
    const side = new Int8Array(ns + 1);
    for (let k = 0; k <= ns; k += 5) {
      const d = k * STEP;
      const g = Math.abs(r.eleAt(Math.min(r.total, d + 100)) - r.eleAt(Math.max(0, d - 100))) / 200;
      let dh = r.headingAt(Math.min(r.total, d + 30), 5) - r.headingAt(Math.max(0, d - 30), 5);
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      if (g < 0.035 && Math.abs(dh) < 0.45) continue;
      const h = r.headingAt(d, 5), p = this._p(d);
      const cand = this._nearIdx(p.x, p.z);
      const hl = this._heightAt(p.x - Math.cos(h) * 140, p.z - Math.sin(h) * 140, cand).h;
      const hr = this._heightAt(p.x + Math.cos(h) * 140, p.z + Math.sin(h) * 140, cand).h;
      const sd = hl < hr ? -1 : 1;
      for (let j = Math.max(0, k - 3); j <= Math.min(ns, k + 3); j++) side[j] = sd;
    }
    const rail = [], railIdx = [], postsRail = [];
    const m = new THREE.Matrix4();
    for (let k = 0; k <= ns; k++) {
      if (!side[k]) continue;
      const d = k * STEP, h = r.headingAt(d, 4), p = this._p(d);
      const ox = Math.cos(h) * 6.0 * side[k], oz = Math.sin(h) * 6.0 * side[k];
      // sin quitamiedos donde pisaría la otra rampa de la herradura
      const rx = p.x + ox, rz = p.z + oz;
      let clash = false;
      for (let q = -200; q <= 200 && !clash; q += 4) {
        if (Math.abs(q) < 16 || d + q < 0 || d + q > r.total) continue;
        const o = this._p(d + q);
        clash = (o.x - rx) ** 2 + (o.z - rz) ** 2 < 36;
      }
      if (clash) { side[k] = 0; continue; }
      const v = rail.length / 3;
      rail.push(p.x + ox, p.y + 0.42, p.z + oz, p.x + ox, p.y + 0.78, p.z + oz);
      if (k > 0 && side[k - 1] === side[k]) railIdx.push(v - 2, v - 1, v, v - 1, v + 1, v);
      postsRail.push([p.x + ox, p.y, p.z + oz]);
    }
    if (rail.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(rail, 3));
      geo.setIndex(railIdx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: "#c3c9cf", side: THREE.DoubleSide, emissive: "#30363c" }));
      mesh.castShadow = true;
      const pg = new THREE.BoxGeometry(0.1, 0.8, 0.1).translate(0, 0.4, 0);
      const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: "#8f969c" }), postsRail.length);
      postsRail.forEach((q, i) => { m.makeTranslation(q[0], q[1], q[2]); pm.setMatrixAt(i, m); });
      this.routeGroup.add(mesh, pm);
    }

    // postes reflectantes cada 25 m alternando lados (donde no hay quitamiedos)
    const spots = [];
    for (let k = 0; k * 25 + 10 < r.total; k++) {
      const d = k * 25 + 10, sd = k % 2 ? 1 : -1;
      if (side[Math.round(d / STEP)] === sd) continue;
      spots.push([d, sd]);
    }
    const count = spots.length;
    const postGeo = new THREE.BoxGeometry(0.12, 1.0, 0.12).translate(0, 0.5, 0);
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: "#f4f4f4" }), Math.max(1, count));
    const bandGeo = new THREE.BoxGeometry(0.13, 0.12, 0.13).translate(0, 0.82, 0);
    const bands = new THREE.InstancedMesh(bandGeo, new THREE.MeshBasicMaterial({ color: "#ff8f00" }), Math.max(1, count));
    posts.count = bands.count = count;
    spots.forEach(([d, sd], k) => {
      const h = r.headingAt(d, 5);
      const p = this._p(d);
      p.x += Math.cos(h) * 6.2 * sd;
      p.z += Math.sin(h) * 6.2 * sd;
      m.makeTranslation(p.x, p.y, p.z);
      posts.setMatrixAt(k, m);
      bands.setMatrixAt(k, m);
    });
    this.routeGroup.add(posts, bands);

    // hitos kilométricos
    for (let km = 1; km * 1000 < r.total; km++) {
      const d = km * 1000;
      const h = r.headingAt(d, 5);
      const p = this._p(d);
      const sp = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 0.7),
        new THREE.MeshBasicMaterial({ map: textSprite(`km ${km}`), side: THREE.DoubleSide }),
      );
      sp.position.set(p.x + Math.cos(h) * 7, p.y + 1.6, p.z + Math.sin(h) * 7);
      sp.rotation.y = -h;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6), new THREE.MeshLambertMaterial({ color: "#777" }));
      pole.position.set(sp.position.x, p.y + 0.8, sp.position.z);
      this.routeGroup.add(sp, pole);
    }

    // arcos de salida y meta
    const arch = (d, text, color) => {
      const h = r.headingAt(d, 5);
      const p = this._p(d);
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ color });
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 0.5), mat);
        post.position.set(s * 6.5, 3, 0);
        g.add(post);
      }
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(13.5, 1.6, 0.3),
        [mat, mat, mat, mat,
          new THREE.MeshBasicMaterial({ map: textSprite(text, { bg: color, fg: "#fff", w: 1024, h: 128, font: "bold 90px system-ui" }) }),
          new THREE.MeshBasicMaterial({ map: textSprite(text, { bg: color, fg: "#fff", w: 1024, h: 128, font: "bold 90px system-ui" }) })],
      );
      banner.position.set(0, 6, 0);
      g.add(banner);
      g.position.copy(p);
      g.rotation.y = -h;
      this.routeGroup.add(g);
    };
    arch(Math.min(5, r.total), "SALIDA", "#1565c0");
    arch(r.total - 1, "META", "#c62828");
  }

  // --- terreno por baldosas alrededor del ciclista
  _heightAt(x, z, cand) {
    const r = this.route;
    let best = Infinity, bi = -1;
    for (const i of cand) {
      const dx = r.x[i] - x, dz = -r.y[i] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; }
    }
    const d = Math.sqrt(best);
    // altura base: media ponderada de los tramos cercanos (evita paredes en las curvas de herradura)
    let base = r.ele[bi] - this.eleBase;
    if (d > 6) {
      const lim = (d + 120) * (d + 120);
      let sw = 0, sh = 0;
      for (const i of cand) {
        const dx = r.x[i] - x, dz = -r.y[i] - z;
        const d2 = dx * dx + dz * dz;
        if (d2 > lim) continue;
        const w = Math.exp(-(Math.sqrt(d2) - d) / 35);
        sw += w; sh += w * r.ele[i];
      }
      const blend = smoothstep(6, 40, d);
      base = base * (1 - blend) + (sh / sw - this.eleBase) * blend;
    }
    const f = smoothstep(9, 260, d);
    const big = fbm(x / 650, z / 650, 4);
    const small = fbm(x / 90 + 17, z / 90 - 5, 3);
    const h = base - 0.5 + f * (this.hillAmp * (big * 0.9 + 0.3) + small * 6) + (1 - f) * small * 0.3;
    return { h, d };
  }

  _nearIdx(x, z) {
    const out = [], R = 3;
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const l = this.index.get(`${cx + i},${cz + j}`);
      if (l) for (const k of l) out.push(k);
    }
    return out.length ? out : this.coarse;
  }

  _candidates(tx, tz) {
    const s = this.tileSize, margin = 450;
    const x0 = tx * s - margin, x1 = (tx + 1) * s + margin;
    const z0 = tz * s - margin, z1 = (tz + 1) * s + margin;
    const out = [];
    for (let cx = Math.floor(x0 / this.cell); cx <= Math.floor(x1 / this.cell); cx++) {
      for (let cz = Math.floor(z0 / this.cell); cz <= Math.floor(z1 / this.cell); cz++) {
        const list = this.index.get(`${cx},${cz}`);
        if (list) for (const i of list) out.push(i);
      }
    }
    return out.length ? out : this.coarse;
  }

  /** Baldosa de terreno. `res` = divisiones por lado; las lejanas van con menos detalle y sin matorrales */
  _buildTile(tx, tz, res = this.tileRes) {
    const s = this.tileSize, far = res < this.tileRes;
    const cand = this._candidates(tx, tz);
    const geo = new THREE.PlaneGeometry(s, s, res, res);
    geo.rotateX(-Math.PI / 2);
    geo.translate(tx * s + s / 2, 0, tz * s + s / 2);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const dists = new Float32Array(pos.count);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const { h, d } = this._heightAt(x, z, cand);
      pos.setY(i, h);
      dists[i] = d;
    }
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const absEle = pos.getY(i) + this.eleBase;
      const slope = 1 - nrm.getY(i);
      const n = fbm(x / 140, z / 140, 3);
      // hierba → tierra seca → roca → nieve
      c.setHSL(0.225 + n * 0.06, 0.4 + n * 0.12, 0.27 + n * 0.1);
      if (absEle > 1400) c.lerp(TC.dry, smoothstep(1400, 1900, absEle));
      if (slope > 0.12) c.lerp(TC.rock, smoothstep(0.12, 0.32, slope));
      if (absEle > 2550) c.lerp(TC.snow, smoothstep(2550, 2950, absEle + n * 160) * (1 - slope));
      if (dists[i] < 14) c.lerp(TC.dirt, 1 - dists[i] / 14);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(withSkirt(geo, res), this.terrainMat);
    mesh.receiveShadow = true;

    // plantas: árboles por manchas de bosque; matorral, hierba y piedras pegados a la carretera
    const rnd = seeded(tx * 7919 + tz * 104729 + 13);
    const plants = [], rocks = [];
    const plant = (kind, x, y, z, sc) => { const v = rnd(); plants.push({ cell: PLANT[kind][v < 0.5 ? 0 : 1], x, y, z, sc, rot: rnd() * 6.28, c: v }); };
    const tree = (x, z, h, pineBias) => {
      const pine = pineBias || h + this.eleBase > 900 ? rnd() < 0.85 : rnd() < 0.3;
      if (pine) plant("fir", x, h, z, 6 + rnd() * 7); else plant("tree", x, h, z, 7 + rnd() * 4.5);
    };
    for (let k = 0, n = 0, max = far ? 200 : 420; k < 1000 && n < max; k++) {
      const x = tx * s + rnd() * s, z = tz * s + rnd() * s;
      const forest = fbm(x / 300 + 40, z / 300 - 7, 3);
      if (forest < -0.05 && rnd() > 0.15) continue;
      const { h, d } = this._heightAt(x, z, cand);
      if (d < 12 || h + this.eleBase > 2000) continue;
      tree(x, z, h, forest > 0.15); n++;
    }
    const r = this.route, x0 = tx * s, z0 = tz * s;
    const every = Math.max(1, Math.round(4 / r.step));
    for (let i = far ? r.n : 0; i < r.n; i += every) {
      const x = r.x[i], z = -r.y[i];
      if (x < x0 || x >= x0 + s || z < z0 || z >= z0 + s) continue;
      const a = Math.max(0, i - 2), b = Math.min(r.n - 1, i + 2);
      let dx = r.x[b] - r.x[a], dz = -(r.y[b] - r.y[a]);
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      for (const side of [-1, 1]) {
        const spot = (off) => {
          const px = x - dz * off * side + dx * (rnd() - 0.5) * 6, pz = z + dx * off * side + dz * (rnd() - 0.5) * 6;
          return { px, pz, ...this._heightAt(px, pz, cand) };
        };
        for (let q = 0; q < 5; q++) {
          const g = spot(5.6 + rnd() * rnd() * 14);
          if (g.d > 5.3 && g.h + this.eleBase < 2700) plant("grass", g.px, g.h, g.pz, 0.4 + rnd() * 0.65);
        }
        if (rnd() < 0.72) continue;
        const { px, pz, h, d } = spot(8 + rnd() * rnd() * 40);
        const alt = h + this.eleBase;
        if (d < 7.5 || alt > 2300) continue;
        const k = rnd();
        if (alt > 1700 || k < 0.15) rocks.push({ x: px, y: h, z: pz, sc: 0.3 + rnd() * 0.9, rot: rnd() * 6.28 });
        else if (k < 0.75) plant("bush", px, h, pz, 1.4 + rnd() * 2);
        else if (d > 10) tree(px, pz, h, false);
      }
    }

    const group = new THREE.Group();
    group.userData.res = res;
    group.add(mesh);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), cc = new THREE.Color();
    const place = (list, geo, mat, sink) => {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((t, i) => {
        q.setFromAxisAngle(_up, t.rot); sv.setScalar(t.sc); pv.set(t.x, t.y - t.sc * sink, t.z);
        im.setMatrixAt(i, m.compose(pv, q, sv));
      });
      im.castShadow = !far;
      group.add(im);
      return im;
    };
    if (plants.length) {
      const geo = (far ? this.plantGeo.far : this.plantGeo.near).clone();
      const cells = new Float32Array(plants.length * 2);
      plants.forEach((t, i) => { cells[i * 2] = (t.cell % 4) * 0.25; cells[i * 2 + 1] = t.cell < 4 ? 0.5 : 0; });
      geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
      const im = place(plants, geo, this.plantMat, 0.03);
      im.customDepthMaterial = this.plantDepth;
      im.userData.ownGeo = true;
      // cada planta con un tono algo distinto
      plants.forEach((t, i) => im.setColorAt(i, cc.setRGB(0.85 + t.c * 0.3, 0.92 + ((t.rot * 7) % 1) * 0.2, 0.8 + t.c * 0.15)));
    }
    if (rocks.length) place(rocks, this.rockGeo, this.rockMat, 0.15);
    return group;
  }

  _disposeTile(t) {
    this.scene.remove(t);
    t.traverse((o) => {
      if (o.isInstancedMesh) { if (o.userData.ownGeo) o.geometry.dispose(); o.dispose(); }
      else if (o.isMesh && o.geometry) o.geometry.dispose();
    });
  }

  _updateTiles(px, pz) {
    const s = this.tileSize, R = this.tileRadius;
    const cx = Math.floor(px / s), cz = Math.floor(pz / s);
    const center = `${cx},${cz}`;
    if (center !== this._center) {
      // solo al cambiar de baldosa: qué hace falta y con cuánto detalle
      this._center = center;
      const want = new Map();
      for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
        want.set(`${cx + dx},${cz + dz}`, Math.max(Math.abs(dx), Math.abs(dz)) <= 1 ? this.tileRes : this.farRes);
      }
      for (const [k, t] of this.tiles) if (!want.has(k)) { this._disposeTile(t); this.tiles.delete(k); }
      this.tileQueue = [...want].filter(([k, res]) => !this.tiles.has(k) || this.tiles.get(k).userData.res < res)
        .map(([k, res]) => { const [tx, tz] = k.split(",").map(Number); return { k, tx, tz, res, d: Math.abs(tx - cx) + Math.abs(tz - cz) }; })
        .sort((a, b) => a.d - b.d);
    }
    // una baldosa por fotograma para no dar tirones (tres al principio)
    const budget = this.tiles.size < 4 ? 3 : 1;
    for (let i = 0; i < budget && this.tileQueue.length; i++) {
      const { k, tx, tz, res } = this.tileQueue.shift();
      const t = this._buildTile(tx, tz, res);
      const old = this.tiles.get(k);
      if (old) this._disposeTile(old);
      this.tiles.set(k, t);
      this.scene.add(t);
    }
  }

  /** Baja o sube la resolución si el aparato no llega a 50 fps (o le sobra) */
  _adapt(dt) {
    const a = (this._ad ??= { t: 0, n: 0, sum: 0, base: this.renderer.getPixelRatio(), pr: this.renderer.getPixelRatio(), good: 0 });
    if (dt <= 0 || dt > 0.25) return;
    a.t += dt; a.n++; a.sum += dt;
    if (a.t < 2) return;
    const avg = a.sum / a.n;
    a.t = a.n = a.sum = 0;
    let pr = a.pr;
    if (avg > 0.022 && pr > 0.75) { pr = Math.max(0.75, pr - 0.25); a.good = 0; }
    else if (avg < 0.0175 && pr < a.base && ++a.good >= 4) { pr = Math.min(a.base, pr + 0.25); a.good = 0; }
    if (pr !== a.pr) { a.pr = pr; this.renderer.setPixelRatio(pr); this.resize(); }
  }

  /** Rival fantasma: distancia en metros (null para quitarlo) */
  setGhost(d) { this.ghostDist = d; }

  _updateGhost(dt, dist) {
    const gd = this.ghostDist;
    const show = gd != null && this.route && Math.abs(gd - dist) < 400;
    if (!show) { if (this.ghost) this.ghost.group.visible = false; return; }
    if (!this.ghost) {
      this.ghost = new Rider("#7fd3ff");
      this.ghost.group.traverse((o) => {
        if (!o.material) return;
        o.material = o.material.clone();
        o.material.transparent = true;
        o.material.opacity = 0.42;
        o.material.depthWrite = false;
        o.material.color?.set("#9fdcff");
        o.material.emissive?.set("#1d4f73");
      });
      this.scene.add(this.ghost.group);
    }
    const r = this.route;
    const d = Math.max(0, Math.min(r.total, gd));
    const h = r.headingAt(d, 4);
    const p = this._p(d, 0.25), a = this._p(d + 2.5, 0.25);
    // carril de al lado (más al centro de la carretera)
    p.x += Math.cos(h) * 0.7; p.z += Math.sin(h) * 0.7;
    a.x += Math.cos(h) * 0.7; a.z += Math.sin(h) * 0.7;
    const g = this.ghost.group;
    g.visible = true;
    g.position.copy(p);
    g.lookAt(a);
    const v = this._ghostLast != null ? Math.max(0, (gd - this._ghostLast) / Math.max(dt, 1e-3)) : 0;
    this._ghostLast = gd;
    this.ghost.animate(dt, v > 0.5 ? 85 : 0, v);
  }

  /** Llamar en cada fotograma */
  update(dt, dist, speed, cadence) {
    this._adapt(dt);
    if (!this.route) { this.renderer.render(this.scene, this.camera); return; }
    const r = this.route;
    const pos = this._p(dist, 0.25);
    // el ciclista va por el carril derecho
    const h = r.headingAt(dist, 4);
    pos.x += Math.cos(h) * 1.8;
    pos.z += Math.sin(h) * 1.8;
    const ahead = this._p(dist + 2.5, 0.25);
    ahead.x += Math.cos(h) * 1.8;
    ahead.z += Math.sin(h) * 1.8;
    const rg = this.rider.group;
    rg.position.copy(pos);
    rg.lookAt(ahead);
    this.rider.animate(dt, cadence, speed);
    this._updateGhost(dt, dist);

    this._updateTiles(pos.x, pos.z);

    // cámara
    const fwd = new THREE.Vector3().subVectors(ahead, pos).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, _up).normalize();
    let camPos, look;
    switch (this.cameraMode) {
      case 1: { // primera persona
        camPos = pos.clone().addScaledVector(fwd, 0.5).add(new THREE.Vector3(0, 1.6, 0));
        look = this._p(dist + 25, 1.4); look.x += Math.cos(h) * 1.8; look.z += Math.sin(h) * 1.8;
        break;
      }
      case 2: // lateral
        camPos = pos.clone().addScaledVector(right, 4.5).addScaledVector(fwd, 1.5).add(new THREE.Vector3(0, 1.3, 0));
        look = pos.clone().add(new THREE.Vector3(0, 0.9, 0));
        break;
      case 3: { // dron
        const back = this._p(Math.max(0, dist - 45));
        camPos = back.add(new THREE.Vector3(0, 32, 0)).addScaledVector(right, 10);
        look = this._p(dist + 40);
        break;
      }
      default: { // persecución
        let back;
        if (dist >= 6) {
          back = this._p(dist - 6, 0);
          back.x += Math.cos(h) * 1.8; back.z += Math.sin(h) * 1.8;
        } else {
          back = pos.clone().addScaledVector(new THREE.Vector3(fwd.x, 0, fwd.z).normalize(), -6);
        }
        camPos = back.add(new THREE.Vector3(0, 2.3, 0));
        camPos.y = Math.max(camPos.y, pos.y + 1.6);
        look = this._p(dist + 10, 1.1); look.x += Math.cos(h) * 1.8; look.z += Math.sin(h) * 1.8;
      }
    }
    // la vista lateral y en primera persona no esconden al ciclista; en primera persona sí
    rg.visible = this.cameraMode !== 1;
    // al saltar a otro kilómetro la cámara no cruza la montaña: aparece allí
    if (this._camPos.distanceToSquared(camPos) > 150 * 150) this._camInit = false;
    if (!this._camInit) { this._camPos.copy(camPos); this._camLook.copy(look); this._camInit = true; }
    const k = 1 - Math.exp(-dt * (this.cameraMode === 1 ? 20 : 5));
    this._camPos.lerp(camPos, k);
    this._camLook.lerp(look, k);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);

    // cielo y sol siguen a la cámara
    this.sky.position.copy(this.camera.position);
    this.sun.position.copy(pos).add(this.sunOffset);
    this.sun.target.position.copy(pos);

    this.renderer.render(this.scene, this.camera);
  }
}
