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
 *     message goes to the sender and their team. On anything else the person
 *     chooses, with one switch, whether the office is told (`tell`).
 */
import { addDays, calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import type { CheckAnswers } from "@/lib/orbit/investigator/plan";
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

export type PrivateFact = {
  answer: Answer;
  reason: string | null;
  answeredAt: string;
  /** With "Not for me": they said it is outside their work. Private, and used only to order their own page. */
  outside?: boolean;
  /** Whether they chose to tell the office. Null or absent where they answered before that could be chosen. */
  told?: boolean | null;
};

/** Pure. Whether the office was told of an answer to something nobody sent. Before it could be chosen, "Interested" was shared and nothing else. */
export const wasTold = (own: Pick<PrivateFact, "answer" | "told">): boolean => own.told ?? own.answer === "interested";

/** They found the notice by searching from their own page and said they are interested. The office was told then. */
export type AskedFact = {
  /** The row the answer lives on. Never sent to the browser. */
  recipientId: string;
  itemId: string;
  /** When they last answered. */
  on: string;
  /** "Interested" when they asked; another answer if they changed it since. */
  answer: Answer;
  note: string | null;
};

/** Where the office has taken it since they said yes, as Outreach records it. */
export type PursuitStage = "pursuing" | "submitted" | "outcome" | "parked" | "closed";
export const isPursuitStage = (v: unknown): v is PursuitStage => v === "pursuing" || v === "submitted" || v === "outcome" || v === "parked" || v === "closed";

/**
 * The numbers of the person's own records a match cites: papers by PubMed
 * number, awards by NIH number, studies by registry number. They light up
 * those records on My research and stay on the server otherwise: no card
 * carries them.
 */
export type CitedNumbers = { pmids: string[]; awards: string[]; trials: string[] };

export type CardFacts = {
  opportunityId: string;
  notice: CatalogNotice;
  noticeUrl: string | null;
  invitation: InvitationFact | null;
  cited: CitedFact[];
  numbers?: CitedNumbers;
  /** A published campus record that limits applications from the institution. */
  limited: { cap: number | null; internalDue: string | null } | null;
  /** What the person answered for themselves, when nobody had written to them about it. */
  own: PrivateFact | null;
  /** Set when they asked about it themselves, after searching. */
  asked?: AskedFact | null;
  stage?: PursuitStage | null;
  /** When the office last recorded the stage. */
  stageOn?: string | null;
  /** The person's own plan for it, laid on by `plan.ts`. Absent wherever plans are not kept. `due`: the day they asked for it back has come. */
  plan?: { /** Null where bookmarks could not be read: none is offered. */ saved: boolean | null; checks: CheckAnswers; back: string | null; due: boolean };
};

export type InvestigatorFacts = {
  today: string;
  person: { name: string };
  /** The office that made the link. */
  office: string;
  cards: CardFacts[];
  /**
   * Answered, and no longer on the page: the notice has closed, or is not
   * found for them now. Read for Pursuits alone, and not one of the cards:
   * nothing here can be answered, counted or searched.
   */
  kept?: CardFacts[];
};

export type CardAnswer = { value: Answer; word: string; said: string; reason: string | null; /** They marked it outside their work. */ outside: boolean };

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
  /** Why this one is shown after the others, when an earlier answer moved it. */
  later: string | null;
  /** Every answer on this card goes to the office: someone sent it, or the person asked about it themselves. */
  shared: boolean;
  /** "Outside my work" can be said here: only on something nobody sent. Never shared, whoever is told of the answer. */
  canMarkOutside: boolean;
  /** The switch over an answer to something nobody sent: whether the office is told. `on` is how it stands now. Null where every answer goes to the office. */
  tell: { label: string; on: boolean } | null;
  /** Who an answer goes to, where that is not theirs to choose. */
  goesTo: string | null;
  reasonLabel: string;
  /** Present only where the person's own plans are kept. */
  plan?: CardPlan;
};

export type CardPlan = {
  /** They bookmarked it, which their office can see. Null where a bookmark is not offered. */
  saved: boolean | null;
  /** The day it comes back, while "Not now" is their answer. */
  back: string | null;
  backSaid: string | null;
  due: boolean;
  /** The days that can be chosen with "Not now", and who will see the one chosen. Null where none is left before it is due. */
  offer: { min: string; max: string; seen: string } | null;
  /** The answer is theirs alone, so it can be taken back as if it was never given. */
  canTakeBack: boolean;
};

export type InvestigatorPage = {
  name: string;
  office: string;
  cards: Card[];
  empty: string | null;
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
  } else if (n.rolling) {
    out.push("Applications are accepted at any time. There is no deadline.");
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

function cardOf(c: CardFacts, facts: InvestigatorFacts, moved: ReadonlyMap<string, string> = new Map()): Card {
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
    answer = { value: inv.answer, word: ANSWER_WORD[inv.answer], said: `You answered ${ANSWER_WORD[inv.answer]}${inv.answeredAt ? ` on ${shortDate(inv.answeredAt, today)}` : ""}. ${first} was told.`, reason: inv.note?.trim() || null, outside: false };
  } else if (!inv && c.asked) {
    const a = c.asked.answer;
    answer = { value: a, word: ANSWER_WORD[a], said: a === "interested" ? `You found this by searching and said you are interested on ${shortDate(c.asked.on, today)}. ${office} was told.` : `You found this by searching. You changed your answer to ${ANSWER_WORD[a]} on ${shortDate(c.asked.on, today)}. ${office} was told.`, reason: c.asked.note?.trim() || null, outside: false };
  } else if (!inv && c.own) {
    const shared = wasTold(c.own);
    answer = { value: c.own.answer, word: ANSWER_WORD[c.own.answer], said: `You answered ${ANSWER_WORD[c.own.answer]} on ${shortDate(c.own.answeredAt, today)}. ${shared ? `${office} was told.` : "No one was told."}`, reason: c.own.answer === "interested" ? null : c.own.reason?.trim() || null, outside: c.own.answer === "not_for_me" && c.own.outside === true };
  }

  // Their own earlier answer, shown back to them when someone writes later.
  const earlier =
    inv && !inv.answer && c.own
      ? `Before this was sent, you answered ${ANSWER_WORD[c.own.answer]} on ${shortDate(c.own.answeredAt, today)}. ${wasTold(c.own) ? `${office} was told then.` : `That stayed with you. ${first} has not seen it.`}`
      : null;

  return {
    id: c.opportunityId,
    invited: Boolean(inv),
    from: inv ? `${who} sent you this on ${shortDate(inv.sentAt, today)}` : c.asked ? "You found this by searching." : "Prospera found this. No one has been told.",
    overline: [n.funder, ...n.ics, n.code].filter(Boolean).join(" · "),
    title: n.title,
    noticeUrl: c.noticeUrl,
    why,
    takes: takesOf(c, today),
    answer,
    earlier,
    later: moved.get(c.opportunityId) ?? null,
    shared: Boolean(inv || c.asked),
    canMarkOutside: !inv && !c.asked,
    tell: inv || c.asked ? null : { label: `Tell ${office}`, on: c.own ? wasTold(c.own) : true },
    goesTo: inv ? `Your answer goes to ${sender ? `${sender} and their team at ${office}` : office}, and to no one else.` : c.asked ? `You told ${office} you are interested, so a change of answer goes to ${office} too, and to no one else.` : null,
    reasonLabel: inv ? `A reason, if you like. ${first} will see it.` : c.asked ? `A reason, if you like. ${office} will see it.` : "A reason, if you like. Only you will see it.",
    ...(c.plan ? { plan: planOf(c, answer, first, today) } : {}),
  };
}

/** The furthest ahead something can be brought back. */
export const BACK_DAYS_MAX = 730;

/** Pure. The days something can be brought back on: after today and before it is due. Null where there is none left. */
export function backWindow(c: Pick<CardFacts, "notice" | "limited">, today: string): { min: string; max: string } | null {
  const campus = c.limited?.internalDue?.slice(0, 10) ?? null;
  const due = campus && campus >= today ? campus : (c.notice.due?.slice(0, 10) ?? null);
  const min = addDays(today, 1);
  const last = addDays(today, BACK_DAYS_MAX);
  const max = due && due >= today && addDays(due, -1) < last ? addDays(due, -1) : last;
  return c.notice.bucket !== "closed" && min <= max ? { min, max } : null;
}

function planOf(c: CardFacts, answer: CardAnswer | null, first: string, today: string): CardPlan {
  const { saved, back, due } = c.plan!;
  const days = backWindow(c, today);
  return {
    saved,
    back,
    backSaid: back ? (due ? `You asked for it back on ${shortDate(back, today)}.` : `It comes back to Today on ${shortDate(back, today)}.`) : null,
    due,
    // On what someone sent, they are told of the answer, and the day is part of it. On anything else it stays with the person.
    offer: days ? { ...days, seen: c.invitation ? `${first} will see this day with your answer.` : "Only you will see this day." } : null,
    canTakeBack: Boolean(!c.invitation && !c.asked && c.own && !wasTold(c.own)),
  };
}

const rank = (c: CardFacts): number => {
  // What they asked to have back stands with what is still open.
  const answered = !c.plan?.due && (c.invitation ? Boolean(c.invitation.answer) : Boolean(c.own || c.asked));
  return (answered ? 2 : 0) + (c.invitation ? 0 : 1);
};

const recordKey = (c: CitedFact): string => `${c.kindWord}:${c.title.trim().toLowerCase()}`;

/** One thing learned from an answer: the notice they called outside their work, and the found cards it moved later. */
export type Learned = { opportunityId: string; title: string; moved: string[] };

/**
 * Pure. What "outside my work" moves (spec section 10). The stored facts do
 * not say which theme a match rests on, so "the same theme" is read as
 * "rests on the same records of yours": a found, unanswered card that cites
 * a record the outside one cited. Something a person sent is never moved.
 */
export function learnedFrom(cards: readonly CardFacts[]): Learned[] {
  const out: Learned[] = [];
  for (const c of cards) {
    if (c.invitation || c.asked || c.own?.answer !== "not_for_me" || !c.own.outside) continue;
    const keys = new Set(c.cited.map(recordKey));
    const moved = cards.filter((o) => o !== c && !o.invitation && !o.asked && !o.own && o.cited.some((x) => keys.has(recordKey(x)))).map((o) => o.opportunityId);
    out.push({ opportunityId: c.opportunityId, title: c.notice.title, moved });
  }
  return out;
}

/** Pure. For each card moved later, the sentence that says why. */
function movedWhy(cards: readonly CardFacts[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of learnedFrom(cards)) for (const id of l.moved) if (!out.has(id)) out.set(id, `Shown later because you said “${l.title}” was outside your work, and this rests on the same record of yours. You can clear that under My research.`);
  return out;
}

/** Pure. The cards in the order shown: what was sent and waits first, then what Prospera found, then what is answered. Found cards an "outside my work" answer moved come after the other found ones. */
export function orderCards(cards: readonly CardFacts[]): CardFacts[] {
  const moved = movedWhy(cards);
  return [...cards].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r) return r;
    const m = Number(moved.has(a.opportunityId)) - Number(moved.has(b.opportunityId));
    if (m) return m;
    if (a.invitation && b.invitation) return b.invitation.sentAt.localeCompare(a.invitation.sentAt);
    return (a.notice.due ?? "9999").localeCompare(b.notice.due ?? "9999") || a.notice.title.localeCompare(b.notice.title);
  });
}

export function buildInvestigatorPage(facts: InvestigatorFacts): InvestigatorPage {
  const ordered = orderCards(facts.cards).slice(0, MAX_CARDS);
  const moved = movedWhy(facts.cards);
  const cards = ordered.map((c) => cardOf(c, facts, moved));
  return {
    name: facts.person.name,
    office: facts.office,
    cards,
    empty: cards.length ? null : `Nothing is waiting for you. When ${facts.office} sends you an opportunity, or Prospera finds one close to your work, it shows here.`,
  };
}

/** Pure. The card an answer is for, or null when this person has no such card. An answer is taken only for a card on their own page. */
export function cardFor(facts: InvestigatorFacts, opportunityId: string): CardFacts | null {
  return orderCards(facts.cards).slice(0, MAX_CARDS).find((c) => c.opportunityId === opportunityId) ?? null;
}
