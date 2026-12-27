import type { ReactNode } from "react";
import { orbitFontVariables } from "@/app/(orbit)/orbit/fonts";
import { ProsperaWordmark } from "@/components/brand/prospera-logo";
import { ATTRIBUTION } from "@/components/entry/entry-frame";
import { ORBIT_INTERFACE } from "@/components/orbit/orbit-surface";
import { cn } from "@/lib/utils/cn";
import "@/app/(orbit)/orbit/orbit.css";
import "./beta.css";

/**
 * The frame for the private beta's own pages: the waitlist, "access
 * pending" and the page an invitation opens. Orbit's dark ground and faces,
 * as on the sign-in page these lead to, but with nothing across the top: one
 * short column in the middle of the window, the logo above it, and whose
 * Prospera is at the foot.
 *
 * The column sits a little above the true middle, which is where a page
 * reads as centred. The window is `100svh`, the height with a phone's
 * address bar showing, so nothing is cut off under it; with the keyboard up
 * the page scrolls.
 *
 * It reads nothing and decides nothing.
 */
export function BetaFrame({ children }: { children: ReactNode }) {
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(orbitFontVariables, "relative flex min-h-[100svh] flex-col bg-orbit-ground")}>
      <div aria-hidden className="beta-ambient pointer-events-none absolute inset-0" />
      <main className="relative flex flex-1 flex-col items-center justify-center px-6 pb-[clamp(20px,9vh,104px)] pt-[clamp(28px,6vh,72px)]">
        <div className="beta-rise flex w-full max-w-[460px] flex-col items-center text-center">
          <ProsperaWordmark tone="night" className="h-[34px] w-auto" />
          {children}
        </div>
      </main>
      <footer className="relative px-6 pb-6 pt-2 text-center text-[12.5px] leading-[1.5] text-orbit-muted">{ATTRIBUTION}</footer>
    </div>
  );
}
