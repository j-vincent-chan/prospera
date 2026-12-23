/**
 * The investigator's own page behind a personal link: one opportunity at a
 * time, each with three answers (spec section 10, plan PR 8). Pure.
 *
 * What this module is careful about, because the reader is not on the team:
 *
 *   - **Why them is safe to show.** The assessment was written for
 *     strategists and can be blunt. Nothing of it is carried here: not its
 *     reason, its gap, its tier or its score. On an invitation the page
 *     shows the strategist's own line to this person. Otherwise it shows
 *     the titles of the person's own records the assessment cites, under
 *     "Prospera connected this with".
 *   - **Nobody else's name.** The facts this module takes hold one
 *     investigator. The only other person named is the strategist who wrote
 *     to them.
 *   - **What it would take is stored facts only:** dates, the amount, the
 *     clinical trial rule, a limit for each institution. No advice.
 *   - **Every answer says what happens next, truthfully.** An answer to a
 *     message goes to the sender and their team. On anything else, only
 *     "Interested" is shared.
 */
import { calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { money } from "@/lib/orbit/opportunities/model";

export const ANSWERS = ["interested", "not_now", "not_for_me"] as const;
export type Answer = (typeof ANSWERS)[number];
export const ANSWER_WORD: Record<Answer, string> = { interested: "Interested", not_now: "Not now", not_for_me: "Not for me" };
export const isAnswer = (v: unknown): v is Answer => typeof v === "string" && (ANSWERS as readonly string[]).includes(v);

export const REASON_MAX = 500;
/** The most cards a page holds. */
export const MAX_CARDS = 20;
/** The most cited records shown on a card. */
export const MAX_CITED = 4;

/** The stored answer to a message, in this page's words. "pass" is the email's "Not this time". */
export const fromResponse = (r: string | null | undefined): Answer | null => (r === "interested" ? "interested" : r === "pass" ? "not_now" : r === "not_for_me" ? "not_for_me" : null);
export const toResponse: Record<Answer, "interested" | "pass" | "not_for_me"> = { interested: "interested", not_now: "pass", not_for_me: "not_for_me" };

export type CitedFact = { title: string; meta: string | null; kindWord: string };

export type InvitationFact = {
  /** The row an answer is written to. Never sent to the browser. */
  messageRecipientId: string;
  recipientId: string | null;
  itemId: string;
  senderName: string | null;
  sentAt: string;
  /** The strategist's own line to this person, where they wrote one. */
  line: string | null;
  answer: Answer | null;
  answeredAt: string | null;
  note: string | null;
};

export type PrivateFact = { answer: Answer; reason: string | null; answeredAt: string };

export type CardFacts = {
  opportunityId: string;
  notice: CatalogNotice;
  noticeUrl: string | null;
  invitation: InvitationFact | null;
  cited: CitedFact[];
  /** A published campus record that limits applications from the institution. */
  limited: { cap: number | null; internalDue: string | null } | null;
  /** What the person answered for themselves, when nobody had written to them about it. */
  own: PrivateFact | null;
};

export type InvestigatorFacts = {
  today: string;
  person: { name: string };
  /** The office that made the link. */
  office: string;
  cards: CardFacts[];
};

export type CardAnswer = { value: Answer; word: string; said: string; reason: string | null };

export type Card = {
  id: string;
  invited: boolean;
  from: string;
  overline: string;
  title: string;
  noticeUrl: string | null;
  why: { label: string; line: string | null; lead: string | null; cited: CitedFact[]; none: string | null };
  takes: string[];
  answer: CardAnswer | null;
  /** On an invitation: what they had answered for themselves before it was sent. */
  earlier: string | null;
  next: Record<Answer, string>;
  goesTo: string;
  reasonLabel: string;
};

export type InvestigatorPage = {
  name: string;
  office: string;
  overline: string;
  cards: Card[];
  empty: string | null;
  /** How many still wait for an answer. */
  waiting: number;
};

const firstOf = (name: string): string => name.trim().split(/\s+/)[0] || name;
const day = (iso: string): string => iso.slice(0, 10);

/** Pure. What the notice asks for, from stored facts only. */
export function takesOf(c: Pick<CardFacts, "notice" | "limited">, today: string): string[] {
  const n = c.notice;
  const out: string[] = [];
  // A letter date on or after the due date is not a first step; it is left out.
  if (n.loi && day(n.loi) >= today && (!n.due || day(n.loi) < day(n.due))) out.push(`A letter of intent is due ${shortDate(n.loi, today)}.`);
  if (n.due) {
    const days = calendarDaysBetween(today, n.due);
    out.push(`Applications are due ${shortDate(n.due, today)}, ${days === 0 ? "today" : `${countOf(days, "day")} from now`}.`);
  } else if (n.bucket === "forecasted") {
    out.push(n.opens ? `The sponsor expects to open this on ${shortDate(n.opens, today)}. No due date is published yet.` : "This is a forecast. No due date is published yet.");
  } else if (n.dueNote) {
    out.push(`${n.dueNote}.`);
  }
  if (n.ceiling != null) out.push(`The award is up to ${money(n.ceiling)}.`);
  if (n.trial === "required") out.push("A clinical trial is required.");
  else if (n.trial === "not_allowed") out.push("Clinical trials are not allowed.");
  else if (n.trial === "allowed") out.push("A clinical trial is allowed, and not required.");
  if (c.limited) {
    const cap = c.limited.cap;
    const limit = cap === 1 ? "Only one application can go in from the institution" : cap != null && cap > 1 ? `Only ${cap} applications can go in from the institution` : "The institution can send a limited number of applications";
    const due = c.limited.internalDue && day(c.limited.internalDue) >= today ? ` The campus deadline is ${shortDate(c.limited.internalDue, today)}.` : "";
    out.push(`${limit}, so the campus chooses who applies.${due}`);
  }
  return out;
}

function cardOf(c: CardFacts, facts: InvestigatorFacts): Card {
  const { today, office } = facts;
  const n = c.notice;
  const inv = c.invitation;
  const sender = inv ? inv.senderName?.trim() || null : null;
  const who = sender ?? office;
  const first = sender ? firstOf(sender) : office;
  const cited = c.cited.slice(0, MAX_CITED);

  const line = inv?.line?.trim() || null;
  const why: Card["why"] = line
    ? { label: sender ? `Why you, in ${first}’s words` : "Why you", line, lead: null, cited: [], none: null }
    : cited.length
      ? { label: "Why you", line: null, lead: "Prospera connected this with", cited, none: null }
      : { label: "Why you", line: null, lead: null, cited: [], none: "No record of yours is cited for this one." };

  let answer: CardAnswer | null = null;
  if (inv?.answer) {
    answer = { value: inv.answer, word: ANSWER_WORD[inv.answer], said: `You answered ${ANSWER_WORD[inv.answer]}${inv.answeredAt ? ` on ${shortDate(inv.answeredAt, today)}` : ""}. ${first} was told.`, reason: inv.note?.trim() || null };
  } else if (!inv && c.own) {
    const shared = c.own.answer === "interested";
    answer = { value: c.own.answer, word: ANSWER_WORD[c.own.answer], said: `You answered ${ANSWER_WORD[c.own.answer]} on ${shortDate(c.own.answeredAt, today)}. ${shared ? `${office} was told.` : "No one was told."}`, reason: shared ? null : c.own.reason?.trim() || null };
  }

  // Their own earlier answer, shown back to them when someone writes later. The sender is not shown it; only "Interested" was ever shared.
  const earlier =
    inv && !inv.answer && c.own
      ? `Before this was sent, you answered ${ANSWER_WORD[c.own.answer]} on ${shortDate(c.own.answeredAt, today)}. ${c.own.answer === "interested" ? `${office} was told then.` : `That stayed with you. ${first} has not seen it.`}`
      : null;

  return {
    id: c.opportunityId,
    invited: Boolean(inv),
    from: inv ? `${who} sent you this on ${shortDate(inv.sentAt, today)}` : "Prospera found this. No one has been told.",
    overline: [n.funder, ...n.ics, n.code].filter(Boolean).join(" · "),
    title: n.title,
    noticeUrl: c.noticeUrl,
    why,
    takes: takesOf(c, today),
    answer,
    earlier,
    next: inv
      ? { interested: `${first} is told today. Nothing is committed.`, not_now: `${first} is told. Nothing else happens.`, not_for_me: `${first} is told this one is not for you.` }
      : { interested: `${office} is told you are interested. Nothing is committed.`, not_now: "Kept for you. No one is told.", not_for_me: "Kept for you. No one is told." },
    goesTo: inv ? `Your answer goes to ${sender ? `${sender} and their team at ${office}` : office}, and to no one else.` : `“Interested” is shared with ${office}. “Not now” and “Not for me” are kept for you alone.`,
    reasonLabel: inv ? `A reason, if you like. ${first} will see it.` : "A reason, if you like. Only you will see it.",
  };
}

const rank = (c: CardFacts): number => {
  const answered = c.invitation ? Boolean(c.invitation.answer) : Boolean(c.own);
  return (answered ? 2 : 0) + (c.invitation ? 0 : 1);
};

/** Pure. The cards in the order shown: what was sent and waits first, then what Prospera found, then what is answered. */
export function orderCards(cards: readonly CardFacts[]): CardFacts[] {
  return [...cards].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r) return r;
    if (a.invitation && b.invitation) return b.invitation.sentAt.localeCompare(a.invitation.sentAt);
    return (a.notice.due ?? "9999").localeCompare(b.notice.due ?? "9999") || a.notice.title.localeCompare(b.notice.title);
  });
}

export function buildInvestigatorPage(facts: InvestigatorFacts): InvestigatorPage {
  const ordered = orderCards(facts.cards).slice(0, MAX_CARDS);
  const cards = ordered.map((c) => cardOf(c, facts));
  return {
    name: facts.person.name,
    office: facts.office,
    overline: `For you · ${countOf(cards.length, "opportunity", "opportunities")}`,
    cards,
    empty: cards.length ? null : `Nothing is waiting for you. When ${facts.office} sends you an opportunity, or Prospera finds one close to your work, it shows here.`,
    waiting: cards.filter((c) => !c.answer).length,
  };
}

/** Pure. The card an answer is for, or null when this person has no such card. An answer is taken only for a card on their own page. */
export function cardFor(facts: InvestigatorFacts, opportunityId: string): CardFacts | null {
  return orderCards(facts.cards).slice(0, MAX_CARDS).find((c) => c.opportunityId === opportunityId) ?? null;
}
