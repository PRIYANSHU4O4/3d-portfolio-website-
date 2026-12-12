import * as THREE from "three";
import { PORTFOLIO_CONFIG, type PortfolioConfig } from "./config";
import {
  buildChapters,
  buildMilestones,
  buildPathMap,
  chapterIndexAt,
  clamp,
  damp,
  easeInOutCubic,
  lerp,
  mulberry32,
  pickActive,
  resolveThumb,
  smoothstep,
  type Chapter,
  type Milestone,
} from "./journey";

/* ───────────────────────────── public types ───────────────────────────── */

export interface LabelState {
  x: number;
  y: number;
  /** 0–1 opacity */
  o: number;
  /** 0–1 highlight */
  h: number;
}

export interface FrameState {
  /** Smoothed progress – THE single source of truth for the whole UI. */
  progress: number;
  target: number;
  /** Normalised travel speed (0 idle … ~1 fast). */
  speed: number;
  moving: boolean;
  chapter: number;
  chapterLocal: number;
  active: number;
  popupOpen: boolean;
  mode: "manual" | "sim";
  paused: boolean;
  gliding: boolean;
  autoRunning: boolean;
  time: number;
  dt: number;
  webgl: boolean;
  camera: { x: number; y: number; z: number };
  labels: LabelState[];
}

export type FrameListener = (f: FrameState) => void;

/* ────────────────────────────── constants ─────────────────────────────── */

const BG = 0x0a0a0a;
const OFFWHITE = 0xe8e8e8;

const STREAK_FAR = -240;
const STREAK_NEAR = 6;
const STREAK_RANGE = STREAK_NEAR - STREAK_FAR;

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3(0, 0, 0);

/** Control points of the camera spline (x, y per 55 units of -z). */
const PATH_XY: Array<[number, number]> = [
  [0, 3.4],
  [0, 3.4],
  [5, 3.8],
  [13, 4.4],
  [8, 4.0],
  [-6, 3.6],
  [-15, 3.8],
  [-8, 4.6],
  [6, 4.2],
  [14, 3.8],
  [6, 3.6],
  [-4, 3.7],
  [-2, 3.5],
  [0, 3.4],
  [0, 3.4],
];
const PATH_STEP = 55;

interface MsObj {
  ms: Milestone;
  group: THREE.Group;
  base: THREE.Vector3;
  yaw: number;
  solidMat: THREE.MeshLambertMaterial;
  edgeMat: THREE.LineBasicMaterial;
  thumbMat: THREE.MeshBasicMaterial | null;
  accent: THREE.Color;
  par: number;
  phase: number;
  float: number;
  topY: number;
}

interface DecorObj {
  group: THREE.Group;
  base: THREE.Vector3;
  floating: boolean;
  phase: number;
  par: number;
}

/* ────────────────────────────────── engine ────────────────────────────── */

export class Engine {
  readonly cfg: PortfolioConfig;
  readonly chapters: Chapter[];
  readonly milestones: Milestone[];
  readonly frame: FrameState;

  private readonly pathT: (p: number) => number;
  private readonly listeners = new Set<FrameListener>();

  /* journey state (single source of truth) */
  private target = 0;
  private current = 0;
  private speed = 0;
  private glide: { from: number; to: number; t: number; dur: number } | null = null;
  private interruptedUntil = 0;
  private mode: "manual" | "sim" = "manual";
  private paused = false;
  private active = -1;
  private dismissed = -1;

  /* loop */
  private time = 0;
  private raf = 0;
  private lastT = 0;
  private mounted = false;
  private ctxLost = false;

  /* environment flags */
  private coarse = false;
  private reduced = false;
  private parallaxStrength = 1;

  /* pointer */
  private mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  private touchId = -1;
  private touchLastY = 0;

  /* three */
  private host: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private curve: THREE.CatmullRomCurve3 | null = null;
  private baseFov = 60;
  private width = 1;
  private height = 1;
  private disposables: Array<{ dispose(): void }> = [];
  private cleanups: Array<() => void> = [];

  private boxGeo: THREE.BufferGeometry | null = null;
  private edgeGeo: THREE.BufferGeometry | null = null;
  private planeGeo: THREE.BufferGeometry | null = null;

  private grid: THREE.LineSegments | null = null;
  private gridMat: THREE.LineBasicMaterial | null = null;

  private streakObj: THREE.LineSegments | null = null;
  private streak = {
    n: 0,
    x: new Float32Array(0),
    y: new Float32Array(0),
    z: new Float32Array(0),
    spd: new Float32Array(0),
    len: new Float32Array(0),
    br: new Float32Array(0),
    pos: new Float32Array(0),
    col: new Float32Array(0),
    posAttr: null as THREE.BufferAttribute | null,
    colAttr: null as THREE.BufferAttribute | null,
  };

  private particles = {
    n: 0,
    pos: new Float32Array(0),
    base: new Float32Array(0),
    vel: new Float32Array(0),
    attr: null as THREE.BufferAttribute | null,
  };

  private msObjs: MsObj[] = [];
  private decor: DecorObj[] = [];

  /* reusable temporaries – nothing is allocated inside the frame loop */
  private basePos = new THREE.Vector3();
  private tangent = new THREE.Vector3();
  private baseQuat = new THREE.Quaternion();
  private pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.055);
  private mouseQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpM = new THREE.Matrix4();
  private right = new THREE.Vector3();
  private upV = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private whiteC = new THREE.Color(OFFWHITE);

  constructor(cfg: PortfolioConfig = PORTFOLIO_CONFIG) {
    this.cfg = cfg;
    this.chapters = buildChapters(cfg);
    this.milestones = buildMilestones(cfg, this.chapters);
    this.pathT = buildPathMap(this.chapters);
    this.frame = {
      progress: 0,
      target: 0,
      speed: 0,
      moving: false,
      chapter: 0,
      chapterLocal: 0,
      active: -1,
      popupOpen: false,
      mode: "manual",
      paused: false,
      gliding: false,
      autoRunning: false,
      time: 0,
      dt: 0,
      webgl: true,
      camera: { x: 0, y: 3.4, z: 0 },
      labels: this.milestones.map(() => ({ x: 0, y: 0, o: 0, h: 0 })),
    };
  }

  /* ───────────────────────────── public API ───────────────────────────── */

  subscribe(fn: FrameListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Direct scrubbing (timeline drag). Cancels any glide. */
  scrubTo(p: number) {
    this.userInput();
    this.target = clamp(p);
  }

  nudge(dp: number) {
    this.userInput();
    this.target = clamp(this.target + dp);
  }

  /** Smooth, eased camera flight to a progress position. */
  glideTo(p: number, dur?: number) {
    const to = clamp(p);
    const dist = Math.abs(to - this.target);
    if (dist < 1e-4) return;
    this.interruptedUntil = this.time + 2.5;
    this.glide = {
      from: this.target,
      to,
      t: 0,
      dur: dur ?? clamp(1.0 + dist * 3.6, 1.0, 3.4),
    };
  }

  private chapterLanding(ch: Chapter): number {
    if (ch.index === 0) return 0;
    const firstMs = this.milestones.find((m) => m.chapter === ch.index);
    if (firstMs && (firstMs.popup || firstMs.kind === "data")) {
      const len = firstMs.end - firstMs.start;
      return Math.min(firstMs.u, firstMs.start + Math.min(len * 0.4, 0.03));
    }
    return ch.start + 0.004;
  }

  goToChapter(i: number) {
    const ch = this.chapters[clamp(i, 0, this.chapters.length - 1)];
    this.glideTo(this.chapterLanding(ch));
  }

  stepChapter(dir: 1 | -1) {
    const i = chapterIndexAt(this.chapters, this.target);
    const ch = this.chapters[i];
    if (dir > 0) this.goToChapter(Math.min(this.chapters.length - 1, i + 1));
    else if (this.target - this.chapterLanding(ch) > 0.01) this.goToChapter(i);
    else this.goToChapter(Math.max(0, i - 1));
  }

  focusMilestone(i: number) {
    const m = this.milestones[i];
    if (!m) return;
    if (this.active === i) {
      this.dismissed = -1;
      return;
    }
    this.glideTo(m.popup ? m.u : m.start + (m.end - m.start) * 0.45);
  }

  setMode(m: "manual" | "sim") {
    this.mode = m;
    if (m === "sim") {
      this.paused = false;
      if (this.target > 0.995) this.glideTo(0, 3.2);
    }
  }

  setPaused(p: boolean) {
    this.paused = p;
  }

  togglePlay() {
    if (this.mode === "manual") this.setMode("sim");
    else this.paused = !this.paused;
  }

  replay() {
    this.glideTo(0, 4.8);
  }

  dismissPopup() {
    if (this.active >= 0) this.dismissed = this.active;
  }

  reopenPopup() {
    this.dismissed = -1;
  }

  /* ──────────────────────────────── mount ─────────────────────────────── */

  mount(host: HTMLElement) {
    if (this.mounted) return;
    this.mounted = true;
    this.host = host;

    const mq = (q: string) => (typeof matchMedia === "function" ? matchMedia(q).matches : false);
    this.coarse = mq("(pointer: coarse)") || window.innerWidth < 700;
    this.reduced = mq("(prefers-reduced-motion: reduce)");
    this.parallaxStrength = (this.coarse ? 0.45 : 1) * (this.reduced ? 0.3 : 1);

    this.initRenderer();
    this.bindEvents();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  unmount() {
    if (!this.mounted) return;
    this.mounted = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const c of this.cleanups) c();
    this.cleanups = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.curve = null;
    this.grid = null;
    this.streakObj = null;
    this.msObjs = [];
    this.decor = [];
    this.boxGeo = this.edgeGeo = this.planeGeo = null;
    this.host = null;
  }

  /* ───────────────────────────── renderer / scene ─────────────────────── */

  private initRenderer() {
    const host = this.host!;
    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: !this.coarse,
        alpha: false,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.coarse ? 1.5 : 1.75));
      renderer.setClearColor(BG, 1);
      const canvas = renderer.domElement;
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;";
      host.appendChild(canvas);
      this.renderer = renderer;

      const onLost = (e: Event) => {
        e.preventDefault();
        this.ctxLost = true;
      };
      const onRestored = () => {
        this.ctxLost = false;
      };
      canvas.addEventListener("webglcontextlost", onLost);
      canvas.addEventListener("webglcontextrestored", onRestored);
      this.cleanups.push(() => {
        canvas.removeEventListener("webglcontextlost", onLost);
        canvas.removeEventListener("webglcontextrestored", onRestored);
      });

      this.buildScene();
      this.frame.webgl = true;
    } catch (err) {
      console.warn("[portfolio] WebGL unavailable – running in UI-only mode.", err);
      if (this.renderer) {
        this.renderer.dispose();
        this.renderer.domElement.remove();
      }
      for (const d of this.disposables) d.dispose();
      this.disposables = [];
      this.renderer = null;
      this.scene = null;
      this.camera = null;
      this.msObjs = [];
      this.decor = [];
      this.frame.webgl = false;
    }

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.cleanups.push(() => ro.disconnect());
    this.resize();
  }

  private resize() {
    const host = this.host;
    if (!host) return;
    const w = Math.max(1, host.clientWidth || window.innerWidth);
    const h = Math.max(1, host.clientHeight || window.innerHeight);
    this.width = w;
    this.height = h;
    if (this.renderer && this.camera) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.coarse ? 1.5 : 1.75));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.baseFov = w / h < 1 ? 78 : w / h < 1.4 ? 68 : 60;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private track<T extends { dispose(): void }>(o: T): T {
    this.disposables.push(o);
    return o;
  }

  private buildScene() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG);
    scene.fog = new THREE.Fog(BG, 28, 238);
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 420);

    // Camera spline
    const pts = PATH_XY.map(([x, y], i) => new THREE.Vector3(x, y, -i * PATH_STEP));
    this.curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    this.curve.arcLengthDivisions = 1200;
    this.curve.updateArcLengths();

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    const sun = new THREE.DirectionalLight(0xffffff, 3.1);
    sun.position.set(-30, 50, 40);
    scene.add(sun);

    // Shared geometry
    const box = this.track(new THREE.BoxGeometry(1, 1, 1));
    box.translate(0, 0.5, 0);
    this.boxGeo = box;
    this.edgeGeo = this.track(new THREE.EdgesGeometry(box));
    this.planeGeo = this.track(new THREE.PlaneGeometry(1, 1));

    this.buildGrid();
    this.buildStreaks();
    this.buildParticles();
    this.buildMilestoneObjects();
    this.buildDecor();
  }

  /* grid floor ----------------------------------------------------------- */
  private buildGrid() {
    const SP = 4;
    const MAJOR = 5;
    const HX = 260;
    const Z0 = -280;
    const Z1 = 44;
    const pos: number[] = [];
    const col: number[] = [];
    const push = (x0: number, z0: number, x1: number, z1: number, c: number) => {
      pos.push(x0, 0, z0, x1, 0, z1);
      col.push(c, c, c, c, c, c);
    };
    for (let i = -HX / SP; i <= HX / SP; i++) {
      push(i * SP, Z0, i * SP, Z1, i % MAJOR === 0 ? 0.42 : 0.13);
    }
    for (let k = Math.ceil(Z0 / SP); k <= Math.floor(Z1 / SP); k++) {
      push(-HX, k * SP, HX, k * SP, k % MAJOR === 0 ? 0.42 : 0.13);
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mat = this.track(
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    const grid = new THREE.LineSegments(geo, mat);
    grid.frustumCulled = false;
    this.scene!.add(grid);
    this.grid = grid;
    this.gridMat = mat;
  }

  /* speed streaks ---------------------------------------------------------- */
  private buildStreaks() {
    const n = this.coarse ? 420 : 950;
    const rand = mulberry32(7331);
    const s = this.streak;
    s.n = n;
    s.x = new Float32Array(n);
    s.y = new Float32Array(n);
    s.z = new Float32Array(n);
    s.spd = new Float32Array(n);
    s.len = new Float32Array(n);
    s.br = new Float32Array(n);
    s.pos = new Float32Array(n * 6);
    s.col = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      let x = 0;
      let y = 0;
      do {
        x = (rand() < 0.5 ? -1 : 1) * (2.2 + Math.pow(rand(), 1.8) * 56);
        y = -2.6 + Math.pow(rand(), 1.5) * 27;
      } while (Math.abs(x) < 4.2 && y < 5.5);
      s.x[i] = x;
      s.y[i] = y;
      s.z[i] = STREAK_FAR + rand() * STREAK_RANGE;
      s.spd[i] = 0.55 + rand() * 0.95;
      s.len[i] = 2.2 + rand() * 9;
      s.br[i] = 0.3 + rand() * 0.7;
    }
    const geo = this.track(new THREE.BufferGeometry());
    s.posAttr = new THREE.BufferAttribute(s.pos, 3).setUsage(THREE.DynamicDrawUsage);
    s.colAttr = new THREE.BufferAttribute(s.col, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", s.posAttr);
    geo.setAttribute("color", s.colAttr);
    const mat = this.track(
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    const obj = new THREE.LineSegments(geo, mat);
    obj.frustumCulled = false;
    this.scene!.add(obj);
    this.streakObj = obj;
    this.updateStreaks(0, 0, 0); // fill buffers once so frame 0 is already populated
  }

  private updateStreaks(dt: number, speed: number, boost: number) {
    const s = this.streak;
    for (let i = 0; i < s.n; i++) {
      let z = s.z[i] + speed * s.spd[i] * dt;
      while (z > STREAK_NEAR) z -= STREAK_RANGE;
      s.z[i] = z;
      const t = (z - STREAK_FAR) / STREAK_RANGE; // 0 far … 1 at camera
      const a =
        smoothstep(0, 0.2, t) * (1 - smoothstep(0.93, 1, t)) * (0.12 + 0.88 * t * t) * s.br[i];
      const L = s.len[i] * (0.45 + 2.6 * t) * (1 + boost * 2.2);
      const o = i * 6;
      const x = s.x[i];
      const y = s.y[i];
      s.pos[o] = x;
      s.pos[o + 1] = y;
      s.pos[o + 2] = z;
      s.pos[o + 3] = x;
      s.pos[o + 4] = y;
      s.pos[o + 5] = z - L;
      const tail = a * 0.1;
      s.col[o] = s.col[o + 1] = s.col[o + 2] = a;
      s.col[o + 3] = s.col[o + 4] = s.col[o + 5] = tail;
    }
    if (s.posAttr) s.posAttr.needsUpdate = true;
    if (s.colAttr) s.colAttr.needsUpdate = true;
  }

  /* atmospheric particles ------------------------------------------------- */
  private buildParticles() {
    const n = this.coarse ? 180 : 460;
    const rand = mulberry32(991);
    const p = this.particles;
    p.n = n;
    p.pos = new Float32Array(n * 3);
    p.base = new Float32Array(n * 3);
    p.vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p.base[i * 3] = (rand() * 2 - 1) * 70;
      p.base[i * 3 + 1] = 0.6 + rand() * 30;
      p.base[i * 3 + 2] = (rand() * 2 - 1) * 110;
      p.vel[i * 3] = (rand() - 0.5) * 0.5;
      p.vel[i * 3 + 1] = (rand() - 0.3) * 0.3;
      p.vel[i * 3 + 2] = (rand() - 0.5) * 0.5;
    }
    const geo = this.track(new THREE.BufferGeometry());
    p.attr = new THREE.BufferAttribute(p.pos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", p.attr);

    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.4, "rgba(255,255,255,0.5)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    const tex = this.track(new THREE.CanvasTexture(c));

    const mat = this.track(
      new THREE.PointsMaterial({
        size: 0.42,
        map: tex,
        color: 0xdddddd,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene!.add(pts);
    this.updateParticles(0, 0);
  }

  private updateParticles(t: number, _dt: number) {
    const p = this.particles;
    const cx = this.basePos.x;
    const cz = this.basePos.z - 70;
    const RX = 140;
    const RZ = 220;
    for (let i = 0; i < p.n; i++) {
      const o = i * 3;
      const x = p.base[o] + p.vel[o] * t;
      const y = p.base[o + 1] + Math.sin(t * 0.35 + i) * 0.4 + p.vel[o + 1] * t * 0.2;
      const z = p.base[o + 2] + p.vel[o + 2] * t;
      // wrap in world space relative to the camera so the field is endless
      const dx = ((((x - cx + RX / 2) % RX) + RX) % RX) - RX / 2;
      const dz = ((((z - cz + RZ / 2) % RZ) + RZ) % RZ) - RZ / 2;
      p.pos[o] = cx + dx;
      p.pos[o + 1] = y;
      p.pos[o + 2] = cz + dz;
    }
    if (p.attr) p.attr.needsUpdate = true;
  }

  /* structures ------------------------------------------------------------ */
  private addBox(
    g: THREE.Group,
    solid: THREE.Material | null,
    edge: THREE.Material | null,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
  ) {
    if (solid) {
      const m = new THREE.Mesh(this.boxGeo!, solid);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      g.add(m);
    }
    if (edge) {
      const e = new THREE.LineSegments(this.edgeGeo!, edge);
      e.scale.set(w, h, d);
      e.position.set(x, y, z);
      g.add(e);
    }
  }

  private buildMilestoneObjects() {
    const curve = this.curve!;
    const rand = mulberry32(42);
    const tmpP = new THREE.Vector3();
    const tmpT = new THREE.Vector3();
    const tmpR = new THREE.Vector3();
    const camP = new THREE.Vector3();

    this.milestones.forEach((m, idx) => {
      const group = new THREE.Group();
      const solidMat = this.track(new THREE.MeshLambertMaterial({ color: OFFWHITE }));
      const edgeMat = this.track(
        new THREE.LineBasicMaterial({ color: OFFWHITE, transparent: true, opacity: 0.6 }),
      );
      let topY = 10;
      let thumbMat: THREE.MeshBasicMaterial | null = null;
      let lateral = 9;
      let floatAmp = 1;
      let baseY = 0;

      switch (m.kind) {
        case "about": {
          this.addBox(group, solidMat, null, 3.2, 10, 1.4, 0, 0, 0);
          this.addBox(group, null, edgeMat, 4.4, 11.4, 2.4, 0, 0, 0);
          this.addBox(group, solidMat, null, 1.2, 1.2, 1.2, 3.9, 6.6, 0.6);
          this.addBox(group, null, edgeMat, 0.5, 6, 3.4, -3.8, 0, 0.5);
          this.addBox(group, null, edgeMat, 2, 2, 2, 3.9, 6.3, 0.6);
          topY = 12;
          break;
        }
        case "skill": {
          const i = m.ref;
          const n = 3 + (i % 3);
          let y = 0;
          let maxW = 0;
          let d0 = 0;
          for (let j = 0; j < n; j++) {
            const w = 5.4 - j * 0.75 - (i % 2) * 0.6;
            const h = 1.2 + ((i * 3 + j * 2) % 3) * 0.55;
            const d = 3.8 - j * 0.35;
            const x = (j % 2 ? 0.45 : -0.2) * (i % 2 ? 1 : -1);
            this.addBox(group, j % 2 === 0 ? solidMat : null, edgeMat, w, h, d, x, y, 0);
            maxW = Math.max(maxW, w);
            if (j === 0) d0 = d;
            y += h + 0.35;
          }
          this.addBox(group, null, edgeMat, maxW + 1.4, y + 0.6, d0 + 1, 0, -0.3, 0);
          topY = y + 1.2;
          lateral = 8;
          baseY = 1.2;
          floatAmp = 1.3;
          break;
        }
        case "project": {
          this.addBox(group, solidMat, null, 2.6, 2.4, 0.7, 0, 0, 0);
          this.addBox(group, solidMat, null, 7.6, 5.4, 0.7, 0, 2.2, 0);
          this.addBox(group, null, edgeMat, 8.6, 6.4, 1.6, 0, 1.7, 0);
          thumbMat = this.track(
            new THREE.MeshBasicMaterial({ color: 0x161616, transparent: true, opacity: 0.95 }),
          );
          const plane = new THREE.Mesh(this.planeGeo!, thumbMat);
          plane.scale.set(6.6, 4.125, 1);
          plane.position.set(0, 2.2 + 2.7, 0.37);
          group.add(plane);
          topY = 8.8;
          lateral = 10.5;
          baseY = 0;
          const src = resolveThumb(this.cfg.projects[m.ref], m.ref);
          const mat = thumbMat;
          new THREE.TextureLoader().load(
            src,
            (tex) => {
              tex.colorSpace = THREE.SRGBColorSpace;
              tex.anisotropy = 4;
              if (!this.mounted) {
                tex.dispose();
                return;
              }
              this.disposables.push(tex);
              mat.map = tex;
              mat.color.set(0xffffff);
              mat.needsUpdate = true;
            },
            undefined,
            () => {
              /* thumbnail failed – keep the dark placeholder plane */
            },
          );
          break;
        }
        case "data": {
          this.addBox(group, null, edgeMat, 17, 9, 0.9, 0, 0.4, 0);
          const hs = [2.2, 3.6, 2.8, 5, 4, 5.8, 6.8];
          hs.forEach((h, k) => {
            this.addBox(group, solidMat, null, 1.0, h, 0.5, -6 + k * 2, 1.0, 0);
          });
          this.addBox(group, solidMat, null, 15, 0.18, 0.5, 0, 0.82, 0);
          topY = 10.2;
          lateral = 13;
          floatAmp = 0.6;
          break;
        }
        case "contact": {
          this.addBox(group, solidMat, null, 1.8, 13, 1.8, -6.2, 0, 0);
          this.addBox(group, solidMat, null, 1.8, 13, 1.8, 6.2, 0, 0);
          this.addBox(group, solidMat, null, 14.2, 1.8, 1.8, 0, 13, 0);
          this.addBox(group, null, edgeMat, 16.6, 15.6, 2.8, 0, 0, 0);
          topY = 17.2;
          floatAmp = 0;
          break;
        }
      }

      // World placement along the camera path
      const base = new THREE.Vector3();
      let yaw = 0;
      if (m.kind === "contact") {
        const tEnd = this.pathT(1);
        curve.getPointAt(tEnd, tmpP);
        curve.getTangentAt(tEnd, tmpT);
        base.set(tmpP.x + tmpT.x * 22, 0, tmpP.z + tmpT.z * 22);
        yaw = Math.atan2(-tmpT.x, -tmpT.z);
      } else {
        const tb = this.pathT(m.blockU);
        curve.getPointAt(tb, tmpP);
        curve.getTangentAt(tb, tmpT);
        tmpR.crossVectors(tmpT, UP).normalize();
        const jitter = lateral + (rand() - 0.5) * 2;
        base.set(
          tmpP.x + tmpR.x * m.side * jitter,
          baseY,
          tmpP.z + tmpR.z * m.side * jitter,
        );
        curve.getPointAt(this.pathT(m.u), camP);
        yaw = Math.atan2(camP.x - base.x, camP.z - base.z);
      }
      group.position.copy(base);
      group.rotation.y = yaw;
      group.visible = false;
      this.scene!.add(group);

      this.msObjs.push({
        ms: m,
        group,
        base,
        yaw,
        solidMat,
        edgeMat,
        thumbMat,
        accent: new THREE.Color(m.accent),
        par: m.kind === "contact" ? 0.3 : 0.7 + ((idx * 37) % 10) / 10,
        phase: rand() * Math.PI * 2,
        float: floatAmp,
        topY,
      });
    });
  }

  private buildDecor() {
    const curve = this.curve!;
    const rand = mulberry32(2026);
    const count = this.coarse ? 42 : 86;
    const solidMat = this.track(new THREE.MeshLambertMaterial({ color: 0xcfcfcf }));
    const darkMat = this.track(new THREE.MeshLambertMaterial({ color: 0x151515 }));
    const edgeMat = this.track(
      new THREE.LineBasicMaterial({ color: OFFWHITE, transparent: true, opacity: 0.5 }),
    );
    const edgeDim = this.track(
      new THREE.LineBasicMaterial({ color: OFFWHITE, transparent: true, opacity: 0.28 }),
    );
    const tp = new THREE.Vector3();
    const tt = new THREE.Vector3();
    const tr = new THREE.Vector3();

    let placed = 0;
    let guard = 0;
    while (placed < count && guard++ < count * 6) {
      const t = (placed + rand()) / count;
      curve.getPointAt(clamp(t), tp);
      curve.getTangentAt(clamp(t), tt);
      tr.crossVectors(tt, UP).normalize();
      const side = rand() < 0.5 ? -1 : 1;
      const lateral = 12 + Math.pow(rand(), 1.4) * 62;
      const x = tp.x + tr.x * side * lateral;
      const z = tp.z + tr.z * side * lateral;
      // keep milestone areas clear
      let blocked = false;
      for (const o of this.msObjs) {
        const dx = o.base.x - x;
        const dz = o.base.z - z;
        if (dx * dx + dz * dz < 16 * 16) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const w = 1.4 + rand() * 5;
      const d = 1.4 + rand() * 5;
      const h = 1.5 + Math.pow(rand(), 1.6) * 26;
      const floating = rand() < 0.28;
      const style = rand();
      const group = new THREE.Group();
      const hh = floating ? Math.min(h, 7) : h;
      if (style < 0.28) this.addBox(group, solidMat, null, w, hh, d, 0, 0, 0);
      else if (style < 0.5) this.addBox(group, darkMat, edgeMat, w, hh, d, 0, 0, 0);
      else this.addBox(group, null, style < 0.8 ? edgeMat : edgeDim, w, hh, d, 0, 0, 0);

      const y = floating ? 3 + rand() * 18 : 0;
      group.position.set(x, y, z);
      group.rotation.y = rand() * Math.PI;
      group.visible = false;
      this.scene!.add(group);
      this.decor.push({
        group,
        base: new THREE.Vector3(x, y, z),
        floating,
        phase: rand() * Math.PI * 2,
        par: 0.25 + rand() * 1.9,
      });
      placed++;
    }
  }

  /* ─────────────────────────────── events ─────────────────────────────── */

  private userInput() {
    this.glide = null;
    this.interruptedUntil = this.time + 2.5;
  }

  private isInteractive(t: EventTarget | null) {
    return t instanceof Element && !!t.closest("[data-no-drag], button, a, input");
  }

  private bindEvents() {
    const on = <K extends keyof WindowEventMap>(
      type: K,
      fn: (e: WindowEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      window.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => window.removeEventListener(type, fn as EventListener, opts));
    };

    on(
      "wheel",
      (e) => {
        if (e.ctrlKey) return; // pinch-zoom: leave to the browser
        e.preventDefault();
        let dy = e.deltaY;
        if (Math.abs(e.deltaX) > Math.abs(dy)) dy = e.deltaX;
        if (e.deltaMode === 1) dy *= 16;
        else if (e.deltaMode === 2) dy *= this.height;
        dy = clamp(dy, -140, 140);
        this.userInput();
        this.target = clamp(this.target + dy * this.cfg.motion.wheelSensitivity);
      },
      { passive: false },
    );

    on("pointermove", (e) => {
      const k = e.pointerType === "mouse" ? 1 : 0.6;
      this.mouse.tx = clamp((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, -1, 1) * k;
      this.mouse.ty = clamp(-((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1), -1, 1) * k;
      if (e.pointerType !== "mouse" && e.pointerId === this.touchId) {
        const dy = this.touchLastY - e.clientY;
        this.touchLastY = e.clientY;
        this.userInput();
        this.target = clamp(this.target + dy * this.cfg.motion.touchSensitivity);
      }
    });

    on("pointerdown", (e) => {
      if (e.pointerType === "mouse") return;
      if (this.isInteractive(e.target)) return;
      this.touchId = e.pointerId;
      this.touchLastY = e.clientY;
    });
    const endTouch = (e: PointerEvent) => {
      if (e.pointerId === this.touchId) this.touchId = -1;
    };
    on("pointerup", endTouch);
    on("pointercancel", endTouch);

    on("keydown", (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const onButton = !!t && (t.tagName === "BUTTON" || t.tagName === "A");
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          this.nudge(0.02);
          break;
        case "ArrowUp":
          e.preventDefault();
          this.nudge(-0.02);
          break;
        case " ":
          if (onButton) return;
          e.preventDefault();
          this.nudge(e.shiftKey ? -0.04 : 0.04);
          break;
        case "PageDown":
          e.preventDefault();
          this.stepChapter(1);
          break;
        case "PageUp":
          e.preventDefault();
          this.stepChapter(-1);
          break;
        case "Home":
          e.preventDefault();
          this.glideTo(0);
          break;
        case "End":
          e.preventDefault();
          this.glideTo(1);
          break;
        case "Escape":
          this.dismissPopup();
          break;
      }
    });

    const onVis = () => {
      if (document.hidden) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      } else if (this.mounted && !this.raf) {
        this.lastT = performance.now();
        this.raf = requestAnimationFrame(this.loop);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    this.cleanups.push(() => document.removeEventListener("visibilitychange", onVis));
  }

  /* ────────────────────────────── main loop ───────────────────────────── */

  private loop = (now: number) => {
    if (!this.mounted) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    this.update(dt);
  };

  private update(dt: number) {
    this.time += dt;
    const cfg = this.cfg;

    /* 1 ─ progress: target → current (single source of truth) */
    let autoRunning = false;
    if (this.glide) {
      const g = this.glide;
      g.t += dt;
      const k = clamp(g.t / g.dur);
      this.target = lerp(g.from, g.to, easeInOutCubic(k));
      if (k >= 1) {
        this.target = g.to;
        this.glide = null;
      }
    } else if (
      this.mode === "sim" &&
      !this.paused &&
      this.time >= this.interruptedUntil &&
      this.target < 1
    ) {
      autoRunning = true;
      this.target = Math.min(1, this.target + cfg.motion.simRate * dt * (this.reduced ? 0.6 : 1));
      if (this.target >= 1) this.paused = true; // hold on the final chapter
    }

    const prev = this.current;
    this.current = damp(this.current, this.target, this.glide ? 7.2 : 5.6, dt);
    if (Math.abs(this.current - this.target) < 1e-5) this.current = this.target;
    const p = this.current;
    const vel = dt > 0 ? Math.abs(p - prev) / dt : 0;
    this.speed = damp(this.speed, clamp(vel / 0.22, 0, 1.3), 5, dt);

    /* 2 ─ discrete chapter / popup state derived from progress only */
    const chapter = chapterIndexAt(this.chapters, p);
    const ch = this.chapters[chapter];
    const prevActive = this.active;
    this.active = pickActive(p, this.active, this.milestones);
    if (this.active !== prevActive) this.dismissed = -1;

    /* 3 ─ pointer smoothing */
    const m = this.mouse;
    m.x = damp(m.x, m.tx, 3.4, dt);
    m.y = damp(m.y, m.ty, 3.4, dt);

    /* 4 ─ 3D scene */
    const f = this.frame;
    if (this.renderer && this.scene && this.camera && this.curve && !this.ctxLost) {
      this.updateScene(dt, p);
      this.renderer.render(this.scene, this.camera);
      const c = this.camera.position;
      f.camera.x = c.x;
      f.camera.y = c.y;
      f.camera.z = c.z;
    } else {
      for (const l of f.labels) l.o = 0;
    }

    /* 5 ─ publish to the UI */
    f.progress = p;
    f.target = this.target;
    f.speed = this.speed;
    f.moving = this.speed > 0.03 || Math.abs(this.target - p) > 1e-4;
    f.chapter = chapter;
    f.chapterLocal = clamp((p - ch.start) / Math.max(1e-6, ch.end - ch.start));
    f.active = this.active;
    f.popupOpen = this.active >= 0 && this.dismissed !== this.active;
    f.mode = this.mode;
    f.paused = this.paused;
    f.gliding = !!this.glide;
    f.autoRunning = autoRunning;
    f.time = this.time;
    f.dt = dt;
    for (const fn of this.listeners) fn(f);
  }

  private updateScene(dt: number, p: number) {
    const camera = this.camera!;
    const curve = this.curve!;
    const m = this.mouse;
    const S = this.parallaxStrength;

    /* base camera: pure function of progress */
    const t = this.pathT(p);
    curve.getPointAt(t, this.basePos);
    curve.getTangentAt(t, this.tangent);
    this.tmpM.lookAt(ZERO, this.tangent, UP);
    this.baseQuat.setFromRotationMatrix(this.tmpM).multiply(this.pitchQ);
    this.right.set(1, 0, 0).applyQuaternion(this.baseQuat);
    this.upV.set(0, 1, 0).applyQuaternion(this.baseQuat);

    /* final camera = base + smoothed pointer offset */
    camera.position
      .copy(this.basePos)
      .addScaledVector(this.right, m.x * 1.5 * S)
      .addScaledVector(this.upV, m.y * 0.7 * S);
    this.tmpE.set(m.y * 0.045 * S, -m.x * 0.07 * S, -m.x * 0.014 * S, "YXZ");
    this.mouseQ.setFromEuler(this.tmpE);
    camera.quaternion.copy(this.baseQuat).multiply(this.mouseQ);

    const fov = damp(camera.fov, this.baseFov + this.speed * (this.reduced ? 1 : 7), 4, dt);
    if (Math.abs(fov - camera.fov) > 0.005) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    this.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);

    /* grid: follows the camera in whole major cells → endless but seamless */
    if (this.grid) {
      this.grid.position.set(
        Math.round(this.basePos.x / 20) * 20 - m.x * 0.6 * S,
        0,
        Math.round(this.basePos.z / 20) * 20,
      );
      if (this.gridMat) this.gridMat.opacity = 0.82 + Math.min(0.18, this.speed * 0.2);
    }

    /* speed streaks: always moving, travel speed only *adds* to it */
    if (this.streakObj) {
      this.streakObj.position.copy(this.basePos);
      this.streakObj.quaternion.copy(this.baseQuat);
      const base = this.reduced ? 7 : 24;
      this.updateStreaks(dt, base + this.speed * (this.reduced ? 20 : 120), this.speed);
    }
    this.updateParticles(this.time, dt);

    /* decorative blocks */
    for (let i = 0; i < this.decor.length; i++) {
      const d = this.decor[i];
      const g = d.group;
      g.position.copy(d.base).addScaledVector(this.right, m.x * d.par * S);
      g.position.y += d.floating && !this.reduced ? Math.sin(this.time * 0.5 + d.phase) * 0.5 : 0;
      this.tmpV.copy(g.position).sub(camera.position);
      const dist = this.tmpV.length();
      const dotF = this.tmpV.dot(this.fwd);
      const vis = (1 - smoothstep(125, 205, dist)) * smoothstep(-40, -14, dotF);
      if (vis < 0.004) {
        g.visible = false;
      } else {
        g.visible = true;
        g.scale.setScalar(vis);
      }
    }

    /* milestone structures */
    const W = this.width;
    const H = this.height;
    for (let i = 0; i < this.msObjs.length; i++) {
      const o = this.msObjs[i];
      const ms = o.ms;
      const g = o.group;
      const lab = this.frame.labels[i];

      g.position.copy(o.base).addScaledVector(this.right, m.x * o.par * S);
      g.position.y += o.float && !this.reduced ? Math.sin(this.time * 0.6 + o.phase) * 0.22 * o.float : 0;
      g.rotation.y = o.yaw + (this.reduced ? 0 : Math.sin(this.time * 0.25 + o.phase) * 0.03);

      this.tmpV.copy(g.position).sub(camera.position);
      const dist = this.tmpV.length();
      const dotF = this.tmpV.dot(this.fwd);
      const vis = (1 - smoothstep(150, 215, dist)) * smoothstep(-36, -12, dotF);
      const h = 1 - smoothstep(ms.half * 0.6, ms.half * 1.6, Math.abs(p - ms.u));

      if (vis < 0.003) {
        g.visible = false;
        lab.o = 0;
        lab.h = h;
        continue;
      }
      g.visible = true;
      g.scale.setScalar(vis * (1 + 0.035 * h));

      o.solidMat.color.copy(this.whiteC).lerp(o.accent, h * 0.9);
      o.edgeMat.color.copy(this.whiteC).lerp(o.accent, h);
      o.edgeMat.opacity = 0.5 + 0.5 * h;
      if (o.thumbMat) o.thumbMat.opacity = 0.55 + 0.45 * h;

      /* projected HTML label */
      this.tmpV2.set(g.position.x, g.position.y + o.topY * vis, g.position.z);
      this.tmpV.copy(this.tmpV2).sub(camera.position);
      const fd = this.tmpV.dot(this.fwd);
      this.tmpV2.project(camera);
      const inView = Math.abs(this.tmpV2.x) < 1.05 && Math.abs(this.tmpV2.y) < 1.05;
      lab.x = (this.tmpV2.x * 0.5 + 0.5) * W;
      lab.y = (-this.tmpV2.y * 0.5 + 0.5) * H;
      lab.o = inView ? smoothstep(7, 18, fd) * (1 - smoothstep(85, 125, fd)) * vis : 0;
      lab.h = h;
    }
  }
}
