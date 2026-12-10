import { useEffect, useRef } from "react";
import { clamp, damp } from "../journey";
import { useEngine, useFrame, useFrameSelect } from "./hooks";

/* ───────────────────────────────── top HUD ──────────────────────────────── */

export function Hud() {
  const engine = useEngine();
  const { owner } = engine.cfg;
  const chapter = useFrameSelect((f) => f.chapter);
  const mode = useFrameSelect((f) => f.mode);
  const paused = useFrameSelect((f) => f.paused);
  const live = useFrameSelect((f) => f.moving);
  const ch = engine.chapters[chapter];
  const total = String(engine.chapters.length).padStart(2, "0");

  return (
    <header className="hud" data-no-drag>
      <div className="hud-left">
        <span className="brand-name">{owner.shortName}</span>
        <span className="brand-sub">{owner.role}</span>
      </div>

      <div className="hud-center">
        <div className="mode-toggle" role="group" aria-label="Navigation mode">
          <button
            type="button"
            className={mode === "manual" ? "is-on" : ""}
            aria-pressed={mode === "manual"}
            onClick={() => engine.setMode("manual")}
          >
            Manual
          </button>
          <button
            type="button"
            className={mode === "sim" ? "is-on" : ""}
            aria-pressed={mode === "sim"}
            onClick={() => engine.setMode("sim")}
          >
            Simulation
          </button>
        </div>
        {mode === "sim" && (
          <button
            type="button"
            className="pause-btn"
            onClick={() => engine.setPaused(!paused)}
            aria-label={paused ? "Resume automatic travel" : "Pause automatic travel"}
          >
            {paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>

      <div className="hud-right" aria-live="polite">
        <span className="chapter-num">
          {ch.number}
          <i>/{total}</i>
        </span>
        <span className="chapter-name">{ch.name}</span>
        <span className={`activity ${live ? "is-live" : ""}`} aria-hidden="true" />
      </div>
    </header>
  );
}

/* ─────────────────────────── bottom timeline scrubber ───────────────────── */

export function Timeline() {
  const engine = useEngine();
  const chapter = useFrameSelect((f) => f.chapter);
  const mode = useFrameSelect((f) => f.mode);
  const paused = useFrameSelect((f) => f.paused);
  const playing = mode === "sim" && !paused;

  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const readRef = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const last = useRef(-1);

  useFrame((f) => {
    if (Math.abs(f.progress - last.current) < 1e-5) return;
    last.current = f.progress;
    const p = f.progress;
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${p})`;
    if (thumbRef.current) thumbRef.current.style.left = `${p * 100}%`;
    if (readRef.current) readRef.current.textContent = String(Math.round(p * 100)).padStart(3, "0");
  });

  const posToP = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return clamp((clientX - r.left) / Math.max(1, r.width));
  };

  return (
    <footer className="timeline" data-no-drag>
      <button
        type="button"
        className="tl-play"
        onClick={() => engine.togglePlay()}
        aria-label={playing ? "Pause automatic travel" : "Start automatic travel"}
      >
        {playing ? (
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <rect x="2" y="1.5" width="2.6" height="9" fill="currentColor" />
            <rect x="7.4" y="1.5" width="2.6" height="9" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2.5 1.2 10.5 6l-8 4.8z" fill="currentColor" />
          </svg>
        )}
      </button>

      <div
        ref={trackRef}
        className="tl-track"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest(".tl-marker")) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          engine.scrubTo(posToP(e.clientX));
        }}
        onPointerMove={(e) => {
          if (dragging.current) engine.scrubTo(posToP(e.clientX));
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <div className="tl-line" />
        <div ref={fillRef} className="tl-fill" />
        {engine.chapters.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`tl-marker ${c.index === chapter ? "is-current" : ""} ${
              c.index < chapter ? "is-past" : ""
            }`}
            style={{ left: `${c.start * 100}%` }}
            onClick={() => engine.goToChapter(c.index)}
            aria-label={`Go to chapter ${c.number}: ${c.name}`}
            aria-current={c.index === chapter ? "step" : undefined}
          >
            <span className="tl-tick" />
            <span className="tl-label">
              <b>{c.number}</b>
              <em>{c.name}</em>
            </span>
          </button>
        ))}
        <div ref={thumbRef} className="tl-thumb" />
      </div>

      <span className="tl-readout">
        <span ref={readRef}>000</span>
        <i>%</i>
      </span>
    </footer>
  );
}

/* ─────────────────────────────── right progress rail ────────────────────── */

export function Rail() {
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const last = useRef(-1);
  useFrame((f) => {
    if (Math.abs(f.progress - last.current) < 1e-5) return;
    last.current = f.progress;
    if (fillRef.current) fillRef.current.style.transform = `scaleY(${f.progress})`;
    if (thumbRef.current) thumbRef.current.style.top = `${f.progress * 100}%`;
    if (pctRef.current) pctRef.current.textContent = `${String(Math.round(f.progress * 100)).padStart(3, "0")}`;
  });
  return (
    <aside className="rail" aria-hidden="true">
      <span className="rail-cap">00</span>
      <div className="rail-line">
        <div ref={fillRef} className="rail-fill" />
        <div ref={thumbRef} className="rail-thumb" />
      </div>
      <span className="rail-cap">
        <span ref={pctRef}>000</span>%
      </span>
    </aside>
  );
}

/* ─────────────────────────────── coordinates HUD ────────────────────────── */

export function Coords() {
  const ref = useRef<HTMLDivElement>(null);
  const lastT = useRef(0);
  useFrame((f) => {
    if (f.time - lastT.current < 0.1 || !ref.current) return;
    lastT.current = f.time;
    const fmt = (v: number) => (v < 0 ? "−" : "+") + Math.abs(v).toFixed(1).padStart(6, "0");
    ref.current.textContent = `X ${fmt(f.camera.x)}   Y ${fmt(f.camera.y)}   Z ${fmt(f.camera.z)}   V ${(
      f.speed * 100
    )
      .toFixed(0)
      .padStart(3, "0")}`;
  });
  return <div ref={ref} className="coords" aria-hidden="true" />;
}

/* ──────────────────────────────── custom cursor ─────────────────────────── */

export function Cursor() {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const pos = useRef({ x: -100, y: -100, rx: -100, ry: -100, seen: false });
  const enabled = useRef(false);

  useEffect(() => {
    const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
    enabled.current = fine;
    if (!fine) return;
    document.body.classList.add("has-cursor");

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const p = pos.current;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!p.seen) {
        p.seen = true;
        p.rx = p.x;
        p.ry = p.y;
        dotRef.current?.classList.add("is-visible");
        ringRef.current?.classList.add("is-visible");
      }
      if (dotRef.current)
        dotRef.current.style.transform = `translate3d(${p.x}px,${p.y}px,0) translate(-50%,-50%)`;
    };
    const onOver = (e: PointerEvent) => {
      const t = e.target as Element | null;
      const hot = !!t?.closest("a, button, [data-cursor], input, .tl-track");
      ringRef.current?.classList.toggle("is-hover", hot);
      dotRef.current?.classList.toggle("is-hover", hot);
    };
    const onDown = () => ringRef.current?.classList.add("is-down");
    const onUp = () => ringRef.current?.classList.remove("is-down");
    const onLeave = () => {
      dotRef.current?.classList.remove("is-visible");
      ringRef.current?.classList.remove("is-visible");
      pos.current.seen = false;
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerover", onOver);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      document.body.classList.remove("has-cursor");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerover", onOver);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  // The ring trails the dot, driven by the engine's single loop.
  useFrame((f) => {
    if (!enabled.current || !ringRef.current) return;
    const p = pos.current;
    p.rx = damp(p.rx, p.x, 14, f.dt);
    p.ry = damp(p.ry, p.y, 14, f.dt);
    ringRef.current.style.transform = `translate3d(${p.rx}px,${p.ry}px,0) translate(-50%,-50%)`;
  });

  return (
    <>
      <div ref={ringRef} className="cursor-ring" aria-hidden="true">
        <span />
      </div>
      <div ref={dotRef} className="cursor-dot" aria-hidden="true" />
    </>
  );
}

/* ───────────────────────────── WebGL fallback notice ────────────────────── */

export function Notice() {
  const webgl = useFrameSelect((f) => f.webgl);
  if (webgl) return null;
  return (
    <div className="notice" role="status">
      WebGL is unavailable on this device — the 3D environment is disabled, but the journey,
      timeline and content still work.
    </div>
  );
}
