import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Engine, FrameState } from "../engine";

const Ctx = createContext<Engine | null>(null);
export const EngineProvider = Ctx.Provider;

export function useEngine(): Engine {
  const e = useContext(Ctx);
  if (!e) throw new Error("useEngine must be used inside <EngineProvider>");
  return e;
}

/** Subscribe to the engine's single animation loop (no extra rAF loops). */
export function useFrame(cb: (f: FrameState) => void) {
  const engine = useEngine();
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(() => engine.subscribe((f) => ref.current(f)), [engine]);
}

/** Re-render only when the selected primitive value changes. */
export function useFrameSelect<T extends string | number | boolean>(
  sel: (f: FrameState) => T,
): T {
  const engine = useEngine();
  const [v, setV] = useState<T>(() => sel(engine.frame));
  const last = useRef(v);
  useFrame((f) => {
    const n = sel(f);
    if (n !== last.current) {
      last.current = n;
      setV(n);
    }
  });
  return v;
}
