"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { body, small as note } from "@/components/orbit/people/profile-parts";
import { hexOf, type AtlasTheme } from "@/lib/orbit/atlas/geometry";
import type { CoAuthorMap, MapNode } from "@/lib/orbit/coauthors/map";
import { cn } from "@/lib/utils/cn";

/**
 * The people a person has written with most, set round them (owner's
 * request, 2026-12-30). Where each one sits is worked out on the server
 * (`coauthors/map.ts`); this draws it and lets one be selected.
 *
 * Nearer the centre is more papers together. Colour is the theme of the
 * person's own work that most of those papers are in. A line joins two
 * co-authors who are on several of the person's papers together.
 *
 * Selecting someone tells the page which, and nothing else: no name here
 * opens anyone's page, and nothing is asked of the server.
 */
const SIZE = 920;
const C = SIZE / 2;
const RIM = 288;
const LABEL = 26;
const NO_THEME = "#8A93A6";

/** Rounded, so that the server and the browser, whose sines differ in the last place, write the same number. */
const round = (v: number): number => Math.round(v * 100) / 100;
const point = (angle: number, radius: number): [number, number] => {
  const t = (angle * Math.PI) / 180;
  return [round(C + radius * Math.sin(t)), round(C - radius * Math.cos(t))];
};
const short = (name: string): string => (name.length > LABEL ? `${name.slice(0, LABEL - 1).trimEnd()}…` : name);
const times = (v: number): string => `${v.toLocaleString("en-US")} ${v === 1 ? "paper" : "papers"} together`;
/** An arc of the rim, from one angle to another. */
function arc(from: number, to: number, radius: number): string {
  const [x1, y1] = point(from, radius);
  const [x2, y2] = point(to, radius);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export function CoAuthorMapDrawing({ map, themes, picked, onPick }: { map: CoAuthorMap; /** The person's own themes, by number: each one's name and colour. */ themes: readonly AtlasTheme[]; /** The co-author selected, by key. */ picked: string | null; onPick: (key: string | null) => void }) {
  const [hot, setHot] = useState<string | null>(null);
  const [theme, setTheme] = useState<number | null | undefined>(undefined);
  /** The one dot the Tab key stops on. The arrow keys move it round the circle. */
  const [stop, setStop] = useState<string>(map.nodes[0]!.key);

  const byKey = useMemo(() => new Map(map.nodes.map((n) => [n.key, n])), [map.nodes]);
  const colour = (k: number | null): string => (k != null && themes[k] ? hexOf(themes[k]!.rgb) : NO_THEME);
  const themeName = (k: number | null): string => (k != null && themes[k] && !themes[k]!.other ? themes[k]!.name : "Other topics");
  const place = useMemo(() => new Map(map.nodes.map((n) => [n.key, point(n.angle, RIM * n.at)])), [map.nodes]);
  const size = (n: MapNode): number => 4.5 + 8 * Math.min(1, (1 - n.at) / 0.74);

  const chosen = picked && byKey.has(picked) ? byKey.get(picked)! : null;
  const near = useMemo(() => new Set(chosen ? map.links.flatMap((l) => (l.a === chosen.key ? [l.b] : l.b === chosen.key ? [l.a] : [])) : []), [chosen, map.links]);
  /** Whether a dot is in what is being looked at: the one selected and those joined to it, or the theme chosen. */
  const lit = (n: MapNode): boolean => (chosen ? n.key === chosen.key || near.has(n.key) : theme === undefined || n.theme === theme);

  const said = byKey.get(hot ?? "") ?? chosen;
  const readout = said ? `${said.name}: ${times(said.papers)}, mostly in ${themeName(said.theme)}.` : "Nearer to you is more papers together. Point at a dot to read a name, or select one to see the papers you share.";

  const move = (e: KeyboardEvent<SVGGElement>, n: MapNode) => {
    const at = map.nodes.indexOf(n);
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? at + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? at - 1 : null;
    if (to != null) {
      e.preventDefault();
      const next = map.nodes[(to + map.nodes.length) % map.nodes.length]!;
      setStop(next.key);
      (Array.from(e.currentTarget.parentElement?.querySelectorAll("[data-node]") ?? []).find((el) => el.getAttribute("data-node") === next.key) as SVGGElement | undefined)?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onPick(picked === n.key ? null : n.key);
    } else if (e.key === "Escape" && picked) onPick(null);
  };

  return (
    <div data-coauthor-map className="flex flex-col gap-3">
      <div className="flex max-w-[80ch] flex-col gap-1.5">
        <p className={body}>{map.line}</p>
        <p className={note}>{map.lines}</p>
      </div>
      <p role="status" data-map-readout className={cn(note, "min-h-[2.6em] max-w-[80ch] text-orbit-text")}>
        {readout}
      </p>
      <p className={cn(note, "min-[760px]:hidden")}>The map is wider than this screen: slide it sideways. Everyone on it is in the list below too.</p>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label={`A map of ${map.nodes.length} people you have written with. Use the arrow keys to move round it, and Enter to select someone.`} className="mx-auto block h-auto w-full min-w-[700px] max-w-[920px]" onMouseLeave={() => setHot(null)}>
          {/* What a distance means. */}
          {map.rings.map((ring) => (
            <g key={ring.papers} aria-hidden="true">
              <circle cx={C} cy={C} r={RIM * ring.at} fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 6" className="text-orbit-line" />
              <text x={C} y={C - RIM * ring.at + 4} textAnchor="middle" className="fill-orbit-muted font-orbit-mono text-[11px]" style={{ paintOrder: "stroke", stroke: "var(--orbit-ground, #0B0E17)", strokeWidth: 6 }}>
                {ring.papers.toLocaleString("en-US")}
              </text>
            </g>
          ))}
          <text aria-hidden="true" x={C} y={C - RIM - 18} textAnchor="middle" className="fill-orbit-muted font-orbit-mono text-[11px] uppercase tracking-[0.06em]">
            papers together
          </text>

          {/* Each theme's part of the circle. */}
          {map.groups.map((g) => (
            <path key={String(g.theme)} aria-hidden="true" d={arc(g.from + 0.6, g.to - 0.6, RIM + 8)} fill="none" stroke={colour(g.theme)} strokeWidth="3" strokeLinecap="round" opacity={theme === undefined || theme === g.theme ? 0.9 : 0.25} />
          ))}

          {/* Two co-authors on several of the same papers. */}
          <g aria-hidden="true" fill="none">
            {map.links.map((l) => {
              const [ax, ay] = place.get(l.a)!;
              const [bx, by] = place.get(l.b)!;
              const mine = chosen != null && (l.a === chosen.key || l.b === chosen.key);
              const shown = chosen ? mine : theme === undefined || (byKey.get(l.a)!.theme === theme && byKey.get(l.b)!.theme === theme);
              // Bent toward the centre, so that a line between neighbours does not run along the rim.
              const [mx, my] = [C + ((ax + bx) / 2 - C) * 0.6, C + ((ay + by) / 2 - C) * 0.6];
              return <path key={`${l.a}\n${l.b}`} data-link d={`M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`} stroke={mine ? "#FFFFFF" : "#9AA6C0"} strokeWidth={Math.min(3.2, 0.8 + l.papers * 0.28)} opacity={mine ? 0.85 : shown ? 0.2 : 0.04} />;
            })}
          </g>

          {/* From each dot to its name at the rim. */}
          <g aria-hidden="true">
            {map.nodes.map((n) => {
              const [x, y] = place.get(n.key)!;
              const [rx, ry] = point(n.angle, RIM + 2);
              return <line key={n.key} x1={x} y1={y} x2={rx} y2={ry} stroke={colour(n.theme)} strokeWidth="1" opacity={lit(n) ? 0.28 : 0.08} />;
            })}
          </g>

          {/* The person. */}
          <g aria-hidden="true">
            <circle cx={C} cy={C} r="10" fill="#FFFFFF" />
            <text x={C} y={C + 28} textAnchor="middle" className="fill-orbit-ink text-[13px] font-semibold" style={{ paintOrder: "stroke", stroke: "var(--orbit-ground, #0B0E17)", strokeWidth: 5 }}>
              You
            </text>
          </g>

          {map.nodes.map((n) => {
            const [x, y] = place.get(n.key)!;
            const [lx, ly] = point(n.angle, RIM + 18);
            const right = n.angle < 180;
            const on = lit(n);
            const selected = chosen?.key === n.key;
            return (
              <g
                key={n.key}
                data-node={n.key}
                data-lit={on || undefined}
                role="button"
                tabIndex={stop === n.key ? 0 : -1}
                aria-pressed={selected}
                aria-label={`${n.name}, ${times(n.papers)}, mostly in ${themeName(n.theme)}`}
                className="cursor-pointer outline-none [&:focus-visible>circle[data-dot]]:stroke-white [&:focus-visible>circle[data-dot]]:[stroke-width:3]"
                onClick={() => (setStop(n.key), onPick(selected ? null : n.key))}
                onMouseEnter={() => setHot(n.key)}
                onFocus={() => (setStop(n.key), setHot(n.key))}
                onBlur={() => setHot(null)}
                onKeyDown={(e) => move(e, n)}
              >
                {/* Room for a finger. */}
                <circle cx={x} cy={y} r="17" fill="transparent" />
                <circle data-dot cx={x} cy={y} r={size(n)} fill={colour(n.theme)} stroke={selected ? "#FFFFFF" : "none"} strokeWidth="2.5" opacity={on ? 1 : 0.22} />
                <text x={lx} y={ly} dy="0.34em" textAnchor={right ? "start" : "end"} transform={`rotate(${right ? n.angle - 90 : n.angle + 90} ${lx.toFixed(1)} ${ly.toFixed(1)})`} className={cn("text-[13px]", selected || hot === n.key ? "fill-white font-semibold" : "fill-orbit-text")} opacity={on ? 1 : 0.3}>
                  {short(n.name)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div role="group" aria-label="Show one theme of your work" className="flex flex-wrap gap-x-2 gap-y-2">
        {map.groups.map((g) => {
          const on = theme === g.theme;
          return (
            <button key={String(g.theme)} type="button" data-map-theme={String(g.theme)} aria-pressed={on} onClick={() => (setTheme(on ? undefined : g.theme), onPick(null))} className={cn("inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-[14px]", on ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}>
              <span aria-hidden="true" className="size-2.5 flex-none rounded-full" style={{ background: colour(g.theme) }} />
              {themeName(g.theme)}
              <span className="font-orbit-mono text-[12px] text-orbit-muted">{g.count}</span>
            </button>
          );
        })}
      </div>
      <p className={cn(note, "max-w-[80ch]")}>Colour is the theme of your own work that most of your papers with that person are in. It says nothing of their own field.</p>
    </div>
  );
}
