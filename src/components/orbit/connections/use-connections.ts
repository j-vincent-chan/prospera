"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadPairEvidenceAction } from "@/app/actions/orbit-connections-actions";
import type { Hit, MapScope, Pointed, Scene } from "@/lib/orbit/connections/model";
import { hydrate, type Pack } from "@/lib/orbit/connections/pack";
import type { PairEvidence } from "@/lib/orbit/connections/pair";
import { withPairEvidence, type PairState, type ScreenSection } from "@/lib/orbit/connections/pair-blocks";
import { panelOf, type Panel } from "@/lib/orbit/connections/panel";
import { initialState, pickOf, sayOf, sceneOf, typed, type MapState, type Mode, type Patch } from "@/lib/orbit/connections/view";

/** Asks the server for the papers behind one pair. */
export type PairReader = (first: string, second: string) => Promise<{ ok: true; evidence: PairEvidence } | { ok: false; error: string }>;
const officeReader: PairReader = (first, second) => loadPairEvidenceAction({ first, second });

/** A map's width over its height before it has been measured: the map of everyone is wide, a person's own is square. */
const FIRST_SHAPE: Record<Mode, number> = { web: 1.6, ego: 1 };

export type Connections = {
  /** The picture to draw; null where there is nothing to draw. */
  scene: Scene | null;
  /** Everything said beside and around the map. */
  panel: Panel;
  /** The panel's sections, with the open pair's papers fitted in once they have been read. */
  sections: ScreenSection[];
  /** The line above the map: what the pointer is on, or what the map shows. */
  readout: string;
  /** What a row of a list is pointing at. */
  pointed: Pointed | null;
  /** A control was pressed. */
  apply: (patch: Patch) => void;
  /** Something was typed in the map's search field. */
  type: (text: string) => void;
  /** A row of a list has the pointer or the keyboard, or has lost it. */
  point: (at: Pointed | null) => void;
  /** The pointer is over something on the map, or has left it. */
  hover: (hit: Hit | null) => void;
  /** Something on the map was selected. */
  pick: (hit: Hit | null) => void;
  /** The map was measured. */
  shape: (wide: number) => void;
  /** Changes whenever what the panel is about changes (a pair, a person, a group): the screen moves to its top. */
  subject: string;
};

/**
 * One Connections map's state, in the browser. The pack is unpacked once;
 * what the reader has chosen (`MapState`) lives here and is lost when the
 * page is left. Atlas's rules turn it into a picture (`sceneOf`) and into
 * the words beside it (`panelOf`), so the two cannot disagree.
 *
 * Opening a pair asks the server for the pair's papers, once for each pair.
 * `read` is how: the office's own way unless the page gives another (an
 * investigator's own pages do, since they are opened without the office's
 * sign-in).
 */
export function useConnections(mode: Mode, pack: Pack, scope: MapScope, ego?: string | null, read: PairReader = officeReader): Connections {
  const router = useRouter();
  const net = useMemo(() => hydrate(pack), [pack]);
  const [st, setSt] = useState<MapState>(() => initialState(mode, net, scope, ego ?? undefined));
  const [wide, setWide] = useState(FIRST_SHAPE[mode]);
  const [hit, setHit] = useState<Hit | null>(null);
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const [papers, setPapers] = useState<Record<string, PairState>>({});

  const scene = useMemo(() => sceneOf(mode, net, scope, st, wide), [mode, net, scope, st, wide]);
  const panel = useMemo(() => panelOf(mode, net, scope, st), [mode, net, scope, st]);

  const first = panel.pair?.first.id ?? null;
  const second = panel.pair?.second.id ?? null;
  const pairKey = first && second ? `${first}|${second}` : null;
  // What has been asked of the server, by pair. Kept apart from what is drawn, so a pair is asked for once however often the screen draws.
  const asked = useRef(new Map<string, PairState["state"]>());
  useEffect(() => {
    if (!first || !second) return;
    const key = `${first}|${second}`;
    const had = asked.current.get(key);
    // Already read, or being read: nothing to ask. A pair that failed is asked for again when it is opened again.
    if (had === "loading" || had === "ready") return;
    // The answer is kept under the pair's own key, so one that arrives after another pair was opened is still put away where it belongs.
    const keep = (state: PairState) => {
      asked.current.set(key, state.state);
      setPapers((all) => ({ ...all, [key]: state }));
    };
    keep({ state: "loading" });
    read(first, second).then(
      (r) => keep(r.ok ? { state: "ready", evidence: r.evidence } : { state: "failed" }),
      () => keep({ state: "failed" }),
    );
  }, [first, second, read]);

  const sections = useMemo(() => withPairEvidence(panel, pairKey ? (papers[pairKey] ?? { state: "loading" }) : null), [panel, pairKey, papers]);
  const readout = useMemo(() => (hit ? sayOf(mode, net, scope, st, hit) : (panel.map?.readout ?? "")), [hit, mode, net, scope, st, panel]);

  const apply = useCallback((patch: Patch) => {
    // The row that was pressed may be gone from the next panel, and would never say the pointer left it.
    setPointed(null);
    setHit(null);
    setSt((had) => ({ ...had, ...patch }));
  }, []);
  const type = useCallback((text: string) => setSt((had) => ({ ...had, ...typed(mode, text) })), [mode]);
  const pick = useCallback(
    (picked: Hit | null) => {
      const next = pickOf(mode, net, scope, st, picked);
      if (!next) return;
      if (next.patch) apply(next.patch);
      if (next.href) router.push(next.href);
    },
    [mode, net, scope, st, apply, router],
  );
  const shape = useCallback((next: number) => setWide((had) => (Math.abs(had - next) < 0.01 ? had : next)), []);

  const subject = `${st.pid ?? ""}|${st.np ?? ""}|${st.ws ?? ""}|${(st.wg ?? []).join(",")}`;
  return { scene, panel, sections, readout, pointed, apply, type, point: setPointed, hover: setHit, pick, shape, subject };
}
