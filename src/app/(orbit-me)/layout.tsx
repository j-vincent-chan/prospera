import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProsperaSymbol } from "@/components/brand/prospera-logo";
import { MeShell } from "@/components/orbit/investigator/me-shell";
import { OrbitMoreMenu } from "@/components/orbit/orbit-more-menu";
import { OrbitLogo } from "@/components/orbit/orbit-shell";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { OrbitViewSwitch } from "@/components/orbit/orbit-view-switch";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { investigatorV2On } from "@/lib/orbit/investigator/redesign-on";
import { OWN_PAGES_HREF } from "@/lib/orbit/links/paths";
import { recordOn } from "@/lib/orbit/record/on";
import { cn } from "@/lib/utils/cn";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The Investigator view's frame, for an account that is both a strategist
 * and an investigator. The investigators' frame (`(orbit-public)`) with two
 * things theirs must not have: the switch back, and signing out. It reads
 * nothing; the page under it decides who may look.
 *
 * With `ORBIT_INVESTIGATOR_V2` on, the frame is the redesigned one instead.
 */
export const metadata: Metadata = { title: "Investigator view · Prospera" };
export const dynamic = "force-dynamic";

export default function OrbitMeLayout({ children }: { children: ReactNode }) {
  if (investigatorV2On()) {
    return (
      <MeShell fontVariables={orbitFontVariables} fixtures={orbitFixtures()} record={recordOn()}>
        {children}
      </MeShell>
    );
  }
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(orbitFontVariables, "flex min-h-screen flex-col bg-orbit-ground")}>
      <OrbitSurfaceProvider fontVariables={orbitFontVariables}>
        <OrbitToastProvider>
          <header className="border-b border-orbit-rule px-orbit-pad">
            <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center gap-x-2">
              <Link href={OWN_PAGES_HREF} className="inline-flex min-h-[44px] shrink-0 items-center">
                {/* On a phone the switch and "More" need the wordmark's width: the symbol stands alone. */}
                <span className="contents max-[519px]:hidden">
                  <OrbitLogo />
                </span>
                <ProsperaSymbol tone="night" className="h-9 w-auto shrink-0 translate-y-[10%] min-[520px]:hidden" />
                <span className="sr-only">Prospera</span>
              </Link>
              <div className="ml-auto flex items-center gap-x-1.5">
                <OrbitViewSwitch view="investigator" />
                <OrbitMoreMenu links={[]} classic={null} />
              </div>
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
