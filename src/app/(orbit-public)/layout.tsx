import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OrbitMark } from "@/components/orbit/orbit-shell";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { cn } from "@/lib/utils/cn";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for pages an investigator opens from a personal link, with no
 * Prospera account (plan PR 8). Orbit's look, and nothing of the strategist's
 * shell: no navigation into the app, no sign-in, no team name, no search.
 *
 * It reads nothing. Each page under it decides what a token may see.
 * No third-party script is loaded here or anywhere above it.
 */
export const metadata: Metadata = { title: "Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default function OrbitPublicLayout({ children }: { children: ReactNode }) {
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(orbitFontVariables, "flex min-h-screen flex-col bg-orbit-ground")}>
      <OrbitSurfaceProvider fontVariables={orbitFontVariables}>
        <OrbitToastProvider>
          <header className="border-b border-orbit-rule px-orbit-pad">
            <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center gap-2 font-orbit-serif text-[clamp(24px,2.2vw,30px)] font-[540] leading-none tracking-[-0.045em] text-orbit-ink">
              <OrbitMark />
              <span>Prospera</span>
            </div>
          </header>
          <main id="orbit-main" className="mx-auto w-full max-w-[1380px] flex-1 px-orbit-pad pb-16 pt-[clamp(20px,3vw,36px)]">
            {children}
          </main>
        </OrbitToastProvider>
      </OrbitSurfaceProvider>
    </div>
  );
}
