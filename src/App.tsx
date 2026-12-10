import { useEffect, useRef, useState } from "react";
import { Engine } from "./portfolio/engine";
import { EngineProvider } from "./portfolio/ui/hooks";
import { Coords, Cursor, Hud, Notice, Rail, Timeline } from "./portfolio/ui/Chrome";
import { Chart, Contact, Intro, Labels, Popup } from "./portfolio/ui/Scenes";

export default function App() {
  // One engine instance owns the WebGL scene, the loop and the progress value.
  const [engine] = useState(() => new Engine());
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    engine.mount(host);
    return () => engine.unmount();
  }, [engine]);

  return (
    <EngineProvider value={engine}>
      <main className="stage">
        <div ref={hostRef} className="gl-host" />
        <div className="vignette" aria-hidden="true" />

        <Intro />
        <Chart />
        <Labels />
        <Popup />
        <Contact />

        <Hud />
        <Coords />
        <Rail />
        <Timeline />
        <Notice />
        <Cursor />
      </main>
    </EngineProvider>
  );
}
