import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { MeMore, MeSearchLink, MeTabBar, MeTopNav } from "@/components/orbit/investigator/me-nav";
import { WhoSeesButton } from "@/components/orbit/investigator/who-sees";
import { OrbitLogo } from "@/components/orbit/orbit-shell";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { OrbitViewSwitch } from "@/components/orbit/orbit-view-switch";
import { quiet } from "@/components/orbit/opportunity/styles";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { OWN_PAGES_HREF } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * The redesigned Investigator view's frame (investigator plan, step 1): the
 * strategists' frame (`orbit-shell.tsx`) with the investigator's own pages
 * in it. Like the frame it replaces, it reads nothing. The page under it
 * decides who may look.
 */
export function MeShell({ fontVariables, fixtures, record, children }: { fontVariables: string; fixtures: boolean; record: boolean; children: ReactNode }) {
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(fontVariables, "flex min-h-screen flex-col bg-orbit-ground pb-[58px] min-[901px]:pb-0")}>
      <OrbitSurfaceProvider fontVariables={fontVariables}>
        <OrbitToastProvider>
          <a href="#orbit-main" className="absolute left-[-999px] z-50 rounded-md bg-orbit-act p-2.5 font-semibold text-orbit-act-ink hover:text-orbit-act-ink focus:left-2.5 focus:top-2.5">
            Skip to content
          </a>
          {fixtures ? (
            <div role="note" className="flex flex-wrap items-center gap-x-4 border-b border-[#2a3443] bg-[#171f2d] px-orbit-pad text-[13px] text-[#c7d0dd]">
              <span className="font-orbit-mono text-[11px] font-medium uppercase tracking-[0.07em] text-orbit-amber">Fixtures mode</span>
              <span className="min-w-0 flex-1 basis-[240px] py-1.5">{FIXTURES_BANNER.replace(/^Fixtures mode\.\s*/, "")}</span>
            </div>
          ) : null}
          <header className="border-b border-orbit-rule px-orbit-pad">
            <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center gap-x-1.5 min-[901px]:gap-x-[clamp(16px,2.2vw,34px)]">
              <Link href={OWN_PAGES_HREF} className="inline-flex min-h-[44px] shrink-0 items-center">
                <OrbitLogo />
                <span className="sr-only">Prospera, your Today</span>
              </Link>
              <Suspense fallback={null}>
                <MeTopNav record={record} />
              </Suspense>
              <div className="ml-auto flex min-w-0 items-center gap-x-1.5 min-[901px]:gap-x-[clamp(12px,1.6vw,24px)]">
                <Suspense fallback={null}>
                  <MeSearchLink />
                </Suspense>
                {/* "More" holds the same way back, for a screen too narrow for this. */}
                <OrbitViewSwitch view="investigator" className="max-[1179px]:hidden" />
                <MeMore record={record} />
              </div>
            </div>
          </header>
          <main id="orbit-main" tabIndex={-1} className="flex-1 px-orbit-pad pb-10">
            <div className="mx-auto max-w-[1380px]">{children}</div>
          </main>
          <footer className="mx-orbit-pad mt-11 flex flex-wrap items-center justify-between gap-x-6 border-t border-orbit-rule pb-6 pt-2 text-[12.5px] text-orbit-muted">
            <span className="py-1.5">Prospera{fixtures ? " · fixtures mode" : ""}</span>
            <WhoSeesButton record={record} className={quiet} />
          </footer>
          <Suspense fallback={null}>
            <MeTabBar record={record} />
          </Suspense>
        </OrbitToastProvider>
      </OrbitSurfaceProvider>
    </div>
  );
}
