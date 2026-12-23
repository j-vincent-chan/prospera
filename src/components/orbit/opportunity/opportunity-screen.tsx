"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { bringBackMatchAction, setAsideMatchAction, shortlistMatchAction, snoozeMatchAction } from "@/app/actions/orbit-match-actions";
import { watchOpportunityAction } from "@/app/actions/orbit-opportunity-actions";
import { recordAnswerAction } from "@/app/actions/orbit-write-actions";
import { ANSWER_WORD, type AnswerKind } from "@/components/orbit/opportunity/answers";
import { CampusBlock } from "@/components/orbit/opportunity/campus-block";
import { EvidencePanel } from "@/components/orbit/opportunity/evidence-panel";
import { button, dayWord, fold, foldSummary, labelled, overline, primary, quiet, td, th } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { TierMark } from "@/components/orbit/tier-mark";
import { WriteComposer } from "@/components/orbit/write/composer";
import type { OpportunityPage, PersonRow, SetAsideReason } from "@/lib/orbit/opportunity/model";
import { EVIDENCE_PARAM, personHref } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

/**
 * One opportunity (spec §4): the notice's facts, a block for its kind, then
 * the people.
 *
 * The server builds the whole page (`buildOpportunityPage`), and this screen
 * draws it. After a write it asks the server for the page again, so what is
 * shown is always the stored record: the decision Discover reads, the
 * recipient Outreach reads, the campus record the team keeps.
 *
 * The evidence panel's person is kept in the address (`?evidence=`), so a
 * link to a match opens on its evidence.
 *
 * Writing opens the composer over the page: from a row (Write, Nudge, Reply),
 * from the evidence panel, or for the people ticked in the table. Nothing is
 * sent from the table itself.
 */
type Props = {
  page: OpportunityPage;
  /** The address of Orbit's list, with the chosen community kept. */
  listHref: string;
  /** The person whose evidence the address asks for. */
  initialEvidence: string | null;
  /** The chosen community's slug, kept in the link to a person's own page. */
  community?: string | null;
};

const chevron = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-none text-orbit-muted transition-transform group-open:rotate-90 motion-reduce:transition-none">
    <path d="m9 6 6 6-6 6" />
  </svg>
);

export function OpportunityScreen({ page, listHref, initialEvidence, community = null }: Props) {
  const [evidenceId, setEvidenceId] = useState<string | null>(initialEvidence);
  const [writing, setWriting] = useState<string[] | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const { pending, write } = useOrbitWrite();
  const everyone = [...page.people.rows, ...page.put];
  const open = everyone.find((r) => r.id === evidenceId) ?? null;
  // A tick holds only while the person can still be written to for the first time: after a send it falls away with the refreshed page.
  const selectable = page.people.rows.filter((r) => r.select);
  const selected = selectable.filter((r) => ticked.includes(r.id));
  // One panel at a time: the composer takes the place of the evidence.
  const compose = (ids: string[]) => {
    setEvidenceId(null);
    setWriting(ids);
  };

  // The address follows the panel, so the page can be reloaded or shared as it stands.
  useEffect(() => {
    const url = new URL(window.location.href);
    const current = url.searchParams.get(EVIDENCE_PARAM);
    const next = open?.id ?? null;
    if (current === next) return;
    if (next) url.searchParams.set(EVIDENCE_PARAM, next);
    else url.searchParams.delete(EVIDENCE_PARAM);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [open?.id]);

  const pair = (row: PersonRow) => ({ opportunityId: page.id, investigatorId: row.id });
  const back = (row: PersonRow) => write(() => bringBackMatchAction(pair(row)), () => ({ message: `${row.name} is back under New.` }));
  const shortlist = (row: PersonRow) => write(() => shortlistMatchAction({ ...pair(row), label: row.label }), () => ({ message: `Shortlisted ${row.name}. Nothing has been sent.`, undo: () => back(row) }));
  const snooze = (row: PersonRow) =>
    write(
      () => snoozeMatchAction({ ...pair(row), label: row.label }),
      (r) => ({ message: r.resurfaceOn ? `Snoozed ${row.name}. It comes back ${dayWord(r.resurfaceOn)}.` : `Snoozed ${row.name}, until someone brings it back.`, undo: () => back(row) }),
    );
  const setAside = (row: PersonRow, reason: SetAsideReason) => write(() => setAsideMatchAction({ ...pair(row), reason: reason.id, label: row.label }), () => ({ message: `Set aside ${row.name}: ${reason.label.toLowerCase()}.`, undo: () => back(row) }));
  const recordAnswer = (row: PersonRow, answer: AnswerKind, note: string) => write(() => recordAnswerAction({ ...pair(row), answer, note: note.trim() || null }), () => ({ message: `Recorded for ${row.name}: ${ANSWER_WORD[answer].toLowerCase()}.` }));
  const watch = () => write(() => watchOpportunityAction({ opportunityId: page.id, watching: !page.watched }), () => ({ message: page.watched ? "Stopped watching this opportunity." : "Watching this opportunity." }));

  const { people } = page;
  const columns = 4 + (people.showFit ? 1 : 0) + (people.showStands ? 1 : 0) + (selectable.length ? 1 : 0);

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-3.5 pb-5 pt-[clamp(18px,2.4vw,34px)]">
        <p>
          <Link href={listHref} className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-[580] text-orbit-muted hover:text-orbit-ink">
            <span aria-hidden="true">←</span> Opportunities
          </Link>
        </p>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <p className={cn(overline, "min-w-0 flex-[1_1_320px] pt-3 text-orbit-blue")}>{page.eyebrow}</p>
          <button type="button" className={button} aria-pressed={page.watched} disabled={pending} onClick={watch}>
            {page.watched ? "Watching" : "Watch"}
          </button>
        </div>
        <h1 className="max-w-[1100px] text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.title}</h1>
        {page.lead ? <p className="max-w-[900px] text-orbit-lead text-orbit-text">{page.lead}</p> : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-orbit-text max-[900px]:flex-col max-[900px]:items-start">
          {page.facts.map((f, i) => (
            // The mark follows each fact, so a line that wraps never starts with one. On a phone each fact has its own line and needs none.
            <span key={f} className="inline-flex items-center gap-3">
              <span className={page.short && /working$/.test(f) ? "font-semibold text-orbit-amber" : undefined}>{f}</span>
              {i < page.facts.length - 1 ? (
                <span aria-hidden="true" className="text-orbit-muted max-[900px]:hidden">
                  ·
                </span>
              ) : null}
            </span>
          ))}
        </p>
        {page.rule ? <p className="max-w-[900px] text-[14px] text-orbit-muted">{page.rule}</p> : null}
        {page.links.notice || page.links.classic ? (
          <p className="flex flex-wrap items-center gap-x-5">
            {page.links.notice ? (
              <a href={page.links.notice} target="_blank" rel="noreferrer" className={quiet}>
                View notice<span className="sr-only"> (opens the funder’s page)</span>
              </a>
            ) : null}
            {page.links.classic ? (
              <Link href={page.links.classic} className={quiet}>
                Open in classic Prospera
              </Link>
            ) : null}
          </p>
        ) : null}
      </header>

      {page.kindNotes.map((note) => (
        <p key={note} className="max-w-[900px] border-t border-orbit-rule py-4 text-orbit-text">
          {note}
        </p>
      ))}

      <CampusBlock opportunityId={page.id} campus={page.campus} />

      <section aria-labelledby="orbit-people-heading" className="flex flex-col border-t border-orbit-rule pt-[22px]">
        <h2 id="orbit-people-heading" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          {people.heading}
        </h2>
        {people.note ? <p className="mt-1.5 max-w-[860px] text-[14px] text-orbit-text">{people.note}</p> : null}
        {people.same ? (
          <p className="mt-1.5 text-[14px] text-orbit-text">
            <b className="font-semibold text-orbit-ink">The same for all.</b> {people.same}
          </p>
        ) : null}

        {page.askedThemselves.length ? (
          <ul className="mt-3 flex flex-col gap-1.5">
            {page.askedThemselves.map((a) => (
              <li key={a.id} className="border-l-2 border-orbit-mint pl-3 text-[14px] text-orbit-ink">
                {a.line}
                {a.note ? <span className="block text-orbit-text">Their note: “{a.note}”</span> : null}
              </li>
            ))}
          </ul>
        ) : null}

        {selectable.length ? (
          <div
            className={cn(
              "mt-3 flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-2",
              // Once someone is ticked the button stays in view, so a long list or a phone does not hide it.
              selected.length ? "sticky top-0 z-20 border-b border-orbit-rule bg-orbit-ground py-2" : null,
            )}
          >
            {selected.length ? (
              <>
                <button type="button" className={primary} onClick={() => compose(selected.map((r) => r.id))}>
                  {selected.length === 1 ? `Write to ${selected[0]!.name}` : `Write to ${selected.length} people`}
                </button>
                <button type="button" className={quiet} onClick={() => setTicked([])}>
                  Clear
                </button>
              </>
            ) : (
              <p className="text-[13px] text-orbit-muted">Tick people to write to them together. Each gets their own message, and you see every one before it is sent.</p>
            )}
          </div>
        ) : null}

        {people.rows.length ? (
          <table role="table" className="mt-4 w-full border-separate border-spacing-0 max-[900px]:block">
            <thead role="rowgroup" className="max-[900px]:hidden">
              <tr role="row">
                {selectable.length ? (
                  <th role="columnheader" scope="col" className={cn(th, "w-[44px]")}>
                    <span className="sr-only">Include in a message</span>
                  </th>
                ) : null}
                <th role="columnheader" scope="col" className={cn(th, "w-[19%]")}>
                  Person
                </th>
                {people.showFit ? (
                  <th role="columnheader" scope="col" className={cn(th, "w-[13%]")}>
                    Fit
                  </th>
                ) : null}
                <th role="columnheader" scope="col" className={th}>
                  Why
                </th>
                <th role="columnheader" scope="col" className={cn(th, "w-[9%]")}>
                  Last funded year
                </th>
                {people.showStands ? (
                  <th role="columnheader" scope="col" className={cn(th, "w-[15%]")}>
                    Where it stands
                  </th>
                ) : null}
                <th role="columnheader" scope="col" className={cn(th, "w-[190px]")}>
                  Next
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="max-[900px]:block">
              {people.rows.map((row) => (
                <tr key={row.id} role="row" className="max-[900px]:flex max-[900px]:flex-col max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3.5">
                  {selectable.length ? (
                    <td role="cell" className={cn(td, "max-[900px]:order-last", !row.select && "max-[900px]:hidden")}>
                      {row.select ? (
                        <label className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-orbit-text">
                          <input type="checkbox" checked={ticked.includes(row.id)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t.filter((x) => x !== row.id), row.id] : t.filter((x) => x !== row.id)))} className="size-[18px] flex-none accent-[rgb(var(--orbit-blue))]" />
                          <span className="min-[901px]:sr-only">Include {row.name} in a message</span>
                        </label>
                      ) : null}
                    </td>
                  ) : null}
                  <th role="rowheader" scope="row" className={cn(td, "text-left font-normal")}>
                    <Link href={personHref(row.id, community)} className="inline-flex min-h-[28px] items-center text-[15px] font-[620] text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
                      {row.name}
                    </Link>
                    {row.role ? <span className="block text-[13px] text-orbit-muted">{row.role}</span> : null}
                  </th>
                  {people.showFit ? (
                    <td role="cell" className={td}>
                      <TierMark tier={row.tier} />
                      {row.tierNote ? <span className="block text-[13px] text-orbit-amber">{row.tierNote}</span> : null}
                    </td>
                  ) : null}
                  <td role="cell" className={cn(td, "text-orbit-text")}>
                    {row.why}
                  </td>
                  <td role="cell" data-l="Last funded year" className={cn(td, labelled, "text-orbit-text")}>
                    {row.lastFunded}
                  </td>
                  {people.showStands ? (
                    <td role="cell" data-l="Where it stands" className={cn(td, labelled)}>
                      <span className="font-semibold text-orbit-ink">{row.stateWord}</span>
                      {row.stateNote ? <span className="block text-[13px] text-orbit-muted max-[900px]:inline max-[900px]:before:content-['_·_']">{row.stateNote}</span> : null}
                    </td>
                  ) : null}
                  <td role="cell" className={cn(td, "max-[900px]:pt-2")}>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      {row.next?.kind === "shortlist" ? (
                        <button type="button" className={primary} disabled={pending} onClick={() => shortlist(row)}>
                          Shortlist<span className="sr-only"> {row.name}</span>
                        </button>
                      ) : row.next?.kind === "write" ? (
                        <button type="button" className={row.next.primary ? primary : button} onClick={() => compose([row.id])}>
                          {row.next.label}
                          <span className="sr-only"> {row.next.mode === "nudge" ? "" : "to "}{row.name}</span>
                        </button>
                      ) : row.next?.kind === "link" ? (
                        <Link href={row.next.href} className={primary}>
                          {row.next.label}
                          <span className="sr-only"> for {row.name}</span>
                        </Link>
                      ) : null}
                      <button type="button" className={quiet} onClick={() => setEvidenceId(row.id)}>
                        Evidence<span className="sr-only"> for {row.name}</span>
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="max-[900px]:block">
              <tr className="max-[900px]:block">
                <td colSpan={columns} className="pt-3 text-[13px] text-orbit-muted max-[900px]:block">
                  Last funded year is the latest year in the award record on file. It does not say when funding ends.
                </td>
              </tr>
            </tfoot>
          </table>
        ) : null}
      </section>

      <div className="mt-6 flex flex-col border-b border-orbit-rule">
        {page.put.length ? (
          <details className={fold}>
            <summary className={foldSummary}>
              {chevron}
              Set aside or snoozed · {page.put.length}
            </summary>
            <ul className="flex flex-col pb-3">
              {page.put.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-orbit-rule py-2 text-[14px]">
                  <b className="flex-[0_1_220px] font-[620] text-orbit-ink">{row.name}</b>
                  <span className="flex-[1_1_240px] text-orbit-text">
                    {row.stateWord}
                    {row.stateNote ? <span className="text-orbit-muted"> · {row.stateNote}</span> : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3">
                    {row.evidence.decide.back ? (
                      <button type="button" className={button} disabled={pending} onClick={() => back(row)}>
                        Bring back<span className="sr-only"> {row.name}</span>
                      </button>
                    ) : null}
                    <button type="button" className={quiet} onClick={() => setEvidenceId(row.id)}>
                      Evidence<span className="sr-only"> for {row.name}</span>
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {page.ruledOut.rows.length ? (
          <details className={fold}>
            <summary className={foldSummary}>
              {chevron}
              Ruled out · {page.ruledOut.rows.length}
              {page.ruledOut.more ? "+" : ""}
            </summary>
            <ul className="flex flex-col pb-3">
              {page.ruledOut.rows.map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-orbit-rule py-2.5 text-[14px]">
                  <b className="flex-[0_1_220px] font-[620] text-orbit-ink">{r.name}</b>
                  <span className="flex-[1_1_320px] text-orbit-text">{r.reason}</span>
                </li>
              ))}
            </ul>
            {page.ruledOut.more ? <p className="pb-3 text-[13px] text-orbit-muted">More people were ruled out than are listed here.</p> : null}
          </details>
        ) : null}
      </div>

      <EvidencePanel row={open} title={page.title} noticeUrl={page.links.notice} reasons={page.reasons} pending={pending} onClose={() => setEvidenceId(null)} onShortlist={shortlist} onSnooze={snooze} onSetAside={setAside} onBack={back} onWrite={(row) => compose([row.id])} onRecordAnswer={recordAnswer} />
      <WriteComposer request={writing ? { opportunityId: page.id, people: writing } : null} onClose={() => setWriting(null)} />
    </div>
  );
}
