"use client";

import { useMemo, useState } from "react";
import { AtlasCanvas } from "@/components/orbit/people/atlas-canvas";
import type { EngineInput } from "@/components/orbit/people/atlas-engine";
import { fingerprintReadout, geo, type FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { MeResearch } from "@/lib/orbit/investigator/me-research";
import type { PapersView } from "@/lib/orbit/people/papers";

/**
 * The same papers as a ring, for My research: the drawing the office's
 * profile shows, from the papers the page already holds. Fetched only when
 * it is asked for (`me-research-screen.tsx`).
 */
export function MeRing({ ring, papers, theme, onTheme }: { ring: NonNullable<MeResearch["record"]>["ring"]; papers: PapersView; theme: number | null; onTheme: (k: number) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const person = useMemo<FingerprintPerson>(() => ({ id: "me", seed: ring.seed, themes: ring.themes, papers: papers.rows.filter((p) => !p.note).map((p) => ({ pmid: p.pmid, title: p.title, journal: p.journal, year: p.year, k: p.themeK, led: p.led, decision: "accept" as const })) }), [ring, papers.rows]);
  const G = useMemo(() => geo(person), [person]);
  const drawn = theme != null && theme >= 0 ? theme : null;
  const input = useMemo<EngineInput>(() => ({ mode: "print", person, theme: drawn, who: 0 }), [person, drawn]);
  return (
    <div data-me-ring className="flex flex-col items-center gap-3">
      <AtlasCanvas
        input={input}
        label="Your papers as a ring. Each theme is a slice and each ring a year, with the oldest at the centre. The themes below give the same information in text."
        className="aspect-square w-[min(100%,480px)] cursor-crosshair"
        onHover={(at) => setHover(at?.kind === "theme" ? fingerprintReadout(G, at) : null)}
        onPick={(at) => {
          if (at.kind === "theme") onTheme(at.k);
        }}
      />
      <p aria-live="polite" className="min-h-[1.5em] text-center text-[14px] text-orbit-ink">
        {hover ?? (drawn != null ? `${ring.themes[drawn]?.name ?? "One theme"} is selected.` : "Point at the ring to read a year. Select a slice to see its papers.")}
      </p>
      <p className="max-w-[56ch] text-center text-[13px] text-orbit-muted">The angle is the theme, the distance is the year, and a dash is a paper. The brightest are papers you led. It does not measure fit.</p>
    </div>
  );
}
