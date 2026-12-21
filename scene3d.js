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

// ---------- texturas dibujadas en canvas ----------
function roadTexture() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 512;
  const g = c.getContext("2d");
  // arcén de tierra
  g.fillStyle = "#8a7a5c"; g.fillRect(0, 0, 256, 512);
  // asfalto con grano
  g.fillStyle = "#3d3f42"; g.fillRect(30, 0, 196, 512);
  for (let i = 0; i < 6000; i++) {
    const v = 50 + Math.random() * 40;
    g.fillStyle = `rgba(${v},${v},${v + 4},0.5)`;
    g.fillRect(30 + Math.random() * 196, Math.random() * 512, 1.5, 1.5);
  }
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(${110 + Math.random() * 40},${95 + Math.random() * 30},70,0.6)`;
    g.fillRect(Math.random() < 0.5 ? Math.random() * 30 : 226 + Math.random() * 30, Math.random() * 512, 2, 2);
  }
  // líneas de borde
  g.fillStyle = "#e9e9e2"; g.fillRect(36, 0, 6, 512); g.fillRect(214, 0, 6, 512);
  // línea central discontinua
  g.fillStyle = "#e9e9e2"; g.fillRect(125, 0, 6, 200);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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

function mountainsTexture() {
  const c = document.createElement("canvas");
  c.width = 2048; c.height = 256;
  const g = c.getContext("2d");
  const layer = (color, base, amp, freq, seed) => {
    g.fillStyle = color;
    g.beginPath(); g.moveTo(0, 256);
    for (let x = 0; x <= 2048; x += 4) {
      const y = base - amp * (0.6 * Math.abs(fbm(x / freq + seed, seed, 5)) + 0.4 * (fbm(x / (freq * 3) + seed, 1, 3) + 0.5));
      g.lineTo(x, y);
    }
    g.lineTo(2048, 256); g.closePath(); g.fill();
  };
  layer("#a9bccb", 200, 160, 180, 3);
  layer("#8fa79a", 230, 110, 120, 9);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- utilidades geométricas ----------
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
    const frameMat = new THREE.MeshStandardMaterial({ color: "#1e88e5", metalness: 0.4, roughness: 0.4 });
    this.frameMat = frameMat;
    const darkMat = new THREE.MeshStandardMaterial({ color: "#222", roughness: 0.8 });
    const skinMat = new THREE.MeshStandardMaterial({ color: "#e0ac85", roughness: 0.8 });
    this.jerseyMat = new THREE.MeshStandardMaterial({ color: jersey, roughness: 0.7 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: "#151515", roughness: 0.9 });
    const unitCyl = (r, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10), mat);
      m.castShadow = true;
      this.group.add(m);
      return m;
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    // ruedas (el ciclista mira hacia +Z)
    this.wheels = [];
    for (const z of [0.52, -0.5]) {
      const w = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.018, 8, 40), darkMat);
      tire.castShadow = true;
      w.add(tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 8), frameMat);
      hub.rotation.x = Math.PI / 2; w.add(hub);
      for (let k = 0; k < 3; k++) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.64, 0.01), frameMat);
        s.rotation.z = (k * Math.PI) / 3; w.add(s);
      }
      w.rotation.y = Math.PI / 2;
      w.position.set(0, 0.335, z);
      this.group.add(w);
      this.wheels.push(w);
    }
    // cuadro
    const bb = V(0, 0.3, -0.02), seat = V(0, 0.78, -0.2), head = V(0, 0.72, 0.42), headTop = V(0, 0.84, 0.4);
    const rearAx = V(0, 0.335, -0.5), frontAx = V(0, 0.335, 0.52);
    for (const [a, b] of [[bb, seat], [bb, head], [seat, headTop], [bb, rearAx], [seat, rearAx], [head, frontAx], [headTop, head]]) {
      placeTube(unitCyl(0.018, frameMat), a, b);
    }
    placeTube(unitCyl(0.012, darkMat), seat, V(0, 0.92, -0.24));                  // tija
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.26), darkMat);
    saddle.position.set(0, 0.94, -0.23); this.group.add(saddle);
    placeTube(unitCyl(0.014, darkMat), headTop, V(0, 0.9, 0.5));                  // potencia
    placeTube(unitCyl(0.013, darkMat), V(-0.21, 0.9, 0.5), V(0.21, 0.9, 0.5));     // manillar
    this.bb = bb;

    // cuerpo
    this.hip = V(0, 1.0, -0.2);
    const shoulder = V(0, 1.38, 0.24);
    placeTube(unitCyl(0.15, this.jerseyMat), this.hip, shoulder);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skinMat);
    headM.position.set(0, 1.55, 0.36); headM.castShadow = true; this.group.add(headM);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), this.jerseyMat);
    helmet.position.set(0, 1.57, 0.34); helmet.scale.set(1, 0.9, 1.25); this.group.add(helmet);
    for (const s of [-1, 1]) {
      const sh = V(s * 0.17, 1.36, 0.22), elbow = V(s * 0.2, 1.12, 0.38), hand = V(s * 0.2, 0.92, 0.5);
      placeTube(unitCyl(0.045, this.jerseyMat), sh, elbow);
      placeTube(unitCyl(0.038, skinMat), elbow, hand);
    }
    // piernas (se animan)
    this.legs = [-1, 1].map((s) => ({
      side: s,
      thigh: unitCyl(0.065, shortsMat),
      shin: unitCyl(0.045, skinMat),
      crank: unitCyl(0.012, frameMat),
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
      placeTube(leg.thigh, hip, knee);
      placeTube(leg.shin, knee, pedal);
      placeTube(leg.crank, new THREE.Vector3(x * 0.7, this.bb.y, this.bb.z), pedal);
    }
  }

  animate(dt, cadence, speed) {
    this.crankAngle -= (cadence / 60) * Math.PI * 2 * dt;
    this.wheelAngle -= (speed / 0.335) * dt;
    for (const w of this.wheels) w.rotation.x = this.wheelAngle;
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
    const horizon = new THREE.Color("#c9dcea");
    this.scene.background = horizon;
    this.scene.fog = new THREE.Fog(horizon, 300, 2100);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 6000);
    this.cameraMode = 0;
    this.cameraModes = ["Persecución", "Primera persona", "Lateral", "Dron"];

    // luces
    this.scene.add(new THREE.HemisphereLight("#dfefff", "#5d6b3a", 1.1));
    this.sun = new THREE.DirectionalLight("#fff4e0", 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 120;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    this.sunOffset = new THREE.Vector3(40, 70, 25);

    this._buildSky();
    this.rider = new Rider();
    this.scene.add(this.rider.group);

    this.routeGroup = new THREE.Group();
    this.scene.add(this.routeGroup);
    this.tiles = new Map();
    this.tileQueue = [];
    this.tileSize = 800;
    this.tileRes = 80;
    this.tileRadius = 2;

    this.treeGeo = {
      trunk: new THREE.CylinderGeometry(0.18, 0.25, 2.2, 6).translate(0, 1.1, 0),
      cone: new THREE.ConeGeometry(1.6, 5, 7).translate(0, 4.5, 0),
      round: new THREE.IcosahedronGeometry(2.2, 0).translate(0, 3.6, 0),
    };
    this.treeMat = {
      trunk: new THREE.MeshLambertMaterial({ color: "#5b4027" }),
      pine: new THREE.MeshLambertMaterial({ color: "#2f5d34", flatShading: true }),
      leaf: new THREE.MeshLambertMaterial({ color: "#5f8a3a", flatShading: true }),
    };
    this.terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });

    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camInit = false;

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  _buildSky() {
    const geo = new THREE.SphereGeometry(5000, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color("#4f8fd6") }, bottom: { value: new THREE.Color("#c9dcea") } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ",
      fragmentShader: "uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*2.2,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.7)),1.0);} ",
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -2;
    this.scene.add(this.sky);

    const mt = mountainsTexture();
    mt.repeat.set(3, 1);
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(3200, 3200, 700, 64, 1, true),
      new THREE.MeshBasicMaterial({ map: mt, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    ring.renderOrder = -1;
    this.mountains = ring;
    this.scene.add(ring);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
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
    this.routeGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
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
    const tex = roadTexture();
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const mat = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // el orden de los vértices depende del sentido: dibujamos las dos caras
    mat.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.routeGroup.add(mesh);
  }

  _buildRoadside() {
    const r = this.route;
    // postes reflectantes cada 25 m alternando lados
    const count = Math.floor(r.total / 25);
    const postGeo = new THREE.BoxGeometry(0.12, 1.0, 0.12).translate(0, 0.5, 0);
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: "#f4f4f4" }), count);
    const bandGeo = new THREE.BoxGeometry(0.13, 0.12, 0.13).translate(0, 0.82, 0);
    const bands = new THREE.InstancedMesh(bandGeo, new THREE.MeshBasicMaterial({ color: "#ff8f00" }), count);
    const m = new THREE.Matrix4();
    for (let k = 0; k < count; k++) {
      const d = k * 25 + 10;
      const h = r.headingAt(d, 5);
      const side = k % 2 ? 1 : -1;
      const p = this._p(d);
      p.x += Math.cos(h) * 6.2 * side;
      p.z += Math.sin(h) * 6.2 * side;
      m.makeTranslation(p.x, p.y, p.z);
      posts.setMatrixAt(k, m);
      bands.setMatrixAt(k, m);
    }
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
    const base = r.ele[bi] - this.eleBase;
    const f = smoothstep(9, 260, d);
    const big = fbm(x / 650, z / 650, 4);
    const small = fbm(x / 90 + 17, z / 90 - 5, 3);
    const h = base - 0.5 + f * (this.hillAmp * (big * 0.9 + 0.3) + small * 6) + (1 - f) * small * 0.3;
    return { h, d };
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

  _buildTile(tx, tz) {
    const s = this.tileSize, res = this.tileRes;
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
      c.setHSL(0.24 + n * 0.04, 0.42 + n * 0.1, 0.3 + n * 0.06);
      if (absEle > 1400) c.lerp(new THREE.Color("#7d7a6a"), smoothstep(1400, 1900, absEle));
      if (slope > 0.25) c.lerp(new THREE.Color("#827565"), smoothstep(0.25, 0.5, slope));
      if (absEle > 2200) c.lerp(new THREE.Color("#f2f4f6"), smoothstep(2200, 2500, absEle) * (1 - slope));
      if (dists[i] < 14) c.lerp(new THREE.Color("#8a7a5c"), 1 - dists[i] / 14);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.receiveShadow = true;

    // árboles
    const rnd = seeded(tx * 7919 + tz * 104729 + 13);
    const trees = [];
    for (let k = 0; k < 420 && trees.length < 160; k++) {
      const x = tx * s + rnd() * s, z = tz * s + rnd() * s;
      const forest = fbm(x / 300 + 40, z / 300 - 7, 3);
      if (forest < -0.05 && rnd() > 0.15) continue;
      const { h, d } = this._heightAt(x, z, cand);
      if (d < 13 || h + this.eleBase > 2000) continue;
      trees.push({ x, y: h, z, sc: 0.7 + rnd() * 0.7, pine: forest > 0.15 || h + this.eleBase > 900 ? rnd() < 0.8 : rnd() < 0.3, rot: rnd() * 6.28 });
    }
    const group = new THREE.Group();
    group.add(mesh);
    if (trees.length) {
      const trunks = new THREE.InstancedMesh(this.treeGeo.trunk, this.treeMat.trunk, trees.length);
      const pines = trees.filter((t) => t.pine), leafy = trees.filter((t) => !t.pine);
      const pm = new THREE.InstancedMesh(this.treeGeo.cone, this.treeMat.pine, Math.max(1, pines.length));
      const lm = new THREE.InstancedMesh(this.treeGeo.round, this.treeMat.leaf, Math.max(1, leafy.length));
      pm.count = pines.length; lm.count = leafy.length;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
      trees.forEach((t, i) => {
        q.setFromAxisAngle(_up, t.rot); sv.setScalar(t.sc); pv.set(t.x, t.y - 0.2, t.z);
        m.compose(pv, q, sv); trunks.setMatrixAt(i, m);
      });
      pines.forEach((t, i) => { q.setFromAxisAngle(_up, t.rot); sv.setScalar(t.sc); pv.set(t.x, t.y - 0.2, t.z); m.compose(pv, q, sv); pm.setMatrixAt(i, m); });
      leafy.forEach((t, i) => { q.setFromAxisAngle(_up, t.rot); sv.set(t.sc, t.sc * 0.9, t.sc); pv.set(t.x, t.y - 0.2, t.z); m.compose(pv, q, sv); lm.setMatrixAt(i, m); });
      group.add(trunks, pm, lm);
    }
    return group;
  }

  _disposeTile(t) {
    this.scene.remove(t);
    t.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh && o.geometry) o.geometry.dispose();
    });
  }

  _updateTiles(px, pz) {
    const s = this.tileSize, R = this.tileRadius;
    const cx = Math.floor(px / s), cz = Math.floor(pz / s);
    const wanted = new Set();
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) wanted.add(`${cx + dx},${cz + dz}`);
    for (const [k, t] of this.tiles) if (!wanted.has(k)) { this._disposeTile(t); this.tiles.delete(k); }
    this.tileQueue = [...wanted].filter((k) => !this.tiles.has(k))
      .sort((a, b) => {
        const [ax, az] = a.split(",").map(Number), [bx, bz] = b.split(",").map(Number);
        return (Math.abs(ax - cx) + Math.abs(az - cz)) - (Math.abs(bx - cx) + Math.abs(bz - cz));
      });
    // una baldosa por fotograma para no dar tirones (dos si está casi vacío)
    const budget = this.tiles.size < 4 ? 3 : 1;
    for (let i = 0; i < budget && this.tileQueue.length; i++) {
      const k = this.tileQueue.shift();
      const [tx, tz] = k.split(",").map(Number);
      const t = this._buildTile(tx, tz);
      this.tiles.set(k, t);
      this.scene.add(t);
    }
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
    if (!this._camInit) { this._camPos.copy(camPos); this._camLook.copy(look); this._camInit = true; }
    const k = 1 - Math.exp(-dt * (this.cameraMode === 1 ? 20 : 5));
    this._camPos.lerp(camPos, k);
    this._camLook.lerp(look, k);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);

    // cielo, montañas y sol siguen a la cámara
    this.sky.position.copy(this.camera.position);
    this.mountains.position.set(this.camera.position.x, pos.y + 150, this.camera.position.z);
    this.sun.position.copy(pos).add(this.sunOffset);
    this.sun.target.position.copy(pos);

    this.renderer.render(this.scene, this.camera);
  }
}
