"use client";

import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { MAP_LOADING } from "@/components/orbit/connections/lazy";
import { quiet } from "@/components/orbit/opportunity/styles";
import { body, small as note } from "@/components/orbit/people/profile-parts";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import { CO_AUTHOR_CAUTION, togetherLine, type CoAuthorRow, type CoAuthorsView } from "@/lib/orbit/coauthors/model";
import { cn } from "@/lib/utils/cn";

/** What the list needs of one of the person's papers, to name it under a co-author. */
export type CoAuthorPaper = { pmid: string; year: number | null; title: string; journal: string | null };

// The map is drawn by the engine of the Connections maps, which the browser fetches only where a map is shown.
const MapView = lazy(() => import("@/components/orbit/investigator/me-coauthor-map").then((m) => ({ default: m.CoAuthorMapView })));

const STEP = 25;
/** How many of the papers shared with the co-author selected on the map are listed before "Show all". */
const FIRST_PAPERS = 8;
const pubmed = (pmid: string): string => `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`;
const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const times = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** "First or last author on 5 · you led 4". */
function parts(row: CoAuthorRow): string | null {
  return [row.theyLed ? `first or last author on ${row.theyLed.toLocaleString("en-US")}` : null, row.youLed ? `you led ${row.youLed.toLocaleString("en-US")}` : null].filter(Boolean).join(" · ") || null;
}

/** The papers written together, newest first. `first`: how many to list before a button shows the rest. */
function Shared({ row, byPmid, first }: { row: CoAuthorRow; byPmid: ReadonlyMap<string, CoAuthorPaper>; first?: number }) {
  const [all, setAll] = useState(false);
  const pmids = first && !all ? row.pmids.slice(0, first) : row.pmids;
  return (
    <>
      <ul className="flex flex-col gap-1.5">
        {pmids.map((pmid) => {
          const p = byPmid.get(pmid);
          return (
            <li key={pmid} className="flex gap-3 text-[14px] leading-[1.5]">
              <span className="w-[4ch] flex-none font-orbit-mono text-[13px] text-orbit-muted">{p?.year ?? ""}</span>
              <span>
                <a href={pubmed(pmid)} target="_blank" rel="noreferrer" className="text-orbit-ink hover:underline hover:underline-offset-4">
                  {p?.title ?? `PubMed ${pmid}`}
                </a>
                {p?.journal ? <span className="text-orbit-muted"> · {p.journal}</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
      {pmids.length < row.pmids.length ? (
        <button type="button" data-shared-all="" onClick={() => setAll(true)} className={cn(quiet, "self-start")}>
          Show all {row.pmids.length.toLocaleString("en-US")} papers
        </button>
      ) : row.pmidsMore ? (
        <p className={note}>And {times(row.pmidsMore, "older paper")}.</p>
      ) : null}
    </>
  );
}

/** What stands where the map will be while the browser fetches the code that draws it. */
function Waiting() {
  return (
    <p role="status" data-map="loading" className={body}>
      {MAP_LOADING}
    </p>
  );
}

/**
 * Everyone the person has written with, counted from the author lists of
 * their own papers: people outside the communities Prospera holds too.
 * The ones written with most are drawn as the Connections map is drawn
 * ("Within Prospera"), with the same people as a list beside it, and
 * everyone is in the list under it. No name here opens anyone's page.
 */
export function OwnCoAuthors({ view, papers, fingerprint = null }: { view: CoAuthorsView; papers: readonly CoAuthorPaper[]; /** The person's own research themes: the drawing at the centre of the map, and its colours. */ fingerprint?: FingerprintPerson | null }) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(STEP);
  const [open, setOpen] = useState<string | null>(null);
  /** The co-author selected on the map. */
  const [picked, setPicked] = useState<string | null>(null);
  // A map is drawn in the browser and never on the server.
  const [browser, setBrowser] = useState(false);
  useEffect(() => setBrowser(true), []);
  const byKey = useMemo(() => new Map(view.rows.map((r) => [r.key, r])), [view.rows]);
  const byPmid = useMemo(() => new Map(papers.map((p) => [p.pmid, p])), [papers]);
  const q = fold(query.trim());
  const rows = useMemo(() => (q ? view.rows.filter((r) => fold(r.name).includes(q) || fold(r.printed).includes(q)) : view.rows), [view.rows, q]);

  const chosen = picked ? (byKey.get(picked) ?? null) : null;
  const chosenNode = picked ? (view.map?.nodes.find((n) => n.key === picked) ?? null) : null;

  if (view.state !== "ready")
    return (
      <p data-coauthors={view.state} className={cn(body, "max-w-[76ch]")}>
        {view.line}
      </p>
    );
  return (
    <div data-coauthors="ready" className="flex flex-col gap-5">
      <div className="flex max-w-[80ch] flex-col gap-2">
        <p className={body}>{view.line}</p>
        {view.notes.map((n) => (
          <p key={n} className={note}>
            {n}
          </p>
        ))}
        <p className={note}>{CO_AUTHOR_CAUTION}</p>
      </div>
      {view.map ? (
        <section aria-labelledby="coauthor-map-head" className="flex flex-col gap-3">
          <h3 id="coauthor-map-head" className="text-[17px] font-semibold text-orbit-ink">
            The people you write with most
          </h3>
          {browser ? (
            <Suspense fallback={<Waiting />}>
              <MapView map={view.map} fingerprint={fingerprint} why={(key) => (byKey.get(key) ? togetherLine(byKey.get(key)!, view.since) : "")} picked={chosen && chosenNode ? picked : null} onPick={setPicked}>
                {chosen && chosenNode ? (
                  <div data-map-picked={chosen.key} className="flex flex-col gap-3">
                    <p>
                      <button type="button" data-focus="" onClick={() => setPicked(null)} className={quiet}>
                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                          <path d="M10 3 5 8l5 5" />
                        </svg>
                        Everyone on the map
                      </button>
                    </p>
                    <h4 className="font-orbit-serif text-[21px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink">You and {chosen.name}</h4>
                    <p className={body}>{togetherLine(chosen, view.since)}</p>
                    {parts(chosen) ? <p className={note}>{parts(chosen)!.charAt(0).toUpperCase() + parts(chosen)!.slice(1)}.</p> : null}
                    {chosenNode.with.length ? (
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[14px] text-orbit-text">
                        <span>Often on the same papers of yours:</span>
                        {chosenNode.with.map((w) => (
                          <button key={w.key} type="button" data-map-with={w.key} onClick={() => setPicked(w.key)} className="inline-flex min-h-[32px] items-center rounded-full border border-orbit-line px-2.5 text-[13.5px] text-orbit-ink hover:border-white/40 max-[900px]:min-h-[44px]">
                            {w.name} <span className="pl-1.5 font-orbit-mono text-[12px] text-orbit-muted">{w.papers}</span>
                          </button>
                        ))}
                      </p>
                    ) : null}
                    <h5 className="pt-1 text-[16px] font-semibold leading-[1.35] text-orbit-ink">Papers together</h5>
                    <Shared key={chosen.key} row={chosen} byPmid={byPmid} first={FIRST_PAPERS} />
                  </div>
                ) : null}
              </MapView>
            </Suspense>
          ) : (
            <Waiting />
          )}
        </section>
      ) : null}
      {view.rows.length ? (
        <>
          {view.map ? <h3 className="pt-3 text-[17px] font-semibold text-orbit-ink">Everyone you have written with</h3> : null}
          <label className="flex max-w-[360px] flex-col gap-1.5">
            <span className={note}>Find a name</span>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(STEP);
              }}
              autoComplete="off"
              className="min-h-[44px] border border-orbit-line bg-orbit-raised px-3 text-[15px] text-orbit-ink placeholder:text-orbit-muted focus:border-orbit-blue focus:outline-none"
            />
          </label>
          <p role="status" className={note}>
            {q ? `${times(rows.length, "name")} found.` : view.more ? `The ${view.rows.length.toLocaleString("en-US")} you have written with most. ${times(view.more, "more name")} not listed.` : "Most papers together first."}
          </p>
          <ol className="flex flex-col">
            {rows.slice(0, shown).map((row) => {
              const isOpen = open === row.key;
              const detail = parts(row);
              return (
                <li key={row.key} data-coauthor={row.key} className={cn("border-t border-orbit-rule", isOpen ? "bg-orbit-raised" : null)}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : row.key)} className="flex min-h-[52px] w-full flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-2 py-2.5 text-left hover:bg-orbit-raised">
                    <span className="text-[16px] font-semibold text-orbit-ink">{row.name}</span>
                    <span className={note}>{togetherLine(row, view.since)}</span>
                  </button>
                  {isOpen ? (
                    <div className="flex flex-col gap-2 px-2 pb-4">
                      {detail ? <p className={note}>{detail.charAt(0).toUpperCase() + detail.slice(1)}.</p> : null}
                      <Shared row={row} byPmid={byPmid} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {rows.length > shown ? (
            <button type="button" onClick={() => setShown(shown + STEP)} className="inline-flex min-h-[44px] items-center self-start border border-orbit-line px-4 text-[14px] font-semibold text-orbit-ink hover:border-white/40">
              Show {Math.min(STEP, rows.length - shown)} more
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
