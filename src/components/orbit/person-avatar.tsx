"use client";

import { useState } from "react";
import { RingMini } from "@/components/orbit/people/ring-mini";
import { initialsOf, namesLine, type Face } from "@/lib/orbit/photos";
import type { MiniRing } from "@/lib/orbit/ring";
import { cn } from "@/lib/utils/cn";

/**
 * A person as a small round picture: their photo, or, with none, the ring
 * drawn round with their initials inside. A photo that does not load gives
 * way to the ring, so a broken address never shows as a broken picture.
 *
 * It is decoration for the name beside it, and is hidden from a screen
 * reader unless `label` is set.
 */
export function PersonAvatar({ name, photo, size = 28, mini, label = false, className }: { name: string; photo: string | null; size?: number; /** The person's own ring, where the page has it. Without one the ring is plain. */ mini?: MiniRing | null; /** Read the name out: for a face that stands without its name beside it. */ label?: boolean; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const shown = photo && failed !== photo ? photo : null;
  const said = label ? { role: "img", "aria-label": name } : { "aria-hidden": true };
  return (
    <span {...said} data-avatar={shown ? "photo" : "ring"} title={label ? name : undefined} style={{ width: size, height: size }} className={cn("relative inline-flex flex-none items-center justify-center overflow-hidden rounded-full bg-orbit-ground", className)}>
      {shown ? (
        // A photo is on UCSF Profiles or behind a signed address: neither goes through the image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shown} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(shown)} className="size-full rounded-full object-cover" />
      ) : (
        <>
          {mini ? (
            <RingMini mini={mini} className="absolute inset-0 size-full" />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className="absolute inset-0 size-full">
              <circle cx="14" cy="14" r="12.4" strokeWidth="1.6" className="stroke-orbit-line" />
            </svg>
          )}
          <span aria-hidden="true" style={{ fontSize: Math.max(9, Math.round(size * 0.36)) }} className="relative font-semibold leading-none tracking-[0.02em] text-orbit-muted">
            {initialsOf(name)}
          </span>
        </>
      )}
    </span>
  );
}

/**
 * A few people as overlapping round pictures: who a row is about, at a
 * glance. The names are read out once for the group.
 */
export function PersonFaces({ people, max = 4, size = 26, className }: { people: readonly Face[]; max?: number; size?: number; className?: string }) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <span role="img" aria-label={namesLine(people.map((p) => p.name))} data-faces={people.length} className={cn("inline-flex flex-none items-center", className)}>
      {shown.map((p, i) => (
        <span key={p.id} title={p.name} style={{ marginLeft: i ? -Math.round(size * 0.28) : 0, zIndex: shown.length - i }} className="relative inline-flex rounded-full ring-2 ring-orbit-ground">
          <PersonAvatar name={p.name} photo={p.photo} size={size} />
        </span>
      ))}
      {more > 0 ? (
        <span aria-hidden="true" className="pl-1.5 text-[12px] font-medium text-orbit-muted">
          +{more}
        </span>
      ) : null}
    </span>
  );
}
