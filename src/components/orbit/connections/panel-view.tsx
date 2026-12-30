"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { field, fold, foldSummary, quiet } from "@/components/orbit/opportunity/styles";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { Pointed } from "@/lib/orbit/connections/model";
import type { ScreenBlock, ScreenSection } from "@/lib/orbit/connections/pair-blocks";
import type { PanelButton, PanelChip, PanelKeyItem, PanelLink, PanelOption, PanelRow, PanelTools } from "@/lib/orbit/connections/panel";
import type { Patch } from "@/lib/orbit/connections/view";
import { fmt } from "@/lib/orbit/connections/words";
import { cn } from "@/lib/utils/cn";

/**
 * The words and controls beside a Connections map, drawn from plain data
 * (`lib/orbit/connections/panel.ts`). Nothing here knows a rule: every
 * sentence arrives worded and every control arrives with the change it
 * makes. A row or a button that names something on the map lights it up
 * while it has the pointer or the keyboard.
 *
 * `cn` joins class names and settles nothing between them, so no element
 * here is given two classes for one property.
 */

/** What a control can do. */
export type PanelDo = {
  apply: (patch: Patch) => void;
  point: (at: Pointed | null) => void;
  type: (text: string) => void;
};

const h2 = "font-orbit-serif text-[21px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink";
const h3 = "text-[16px] font-semibold leading-[1.35] text-orbit-ink";
const sub = "text-[15px] leading-[1.55] text-orbit-text";
const small = "text-[14px] leading-[1.5] text-orbit-muted";
const count = "font-orbit-mono text-[12px] font-normal text-orbit-muted";
const pill = "inline-flex items-center border border-orbit-line px-2.5 py-[3px] text-[14px] text-orbit-text";
const boxed = "inline-flex min-h-[44px] items-center border border-orbit-line px-3 text-left text-[14px] font-semibold text-orbit-ink hover:border-white/70 hover:text-orbit-ink";
/** A row of the list beside a map. The co-author map's rows are the same. */
export const rowButton = "flex min-h-[56px] w-full flex-col justify-center gap-0.5 border border-orbit-line bg-orbit-ground/70 px-3.5 py-2 text-left hover:border-white/70 focus-visible:border-white/70";

const rgb = (tone: Rgb): string => `rgb(${tone[0]},${tone[1]},${tone[2]})`;

export function Dot({ tone }: { tone: Rgb }) {
  return <span aria-hidden="true" className="inline-block h-2.5 w-2.5 flex-none rounded-full" style={{ background: rgb(tone) }} />;
}

/** The person's page without the tab: a link's address is their Connections tab. */
export function profileHref(href: string): string {
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.delete("tab");
  const rest = params.toString();
  return rest ? `${path}?${rest}` : (path ?? href);
}

/** Lights a thing on the map while its row or button has the pointer or the keyboard. */
const pointing = (act: PanelDo, at: Pointed | null | undefined) =>
  at ? { onPointerEnter: () => act.point(at), onPointerLeave: () => act.point(null), onFocus: () => act.point(at), onBlur: () => act.point(null) } : {};

function Row({ row, act }: { row: PanelRow; act: PanelDo }) {
  return (
    <li>
      <button type="button" data-row={row.key} onClick={() => act.apply(row.patch)} {...pointing(act, row.point)} className={cn(rowButton, row.dashed ? "border-dashed" : "border-solid")}>
        <span className="flex items-center gap-2 text-[16px] font-semibold leading-[1.3] text-orbit-ink">
          {row.dots.map((tone, n) => (
            <Dot key={n} tone={tone} />
          ))}
          <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
        </span>
        <span className="text-[14px] leading-[1.35] text-orbit-text">{row.why}</span>
      </button>
    </li>
  );
}

function Press({ item, act }: { item: PanelButton | PanelLink; act: PanelDo }) {
  if (item.kind === "link")
    return (
      <Link href={item.to === "profile" ? profileHref(item.href) : item.href} data-act={item.key} className={boxed}>
        {item.label}
      </Link>
    );
  return (
    <button type="button" data-act={item.key} aria-pressed={item.pressed == null ? undefined : item.pressed} onClick={() => act.apply(item.patch)} {...pointing(act, item.point)} className={cn(item.quiet ? quiet : boxed, !item.quiet && item.dots?.length ? "gap-2" : "")}>
      {item.dots?.map((tone, n) => (
        <Dot key={n} tone={tone} />
      ))}
      {item.label}
      {item.aside ? (
        <span aria-hidden={item.aside === "×" ? true : undefined} className={cn(count, "ml-2")}>
          {item.aside}
        </span>
      ) : null}
    </button>
  );
}

export function Chip({ chip, act }: { chip: PanelChip; act: PanelDo }) {
  return (
    <button type="button" data-act={chip.key} aria-pressed={chip.on} onClick={() => act.apply(chip.patch)} className={cn("group/chip inline-flex min-h-[44px] items-center text-left text-[14px]", chip.on ? "font-semibold text-orbit-ink" : "font-normal text-orbit-text")}>
      <span className={cn("inline-flex items-center gap-[7px] border px-3 py-[5px] group-hover/chip:border-orbit-blue", chip.on ? "border-orbit-blue bg-orbit-raised" : "border-orbit-line bg-transparent")}>
        {chip.tone ? <Dot tone={chip.tone} /> : null}
        {chip.label}
        {chip.count == null ? null : <span className={count}>{fmt(chip.count)}</span>}
      </span>
    </button>
  );
}

/** A choice between a few things, one of which is on: "Show", "Lines". */
export function Switch({ label, options, act }: { label: string; options: PanelOption[]; act: PanelDo }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-x-[18px]">
      <span className="text-[14px] text-orbit-muted">{label}</span>
      {options.map((o) => (
        <button key={o.key} type="button" data-act={o.key} aria-pressed={o.on} onClick={() => act.apply(o.patch)} className={cn("inline-flex min-h-[44px] items-center text-left text-[14px] hover:text-orbit-ink", o.on ? "font-semibold text-white" : "font-medium text-orbit-muted")}>
          <span className={cn("flex items-baseline gap-[7px] border-b-2 py-[5px]", o.on ? "border-orbit-blue" : "border-transparent")}>
            {o.label}
            {o.count == null ? null : <span className={count}>{fmt(o.count)}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

function Block({ block, act }: { block: ScreenBlock; act: PanelDo }): ReactNode {
  switch (block.type) {
    case "back":
      return (
        <p>
          <button type="button" data-focus="" data-act={block.key} onClick={() => act.apply(block.patch)} className={quiet}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M10 3 5 8l5 5" />
            </svg>
            {block.label}
          </button>
        </p>
      );
    case "heading": {
      const inner = block.parts.map((part, n) => (
        <span key={n} className={part.quiet ? "font-normal text-orbit-muted" : undefined}>
          {part.dots.map((tone, k) => (
            <span key={k} className="mr-2 inline-block align-[1px]">
              <Dot tone={tone} />
            </span>
          ))}
          {part.text}
        </span>
      ));
      return block.level === 2 ? <h2 className={cn(h2, "text-balance")}>{inner}</h2> : <h3 className={h3}>{inner}</h3>;
    }
    case "text":
      return (
        <p role={block.status ? "status" : undefined} data-say={block.key} className={block.voice === "sub" ? sub : small}>
          {block.text}
        </p>
      );
    case "pills":
      return (
        <ul data-pills={block.key} className="flex flex-wrap gap-1.5">
          {block.items.map((item, n) => (
            <li key={n} className={pill}>
              {item}
            </li>
          ))}
        </ul>
      );
    case "years": {
      const y = block.years;
      return (
        <div role="img" aria-label={y.read} className="flex max-w-full flex-col gap-1" style={{ width: `min(100%, ${y.cells.length * 16}px)` }}>
          <div className="flex h-[30px] items-end gap-0.5">
            {y.cells.map(([year, papers]) => (
              <i key={year} className={cn("min-w-px flex-1", papers ? "bg-orbit-blue" : "bg-white/25")} style={{ height: papers ? Math.round(6 + (22 * papers) / y.most) : 2 }} />
            ))}
          </div>
          <div className={cn(count, "flex justify-between")}>
            <span>{y.first}</span>
            <span>{y.end}</span>
          </div>
        </div>
      );
    }
    case "rows":
      return (
        <ul data-rows={block.key} className="flex flex-col gap-2">
          {block.rows.map((row) => (
            <Row key={row.key} row={row} act={act} />
          ))}
        </ul>
      );
    case "buttons":
      return (
        <div className="flex flex-wrap items-center gap-2">
          {block.items.map((item) => (
            <Press key={item.key} item={item} act={act} />
          ))}
        </div>
      );
    case "facts":
      return (
        <ul className="flex flex-col border-t border-orbit-rule">
          {block.items.map((item) => (
            <li key={item.label} className="flex flex-col border-b border-orbit-rule py-2 text-[14px] leading-[1.4]">
              <span className="font-semibold text-orbit-ink">{item.label}</span>
              <span className="text-orbit-text">{item.value}</span>
            </li>
          ))}
        </ul>
      );
    case "tabs":
      return (
        <div role="group" aria-label={block.label} className="flex flex-col border-t border-orbit-rule">
          {block.tabs.map((tab) => (
            <button key={tab.key} type="button" data-act={tab.key} aria-pressed={tab.on} disabled={tab.disabled} onClick={() => act.apply(tab.patch)} className={cn("flex min-h-[48px] w-full items-center justify-between gap-3 border-b border-orbit-rule text-left text-[14px] disabled:cursor-default disabled:opacity-55", tab.on ? "font-semibold text-white" : "font-normal text-orbit-muted")}>
              <span className={tab.on ? "underline decoration-orbit-blue decoration-2 underline-offset-8" : undefined}>{tab.label}</span>
              <span className="font-orbit-serif text-[18px] font-[500] tracking-[-0.012em]">{fmt(tab.count)}</span>
            </button>
          ))}
        </div>
      );
    case "switch":
      return <Switch label={block.label} options={block.options} act={act} />;
    case "chip":
      return (
        <div>
          <Chip chip={block.chip} act={act} />
        </div>
      );
    case "records":
      return (
        <ul data-records={block.key} className="flex flex-col gap-2.5">
          {block.items.map((item) => (
            <li key={item.key} className="flex flex-col gap-0.5">
              <span className={count}>{item.by}</span>
              {item.href ? (
                <a href={item.href} target="_blank" rel="noopener noreferrer" className="text-[15px] leading-[1.4] text-orbit-ink underline decoration-orbit-blue/60 underline-offset-4 hover:text-orbit-ink hover:decoration-orbit-blue">
                  {item.text}
                </a>
              ) : (
                <span className="text-[15px] leading-[1.4] text-orbit-ink">{item.text}</span>
              )}
              {item.note ? <span className="text-[13px] text-orbit-muted">{item.note}</span> : null}
            </li>
          ))}
        </ul>
      );
    case "search": {
      const id = `connections-${block.key}`;
      return (
        <div className="flex flex-col gap-2">
          <label htmlFor={id} className="text-[14px] text-orbit-muted">
            {block.label}
          </label>
          <input id={id} type="search" autoComplete="off" spellCheck={false} aria-controls={`${id}-found`} placeholder={block.placeholder} value={block.value} onChange={(e) => act.type(e.target.value)} className={field} />
          <div id={`${id}-found`} aria-live="polite" className="flex flex-col gap-3 empty:hidden">
            {block.results.map((inner) => (
              <Block key={inner.key} block={inner} act={act} />
            ))}
          </div>
        </div>
      );
    }
    case "fold":
      return (
        <details data-fold={block.key} className={cn(fold, "border-b")}>
          <summary className={foldSummary}>
            <span>{block.title}</span>
            {block.aside ? <span className={count}>{block.aside}</span> : null}
          </summary>
          <div className="flex flex-col gap-3 pb-4">
            {block.blocks.map((inner) => (
              <Block key={inner.key} block={inner} act={act} />
            ))}
          </div>
        </details>
      );
    case "sides":
      return (
        <div className="grid gap-x-6 gap-y-4 min-[520px]:grid-cols-2">
          {block.sides.map((side) => (
            <div key={side.label} className="flex flex-col gap-1.5">
              <span className="text-[14px] text-orbit-muted">{side.label}</span>
              {side.items.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {side.items.map((item) => (
                    <li key={item} className={pill}>
                      {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-[14px] text-orbit-muted">None listed</span>
              )}
            </div>
          ))}
        </div>
      );
    case "slot":
      // A slot is filled before a panel is drawn (`withPairEvidence`). One that was not has nothing to show.
      return null;
  }
}

/** A panel's sections, top to bottom. `className` lets a screen place one of them (the lines that lead a narrow screen, above the map). */
export function PanelSections({ sections, act, className }: { sections: ScreenSection[]; act: PanelDo; className?: (section: ScreenSection) => string | undefined }) {
  return (
    <>
      {sections.map((section) => (
        <section key={section.key} data-section={section.key} className={cn("flex min-w-0 scroll-mt-4 flex-col gap-2.5", className?.(section))}>
          {section.blocks.map((block) => (
            <Block key={block.key} block={block} act={act} />
          ))}
        </section>
      ))}
    </>
  );
}

/** The controls above the map of everyone: which communities, what a line means, and how many lines are drawn. */
export function MapTools({ tools, act }: { tools: PanelTools; act: PanelDo }) {
  const extra = [tools.outside, tools.compare, tools.between].filter((chip): chip is PanelChip => chip != null);
  const stepper = "flex h-11 w-11 flex-none items-center justify-center text-[18px] leading-none text-orbit-ink disabled:cursor-default disabled:text-orbit-muted disabled:opacity-45";
  const stepBox = "flex h-[34px] w-[34px] items-center justify-center border border-orbit-line bg-orbit-ground/80";
  return (
    <div data-map-tools="" className="flex flex-col gap-0.5 self-stretch">
      {tools.communities.length || extra.length ? (
        <div role="group" aria-label={tools.communitiesLabel} className="flex flex-wrap items-center gap-x-2">
          {tools.communities.length ? <span className="mr-1 text-[14px] text-orbit-muted">{tools.communitiesLabel}</span> : null}
          {[...tools.communities, ...extra].map((chip) => (
            <Chip key={chip.key} chip={chip} act={act} />
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <Switch label={tools.lines.label} options={tools.lines.options} act={act} />
        <div role="group" aria-label={tools.detail.label} className="flex items-center gap-0.5 text-[14px] text-orbit-text">
          <button type="button" data-act="net-less" aria-label={tools.detail.fewer.label} title={tools.detail.fewer.label} disabled={!tools.detail.fewer.patch} onClick={() => tools.detail.fewer.patch && act.apply(tools.detail.fewer.patch)} className={stepper}>
            <span className={stepBox}>−</span>
          </button>
          <span role="status" data-say="net-detail" className="min-w-0">
            {tools.detail.status}
          </span>
          <button type="button" data-act="net-more" aria-label={tools.detail.more.label} title={tools.detail.more.label} disabled={!tools.detail.more.patch} onClick={() => tools.detail.more.patch && act.apply(tools.detail.more.patch)} className={stepper}>
            <span className={stepBox}>+</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** A person's own map: the collaboration groups of the people on it, by colour. */
export function MapKey({ items, label, act }: { items: PanelKeyItem[]; label: string; act: PanelDo }) {
  if (!items.length) return null;
  return (
    <ul aria-label={label} data-map-key="" className="flex max-w-[600px] flex-wrap justify-center gap-x-[18px] gap-y-0.5 text-[14px] text-orbit-text">
      {items.map((item) => (
        <li key={item.key} className="inline-flex min-h-[24px] items-center gap-2" onPointerEnter={item.point ? () => act.point(item.point) : undefined} onPointerLeave={item.point ? () => act.point(null) : undefined}>
          <Dot tone={item.tone} />
          <span>{item.label}</span>
          <span className={count}>{item.count}</span>
        </li>
      ))}
    </ul>
  );
}
