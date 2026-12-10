import type { ChapterId, PortfolioConfig, ProjectConfig } from "./config";

/* ───────────────────────────── math helpers ───────────────────────────── */

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential damping. */
export const damp = (cur: number, target: number, lambda: number, dt: number) =>
  cur + (target - cur) * (1 - Math.exp(-lambda * dt));
export const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** Deterministic PRNG so the scene is identical on every load. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ─────────────────────────────── chapters ─────────────────────────────── */

export interface Chapter {
  id: ChapterId;
  name: string;
  index: number;
  number: string;
  start: number;
  end: number;
}

export function buildChapters(cfg: PortfolioConfig): Chapter[] {
  const src = [...cfg.chapters].sort((a, b) => a.start - b.start);
  return src.map((c, i) => ({
    id: c.id,
    name: c.name,
    index: i,
    number: String(i + 1).padStart(2, "0"),
    start: i === 0 ? 0 : clamp(c.start),
    end: i === src.length - 1 ? 1 : clamp(src[i + 1].start),
  }));
}

export function chapterIndexAt(chapters: Chapter[], p: number): number {
  let idx = 0;
  for (let i = 0; i < chapters.length; i++) {
    if (p >= chapters[i].start - 1e-6) idx = i;
  }
  return idx;
}

/* ────────────────────────────── milestones ────────────────────────────── */

export type MilestoneKind = "about" | "skill" | "project" | "data" | "contact";

export interface Milestone {
  id: string;
  kind: MilestoneKind;
  chapter: number;
  /** Index inside its kind (skill #2, project #0 …). */
  ref: number;
  /** Popup window [start,end) in progress units. */
  start: number;
  end: number;
  /** Slot centre / half width. */
  u: number;
  half: number;
  /** Progress at which the 3D block passes the camera. */
  blockU: number;
  /** Side of the path the block stands on (+1 right, -1 left). */
  side: 1 | -1;
  accent: string;
  popup: boolean;
  title: string;
}

const POPUP_PAD = 0.004; // end padding only – popups open right at chapter start
const WHITE = "#E8E8E8";

export function buildMilestones(cfg: PortfolioConfig, chapters: Chapter[]): Milestone[] {
  const out: Milestone[] = [];
  const byId = (id: ChapterId) => chapters.find((c) => c.id === id);
  let side: 1 | -1 = 1;
  const flip = () => {
    const s = side;
    side = (side * -1) as 1 | -1;
    return s;
  };

  const addSlots = (
    id: ChapterId,
    kind: MilestoneKind,
    count: number,
    accent: (i: number) => string,
    title: (i: number) => string,
  ) => {
    const ch = byId(id);
    if (!ch || count <= 0) return;
    const s = ch.start;
    const e = ch.end - POPUP_PAD;
    const len = (e - s) / count;
    for (let i = 0; i < count; i++) {
      const start = s + i * len;
      const u = start + len / 2;
      out.push({
        id: `${kind}-${i}`,
        kind,
        chapter: ch.index,
        ref: i,
        start,
        end: start + len,
        u,
        half: len / 2,
        blockU: Math.min(0.995, u + len * 0.4),
        side: flip(),
        accent: accent(i),
        popup: true,
        title: title(i),
      });
    }
  };

  addSlots("about", "about", 1, () => WHITE, () => cfg.owner.name);
  addSlots("skills", "skill", cfg.skills.length, () => WHITE, (i) => cfg.skills[i].category);
  addSlots(
    "projects",
    "project",
    cfg.projects.length,
    (i) => cfg.projects[i].accent,
    (i) => cfg.projects[i].title,
  );

  const data = byId("data");
  if (data) {
    const len = data.end - data.start;
    out.push({
      id: "data-0",
      kind: "data",
      chapter: data.index,
      ref: 0,
      start: data.start,
      end: data.end,
      u: data.start + len / 2,
      half: len / 2,
      blockU: data.start + len * 0.62,
      side: flip(),
      accent: WHITE,
      popup: false,
      title: cfg.chart.title,
    });
  }
  const contact = byId("contact");
  if (contact) {
    out.push({
      id: "contact-0",
      kind: "contact",
      chapter: contact.index,
      ref: 0,
      start: contact.start,
      end: 1,
      u: 1,
      half: contact.end - contact.start,
      blockU: 1,
      side: 1,
      accent: WHITE,
      popup: false,
      title: "Contact",
    });
  }
  return out;
}

/**
 * Popup selection with hysteresis so the popup never flickers when progress
 * hovers around a slot boundary. Pure function of (progress, previous).
 */
export function pickActive(p: number, prev: number, ms: Milestone[]): number {
  const H = 0.0035;
  if (prev >= 0) {
    const m = ms[prev];
    if (m && m.popup && p >= m.start - H && p < m.end + H) return prev;
  }
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (m.popup && p >= m.start && p < m.end) return i;
  }
  return -1;
}

/* ───────────────────────── progress → path parameter ───────────────────── */

/** Share of the 3D path each chapter occupies (not of the scroll range). */
const PATH_WEIGHTS: Record<ChapterId, number> = {
  intro: 0.03,
  fly: 0.17,
  about: 0.12,
  skills: 0.14,
  projects: 0.3,
  data: 0.12,
  contact: 0.12,
};

/**
 * Builds a smooth, monotonic map progress → curve parameter. Velocity is
 * blurred across chapter borders so the camera never lurches. Deterministic:
 * the same progress always yields the same camera position.
 */
export function buildPathMap(chapters: Chapter[]): (p: number) => number {
  const N = 720;
  let dens = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const p = (i + 0.5) / N;
    const ch = chapters[chapterIndexAt(chapters, p)];
    const w = PATH_WEIGHTS[ch.id] ?? 1 / chapters.length;
    dens[i] = w / Math.max(1e-4, ch.end - ch.start);
  }
  const R = Math.round(N * 0.03);
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += dens[Math.min(N - 1, Math.max(0, i + k))];
      next[i] = s / (2 * R + 1);
    }
    dens = next;
  }
  const cum = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + dens[i];
  const total = cum[N];
  for (let i = 0; i <= N; i++) cum[i] /= total;
  return (p: number) => {
    const x = clamp(p) * N;
    const i = Math.min(N - 1, Math.floor(x));
    return cum[i] + (cum[i + 1] - cum[i]) * (x - i);
  };
}

/* ───────────────────────────── thumbnails ──────────────────────────────── */

/** Returns the configured image or a generated neutral placeholder. */
export function resolveThumb(project: ProjectConfig, index: number): string {
  if (project.image) return project.image;
  const n = String(index + 1).padStart(2, "0");
  const a = project.accent || "#E8E8E8";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
<rect width="640" height="400" fill="#101010"/>
<g stroke="#E8E8E8" stroke-opacity=".12" stroke-width="1">${Array.from({ length: 9 }, (_, i) => `<path d="M${i * 80} 0V400"/>`).join("")}${Array.from({ length: 6 }, (_, i) => `<path d="M0 ${i * 80}H640"/>`).join("")}</g>
<rect x="70" y="80" width="200" height="240" fill="none" stroke="${a}" stroke-width="2"/>
<rect x="300" y="140" width="130" height="180" fill="${a}" fill-opacity=".85"/>
<rect x="460" y="190" width="110" height="130" fill="none" stroke="#E8E8E8" stroke-opacity=".6" stroke-width="1.5"/>
<path d="M40 320H600" stroke="#E8E8E8" stroke-opacity=".5"/>
<text x="40" y="50" font-family="monospace" font-size="16" letter-spacing="3" fill="#E8E8E8" fill-opacity=".7">PROJECT ${n} — THUMBNAIL PLACEHOLDER</text>
<text x="40" y="364" font-family="monospace" font-size="13" letter-spacing="2" fill="#E8E8E8" fill-opacity=".45">SET image IN config.ts</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
