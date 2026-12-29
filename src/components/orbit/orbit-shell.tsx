import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ProsperaSymbol, ProsperaWordmark } from "@/components/brand/prospera-logo";
import { OrbitMoreMenu, type OrbitMoreLink } from "@/components/orbit/orbit-more-menu";
import { OrbitCommunityPicker, OrbitTabBar, OrbitTopNav } from "@/components/orbit/orbit-nav";
import { OrbitSearchButton } from "@/components/orbit/orbit-search-button";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { OrbitViewSwitch } from "@/components/orbit/orbit-view-switch";
import type { OrbitContext } from "@/lib/orbit/context";
import { classicStay } from "@/lib/orbit/cut-over";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { CLASSIC_HOME, ORBIT_ROOT, SERVED_HREF } from "@/lib/orbit/paths";
import { OWN_PAGES_HREF, VIEW_AS_HREF } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * Prospera's logo on Orbit's dark ground: the wordmark, whose first letter is
 * the symbol, and below 380px the symbol alone so the community picker keeps
 * its full name. The wordmark's two descenders pull its box down, so it is
 * shifted to put the middle of the letters, not of the box, on the header's line.
 */
export function OrbitLogo() {
  return (
    <>
      <ProsperaWordmark tone="night" label={null} className="h-[clamp(30px,2.7vw,36px)] w-auto shrink-0 translate-y-[14%] max-[379px]:hidden" />
      <ProsperaSymbol tone="night" className="h-9 w-auto shrink-0 translate-y-[10%] min-[380px]:hidden" />
    </>
  );
}

/**
 * What Orbit has no screen for, in the order the classic navigation lists it. Each is a classic page that the cut-over
 * leaves where it is (`lib/orbit/cut-over.ts`), so none needs a marker in its address.
 */
export const ORBIT_MORE_LINKS: readonly OrbitMoreLink[] = [
  { href: "/calendar", label: "Calendar" },
  { href: "/communities", label: "Communities" },
  { href: "/reports", label: "Reports" },
  { href: "/library", label: "Proposal Library" },
  { href: "/settings", label: "Settings" },
  { href: "/team", label: "Team settings" },
];

/** The same way in as the header's switch, for a screen too narrow to hold it. */
const INVESTIGATOR_VIEW_LINK: OrbitMoreLink = { href: OWN_PAGES_HREF, label: "Investigator view" };

/** For the accounts allowed to look at anyone's pages (`lib/orbit/investigator/view-as.ts`). */
const VIEW_AS_LINK: OrbitMoreLink = { href: VIEW_AS_HREF, label: "View as an investigator" };

/** "Use the classic screens": Discover, with the marker that keeps old addresses on classic until the person comes back. */
const CLASSIC_STAY_HREF = classicStay(CLASSIC_HOME);

const quietLink = "inline-flex min-h-[44px] items-center whitespace-nowrap font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4";

/**
 * Orbit's frame: a line saying this is the preview and how to leave it, the
 * header (mark, five sections, community picker, search), the page, and on a
 * phone the five sections again as a bar at the bottom.
 *
 * For a team whose default is Orbit (plan PR 11) it is not a preview: the
 * line at the top shows only when there is something to say (fixtures mode,
 * an archived team), and the header gains "More", with the classic pages
 * Orbit has no screen for, the classic screens themselves, and signing out.
 *
 * The wrapper carries `data-interface="orbit"`, which is what scopes Orbit's
 * colors and resets (`app/(orbit)/orbit/orbit.css`), and the font variables.
 * Nothing here reaches outside it except the panel and the toast, which get
 * both through `OrbitSurfaceProvider`.
 */
export function OrbitShell({ context, fontVariables, investigatorView = false, viewAs = false, children }: { context: OrbitContext; /** This account is also an investigator (`lib/orbit/links/account.ts`), so the header offers their own pages. */ investigatorView?: boolean; /** This account may look at any investigator's pages. */ viewAs?: boolean; /** From `app/(orbit)/orbit/fonts.ts`. */ fontVariables: string; children: ReactNode }) {
  const { fixtures, team, communities, classicAvailable, isDefault } = context;
  const strip = !isDefault || fixtures || team.archived;
  const picker = communities.map((c) => ({ slug: c.slug, label: c.label }));

  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(fontVariables, "flex min-h-screen flex-col bg-orbit-ground pb-[58px] min-[901px]:pb-0")}>
      <OrbitSurfaceProvider fontVariables={fontVariables}>
        <OrbitToastProvider>
          <a href="#orbit-main" className="absolute left-[-999px] z-50 rounded-md bg-orbit-act p-2.5 font-semibold text-orbit-act-ink hover:text-orbit-act-ink focus:left-2.5 focus:top-2.5">
            Skip to content
          </a>

          {strip ? (
            <div role="note" className="flex flex-wrap items-center gap-x-4 border-b border-[#2a3443] bg-[#171f2d] px-orbit-pad text-[13px] text-[#c7d0dd]">
              <span className="font-orbit-mono text-[11px] font-medium uppercase tracking-[0.07em] text-orbit-amber">{fixtures ? "Fixtures mode" : isDefault ? "Read-only" : "Orbit preview"}</span>
              {/* On a phone the live line is the label and the way back; the sentence is for a wider screen. What must be read (fixtures mode, an archived team) shows at every width. */}
              <span className={cn("min-w-0 flex-1 py-1.5", fixtures || team.archived ? "basis-[240px]" : "max-[900px]:invisible max-[900px]:h-0 max-[900px]:py-0")}>
                {fixtures ? FIXTURES_BANNER.replace(/^Fixtures mode\.\s*/, "") : isDefault ? "" : `A redesign of Prospera, shown to ${team.name} beside the classic screens.`}
                {team.archived ? ` ${team.name} is archived, so the workspace is read-only.` : ""}
              </span>
              {isDefault ? null : classicAvailable ? (
                <Link href={CLASSIC_HOME} className={quietLink}>
                  Back to classic Prospera
                </Link>
              ) : (
                <span className="py-1.5 text-orbit-muted">Classic Prospera needs a database, and none is configured.</span>
              )}
            </div>
          ) : null}

          <header className="border-b border-orbit-rule px-orbit-pad">
            <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center gap-x-1.5 min-[901px]:gap-x-[clamp(16px,2.2vw,34px)]">
              <Link href={ORBIT_ROOT} className="inline-flex min-h-[44px] shrink-0 items-center">
                <OrbitLogo />
                <span className="sr-only">Prospera</span>
              </Link>
              {/* The nav and the picker read the address. Outside a request (a static shell) they wait; a live page renders them at once. */}
              <Suspense fallback={null}>
                <OrbitTopNav />
              </Suspense>
              <div className="ml-auto flex min-w-0 items-center gap-x-1.5 min-[901px]:gap-x-[clamp(16px,2.2vw,34px)]">
                <Suspense fallback={null}>
                  <OrbitCommunityPicker communities={picker} own={context.ownCommunities === true} />
                </Suspense>
                <OrbitSearchButton />
                {investigatorView || viewAs ? <OrbitViewSwitch view="strategist" investigatorHref={investigatorView ? undefined : VIEW_AS_HREF} className="max-[1399px]:hidden" /> : null}
                {isDefault ? <OrbitMoreMenu links={[...(investigatorView ? [INVESTIGATOR_VIEW_LINK] : []), ...(viewAs ? [VIEW_AS_LINK] : []), ...(classicAvailable ? ORBIT_MORE_LINKS : [])]} classic={classicAvailable ? { href: CLASSIC_STAY_HREF, label: "Use the classic screens" } : null} /> : null}
              </div>
            </div>
          </header>

          <main id="orbit-main" tabIndex={-1} className="flex-1 px-orbit-pad pb-10">
            <div className="mx-auto max-w-[1380px]">{children}</div>
          </main>

          <footer className="mx-orbit-pad mt-11 flex flex-wrap items-center justify-between gap-x-6 border-t border-orbit-rule pb-6 pt-2 text-[12.5px] text-orbit-muted">
            <span className="py-1.5">
              Prospera{isDefault ? "" : " · Orbit preview"}
              {fixtures ? " · fixtures mode" : ""}
            </span>
            {/* A preview team has no "More", and the header's switch needs a wide screen. */}
            {investigatorView && !isDefault ? (
              <Link href={INVESTIGATOR_VIEW_LINK.href} prefetch={false} className={quietLink}>
                {INVESTIGATOR_VIEW_LINK.label}
              </Link>
            ) : null}
            {viewAs && !isDefault ? (
              <Link href={VIEW_AS_LINK.href} prefetch={false} className={quietLink}>
                {VIEW_AS_LINK.label}
              </Link>
            ) : null}
            {/* For the team's owner and admins: who serves which community. */}
            {context.viewer.isAdmin || fixtures ? (
              <Link href={SERVED_HREF} className={quietLink}>
                Communities each person serves
              </Link>
            ) : null}
            {classicAvailable ? (
              <Link href={isDefault ? CLASSIC_STAY_HREF : CLASSIC_HOME} prefetch={isDefault ? false : undefined} className={quietLink}>
                {isDefault ? "Use the classic screens" : "Back to classic Prospera"}
              </Link>
            ) : null}
          </footer>

          <Suspense fallback={null}>
            <OrbitTabBar />
          </Suspense>
        </OrbitToastProvider>
      </OrbitSurfaceProvider>
    </div>
  );
}
