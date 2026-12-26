"use client";

import { useEffect, useRef } from "react";
import { createMapEngine, type MapEngine, type MapEngineEvents } from "@/components/orbit/connections/map-engine";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { Pointed, Scene } from "@/lib/orbit/connections/model";
import { cn } from "@/lib/utils/cn";

// A 44px square to press, drawn as a smaller box inside it, as on Atlas's page.
const zoomButton =
  "relative isolate grid h-11 w-11 place-items-center text-[18px] leading-none text-orbit-ink before:absolute before:inset-[5px] before:-z-10 before:rounded-[7px] before:border before:border-orbit-line before:bg-orbit-ground/85 before:content-[''] hover:before:border-orbit-ink";

/**
 * The box a Connections map is drawn in (`map-engine.ts`), with its three
 * zoom buttons. The drawing is a picture of what the lists beside it say in
 * words: `label` is what a screen reader hears in its place.
 *
 * `scene` must keep its identity between renders (`useMemo`), or the map is
 * handed the same picture again each time.
 */
export function MapCanvas({
  scene,
  person,
  pointed,
  label,
  className,
  onHover,
  onPick,
  onShape,
}: {
  scene: Scene | null;
  /** Whose fingerprint is drawn at the centre of a person's own map. */
  person?: FingerprintPerson | null;
  /** What a row of a list beside the map is pointing at. */
  pointed?: Pointed | null;
  label: string;
  className?: string;
} & MapEngineEvents) {
  const stage = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const events = useRef<MapEngineEvents>({ onHover, onPick, onShape });
  events.current = { onHover, onPick, onShape };
  const held = useRef<Pointed | null>(pointed ?? null);
  held.current = pointed ?? null;

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const made = createMapEngine(el, { onHover: (hit) => events.current.onHover?.(hit), onPick: (hit) => events.current.onPick?.(hit), onShape: (wide) => events.current.onShape?.(wide) });
    engine.current = made;
    return () => {
      made?.destroy();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.set(scene, person ?? null);
    // A new picture lets go of whatever was pointed at. A row that still holds the pointer points again.
    if (held.current) engine.current?.point(held.current);
  }, [scene, person]);

  useEffect(() => {
    engine.current?.point(pointed ?? null);
  }, [pointed]);

  return (
    <div className={cn("relative", className)}>
      <div ref={stage} role="img" aria-label={label} data-connections-map={scene?.kind ?? ""} className="absolute inset-0 isolate overflow-hidden" />
      <div role="group" aria-label="Zoom the map" className="absolute bottom-0 right-0 flex flex-col">
        <button type="button" aria-label="Zoom in" title="Zoom in" className={zoomButton} onClick={() => engine.current?.zoom("in")}>
          +
        </button>
        <button type="button" aria-label="Zoom out" title="Zoom out" className={zoomButton} onClick={() => engine.current?.zoom("out")}>
          −
        </button>
        <button type="button" aria-label="Show the whole map" title="Show the whole map" className={zoomButton} onClick={() => engine.current?.zoom("fit")}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
          </svg>
        </button>
      </div>
    </div>
  );
}
