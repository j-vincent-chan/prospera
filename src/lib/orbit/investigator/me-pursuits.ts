/**
 * An investigator's Pursuits in the redesigned view (investigator plan,
 * step 4). Pure.
 *
 * The words are `pursuits.ts`'s. What this adds is the stage as a line of
 * four, the dates, and what the older page lost: a notice that has closed
 * stays here, so an application sent in is still found after its deadline.
 *
 *   - **The stages are the ones Outreach records**, and no others: they said
 *     yes, it is being developed, it was submitted, an outcome is on file.
 *     Set aside, closed for this round and an outcome are said in words, with
 *     no line drawn: how far it had got is not recorded, and an outcome can
 *     be that nothing was sent in.
 *   - **An answer given another way still counts.** Where the office wrote
 *     to them and has recorded a stage, the pursuit is here even if they
 *     answered by email, and it says whose record that is.
 *   - **The office's own notes stay with the office:** its next step, its
 *     note on the stage, and which outcome it recorded are not read.
 */
import { shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import { cardFor, type CardFacts, type InvestigatorFacts, type PursuitStage } from "@/lib/orbit/investigator/model";
import { answerOf, laterOf, pursuitOf, type LaterRow, type ThreadLine } from "@/lib/orbit/investigator/pursuits";
import { noticeStanding } from "@/lib/orbit/opportunities/catalog";
import { money } from "@/lib/orbit/opportunities/model";
import { timingOf } from "@/lib/orbit/opportunity/model";
import { RUNUP_DAYS } from "@/lib/orbit/runup";

export type StageStep = { label: string; state: "done" | "now" | "ahead" };
export type DateRow = { label: string; value: string; note: string | null; warn: boolean };

export type MePursuit = {
  id: string;
  title: string;
  /** Sponsor, kind of award, amount. */
  source: string;
  stage: { word: string; tone: "active" | "sent" | "aside" };
  /** Null where it was set aside or closed, or has an outcome: how far it had got is not known here. */
  steps: StageStep[] | null;
  /** Where it stands, in a sentence. */
  stands: string;
  /** What else is true of where it stands. */
  notes: string[];
  /** One date for the list. */
  when: string;
  dates: DateRow[];
  thread: ThreadLine[];
  write: string;
  noticeUrl: string | null;
  /** The opportunity still has a page here, where the answer can be changed. */
  hasPage: boolean;
};

export type MeLater = LaterRow & { noticeUrl: string | null; hasPage: boolean; /** When it comes back to Today, where they chose a day. */ back: string | null };
export type MePursuits = { office: string; pursuits: MePursuit[]; later: MeLater[]; /** A day to bring something back can be chosen. */ backs: boolean };

const STEPS = ["Interested", "In development", "Submitted", "Outcome"] as const;
const AT: Partial<Record<PursuitStage, number>> = { pursuing: 1, submitted: 2, outcome: 3 };
const ASIDE: Partial<Record<PursuitStage, string>> = { parked: "Set aside", closed: "Closed for this round" };
const day = (iso: string): string => iso.slice(0, 10);

/** Pure. Whether it is something they are pursuing, something they put off, or neither. */
export function placeOf(c: CardFacts): "yes" | "later" | null {
  const a = answerOf(c);
  if (a?.value === "interested") return "yes";
  // Sent in is sent in, whatever was answered here before or since.
  if (c.stage === "submitted" || c.stage === "outcome") return "yes";
  // No answer here, and the office wrote to them and moved it on: they answered another way.
  if (c.stage && !a && c.invitation) return "yes";
  // The office recorded it as going ahead after a "no" here: the later word stands.
  if (c.stage === "pursuing" && a?.on && c.stageOn && c.stageOn > a.on) return "yes";
  return a?.value === "not_now" ? "later" : null;
}

const sentIn = (c: CardFacts): boolean => c.stage === "submitted" || c.stage === "outcome";

/** What a closed listing says. A listing the sponsor still has open is not called closed. */
function closedWord(c: CardFacts): string {
  return noticeStanding(c.notice).source === "open" ? "Dates need checking" : (c.notice.dueNote ?? "Closed");
}

function datesOf(c: CardFacts, today: string, calendar: HolidayCalendar): { when: string; dates: DateRow[]; on: string } {
  const n = c.notice;
  const closed = n.bucket === "closed";
  const counted = !closed && !sentIn(c) && !(c.stage && c.stage in ASIDE);
  const dates: DateRow[] = [];
  const left = (iso: string): string => { const d = workingDaysBetween(today, iso, calendar); return `${d} working ${d === 1 ? "day" : "days"} left`; };
  const internal = c.limited?.internalDue ? day(c.limited.internalDue) : null;
  const t = timingOf(n, internal, today, calendar);
  const short = counted && t.slack != null && t.slack < 0;
  const usual = counted && t.working != null ? `usually takes ${RUNUP_DAYS[t.size]}` : null;

  if (internal) dates.push({ label: "Campus deadline", value: shortDate(internal, today), note: internal < today ? "Passed" : counted ? [left(internal), t.internal ? usual : null].filter(Boolean).join(", ") : null, warn: t.internal && short });
  const letter = n.loi != null && n.loi === n.due;
  if (n.loi && !letter) dates.push({ label: "Letter of intent", value: shortDate(n.loi, today), note: day(n.loi) < today ? "Passed" : counted ? left(day(n.loi)) : null, warn: false });
  const due = letter ? "Letter of intent" : n.bucket === "forecasted" ? "Expected due date" : "Application due";
  if (closed) dates.push({ label: "Applications", value: closedWord(c), note: noticeStanding(n).source === "open" ? "The sponsor still lists it as open." : null, warn: false });
  else if (n.due) dates.push({ label: due, value: shortDate(n.due, today), note: day(n.due) < today ? "Passed" : counted ? [left(day(n.due)), t.internal ? null : usual].filter(Boolean).join(", ") : null, warn: !t.internal && short });
  else dates.push({ label: "Application due", value: n.dueNote ?? "No date on file", note: null, warn: false });

  const control = !closed && t.control && day(t.control) >= today ? day(t.control) : null;
  const when = sentIn(c) && c.stageOn ? `Recorded ${shortDate(c.stageOn, today)}` : control ? `${t.internal ? "Campus deadline" : due === "Application due" ? "Due" : due} ${shortDate(control, today)}${counted ? ` · ${t.working} working ${t.working === 1 ? "day" : "days"}` : ""}` : closed ? closedWord(c) : (n.dueNote ?? "No date on file");
  return { when, dates, on: control ?? "9999" };
}

/** Pure. */
export function buildMePursuits(facts: InvestigatorFacts, calendar: HolidayCalendar): MePursuits {
  const { today, office } = facts;
  const all = [...facts.cards, ...(facts.kept ?? [])];
  const hasPage = (c: CardFacts) => cardFor(facts, c.opportunityId) != null;

  const pursuits = all
    .filter((c) => placeOf(c) === "yes")
    .map((c) => {
      const base = pursuitOf(c, facts);
      const { when, dates, on } = datesOf(c, today, calendar);
      const n = c.notice;
      const at = c.stage ? (AT[c.stage] ?? null) : 0;
      const aside = c.stage ? ASIDE[c.stage] : undefined;
      const notes: string[] = [];
      if (c.stage && c.stageOn) notes.push(`Recorded ${shortDate(c.stageOn, today)}.`);
      if (answerOf(c)?.value !== "interested") notes.push("Your yes was not given on these pages. This is here because your office recorded it.");
      if (!sentIn(c) && !aside && n.bucket === "closed") notes.push(noticeStanding(n).source === "open" ? "The dates on the sponsor’s listing need checking." : "Applications have closed, and nothing is recorded as submitted.");
      const row: MePursuit = {
        id: c.opportunityId,
        title: n.title,
        source: [n.funder, ...n.ics, n.code ?? n.mechanism, n.ceiling != null ? `Up to ${money(n.ceiling)}` : null].filter(Boolean).join(" · "),
        stage: { word: aside ?? STEPS[at!]!, tone: aside ? "aside" : sentIn(c) ? "sent" : "active" },
        steps: at == null || c.stage === "outcome" ? null : STEPS.map((label, i) => ({ label, state: i < at ? "done" : i === at ? "now" : "ahead" })),
        stands: base.next,
        notes,
        when,
        dates,
        thread: base.thread,
        // Nothing more is promised on what the office has already taken further or set aside.
        write: c.stage && !c.invitation ? `${office} writes to you by email.` : base.write,
        noticeUrl: c.noticeUrl,
        hasPage: hasPage(c),
      };
      return { row, rank: aside ? 2 : sentIn(c) ? 1 : 0, on, stageOn: c.stageOn ?? "" };
    })
    // Still to be sent in first, by date; then what was sent in, the latest record first; then what was set aside.
    .sort((a, b) => a.rank - b.rank || (a.rank === 0 ? a.on.localeCompare(b.on) : b.stageOn.localeCompare(a.stageOn)) || a.row.title.localeCompare(b.row.title))
    .map((x) => x.row);

  const later = all
    .filter((c) => placeOf(c) === "later")
    .sort((a, b) => Number(a.notice.bucket === "closed") - Number(b.notice.bucket === "closed") || (answerOf(b)!.on ?? "").localeCompare(answerOf(a)!.on ?? "") || a.notice.title.localeCompare(b.notice.title))
    .map((c) => ({ ...laterOf(c, facts), noticeUrl: c.noticeUrl, hasPage: hasPage(c), back: c.plan?.back && c.notice.bucket !== "closed" ? (c.plan.due ? "It is back on Today." : `It comes back to Today on ${shortDate(c.plan.back, today)}.`) : null }));

  return { office, pursuits, later, backs: all.some((c) => c.plan) };
}
