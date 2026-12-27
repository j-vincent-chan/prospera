import Link from "next/link";
import type { ReactNode } from "react";
import { orbitFontVariables } from "@/app/(orbit)/orbit/fonts";
import { ProsperaWordmark } from "@/components/brand/prospera-logo";
import { ORBIT_INTERFACE } from "@/components/orbit/orbit-surface";
import { SIGN_OUT_PATH } from "@/lib/beta/gate";
import { cn } from "@/lib/utils/cn";
import { panel, panelPad } from "./styles";

/** Whose Prospera is, as every page on the way in says it. The one place the line is written. */
export const ATTRIBUTION = "© 2026 Office of Collaborative Research, UCSF";

/**
 * The frame for the pages on the way in (signing in, an invitation, choosing
 * a password): Orbit's dark ground, faces and colors, because Orbit is what
 * opens next. The header is Orbit's own (same height, same padding, the logo
 * at the same size and offset as `OrbitLogo`), so the logo does not move when
 * the app appears. Orbit swaps the name for the symbol on a narrow phone to
 * leave room for its community picker; here the name stays.
 *
 * It reads nothing and decides nothing. The layout that uses it imports
 * Orbit's stylesheet (`app/(orbit)/orbit/orbit.css`), which these colors
 * come from.
 */
export function EntryFrame({
  aside,
  logoHref,
  children,
}: {
  /** The right of the header: who is signed in, on the pages that know. */
  aside?: ReactNode;
  /** Where the logo leads. Left out, the logo is not a link. */
  logoHref?: string;
  children: ReactNode;
}) {
  const logo = <ProsperaWordmark tone="night" className="h-[clamp(30px,2.7vw,36px)] w-auto shrink-0 translate-y-[14%]" />;
  return (
    <div data-interface={ORBIT_INTERFACE} className={cn(orbitFontVariables, "relative flex min-h-screen flex-col overflow-hidden bg-orbit-ground")}>
      <header className="relative border-b border-orbit-rule px-orbit-pad">
        <div className="mx-auto flex min-h-[clamp(58px,5.4vw,76px)] max-w-[1380px] items-center justify-between gap-x-6">
          {logoHref ? (
            <Link href={logoHref} title="Prospera" className="flex shrink-0 items-center">
              {logo}
            </Link>
          ) : (
            logo
          )}
          {aside}
        </div>
      </header>
      {children}
      {/* The same limit as the header and the page between them, so the three stay in line on a wide screen. */}
      <footer className="relative px-orbit-pad">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-x-6 border-t border-orbit-rule pb-6 pt-2 text-[12.5px] text-orbit-muted">
          <span className="py-1.5">{ATTRIBUTION}</span>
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

const headerLink = "inline-flex min-h-[44px] shrink-0 items-center font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4";

/**
 * Beside the logo: who is signed in and a way out, or a way in for someone
 * who is not. The address is dropped on a narrow screen and the name on a
 * phone, where only the way out is left, so the row never wraps under the logo.
 */
export function EntryIdentity({ person }: { person: { name: string | null; email: string | null } | null }) {
  return (
    <div className="flex items-center gap-x-4 text-[13px] text-orbit-muted">
      {person ? (
        <>
          <span className="truncate max-sm:hidden">
            Signed in as <span className="font-semibold text-orbit-ink">{person.name ?? person.email}</span>
            {person.name && person.email ? <span className="max-md:hidden"> · {person.email}</span> : null}
          </span>
          {/* A plain form post, not a server action: it must work for an account the private beta's gate lets do nothing else. */}
          <form method="post" action={SIGN_OUT_PATH} className="flex shrink-0">
            <button type="submit" className={headerLink}>
              Sign out
            </button>
          </form>
        </>
      ) : (
        <Link href="/login" className={headerLink}>
          Sign in
        </Link>
      )}
    </div>
  );
}

/**
 * The middle of a page that is one column: a heading and a block or two under
 * it. Centred between the header and the foot for a single short page; `top`
 * starts it under the header instead, for a page with several steps of
 * different heights, whose heading would otherwise jump from step to step.
 * The side padding is on the outside and the 1380px limit inside it, as in
 * the header.
 */
export function EntryMain({ top, children }: { top?: boolean; children: ReactNode }) {
  return (
    <main className="relative flex flex-1 px-orbit-pad">
      <div className={cn("mx-auto flex w-full max-w-[1380px] flex-col items-center", top ? "pb-[clamp(32px,7vh,88px)] pt-[clamp(28px,6vh,72px)]" : "justify-center py-[clamp(24px,5vh,72px)]")}>{children}</div>
    </main>
  );
}

/** The top of one of those pages: a small label (when the page has one), a headline, a sentence or two. */
export function EntryHeading({ eyebrow, title, lead }: { eyebrow?: string; title: ReactNode; lead?: ReactNode }) {
  return (
    <div>
      {eyebrow ? <p className="mb-3 font-orbit-mono text-orbit-label font-medium uppercase text-orbit-blue">{eyebrow}</p> : null}
      <h1 className="font-orbit-serif text-[clamp(29px,3vw,40px)] font-[450] leading-[1.12] tracking-[-0.03em] text-orbit-ink [overflow-wrap:anywhere]">{title}</h1>
      {lead ? <p className="mt-4 text-[17px] leading-[1.5] text-orbit-text">{lead}</p> : null}
    </div>
  );
}

/**
 * One of those pages when it is a heading and a single block: the block
 * holds the form or the message. `bare` leaves the block's padding to the
 * page, for a block divided into rows.
 */
export function EntryPage({
  eyebrow,
  title,
  lead,
  bare,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  lead?: ReactNode;
  bare?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex w-full max-w-[560px] flex-col gap-7">
      <EntryHeading eyebrow={eyebrow} title={title} lead={lead} />
      {children ? <section className={cn(panel, !bare && panelPad)}>{children}</section> : null}
    </div>
  );
}
