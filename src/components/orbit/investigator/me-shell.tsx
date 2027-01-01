import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { MeKey } from "@/components/orbit/investigator/me-key";
import { NotMeButton, type MePerson } from "@/components/orbit/investigator/not-me";
import { MeMore, MeSearchLink, MeTabBar, MeTopNav } from "@/components/orbit/investigator/me-nav";
import { MeSearchProvider } from "@/components/orbit/investigator/me-search";
import { WhoSeesButton } from "@/components/orbit/investigator/who-sees";
import { OrbitLogo } from "@/components/orbit/orbit-shell";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { OrbitViewSwitch } from "@/components/orbit/orbit-view-switch";
import { quiet } from "@/components/orbit/opportunity/styles";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { investigatorPath, isViewAs, OWN_ACCOUNT, VIEW_AS_HREF } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * The Investigator view's frame (investigator plan, step 1): the
 * strategists' frame (`orbit-shell.tsx`) with the investigator's own pages
 * in it. Like the frame it replaces, it reads nothing. The page under it
 * decides who may look. On a personal link it has no way into the
 * strategists' app: no switch, no sign-out.
 */
export function MeShell({ fontVariables, fixtures, record, token = OWN_ACCOUNT, person = null, children }: { fontVariables: string; fixtures: boolean; record: boolean; /** Whose pages: the signed-in person's own, a personal link's, or those of someone being looked at. */ token?: string; /** On a personal link: whose it is, for "This isn't me". */ person?: MePerson | null; children: ReactNode }) {
  const looking = isViewAs(token);
  return (
    <div data-tab-bar="" data-interface={ORBIT_INTERFACE} className={cn(fontVariables, "flex min-h-screen flex-col bg-orbit-ground pb-[58px] min-[901px]:pb-0")}>
      <OrbitSurfaceProvider fontVariables={fontVariables}>
        <MeKey value={token}><OrbitToastProvider>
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
              <Link href={investigatorPath(token)} className="inline-flex min-h-[44px] shrink-0 items-center">
                <OrbitLogo />
                <span className="sr-only">{looking ? "Prospera, their Overview" : "Prospera, your Overview"}</span>
              </Link>
              <Suspense fallback={null}>
                <MeTopNav />
              </Suspense>
              <div className="ml-auto flex min-w-0 items-center gap-x-1.5 min-[901px]:gap-x-[clamp(12px,1.6vw,24px)]">
                <Suspense fallback={null}>
                  <MeSearchLink />
                </Suspense>
                {/* "More" holds the same way back, for a screen too narrow for this. */}
                {token === OWN_ACCOUNT || looking ? <OrbitViewSwitch view="investigator" investigatorHref={looking ? VIEW_AS_HREF : undefined} className="max-[1179px]:hidden" /> : null}
                <MeMore record={record} person={person} />
              </div>
            </div>
          </header>
          <main id="orbit-main" tabIndex={-1} className="flex-1 px-orbit-pad pb-10">
            {/* What was typed in the search field is held here, so it is still there on the next list. */}
            <div className="mx-auto max-w-[1380px]"><MeSearchProvider>{children}</MeSearchProvider></div>
          </main>
          <footer className="mx-orbit-pad mt-11 flex flex-wrap items-center justify-between gap-x-6 border-t border-orbit-rule pb-6 pt-2 text-[12.5px] text-orbit-muted">
            <span className="py-1.5">Prospera{fixtures ? " · fixtures mode" : ""}</span>
            <span className="flex flex-wrap items-center gap-x-5">
              {person ? <NotMeButton person={person} className={quiet} /> : null}
              <WhoSeesButton record={record} className={quiet} />
            </span>
          </footer>
          <Suspense fallback={null}>
            <MeTabBar />
          </Suspense>
        </OrbitToastProvider></MeKey>
      </OrbitSurfaceProvider>
    </div>
  );
}
