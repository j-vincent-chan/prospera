"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import { loadAheadReadingsAction, recordInsightsSeenAction } from "@/app/actions/orbit-insights-actions";
import { bringBackMatchAction, shortlistMatchAction } from "@/app/actions/orbit-match-actions";
import { FieldLists } from "@/components/orbit/insights/field-lists";
import { AsideList, AsideRow, Back, Settleable, SettledWord, useSettling, type Settling } from "@/components/orbit/insights/settle-controls";
import { chip } from "@/components/orbit/landscape/landscape-screen";
import { button, overline } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { TierMark } from "@/components/orbit/tier-mark";
import { GRADE_WORD, type BlindSpot, type BriefingView, type Dot, type Evidence, type Finding, type FitRow, type Grade, type GradeKind, type ReachLine, type RenewRow, type SilentList } from "@/lib/orbit/insights/briefing";
import { NO_MESSAGE_SHOWN, PAST_RENEWAL_SHOWN, ROWS_SHOWN } from "@/lib/orbit/insights/rules";
import type { AsideLine } from "@/lib/orbit/insights/settle";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The Briefing (Insights spec, sections 2 and 3): the findings, what each
 * rests on, and what the page cannot see. Every sentence and count comes from
 * `lib/orbit/insights/briefing.ts`; nothing is worked out here.
 *
 * Three things write. "Shortlist" on a row goes through the action a notice's
 * page uses. The person then leaves the list of people not asked, so the row
 * that was pressed is held here until the page is left, with its Undo. "Not a
 * gap" keeps the team's answer (`settle-controls.tsx`). And once the page is
 * on screen, what it showed is noted for this viewer's next visit.
 */
const name = "-mb-2 inline-flex min-h-[44px] items-center text-[16px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4";
/** A quiet action flush with the text around it. `quiet` carries its own padding, and `cn` settles nothing between two. */
export const action = "inline-flex min-h-[44px] items-center text-[14px] font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45";
export const small = "text-[13px] text-orbit-muted";
export const label = "font-orbit-mono text-orbit-label font-medium uppercase";
export const subhead = "text-[15px] font-semibold text-orbit-ink";
export const field = "min-h-[44px] min-w-0 max-w-full cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[16px] font-medium text-orbit-ink";

type Shortlisting = { held: ReadonlyMap<string, FitRow>; pending: boolean; add: (row: FitRow) => void; undo: (row: FitRow) => void };

export function BriefingBody({ view }: { view: BriefingView }) {
  const settling = useSettling();
  const seen = view.seen ? JSON.stringify(view.seen) : null;
  useEffect(() => {
    // Nobody is told whether this went through: without it the next visit has nothing to call new.
    if (seen) void recordInsightsSeenAction(JSON.parse(seen)).catch(() => undefined);
  }, [seen]);
  const [held, setHeld] = useState<ReadonlyMap<string, FitRow>>(new Map());
  const { pending, write } = useOrbitWrite();
  const pair = (row: FitRow) => ({ opportunityId: row.opportunityId, investigatorId: row.personId });
  const undo = (row: FitRow) =>
    write(
      () => bringBackMatchAction(pair(row)),
      () => {
        setHeld((h) => new Map(Array.from(h).filter(([key]) => key !== row.key)));
        return { message: `${row.name} is back under New.` };
      },
    );
  // Every row here is a Close fit, so that is the label the decision keeps beside it, as on a notice's page.
  const add = (row: FitRow) =>
    write(
      () => shortlistMatchAction({ ...pair(row), label: "strong" }),
      () => {
        setHeld((h) => new Map(h).set(row.key, row));
        return { message: `Shortlisted ${row.name}. Nothing has been sent.`, undo: () => undo(row) };
      },
    );
  const shortlisting: Shortlisting = { held, pending, add, undo };
  // Shortlisting can take the finding under its threshold. The rows it was done from, and their Undo, stay.
  const orphaned = held.size > 0 && !view.findings.some((f) => f.evidence.kind === "unasked");

  return (
    <div className="flex flex-col">
      {view.lead || view.ahead || view.readFrom ? (
        <div className="flex max-w-[860px] flex-col gap-1.5 pt-5">
          {view.lead ? <p className="text-orbit-lead text-orbit-text">{view.lead}</p> : null}
          {view.ahead ? (
            <p className="text-[16px] leading-[1.5] text-orbit-text">
              <Link href={view.ahead.href} className="inline-block py-2.5 text-orbit-text underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
                {view.ahead.text}
              </Link>
            </p>
          ) : null}
          {view.readFrom ? <p className={small}>{view.readFrom}</p> : null}
        </div>
      ) : null}
      {view.unread.map((line) => (
        <p key={line} role="status" className="max-w-[860px] pt-3 text-[15px] text-orbit-amber">
          {line}
        </p>
      ))}

      <Filters view={view} />
      {view.note ? <p className="pt-3 text-[15px] text-orbit-text">{view.note}</p> : null}

      {view.findings.length || view.settled.length ? (
        <ol className="mt-7 flex flex-col">
          {[...view.findings, null].map((f, i) => (
            <Fragment key={f?.key ?? "end"}>
              {view.settled
                .filter((l) => l.at === i)
                .map((l) => (
                  <li key={l.id} className="grid items-baseline gap-x-7 border-t border-orbit-line py-3 min-[901px]:grid-cols-[132px_minmax(0,1fr)] min-[1280px]:grid-cols-[150px_minmax(0,1fr)]">
                    <SettledWord className="pt-2" />
                    <AsideRow line={l} settling={settling} />
                  </li>
                ))}
              {f ? (
                <li className="border-t border-orbit-line py-7">
                  <FindingRow finding={f} first={i === 0} shortlisting={shortlisting} settling={settling} />
                </li>
              ) : null}
            </Fragment>
          ))}
        </ol>
      ) : null}

      {view.loose.length ? (
        <section aria-label="Set aside" className={cn("border-t border-orbit-line py-5", !view.findings.length && !view.settled.length && "mt-7")}>
          <SettledWord />
          <AsideList lines={view.loose} settling={settling} />
        </section>
      ) : null}

      {orphaned ? (
        <section aria-labelledby="just-shortlisted" className="border-t border-orbit-line py-7">
          <h2 id="just-shortlisted" className={subhead}>
            Shortlisted just now
          </h2>
          <FitRows rows={Array.from(held.values())} shortlisting={shortlisting} settling={settling} />
        </section>
      ) : null}

      <div className={view.findings.length || view.settled.length || view.loose.length || orphaned ? undefined : "mt-7"}>
        <BlindSpots spots={view.blind} />
      </div>
      {view.order ? (
        <p className={cn(small, "flex items-center gap-2 border-t border-orbit-line pb-4 pt-5")}>
          How this is ordered
          <HelpMark about="How this is ordered">{view.order}</HelpMark>
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lenses and filters
// ---------------------------------------------------------------------------

function Filters({ view }: { view: BriefingView }) {
  const router = useRouter();
  const { filters } = view;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2.5">
      <nav aria-label="Kinds of finding" className="flex flex-wrap gap-2.5">
        {view.lenses.map((l) => (
          <Link key={l.word} href={l.href} scroll={false} aria-current={l.current ? "true" : undefined} className={cn(chip, l.current ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
            {l.word}
            {l.count == null ? null : <span className="font-orbit-mono text-[12px] text-orbit-muted"> {l.count}</span>}
          </Link>
        ))}
      </nav>
      {filters.funders.length ? (
        <select aria-label="Funder" value={filters.funder ?? ""} onChange={(e) => router.push(filters.funders.find((f) => f.value === e.target.value)?.href ?? filters.anyHref, { scroll: false })} className={cn(field, "max-[560px]:flex-1 min-[561px]:max-w-[190px]")}>
          <option value="">All funders</option>
          {filters.funders.map((f) => (
            <option key={f.value} value={f.value}>
              {f.value}
            </option>
          ))}
        </select>
      ) : null}
      {filters.fields.length ? (
        <select aria-label="Field" value={filters.field ?? ""} onChange={(e) => router.push(filters.fields.find((f) => f.value === e.target.value)?.href ?? filters.anyFieldHref, { scroll: false })} className={cn(field, "max-[560px]:w-full min-[561px]:max-w-[190px]")}>
          <option value="">All fields</option>
          {filters.fields.map((f) => (
            <option key={f.value} value={f.value}>
              {f.word}
            </option>
          ))}
        </select>
      ) : null}
      <select aria-label="Period" value={String(filters.months)} onChange={(e) => router.push(filters.periods.find((p) => String(p.months) === e.target.value)!.href, { scroll: false })} className={cn(field, "max-[560px]:flex-1")}>
        {filters.periods.map((p) => (
          <option key={p.months} value={p.months}>
            {p.word}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A finding
// ---------------------------------------------------------------------------

/** Filled, half filled, or empty with a dashed edge. The word beside it says the same. */
function GradeMark({ kind }: { kind: GradeKind }) {
  return (
    <span className={cn(label, "inline-flex flex-none items-center gap-[7px] whitespace-nowrap", kind === "record" ? "text-orbit-ink" : kind === "inferred" ? "text-orbit-blue" : "text-orbit-amber")}>
      <span aria-hidden="true" className={cn("relative size-[9px] flex-none overflow-hidden", kind === "record" ? "bg-orbit-ink" : kind === "inferred" ? "border border-orbit-blue" : "border border-dashed border-orbit-amber")}>
        {kind === "inferred" ? <span className="absolute inset-y-0 left-0 w-1/2 bg-orbit-blue" /> : null}
      </span>
      {GRADE_WORD[kind]}
    </span>
  );
}

function FindingRow({ finding: f, first, shortlisting, settling }: { finding: Finding; first: boolean; shortlisting: Shortlisting; settling: Settling }) {
  const [open, setOpen] = useState(first);
  const id = useId();
  return (
    <article aria-labelledby={`${id}-h`} className="grid gap-x-7 gap-y-4 min-[901px]:grid-cols-[132px_minmax(0,1fr)] min-[1280px]:grid-cols-[150px_minmax(0,1fr)_240px]">
      <div className="flex flex-col gap-1.5">
        <p className={cn("font-orbit-serif text-[44px] leading-none", f.figure.amber ? "text-orbit-amber" : "text-orbit-ink")}>{f.figure.value}</p>
        <p className={cn(label, "max-w-[190px] text-orbit-muted")}>{f.figure.label}</p>
      </div>

      <div className="flex min-w-0 flex-col">
        <p className={cn(overline, "text-orbit-blue")}>
          {f.overline}
          {f.novelty ? <span className="ml-3 text-orbit-mint">{f.novelty}</span> : null}
        </p>
        <h2 id={`${id}-h`} className={cn("max-w-[860px] text-balance pt-1.5 font-orbit-serif font-[450] text-orbit-ink", first ? "text-[clamp(27px,2.6vw,37px)] leading-[1.14] tracking-[-0.028em]" : "text-orbit-h2")}>
          {f.headline}
        </h2>
        {f.back ? (
          <div className="pt-2.5">
            <Back>{f.back}</Back>
          </div>
        ) : null}
        {f.notice ? (
          <p className="pt-2 text-[14.5px] leading-[1.5] text-orbit-text">
            <Link href={f.notice.href} className="-mb-2.5 inline-flex min-h-[44px] items-center text-orbit-text underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
              {f.notice.title}
            </Link>
            <span className="block text-[13.5px] text-orbit-muted">{f.notice.facts}</span>
          </p>
        ) : null}
        {f.why.length ? <p className="max-w-[780px] pt-3 text-[16px] leading-[1.5] text-orbit-text">{f.why.join(" ")}</p> : null}
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 pt-3.5">
          {f.grades.map((g) => (
            <li key={g.text} className="flex flex-wrap items-baseline gap-x-2 text-[13.5px] text-orbit-text">
              <GradeMark kind={g.kind} /> {g.short}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-x-5 pt-2">
          <button type="button" aria-expanded={open} aria-controls={`${id}-e`} onClick={() => setOpen((o) => !o)} className={cn(action, "underline underline-offset-4")}>
            {open ? "Hide the evidence" : "How we know"}
          </button>
          <p className={small}>{f.because}</p>
        </div>
        <div id={`${id}-e`} hidden={!open}>
          {open ? <EvidenceView evidence={f.evidence} grades={f.grades} notes={f.notes} asides={f.asides} shortlisting={shortlisting} settling={settling} /> : null}
        </div>
      </div>

      {f.move || f.target ? (
        <Settleable target={f.target} settling={settling} about={f.headline}>
          {({ control, panel }) => (
            <div className="min-[901px]:col-start-2 min-[1280px]:col-start-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                {f.move ? (
                  <Link href={f.move.href} className={cn(button, "w-full min-[901px]:w-auto min-[1280px]:w-full")}>
                    {f.move.label}
                  </Link>
                ) : null}
                {f.also ? (
                  <Link href={f.also.href} className={cn(action, "underline underline-offset-4")}>
                    {f.also.label}
                  </Link>
                ) : null}
                {control}
              </div>
              {panel}
            </div>
          )}
        </Settleable>
      ) : null}
    </article>
  );
}

function EvidenceView({ evidence: e, grades, notes, asides, shortlisting, settling }: { evidence: Evidence; grades: Grade[]; notes: string[]; asides: AsideLine[]; shortlisting: Shortlisting; settling: Settling }) {
  return (
    <div className="flex flex-col gap-7 pt-5">
      {e.kind === "unasked" ? (
        <>
          <Reach lines={e.reach} />
          <section>
            <h3 className={subhead}>{e.heading}</h3>
            <FitRows rows={withHeld(e.rows, shortlisting.held)} shortlisting={shortlisting} settling={settling} />
          </section>
        </>
      ) : e.kind === "continuity" ? (
        <ContinuityEvidence evidence={e} settling={settling} />
      ) : e.kind === "team" ? (
        <TeamEvidence evidence={e} />
      ) : e.kind === "field" ? (
        <FieldLists detail={e.detail} first={ROWS_SHOWN} />
      ) : (
        <AskingEvidence evidence={e} settling={settling} />
      )}

      {asides.length ? (
        <section>
          <h3 className={subhead}>Set aside, and left out of the counts above</h3>
          <AsideList lines={asides} settling={settling} />
        </section>
      ) : null}

      <section className="border-t border-orbit-rule pt-4">
        <h3 className={cn(label, "text-orbit-muted")}>How we know, in full</h3>
        <dl className="flex flex-col gap-2 pt-2.5">
          {grades.map((g) => (
            <div key={g.text} className="grid gap-x-4 gap-y-0.5 text-[14px] leading-[1.5] min-[561px]:grid-cols-[136px_minmax(0,1fr)]">
              <dt className="pt-px">
                <GradeMark kind={g.kind} />
              </dt>
              <dd className="text-orbit-text">{g.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      {notes.length ? (
        <section className="border-t border-orbit-rule pt-4">
          <h3 className={cn(label, "text-orbit-muted")}>What this does not show</h3>
          {notes.map((n) => (
            <p key={n} className="pt-1.5 text-[14px] text-orbit-muted">
              {n}
            </p>
          ))}
        </section>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Unasked fits
// ---------------------------------------------------------------------------

/** The rows the server sent, and the ones shortlisted from here, in one order. */
function withHeld(rows: FitRow[], held: ReadonlyMap<string, FitRow>): FitRow[] {
  const sent = new Set(rows.map((r) => r.key));
  return [...rows, ...Array.from(held.values()).filter((r) => !sent.has(r.key))].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.title.localeCompare(b.title));
}

const DOT = "size-[9px] flex-none rounded-full";
/** Filled is a message on record. A ring of mint around the dot is one of these fits. */
const dotLook = (d: Dot) => cn(DOT, d.message ? "bg-orbit-blue" : d.fit ? "" : "border border-orbit-muted", d.fit && (d.message ? "ring-2 ring-orbit-mint" : "border-2 border-orbit-mint"));

function Reach({ lines }: { lines: ReachLine[] }) {
  if (!lines.length) return null;
  const drawn = lines.some((l) => l.dots);
  return (
    <section aria-label="Messages on record, by community" className="flex flex-col gap-3.5">
      {lines.map((l) => (
        <div key={l.slug} className="grid gap-x-6 gap-y-2 min-[721px]:grid-cols-[224px_minmax(0,1fr)]">
          <div>
            <p className={subhead}>{l.label}</p>
            <p className={small}>{l.line}</p>
            {l.holds ? <p className={small}>{l.holds}</p> : null}
          </div>
          {l.dots ? (
            <div aria-hidden="true" className="flex flex-wrap content-start gap-[6px] pt-1.5">
              {l.dots.map((d, i) => (
                <span key={i} className={dotLook(d)} />
              ))}
            </div>
          ) : null}
        </div>
      ))}
      {drawn ? (
        <p className={cn(small, "flex flex-wrap items-center gap-x-5 gap-y-1")}>
          <span>Each dot is an investigator.</span>
          {(
            [
              [{ message: true, fit: false }, "A message on record"],
              [{ message: false, fit: false }, "None on record"],
              [{ message: false, fit: true }, "Ringed: holds a close fit nobody has asked about"],
            ] as Array<[Dot, string]>
          ).map(([d, words]) => (
            <span key={words} className="inline-flex items-center gap-2">
              <span aria-hidden="true" className={dotLook(d)} />
              {words}
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

export function PersonName({ href, children }: { href: string | null; children: ReactNode }) {
  return href ? (
    <Link href={href} className={name}>
      {children}
    </Link>
  ) : (
    <span className="-mb-2 inline-flex min-h-[44px] items-center text-[16px] font-semibold text-orbit-ink">{children}</span>
  );
}

function FitRows({ rows, shortlisting: s, settling }: { rows: FitRow[]; shortlisting: Shortlisting; settling: Settling }) {
  return (
    <ul className="mt-2 border-t border-orbit-line">
      {rows.map((r) => {
        const done = s.held.has(r.key);
        return (
          <li key={r.key} className="border-b border-orbit-rule py-2">
            <Settleable target={done ? null : r.target} settling={settling} about={`${r.name} for ${r.title}`}>
              {({ control, panel }) => (
                <div className="grid gap-x-6 gap-y-1 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <PersonName href={r.href}>{r.name}</PersonName>
                    <p className={small}>{r.role}</p>
                    <p className="text-[14.5px] leading-[1.5] text-orbit-text">
                      <Link href={r.noticeHref} className="-mb-2.5 -mt-1 inline-flex min-h-[44px] items-center py-2.5 text-orbit-text underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
                        {r.title}
                      </Link>
                      <span className="block text-[13.5px] text-orbit-muted">{r.facts}</span>
                    </p>
                    <Back>{r.back}</Back>
                  </div>
                  <div className="flex flex-col gap-x-5 pb-1 min-[721px]:items-end min-[721px]:pt-2.5">
                    <TierMark tier="close_fit" edge className="relative after:absolute after:-inset-x-2 after:-inset-y-[13px] after:content-['']" />
                    <p className={cn(label, "pt-1.5", r.short ? "text-orbit-amber" : "text-orbit-muted")}>{r.left}</p>
                    {done ? (
                      <p className="flex flex-wrap items-center gap-x-3 text-[13.5px] text-orbit-mint min-[721px]:max-w-[260px] min-[721px]:justify-end min-[721px]:text-right">
                        <span role="status">Shortlisted. Queued in Outreach. Nothing has been sent.</span>
                        <button type="button" disabled={s.pending} onClick={() => s.undo(r)} aria-label={`Undo shortlisting ${r.name}`} className={action}>
                          Undo
                        </button>
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-x-5">
                        <button type="button" disabled={s.pending} onClick={() => s.add(r)} aria-label={`Shortlist ${r.name} for ${r.title}`} className={action}>
                          Shortlist
                        </button>
                        {control}
                      </div>
                    )}
                  </div>
                  {panel ? <div className="min-[721px]:col-span-2">{panel}</div> : null}
                </div>
              )}
            </Settleable>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Where the asking goes
// ---------------------------------------------------------------------------

function AskingEvidence({ evidence: e, settling }: { evidence: Extract<Evidence, { kind: "asking" }>; settling: Settling }) {
  return (
    <>
      {e.people.length ? (
        <section>
          <h3 className={subhead}>{e.heading}</h3>
          <ul className="mt-2 border-t border-orbit-line">
            {e.people.map((p) => (
              <li key={p.id} className="border-b border-orbit-rule py-2">
                <Settleable target={p.target} settling={settling} about={p.name}>
                  {({ control, panel }) => (
                    <div className="grid items-center gap-x-6 gap-y-1 min-[721px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px]">
                      <div className="min-w-0">
                        <PersonName href={p.href}>{p.name}</PersonName>
                        <p className={small}>{p.role}</p>
                        <Back>{p.back}</Back>
                      </div>
                      <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-orbit-text">
                        <span aria-hidden="true" className="flex flex-wrap gap-[3px]">
                          {Array.from({ length: p.asks }, (_, i) => (
                            <span key={i} className="h-3.5 w-[7px] bg-orbit-blue" />
                          ))}
                        </span>
                        {p.count}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 min-[721px]:flex-col min-[721px]:items-end">
                        <p className={cn(label, "text-orbit-muted min-[721px]:text-right")}>{p.stands}</p>
                        {control}
                      </div>
                      {panel ? <div className="min-[721px]:col-span-3">{panel}</div> : null}
                    </div>
                  )}
                </Settleable>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {e.also ? (
        <section>
          <h3 className={subhead}>In range for the same notices, not asked</h3>
          <ul className="mt-2 border-t border-orbit-line">
            {e.also.rows.map((p) => (
              <li key={p.id} className="border-b border-orbit-rule py-2">
                <Settleable target={p.target} settling={settling} about={p.name}>
                  {({ control, panel }) => (
                    <div className="grid gap-x-6 gap-y-1 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="min-w-0">
                        <PersonName href={p.href}>{p.name}</PersonName>
                        <p className={small}>{p.role}</p>
                        <p className="pt-0.5 text-[14px] text-orbit-text">{p.line}</p>
                        <Back>{p.back}</Back>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 min-[721px]:flex-col min-[721px]:items-end min-[721px]:pt-3.5">
                        <p className={cn(label, "text-orbit-muted min-[721px]:text-right")}>{p.last}</p>
                        {control}
                      </div>
                      {panel ? <div className="min-[721px]:col-span-2">{panel}</div> : null}
                    </div>
                  )}
                </Settleable>
              </li>
            ))}
          </ul>
          {e.also.more ? <p className={cn(small, "pt-2.5")}>{e.also.more}</p> : null}
        </section>
      ) : null}
      {e.silent ? <Silent list={e.silent} settling={settling} /> : null}
    </>
  );
}

function Silent({ list, settling }: { list: SilentList; settling: Settling }) {
  const [shown, setShown] = useState(NO_MESSAGE_SHOWN);
  const rows = list.rows.slice(0, shown);
  const more = list.rows.length - rows.length;
  return (
    <section>
      <h3 className={subhead}>No message on record</h3>
      <p className="pt-1 text-[14px] text-orbit-text">{list.heading}</p>
      <ul className="mt-2 grid gap-x-8 border-t border-orbit-line min-[1024px]:grid-cols-2">
        {rows.map((p) => (
          <li key={p.id} className="border-b border-orbit-rule py-1">
            <Settleable target={p.target} settling={settling} about={p.name}>
              {({ control, panel }) => (
                <>
                  <div className="flex flex-wrap items-center gap-x-4">
                    <span className="mr-auto">
                      <PersonName href={p.href}>{p.name}</PersonName>
                    </span>
                    <span className={small}>{p.open}</span>
                    {control}
                  </div>
                  <Back>{p.back}</Back>
                  {panel}
                </>
              )}
            </Settleable>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <button type="button" onClick={() => setShown((n) => n + NO_MESSAGE_SHOWN)} className={action}>
          Show more
        </button>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

/** The first sentence of each reading on file for a notice, asked for once when it is opened. Nothing on file, or a read that failed, shows nothing. */
export function useReadings(noticeId: string, personIds: readonly string[]): Record<string, string> {
  const [readings, setReadings] = useState<Record<string, string>>({});
  const people = personIds.join(",");
  useEffect(() => {
    if (!people) return;
    let live = true;
    loadAheadReadingsAction({ opportunityId: noticeId, people: people.split(",") }).then(
      (r) => live && r.ok && setReadings(r.readings),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [noticeId, people]);
  return readings;
}

type TeamLineView = NonNullable<Extract<Evidence, { kind: "team" }>["line"]>;
const LINK_LOOK = { papers: "stroke-orbit-blue", other: "stroke-orbit-gold", subjects: "stroke-orbit-muted" } as const;
/** How far each further neighbour lifts a line, and the room its words need above it. */
const [LIFT, WORDS] = [42, 24];

/** People on one line. A line between neighbours is straight, and one that passes someone is lifted over them. The sentences under it say all of it, so the drawing is hidden from a screen reader and on a narrow screen. */
function PeopleLine({ line }: { line: TeamLineView }) {
  const n = line.people.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const base = WORDS + LIFT * Math.max(0, ...line.links.map((l) => l.to - l.from - 1)) + 6;
  const top = (l: { from: number; to: number }) => base - LIFT * (l.to - l.from - 1);
  // Steep at both ends, so it clears the words on the lines it passes over.
  const steep = (l: { from: number; to: number }) => base - ((base - top(l)) * 4) / 3;
  const keys = (["papers", "other", "subjects"] as const).filter((k) => line.links.some((l) => l.kind === k));
  const dash = (k: keyof typeof LINK_LOOK) => (k === "subjects" ? "5 5" : undefined);
  return (
    <div aria-hidden="true" className="pt-3 max-[720px]:hidden" style={{ maxWidth: n * 210 }}>
      <div className="relative" style={{ height: base + 8 }}>
        <svg viewBox={`0 0 100 ${base + 8}`} preserveAspectRatio="none" className="absolute inset-0 size-full" fill="none">
          {line.links.map((l) => (
            <path key={`${l.from}-${l.to}`} data-link={l.kind} d={`M ${x(l.from)} ${base} C ${x(l.from)} ${steep(l)} ${x(l.to)} ${steep(l)} ${x(l.to)} ${base}`} vectorEffect="non-scaling-stroke" strokeWidth="2" strokeDasharray={dash(l.kind)} className={LINK_LOOK[l.kind]} />
          ))}
        </svg>
        {line.links.map((l) => (
          <span key={`${l.from}-${l.to}`} className="absolute -translate-x-1/2 -translate-y-full whitespace-nowrap pb-1 font-orbit-mono text-[12px] text-orbit-text" style={{ left: `${(x(l.from) + x(l.to)) / 2}%`, top: top(l) }}>
            {l.label}
          </span>
        ))}
        {line.people.map((p, i) => (
          <span key={p.id} className="absolute size-[15px] -translate-x-1/2 -translate-y-1/2 bg-orbit-ground p-[2px]" style={{ left: `${x(i)}%`, top: base }}>
            <span className={cn("block size-[11px]", p.tier === "close_fit" ? "rounded-full bg-orbit-mint" : "rotate-45 bg-orbit-amber")} />
          </span>
        ))}
      </div>
      <div className="grid pt-1.5 text-center" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {line.people.map((p) => (
          <div key={p.id} className="px-1.5">
            <p className="text-[14.5px] font-semibold leading-[1.3] text-orbit-ink">{p.name}</p>
            {p.place ? <p className="pt-0.5 text-[12.5px] leading-[1.35] text-orbit-muted">{p.place}</p> : null}
          </div>
        ))}
      </div>
      {keys.length ? (
        <p className={cn(small, "flex flex-wrap items-center gap-x-5 gap-y-1 pt-3")}>
          {keys.map((k) => (
            <span key={k} className="inline-flex items-center gap-2">
              <svg width="26" height="4" className={cn("flex-none", LINK_LOOK[k])}>
                <path d="M0 2H26" strokeWidth="2" strokeDasharray={dash(k)} />
              </svg>
              {k === "papers" ? "Papers together" : k === "other" ? "A shared project or trial, and no paper" : "Shared subjects, and no paper"}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function TeamEvidence({ evidence: e }: { evidence: Extract<Evidence, { kind: "team" }> }) {
  const readings = useReadings(e.noticeId, e.rows.map((r) => r.id));
  return (
    <>
      <section>
        <h3 className={subhead}>What is on record between them</h3>
        {e.line ? (
          <>
            <PeopleLine line={e.line} />
            <ul className="flex max-w-[780px] flex-col gap-1 pt-3 text-[14.5px] leading-[1.5] text-orbit-text">
              {e.line.says.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            {e.line.note ? <p className={cn(small, "pt-1.5")}>{e.line.note}</p> : null}
          </>
        ) : (
          <p className="pt-1 text-[14.5px] text-orbit-text">{e.unread}</p>
        )}
      </section>
      <section>
        <h3 className={subhead}>The assessments</h3>
        <ul className="mt-2 border-t border-orbit-line">
          {e.rows.map((p) => (
            <li key={p.id} className="grid gap-x-6 gap-y-1 border-b border-orbit-rule py-2 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <PersonName href={p.href}>{p.name}</PersonName>
                <p className={small}>{p.role}</p>
                {readings[p.id] ? <p className="max-w-[680px] pt-1 text-[14px] leading-[1.5] text-orbit-text">{readings[p.id]}</p> : null}
              </div>
              <div className="flex flex-col pb-1 min-[721px]:items-end min-[721px]:pt-2.5">
                <TierMark tier={p.tier} edge className="relative after:absolute after:-inset-x-2 after:-inset-y-[13px] after:content-['']" />
                <p className={cn(label, "pt-1.5 text-orbit-muted")}>Not asked</p>
              </div>
            </li>
          ))}
        </ul>
        {e.more ? <p className={cn(small, "pt-2.5")}>{e.more}</p> : null}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Continuity
// ---------------------------------------------------------------------------

const pct = (x: number): string => `${(x * 100).toFixed(3)}%`;

/** One bar for each person, on one axis. The bars and lines are hidden from a screen reader, which reads the end date and the sentence under the name. */
function ContinuityEvidence({ evidence: e, settling }: { evidence: Extract<Evidence, { kind: "continuity" }>; settling: Settling }) {
  const line = "absolute -inset-y-px w-px";
  return (
    <>
      <section>
        <h3 className={subhead}>{e.heading}</h3>
        <p className={cn(small, "flex flex-wrap items-center gap-x-5 gap-y-1 pt-1.5")}>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-3.5 w-px bg-orbit-ink" />
            {e.today}
          </span>
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-3.5 w-0 border-l border-dashed border-orbit-gold" />
            {e.mark.label}
          </span>
          {e.rows.some((r) => r.gold) ? (
            <span className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="h-[7px] w-[18px] bg-orbit-gold" />
              Ends within a year
            </span>
          ) : null}
        </p>
        <div aria-hidden="true" className="relative mt-2 h-6 max-[720px]:hidden min-[721px]:ml-[calc(40%+24px)] min-[721px]:mr-[146px]">
          {e.years.map((y) => (
            <span key={y.year} className={cn("absolute bottom-1 font-orbit-mono text-[11.5px] text-orbit-muted", y.x > 0.9 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: pct(y.x) }}>
              {y.year}
            </span>
          ))}
        </div>
        <ul className="border-t border-orbit-line">
          {e.rows.map((r) => (
            <RenewPerson key={r.id} row={r} settling={settling}>
              <div className="flex min-w-0 flex-col justify-center gap-1.5 self-stretch max-[720px]:pb-3 min-[721px]:flex-row min-[721px]:items-center min-[721px]:gap-3">
                <div aria-hidden="true" className="relative min-h-[26px] flex-1 min-[721px]:self-stretch">
                  {e.years.map((y) => (
                    <span key={y.year} className={cn(line, "bg-orbit-rule")} style={{ left: pct(y.x) }} />
                  ))}
                  <span className={cn("absolute left-0 top-1/2 h-[7px] -translate-y-1/2", r.gold ? "bg-orbit-gold" : "bg-orbit-blue/70")} style={{ width: pct(r.x) }} />
                  <span className={cn(line, "left-0 bg-orbit-ink")} />
                  <span className="absolute -inset-y-px w-0 border-l border-dashed border-orbit-gold" style={{ left: pct(e.mark.x) }} />
                </div>
                <p className={cn("flex-none text-[14px] min-[721px]:w-[134px]", r.gold ? "font-semibold text-orbit-gold" : "text-orbit-text")}>{r.label}</p>
              </div>
            </RenewPerson>
          ))}
        </ul>
      </section>
      <RenewList heading="Already past the last date without a gap" rows={e.past} settling={settling} />
      <RenewList heading="Ending too, with no standard renewal date" rows={e.undated} settling={settling} />
    </>
  );
}

function RenewList({ heading, rows, settling }: { heading: string; rows: RenewRow[]; settling: Settling }) {
  const [shown, setShown] = useState(PAST_RENEWAL_SHOWN);
  if (!rows.length) return null;
  return (
    <section>
      <h3 className={subhead}>{heading}</h3>
      <ul className="mt-2 border-t border-orbit-line">
        {rows.slice(0, shown).map((r) => (
          <RenewPerson key={r.id} row={r} settling={settling} />
        ))}
      </ul>
      {rows.length > shown ? (
        <button type="button" onClick={() => setShown((n) => n + PAST_RENEWAL_SHOWN)} className={action}>
          Show more
        </button>
      ) : null}
    </section>
  );
}

/** One person whose awards are ending, here and in Ahead. `children` is their bar, where there is one. */
export function RenewPerson({ row: r, settling, children }: { row: RenewRow; settling: Settling; children?: ReactNode }) {
  return (
    <li className="border-b border-orbit-rule">
      <Settleable target={r.target} settling={settling} about={`${r.name}, funding continuity`}>
        {({ control, panel }) => (
          <>
            <div className={cn("grid gap-x-6", children ? "min-[721px]:grid-cols-[40%_minmax(0,1fr)]" : "min-[721px]:grid-cols-[minmax(0,1fr)_auto]")}>
              <div className="min-w-0 py-2">
                <PersonName href={r.href}>{r.name}</PersonName>
                <p className={small}>{r.role}</p>
                <p className="pt-0.5 text-[14px] leading-[1.5] text-orbit-text">
                  {r.awards}
                  {!children && r.gap ? ` ${r.gap}` : null}
                </p>
                {r.fact ? <p className="text-[14px] leading-[1.5] text-orbit-text">{r.fact}</p> : null}
                <Back>{r.back}</Back>
                {children ? control : null}
              </div>
              {children ?? <div className="min-[721px]:pt-2">{control}</div>}
            </div>
            {panel ? <div className="max-w-[680px] pb-2">{panel}</div> : null}
          </>
        )}
      </Settleable>
    </li>
  );
}

// ---------------------------------------------------------------------------
// What this briefing cannot see
// ---------------------------------------------------------------------------

function BlindSpots({ spots }: { spots: BlindSpot[] }) {
  return (
    <section aria-labelledby="blind-spots" className="grid gap-x-7 gap-y-3 border-t border-orbit-line py-7 min-[901px]:grid-cols-[132px_minmax(0,1fr)] min-[1280px]:grid-cols-[150px_minmax(0,1fr)]">
      <p className={cn(overline, "pt-1.5 text-orbit-amber")}>Blind spots</p>
      <div className="min-w-0">
        <h2 id="blind-spots" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          What this briefing cannot see.
        </h2>
        <BlindSpotList spots={spots} />
      </div>
    </section>
  );
}

/** The lines themselves. Ahead shows the same list behind one line. */
export function BlindSpotList({ spots }: { spots: BlindSpot[] }) {
  return (
    <ul className="mt-4 border-t border-orbit-rule">
      {spots.map((s) => (
        <li key={s.key} className="grid items-baseline gap-x-5 gap-y-1 border-b border-orbit-rule py-3 min-[721px]:grid-cols-[64px_minmax(0,1fr)_auto]">
          <span className={cn("font-orbit-serif text-[27px] leading-none text-orbit-ink", !s.count && "max-[720px]:hidden")}>{s.count}</span>
          <div className="min-w-0">
            <p className="max-w-[760px] text-[15px] leading-[1.5] text-orbit-text">{s.text}</p>
            {s.list.length ? (
              <details className="group">
                <summary className={cn(action, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                  <span className="group-open:hidden">{s.list.length === 1 ? "Show it" : "Show them"}</span>
                  <span className="hidden group-open:inline">Hide</span>
                </summary>
                <ul>
                  {s.list.map((n) => (
                    <li key={n.id} className="flex flex-wrap items-center gap-x-4 border-t border-orbit-rule py-1">
                      <Link href={n.href} className="inline-flex min-h-[44px] items-center text-[14.5px] text-orbit-ink underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
                        {n.title}
                      </Link>
                      <span className={small}>{n.date}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
          {s.link ? (
            <Link href={s.link.href} className={action}>
              {s.link.label}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
