"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { hasUnsaved } from "@/components/orbit/morning/unsaved";
import { button, quiet } from "@/components/orbit/opportunity/styles";
import { todayTabs, type TodayTab } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

type Props = {
  current: TodayTab;
  /** The chosen community, carried on each link. */
  community: string | null;
  /** Fixtures mode only: the invented morning being looked at, carried so the three tabs agree. */
  day?: string | null;
  /** How many things need someone in the full list, or what will say so once it is known. */
  all: number | ReactNode;
  /** The person's own unfinished actions. Null where they could not be counted. */
  open: number | null;
};

/** The last total this browser was shown for a community, so the number does not blink away while it is counted again. Written in the browser only: on the server this module is shared between people. */
const lastTotal = new Map<string, number>();

/** The number beside "All". Without `total` it is the last one shown, or nothing. */
export function AllTotal({ community, total }: { community: string | null; total?: number }) {
  const key = community ?? "";
  useEffect(() => {
    if (total !== undefined) lastTotal.set(key, total);
  }, [key, total]);
  const n = total ?? lastTotal.get(key);
  return (
    <span className="inline-block min-w-[1.2em] tabular-nums text-orbit-blue">
      {n === undefined ? null : (
        <>
          {n}
          <span className="sr-only"> {n === 1 ? "thing needs" : "things need"} someone</span>
        </>
      )}
    </span>
  );
}

/**
 * Today's three pages: the morning brief, the full list, and the person's own
 * record. Links, not a tab widget: each is a page with its own address.
 *
 * A tab leaves the page, so while something typed there is not saved it asks
 * first, in place.
 */
export function TodayTabs({ current, community, day = null, all, open }: Props) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (leaving) keep.current?.focus();
  }, [leaving]);

  const ask = (e: MouseEvent, href: string) => {
    // A new tab or window leaves this page as it is.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !hasUnsaved()) return;
    e.preventDefault();
    setLeaving(href);
  };
  const stay = () => {
    const link = Array.from(nav.current?.querySelectorAll("a") ?? []).find((a) => a.getAttribute("href") === leaving);
    setLeaving(null);
    link?.focus();
  };
  const count: Record<TodayTab, ReactNode> = {
    today: null,
    all: typeof all === "number" ? <AllTotal community={community} total={all} /> : all,
    activity: open ? (
      <span className="tabular-nums text-orbit-blue">
        {open} open<span className="sr-only"> {open === 1 ? "action" : "actions"}</span>
      </span>
    ) : null,
  };

  return (
    <div className="border-b border-orbit-rule">
      <nav ref={nav} aria-label="Today views" className="flex gap-x-6">
        {todayTabs(community, day).map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === current ? "page" : undefined}
            onClick={t.id === current ? undefined : (e) => ask(e, t.href)}
            className={cn(
              "-mb-px inline-flex min-h-[48px] min-w-[44px] items-center gap-1.5 whitespace-nowrap border-b-2 text-[15px] hover:text-orbit-ink",
              t.id === current ? "border-orbit-blue font-semibold text-orbit-ink" : "border-transparent font-[520] text-orbit-muted",
            )}
          >
            {t.label} {count[t.id]}
          </Link>
        ))}
      </nav>
      {leaving ? (
        <div role="group" aria-labelledby="today-tabs-unsaved" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-orbit-rule py-3" onKeyDown={(e) => (e.key === "Escape" ? stay() : undefined)}>
          <p id="today-tabs-unsaved" className="text-[15px] text-orbit-amber">
            Something you typed here is not saved.
          </p>
          <button ref={keep} type="button" className={button} onClick={stay}>
            Keep editing
          </button>
          <button type="button" className={quiet} onClick={() => router.push(leaving)}>
            Discard changes
          </button>
        </div>
      ) : null}
    </div>
  );
}
