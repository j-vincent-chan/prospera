import Link from "next/link";
import { investigatorPath, isViewAs, RECORD_PAGE, VIEW_AS_PAGES, type InvestigatorNavKey } from "@/lib/orbit/links/paths";
import { recordOn } from "@/lib/orbit/record/on";
import { cn } from "@/lib/utils/cn";

const WORD: Record<InvestigatorNavKey, string> = { "for-you": "For you", pursuits: "Pursuits", search: "Search", research: "My research", record: "Your record" };
const ORDER: readonly InvestigatorNavKey[] = ["for-you", "pursuits", "search", "research"];

/**
 * The four pages behind a personal link (spec sections 10 and 11). Every
 * address carries the token and nothing else. There is no way from here
 * into the strategists' app. An account that is also an investigator sees
 * the same four at `/orbit/me`, whose own frame has the way back.
 *
 * "Your record" is a fifth, beside "My research", only where its setting is
 * on (`record/on.ts`). `record` is a parameter only so a test can set it.
 */
export function InvestigatorNav({ token, active, fixturesNote, record = recordOn() }: { token: string; active: InvestigatorNavKey; fixturesNote: string | null; record?: boolean }) {
  const pages: readonly InvestigatorNavKey[] = isViewAs(token) ? VIEW_AS_PAGES : record ? [...ORDER, RECORD_PAGE] : ORDER;
  return (
    <div className="mb-[clamp(18px,2.6vw,30px)]">
      {fixturesNote ? (
        <p role="note" className="mb-3 mt-0 text-[13px] text-orbit-amber">
          {fixturesNote}
        </p>
      ) : null}
      <nav aria-label={isViewAs(token) ? "Their pages" : "Your pages"} className="-mx-1 flex flex-wrap gap-x-1 border-b border-orbit-rule">
        {pages.map((key) => {
          const on = key === active;
          return (
            <Link
              key={key}
              href={investigatorPath(token, key)}
              aria-current={on ? "page" : undefined}
              prefetch={false}
              className={cn("-mb-px inline-flex min-h-[44px] items-center border-b-2 px-3 text-[15px] font-[560] hover:text-orbit-ink", on ? "border-orbit-blue text-orbit-ink" : "border-transparent text-orbit-text")}
            >
              {WORD[key]}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** One page for every link that does not open: malformed, unknown, expired, withdrawn, or too many tries. */
export function InvalidLink() {
  return (
    <section className="max-w-[640px]">
      <h1 className="m-0 font-orbit-serif text-[clamp(30px,4vw,44px)] font-[520] leading-[1.05] tracking-[-0.03em] text-orbit-ink">This link does not open anything.</h1>
      <p className="mb-0 mt-4 text-[17px] leading-relaxed text-orbit-text">It may have run out, or been withdrawn, or the address may be incomplete. If someone in research development sent it to you, reply to their message and ask for a new one.</p>
    </section>
  );
}

export const pageTitle = "m-0 font-orbit-serif text-[clamp(34px,5vw,60px)] font-[520] leading-[1.02] tracking-[-0.035em] text-orbit-ink";
export const sectionTitle = "m-0 font-orbit-serif text-[clamp(24px,2.8vw,32px)] font-[520] leading-tight tracking-[-0.02em] text-orbit-ink";
