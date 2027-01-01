"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { watchOpportunityAction } from "@/app/actions/orbit-opportunity-actions";
import { CampusBlock } from "@/components/orbit/opportunity/campus-block";
import { CallPanel, ChecksSection, DetailsSection, FitPanel, panel, ProsperaMark, SharePanel, VoiceKey } from "@/components/orbit/opportunity/decision-view";
import { DatesSection, FactStrip, WantsSection } from "@/components/orbit/opportunity/notice-view";
import { EvidencePanel } from "@/components/orbit/opportunity/evidence-panel";
import { button, fold, foldSummary, labelled, overline, primary, quiet, STATUS_LOOK, td, th } from "@/components/orbit/opportunity/styles";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { useMatchDecisions } from "@/components/orbit/opportunity/use-match-decisions";
import { TierMark } from "@/components/orbit/tier-mark";
import { WriteComposer } from "@/components/orbit/write/composer";
import type { OpportunityPage, PersonRow } from "@/lib/orbit/opportunity/model";
import { EVIDENCE_PARAM, ORBIT_LABELS, opportunityHref, personHref } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * One opportunity (spec §4), laid out as a decision: what it is and whether
 * it is worth pursuing, who it fits, what the funder wants, its dates, the
 * people in range, and the stored facts folded at the end. A block for its
 * kind sits under the facts. The parts are in `decision-view.tsx`.
 *
 * Nobody is chosen when the page opens. The ring and the six checks describe
 * what to look for until a person is picked, so the page does not steer
 * anyone toward one name.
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
 *
 * A row says how to take back what was last done to it, under its buttons:
 * "Undo shortlist" for someone shortlisted and not yet written to, and "Undo
 * contacted" for someone recorded as contacted outside Prospera. The same row
 * offers that record ("Contacted outside Prospera"), which opens the evidence
 * panel on its short form.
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

/** Open, forecast or closed: a word in its own color and shape, so the color is never the only thing that says it. */

export function OpportunityScreen({ page, listHref, initialEvidence, community = null }: Props) {
  const [evidenceId, setEvidenceIdOnly] = useState<string | null>(initialEvidence);
  // The evidence panel opened on its form for a contact made outside Prospera, from a row's link.
  const [asking, setAsking] = useState<"outside" | null>(null);
  const setEvidenceId = (id: string | null, ask: "outside" | null = null) => {
    setEvidenceIdOnly(id);
    setAsking(id ? ask : null);
  };
  const [writing, setWriting] = useState<string[] | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const toast = useOrbitToast();
  const [ticked, setTicked] = useState<string[]>([]);
  const { pending, write, back, shortlist, snooze, setAside, recordAnswer, recordOutside, undoOutside } = useMatchDecisions(page.id);
  const everyone = [...page.people.rows, ...page.put];
  const open = everyone.find((r) => r.id === evidenceId) ?? null;
  // Falls away by itself when the person leaves the list: set aside, or outside the community now shown.
  const chosen = page.people.rows.find((r) => r.id === chosenId) ?? null;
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

  const watch = () => write(() => watchOpportunityAction({ opportunityId: page.id, watching: !page.watched }), () => ({ message: page.watched ? "Stopped watching this opportunity." : "Watching this opportunity." }));

  /** A person's one main action, the same wherever it is offered. */
  const nextAction = (row: PersonRow) =>
    row.next?.kind === "shortlist" ? (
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
    ) : null;

  /** The ways back, and the record of a contact made elsewhere: quieter than the row's buttons, on a line of their own under them. */
  const lesser = "inline-flex min-h-[32px] items-center text-[13px] font-[580] text-orbit-muted underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45 max-[900px]:min-h-[44px]";
  const rowExtras = (row: PersonRow) => {
    const e = row.evidence;
    const unshortlist = e.decide.back === "Undo shortlist";
    if (!unshortlist && !e.undoOutside && !(e.recordOutside && row.state === "shortlisted")) return null;
    return (
      <span data-row-extras="" className="flex basis-full flex-wrap items-center gap-x-4">
        {unshortlist ? (
          <button type="button" className={lesser} disabled={pending} onClick={() => back(row)}>
            Undo shortlist<span className="sr-only"> of {row.name}</span>
          </button>
        ) : null}
        {e.recordOutside && row.state === "shortlisted" ? (
          <button type="button" className={lesser} onClick={() => setEvidenceId(row.id, "outside")}>
            Contacted outside Prospera<span className="sr-only">: record it for {row.name}</span>
          </button>
        ) : null}
        {e.undoOutside ? (
          <button type="button" className={lesser} disabled={pending} onClick={() => undoOutside(row)}>
            Undo contacted<span className="sr-only"> outside Prospera, for {row.name}</span>
          </button>
        ) : null}
      </span>
    );
  };

  const { people } = page;
  const closed = page.about.status.tone === "closed";
  const columns = 4 + (people.showFit ? 1 : 0) + (people.showStands ? 1 : 0) + (selectable.length ? 1 : 0);
  // The "Next" column holds a row's main action, "Read evidence" and "Checks" on one line: 328px with "Shortlist",
  // 376px with "Open in Outreach", the one main action that is longer. It takes that width only from the screen
  // width at which "Why" still keeps about 150px, which comes later when "Where it stands" is shown; below it the
  // three wrap, as they always have on a narrow screen.
  const longAction = people.rows.some((r) => r.next?.kind === "link");
  const nextWidth = people.showStands
    ? longAction
      ? "w-[272px] min-[1520px]:w-[376px]"
      : "w-[272px] min-[1400px]:w-[328px]"
    : longAction
      ? "w-[272px] min-[1180px]:w-[376px]"
      : "w-[272px] min-[1100px]:w-[328px]";

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-3.5 pb-5 pt-[clamp(18px,2.4vw,34px)]">
        <div className="flex flex-wrap items-center justify-between gap-x-6">
          <Link href={listHref} className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-[580] text-orbit-muted hover:text-orbit-ink">
            <span aria-hidden="true">←</span> {ORBIT_LABELS.opportunities}
          </Link>
          <div className="flex flex-wrap items-center gap-x-4">
            <button type="button" className={quiet} aria-pressed={page.watched} disabled={pending} onClick={watch}>
              {page.watched ? "Watching" : "Watch"}
            </button>
            <button type="button" className={quiet} aria-expanded={sharing} onClick={() => setSharing((x) => !x)}>
              Share
            </button>
            {page.links.notice ? (
              <a href={page.links.notice} target="_blank" rel="noreferrer" className={quiet}>
                Funder’s page<span aria-hidden="true"> ↗</span>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : null}
            {page.links.classic ? (
              <Link href={page.links.classic} className={quiet}>
                Open in classic Prospera
              </Link>
            ) : null}
          </div>
        </div>
        {sharing ? (
          <SharePanel
            title={page.title}
            note={page.brief.share}
            onClose={() => setSharing(false)}
            onCopied={(ok) => {
              toast(ok ? { message: "Note and link copied." } : { message: "The browser would not copy it. The note is selected, so you can copy it yourself.", tone: "error" });
              if (ok) setSharing(false);
            }}
          />
        ) : null}
        <div className={cn("grid items-stretch gap-x-12 gap-y-7", closed ? null : "min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(400px,34%)]")}>
          <div className="flex flex-col gap-[18px]">
            <p className={cn(overline, "flex flex-wrap items-center gap-x-3 gap-y-1.5 text-orbit-blue")}>
              <span data-status={page.about.status.tone} className={cn("inline-flex items-center rounded-full border px-2.5 py-[3px]", STATUS_LOOK[page.about.status.tone])}>
                {page.about.status.word}
              </span>
              <span>{page.eyebrow}</span>
            </p>
            <h1 className="text-balance font-orbit-serif text-[clamp(32px,3.45vw,50px)] font-[450] leading-[1.08] tracking-[-0.034em] text-orbit-ink">{page.title}</h1>
            {/* A notice nobody can apply to now says so in a sentence, above everything else about it. */}
            {page.about.status.note ? (
              <p role="note" className={cn("max-w-[900px] border-l-2 pl-4 text-[15px] text-orbit-ink", page.about.status.tone === "closed" ? "border-orbit-amber" : page.about.status.tone === "forecast" ? "border-orbit-violet" : "border-orbit-line")}>
                <b className="font-semibold">{page.about.status.word}.</b> {page.about.status.note}
              </p>
            ) : null}
            {page.lead ? <p className="max-w-[760px] text-orbit-lead text-orbit-text">{page.lead}</p> : null}
            <VoiceKey />
            {page.brief.call ? (
              <div className="mt-auto">
                <CallPanel call={page.brief.call} />
              </div>
            ) : null}
          </div>
          {closed ? null : <FitPanel page={page} chosen={chosen} onChoose={setChosenId} action={chosen ? nextAction(chosen) : null} onEvidence={setEvidenceId} />}
        </div>
        <FactStrip strip={page.brief.strip} />
      </header>

      {page.kindNotes.map((note) => (
        <p key={note} className="max-w-[900px] border-b border-orbit-rule py-4 text-orbit-text">
          {note}
        </p>
      ))}

      <CampusBlock opportunityId={page.id} campus={page.campus} />

      <WantsSection brief={page.brief} noticeUrl={page.links.notice} />
      {closed ? null : <ChecksSection page={page} chosen={chosen} onChoose={setChosenId} onEvidence={setEvidenceId} />}
      <DatesSection brief={page.brief} />

      <section aria-labelledby="orbit-people-heading" className="flex flex-col pt-12">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <h2 id="orbit-people-heading" className="scroll-mt-4 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
            {people.heading}
          </h2>
          {community && !closed ? (
            <Link href={opportunityHref(page.id)} className={button}>
              Find people in all communities
            </Link>
          ) : null}
        </div>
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

        {page.early ? (
          <div className={cn(panel, "mt-3")} data-early-looks>
            <p className="flex items-center gap-2 pb-3 text-[13.5px] text-orbit-muted">
              <ProsperaMark />
              Early look and why are Prospera’s reading
              <HelpMark about="What it was read against">The forecast’s summary, against each person’s record.</HelpMark>
            </p>
            <table role="table" aria-label="People an early look flags" className="w-full border-separate border-spacing-0 max-[900px]:block">
              <thead role="rowgroup" className="max-[900px]:hidden">
                <tr role="row">
                  <th role="columnheader" scope="col" className={cn(th, "w-[24%]")}>
                    Person
                  </th>
                  <th role="columnheader" scope="col" className={cn(th, "w-[19%]")}>
                    Early look
                  </th>
                  <th role="columnheader" scope="col" className={th}>
                    Why
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="max-[900px]:block">
                {page.early.rows.map((row) => (
                  <tr key={row.id} role="row" className="max-[900px]:flex max-[900px]:flex-col max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3.5">
                    <th role="rowheader" scope="row" className={cn(td, "text-left font-normal")}>
                      <Link href={personHref(row.id, community)} className="inline-flex min-h-[28px] items-center text-[15px] font-[620] text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
                        {row.name}
                      </Link>
                      {row.role ? <span className="block text-[13px] text-orbit-muted">{row.role}</span> : null}
                    </th>
                    <td role="cell" data-l="Early look" className={cn(td, labelled)}>
                      <span className={cn("font-semibold", row.strong ? "text-orbit-ink" : "text-orbit-text")}>{row.word}</span>
                    </td>
                    <td role="cell" className={cn(td, "text-orbit-text")}>
                      {row.why}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
              <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
                Tick people to write to them together.
                <HelpMark about="What happens when you do">Each gets their own message, and you see every one before it is sent.</HelpMark>
              </p>
            )}
          </div>
        ) : null}

        {people.rows.length ? (
          <div className={cn(panel, "mt-3")}>
          <p className="flex items-center gap-2 pb-3 text-[13.5px] text-orbit-muted">
            <ProsperaMark />
            Fit and why are Prospera’s reading
            <HelpMark about="What it was read against">Each person’s record, against what this notice asks for.</HelpMark>
          </p>
          <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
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
                <th role="columnheader" scope="col" className={cn(th, nextWidth)}>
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
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      {nextAction(row)}
                      <button type="button" className={button} onClick={() => setEvidenceId(row.id)}>
                        Read evidence<span className="sr-only"> for {row.name}</span>
                      </button>
                      <a href="#orbit-checks-heading" className={quiet} onClick={() => setChosenId(row.id)}>
                        Checks<span className="sr-only"> for {row.name}</span>
                      </a>
                      {rowExtras(row)}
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
          </div>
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
                      Read evidence<span className="sr-only"> for {row.name}</span>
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
              Considered and ruled out · {page.ruledOut.rows.length}
              {page.ruledOut.more ? "+" : ""}
            </summary>
            <p className="max-w-[860px] pb-3 text-[13px] text-orbit-muted">{page.ruledOut.note}</p>
            <ul className="flex flex-col pb-3">
              {page.ruledOut.rows.map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-orbit-rule py-2.5 text-[14px]">
                  <b className="flex-[0_1_220px] font-[620] text-orbit-ink">{r.name}</b>
                  <span className="flex flex-[1_1_320px] flex-col gap-1 text-orbit-text">
                    {r.considered ? (
                      <span>
                        <span className="text-orbit-muted">Considered because: </span>
                        {r.considered}
                      </span>
                    ) : null}
                    <span>
                      <span className="text-orbit-muted">Ruled out because: </span>
                      {r.reason}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {page.ruledOut.more ? <p className="pb-3 text-[13px] text-orbit-muted">More people were ruled out than are listed here.</p> : null}
          </details>
        ) : null}
      </div>

      <DetailsSection page={page} />

      <EvidencePanel row={open} title={page.title} noticeUrl={page.links.notice} reasons={page.reasons} pending={pending} onClose={() => setEvidenceId(null)} onShortlist={shortlist} onSnooze={snooze} onSetAside={setAside} onBack={back} onWrite={(row) => compose([row.id])} onRecordAnswer={recordAnswer} onRecordOutside={recordOutside} onUndoOutside={undoOutside} ask={asking} />
      <WriteComposer request={writing ? { opportunityId: page.id, people: writing } : null} onClose={() => setWriting(null)} />
    </div>
  );
}
