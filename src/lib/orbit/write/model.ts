/**
 * The composer: one message to one or several people about one notice (spec
 * section 6). Pure: the records in, what the panel shows out. No database, no
 * clock, and nothing is sent from here.
 *
 * It starts from the same records as the opportunity page (`PageFacts`), so
 * the panel can never disagree with the row it was opened from, and it writes
 * with the classic draft's own sources (`lib/outreach/beats.ts`): the notice's
 * facts, the first record the assessment cites, the team's closing line.
 *
 * What it will not do:
 *
 *   - write a line about a person with nothing cited behind it. That line is
 *     left empty and the strategist writes it;
 *   - mix kinds of message. Several people can be written to together only
 *     when nobody has written to any of them yet. A nudge or a reply is to
 *     one person;
 *   - offer anyone the sender would refuse: no address on file, do not
 *     contact, or the team's limit for the quarter reached. They are listed
 *     with the reason instead.
 */
import type { OutreachEmailCard } from "@/lib/email/outreach-email-html";
import { addDays, shortDate } from "@/lib/orbit/dates";
import { buildOpportunityPage, type PageFacts, type PersonFacts, type PersonRow } from "@/lib/orbit/opportunity/model";
import { matchState } from "@/lib/orbit/state";
import { WRITE_VERB, writeStanding, type WriteMode } from "@/lib/orbit/write/mode";
import { evidenceBeat, knowBeat, nextBeat, relevantBeat, subjectOf, type Beat, type BeatNotice } from "@/lib/outreach/beats";
import type { MatchState as BoardState } from "@/lib/outreach/matches";

/** The most people one message can go to at once, so that each one can be read before it goes. */
export const MAX_PEOPLE = 10;

export type WriteContact = {
  email: string | null;
  lastName: string;
  /** The research community the email's footer names for this person. */
  community: string | null;
  /** Messages this team has sent this person this quarter, as the sender counts them. */
  sentThisQuarter: number;
  /** Other notices where something is open with this person, as the Outreach board has them. */
  elsewhere: ReadonlyArray<{ title: string; state: BoardState }>;
  /** A line about why, saved with a draft on the classic screen. */
  savedLine: string | null;
};

export type WriteFacts = {
  page: PageFacts;
  /** Investigator ids, in the order they were asked for. */
  requested: readonly string[];
  /** What the classic draft writes its lines from. */
  notice: BeatNotice;
  /** The notice card the designed email shows. */
  card: OutreachEmailCard;
  closingLine: string | null;
  sender: { name: string; title: string | null; signoff: string; /** The address under the signature: where a reply goes. */ email: string | null };
  team: { sentAs: string; fromAddress: string | null; replyTo: string | null; /** Messages to one investigator in a quarter; 0 for no limit. */ limit: number; replyWindowDays: number };
  contacts: ReadonlyMap<string, WriteContact>;
  /** Texts saved with a draft on the classic screen. They win over the composed ones. */
  saved: { subject: string | null; relevant: string | null; know: string | null; next: string | null } | null;
};

export type ComposerPerson = {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  community: string | null;
  /** A first message to someone with no place on the notice yet: sending shortlists them first. */
  shortlists: boolean;
  /** The one line that is different for each person. Empty when nothing is cited: the strategist writes it. */
  why: Beat;
};

export type Composer = {
  opportunityId: string;
  /** Null when nobody asked for can be written to. */
  mode: WriteMode | null;
  /** "Write to 3 people", "Nudge Maya Chen", "Reply to Theo Shah". */
  eyebrow: string;
  title: string;
  /** Before you send, for the strategist only. */
  check: string[];
  /** People who were asked for and cannot be written to here, each with the reason. */
  leftOut: Array<{ name: string; reason: string }>;
  people: ComposerPerson[];
  subject: string;
  /** A first message or a nudge: the designed email's parts, the same for everyone. */
  parts: { relevant: Beat; know: Beat; next: Beat } | null;
  card: OutreachEmailCard;
  sender: { name: string; title: string | null; email: string | null };
  /** A reply: the whole message, plain text, as it will arrive. `start` is the starting text, so the panel can tell when nothing has been written. */
  reply: { body: string; start: string } | null;
  /** What has been said so far, for a nudge or a reply. */
  conversation: Array<{ head: string; body: string | null }>;
  lookAgain: { value: string; min: string; standard: string };
  /** Said beside Send. */
  notes: string[];
};

const BOARD_WORD: Record<BoardState, string> = {
  ready: "shortlisted",
  sent_no_reply: "asked, no answer yet",
  sent_waiting: "asked",
  replied_interested: "interested",
  replied_maybe: "a question",
  replied_not_now: "not now",
  bounced: "the address failed",
  pursuing: "developing",
  submitted: "submitted",
};

const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth"];
const NO_EVIDENCE = "Nothing is cited for this pair, so this line is yours to write.";
const SAVED = " · from your saved draft";

const firstNameOf = (full: string): string => full.trim().split(/\s+/)[0] || full;
const listAnd = (xs: readonly string[]): string => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const dayOf = (iso: string | null | undefined): string | null => (iso ? iso.slice(0, 10) : null);

/** Pure. The line about why this notice is for this person, from the first record the assessment cites. Empty when there is none. */
export function whyLine(p: PersonFacts, mode: WriteMode, notice: BeatNotice, today: string, saved: string | null): Beat {
  if (saved?.trim()) return { text: saved.trim(), source: `your own line${SAVED}` };
  if (mode === "nudge") return evidenceBeat(null, p.recipient?.contactedAt ?? today, notice.routingDate, today);
  const lead = p.lead ?? null;
  // A record of a kind the draft has no sentence for is treated as nothing cited: no stock line is sent in its place.
  if (!lead || lead.kind === "other") return { text: "", source: NO_EVIDENCE };
  return evidenceBeat(lead, null, notice.routingDate, today);
}

/** Pure. The plain starting text of a reply: a greeting, one neutral opening line when they have answered, room to write, the sign-off. */
export function replyStart(input: { lastName: string; title: string; answered: boolean; signoff: string }): string {
  return [`Dear Dr. ${input.lastName},`, "", ...(input.answered ? [`Thank you for your reply about “${input.title}”.`, ""] : []), "", "", "Best,", input.signoff].join("\n");
}

/** Pure. The composer for the people asked for. */
export function buildComposer(facts: WriteFacts): Composer {
  const { page, notice } = facts;
  const { today } = page;
  const built = buildOpportunityPage({ ...page, community: null });
  const rows = new Map<string, PersonRow>([...built.people.rows, ...built.put].map((r) => [r.id, r]));
  const byId = new Map(page.people.map((p) => [p.id, p]));
  const ids = Array.from(new Set(facts.requested));
  const several = ids.length > 1;

  const leftOut: Composer["leftOut"] = [];
  const chosen: Array<{ p: PersonFacts; mode: WriteMode; shortlists: boolean; contact: WriteContact; email: string }> = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) {
      leftOut.push({ name: "Someone who was asked for", reason: "is not listed on this notice." });
      continue;
    }
    const first = firstNameOf(p.name);
    const live = p.recipient && !p.recipient.removedAt ? p.recipient : null;
    const ms = matchState({ tier: p.tier, decision: p.decision, recipient: p.recipient }, { today, includeLeads: true });
    const standing = writeStanding({ firstName: first, tier: p.tier, cannotAssess: p.cannotAssess, doNotContact: p.doNotContact, state: ms?.state ?? null, recipient: live, canDecide: page.canDecide });
    if (!standing.mode) {
      leftOut.push({ name: p.name, reason: standing.blocked });
      continue;
    }
    if (several && standing.mode !== "first") {
      leftOut.push({ name: p.name, reason: standing.mode === "nudge" ? `${first} has already been asked. Nudge them from their own row.` : `${first} has answered. Reply to them from their own row.` });
      continue;
    }
    const contact = facts.contacts.get(id);
    const email = contact?.email?.trim() || null;
    if (!contact || !email) {
      leftOut.push({ name: p.name, reason: `No email address is on file for ${first}. Add one on their profile first.` });
      continue;
    }
    if (facts.team.limit > 0 && contact.sentThisQuarter >= facts.team.limit) {
      leftOut.push({ name: p.name, reason: `${first} has had ${contact.sentThisQuarter} of ${facts.team.limit} messages from the team this quarter, which is the team’s limit.` });
      continue;
    }
    if (chosen.length >= MAX_PEOPLE) {
      leftOut.push({ name: p.name, reason: `${MAX_PEOPLE} people at a time, so that each message can be read before it goes.` });
      continue;
    }
    chosen.push({ p, mode: standing.mode, shortlists: standing.shortlists, contact, email });
  }

  const mode: WriteMode | null = chosen[0]?.mode ?? null;
  const one = chosen.length === 1 ? chosen[0]! : null;
  const saved = mode === "first" ? facts.saved : null;

  const people: ComposerPerson[] = chosen.map(({ p, mode: m, shortlists, contact, email }) => ({
    id: p.id,
    name: p.name,
    firstName: firstNameOf(p.name),
    lastName: contact.lastName.trim() || p.name.trim().split(/\s+/).slice(-1)[0] || p.name,
    email,
    community: contact.community,
    shortlists,
    why: m === "reply" ? { text: "", source: "" } : whyLine(p, m, notice, today, m === "first" ? contact.savedLine : null),
  }));

  // ---- Before you send, for the strategist only ----
  const check: string[] = [];
  const block = built.campus.block;
  if (block) check.push(`${block.basis === "notice" ? "May be a limited submission" : "Limited submission"}. ${block.headline}`);
  const cap = page.overlay?.cap ?? null;
  if (block && cap && chosen.length > cap) check.push(`Campus puts ${cap} forward, and this asks ${chosen.length} people.`);
  if (chosen.length > 1) check.push("Each person gets their own message. Nobody is told who else was asked.");
  const shortLine = chosen.flatMap(({ p }) => rows.get(p.id)?.evidence.against ?? []).find((a) => /short of the \d+/.test(a));
  if (shortLine && mode !== "reply") check.push(shortLine);
  for (const { p, mode: m, contact } of chosen) {
    const first = firstNameOf(p.name);
    const row = rows.get(p.id);
    if (m === "nudge" && p.recipient?.contactedAt) check.push(`${first} was asked on ${shortDate(dayOf(p.recipient.contactedAt)!, today)} and has not answered.`);
    if (m === "reply" && row) check.push(`${first} stands at ${row.stateWord}${p.recipient?.repliedAt ? `, answered ${shortDate(dayOf(p.recipient.repliedAt)!, today)}` : ""}. Sending does not change that.`);
    if (m !== "reply") {
      for (const a of row?.evidence.against ?? []) if (a !== shortLine && !/do not contact/.test(a)) check.push(`To check for ${first}: ${a}`);
      if (!p.lead && m === "first" && !contact.savedLine) check.push(`Nothing is cited for ${first}. The line about why is yours to write.`);
    }
    if (facts.team.limit > 0 && chosen.length === 1) {
      const nth = contact.sentThisQuarter + 1;
      check.push(`This is the ${ORDINAL[nth] ?? `${nth}th`} of ${facts.team.limit} messages the team may send ${first} this quarter.${nth >= facts.team.limit ? " It is the last." : ""}`);
    }
    if (contact.elsewhere.length) {
      const listed = contact.elsewhere.slice(0, 3).map((e) => `${e.title} (${BOARD_WORD[e.state]})`);
      check.push(`Also open with ${first}: ${listed.join("; ")}${contact.elsewhere.length > 3 ? `; and ${contact.elsewhere.length - 3} more` : ""}.`);
    }
  }
  if (facts.team.limit > 0 && chosen.length > 1) {
    const last = chosen.filter((c) => c.contact.sentThisQuarter + 1 >= facts.team.limit).map((c) => firstNameOf(c.p.name));
    check.push(`The team sends each investigator at most ${facts.team.limit} messages a quarter.${last.length ? ` This is the last for ${listAnd(last)}.` : ""}`);
  }
  const shortlisting = chosen.filter((c) => c.shortlists).map((c) => firstNameOf(c.p.name));
  if (shortlisting.length) check.push(`Sending also shortlists ${listAnd(shortlisting)}, as it would in Discover.`);

  // ---- The words ----
  const composed = { relevant: relevantBeat(notice, today), know: knowBeat(notice, today), next: nextBeat(facts.closingLine) };
  const part = (key: "relevant" | "know" | "next"): Beat => (saved?.[key]?.trim() ? { text: saved[key]!.trim(), source: `${composed[key].source}${SAVED}` } : composed[key]);
  const firstSubject = saved?.subject?.trim() || subjectOf(notice, today);
  const lastSent = one ? [...one.p.thread].reverse().find((t) => t.kind === "sent" && t.body?.trim()) : null;
  const subject = mode === "reply" ? `Re: ${(lastSent?.body?.trim() || firstSubject).replace(/^(re:\s*)+/i, "")}` : firstSubject;
  const start = mode === "reply" && one ? replyStart({ lastName: people[0]!.lastName, title: notice.shortTitle, answered: Boolean(one.p.recipient?.repliedAt), signoff: facts.sender.signoff }) : null;

  const verb = mode ? WRITE_VERB[mode] : "Write";
  const eyebrow = !people.length ? "Nobody to write to" : people.length === 1 ? (mode === "nudge" ? `${verb} ${people[0]!.name}` : `${verb} to ${people[0]!.name}`) : `Write to ${people.length} people`;

  const standard = addDays(today, Math.max(1, facts.team.replyWindowDays));
  const notes: string[] = [];
  if (people.length) {
    notes.push(`${people.length > 1 ? "Each message is sent by itself" : "Sent"} as “${facts.team.sentAs}”${facts.team.fromAddress ? ` from ${facts.team.fromAddress}` : ""}. A reply by email goes to ${facts.team.replyTo ?? facts.sender.email ?? "your address"}, and has to be recorded here by hand.`);
    notes.push(mode === "reply" ? "This goes as plain text, exactly as written, with no answer buttons." : "The two buttons in the message record an answer here.");
  }

  return {
    opportunityId: page.notice.id,
    mode,
    eyebrow,
    title: page.notice.title,
    check,
    leftOut,
    people,
    subject,
    parts: mode === "first" || mode === "nudge" ? { relevant: part("relevant"), know: part("know"), next: part("next") } : null,
    card: facts.card,
    sender: { name: facts.sender.name, title: facts.sender.title, email: facts.team.replyTo ?? facts.sender.email },
    reply: start != null ? { body: start, start } : null,
    conversation: one && mode !== "first" ? (rows.get(one.p.id)?.evidence.conversation ?? []) : [],
    lookAgain: { value: standard, min: today, standard },
    notes,
  };
}
