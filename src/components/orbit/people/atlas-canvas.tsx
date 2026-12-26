"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createAtlasEngine, type Engine, type EngineEvents, type EngineInput } from "@/components/orbit/people/atlas-engine";
import { cn } from "@/lib/utils/cn";

/**
 * The box a person's fingerprint is drawn in (`atlas-engine.ts`). The
 * drawing is decoration for the lists beside it, which say the same in
 * words: `label` is what a screen reader hears in its place. The
 * Connections maps have their own box, `connections/map-canvas.tsx`.
 *
 * `input` must keep its identity between renders (`useMemo`), or the
 * picture is laid out again each time.
 */
export function AtlasCanvas({ input, label, className, children, onHover, onPick }: { input: EngineInput; label: string; className?: string; children?: ReactNode } & EngineEvents) {
  const stage = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const events = useRef<EngineEvents>({ onHover, onPick });
  events.current = { onHover, onPick };

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const made = createAtlasEngine(el, { onHover: (at) => events.current.onHover?.(at), onPick: (at) => events.current.onPick?.(at) });
    engine.current = made;
    return () => {
      made?.destroy();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.set(input);
  }, [input]);

  return (
    <div ref={stage} role="img" aria-label={label} data-atlas-canvas={input.mode} className={cn("relative isolate overflow-hidden", className)}>
      {children}
    </div>
  );
}
