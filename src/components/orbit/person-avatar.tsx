"use client";

import { useEffect, useRef, useState } from "react";
import { RingMini } from "@/components/orbit/people/ring-mini";
import { initialsOf } from "@/lib/orbit/photos";
import type { MiniRing } from "@/lib/orbit/ring";
import { cn } from "@/lib/utils/cn";

/**
 * A person as a small round picture: their photo, or, with none, the ring
 * drawn round with their initials inside. The ring is there from the first
 * moment and a photo is laid over it when it arrives, so a slow photo
 * server leaves nobody as an empty circle. A photo that does not load is
 * taken away, so a broken address never shows as a broken picture.
 *
 * It is decoration for the name beside it, and is hidden from a screen
 * reader unless `label` is set.
 */
/** The rings Atlas cuts its glyph into. */
const RINGS = "repeating-radial-gradient(circle at 50% 50%, #000 0 2.5px, transparent 2.5px 6px)";

/** A person's Atlas ring, still: their themes as slices of a circle, cut into rings. `glyph` is a CSS background (`lib/orbit/atlas/geometry`). */
export function AtlasGlyph({ glyph, size = 44, className }: { glyph: string; size?: number; className?: string }) {
  return <span aria-hidden="true" data-glyph="" style={{ width: size, height: size, background: glyph, WebkitMask: RINGS, mask: RINGS }} className={cn("inline-block flex-none rounded-full", className)} />;
}

export function PersonAvatar({ name, photo, size = 28, mini, glyph, label = false, className }: { /** The person's Atlas ring, where the page has it. It stands in alone, with no initials over it. */ glyph?: string | null; name: string; photo: string | null; size?: number; /** The person's own ring, where the page has it. Without one the ring is plain. */ mini?: MiniRing | null; /** Read the name out: for a face that stands without its name beside it. */ label?: boolean; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  /** The photo whose picture has arrived: until then the ring shows under it. */
  const [arrived, setArrived] = useState<string | null>(null);
  const shown = photo && failed !== photo ? photo : null;
  // A photo that arrived before this page was awake told nobody: it is asked.
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (shown && img.current?.complete && img.current.naturalWidth > 0) setArrived(shown);
  }, [shown]);
  const said = label ? { role: "img", "aria-label": name } : { "aria-hidden": true };
  return (
    <span {...said} data-avatar={shown ? "photo" : "ring"} title={label ? name : undefined} style={{ width: size, height: size }} className={cn("relative inline-flex flex-none items-center justify-center overflow-hidden rounded-full bg-orbit-ground", className)}>
      {shown && arrived === shown ? null : (
        <>
          {glyph ? (
            <AtlasGlyph glyph={glyph} size={size} className="absolute inset-0" />
          ) : mini ? (
            <RingMini mini={mini} className="absolute inset-0 size-full" />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className="absolute inset-0 size-full">
              <circle cx="14" cy="14" r="12.4" strokeWidth="1.6" className="stroke-orbit-line" />
            </svg>
          )}
          {glyph ? null : (
            <span aria-hidden="true" style={{ fontSize: Math.max(9, Math.round(size * 0.36)) }} className="relative font-semibold leading-none tracking-[0.02em] text-orbit-muted">
              {initialsOf(name)}
            </span>
          )}
        </>
      )}
      {shown ? (
        // A photo is on UCSF Profiles or behind a signed address: neither goes through the image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={img} src={shown} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={() => setArrived(shown)} onError={() => setFailed(shown)} className="absolute inset-0 size-full rounded-full object-cover" />
      ) : null}
    </span>
  );
}
