"use client";

import { useId, useRef, useState } from "react";
import type { Brief, Check, CheckStatus } from "@/lib/orbit/opportunity/brief";
import type { OpportunityPage, PersonRow } from "@/lib/orbit/opportunity/model";
import { TIER_LOOK, type TierColor } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";
import { button, lines, overline, primary, quiet } from "./styles";

/**
 * The parts of an opportunity's page that answer "is this worth pursuing,
 * for whom, and by when". All of it is drawn from `page.brief`.
 *
 * One rule runs through every part: what the funder says sits on the page's
 * own ground, and what Prospera says sits on a raised blue panel with
 * Prospera's ring beside it. Nothing of Prospera's is drawn off a panel.
 */

const heading = "font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink";
export const panel = "rounded-[12px] bg-orbit-raised px-[clamp(18px,2vw,26px)] py-5";

/** Prospera's own mark: this was written or worked out by Prospera. */
export function ProsperaMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 68.5 68.5" fill="none" strokeWidth="9" strokeLinecap="round" className={cn("flex-none", className)}>
      <path d="M5.39 28.12A29.5 29.5 0 0 1 28.12 5.39" className="stroke-orbit-theme-1" />
      <path d="M40.38 5.39A29.5 29.5 0 0 1 63.11 28.12" className="stroke-orbit-theme-2" />
      <path d="M63.11 40.38A29.5 29.5 0 0 1 40.38 63.11" className="stroke-orbit-theme-3" />
      <path d="M28.12 63.11A29.5 29.5 0 0 1 5.39 40.38" className="stroke-orbit-theme-4" />
    </svg>
  );
}

/** The funder's: a page of the notice. */
function NoticeMark() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" className="flex-none text-orbit-text">
      <path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h6M9 17h6" />
    </svg>
  );
}

const chevron = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="flex-none transition-transform group-open:rotate-180">
    <path d="M2.5 4.5 6 8l3.5-3.5" />
  </svg>
);

/** Which marks mean what, said once under the title. */
export function VoiceKey() {
  return (
    <p className="flex flex-wrap gap-x-6 gap-y-1.5 text-[13.5px] text-orbit-muted">
      <span className="inline-flex items-center gap-2">
        <NoticeMark />
        From the funder’s notice
      </span>
      <span className="inline-flex items-center gap-2">
        <ProsperaMark />
        Prospera’s own reading, some of it by AI, always on a blue panel
      </span>
    </p>
  );
}

export function CallPanel({ call }: { call: NonNullable<Brief["call"]> }) {
  return (
    <section aria-labelledby="orbit-call-heading" className={cn(panel, "flex flex-col gap-3.5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <h2 id="orbit-call-heading" className="font-orbit-serif text-[clamp(23px,1.95vw,28px)] font-[450] leading-[1.16] tracking-[-0.025em] text-orbit-ink">
          {call.headline}
        </h2>
        <p className="inline-flex items-center gap-2 text-[13.5px] text-orbit-muted">
          <ProsperaMark />
          Prospera’s recommendation
        </p>
      </div>
      {call.points.length ? (
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))] gap-x-7 gap-y-3.5 text-[14.5px] leading-[1.45] text-orbit-text">
          {call.points.map((p) => (
            <li key={p.head}>
              <b className={cn("block font-semibold", p.tone === "good" ? "text-orbit-mint" : "text-orbit-amber")}>{p.head}</b>
              {p.text}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Choosing a person, and the ring
// ---------------------------------------------------------------------------

/** Past this many people the buttons become a menu. */
const PICKER_BUTTONS = 3;

/** Who the checks are filled in for. Alphabetical, so the order says nothing about who fits. Pressing the chosen name again clears it. */
export function PersonPicker({ rows, chosen, onChoose, label, className }: { rows: readonly PersonRow[]; chosen: string | null; onChoose: (id: string | null) => void; label: string; className?: string }) {
  const surname = (n: string) => n.trim().split(/\s+/).slice(-1)[0] ?? n;
  const people = [...rows].sort((a, b) => surname(a.name).localeCompare(surname(b.name)) || a.name.localeCompare(b.name));
  if (!people.length) return null;
  if (people.length > PICKER_BUTTONS)
    return (
      <select aria-label={label} value={chosen ?? ""} onChange={(e) => onChoose(e.target.value || null)} className={cn("min-h-[44px] max-w-full cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[16px] font-medium text-orbit-ink", className)}>
        <option value="">Choose a person</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    );
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-1 rounded-[9px] bg-orbit-ground p-[3px]", className)}>
      {people.map((p) => (
        <button key={p.id} type="button" aria-pressed={chosen === p.id} onClick={() => onChoose(chosen === p.id ? null : p.id)} className={cn("min-h-[44px] rounded-[7px] px-3 py-1.5 text-[14px] font-semibold text-orbit-ink", chosen === p.id ? "bg-orbit-line" : "hover:bg-orbit-panel")}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

const STATUS_STROKE: Record<CheckStatus, string> = { met: "stroke-orbit-mint", confirm: "stroke-orbit-amber", no: "stroke-orbit-red", open: "stroke-orbit-line" };
const STATUS_TEXT: Record<CheckStatus, string> = { met: "text-orbit-mint", confirm: "text-orbit-amber", no: "text-orbit-red", open: "text-orbit-text" };
const TIER_TEXT: Record<TierColor, string> = { mint: "text-orbit-mint", amber: "text-orbit-amber", violet: "text-orbit-violet", muted: "text-orbit-muted" };

/** Six arcs, clockwise from the top right, and where each one's name goes. */
const ARCS: ReadonlyArray<{ d: string; x: number; y: number; end?: boolean }> = [
  { d: "M175.3 39.2A76 76 0 0 1 233 72.5", x: 219, y: 36 },
  { d: "M238.3 81.7A76 76 0 0 1 238.3 148.3", x: 256, y: 119 },
  { d: "M233 157.5A76 76 0 0 1 175.3 190.8", x: 219, y: 204 },
  { d: "M164.7 190.8A76 76 0 0 1 107 157.5", x: 121, y: 204, end: true },
  { d: "M101.7 148.3A76 76 0 0 1 101.7 81.7", x: 84, y: 119, end: true },
  { d: "M107 72.5A76 76 0 0 1 164.7 39.2", x: 121, y: 36, end: true },
];

/**
 * The six checks as a ring. A met check is a solid arc, one to confirm is a
 * row of dots, one not met is a thin line, and one nobody has answered is
 * grey, so no state is told by its color alone. No number: a fit is a word.
 */
function CheckRing({ checks, row }: { checks: readonly Check[]; row: PersonRow | null }) {
  const look = row ? TIER_LOOK[row.tier] : null;
  return (
    <div className="relative w-full max-w-[338px] self-center">
      <svg role="img" aria-label={`${row ? `${row.name}: ${look!.word}` : "Nobody chosen"}. ${checks.map((c) => `${c.label}, ${c.word.toLowerCase()}`).join(". ")}.`} viewBox="0 0 340 226" fill="none" className="block h-auto w-full">
        {ARCS.map((a, i) => {
          const c = checks[i]!;
          return (
            <g key={c.key}>
              <path d={a.d} strokeWidth={c.status === "no" ? 3 : 9} strokeLinecap="round" strokeDasharray={c.status === "confirm" ? "0.1 13.2" : undefined} className={STATUS_STROKE[c.status]} />
              <text x={a.x} y={a.y} textAnchor={a.end ? "end" : "start"} fontSize="13" fontWeight="500" className="fill-orbit-text">
                {c.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5">
        {look?.shape ? <span aria-hidden="true" className={cn("size-2.5", look.shape === "circle" && "rounded-full bg-orbit-mint", look.shape === "diamond" && "rotate-45 bg-orbit-amber", look.shape === "ring" && "rounded-full border-2 border-orbit-violet")} /> : null}
        <span className={cn("max-w-[112px] text-center font-orbit-serif text-[24px] font-[450] leading-[1.05] tracking-[-0.02em]", look ? TIER_TEXT[look.color] : "text-orbit-ink")}>{look ? look.word : "Who fits?"}</span>
      </div>
    </div>
  );
}

function RingKey({ checks }: { checks: readonly Check[] }) {
  const has = (s: CheckStatus) => checks.some((c) => c.status === s);
  const item = (s: CheckStatus, word: string) =>
    has(s) ? (
      <span key={s} className="inline-flex items-center gap-2">
        <svg aria-hidden="true" width="28" height="8" className="flex-none">
          <path d="M4 4H24" strokeWidth={s === "no" ? 2.5 : 7} strokeLinecap="round" strokeDasharray={s === "confirm" ? "0.1 10" : undefined} className={STATUS_STROKE[s]} />
        </svg>
        {word}
      </span>
    ) : null;
  return (
    <p className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-[13px] text-orbit-muted">
      {item("met", "Met")}
      {item("confirm", "To confirm")}
      {item("no", "Not met")}
      {item("open", "Not known")}
    </p>
  );
}

/** Is it a fit for this person? Opens with nobody chosen. `action` is the chosen person's one next step, the same one their row offers. */
export function FitPanel({ page, chosen, onChoose, action, onEvidence }: { page: OpportunityPage; chosen: PersonRow | null; onChoose: (id: string | null) => void; action: React.ReactNode; onEvidence: (id: string) => void }) {
  const { rows } = page.people;
  const checks = chosen ? page.brief.byPerson[chosen.id]! : page.brief.checks;
  return (
    <section aria-labelledby="orbit-fit-heading" className={cn(panel, "flex flex-col gap-3")}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="orbit-fit-heading" className="inline-flex items-center gap-2 text-[15px] font-semibold text-orbit-ink">
          <ProsperaMark />
          {rows.length ? "Is it a fit for" : "Who it would take"}
        </h2>
        <PersonPicker rows={rows} chosen={chosen?.id ?? null} onChoose={onChoose} label="Choose a person" />
      </div>
      <CheckRing checks={checks} row={chosen} />
      <RingKey checks={checks} />
      <p aria-live="polite" className="line-clamp-6 text-[15.5px] leading-[1.5] text-orbit-ink">
        {chosen ? chosen.evidence.reason : rows.length ? "The checks that are the same for everyone are filled in already. Choose a person to see the rest." : (page.people.note ?? page.people.heading)}
      </p>
      {chosen ? (
        // The evidence is the rest of the reason above it, so its button sits under the reason and not among the next steps.
        <div>
          <button type="button" className={button} onClick={() => onEvidence(chosen.id)}>
            Read the full answer<span className="sr-only"> on {chosen.name}</span>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </button>
        </div>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {chosen ? (
          <>
            {action}
            <button type="button" className={quiet} onClick={() => onChoose(null)}>
              Clear<span className="sr-only"> the chosen person</span>
            </button>
          </>
        ) : (
          <>
            {rows.length ? (
              <a href="#orbit-people-heading" className={primary}>
                Compare people in range
              </a>
            ) : null}
            <a href="#orbit-checks-heading" className={quiet}>
              Six checks
            </a>
          </>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// The funder's side
// ---------------------------------------------------------------------------

export function FactStrip({ strip }: { strip: Brief["strip"] }) {
  return (
    <dl aria-label="Key facts" className="grid grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))] gap-x-7 gap-y-5 border-y border-orbit-line pb-[18px] pt-4 min-[901px]:grid-cols-5">
      {strip.map((f) => (
        <div key={f.label}>
          <dt className="text-[14px] text-orbit-muted">{f.label}</dt>
          <dd className="mt-0.5">
            <span className={cn("block font-orbit-serif text-[clamp(23px,2.05vw,30px)] leading-[1.2] tracking-[-0.025em]", f.tone === "check" ? "text-orbit-amber" : "text-orbit-ink")}>{f.value}</span>
            {f.note ? <span className="mt-1.5 block text-[14px] leading-[1.45] text-orbit-text">{f.note}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const cross = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2.6" strokeLinecap="round" className="mt-[5px] flex-none stroke-orbit-amber">
    <path d="M5 5l14 14M19 5 5 19" />
  </svg>
);

/** What it wants and what it turns away, in the notice's own words. Absent where the text on file says neither. */
export function WantsSection({ brief, noticeUrl }: { brief: Brief; noticeUrl: string | null }) {
  const away = brief.turnedAway.length > 0 || brief.turnedAwayMore;
  if (!brief.topics.length && !away) return null;
  const read = noticeUrl ? (
    <a href={noticeUrl} target="_blank" rel="noreferrer" className="text-orbit-blue underline-offset-4 hover:underline">
      Read them in the notice
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    "They are listed in the notice"
  );
  return (
    <section aria-labelledby="orbit-wants-heading" className="flex flex-col gap-6 pt-12">
      <div className="flex flex-col gap-1.5">
        <h2 id="orbit-wants-heading" className={heading}>
          What the funder is looking for
        </h2>
        <p className="text-[15px] text-orbit-muted">In the notice’s own words, shortened.</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(440px,100%),1fr))] gap-x-16 gap-y-9">
        {brief.topics.length ? (
          <div className="flex flex-col">
            <h3 className="border-b border-orbit-mint pb-3 text-[17px] font-semibold text-orbit-mint">What it wants to fund</h3>
            {brief.topics.map((t) => (
              <div key={t.heading} className="border-b border-orbit-rule py-3.5">
                <h4 className="text-[17px] font-semibold leading-[1.4] text-orbit-ink">{t.heading}</h4>
                <p className="mt-0.5 text-[15px] text-orbit-text">{t.text}</p>
              </div>
            ))}
          </div>
        ) : null}
        {away ? (
          <div className="flex flex-col">
            <h3 className="border-b border-orbit-amber pb-3 text-[17px] font-semibold text-orbit-amber">What it will turn away</h3>
            <ul className="flex flex-col text-[16px] text-orbit-ink">
              {brief.turnedAway.map((t) => (
                <li key={t} className="flex gap-3.5 border-b border-orbit-rule py-3">
                  {cross}
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            {brief.turnedAwayMore ? (
              <p className="pt-3 text-[15px] text-orbit-muted">
                {brief.turnedAway.length ? "There are more." : "The notice lists kinds of application it will not review."} {read}.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// The six checks, laid out
// ---------------------------------------------------------------------------

function StatusMark({ status }: { status: CheckStatus }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" className="mt-[3px] flex-none">
      {status === "no" ? <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeWidth="2" strokeLinecap="round" className="stroke-orbit-red" /> : <circle cx="8" cy="8" r="6" strokeWidth={status === "confirm" ? 2.6 : 1.5} strokeLinecap="round" strokeDasharray={status === "confirm" ? "0.1 4.61" : undefined} className={status === "open" ? "stroke-orbit-muted" : STATUS_STROKE[status]} />}
      {status === "met" ? <circle cx="8" cy="8" r="3" className="fill-orbit-mint" /> : null}
    </svg>
  );
}

export function ChecksSection({ page, chosen, onChoose, onEvidence }: { page: OpportunityPage; chosen: PersonRow | null; onChoose: (id: string | null) => void; onEvidence: (id: string) => void }) {
  const checks = chosen ? page.brief.byPerson[chosen.id]! : page.brief.checks;
  const ask = chosen?.evidence.account?.stronger.at(-1) ?? null;
  return (
    <section aria-labelledby="orbit-checks-heading" className="flex flex-col gap-4 pt-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <h2 id="orbit-checks-heading" className={cn(heading, "scroll-mt-4")}>
          Six checks for {chosen ? chosen.name : "any investigator"}
        </h2>
        <PersonPicker rows={page.people.rows} chosen={chosen?.id ?? null} onChoose={onChoose} label="Choose a person for the checks" />
      </div>
      <div className="flex flex-col">
        <div className="grid grid-cols-2 pb-2.5 text-[14px] text-orbit-muted max-[900px]:hidden">
          <span className="inline-flex items-center gap-2">
            <NoticeMark />
            What has to be true
          </span>
          <span className="inline-flex items-center gap-2 pl-6">
            <ProsperaMark />
            {chosen ? "Prospera’s reading of the record" : "Prospera’s guide to what to look for"}
          </span>
        </div>
        <ul className="flex flex-col">
          {checks.map((c) => (
            <li key={c.key} data-check={c.key} data-status={c.status} className="grid grid-cols-2 border-t border-orbit-rule max-[900px]:grid-cols-1">
              <div className="py-4 pr-7 max-[900px]:pb-3 max-[900px]:pr-0">
                <h3 className="text-[17px] font-semibold leading-[1.4] text-orbit-ink">{c.asks}</h3>
                {c.detail.length ? (
                  <details className="group text-[14px]">
                    <summary className="inline-flex min-h-[32px] cursor-pointer list-none items-center gap-1.5 font-medium text-orbit-blue marker:hidden max-[900px]:min-h-[44px] [&::-webkit-details-marker]:hidden">
                      {c.from}
                      {chevron}
                    </summary>
                    <ul className="flex max-w-[560px] flex-col gap-1.5 pb-1 text-orbit-text">
                      {c.detail.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p className="pt-1 text-[14px] text-orbit-muted">{c.from}</p>
                )}
              </div>
              <div className="flex gap-3.5 bg-orbit-raised px-6 py-4 max-[900px]:mb-3 max-[900px]:rounded-[8px] max-[900px]:px-4">
                <StatusMark status={c.status} />
                <p className="text-[15px] leading-[1.5] text-orbit-text">
                  <b className={cn("block font-semibold", STATUS_TEXT[c.status])}>{c.word}</b>
                  {c.text}
                </p>
              </div>
            </li>
          ))}
        </ul>
        {chosen ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-8 gap-y-2 rounded-[10px] bg-orbit-raised px-6 py-3.5">
            <p className="flex-[1_1_380px] text-[16px] text-orbit-ink">{ask ? <><b className="font-semibold">Before asking {chosen.firstName}:</b> {ask}</> : <>The records behind this reading, and what speaks against it, are in the evidence.</>}</p>
            <button type="button" className={button} onClick={() => onEvidence(chosen.id)}>
              Read evidence
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const cell = "border-b border-orbit-rule py-3 pr-4 text-left";
const head = "border-b border-orbit-line pb-2.5 pr-4 text-left text-[13.5px] font-medium text-orbit-muted";

export function DatesSection({ brief }: { brief: Brief }) {
  const { dates, cycles } = brief;
  if (!dates.length) return null;
  const calls = cycles.some((c) => c.call);
  const renewals = cycles.some((c) => c.renewal);
  return (
    <section aria-labelledby="orbit-dates-heading" className="flex flex-col gap-5 pt-12">
      <h2 id="orbit-dates-heading" className={heading}>
        Dates that matter
      </h2>
      <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))] gap-y-7">
        {dates.map((d, i) => (
          <li key={`${d.iso}-${d.text}`} className="pr-6">
            <div aria-hidden="true" className={cn("mb-3 flex h-3 items-center", i < dates.length - 1 && "-mr-6")}>
              {d.kind === "office" ? <span className="size-[9px] flex-none rotate-45 border-[1.5px] border-orbit-amber" /> : <span className="size-[11px] flex-none rounded-full bg-orbit-blue" />}
              {i < dates.length - 1 ? <span className="h-px flex-1 bg-orbit-line" /> : null}
            </div>
            <b className={cn("block font-orbit-serif text-[25px] font-[450] leading-[1.2] tracking-[-0.02em]", d.urgent ? "text-orbit-amber" : "text-orbit-ink")}>{d.day}</b>
            <p className="mt-1 text-[14.5px] leading-[1.45] text-orbit-text">{d.text}</p>
          </li>
        ))}
      </ol>
      {cycles.length ? (
        <details className="group border-y border-orbit-rule">
          <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-orbit-blue marker:hidden [&::-webkit-details-marker]:hidden">
            Compare the next {cycles.length === 2 ? "two" : "three"} rounds
            {chevron}
          </summary>
          <div className="overflow-x-auto pb-4">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[15px] text-orbit-text">
              <thead>
                <tr>
                  <th scope="col" className={head}>New applications</th>
                  {renewals ? <th scope="col" className={head}>Renewal, resubmission</th> : null}
                  {calls ? <th scope="col" className={head}>Large budget: contact NIH by</th> : null}
                  <th scope="col" className={head}>Reviewed</th>
                  <th scope="col" className={head}>Earliest start</th>
                </tr>
              </thead>
              <tbody>
                {cycles.map((c) => (
                  <tr key={c.due}>
                    <th scope="row" className={cn(cell, "font-semibold text-orbit-ink")}>{c.due}</th>
                    {renewals ? <td className={cell}>{c.renewal ?? "Not listed"}</td> : null}
                    {calls ? <td className={cn(cell, (c.call === "Today" || c.call === "Passed") && "text-orbit-amber")}>{c.call}</td> : null}
                    <td className={cell}>{c.review ?? "Not listed"}</td>
                    <td className={cell}>{c.start ?? "Not listed"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Share
// ---------------------------------------------------------------------------

/** A note to send with the link. Prospera sends nothing: the person copies it, or opens it in their own mail. */
export function SharePanel({ title, note, onClose, onCopied }: { title: string; note: string; onClose: () => void; onCopied: (ok: boolean) => void }) {
  const id = useId();
  const [text, setText] = useState(note);
  const box = useRef<HTMLTextAreaElement>(null);
  // The page's own address, without the open panel or the chosen person: a colleague should start where anyone does.
  const link = () => `${window.location.origin}${window.location.pathname}`;
  const copy = async () => {
    const all = `${text.trim()}\n${link()}`;
    try {
      await navigator.clipboard.writeText(all);
      onCopied(true);
    } catch {
      box.current?.select();
      onCopied(false);
    }
  };
  return (
    <section aria-label="Share this opportunity" className="mb-2 flex w-full max-w-[560px] flex-col gap-3 self-end rounded-[10px] border border-orbit-line bg-orbit-panel p-5">
      <label htmlFor={id} className="text-[15px] font-semibold text-orbit-ink">
        A short note to send with the link
      </label>
      <textarea ref={box} id={id} value={text} onChange={(e) => setText(e.target.value)} className={lines} />
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" className={primary} onClick={copy}>
          Copy note and link
        </button>
        <button type="button" className={button} onClick={() => window.location.assign(`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text.trim()}\n\n${link()}`)}`)}>
          Open in my mail
        </button>
        <button type="button" className={quiet} onClick={onClose}>
          Close
        </button>
      </div>
      <p className="text-[13px] text-orbit-muted">Only people with access to Prospera can open the link.</p>
    </section>
  );
}

/** The stored facts in full, folded: for when the decision is made and the details are wanted. */
export function DetailsSection({ page }: { page: OpportunityPage }) {
  const { about, links } = page;
  const fold = "group border-t border-orbit-rule";
  const summary = "flex min-h-[56px] cursor-pointer list-none items-center gap-6 py-2 marker:hidden [&::-webkit-details-marker]:hidden";
  return (
    <section aria-labelledby="orbit-about-heading" className="flex flex-col gap-4 pt-12">
      <div className="flex flex-col gap-1.5">
        <h2 id="orbit-about-heading" className={heading}>
          About this opportunity
        </h2>
        <p className="text-[15px] text-orbit-muted">
          The facts on file.{" "}
          {links.notice ? (
            <>
              The{" "}
              <a href={links.notice} target="_blank" rel="noreferrer" className="text-orbit-blue underline-offset-4 hover:underline">
                funder’s page
                <span className="sr-only"> (opens in a new tab)</span>
              </a>{" "}
              has the full text and is the final word.
            </>
          ) : (
            "The funder’s own page is the final word."
          )}
        </p>
      </div>
      <div className="border-b border-orbit-rule">
        {about.groups.map((g) => (
          <details key={g.heading} className={fold}>
            <summary className={summary}>
              <span className="flex flex-1 flex-wrap items-baseline gap-x-6">
                <b className="flex-[0_0_240px] text-[17px] font-semibold text-orbit-ink max-[900px]:flex-[1_0_100%]">{g.heading}</b>
                <span aria-hidden="true" className="line-clamp-1 flex-1 text-[15px] text-orbit-muted group-open:invisible">
                  {g.items.filter((i) => i.label).map((i) => `${i.label}: ${i.value}`).join(". ")}
                </span>
              </span>
              <span className="text-orbit-blue">{chevron}</span>
            </summary>
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-x-10 gap-y-4 pb-6 pt-1 text-[15px]">
              {g.items.map((item) =>
                item.label ? (
                  <div key={item.label} className="flex flex-col">
                    <dt className={cn(overline, "text-orbit-muted")}>{item.label}</dt>
                    <dd className="text-orbit-ink [overflow-wrap:anywhere]">{item.value}</dd>
                  </div>
                ) : (
                  // A line with no label is a note on the value above it.
                  <div key={item.value} className="flex flex-col">
                    <dt className="sr-only">Note</dt>
                    <dd className="text-orbit-muted">{item.value}</dd>
                  </div>
                ),
              )}
            </dl>
          </details>
        ))}
        {about.summary ? (
          <details className={fold}>
            <summary className={summary}>
              <b className="flex-1 text-[17px] font-semibold text-orbit-ink">The notice’s full summary</b>
              <span className="text-orbit-blue">{chevron}</span>
            </summary>
            <p className="max-w-[900px] whitespace-pre-line pb-6 text-[15px] leading-[1.6] text-orbit-text">{about.summary}</p>
          </details>
        ) : null}
      </div>
    </section>
  );
}
