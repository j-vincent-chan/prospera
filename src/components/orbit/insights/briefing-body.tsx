"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { bringBackMatchAction, shortlistMatchAction } from "@/app/actions/orbit-match-actions";
import { chip } from "@/components/orbit/landscape/landscape-screen";
import { button, overline } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { TierMark } from "@/components/orbit/tier-mark";
import { GRADE_WORD, type BlindSpot, type BriefingView, type Dot, type Evidence, type Finding, type FitRow, type Grade, type GradeKind, type ReachLine, type SilentList } from "@/lib/orbit/insights/briefing";
import { NO_MESSAGE_SHOWN } from "@/lib/orbit/insights/rules";
import { cn } from "@/lib/utils/cn";

/**
 * The Briefing (Insights spec, sections 2 and 3): the findings, what each
 * rests on, and what the page cannot see. Every sentence and count comes from
 * `lib/orbit/insights/briefing.ts`; nothing is worked out here.
 *
 * One thing writes: "Shortlist" on a row, through the action a notice's page
 * uses. The person then leaves the list of people not asked, so the row that
 * was pressed is held here until the page is left, with its Undo.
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

      {view.findings.length ? (
        <ol className="mt-7 flex flex-col">
          {view.findings.map((f, i) => (
            <li key={f.key} className="border-t border-orbit-line py-7">
              <FindingRow finding={f} first={i === 0} shortlisting={shortlisting} />
            </li>
          ))}
        </ol>
      ) : null}

      {orphaned ? (
        <section aria-labelledby="just-shortlisted" className="border-t border-orbit-line py-7">
          <h2 id="just-shortlisted" className={subhead}>
            Shortlisted just now
          </h2>
          <FitRows rows={Array.from(held.values())} shortlisting={shortlisting} />
        </section>
      ) : null}

      <div className={view.findings.length || orphaned ? undefined : "mt-7"}>
        <BlindSpots spots={view.blind} />
      </div>
      {view.order ? <p className={cn(small, "max-w-[860px] border-t border-orbit-line pb-4 pt-5")}>{view.order}</p> : null}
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
        <select aria-label="Funder" value={filters.funder ?? ""} onChange={(e) => router.push(filters.funders.find((f) => f.value === e.target.value)?.href ?? filters.anyHref, { scroll: false })} className={cn(field, "max-[560px]:flex-1")}>
          <option value="">All funders</option>
          {filters.funders.map((f) => (
            <option key={f.value} value={f.value}>
              {f.value}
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

function FindingRow({ finding: f, first, shortlisting }: { finding: Finding; first: boolean; shortlisting: Shortlisting }) {
  const [open, setOpen] = useState(first);
  const id = useId();
  return (
    <article aria-labelledby={`${id}-h`} className="grid gap-x-7 gap-y-4 min-[901px]:grid-cols-[132px_minmax(0,1fr)] min-[1280px]:grid-cols-[150px_minmax(0,1fr)_240px]">
      <div className="flex flex-col gap-1.5">
        <p className={cn("font-orbit-serif text-[44px] leading-none", f.figure.amber ? "text-orbit-amber" : "text-orbit-ink")}>{f.figure.value}</p>
        <p className={cn(label, "max-w-[190px] text-orbit-muted")}>{f.figure.label}</p>
      </div>

      <div className="flex min-w-0 flex-col">
        <p className={cn(overline, "text-orbit-blue")}>{f.overline}</p>
        <h2 id={`${id}-h`} className={cn("max-w-[860px] text-balance pt-1.5 font-orbit-serif font-[450] text-orbit-ink", first ? "text-[clamp(27px,2.6vw,37px)] leading-[1.14] tracking-[-0.028em]" : "text-orbit-h2")}>
          {f.headline}
        </h2>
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
          {open ? <EvidenceView evidence={f.evidence} grades={f.grades} notes={f.notes} shortlisting={shortlisting} /> : null}
        </div>
      </div>

      {f.move ? (
        <div className="min-[901px]:col-start-2 min-[1280px]:col-start-3">
          <Link href={f.move.href} className={cn(button, "w-full min-[901px]:w-auto min-[1280px]:w-full")}>
            {f.move.label}
          </Link>
        </div>
      ) : null}
    </article>
  );
}

function EvidenceView({ evidence: e, grades, notes, shortlisting }: { evidence: Evidence; grades: Grade[]; notes: string[]; shortlisting: Shortlisting }) {
  return (
    <div className="flex flex-col gap-7 pt-5">
      {e.kind === "unasked" ? (
        <>
          <Reach lines={e.reach} />
          <section>
            <h3 className={subhead}>{e.heading}</h3>
            <FitRows rows={withHeld(e.rows, shortlisting.held)} shortlisting={shortlisting} />
          </section>
        </>
      ) : (
        <AskingEvidence evidence={e} />
      )}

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
          {([[{ message: true, fit: false }, "A message on record"], [{ message: false, fit: false }, "None on record"], [{ message: false, fit: true }, "Ringed: holds a close fit nobody has asked about"]] as Array<[Dot, string]>).map(([d, words]) => (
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

function FitRows({ rows, shortlisting: s }: { rows: FitRow[]; shortlisting: Shortlisting }) {
  return (
    <ul className="mt-2 border-t border-orbit-line">
      {rows.map((r) => {
        const done = s.held.has(r.key);
        return (
          <li key={r.key} className="grid gap-x-6 gap-y-1 border-b border-orbit-rule py-2 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <PersonName href={r.href}>{r.name}</PersonName>
              <p className={small}>{r.role}</p>
              <p className="text-[14.5px] leading-[1.5] text-orbit-text">
                <Link href={r.noticeHref} className="-mb-2.5 -mt-1 inline-flex min-h-[44px] items-center text-orbit-text underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
                  {r.title}
                </Link>
                <span className="block text-[13.5px] text-orbit-muted">{r.facts}</span>
              </p>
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
                <button type="button" disabled={s.pending} onClick={() => s.add(r)} aria-label={`Shortlist ${r.name} for ${r.title}`} className={action}>
                  Shortlist
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Where the asking goes
// ---------------------------------------------------------------------------

function AskingEvidence({ evidence: e }: { evidence: Extract<Evidence, { kind: "asking" }> }) {
  return (
    <>
      {e.people.length ? (
        <section>
          <h3 className={subhead}>{e.heading}</h3>
          <ul className="mt-2 border-t border-orbit-line">
            {e.people.map((p) => (
              <li key={p.id} className="grid items-center gap-x-6 gap-y-1 border-b border-orbit-rule py-2 min-[721px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px]">
                <div className="min-w-0">
                  <PersonName href={p.href}>{p.name}</PersonName>
                  <p className={small}>{p.role}</p>
                </div>
                <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-orbit-text">
                  <span aria-hidden="true" className="flex flex-wrap gap-[3px]">
                    {Array.from({ length: p.asks }, (_, i) => (
                      <span key={i} className="h-3.5 w-[7px] bg-orbit-blue" />
                    ))}
                  </span>
                  {p.count}
                </p>
                <p className={cn(label, "text-orbit-muted min-[721px]:text-right")}>{p.stands}</p>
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
              <li key={p.id} className="grid gap-x-6 gap-y-1 border-b border-orbit-rule py-2 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <PersonName href={p.href}>{p.name}</PersonName>
                  <p className={small}>{p.role}</p>
                  <p className="pt-0.5 text-[14px] text-orbit-text">{p.line}</p>
                </div>
                <p className={cn(label, "text-orbit-muted min-[721px]:pt-3.5 min-[721px]:text-right")}>{p.last}</p>
              </li>
            ))}
          </ul>
          {e.also.more ? <p className={cn(small, "pt-2.5")}>{e.also.more}</p> : null}
        </section>
      ) : null}
      {e.silent ? <Silent list={e.silent} /> : null}
    </>
  );
}

function Silent({ list }: { list: SilentList }) {
  const [shown, setShown] = useState(NO_MESSAGE_SHOWN);
  const rows = list.rows.slice(0, shown);
  const more = list.rows.length - rows.length;
  return (
    <section>
      <h3 className={subhead}>No message on record</h3>
      <p className="pt-1 text-[14px] text-orbit-text">{list.heading}</p>
      <ul className="mt-2 grid gap-x-8 border-t border-orbit-line min-[1024px]:grid-cols-2">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-orbit-rule py-1">
            <PersonName href={p.href}>{p.name}</PersonName>
            <span className={small}>{p.open}</span>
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
