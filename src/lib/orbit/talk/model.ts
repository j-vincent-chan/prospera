/**
 * What an investigator and their office write to each other about a notice,
 * and the checklist they share on a pursuit (investigator plan, step 9).
 * Pure: rows in, what each side sees out.
 *
 *   - **A message waits for the other side** while it is the latest one and
 *     nobody there has answered it or said it needs no answer. Nothing says
 *     whether it was opened: opening a page records nothing.
 *   - **Each side sees the same words**, and only "you" differs.
 */
import { shortDate } from "@/lib/orbit/dates";
import { cardFor, type CardFacts, type InvestigatorFacts, wasTold } from "@/lib/orbit/investigator/model";
import { placeOf } from "@/lib/orbit/investigator/me-pursuits";
import { firstNameOf, fromLink, keyOf } from "@/lib/orbit/talk/words";

export type Side = "investigator" | "office";
export type MessageFact = { id: string; investigatorId: string; opportunityId: string; side: Side; author: string | null; to: string | null; body: string; at: string; settledAt: string | null };
export type TaskFact = { id: string; investigatorId: string; opportunityId: string; side: Side; author: string | null; body: string; at: string; doneAt: string | null; doneBy: string | null };

/** `none`: the database does not keep these. `unread`: it does, and could not be read just now. */
export type Talk = { state: "ready" | "none" | "unread"; messages: readonly MessageFact[]; tasks: readonly TaskFact[] };
export const NO_TALK: Talk = { state: "none", messages: [], tasks: [] };

export type TalkLine = { id: string; who: string; on: string; text: string; mine: boolean };
export type TalkTask = { id: string; text: string; done: boolean; /** Who added it, or who ticked it and when. */ by: string; canRemove: boolean };
export type TalkView = { lines: TalkLine[]; tasks: TalkTask[]; /** The message this side has not answered. */ waiting: string | null };

const byTime = (a: { at: string; id: string }, b: { at: string; id: string }): number => a.at.localeCompare(b.at) || a.id.localeCompare(b.id);

type About = { investigatorId: string; opportunityId: string };
const isAbout = (a: About) => (x: About): boolean => x.investigatorId === a.investigatorId && x.opportunityId === a.opportunityId;

/** Pure. One conversation and its checklist, as one side sees them. */
export function talkView(talk: Talk, about: About, side: Side, names: { person: string; office: string; today: string }): TalkView {
  const { today } = names;
  const messages = talk.messages.filter(isAbout(about)).sort(byTime);
  const last = messages[messages.length - 1];
  // On the office's side a colleague is named, not called "you": the page does not know who is looking.
  const who = (x: { side: Side; author: string | null }): string => (x.side === "investigator" ? (side === "investigator" ? "You" : x.author?.trim() || names.person) : (x.author?.trim() || names.office));
  return {
    lines: messages.map((m) => ({ id: m.id, who: who(m), on: shortDate(m.at.slice(0, 10), today), text: m.body, mine: m.side === side })),
    tasks: talk.tasks.filter(isAbout(about)).sort((a, b) => Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)) || byTime(a, b)).map((t) => ({
      id: t.id,
      text: t.body,
      done: Boolean(t.doneAt),
      by: t.doneAt ? `Done ${shortDate(t.doneAt.slice(0, 10), today)}${t.doneBy ? `, by ${side === "investigator" && (t.doneBy === names.person || t.doneBy === fromLink(names.person)) ? "you" : t.doneBy}` : ""}` : `Added by ${t.side === "investigator" && side === "investigator" ? "you" : who(t)}`,
      canRemove: t.side === side,
    })),
    waiting: last && last.side !== side && !last.settledAt ? last.id : null,
  };
}

export type Conversation = About & { last: MessageFact; waiting: boolean };

/** Pure. Every conversation in what was read: those waiting for this side first, the longest wait first, then the latest. */
export function conversationsOf(talk: Talk, side: Side): Conversation[] {
  const last = new Map<string, MessageFact>();
  for (const m of [...talk.messages].sort(byTime)) last.set(keyOf(m), m);
  return Array.from(last.values())
    .map((m) => ({ investigatorId: m.investigatorId, opportunityId: m.opportunityId, last: m, waiting: m.side !== side && !m.settledAt }))
    .sort((a, b) => Number(b.waiting) - Number(a.waiting) || (a.waiting ? byTime(a.last, b.last) : byTime(b.last, a.last)));
}

// ---------------------------------------------------------------------------
// The investigator's side
// ---------------------------------------------------------------------------

/** A conversation as the person's own pages draw it. */
export type MeTalk = { view: TalkView; /** Whom the box writes to: "Fixtures" or the office. */ to: string; /** Who will read it, said before it is sent. */ seen: string; /** A checklist is kept on what they pursue. */ tasks: boolean };
/** One on Today, with the notice's title. */
export type MeTalkRow = MeTalk & { id: string; title: string; on: string; waiting: boolean; /** The opportunity still has a page here. */ onPages: boolean };

/** The strategist who wrote to them about it, if one did. Otherwise a message goes to the whole office. */
export const strategistOf = (c: CardFacts | null | undefined): string | null => c?.invitation?.senderName?.trim() || null;

/** Pure. The notice on this person's pages, closed ones they answered included. */
export const heldBy = (facts: InvestigatorFacts, opportunityId: string): CardFacts | null => cardFor(facts, opportunityId) ?? facts.kept?.find((c) => c.opportunityId === opportunityId) ?? null;

/** Pure. Null where messages are not kept, or could not be read. */
export function meTalkOf(talk: Talk, me: string, facts: InvestigatorFacts, opportunityId: string): MeTalk | null {
  if (talk.state !== "ready") return null;
  const { office, person, today } = facts;
  const c = heldBy(facts, opportunityId);
  const sender = strategistOf(c);
  const view = talkView(talk, { investigatorId: me, opportunityId }, "investigator", { person: person.name, office, today });
  const told = Boolean(c && (c.invitation || c.asked || (c.own && wasTold(c.own)))) || view.lines.length > 0;
  const readers = sender ? `${sender} and the rest of ${office} can read it.` : `Everyone at ${office} can read it.`;
  return { view, to: sender ? firstNameOf(sender) : office, seen: told ? readers : `${readers} It tells them you are looking at this opportunity.`, tasks: Boolean(c && placeOf(c) === "yes") };
}

/** Pure. Every conversation the person has, for Today: also about something their pages no longer hold. */
export function meTalkRows(talk: Talk, me: string, facts: InvestigatorFacts, titles: ReadonlyMap<string, string>): MeTalkRow[] {
  // The read is already this person's alone. Asked again here, so that no caller can show anyone else's.
  const mine = { ...talk, messages: talk.messages.filter((m) => m.investigatorId === me) };
  return conversationsOf(mine, "investigator").flatMap((v) => {
    const t = meTalkOf(talk, me, facts, v.opportunityId);
    const title = heldBy(facts, v.opportunityId)?.notice.title ?? titles.get(v.opportunityId) ?? "An opportunity no longer listed";
    return t ? [{ ...t, id: v.opportunityId, title, on: shortDate(v.last.at.slice(0, 10), facts.today), waiting: v.waiting, onPages: cardFor(facts, v.opportunityId) != null }] : [];
  });
}

// ---------------------------------------------------------------------------
// The office's side
// ---------------------------------------------------------------------------

export type OfficeTalk = { investigatorId: string; opportunityId: string; name: string; title: string; view: TalkView; waiting: boolean; /** The day of the latest message. */ on: string; /** The strategist it was addressed to. Null: the whole office. */ to: string | null; preview: string; /** They have pages here, so an answer reaches them. */ reaches: boolean };

const PREVIEW = 140;
/** Pure. */
export const previewOf = (body: string): string => { const t = body.replace(/\s+/g, " ").trim(); return t.length <= PREVIEW ? t : `${t.slice(0, PREVIEW).replace(/\s+\S*$/, "")}…`; };

/**
 * Pure. The conversation beside each pursuit, by person and notice. One with
 * nothing in it yet is there only for someone it would reach.
 */
export function pursuitTalks(desk: { state: Talk["state"]; talks: readonly OfficeTalk[]; reachable: ReadonlySet<string>; talk: Talk }, rows: ReadonlyArray<About & { name: string; title: string }>, names: { office: string; today: string }): Record<string, OfficeTalk> {
  if (desk.state !== "ready") return {};
  const begun = new Map(desk.talks.map((t) => [keyOf(t), t]));
  const out: Record<string, OfficeTalk> = {};
  for (const r of rows) {
    const reaches = desk.reachable.has(r.investigatorId);
    const view = talkView(desk.talk, r, "office", { person: r.name, ...names });
    const t = begun.get(keyOf(r)) ?? (reaches || view.tasks.length ? { investigatorId: r.investigatorId, opportunityId: r.opportunityId, name: r.name, title: r.title, view, waiting: false, on: "", to: null, preview: "", reaches } : null);
    if (t) out[keyOf(r)] = t;
  }
  return out;
}

/** Pure. */
export function officeTalks(talk: Talk, known: { people: ReadonlyMap<string, string>; titles: ReadonlyMap<string, string>; reachable: ReadonlySet<string>; office: string; today: string }): OfficeTalk[] {
  return conversationsOf(talk, "office").map((v) => {
    const name = known.people.get(v.investigatorId) ?? "An investigator";
    return {
      investigatorId: v.investigatorId,
      opportunityId: v.opportunityId,
      name,
      title: known.titles.get(v.opportunityId) ?? "An opportunity no longer listed",
      view: talkView(talk, v, "office", { person: name, office: known.office, today: known.today }),
      waiting: v.waiting,
      on: shortDate(v.last.at.slice(0, 10), known.today),
      to: v.last.side === "investigator" ? v.last.to : null,
      preview: previewOf(v.last.body),
      reaches: known.reachable.has(v.investigatorId),
    };
  });
}
