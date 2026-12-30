"use client";

import { useMemo, useRef } from "react";
import { MapCanvas } from "@/components/orbit/connections/map-canvas";
import { MapKey, PanelSections, type PanelDo } from "@/components/orbit/connections/panel-view";
import { useConnections, type PairReader } from "@/components/orbit/connections/use-connections";
import { useSubject } from "@/components/orbit/connections/use-subject";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { MapScope } from "@/lib/orbit/connections/model";
import type { Pack } from "@/lib/orbit/connections/pack";
import type { ScreenSection } from "@/lib/orbit/connections/pair-blocks";

/** On a narrow screen the lines that lead (the sentence about this person, and what to show) stay above the map. */
const leads = (section: ScreenSection): string | undefined => (section.key === "egohead" ? "order-[-2] min-[901px]:order-none" : undefined);

/**
 * One person's own Connections map, as Atlas draws it: the person at the
 * centre, their closest connections on rings around them, and the same
 * people as a list beside it. Selecting a person, on the map or in the
 * list, opens the evidence for the pair in the list's place.
 *
 * `ego` is the person's Atlas id, and `fingerprint` their own research
 * themes, drawn at the centre. Nothing here writes.
 */
export function PersonMap({ pack, scope, ego, fingerprint, read }: { pack: Pack; scope: MapScope; ego: string; fingerprint: FingerprintPerson | null; /** How a pair's papers are asked for, where it is not the office's own way. */ read?: PairReader }) {
  const c = useConnections("ego", pack, scope, ego, read);
  const act = useMemo<PanelDo>(() => ({ apply: c.apply, point: c.point, type: c.type }), [c.apply, c.point, c.type]);
  const lists = useRef<HTMLDivElement>(null);
  useSubject(lists, c.subject);
  const { panel } = c;

  // Nobody to draw: the page says so in words, and there is no empty map.
  if (!panel.map)
    return (
      <div ref={lists} data-connections="ego" data-map="none" className="flex max-w-[760px] flex-col gap-5">
        <PanelSections sections={c.sections} act={act} />
      </div>
    );

  return (
    <div ref={lists} data-connections="ego" className="grid grid-cols-1 gap-x-12 gap-y-5 min-[901px]:grid-cols-2 min-[901px]:items-start">
      <div className="contents min-[901px]:flex min-[901px]:min-w-0 min-[901px]:flex-col min-[901px]:gap-5">
        <PanelSections sections={c.sections} act={act} className={leads} />
      </div>
      <div className="order-[-1] flex min-w-0 flex-col items-center gap-2 min-[901px]:sticky min-[901px]:top-2 min-[901px]:order-none">
        <p aria-live="polite" data-say="readout" className="flex min-h-[44px] items-center justify-center text-balance text-center text-[14px] text-orbit-ink">
          {c.readout}
        </p>
        <MapCanvas scene={c.scene} person={fingerprint} pointed={c.pointed} label={panel.map.alt} onHover={c.hover} onPick={c.pick} onShape={c.shape} className="aspect-square w-full max-w-[600px] min-[901px]:max-w-[min(600px,max(340px,100vh_-_250px))]" />
        <MapKey items={panel.map.key} label={panel.map.keyLabel} act={act} />
        <p className="max-w-[52ch] text-balance text-center text-[14px] text-orbit-muted">{panel.map.caption}</p>
      </div>
    </div>
  );
}
