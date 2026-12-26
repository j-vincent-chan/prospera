"use client";

import { useMemo, useRef } from "react";
import { MapCanvas } from "@/components/orbit/connections/map-canvas";
import { MapTools, PanelSections, type PanelDo } from "@/components/orbit/connections/panel-view";
import { useConnections } from "@/components/orbit/connections/use-connections";
import { useSubject } from "@/components/orbit/connections/use-subject";
import type { MapScope } from "@/lib/orbit/connections/model";
import type { Pack } from "@/lib/orbit/connections/pack";

/**
 * The map of everyone Atlas holds, as Atlas draws it: collaboration groups
 * first, each person's few closest connections, and the evidence behind any
 * pair on request. The map stays in view while the lists beside it scroll
 * with the page; on a narrow screen the map comes first and the lists
 * follow.
 *
 * The lists say everything the picture does, so the picture is never the
 * only way to a fact. Nothing here writes.
 */
export function EveryoneMap({ pack, scope }: { pack: Pack; scope: MapScope }) {
  const c = useConnections("web", pack, scope);
  const act = useMemo<PanelDo>(() => ({ apply: c.apply, point: c.point, type: c.type }), [c.apply, c.point, c.type]);
  const lists = useRef<HTMLDivElement>(null);
  useSubject(lists, c.subject);
  const { panel } = c;

  return (
    <div data-connections="web" className="grid grid-cols-1 gap-y-5 pt-4 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(300px,380px)] min-[1100px]:gap-x-8">
      <div className="flex min-w-0 flex-col items-center gap-2 min-[1100px]:sticky min-[1100px]:top-2 min-[1100px]:self-start">
        {panel.head ? (
          <p data-say="network-also" className="self-start text-[15px] text-orbit-text">
            {panel.head.also}
          </p>
        ) : null}
        {panel.tools ? <MapTools tools={panel.tools} act={act} /> : null}
        {panel.map ? (
          <>
            <p aria-live="polite" data-say="readout" className="flex min-h-[44px] items-center justify-center text-balance text-center text-[14px] text-orbit-ink">
              {c.readout}
            </p>
            <MapCanvas scene={c.scene} pointed={c.pointed} label={panel.map.alt} onHover={c.hover} onPick={c.pick} onShape={c.shape} className="h-[clamp(360px,125vw,520px)] w-full min-[700px]:h-[clamp(400px,62vw,600px)] min-[1100px]:h-[clamp(440px,min(46vw,100vh_-_300px),760px)]" />
            <p className="max-w-[64ch] text-balance text-center text-[14px] text-orbit-muted">{panel.map.caption}</p>
          </>
        ) : null}
      </div>
      <div ref={lists} data-connections-lists="" className="flex min-w-0 flex-col gap-6 min-[1100px]:border-l min-[1100px]:border-orbit-rule min-[1100px]:pl-7">
        <PanelSections sections={c.sections} act={act} />
      </div>
    </div>
  );
}
