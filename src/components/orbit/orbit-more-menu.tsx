"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { signOut } from "@/app/actions/auth";
import { cn } from "@/lib/utils/cn";

export type OrbitMoreLink = { href: string; label: string };

const row = "flex min-h-[44px] w-full items-center whitespace-nowrap rounded-[6px] px-3 text-left text-[14.5px] font-[560] text-orbit-text hover:bg-orbit-raised hover:text-orbit-ink";

/**
 * "More", in the header of a team whose default is Orbit (plan PR 11). It
 * holds what Orbit has no screen for (the classic pages for the calendar,
 * the library, reports and settings), the way to the classic screens, and
 * signing out. A preview team does not get it: its classic navigation is one
 * click away and already has all of this.
 *
 * Closes on Escape, on a press outside, and when a link is followed. Links
 * to classic pages are not prefetched, so looking at Orbit never reads them.
 */
export function OrbitMoreMenu({ links, actions = [], classic, account = true }: { links: readonly OrbitMoreLink[]; /** Things that open over the page and have no address. */ actions?: ReadonlyArray<{ label: string; onClick: () => void }>; /** "Use the classic screens"; null where no classic page can work. */ classic: OrbitMoreLink | null; /** Someone is signed in. On a personal link nobody is. */ account?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div ref={wrap} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn("inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[7px] px-2 text-[14.5px] font-[580] text-orbit-text hover:text-orbit-ink", open && "text-orbit-ink")}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden className="min-[1101px]:hidden">
          <circle cx="5" cy="12" r="1.9" />
          <circle cx="12" cy="12" r="1.9" />
          <circle cx="19" cy="12" r="1.9" />
        </svg>
        <span className="max-[1100px]:sr-only">More</span>
      </button>
      {open ? (
        <div id={id} className="absolute right-0 top-[calc(100%+6px)] z-40 min-w-[230px] rounded-[10px] border border-orbit-rule bg-orbit-ground p-1.5 shadow-[0_18px_44px_rgba(0,0,0,0.5)]">
          <nav aria-label="More of Prospera" className="flex flex-col">
            {links.map((l) => (
              <Link key={l.href} href={l.href} prefetch={false} onClick={() => setOpen(false)} className={row}>
                {l.label}
              </Link>
            ))}
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  setOpen(false);
                  // What opens next gives focus back to what had it, and this item is about to go.
                  button.current?.focus();
                  a.onClick();
                }}
                className={row}
              >
                {a.label}
              </button>
            ))}
          </nav>
          {account ? <div className="mt-1.5 flex flex-col border-t border-orbit-rule pt-1.5">
            {classic ? (
              <Link href={classic.href} prefetch={false} onClick={() => setOpen(false)} className={cn(row, "text-orbit-muted")}>
                {classic.label}
              </Link>
            ) : null}
            <form action={signOut}>
              <button type="submit" className={cn(row, "text-orbit-muted")}>
                Sign out
              </button>
            </form>
          </div> : null}
        </div>
      ) : null}
    </div>
  );
}
