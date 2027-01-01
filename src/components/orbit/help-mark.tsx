"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * A small "?" beside a heading, a label or a figure. What it holds is the
 * standing explanation of the thing beside it: how a number is worked out,
 * where a record comes from, what a drawing's colors mean, who sees what.
 * The screen keeps its own words; the explanation is there when it is asked
 * for (owner's request, 2026-12-31).
 *
 * It opens the same three ways as a fit word's meaning (`tier-mark.tsx`): on
 * hover, on keyboard focus, and on a tap, since a phone has no hover. The
 * words are in the page either way, named as the button's description, so a
 * screen reader reads them with the heading and nothing is lost by hiding
 * them. Esc closes it.
 *
 * What does NOT belong behind one: anything a person must act on or could
 * miss. An empty state, a warning, a failure, a line that changes as the page
 * works (`role="status"`, `aria-live`), a privacy promise that is the answer
 * to "is this about to be sent?", and the one sentence under a page's title
 * that says what the page is all stay on the screen.
 */
export function HelpMark({
  children,
  about,
  align = "start",
  className,
}: {
  /** The explanation. Plain words, at most a few sentences. */
  children: ReactNode;
  /**
   * What it explains, for a screen reader and for the pointer's own tooltip:
   * "Why these" reads as "Why these: explain". Keep it to a few words.
   */
  about: string;
  /** "end" where the mark sits at the right edge, so the bubble opens leftwards. */
  align?: "start" | "end";
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="group/help relative inline-flex align-middle">
      <button
        type="button"
        data-help=""
        aria-describedby={id}
        aria-expanded={open}
        title={about}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        className={cn(
          // 44px of target around a 17px mark, so a thumb finds it without the mark pushing the line apart.
          "relative inline-flex size-[17px] flex-none cursor-help items-center justify-center rounded-full border border-orbit-line text-[11px] font-semibold leading-none text-orbit-muted outline-none after:absolute after:-inset-[13.5px] after:content-[''] hover:border-orbit-muted hover:text-orbit-ink focus-visible:ring-2 focus-visible:ring-orbit-blue group-focus-within/help:border-orbit-muted",
          className,
        )}
      >
        <span aria-hidden="true">?</span>
        <span className="sr-only">{about}: explain</span>
      </button>
      <span
        id={id}
        role="tooltip"
        className={cn(
          "pointer-events-none z-40 whitespace-normal rounded-[8px] border border-orbit-line bg-orbit-raised px-3.5 py-2.5 text-left text-[13.5px] font-normal normal-case leading-[1.5] tracking-normal text-orbit-text shadow-[0_14px_34px_rgba(3,6,13,0.6)] [text-wrap:pretty]",
          // Beside the mark on a wide screen, where there is room for it either side.
          "min-[721px]:absolute min-[721px]:top-full min-[721px]:mt-2 min-[721px]:w-[min(330px,calc(100vw-28px))]",
          align === "end" ? "min-[721px]:right-0" : "min-[721px]:left-0",
          // On a phone a bubble beside the mark would run off the edge, so it sits at the foot of the screen, clear of the navigation bar (`orbit-nav.tsx`, 56px plus the safe area).
          "fixed inset-x-3 bottom-[calc(68px+env(safe-area-inset-bottom))]",
          open ? "block" : "hidden group-hover/help:block group-focus-within/help:block",
        )}
      >
        {children}
      </span>
    </span>
  );
}
