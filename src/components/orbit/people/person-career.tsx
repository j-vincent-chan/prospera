"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { button, quiet } from "@/components/orbit/opportunity/styles";
import { CareerDrawing, CareerList, type CareerWords } from "@/components/orbit/people/career-drawing";
import { PersonEvidence, type EvidenceOf } from "@/components/orbit/people/person-evidence";
import { RaiseEvidence, useRaiseDetails } from "@/components/orbit/people/person-raise";
import { body, cellLabel, columnHead, h2, partHead, small } from "@/components/orbit/people/profile-parts";
import { TierMark } from "@/components/orbit/tier-mark";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { litSentence, type CareerView } from "@/lib/orbit/people/career";
import type { DirectionCard, DirectionView } from "@/lib/orbit/people/direction";
import type { PapersView } from "@/lib/orbit/people/papers";
import { dateLine, type RaiseRow, type RaiseView } from "@/lib/orbit/people/raise";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

/**
 * The career line (profile spec, section 9): every dated paper, grant,
 * shared program and study of one person on one time axis, and "Read the
 * record against" a notice.
 *
 * The server decides what is drawn, where, and every word (`buildCareer`).
 * This screen draws it and does three things of its own: it shows the title
 * of the mark that is pointed at or focused, walks the marks with the arrow
 * keys (the drawing is one stop for the Tab key, not six hundred), and when a
 * notice is chosen dims everything its stored answer does not cite.
 *
 * The block under the drawing is a short summary of the stored answer. "Read
 * evidence" opens the whole of it in the panel the notice's own page uses,
 * and that is the only place here where anything is decided or written.
 */
export function PersonCareer({
  career,
  papers,
  raise,
  personId,
  personName,
  firstName,
  community,
  notice,
  onNotice,
  onCompare,
}: {
  career: CareerView;
  /** The papers of the Research section: a dash's title and the person's part in it are read from here. */
  papers: PapersView;
  raise: RaiseView;
  personId: string;
  personName: string;
  firstName: string;
  community: string | null;
  /** The notice the record is read against. Null: everything. */
  notice: string | null;
  onNotice: (id: string | null) => void;
  /** Opens Opportunities, where the notices stand side by side. */
  onCompare: () => void;
}) {
  const headingId = useId();
  const panelId = useId();
  const { details, ask } = useRaiseDetails(personId, firstName, community);
  const [reading, setReading] = useState<EvidenceOf | null>(null);

  const chosen = notice != null && career.offered.some((o) => o.opportunityId === notice) ? notice : null;
  const lit = useMemo(() => (chosen ? new Set(career.lit[chosen] ?? []) : null), [chosen, career.lit]);
  const row = useMemo<RaiseRow | null>(() => {
    if (!chosen) return null;
    for (const g of raise.groups) for (const r of g.rows) if (r.opportunityId === chosen) return r;
    return null;
  }, [chosen, raise.groups]);

  // The evidence for the chosen notice is asked for once each time a notice is chosen, as it is for an opened row under
  // Opportunities. A read that fails is said, and is not tried again until the notice is chosen again.
  const asking = useRef(ask);
  asking.current = ask;
  const rowId = row?.opportunityId ?? null;
  useEffect(() => {
    if (row) asking.current(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the notice, not on the row object or the changing reader
  }, [rowId]);

  const drawing = career.mode === "drawing" && career.axis != null;
  const words = useMemo<CareerWords>(() => ({ led: `${firstName} led it.`, cited: "Cited for the chosen notice.", gold: `A grant of ${firstName}’s own that ends within a year` }), [firstName]);

  return (
    <section aria-labelledby={headingId} data-career={career.mode} data-lit={chosen ?? undefined} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-1.5">
          <h2 id={headingId} className={h2}>
            {career.heading}
          </h2>
          <p className={cn(body, "max-w-[80ch]")}>{career.sentence}</p>
        </div>
        {drawing && career.offered.length ? (
          <label className="flex w-[min(100%,380px)] flex-none flex-col gap-1 text-[14px] text-orbit-muted">
            <span>{`Read ${firstName}’s record against`}</span>
            <select data-career-notice value={chosen ?? ""} onChange={(e) => onNotice(e.target.value || null)} className="min-h-[44px] w-full cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[15px] font-medium text-orbit-ink">
              <option value="">Everything</option>
              {career.offered.map((o) => (
                <option key={o.opportunityId} value={o.opportunityId}>
                  {o.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {drawing ? <CareerDrawing career={career} papers={papers} lit={lit} said={chosen ? litSentence(lit?.size ?? 0) : null} words={words} /> : null}

      {career.notes.map((note) => (
        <p key={note} data-career-note className={small}>
          {note}
        </p>
      ))}

      {row ? (
        <section id={panelId} data-career-panel={row.opportunityId} aria-label={`${row.title}: what the stored answer says`} className="flex flex-col gap-5 rounded-[12px] bg-orbit-raised px-[clamp(18px,3vw,32px)] py-[clamp(18px,2.6vw,28px)]">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
            <h3 className="min-w-0 font-orbit-serif text-[21px] font-[500] leading-[1.3] text-orbit-ink">
              <Link href={row.href} className="hover:underline hover:underline-offset-4">
                {row.title}
              </Link>
            </h3>
            <TierMark tier={row.tier} explain={false} />
            <span className={cn("text-[13px]", row.short ? "text-orbit-amber" : "text-orbit-muted")}>{dateLine(row)}</span>
          </div>
          {row.why ? (
            <div className="flex max-w-[80ch] flex-col gap-1.5">
              <h4 className={partHead}>Why it could work</h4>
              <p className="text-[15px] leading-[1.55] text-orbit-text">{row.why}</p>
            </div>
          ) : null}
          <RaiseEvidence row={row} loaded={details[row.opportunityId]} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" className={button} onClick={onCompare}>
              Compare with other notices
            </button>
            {row.general ? (
              <Link href={row.href} className={quiet}>
                Open the notice
                <span className="sr-only"> for {row.title}</span>
              </Link>
            ) : (
              <button type="button" className={button} onClick={() => setReading({ opportunityId: row.opportunityId, title: row.title, href: row.href })}>
                Read evidence<span className="sr-only"> for {row.title}</span>
              </button>
            )}
          </div>
        </section>
      ) : null}
      <PersonEvidence of={reading} personId={personId} personName={personName} onClose={() => setReading(null)} />

      {drawing ? (
        <details data-career-list className="border-y border-orbit-rule">
          <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-orbit-ink marker:hidden [&::-webkit-details-marker]:hidden">Read the same record as a list</summary>
          <CareerList list={career.list} alone={false} />
        </details>
      ) : career.dated || career.list.items.length ? (
        <div data-career-list>
          <CareerList list={career.list} alone />
        </div>
      ) : null}
    </section>
  );
}

const rgbOf = (rgb: Rgb): string => `rgb(${rgb.join(",")})`;

/** One small chart: a bar for each year. The sentence beside it gives the counts. */
function YearBars({ card, from, to }: { card: DirectionCard; from: number; to: number }) {
  const max = Math.max(1, ...card.bars);
  const total = card.bars.reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-1">
      <div role="img" aria-label={`Papers each year from ${from} to ${to}: ${total} in all, at most ${max} in a year.`} className="flex h-14 items-end gap-[2px] border-b border-orbit-rule">
        {card.bars.map((v, i) => (
          <span key={i} className="min-w-0 flex-1 rounded-t-[1px]" style={{ height: v ? `max(2px, ${((v / max) * 100).toFixed(1)}%)` : 0, background: card.rgb ? rgbOf(card.rgb) : "rgb(var(--orbit-blue))" }} />
        ))}
      </div>
      <div aria-hidden="true" className="flex justify-between font-orbit-mono text-[13px] text-orbit-muted">
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </div>
  );
}

/**
 * "Where the work is heading" (profile spec, section 9): the themes whose
 * share of the papers moved most, and the papers the person led each year.
 * Only counts are said (`buildDirection`).
 */
export function PersonDirection({ direction }: { direction: DirectionView }) {
  const id = useId();
  const cards = [...direction.themes, direction.led];
  return (
    <section aria-labelledby={id} data-direction className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h2 id={id} className={h2}>
          {direction.heading}
        </h2>
        <p className={cn(body, "max-w-[80ch]")}>{direction.line}</p>
      </div>
      <ul className="grid gap-x-8 gap-y-7 min-[701px]:grid-cols-2 min-[1100px]:grid-cols-4">
        {cards.map((card) => (
          <li key={card.key} data-direction-card={card.key} data-word={card.word ?? undefined} className="flex flex-col gap-2">
            <h3 className="text-[16px] font-semibold leading-[1.35] text-orbit-ink">{card.head}</h3>
            <p className="text-[14px] leading-[1.55] text-orbit-text">{card.text}</p>
            <div className="mt-auto pt-1">
              <YearBars card={card} from={direction.from} to={direction.to} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Background (profile spec, section 9): the education and training on record, and what the person works on, as Atlas groups it. */
export function PersonBackground({ research }: { research: ResearchView }) {
  const id = useId();
  const s = research.summary;
  return (
    <section aria-labelledby={id} data-background className="flex max-w-[1040px] flex-col gap-4">
      <h2 id={id} className={h2}>
        Background
      </h2>
      {s.education?.length ? (
        <table className="w-full border-separate border-spacing-0 max-[900px]:block">
          <caption className="sr-only">Education and training</caption>
          <thead className="max-[900px]:hidden">
            <tr>
              {["Stage", "Where", "Years", "Source"].map((h) => (
                <th key={h} scope="col" className={columnHead}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="max-[900px]:block">
            {s.education.map((e, i) => (
              <tr key={i} className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                <td className="border-b border-orbit-rule py-3 pr-4 align-top text-[15px] text-orbit-ink max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]">{[e.label, e.detail].filter(Boolean).join(", ") || "Not given"}</td>
                <td data-l="Where" className={cn("border-b border-orbit-rule py-3 pr-4 align-top text-[15px] text-orbit-text max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]", cellLabel)}>
                  {e.organization ?? "Not given"}
                </td>
                <td data-l="Years" className={cn("border-b border-orbit-rule py-3 pr-4 align-top font-orbit-mono text-[13px] text-orbit-text max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]", cellLabel)}>
                  {e.years ?? "Not given"}
                </td>
                <td data-l="Source" className={cn("border-b border-orbit-rule py-3 pr-4 align-top text-[14px] text-orbit-muted max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]", cellLabel)}>
                  {e.source}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-[14px] text-orbit-muted">No education or training on record in Atlas.</p>
      )}
      <div className="flex flex-col gap-2">
        <h3 className={partHead}>Works on</h3>
        {s.worksOn.length ? (
          <ul className="flex flex-wrap gap-2">
            {s.worksOn.map((w) => (
              <li key={w} className="inline-flex items-center border border-orbit-line px-2.5 py-[3px] text-[14px] text-orbit-text">
                {w}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-orbit-muted">Nothing to group yet: no paper carries a subject.</p>
        )}
      </div>
    </section>
  );
}
