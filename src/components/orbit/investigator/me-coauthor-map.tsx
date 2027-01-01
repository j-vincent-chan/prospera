"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MapCanvas } from "@/components/orbit/connections/map-canvas";
import { Dot, rowButton } from "@/components/orbit/connections/panel-view";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { CoAuthorMap, MapNode } from "@/lib/orbit/coauthors/map";
import { coAuthorScene, placeOf, RING_WORDS, toneOfTheme, YOU } from "@/lib/orbit/coauthors/scene";
import type { Hit, Pointed } from "@/lib/orbit/connections/model";
import { HelpMark } from "@/components/orbit/help-mark";

const count = "font-orbit-mono text-[12px] font-normal text-orbit-muted";
const papers = (c: number): string => `${c.toLocaleString("en-US")} ${c === 1 ? "paper" : "papers"} together`;

/**
 * The people a person has written with most, drawn as the Connections map
 * draws the investigators Prospera holds ("Within Prospera"): the person at
 * the centre as their own fingerprint, the co-authors on rings around them,
 * and the same people as a list beside the map. It is the same engine and
 * the same rings, so the two views read the same way.
 *
 * Selecting someone, on the map or in the list, puts `children` (the papers
 * the two share) in the list's place. A co-author is a name PubMed prints:
 * nothing here opens anyone's page, and nothing is asked of the server.
 *
 * The drawing is a picture of what the list says in words. The list is what
 * a keyboard and a screen reader use.
 */
export function CoAuthorMapView({
  map,
  fingerprint,
  why,
  picked,
  onPick,
  children,
}: {
  map: CoAuthorMap;
  /** The person's own research themes: the drawing at the centre, and the colours. */
  fingerprint: FingerprintPerson | null;
  /** What the list says under a name: "12 papers together, 2014 to 2026". */
  why: (key: string) => string;
  picked: string | null;
  onPick: (key: string | null) => void;
  /** What stands in the list's place while someone is selected. */
  children?: ReactNode;
}) {
  const themes = useMemo(() => fingerprint?.themes ?? [], [fingerprint]);
  const scene = useMemo(() => coAuthorScene(map, themes, picked), [map, themes, picked]);
  /** What the pointer is on in the drawing, and which row of the list has the pointer or the keyboard. */
  const [over, setOver] = useState<Hit | null>(null);
  const [row, setRow] = useState<string | null>(null);
  const pointed = useMemo<Pointed | null>(() => (row && placeOf(map, row) ? { kind: "node", k: placeOf(map, row) } : null), [map, row]);
  const nodeAt = (k: number): MapNode | null => map.nodes[k - 1] ?? null;
  const themeName = (k: number | null): string => (k != null && themes[k] && !themes[k]!.other ? themes[k]!.name : "Other topics");

  // Selecting someone takes their row away: the keyboard goes to the way back. Letting go puts it on their row again.
  const lists = useRef<HTMLDivElement>(null);
  const last = useRef(picked);
  useEffect(() => {
    if (last.current === picked) return;
    const was = last.current;
    last.current = picked;
    const root = lists.current;
    if (!root) return;
    if (picked) root.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
    else if (was) Array.from(root.querySelectorAll<HTMLElement>("[data-node]")).find((el) => el.getAttribute("data-node") === was)?.focus({ preventScroll: true });
  }, [picked]);

  const pick = (hit: Hit | null) => {
    if (!hit) return onPick(null);
    const k = hit.kind === "node" ? hit.k : hit.kind === "edge" && (hit.a === YOU || hit.b === YOU) ? hit.a + hit.b : -1;
    if (k === YOU) return onPick(null);
    const node = nodeAt(k);
    if (node) onPick(node.key);
  };

  const said = (() => {
    if (over?.kind === "edge" && over.a !== YOU && over.b !== YOU) {
      const [a, b] = [nodeAt(over.a), nodeAt(over.b)];
      const link = a && b ? map.links.find((l) => (l.a === a.key && l.b === b.key) || (l.a === b.key && l.b === a.key)) : null;
      if (a && b && link) return `${a.name} and ${b.name} are together on ${link.papers.toLocaleString("en-US")} of your papers`;
    }
    const k = over?.kind === "node" ? over.k : over?.kind === "edge" ? over.a + over.b : 0;
    const node = nodeAt(k) ?? (row ? nodeAt(placeOf(map, row)) : null) ?? (picked ? nodeAt(placeOf(map, picked)) : null);
    if (node) return `You and ${node.name} · ${why(node.key)}`;
    return "The closer a person sits to you, the more papers you have together. Select a person for the papers.";
  })();

  const rings = map.rings.map((ring) => ({ ...ring, people: map.nodes.filter((n) => n.ring === ring.ring).sort((a, b) => b.papers - a.papers || a.name.localeCompare(b.name)) }));

  return (
    <div ref={lists} data-coauthor-map="" className="grid grid-cols-1 gap-x-12 gap-y-5 min-[901px]:grid-cols-2 min-[901px]:items-start">
      <div className="contents min-[901px]:flex min-[901px]:min-w-0 min-[901px]:flex-col min-[901px]:gap-5">
        {picked && children ? (
          children
        ) : (
          <>
            <p className="order-[-2] text-[15px] leading-[1.55] text-orbit-text min-[901px]:order-none">{map.line}</p>
            {rings.map((ring) => (
              <section key={ring.ring} data-map-ring={ring.ring} className="flex flex-col gap-2">
                <h4 className="flex flex-wrap items-baseline gap-x-2 text-[16px] font-semibold leading-[1.35] text-orbit-ink">
                  {RING_WORDS[ring.ring]} <span className={count}>{ring.count}</span>
                  <span className="pl-1 text-[14px] font-normal text-orbit-muted">{ring.most === ring.fewest ? papers(ring.most) : `${ring.fewest.toLocaleString("en-US")} to ${papers(ring.most)}`}</span>
                </h4>
                <ul className="flex flex-col gap-1.5">
                  {ring.people.map((n) => (
                    <li key={n.key}>
                      <button type="button" data-node={n.key} onClick={() => onPick(n.key)} onPointerEnter={() => setRow(n.key)} onPointerLeave={() => setRow(null)} onFocus={() => setRow(n.key)} onBlur={() => setRow(null)} className={rowButton}>
                        <span className="flex items-center gap-2 text-[16px] font-semibold leading-[1.3] text-orbit-ink">
                          <Dot tone={toneOfTheme(themes, n.theme)} />
                          <span className="min-w-0 [overflow-wrap:anywhere]">{n.name}</span>
                        </span>
                        <span className="text-[14px] leading-[1.35] text-orbit-text">
                          {why(n.key)}
                          <span className="sr-only">, mostly in {themeName(n.theme)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
      <div className="order-[-1] flex min-w-0 flex-col items-center gap-2 min-[901px]:sticky min-[901px]:top-2 min-[901px]:order-none">
        <p aria-live="polite" data-map-readout="" className="flex min-h-[44px] items-center justify-center text-balance text-center text-[14px] text-orbit-ink">
          {said}
        </p>
        <MapCanvas
          scene={scene}
          person={fingerprint}
          pointed={pointed}
          label={`Map of the ${map.nodes.length} people you have written with most, with you at the centre. The list beside the map gives the same people in text.`}
          onHover={setOver}
          onPick={pick}
          className="aspect-square w-full max-w-[600px] min-[901px]:max-w-[min(600px,max(340px,100vh_-_250px))]"
        />
        <ul aria-label="The themes of your own work the people on this map are coloured by" data-map-key="" className="flex max-w-[600px] flex-wrap justify-center gap-x-[18px] gap-y-0.5 text-[14px] text-orbit-text">
          {map.groups.map((g) => (
            <li key={String(g.theme)} className="inline-flex min-h-[24px] items-center gap-2">
              <Dot tone={toneOfTheme(themes, g.theme)} />
              <span>{themeName(g.theme)}</span>
              <span className={count}>{g.count}</span>
            </li>
          ))}
        </ul>
        <p className="flex max-w-[52ch] items-center justify-center gap-2 text-balance text-center text-[14px] text-orbit-muted">
          How to read this
          <HelpMark about="How to read this">
            You are at the centre, drawn from your own research themes. The closer a person sits, the more papers you have together. Colour is the theme of your own work most of your papers with that person are in: it says nothing of their own field.
          </HelpMark>
        </p>
        <p className="max-w-[52ch] text-balance text-center text-[14px] text-orbit-muted">{map.lines}</p>
      </div>
    </div>
  );
}
