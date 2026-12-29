"use client";

/**
 * The investigator's own search (spec section 11, reference 16).
 *
 * The words go to the server in the body of a request, never in the
 * address, and the page keeps them only while it is open. Nothing is
 * written until "I'm interested" or "Keep looking for this" is pressed, and
 * each says what it does first.
 */
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { addDirectionAction, interestedAction, searchOpenAction } from "@/app/actions/orbit-investigator-actions";
import { pageTitle } from "@/components/orbit/investigator/investigator-nav";
import { button, field, overline, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { SearchResult, SearchRow } from "@/lib/orbit/investigator/search";
import { investigatorPath } from "@/lib/orbit/links/paths";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { cn } from "@/lib/utils/cn";

function Marked({ title, marks }: { title: string; marks: SearchRow["marks"] }) {
  const out: ReactNode[] = [];
  let at = 0;
  marks.forEach(([from, to], i) => {
    if (from > at) out.push(title.slice(at, from));
    out.push(
      <mark key={i} className="rounded-[3px] bg-orbit-raised px-0.5 text-orbit-ink">
        {title.slice(from, to)}
      </mark>,
    );
    at = to;
  });
  if (at < title.length) out.push(title.slice(at));
  return <>{out}</>;
}

export function SearchScreen({ token, office, home = "For you", initial = null }: { token: string; office: string; /** What the page with their cards is called. */ home?: string; /** A search already run on the server: a direction's "see what is open". */ initial?: SearchResult | null }) {
  const { pending, write } = useOrbitWrite();
  const [query, setQuery] = useState(initial?.query ?? "");
  const [result, setResult] = useState<SearchResult | null>(initial);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<ReadonlySet<string>>(new Set());
  const [kept, setKept] = useState<string | null>(null);

  const run = async (words: string) => {
    if (!words.trim()) {
      setResult(null);
      setProblem(null);
      return;
    }
    setSearching(true);
    setProblem(null);
    try {
      const r = await searchOpenAction({ token, query: words });
      if (r.ok) setResult(r.result);
      else setProblem(r.error);
    } catch {
      setProblem("The search could not be run just now. Please try again.");
    } finally {
      setSearching(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(query);
  };

  return (
    <div>
      <p className={cn(overline, "m-0 tracking-[0.07em] text-orbit-blue")}>Search</p>
      <h1 className={cn(pageTitle, "mt-2")}>Look for something yourself.</h1>
      <p className="mb-0 mt-3 max-w-[760px] font-orbit-serif text-[clamp(18px,2vw,22px)] leading-snug text-orbit-text">{home} holds what fits your record. This searches everything that is open or forecast, matched or not.</p>

      <form role="search" onSubmit={submit} className="mt-5 flex flex-wrap items-end gap-2.5">
        <label className="min-w-0 flex-[1_1_320px]">
          <span className="mb-1.5 block text-[14px] text-orbit-text">What are you looking for? A topic, a sponsor, a kind of award, a month.</span>
          <input type="search" value={query} maxLength={QUERY_MAX} onChange={(e) => setQuery(e.target.value)} autoComplete="off" className={cn(field, "w-full")} />
        </label>
        <button type="submit" disabled={searching || !query.trim()} className={button}>
          {searching ? "Searching…" : "Search"}
        </button>
        {result ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResult(null);
              setKept(null);
            }}
            className={cn(quiet, "min-w-[44px]")}
          >
            Clear
          </button>
        ) : null}
      </form>
      <p className="mb-0 mt-2 text-[13.5px] text-orbit-muted">What you search for is not kept, and {office} does not see it.</p>

      {problem ? (
        <p role="alert" className="mb-0 mt-4 text-[15px] text-orbit-red">
          {problem}
        </p>
      ) : null}

      {result ? (
        <section aria-label="Results" className="mt-6">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <h2 role="status" className="m-0 font-orbit-serif text-[clamp(22px,2.6vw,30px)] font-[520] leading-tight tracking-[-0.02em] text-orbit-ink">
              {result.headline}
            </h2>
            {result.keep ? (
              <button
                type="button"
                disabled={pending || kept === result.keep}
                onClick={() => {
                  const words = result.keep!;
                  write(
                    () => addDirectionAction({ token, body: words, shared: false }),
                    () => {
                      setKept(words);
                      return { message: `“${words}” added to Where I’m headed. Only you can see it.` };
                    },
                  );
                }}
                className={button}
              >
                {kept === result.keep ? "Kept under My research" : "Keep looking for this"}
              </button>
            ) : null}
          </div>
          {result.notes.map((n) => (
            <p key={n} className="mb-0 mt-1.5 text-[14px] text-orbit-text">
              {n}
            </p>
          ))}
          {result.rows.length ? (
            <p className="mb-0 mt-2 text-[13.5px] leading-normal text-orbit-muted">
              Saying you’re interested tells {office}, and nothing is committed. “Keep looking for this” adds these words to Where I’m headed, which only you can see.
            </p>
          ) : null}

          <ul className="m-0 mt-4 list-none border-t border-orbit-rule p-0">
            {result.rows.map((r) => {
              const done = said.has(r.id);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-orbit-rule py-4">
                  <div className="min-w-0 flex-[1_1_360px]">
                    <p className="m-0 text-[17px] font-semibold leading-snug text-orbit-ink">
                      <Marked title={r.title} marks={r.marks} />
                    </p>
                    <p className="mb-0 mt-1 text-[14px] text-orbit-text">
                      {r.facts}
                      {r.noticeUrl ? (
                        <>
                          {" · "}
                          <a href={r.noticeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
                            View notice<span className="sr-only"> (opens the sponsor’s page in a new tab)</span>
                          </a>
                        </>
                      ) : null}
                    </p>
                    <p className={cn("mb-0 mt-1 text-[14px]", r.relation === "none" && !done ? "text-orbit-muted" : "text-orbit-mint")}>{done ? `You said you are interested. ${office} was told.` : r.relationLine}</p>
                  </div>
                  {r.canAsk && !done ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        write(
                          () => interestedAction({ token, opportunityId: r.id }),
                          () => {
                            setSaid((s) => new Set(s).add(r.id));
                            return { message: `${office} was told you are interested. Nothing is committed.` };
                          },
                        )
                      }
                      className={button}
                    >
                      I’m interested<span className="sr-only">: {r.title}</span>
                    </button>
                  ) : r.onPage || done ? (
                    <Link href={done ? investigatorPath(token, "pursuits") : `${investigatorPath(token)}?o=${r.id}`} prefetch={false} className={quiet}>
                      {done ? "See it under Pursuits" : "Open it"}
                      <span className="sr-only">: {r.title}</span>
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {result.more ? <p className="mb-0 mt-3 text-[14px] text-orbit-text">{result.more.toLocaleString("en-US")} more match. Add a word to narrow it.</p> : null}
        </section>
      ) : null}
    </div>
  );
}
