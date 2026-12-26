"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * When what the lists are about changes (a pair is opened, a person or a
 * group is chosen, or the way back is taken), the new lists start from
 * their top: they are brought into view if their top is off the screen, and
 * the keyboard goes to the way back, where there is one.
 *
 * Nothing happens when the page first opens.
 */
export function useSubject(lists: RefObject<HTMLElement>, subject: string): void {
  const last = useRef(subject);
  useEffect(() => {
    if (last.current === subject) return;
    last.current = subject;
    const root = lists.current;
    if (!root) return;
    const top = root.querySelector<HTMLElement>("[data-section]");
    if (top && typeof top.scrollIntoView === "function") {
      const at = top.getBoundingClientRect();
      const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (at.top < 0 || at.top > window.innerHeight * 0.7) top.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    }
    root.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
  }, [lists, subject]);
}
