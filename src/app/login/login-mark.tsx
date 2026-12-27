"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils/cn";
import { createLoginMarkEngine } from "./login-mark-engine";

/**
 * The picture behind the sign-in page's heading: the logo's first letter,
 * very large, drawn in particles the way an investigator's ring is
 * (`login-mark-engine.ts`). Decoration only, so it is hidden from a screen
 * reader and takes no clicks. Nothing is drawn until the page is running in
 * the browser, and nothing on the page waits for it.
 *
 * The box is a square whose centre is the ring's centre. The caller sizes
 * and places it.
 */
export function LoginMark({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const engine = createLoginMarkEngine(el);
    return () => engine?.destroy();
  }, []);

  return <div ref={stage} aria-hidden data-login-mark="" className={cn("pointer-events-none aspect-square", className)} />;
}
