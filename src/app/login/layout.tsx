import type { ReactNode } from "react";
import { ProsperaWordmark } from "@/components/brand/prospera-logo";
import { ORBIT_INTERFACE } from "@/components/orbit/orbit-surface";
import { cn } from "@/lib/utils/cn";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for signing in: Orbit's dark ground, faces and colors, because
 * Orbit is what opens next. The header is Orbit's own (same height, same
 * padding, the logo at the same size and offset as `OrbitLogo`), so the logo
 * does not move when the app appears. Orbit swaps the name for the symbol on
 * a narrow phone to leave room for its community picker; nothing shares this
 * header, so the name stays.
 *
 * It reads nothing and decides nothing: who may pass is the middleware's and
 * the sign-in form's business.
 */
export default function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(orbitFontVariables, "relative flex min-h-screen flex-col overflow-hidden bg-orbit-ground")}>
      <header className="relative border-b border-orbit-rule px-orbit-pad">
        <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center">
          <ProsperaWordmark tone="night" className="h-[clamp(30px,2.7vw,36px)] w-auto shrink-0 translate-y-[14%]" />
        </div>
      </header>
      {children}
      {/* The same limit as the header and the page between them, so the three stay in line on a wide screen. */}
      <footer className="relative px-orbit-pad">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-x-6 border-t border-orbit-rule pb-6 pt-2 text-[12.5px] text-orbit-muted">
          <span className="py-1.5">© 2026 Office of Collaborative Research, UCSF</span>
          <span className="flex items-center gap-x-5">
            <a href="#" className="inline-flex min-h-[44px] items-center hover:text-orbit-ink hover:underline hover:underline-offset-4">
              Privacy
            </a>
            <a href="#" className="inline-flex min-h-[44px] items-center hover:text-orbit-ink hover:underline hover:underline-offset-4">
              Help
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
