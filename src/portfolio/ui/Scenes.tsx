import { useMemo, useRef } from "react";
import type { Milestone } from "../journey";
import { clamp, easeInOutCubic, lerp, resolveThumb, smoothstep } from "../journey";
import { useEngine, useFrame, useFrameSelect } from "./hooks";

const pad2 = (n: number) => String(n).padStart(2, "0");
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(t), 3);

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Scroll-driven 4-stage perspective card motion:
 * A (distant) → B (approaching) → C (settled readable) → D (transitioning out).
 */
function cardMotion(local: number, inFrac: number, outFrac: number, reduced: boolean) {
  if (local <= inFrac) {
    const t = clamp(local / Math.max(1e-4, inFrac));
    const e = easeOutCubic(t);
    const o = smoothstep(0, 0.72, t);
    if (reduced) return { o, scale: 1, z: 0, inward: 0, y: 0, blur: 0 };
    return {
      o,
      scale: lerp(0.36, 1, e),
      z: lerp(-420, 0, e),
      inward: 1 - e,
      y: lerp(22, 0, e),
      blur: (1 - smoothstep(0, 0.65, t)) * 2.4,
    };
  }
  if (local < outFrac) {
    return { o: 1, scale: 1, z: 0, inward: 0, y: 0, blur: 0 };
  }
  const t = smoothstep(outFrac, 1, local);
  const o = 1 - t;
  if (reduced) return { o, scale: 1, z: 0, inward: 0, y: 0, blur: 0 };
  return {
    o,
    scale: lerp(1, 1.1, t),
    z: lerp(0, 75, t),
    inward: -0.32 * t,
    y: lerp(0, -10, t),
    blur: t * 1.4,
  };
}

/* ───────────────────────── chapter 01 — cinematic intro ─────────────────── */

export function Intro() {
  const engine = useEngine();
  const { cfg } = engine;
  const lines = useMemo(
    () =>
      cfg.introLines.map((l) =>
        l.replace("{name}", cfg.owner.name).replace("{role}", cfg.owner.role),
      ),
    [cfg],
  );
  const els = useRef<Array<HTMLDivElement | null>>([]);
  const cache = useRef<string[]>([]);
  const hintRef = useRef<HTMLDivElement>(null);
  const hintCache = useRef("");

  useFrame((f) => {
    const p = f.progress;
    const ch0 = engine.chapters[0];
    const n = lines.length;
    const s = ch0.start;
    const e = ch0.end;
    const len = (e - s) / n;
    const fade = len * 0.3;
    for (let i = 0; i < n; i++) {
      const el = els.current[i];
      if (!el) continue;
      const a = s + i * len;
      const b = a + len;
      const inT = i === 0 ? 1 : smoothstep(a - fade * 0.5, a + fade * 0.5, p);
      const outT =
        i === n - 1
          ? 1 - smoothstep(e + 0.008, e + 0.04, p)
          : 1 - smoothstep(b - fade * 0.5, b + fade * 0.5, p);
      const o = inT * outT;
      const y = (1 - inT) * 34 - (1 - outT) * 34;
      const blur = (1 - o) * 14;
      const key = `${o.toFixed(3)}|${y.toFixed(1)}|${blur.toFixed(1)}`;
      if (cache.current[i] === key) continue;
      cache.current[i] = key;
      el.style.opacity = o.toFixed(3);
      el.style.visibility = o < 0.005 ? "hidden" : "visible";
      el.style.transform = `translate3d(0,${y.toFixed(1)}px,0)`;
      el.style.filter = blur < 0.05 ? "none" : `blur(${blur.toFixed(1)}px)`;
    }
    if (hintRef.current) {
      const h = (1 - smoothstep(0.003, 0.03, p)).toFixed(3);
      if (hintCache.current !== h) {
        hintCache.current = h;
        hintRef.current.style.opacity = h;
      }
    }
  });

  return (
    <section className="intro" aria-label="Introduction">
      {lines.map((t, i) => (
        <div
          key={i}
          ref={(el) => {
            els.current[i] = el;
          }}
          className="intro-line"
        >
          <span className="intro-idx">
            {pad2(i + 1)} / {pad2(lines.length)}
          </span>
          <p className="intro-text">{t}</p>
        </div>
      ))}
      <div ref={hintRef} className="scroll-hint" aria-hidden="true">
        <span className="hint-desktop">Scroll to travel</span>
        <span className="hint-touch">Swipe up to travel</span>
        <i />
      </div>
    </section>
  );
}

/* ───────────────────────── projected 3D milestone labels ────────────────── */

function labelText(m: Milestone, cfg: ReturnType<typeof useEngine>["cfg"]) {
  switch (m.kind) {
    case "about":
      return "About";
    case "skill":
      return cfg.skills[m.ref].category;
    case "project":
      return cfg.projects[m.ref].title;
    case "data":
      return "Data";
    default:
      return "Contact";
  }
}

export function Labels() {
  const engine = useEngine();
  const els = useRef<Array<HTMLButtonElement | null>>([]);
  const cache = useRef<string[]>([]);

  useFrame((f) => {
    for (let i = 0; i < f.labels.length; i++) {
      const el = els.current[i];
      if (!el) continue;
      const l = f.labels[i];
      const key =
        l.o < 0.01 ? "off" : `${l.x.toFixed(1)}|${l.y.toFixed(1)}|${l.o.toFixed(2)}|${l.h > 0.5 ? 1 : 0}`;
      if (cache.current[i] === key) continue;
      cache.current[i] = key;
      if (key === "off") {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        continue;
      }
      el.style.visibility = "visible";
      el.style.opacity = l.o.toFixed(2);
      el.style.pointerEvents = l.o > 0.5 ? "auto" : "none";
      el.style.transform = `translate3d(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px,0) translate(-50%,-100%)`;
      el.classList.toggle("is-hot", l.h > 0.5);
    }
  });

  return (
    <div className="labels">
      {engine.milestones.map((m, i) => (
        <button
          key={m.id}
          type="button"
          ref={(el) => {
            els.current[i] = el;
          }}
          className="ms-label"
          style={{ visibility: "hidden", opacity: 0 }}
          onClick={() => engine.focusMilestone(i)}
          aria-label={`${engine.chapters[m.chapter].name}: ${labelText(m, engine.cfg)}`}
        >
          <span className="ms-num">{engine.chapters[m.chapter].number}</span>
          <span className="ms-name">{labelText(m, engine.cfg)}</span>
          <span className="ms-stem" />
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────────── milestone popup ──────────────────────────── */

function LinkBtn({ href, children }: { href: string; children: string }) {
  if (!href) {
    return (
      <span className="btn is-disabled" aria-disabled="true" title="Add this URL in config.ts">
        {children} <small>· not set</small>
      </span>
    );
  }
  return (
    <a className="btn" href={href} target="_blank" rel="noopener noreferrer">
      {children} <span aria-hidden="true">↗</span>
    </a>
  );
}

function PopupBody({ ms }: { ms: Milestone }) {
  const { cfg, chapters, milestones } = useEngine();
  const ch = chapters[ms.chapter];
  const siblings = milestones.filter((m) => m.kind === ms.kind);
  const counter = siblings.length > 1 ? ` — ${pad2(ms.ref + 1)}/${pad2(siblings.length)}` : "";
  const kicker = (
    <div className="pop-kicker">
      {ch.number} / {ch.name.toUpperCase()}
      {counter}
    </div>
  );

  if (ms.kind === "about") {
    const { owner, about } = cfg;
    return (
      <>
        {kicker}
        <h2 className="pop-title">{about.heading}</h2>
        <p className="pop-text">{about.description}</p>
        <dl className="pop-meta">
          <div>
            <dt>Name</dt>
            <dd>{owner.name}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{owner.role}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{owner.location}</dd>
          </div>
          <div>
            <dt>Experience</dt>
            <dd>{owner.experience}</dd>
          </div>
        </dl>
        <div className="pop-label">Interests</div>
        <ul className="pop-tags">
          {about.interests.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </>
    );
  }

  if (ms.kind === "skill") {
    const g = cfg.skills[ms.ref];
    return (
      <>
        {kicker}
        <h2 className="pop-title">{g.category}</h2>
        <ul className="pop-list">
          {g.items.map((it, i) => (
            <li key={i}>
              <span>{pad2(i + 1)}</span>
              {it}
            </li>
          ))}
        </ul>
      </>
    );
  }

  const pr = cfg.projects[ms.ref];
  return (
    <>
      {kicker}
      <div className="pop-thumb" style={{ ["--accent" as string]: pr.accent }}>
        <img src={resolveThumb(pr, ms.ref)} alt={`${pr.title} thumbnail`} draggable={false} />
      </div>
      <h2 className="pop-title">{pr.title}</h2>
      <p className="pop-text">{pr.description}</p>
      <ul className="pop-tags">
        {pr.technologies.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
      <div className="pop-actions">
        <LinkBtn href={pr.caseStudyUrl}>Case study</LinkBtn>
        <LinkBtn href={pr.liveUrl}>Live demo</LinkBtn>
      </div>
    </>
  );
}

export function Popup() {
  const engine = useEngine();
  const activeIdx = useFrameSelect((f) => f.active);
  const popupOpen = useFrameSelect((f) => f.popupOpen);
  const ms = activeIdx >= 0 ? engine.milestones[activeIdx] : null;
  const open = activeIdx >= 0 && popupOpen;
  const dismissed = activeIdx >= 0 && !popupOpen;
  // The panel sits opposite the 3D block it describes.
  const side = ms ? (ms.side > 0 ? "left" : "right") : "left";

  const wrapRef = useRef<HTMLElement>(null);
  const cache = useRef("");

  useFrame((f) => {
    const el = wrapRef.current;
    if (!el) return;
    const m = f.active >= 0 ? engine.milestones[f.active] : null;
    if (!m || !m.popup) {
      if (cache.current !== "off") {
        cache.current = "off";
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.style.filter = "none";
      }
      return;
    }

    const len = Math.max(1e-4, m.end - m.start);
    const local = clamp((f.progress - m.start) / len);
    const inFrac = Math.min(0.36, 0.028 / len);
    const outFrac = 1 - Math.min(0.28, 0.024 / len);
    const cm = cardMotion(local, inFrac, outFrac, prefersReducedMotion());
    const xPx = (m.side > 0 ? 1 : -1) * 76 * cm.inward;

    const key = `${m.id}|${f.popupOpen ? 1 : 0}|${cm.o.toFixed(3)}|${cm.scale.toFixed(3)}|${cm.z.toFixed(1)}|${xPx.toFixed(1)}|${cm.y.toFixed(1)}|${cm.blur.toFixed(1)}`;
    if (cache.current === key) return;
    cache.current = key;

    const vis = cm.o >= 0.004;
    el.style.visibility = vis ? "visible" : "hidden";
    el.style.opacity = cm.o.toFixed(3);
    el.style.pointerEvents = vis && cm.o > 0.05 && f.popupOpen ? "auto" : "none";
    el.style.setProperty("--pop-s", cm.scale.toFixed(4));
    el.style.setProperty("--pop-z", `${cm.z.toFixed(1)}px`);
    el.style.setProperty("--pop-x", `${xPx.toFixed(1)}px`);
    el.style.setProperty("--pop-y", `${cm.y.toFixed(1)}px`);
    el.style.filter = cm.blur < 0.05 ? "none" : `blur(${cm.blur.toFixed(1)}px)`;
  });

  return (
    <aside
      ref={wrapRef}
      className={`popup ${open ? "is-open" : ""} ${dismissed ? "is-dismissed" : ""}`}
      data-side={side}
      data-kind={ms?.kind}
      aria-hidden={!open}
      aria-label="Milestone details"
    >
      {ms && (
        <div className="popup-inner" key={ms.id}>
          <button
            type="button"
            className="pop-close"
            onClick={() => engine.dismissPopup()}
            aria-label="Close panel"
            tabIndex={open ? 0 : -1}
          >
            ×
          </button>
          <PopupBody ms={ms} />
        </div>
      )}
    </aside>
  );
}

/* ───────────────────────── chapter 06 — animated SVG chart ──────────────── */

const CW = 800;
const CH = 340;
const ML = 56;
const MR = 28;
const MT = 22;
const MB = 44;

export function Chart() {
  const engine = useEngine();
  const { chart } = engine.cfg;
  const chIdx = engine.chapters.findIndex((c) => c.id === "data");
  const ch = engine.chapters[chIdx];

  const n = chart.xLabels.length;
  const plotW = CW - ML - MR;
  const plotH = CH - MT - MB;
  const xAt = (i: number) => ML + (n > 1 ? i / (n - 1) : 0.5) * plotW;
  const yAt = (v: number) => MT + plotH * (1 - clamp(v / chart.max));
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  const wrapRef = useRef<HTMLElement>(null);
  const paths = useRef<Array<SVGPathElement | null>>([]);
  const dots = useRef<Array<SVGGElement | null>>([]);
  const vals = useRef<Array<HTMLSpanElement | null>>([]);
  const cache = useRef("");

  useFrame((f) => {
    if (!ch || !wrapRef.current) return;
    const local = clamp((f.progress - ch.start) / Math.max(1e-6, ch.end - ch.start));
    const cm = cardMotion(local, 0.18, 0.84, prefersReducedMotion());
    const draw = clamp((local - 0.04) / 0.56);
    const key = `${cm.o.toFixed(3)}|${cm.scale.toFixed(3)}|${cm.z.toFixed(1)}|${cm.y.toFixed(1)}|${cm.blur.toFixed(1)}|${draw.toFixed(4)}`;
    if (cache.current === key) return;
    cache.current = key;

    const w = wrapRef.current;
    w.style.opacity = cm.o.toFixed(3);
    w.style.visibility = cm.o < 0.004 ? "hidden" : "visible";
    if (cm.o < 0.004) return;
    w.style.setProperty("--card-s", cm.scale.toFixed(4));
    w.style.setProperty("--card-z", `${cm.z.toFixed(1)}px`);
    w.style.setProperty("--card-y", `${cm.y.toFixed(1)}px`);
    w.style.filter = cm.blur < 0.05 ? "none" : `blur(${cm.blur.toFixed(1)}px)`;

    const S = chart.series.length;
    const stag = 0.07;
    chart.series.forEach((s, i) => {
      const fi = easeInOutCubic(clamp((draw - i * stag) / Math.max(0.2, 1 - (S - 1) * stag)));
      const pathEl = paths.current[i];
      if (pathEl) pathEl.style.strokeDashoffset = String(1 - fi);
      const fx = fi * (s.values.length - 1);
      const i0 = Math.min(s.values.length - 1, Math.floor(fx));
      const i1 = Math.min(s.values.length - 1, i0 + 1);
      const v = lerp(s.values[i0], s.values[i1], fx - i0);
      const dot = dots.current[i];
      if (dot) {
        dot.setAttribute("transform", `translate(${xAt(fx).toFixed(1)} ${yAt(v).toFixed(1)})`);
        dot.style.opacity = fi > 0.002 ? "1" : "0";
      }
      const vEl = vals.current[i];
      if (vEl) vEl.textContent = String(Math.round(v)).padStart(2, "0");
    });
  });

  if (!ch) return null;

  return (
    <section ref={wrapRef} className="chart" style={{ visibility: "hidden", opacity: 0 }}>
      <header className="chart-head">
        <div>
          <div className="pop-kicker">
            {ch.number} / {ch.name.toUpperCase()}
          </div>
          <h2 className="pop-title">{chart.title}</h2>
        </div>
        {chart.isPlaceholder && (
          <p className="chart-note">Placeholder values — edit in src/portfolio/config.ts</p>
        )}
      </header>

      <svg
        viewBox={`0 0 ${CW} ${CH}`}
        className="chart-svg"
        role="img"
        aria-label={`${chart.title}: ${chart.series
          .map((s) => `${s.label} ${s.values.join(", ")}`)
          .join("; ")}`}
      >
        {ticks.map((t) => {
          const y = MT + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={ML} x2={CW - MR} y1={y} y2={y} className="c-grid" />
              <text x={ML - 10} y={y + 4} textAnchor="end" className="c-axis">
                {Math.round(t * chart.max)}
              </text>
            </g>
          );
        })}
        {chart.xLabels.map((l, i) => (
          <g key={i}>
            <line x1={xAt(i)} x2={xAt(i)} y1={MT} y2={MT + plotH} className="c-grid c-grid-v" />
            <text x={xAt(i)} y={CH - MB + 24} textAnchor="middle" className="c-axis">
              {l}
            </text>
          </g>
        ))}
        <text x={ML} y={12} className="c-axis c-unit">
          {chart.yLabel}
        </text>

        {chart.series.map((s, i) => (
          <path
            key={s.label}
            ref={(el) => {
              paths.current[i] = el;
            }}
            d={`M${s.values.map((v, k) => `${xAt(k).toFixed(1)} ${yAt(v).toFixed(1)}`).join(" L")}`}
            pathLength={1}
            className="c-line"
            stroke={s.color}
            style={{ strokeDasharray: 1, strokeDashoffset: 1 }}
          />
        ))}
        {chart.series.map((s, i) => (
          <g
            key={s.label}
            ref={(el) => {
              dots.current[i] = el;
            }}
            style={{ opacity: 0 }}
          >
            <circle r={9} fill="none" stroke={s.color} strokeOpacity={0.4} />
            <circle r={3.6} fill={s.color} />
          </g>
        ))}
      </svg>

      <ul className="chart-legend">
        {chart.series.map((s, i) => (
          <li key={s.label}>
            <i style={{ background: s.color }} />
            <span className="lg-name">{s.label}</span>
            <span
              className="lg-val"
              ref={(el) => {
                vals.current[i] = el;
              }}
            >
              00
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────────── chapter 07 — contact ─────────────────────── */

function normalise(v: string, prefix: string) {
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : prefix + v.replace(/^@/, "");
}

export function Contact() {
  const engine = useEngine();
  const { contact } = engine.cfg;
  const ch = engine.chapters.find((c) => c.id === "contact");
  const ref = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const cache = useRef("");

  useFrame((f) => {
    if (!ch || !ref.current || !innerRef.current) return;
    const t = smoothstep(ch.start - 0.025, ch.start + 0.003, f.progress);
    const reduced = prefersReducedMotion();
    const e = easeOutCubic(t);
    const scale = reduced ? 1 : lerp(0.45, 1, e);
    const z = reduced ? 0 : lerp(-340, 0, e);
    const y = reduced ? 0 : lerp(20, 0, e);
    const key = `${t.toFixed(3)}|${scale.toFixed(3)}|${z.toFixed(1)}`;
    if (cache.current === key) return;
    cache.current = key;

    const el = ref.current;
    el.style.opacity = t.toFixed(3);
    el.style.visibility = t < 0.004 ? "hidden" : "visible";
    innerRef.current.style.transform = `perspective(1200px) translate3d(0,${y.toFixed(1)}px,${z.toFixed(1)}px) scale(${scale.toFixed(4)})`;
  });

  if (!ch) return null;

  const rows: Array<{ label: string; href: string; text: string; ph: string; external: boolean }> = [
    {
      label: "Email",
      href: contact.email ? `mailto:${contact.email}` : "",
      text: contact.email,
      ph: "[ADD EMAIL]",
      external: false,
    },
    {
      label: "GitHub",
      href: normalise(contact.github, "https://github.com/"),
      text: contact.github.replace(/^https?:\/\/(www\.)?/i, ""),
      ph: "[ADD GITHUB]",
      external: true,
    },
    {
      label: "LinkedIn",
      href: normalise(contact.linkedin, "https://www.linkedin.com/in/"),
      text: contact.linkedin.replace(/^https?:\/\/(www\.)?/i, ""),
      ph: "[ADD LINKEDIN]",
      external: true,
    },
    {
      label: "Résumé",
      href: contact.resume,
      text: "Download PDF",
      ph: "[ADD RÉSUMÉ]",
      external: true,
    },
  ];

  return (
    <section ref={ref} className="contact" style={{ visibility: "hidden", opacity: 0 }}>
      <div ref={innerRef} className="contact-inner">
        <div className="pop-kicker">
          {ch.number} / {ch.name.toUpperCase()}
        </div>
        <h2 className="contact-title">{contact.heading}</h2>
        <ul className="contact-list">
          {rows.map((r) => (
            <li key={r.label}>
              <span className="cl-label">{r.label}</span>
              {r.href ? (
                <a
                  href={r.href}
                  {...(r.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  {...(r.label === "Résumé" ? { download: true } : {})}
                >
                  {r.text} <span aria-hidden="true">↗</span>
                </a>
              ) : (
                <span className="cl-empty">{r.ph}</span>
              )}
            </li>
          ))}
        </ul>
        <div className="contact-actions">
          <button type="button" className="btn" onClick={() => engine.replay()}>
            ↺ Replay journey
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => engine.goToChapter(0)}>
            Back to intro
          </button>
        </div>
      </div>
    </section>
  );
}
