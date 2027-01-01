/**
 * An investigator's Pursuits (spec section 11, plan PR 10). Pure.
 *
 * What they said yes to, where each stands, what was said, and what they
 * put off ("Later"). All of it is read from what their own page already
 * holds. Nothing here is invented: the next step is the stage Outreach
 * records, in a sentence, and the conversation is the message they were
 * sent and the answers they gave, with the days those were recorded.
 *
 * Email does not arrive in the app, so the conversation cannot show a reply
 * someone wrote by email, and this page does not offer to send one.
 */
import { calendarDaysBetween, shortDate } from "@/lib/orbit/dates";
import { ANSWER_WORD, orderCards, type Answer, type CardFacts, type InvestigatorFacts, type PursuitStage, wasTold } from "@/lib/orbit/investigator/model";

export type ThreadLine = { who: string; on: string; text: string; mine: boolean };

export type Pursuit = {
  id: string;
  title: string;
  next: string;
  meta: string;
  thread: ThreadLine[];
  /** How to write to the person helping, in a sentence. */
  write: string;
};

export type LaterRow = { id: string; title: string; said: string; reason: string | null; meta: string };

export type PursuitsPage = { yes: Pursuit[]; later: LaterRow[]; empty: string | null };

const firstOf = (name: string): string => name.trim().split(/\s+/)[0] || name;

const STAGE_NEXT: Record<PursuitStage, (office: string) => string> = {
  pursuing: (office) => `${office} has this marked as being developed with you.`,
  submitted: () => "This is recorded as submitted.",
  outcome: (office) => `An outcome is recorded with ${office}.`,
  parked: (office) => `${office} has set this aside for now.`,
  closed: (office) => `${office} closed this for this round.`,
};

/** What they answered on a card, wherever it was recorded. */
export function answerOf(c: CardFacts): { value: Answer; on: string | null; note: string | null; shared: boolean } | null {
  if (c.invitation) return c.invitation.answer ? { value: c.invitation.answer, on: c.invitation.answeredAt, note: c.invitation.note?.trim() || null, shared: true } : null;
  if (c.asked) return { value: c.asked.answer, on: c.asked.on, note: c.asked.note?.trim() || null, shared: true };
  if (c.own) return { value: c.own.answer, on: c.own.answeredAt, note: c.own.answer === "interested" ? null : c.own.reason?.trim() || null, shared: wasTold(c.own) };
  return null;
}

function metaOf(c: CardFacts, today: string, helper: string | null): string {
  const n = c.notice;
  const due = n.due ? `Application due ${shortDate(n.due, today)} · ${(() => { const d = calendarDaysBetween(today, n.due); return d === 0 ? "today" : d === 1 ? "1 day" : `${d} days`; })()}` : n.dueNote;
  return [due, helper ? `${helper} is helping` : null].filter(Boolean).join(" · ");
}

type Seen = Pick<InvestigatorFacts, "today" | "office">;

/** Pure. What they put off, in a sentence that says who was told. */
export function laterOf(c: CardFacts, { today, office }: Seen): LaterRow {
  const a = answerOf(c)!;
  const sender = c.invitation?.senderName?.trim() || null;
  const day = a.on ? shortDate(a.on, today) : null;
  return { id: c.opportunityId, title: c.notice.title, said: `You said Not now${day ? ` on ${day}` : ""}. ${a.shared ? `${sender ? firstOf(sender) : office} was told.` : "No one was told."}`, reason: a.note, meta: metaOf(c, today, null) };
}

/** Pure. Where one pursuit stands and what was said about it. Their own line is there only where they answered here. */
export function pursuitOf(c: CardFacts, { today, office }: Seen): Pursuit {
  const a = answerOf(c);
  const inv = c.invitation;
  const sender = inv?.senderName?.trim() || null;
  const first = sender ? firstOf(sender) : office;

  const thread: ThreadLine[] = [];
  if (inv) thread.push({ who: sender ?? office, on: shortDate(inv.sentAt, today), text: inv.line?.trim() || "Sent you this opportunity.", mine: false });
  if (a) thread.push({ who: "You", on: a.on ? shortDate(a.on, today) : "", text: a.note ?? (c.asked && a.value === "interested" ? "Interested. I found this by searching." : `${ANSWER_WORD[a.value]}.`), mine: true });

  return {
    id: c.opportunityId,
    title: c.notice.title,
    next: c.stage ? STAGE_NEXT[c.stage](office) : inv ? `${first} has your answer. Nothing is committed, and no next step is recorded yet.` : a && !a.shared ? `You have not told ${office}, so nobody will write to you about it.` : `${office} was told. Nobody has written to you about it yet.`,
    meta: metaOf(c, today, sender),
    thread,
    write: inv ? `To write to ${first}, reply to the message ${first} sent you.` : a && !a.shared ? `To hear from ${office}, change your answer and turn on “Tell ${office}”.` : `${office} will write to you by email.`,
  };
}

/** Pure. */
export function buildPursuits(facts: InvestigatorFacts): PursuitsPage {
  const yes: Pursuit[] = [];
  const later: LaterRow[] = [];
  for (const c of orderCards(facts.cards)) {
    const value = answerOf(c)?.value;
    if (value === "not_now") later.push(laterOf(c, facts));
    else if (value === "interested") yes.push(pursuitOf(c, facts));
  }
  return { yes, later, empty: yes.length || later.length ? null : "Nothing yet. When you say you are interested in something, it shows here with what happens next." };
}
