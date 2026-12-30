"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { loadAheadReadingsAction } from "@/app/actions/orbit-insights-actions";
import { bringBackMatchAction, shortlistMatchAction } from "@/app/actions/orbit-match-actions";
import { watchOpportunityAction } from "@/app/actions/orbit-opportunity-actions";
import { action, BlindSpotList, field, label, PersonName, RenewPerson, small, subhead } from "@/components/orbit/insights/briefing-body";
import { AsideList, Back, Settleable, SettledWord, useSettling, type Settling } from "@/components/orbit/insights/settle-controls";
import { chip } from "@/components/orbit/landscape/landscape-screen";
import { button } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { TierMark } from "@/components/orbit/tier-mark";
import type { AheadGroup, AheadRow, AheadView, InvolvedRow, StripShape } from "@/lib/orbit/insights/ahead";
import { AHEAD_ROWS_SHOWN } from "@/lib/orbit/insights/rules";
import { cn } from "@/lib/utils/cn";

/**
 * Ahead (Insights spec, section 4): the dates in the window on one strip, and
 * the same dates as a list by the day work would start. Every sentence, day
 * and place on the axis comes from `lib/orbit/insights/ahead.ts`; nothing is
 * worked out here.
 *
 * Three things write. "Shortlist", and watching a forecast, go through the
 * actions other screens use. "Not pursuing" keeps the team's answer about a
 * notice (`settle-controls.tsx`), and it then stands under "Settled". A shortlisted notice is in motion and leaves the
 * list, so who was shortlisted is held at the top with its Undo until the
 * page is left.
 */
type Shortlisted = { person: InvolvedRow; title: string };
type Shortlisting = { held: ReadonlyMap<string, Shortlisted>; pending: boolean; add: (person: InvolvedRow, title: string) => void; undo: (person: InvolvedRow) => void };

export function AheadBody({ view }: { view: AheadView }) {
  const [held, setHeld] = useState<ReadonlyMap<string, Shortlisted>>(new Map());
  const { pending, write } = useOrbitWrite();
  const pair = (p: InvolvedRow) => ({ opportunityId: p.opportunityId, investigatorId: p.personId });
  const undo = (p: InvolvedRow) =>
    write(
      () => bringBackMatchAction(pair(p)),
      () => {
        setHeld((h) => new Map(Array.from(h).filter(([key]) => key !== p.key)));
        return { message: `${p.name} is back under New.` };
      },
    );
  const add = (p: InvolvedRow, title: string) =>
    write(
      () => shortlistMatchAction({ ...pair(p), label: p.tier === "close_fit" ? "strong" : "moderate" }),
      () => {
        setHeld((h) => new Map(h).set(p.key, { person: p, title }));
        return { message: `Shortlisted ${p.name}. Nothing has been sent.`, undo: () => undo(p) };
      },
    );
  const shortlisting: Shortlisting = { held, pending, add, undo };
  const settling = useSettling("Your team is not pursuing this notice.");
  // One person set aside from a renewal is the Briefing's answer, in its words.
  const renewing = useSettling();

  return (
    <div className="flex flex-col">
      {view.sentence ? <p className="max-w-[860px] pt-5 text-orbit-lead text-orbit-text">{view.sentence}</p> : null}
      {view.unread.map((line) => (
        <p key={line} role="status" className="max-w-[860px] pt-3 text-[15px] text-orbit-amber">
          {line}
        </p>
      ))}

      <Controls view={view} />
      {view.strip.marks.length ? <Strip view={view} /> : null}

      {held.size ? (
        <section aria-labelledby="just-shortlisted" className="mt-7 border-t border-orbit-line pt-5">
          <h2 id="just-shortlisted" className={subhead}>
            Shortlisted just now
          </h2>
          <ul className="mt-2 border-t border-orbit-line">
            {Array.from(held.values()).map(({ person, title }) => (
              <li key={person.key} className="flex flex-wrap items-center justify-between gap-x-6 border-b border-orbit-rule py-1">
                <p className="min-w-0 py-2 text-[14.5px] text-orbit-text">
                  <span className="font-semibold text-orbit-ink">{person.name}</span> · {title}
                  <span className="block text-[13.5px] text-orbit-mint">Queued in Outreach. Nothing has been sent.</span>
                </p>
                <button type="button" disabled={pending} onClick={() => undo(person)} aria-label={`Undo shortlisting ${person.name}`} className={action}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-7">
        {view.groups.map((g) => (
          <Group key={g.key} group={g} view={view} shortlisting={shortlisting} settling={settling} renewing={renewing} />
        ))}
      </div>

      {view.asides.length ? (
        <section aria-labelledby="not-pursuing" className="border-t border-orbit-line py-5">
          <SettledWord />
          <h2 id="not-pursuing" className="pt-1.5 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
            Not pursuing
          </h2>
          <p className={cn(small, "max-w-[760px] pb-1")}>These are left out of every count above.</p>
          <AsideList lines={view.asides} settling={settling} />
        </section>
      ) : null}

      {view.blind.length ? (
        <details className="group border-t border-orbit-line py-3">
          <summary className={cn(action, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
            What this view cannot see
            <Chevron className="ml-2 group-open:rotate-90" />
          </summary>
          <BlindSpotList spots={view.blind} />
        </details>
      ) : null}
      <p className={cn(small, "max-w-[860px] border-t border-orbit-line pb-4 pt-5")}>{view.foot}</p>
    </div>
  );
}

const Chevron = ({ className }: { className?: string }) => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={cn("flex-none", className)}>
    <path d="M4 2.5 7.5 6 4 9.5" />
  </svg>
);

// ---------------------------------------------------------------------------
// The controls. Each is an address.
// ---------------------------------------------------------------------------

function Controls({ view }: { view: AheadView }) {
  const router = useRouter();
  const { motion } = view;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2.5">
      <nav aria-label="Look ahead" className="flex flex-wrap items-center gap-2">
        <span aria-hidden="true" className={cn(label, "mr-1 text-orbit-muted max-[560px]:w-full")}>
          Look ahead
        </span>
        {view.windows.map((w) => (
          <Link key={w.months} href={w.href} scroll={false} aria-label={w.word} aria-current={w.current ? "true" : undefined} className={cn(chip, "min-w-[44px] justify-center", w.current ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
            <span>
              {w.months}
              <span className={w.current ? undefined : "max-[1100px]:hidden"}> months</span>
            </span>
          </Link>
        ))}
      </nav>
      <select aria-label="Group by" value={view.groupings.find((g) => g.current)!.group} onChange={(e) => router.push(view.groupings.find((g) => g.group === e.target.value)!.href, { scroll: false })} className={cn(field, "max-[560px]:flex-1")}>
        {view.groupings.map((g) => (
          <option key={g.group} value={g.group}>
            {g.word}
          </option>
        ))}
      </select>
      <button type="button" role="switch" aria-checked={motion.on} onClick={() => router.push(motion.href, { scroll: false })} className="inline-flex min-h-[44px] items-center gap-2.5 text-[14px] font-[560] text-orbit-text hover:text-orbit-ink">
        <span aria-hidden="true" className={cn("relative h-[22px] w-[38px] flex-none rounded-full border", motion.on ? "border-orbit-blue bg-orbit-blue" : "border-orbit-muted")}>
          <span className={cn("absolute top-[3px] size-3.5 rounded-full", motion.on ? "right-[3px] bg-orbit-ground" : "left-[3px] bg-orbit-muted")} />
        </span>
        In motion too{motion.count == null ? "" : ` (${motion.count})`}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The strip and its key
// ---------------------------------------------------------------------------

/** Circle, diamond or dashed ring. Hollow is in motion. The word beside it, or in the key, says the same. */
function Shape({ mark, className }: { mark: Pick<StripShape, "tier" | "motion" | "forecast" | "renewal">; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-[11px] flex-none",
        mark.renewal
          ? "rotate-45 bg-orbit-gold"
          : mark.forecast
          ? "rounded-full border-[1.5px] border-dashed border-orbit-violet"
          : mark.tier === "close_fit"
            ? cn("rounded-full", mark.motion ? "border-[1.5px] border-orbit-mint bg-orbit-ground" : "bg-orbit-mint")
            : cn("rotate-45", mark.motion ? "border-[1.5px] border-orbit-amber bg-orbit-ground" : "bg-orbit-amber"),
        className,
      )}
    />
  );
}

const HATCH = "bg-[repeating-linear-gradient(135deg,rgb(var(--orbit-amber))_0_2px,transparent_2px_5px)]";
const LANE = 19;
/** A month's name this close before today would run into the word "Today", so it is left off. */
const TODAY_WORD = 0.135;
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;

function Strip({ view }: { view: AheadView }) {
  const { strip, axis } = view;
  const height = strip.lanes * LANE + 12;
  const moving = strip.marks.some((m) => m.motion);
  const keys: Array<[Pick<StripShape, "tier" | "motion" | "forecast" | "renewal">, string, boolean]> = [
    [{ tier: "close_fit", motion: false, forecast: false }, "Someone is a close fit", strip.marks.some((m) => m.tier === "close_fit")],
    [{ tier: "worth_checking", motion: false, forecast: false }, "Worth checking, and no close fit", strip.marks.some((m) => m.tier === "worth_checking")],
    [{ tier: "close_fit", motion: true, forecast: false }, "Hollow: in motion", moving],
    [{ tier: null, motion: false, forecast: false, renewal: true }, "Renewals due, on an NIH renewal date", strip.marks.some((m) => m.renewal)],
    [{ tier: null, motion: false, forecast: true }, "Forecast, on the sponsor’s estimate", strip.marks.some((m) => m.forecast)],
  ];
  return (
    <section aria-label="Dates in this view" className="mt-7">
      <p className="sr-only">{strip.says}</p>
      <div aria-hidden="true" className="max-[720px]:hidden">
        <div className="relative border-y border-orbit-line bg-orbit-panel" style={{ height }}>
          {axis.ticks.map((t) => (
            <span key={t.x} className="absolute inset-y-0 w-px bg-orbit-rule" style={{ left: pct(t.x) }} />
          ))}
          {axis.renewals.map((x) => (
            <span key={x} data-line="renewal" className="absolute inset-y-0 w-px bg-orbit-gold/40" style={{ left: pct(x) }} />
          ))}
          <span className="absolute inset-y-0 w-px bg-orbit-blue" style={{ left: pct(axis.today) }} />
          {strip.marks.map((m, i) => (
            <span key={i} className="absolute -translate-x-1/2" style={{ left: pct(m.x), top: 10 + m.lane * LANE }}>
              <Shape mark={m} className="block" />
            </span>
          ))}
          {strip.more.map((m) => (
            <span key={m.x} className="absolute bottom-0 -translate-x-1/2 font-orbit-mono text-[10.5px] text-orbit-muted" style={{ left: pct(m.x) }}>
              +{m.count}
            </span>
          ))}
        </div>
        <div className="relative h-6 font-orbit-mono text-[11px] text-orbit-muted">
          <span className="absolute top-1.5 -translate-x-full pr-1 text-orbit-blue" style={{ left: pct(axis.today) }}>
            Today
          </span>
          {axis.ticks.map((t) =>
            t.label && (t.x >= axis.today || axis.today - t.x > TODAY_WORD) ? (
              <span key={t.x} className="absolute top-1.5 whitespace-nowrap pl-1" style={{ left: pct(t.x) }}>
                {t.label}
              </span>
            ) : null,
          )}
        </div>
      </div>
      <ul aria-label="Key" className={cn(small, "flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-2")}>
        {keys.map(([mark, words, shown]) =>
          shown ? (
            <li key={words} className="inline-flex items-center gap-2">
              <Shape mark={mark} />
              {words}
            </li>
          ) : null,
        )}
        {axis.renewals.length ? (
          <li className="hidden items-center gap-2 min-[721px]:inline-flex">
            <span aria-hidden="true" className="h-3.5 w-px flex-none bg-orbit-gold/40" />
            NIH renewal date
          </li>
        ) : null}
        {(
          [
            ["border border-orbit-muted", "Usual run-up, not started", true],
            ["bg-orbit-blue", "In motion", moving],
            ["bg-orbit-gold/40", "Renewal date to the last award’s end", strip.marks.some((m) => m.renewal)],
            [cn("border border-orbit-amber", HATCH), "Run-up already gone", true],
          ] as Array<[string, string, boolean]>
        ).map(([look, words, shown]) =>
          shown ? (
            <li key={words} className="hidden items-center gap-2 min-[1100px]:inline-flex">
              <span aria-hidden="true" className={cn("h-2 w-7 flex-none", look)} />
              {words}
            </li>
          ) : null,
        )}
      </ul>
    </section>
  );
}

/** From the usual start to the date, on the strip's own axis. The words beside it say the same. */
function Bar({ row, today }: { row: AheadRow; today: number }) {
  const b = row.bar;
  return (
    <div aria-hidden="true" className="relative h-[22px] w-full max-[1099px]:hidden">
      <span className="absolute inset-x-0 top-1/2 h-px bg-orbit-rule" />
      {b ? (
        <>
          <span className={cn("absolute top-[7px] h-2", row.motion ? "bg-orbit-blue" : "border border-orbit-muted bg-orbit-ground")} style={{ left: pct(b.from), width: pct(row.at - b.from) }} />
          {b.gone != null && b.gone > b.from ? <span className={cn("absolute top-[7px] h-2 border border-orbit-amber", HATCH)} style={{ left: pct(b.from), width: pct(b.gone - b.from) }} /> : null}
        </>
      ) : null}
      {row.renewal ? (
        <>
          <span className="absolute top-[9px] h-1 bg-orbit-gold/40" style={{ left: pct(row.at), width: pct(row.renewal.tail - row.at) }} />
          {row.renewal.ends.map((x, i) => (
            <span key={i} className="absolute top-[5px] h-3 w-px bg-orbit-gold" style={{ left: pct(x) }} />
          ))}
        </>
      ) : null}
      <span className="absolute inset-y-0 w-px bg-orbit-blue" style={{ left: pct(today) }} />
      <span className="absolute top-[5.5px] -translate-x-1/2" style={{ left: pct(row.at) }}>
        <Shape mark={{ tier: row.tier, motion: row.motion, forecast: row.tier == null && !row.renewal, renewal: Boolean(row.renewal) }} className="block" />
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Groups and rows
// ---------------------------------------------------------------------------

function Group({ group: g, view, shortlisting, settling, renewing }: { group: AheadGroup; view: AheadView; shortlisting: Shortlisting; settling: Settling; renewing: Settling }) {
  const [open, setOpen] = useState(!g.folded);
  const [shown, setShown] = useState(AHEAD_ROWS_SHOWN);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-h`} className="border-t border-orbit-line py-5">
      <h2 id={`${id}-h`}>
        <button type="button" aria-expanded={open} aria-controls={`${id}-l`} onClick={() => setOpen((o) => !o)} className="inline-flex min-h-[44px] items-center gap-3 text-left font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          <Chevron className={cn("text-orbit-muted", open && "rotate-90")} />
          {g.title}
          <span className="font-orbit-mono text-[13px] font-medium text-orbit-muted">{g.count}</span>
        </button>
      </h2>
      {g.note ? <p className={cn(small, "max-w-[760px] pb-1")}>{g.note}</p> : null}
      <div id={`${id}-l`} hidden={!open}>
        {open ? (
          <>
            <ul className="mt-2.5 border-t border-orbit-line">
              {g.rows.slice(0, shown).map((r) => (
                <li key={r.id} className="border-b border-orbit-rule">
                  <Row row={r} today={view.axis.today} shortlisting={shortlisting} settling={settling} renewing={renewing} />
                </li>
              ))}
            </ul>
            {g.rows.length > shown ? (
              <button type="button" onClick={() => setShown((n) => n + AHEAD_ROWS_SHOWN)} className={action}>
                Show more
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

function Row({ row: r, today, shortlisting, settling, renewing }: { row: AheadRow; today: number; shortlisting: Shortlisting; settling: Settling; renewing: Settling }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <article aria-labelledby={`${id}-t`}>
      <div className="grid gap-x-6 gap-y-1.5 py-3 min-[721px]:grid-cols-[160px_minmax(0,1fr)_150px] min-[1100px]:grid-cols-[160px_minmax(0,1fr)_minmax(0,340px)_150px]">
        <div className="min-[721px]:pt-2">
          <p className={cn("text-[15px] font-semibold", r.when.amber ? "text-orbit-amber" : "text-orbit-ink")}>{r.when.main}</p>
          {r.when.sub ? <p className={small}>{r.when.sub}</p> : null}
        </div>
        <div className="min-w-0">
          <h3 id={`${id}-t`}>
            <button type="button" aria-expanded={open} aria-controls={`${id}-d`} onClick={() => setOpen((o) => !o)} className="inline-flex min-h-[44px] items-center gap-2.5 text-left text-[16px] font-semibold leading-[1.35] text-orbit-ink hover:underline hover:underline-offset-4">
              <Chevron className={cn("text-orbit-muted", open && "rotate-90")} />
              {r.title}
            </button>
          </h3>
          <p className="pl-[22px] text-[13.5px] leading-[1.5] text-orbit-muted">{r.line}</p>
          <div className="pl-[22px]">
            <Back>{r.back}</Back>
          </div>
        </div>
        <div className="flex items-center max-[1099px]:hidden">
          <Bar row={r} today={today} />
        </div>
        <div className="flex flex-col items-start gap-0.5 max-[720px]:pl-[22px] min-[721px]:pt-2">
          <p className="text-[14.5px] font-semibold text-orbit-ink">{r.dateLabel}</p>
          {r.tier ? <TierMark tier={r.tier} edge className="relative after:absolute after:-inset-x-2 after:-inset-y-[13px] after:content-['']" /> : r.renewal ? <span className="inline-flex items-center gap-[7px] text-[13px] font-[580] text-orbit-gold"><Shape mark={{ tier: null, motion: false, forecast: false, renewal: true }} />Renewals</span> : <span className="inline-flex items-center gap-[7px] text-[13px] font-[580] text-orbit-violet"><Shape mark={{ tier: null, motion: false, forecast: true }} />Forecast</span>}
        </div>
      </div>
      <div id={`${id}-d`} hidden={!open}>
        {open ? <Detail row={r} shortlisting={shortlisting} settling={settling} renewing={renewing} /> : null}
      </div>
    </article>
  );
}

function Detail({ row: r, shortlisting, settling, renewing }: { row: AheadRow; shortlisting: Shortlisting; settling: Settling; renewing: Settling }) {
  const readings = useReadings(r);
  return (
    <div className="flex flex-col gap-5 pb-6 pl-[22px] pt-1 min-[721px]:ml-[184px]">
      <section>
        <h4 className={subhead}>Why this date</h4>
        <p className="max-w-[760px] pt-1 text-[14.5px] leading-[1.5] text-orbit-text">{r.why}</p>
      </section>
      {r.people.length ? (
        <section>
          <h4 className={subhead}>Who is involved</h4>
          <ul className="mt-2 border-t border-orbit-rule">
            {r.people.map((p) => (
              <Person key={p.key} person={p} title={r.title} reading={readings[p.personId] ?? null} shortlisting={shortlisting} />
            ))}
          </ul>
        </section>
      ) : null}
      {r.renewal ? (
        <section>
          <h4 className={subhead}>Who is involved</h4>
          <ul className="mt-2 border-t border-orbit-rule">
            {r.renewal.people.map((p) => (
              <RenewPerson key={p.id} row={p} settling={renewing} />
            ))}
          </ul>
        </section>
      ) : null}
      <Settleable target={r.target} settling={settling} about={r.title} words="Not pursuing" question="Why is it not being pursued?">
        {({ control, panel }) => (
          <div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Link href={r.href} className={button}>
                {r.renewal ? "Open the finding" : "Open the notice"}
              </Link>
              {r.watched == null ? null : <Watch row={r} />}
              {control}
            </div>
            {panel ? <div className="max-w-[680px] pt-2">{panel}</div> : null}
          </div>
        )}
      </Settleable>
    </div>
  );
}

function Person({ person: p, title, reading, shortlisting: s }: { person: InvolvedRow; title: string; reading: string | null; shortlisting: Shortlisting }) {
  const done = s.held.has(p.key);
  return (
    <li className="grid gap-x-6 gap-y-1 border-b border-orbit-rule py-2 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <PersonName href={p.href}>{p.name}</PersonName>
        <p className={small}>{p.role}</p>
        {reading ? <p className="max-w-[680px] pt-1 text-[14px] leading-[1.5] text-orbit-text">{reading}</p> : null}
      </div>
      <div className="flex flex-col pb-1 min-[721px]:items-end min-[721px]:pt-2.5">
        <TierMark tier={p.tier} edge className="relative after:absolute after:-inset-x-2 after:-inset-y-[13px] after:content-['']" />
        <p className={cn(label, "pt-1.5 text-orbit-muted")}>{done ? "Shortlisted" : p.stands}</p>
        {p.canShortlist && !done ? (
          <button type="button" disabled={s.pending} onClick={() => s.add(p, title)} aria-label={`Shortlist ${p.name} for ${title}`} className={action}>
            Shortlist
          </button>
        ) : null}
      </div>
    </li>
  );
}

function Watch({ row: r }: { row: AheadRow }) {
  const { pending, write } = useOrbitWrite();
  const watching = r.watched === true;
  return (
    <button type="button" disabled={pending} aria-pressed={watching} onClick={() => write(() => watchOpportunityAction({ opportunityId: r.id, watching: !watching }), () => ({ message: watching ? `Stopped watching ${r.title}.` : `Watching ${r.title}.` }))} aria-label={`Watch ${r.title}`} className={button}>
      {watching ? "Watching" : "Watch"}
    </button>
  );
}

/** The first sentence of each reading on file, asked for once when the row is opened. Nothing on file, or a read that failed, shows nothing. */
function useReadings(row: AheadRow): Record<string, string> {
  const [readings, setReadings] = useState<Record<string, string>>({});
  const people = row.people.map((p) => p.personId).join(",");
  useEffect(() => {
    if (!people) return;
    let live = true;
    loadAheadReadingsAction({ opportunityId: row.id, people: people.split(",") }).then(
      (r) => live && r.ok && setReadings(r.readings),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [row.id, people]);
  return readings;
}
