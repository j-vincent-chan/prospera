"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { ANSWER_WORD, type AnswerKind } from "@/components/orbit/opportunity/answers";
import { ReadingView } from "@/components/orbit/opportunity/reading-view";
import { button, field, lines, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import type { OutsideContact } from "@/components/orbit/opportunity/use-match-decisions";
import { TierMark } from "@/components/orbit/tier-mark";
import type { CitedRecord, EvidenceAccount, PersonRow, SetAsideReason } from "@/lib/orbit/opportunity/model";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { OUTSIDE_WAY_LABEL, OUTSIDE_WAYS, type OutsideWay } from "@/lib/outreach/outside-contact";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The evidence behind one match (spec §5): what speaks for it, what speaks
 * against it or needs checking, the decisions, and the conversation so far.
 *
 * Everything shown is the assessment's own: its reason, and the records it
 * cites. Nothing here is written for the occasion.
 *
 * A pair with a Fit-v3 answer reads as an answer to "why is this person this
 * fit for this notice": the verdict in a sentence, why they fit (each point
 * with the notice's own words and the records behind it), what holds the
 * grade back, and what would make it stronger. A first-pass answer has one
 * point and no "stronger" section, since it does not say. Any other pair
 * shows the reason and its records, as before. A decision made here is
 * the team's record of what to do with the match, and never changes the
 * assessment.
 *
 * Where a plain-English reading of the answer is on file (`reading-view`),
 * the panel shows that instead: the question as the title, the reading, the
 * conversation, and Decide and Write as one bar kept in view at the bottom.
 * The buttons and what they do are the same either way.
 */
function Records({ cited }: { cited: readonly CitedRecord[] }) {
  if (!cited.length) return null;
  return (
    <ul className="flex flex-col gap-1 pt-1">
      {cited.map((c, i) => (
        <li key={`${c.title}-${i}`} className="text-[13px] text-orbit-muted">
          <span className="font-orbit-mono text-[11px] uppercase tracking-[0.04em]">{c.kindWord}</span>{" "}
          {c.href ? (
            <a href={c.href} target="_blank" rel="noreferrer" className="text-orbit-text underline decoration-orbit-line underline-offset-[3px] hover:text-orbit-ink hover:decoration-orbit-ink">
              {c.title}
              <span className="sr-only"> (opens the source)</span>
            </a>
          ) : (
            <span className="text-orbit-text">{c.title}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Points({ items, color }: { items: readonly string[]; color: string }) {
  return (
    <ul className="flex flex-col gap-1.5 text-[15px] text-orbit-text">
      {items.map((a) => (
        <li key={a} className="flex gap-2.5">
          <span aria-hidden="true" className={cn("mt-[9px] size-1.5 flex-none rotate-45", color)} />
          <span>{a}</span>
        </li>
      ))}
    </ul>
  );
}

function Account({ account, reason, rests, id }: { account: EvidenceAccount; reason: string; rests: string; id: string }) {
  const h = account.headings;
  return (
    <>
      <p data-account="verdict" className="border-t border-orbit-rule pt-4 text-[16px] leading-[1.5] text-orbit-ink">
        <b className="font-semibold">{h.verdict}</b> {reason}
      </p>

      {account.fits.length ? (
        <section aria-labelledby={`${id}-fits`} data-account="fits" className="flex flex-col gap-3 border-t border-orbit-rule pt-4">
          <h3 id={`${id}-fits`} className={cn(overline, "text-orbit-mint")}>
            {h.fits}
          </h3>
          <ol className="flex flex-col gap-4">
            {account.fits.map((f, i) => (
              <li key={`${f.shows}-${i}`} className="flex flex-col gap-1">
                {f.asks ? (
                  <p className="text-[13px] text-orbit-muted">
                    <span className="font-semibold">The notice asks: </span>
                    {f.asks}
                  </p>
                ) : null}
                <p className="text-[15px] leading-[1.5] text-orbit-ink">{f.shows}</p>
                <Records cited={f.cited} />
              </li>
            ))}
          </ol>
          <p className="text-[13px] text-orbit-muted">{rests}</p>
        </section>
      ) : null}

      <section aria-labelledby={`${id}-caveats`} data-account="caveats" className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
        <h3 id={`${id}-caveats`} className={cn(overline, "text-orbit-amber")}>
          {h.caveats}
        </h3>
        {account.caveats.length ? <Points items={account.caveats} color="bg-orbit-amber" /> : <p className="text-[14px] text-orbit-muted">Nothing against it is on file.</p>}
      </section>

      {account.stronger.length ? (
        <section aria-labelledby={`${id}-stronger`} data-account="stronger" className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
          <h3 id={`${id}-stronger`} className={cn(overline, "text-orbit-blue")}>
            {h.stronger}
          </h3>
          <Points items={account.stronger} color="bg-orbit-blue" />
        </section>
      ) : null}
    </>
  );
}

/** The panel's title and its Close. The same part leads the panel while it is being read and once it is, so focus stays on Close when the evidence arrives. */
function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className={cn(overline, "text-orbit-blue")}>Evidence</p>
        <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink [text-wrap:pretty]">{title}</h2>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-11 w-11 flex-none items-center justify-center rounded-md text-orbit-muted hover:text-orbit-ink">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

export function EvidencePanel({
  row,
  waiting = null,
  title,
  noticeUrl,
  reasons,
  pending,
  onClose,
  onShortlist,
  onSnooze,
  onSetAside,
  onBack,
  onWrite,
  onRecordAnswer,
  onRecordOutside,
  onUndoOutside,
  ask = null,
}: {
  /** The person whose evidence is open; null closes the panel, unless it is `waiting`. */
  row: PersonRow | null;
  /** Open with nothing to show yet: the evidence is being read, or could not be. For a page that reads it when it is asked for. */
  waiting?: { heading: string; name: string; error: string | null; /** The notice's own page. */ href: string } | null;
  title: string;
  noticeUrl: string | null;
  reasons: readonly SetAsideReason[];
  pending: boolean;
  onClose: () => void;
  onShortlist: (row: PersonRow) => void;
  onSnooze: (row: PersonRow) => void;
  onSetAside: (row: PersonRow, reason: SetAsideReason) => void;
  onBack: (row: PersonRow) => void;
  /** Opens the composer for this person. */
  onWrite: (row: PersonRow) => void;
  onRecordAnswer: (row: PersonRow, answer: AnswerKind, note: string) => void;
  /** Records that the strategist reached this person themself, outside Prospera. Nothing is sent. */
  onRecordOutside: (row: PersonRow, contact: OutsideContact) => void;
  /** Takes such a record back: the person is shortlisted again. */
  onUndoOutside: (row: PersonRow) => void;
  /** Open with this form already showing, for a page whose row offers it directly. */
  ask?: "outside" | null;
}) {
  const [choosing, setChoosing] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [answer, setAnswer] = useState<AnswerKind | null>(null);
  const [note, setNote] = useState("");
  const [outside, setOutside] = useState(false);
  const [how, setHow] = useState<OutsideWay>("email");
  const [on, setOn] = useState("");
  const [outsideNote, setOutsideNote] = useState("");
  const id = useId();
  const personId = row?.id ?? null;
  const canSetAside = row?.evidence.decide.setAside ?? false;
  // A new person, or a decision that has just been recorded, puts the reason list away.
  useEffect(() => {
    setChoosing(false);
    setReason(null);
  }, [personId, canSetAside]);
  // A new person, or an answer that has just been recorded, puts the answer form away.
  const stateWord = row?.stateWord ?? null;
  useEffect(() => {
    setRecording(false);
    setAnswer(null);
    setNote("");
  }, [personId, stateWord]);

  // A new person, or a contact that has just been recorded, puts that form away. A page can ask for it to be open from the start.
  const canRecordOutside = row?.evidence.recordOutside ?? false;
  useEffect(() => {
    setOutside(ask === "outside" && canRecordOutside);
    setHow("email");
    setOn(isoToday());
    setOutsideNote("");
  }, [personId, canRecordOutside, ask]);

  // With a reading, the reasons and the outside-contact form open in the bar at the bottom, which is longer than what is in view: bring all of it up.
  const bar = useRef<HTMLDivElement>(null);
  const outsideForm = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (choosing || outside) (bar.current ?? outsideForm.current)?.scrollIntoView?.({ block: "end" });
  }, [choosing, outside]);

  if (!row) {
    return (
      <OrbitPanel open={waiting != null} onClose={onClose} label={waiting ? `Evidence for ${waiting.name}` : "Evidence"}>
        {waiting ? <Head title={waiting.heading} onClose={onClose} /> : null}
        {waiting ? (
          <p role="status" className="border-t border-orbit-rule pt-4 text-[15px] text-orbit-text">
            {waiting.error ?? "Reading the evidence…"}
          </p>
        ) : null}
        {waiting?.error ? (
          <p>
            <Link href={waiting.href} className={cn(quiet, "-ml-1")}>
              Open the notice
            </Link>
          </p>
        ) : null}
      </OrbitPanel>
    );
  }
  const e = row.evidence;
  const d = e.decide;
  const offered = d.shortlist || d.snooze || d.setAside || d.back;
  const chosen = reasons.find((r) => r.id === reason) ?? null;
  const reading = e.reading;
  const writeFirst = row.next?.kind === "write" && row.next.primary;

  const whyNot = (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-[15px] font-semibold text-orbit-ink">Why is this not a fit?</legend>
      {reasons.map((r) => (
        <label key={r.id} className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2 text-[15px] text-orbit-ink">
          <input type="radio" name={`${id}-reason`} value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} className="mt-1 size-4 flex-none accent-[rgb(var(--orbit-blue))]" />
          <span>
            {r.label}
            {r.hint ? <span className="block text-[13px] text-orbit-muted">{r.hint}</span> : null}
          </span>
        </label>
      ))}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className={primary} disabled={pending || !chosen} onClick={() => (chosen ? onSetAside(row, chosen) : undefined)}>
          Set aside
        </button>
        <button type="button" className={quiet} onClick={() => setChoosing(false)}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
  const today = isoToday();
  const outsideButton = e.recordOutside ? (
    <button type="button" className={button} disabled={pending} aria-expanded={false} onClick={() => (setChoosing(false), setOutside(true))}>
      Contacted outside Prospera
    </button>
  ) : null;
  const outsideFields = (
    <fieldset ref={outsideForm} className="flex flex-col gap-1">
      <legend className="mb-1 text-[15px] font-semibold text-orbit-ink">How did you contact {row.firstName}?</legend>
      {OUTSIDE_WAYS.map((w) => (
        <label key={w} className="flex min-h-[44px] cursor-pointer items-center gap-3 py-2 text-[15px] text-orbit-ink">
          <input type="radio" name={`${id}-how`} value={w} checked={how === w} onChange={() => setHow(w)} className="size-4 flex-none accent-[rgb(var(--orbit-blue))]" />
          {OUTSIDE_WAY_LABEL[w]}
        </label>
      ))}
      <label htmlFor={`${id}-on`} className="mt-1 text-[14px] font-semibold text-orbit-ink">
        When
      </label>
      <input id={`${id}-on`} type="date" value={on} max={today} onChange={(ev) => setOn(ev.target.value)} className={cn(field, "max-w-[220px]")} />
      <label htmlFor={`${id}-outside-note`} className="mt-2 text-[14px] font-semibold text-orbit-ink">
        A note, if it helps
      </label>
      <textarea id={`${id}-outside-note`} value={outsideNote} maxLength={1000} onChange={(ev) => setOutsideNote(ev.target.value)} className={lines} aria-describedby={`${id}-outside-s`} />
      <p id={`${id}-outside-s`} className="text-[13px] text-orbit-muted">
        {row.firstName} moves to Asked, as after a message from Prospera{d.shortlist ? ", and is shortlisted on the way" : ""}. Nothing is sent.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className={primary} disabled={pending || !on || on > today} onClick={() => onRecordOutside(row, { how, on, note: outsideNote })}>
          Record
        </button>
        <button type="button" className={quiet} onClick={() => setOutside(false)}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
  const outsideOpen = outside && e.recordOutside;
  const decideNote = `${d.shortlist ? "Shortlisting queues this person on the notice in Outreach. Nothing is sent. " : ""}${d.back === "Undo shortlist" ? "Undo shortlist takes this person off the notice’s list in Outreach. Nothing has been sent to them. " : ""}A decision is the team’s own record. It never changes the assessment.`;
  const writeNote = e.write?.mode === "reply" ? "A reply is plain text. Their answer stays as it stands." : d.shortlist ? "Opens the message for you to read and edit. Sending it shortlists them too." : "Opens the message for you to read and edit. Nothing is sent until you press Send there.";

  return (
    <OrbitPanel open onClose={onClose} label={`Evidence for ${row.name}`}>
      <Head title={reading ? reading.question : `${row.name} and ${title}`} onClose={onClose} />

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-orbit-text">
        {reading ? null : <TierMark tier={row.tier} />}
        {row.tierNote ? <span className="text-orbit-amber">{row.tierNote}</span> : null}
        <span>
          <b className="font-semibold text-orbit-ink">{row.stateWord}</b>
          {row.stateNote ? <span className="text-orbit-muted"> · {row.stateNote}</span> : null}
        </span>
        {noticeUrl ? (
          <a href={noticeUrl} target="_blank" rel="noreferrer" className="text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
            {reading ? "Read the notice" : "Funder’s page"}
            <span aria-hidden="true"> ↗</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : null}
      </p>

      {reading ? (
        <ReadingView key={row.id} reading={reading} tier={row.tier} id={id} />
      ) : e.account ? (
        <Account account={e.account} reason={e.reason} rests={e.rests} id={id} />
      ) : (
        <>
        <section aria-labelledby={`${id}-for`} className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
          <h3 id={`${id}-for`} className={cn(overline, "text-orbit-mint")}>
            For
          </h3>
          <p className="text-[16px] leading-[1.5] text-orbit-ink">{e.reason}</p>
          {e.cited.length ? (
            <ol className="flex flex-col">
              {e.cited.map((c, i) => (
                <li key={`${c.title}-${i}`} className="flex gap-3 border-t border-orbit-rule py-2.5 text-[14px] first:border-t-0">
                  <span aria-hidden="true" className="w-4 flex-none pt-px font-orbit-mono text-[12px] text-orbit-muted">
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    {c.href ? (
                      <a href={c.href} target="_blank" rel="noreferrer" className="font-[560] text-orbit-ink underline decoration-orbit-line underline-offset-[3px] hover:text-orbit-ink hover:decoration-orbit-ink">
                        {c.title}
                        <span className="sr-only"> (opens the source)</span>
                      </a>
                    ) : (
                      <span className="font-[560] text-orbit-ink">{c.title}</span>
                    )}
                    <span className="block text-[13px] text-orbit-muted">{[c.kindWord, c.meta].filter(Boolean).join(" · ")}</span>
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
          <p className="text-[13px] text-orbit-muted">{e.rests}</p>
        </section>

        <section aria-labelledby={`${id}-against`} className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
          <h3 id={`${id}-against`} className={cn(overline, "text-orbit-amber")}>
            Against, or to check
          </h3>
          {e.against.length ? (
            <ul className="flex flex-col gap-1.5 text-[15px] text-orbit-text">
              {e.against.map((a) => (
                <li key={a} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[9px] size-1.5 flex-none rotate-45 bg-orbit-amber" />
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-orbit-muted">Nothing against it is on file.</p>
          )}
        </section>
        </>
      )}

      {reading ? null : (
        <>
      <section aria-labelledby={`${id}-decide`} className="flex flex-col gap-2.5 border-t border-orbit-rule pt-4">
        <h3 id={`${id}-decide`} className={cn(overline, "text-orbit-muted")}>
          Decide
        </h3>
        {offered ? (
          <>
            {!choosing ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {d.shortlist ? (
                  <button type="button" className={primary} disabled={pending} onClick={() => onShortlist(row)}>
                    Shortlist
                  </button>
                ) : null}
                {d.snooze ? (
                  <button type="button" className={button} disabled={pending} onClick={() => onSnooze(row)}>
                    Snooze
                  </button>
                ) : null}
                {d.setAside ? (
                  <button type="button" className={button} disabled={pending} aria-expanded={false} onClick={() => setChoosing(true)}>
                    Not a fit
                  </button>
                ) : null}
                {d.back ? (
                  <button type="button" className={button} disabled={pending} onClick={() => onBack(row)}>
                    {d.back}
                  </button>
                ) : null}
              </div>
            ) : (
              whyNot
            )}
            <p className="text-[13px] text-orbit-muted">{decideNote}</p>
          </>
        ) : (
          <p className="text-[14px] text-orbit-text">{e.undecidable ?? "There is nothing to decide here."}</p>
        )}
      </section>

      <section aria-labelledby={`${id}-write`} className="flex flex-col gap-2.5 border-t border-orbit-rule pt-4">
        <h3 id={`${id}-write`} className={cn(overline, "text-orbit-muted")}>
          {outsideOpen ? "Contacted outside Prospera" : "Write"}
        </h3>
        {outside && e.recordOutside ? (
          outsideFields
        ) : e.write ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <button type="button" className={writeFirst ? primary : button} onClick={() => onWrite(row)}>
                {e.write.label}
              </button>
              {outsideButton}
            </div>
            <p className="text-[13px] text-orbit-muted">
              {writeNote}
              {e.recordOutside ? " If you have already written or spoken to them yourself, record that instead." : ""}
            </p>
          </>
        ) : (
          <p className="text-[14px] text-orbit-text">{e.notWritable ?? "There is nobody to write to here."}</p>
        )}
      </section>
        </>
      )}

      <section aria-labelledby={`${id}-talk`} className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
        <h3 id={`${id}-talk`} className={cn(overline, "text-orbit-muted")}>
          The conversation so far
        </h3>
        {e.conversation.length ? (
          <ul className="flex flex-col gap-2.5">
            {e.conversation.map((c, i) => (
              <li key={`${c.head}-${i}`} className="text-[14px]">
                <span className="block font-orbit-mono text-[11.5px] uppercase tracking-[0.05em] text-orbit-muted">{c.head}</span>
                {c.body ? <span className="text-orbit-text">{c.body}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-orbit-muted">Nothing has been sent from Prospera or logged for this pair.</p>
        )}
        {e.undoOutside ? (
          <div className="flex flex-col gap-1">
            <div>
              <button type="button" className={button} disabled={pending} onClick={() => onUndoOutside(row)}>
                Undo contacted
              </button>
            </div>
            <p className="text-[13px] text-orbit-muted">You recorded this contact yourself. Undo puts {row.firstName} back at Shortlisted, with nothing sent.</p>
          </div>
        ) : null}
        {e.recordAnswer ? (
          !recording ? (
            <div className="flex flex-col gap-1">
              <div>
                <button type="button" className={button} disabled={pending} aria-expanded={false} onClick={() => setRecording(true)}>
                  Record their answer
                </button>
              </div>
              <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
                An answer by email reaches your inbox, not Prospera.
                <HelpMark about="What records itself" align="end">The two buttons in the message record themselves.</HelpMark>
              </p>
            </div>
          ) : (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-[15px] font-semibold text-orbit-ink">What did {row.firstName} say?</legend>
              {(Object.keys(ANSWER_WORD) as AnswerKind[]).map((k) => (
                <label key={k} className="flex min-h-[44px] cursor-pointer items-center gap-3 py-2 text-[15px] text-orbit-ink">
                  <input type="radio" name={`${id}-answer`} value={k} checked={answer === k} onChange={() => setAnswer(k)} className="size-4 flex-none accent-[rgb(var(--orbit-blue))]" />
                  {ANSWER_WORD[k]}
                </label>
              ))}
              <label htmlFor={`${id}-note`} className="mt-1 text-[14px] font-semibold text-orbit-ink">
                A note, if it helps
              </label>
              <textarea id={`${id}-note`} value={note} maxLength={1000} onChange={(ev) => setNote(ev.target.value)} className={lines} aria-describedby={`${id}-note-s`} />
              <p id={`${id}-note-s`} className="text-[13px] text-orbit-muted">
                Recording an answer tells the team, as it does from Outreach.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                <button type="button" className={primary} disabled={pending || !answer} onClick={() => (answer ? onRecordAnswer(row, answer, note) : undefined)}>
                  Record
                </button>
                <button type="button" className={quiet} onClick={() => setRecording(false)}>
                  Cancel
                </button>
              </div>
            </fieldset>
          )
        ) : null}
        {e.outreachHref ? (
          <p>
            <a href={e.outreachHref} className={quiet}>
              Open in Outreach
            </a>
          </p>
        ) : null}
      </section>

      {reading ? (
        <div ref={bar} data-reading="actions" className={cn("-mx-[clamp(16px,3vw,28px)] -mb-[26px] flex flex-col gap-2 rounded-b-xl border-t border-orbit-line bg-orbit-raised px-[clamp(16px,3vw,28px)] pb-4 pt-3.5", !choosing && !outsideOpen && "sticky bottom-0")}>
          {choosing ? (
            whyNot
          ) : outsideOpen ? (
            outsideFields
          ) : e.write || offered ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
              {e.write ? (
                <button type="button" className={writeFirst || !d.shortlist ? primary : button} onClick={() => onWrite(row)}>
                  {e.write.label}
                </button>
              ) : null}
              {d.shortlist ? (
                <button type="button" className={writeFirst ? button : primary} disabled={pending} onClick={() => onShortlist(row)}>
                  Shortlist
                </button>
              ) : null}
              {d.snooze ? (
                <button type="button" className={button} disabled={pending} onClick={() => onSnooze(row)}>
                  Snooze
                </button>
              ) : null}
              {d.setAside ? (
                <button type="button" className={button} disabled={pending} aria-expanded={false} onClick={() => setChoosing(true)}>
                  Not a fit
                </button>
              ) : null}
              {d.back ? (
                <button type="button" className={button} disabled={pending} onClick={() => onBack(row)}>
                  {d.back}
                </button>
              ) : null}
              {outsideButton}
            </div>
          ) : null}
          {choosing || outsideOpen ? null : (
            <p role="status" className="text-[13px] leading-[1.5] text-orbit-muted">
              {e.write ? writeNote : (e.notWritable ?? "There is nobody to write to here.")} {offered ? decideNote : (e.undecidable ?? "There is nothing to decide here.")}
            </p>
          )}
        </div>
      ) : null}
    </OrbitPanel>
  );
}
