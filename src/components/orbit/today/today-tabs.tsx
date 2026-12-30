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
  /** Fixtures mode only: the invented morning being looked at, carried so the three views agree. */
  day?: string | null;
  /** How many things need someone in the entire list, or what will say so once it is known. */
  all: number | ReactNode;
  /** The person's own unfinished actions. Null where they could not be counted. */
  open: number | null;
};

/** The last total this browser was shown for a community, so the number does not blink away while it is counted again. Written in the browser only: on the server this module is shared between people. */
const lastTotal = new Map<string, number>();

/** The number beside "Entire list". Without `total` it is the last one shown, or nothing. */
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
 * Today's three pages: the morning brief, the entire list, and the person's own
 * record. One switch at the top of each. Links, not a tab widget: each is a page with
 * its own address.
 *
 * A link here leaves the page, so while something typed there is not saved it asks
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
    <div className="min-[1001px]:order-last min-[1001px]:flex-none">
      <nav ref={nav} aria-label="Today views" className="flex gap-1 rounded-[11px] border border-orbit-line p-1 min-[561px]:w-fit">
        {todayTabs(community, day).map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === current ? "page" : undefined}
            onClick={t.id === current ? undefined : (e) => ask(e, t.href)}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-4 text-[15px] font-semibold hover:text-orbit-ink max-[560px]:flex-auto max-[560px]:gap-1 max-[560px]:px-1.5 max-[560px]:text-[14px]",
              t.id === current ? "bg-orbit-raised text-orbit-ink" : "text-orbit-muted",
            )}
          >
            {t.label} {count[t.id]}
          </Link>
        ))}
      </nav>
      {leaving ? (
        <div role="group" aria-labelledby="today-tabs-unsaved" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 min-[1001px]:w-0 min-[1001px]:min-w-full" onKeyDown={(e) => (e.key === "Escape" ? stay() : undefined)}>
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
