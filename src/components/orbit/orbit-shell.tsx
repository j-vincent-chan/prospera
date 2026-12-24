import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { OrbitMoreMenu, type OrbitMoreLink } from "@/components/orbit/orbit-more-menu";
import { OrbitCommunityPicker, OrbitTabBar, OrbitTopNav } from "@/components/orbit/orbit-nav";
import { OrbitSearchButton } from "@/components/orbit/orbit-search-button";
import { ORBIT_INTERFACE, OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import type { OrbitContext } from "@/lib/orbit/context";
import { classicStay } from "@/lib/orbit/cut-over";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { CLASSIC_HOME, ORBIT_ROOT, SERVED_HREF } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

/** Prospera's mark, drawn for the dark ground. */
export function OrbitMark() {
  return (
    <svg viewBox="0 0 52 52" fill="none" width="36" height="36" aria-hidden className="shrink-0">
      <g strokeLinecap="round">
        <path d="M45.8 33.6A21.6 21.6 0 1 1 31 5" stroke="#e6eeff" strokeWidth="3.3" />
        <path d="M17.1 38.9A15.6 15.6 0 0 1 31 11.4" stroke="#86adff" strokeWidth="2.5" />
        <path d="M25.5 46.2C24.2 35 27.3 26.5 34.5 20.7" stroke="#62e3bb" strokeWidth="2.6" />
      </g>
      <path d="M25.9 31.8C25.2 22 32.7 14.4 45.5 14.9C43.9 26 36.9 32.5 25.9 31.8Z" fill="#62e3bb" />
      <path d="M25.6 38.5C16.7 36.8 13.6 31.8 14 24.2C22.8 26.2 25.3 31.7 25.6 38.5Z" fill="#86adff" />
      <circle cx="38.3" cy="8.3" r="3.5" fill="#ffbd73" />
    </svg>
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
export function OrbitShell({ context, fontVariables, children }: { context: OrbitContext; /** From `app/(orbit)/orbit/fonts.ts`. */ fontVariables: string; children: ReactNode }) {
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
              <Link href={ORBIT_ROOT} className="inline-flex min-h-[44px] shrink-0 items-center gap-2 font-orbit-serif text-[clamp(24px,2.2vw,30px)] font-[540] leading-none tracking-[-0.045em] text-orbit-ink hover:text-orbit-ink">
                <OrbitMark />
                {/* Below 380px the mark stands alone, so the community picker keeps its full name. */}
                <span className="max-[379px]:sr-only">Prospera</span>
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
                {isDefault ? <OrbitMoreMenu links={classicAvailable ? ORBIT_MORE_LINKS : []} classic={classicAvailable ? { href: CLASSIC_STAY_HREF, label: "Use the classic screens" } : null} /> : null}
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
