/**
 * The brief (spec section 11, plan PR 9): one email to an investigator with
 * up to three opportunities, readable on its own. Pure: facts in, a decision
 * and an email out.
 *
 * Three rules shape it.
 *
 *   - Who gets one is decided here, in one place, and every decision carries
 *     its reason in words, so a dry run can say who would get what and why.
 *   - What it says about "why you" is what the investigator's own page says:
 *     the strategist's own line on something that was sent, otherwise the
 *     title of one of the person's own cited records. Never the assessment's
 *     reason, gap or tier.
 *   - Its three answers are links to the person's own page, with the answer
 *     chosen and not yet sent. Opening one records nothing, because mail
 *     scanners open links; the answer is sent by a press on that page.
 */
import { addDays, countOf, shortDate } from "@/lib/orbit/dates";
import { ANSWERS, ANSWER_WORD, orderCards, takesOf, type Answer, type CardFacts, type InvestigatorFacts } from "@/lib/orbit/investigator/model";

export const BRIEF_MAX = 3;

export const CADENCES = ["four_weeks", "twelve_weeks", "never"] as const;
export type Cadence = (typeof CADENCES)[number];
export const isCadence = (v: unknown): v is Cadence => typeof v === "string" && (CADENCES as readonly string[]).includes(v);
export const DEFAULT_CADENCE: Cadence = "four_weeks";
export const CADENCE_DAYS: Record<Exclude<Cadence, "never">, number> = { four_weeks: 28, twelve_weeks: 84 };
export const CADENCE_WORD: Record<Cadence, string> = { four_weeks: "Every four weeks", twelve_weeks: "Every twelve weeks", never: "Never" };
const CADENCE_PHRASE: Record<Exclude<Cadence, "never">, string> = { four_weeks: "every four weeks", twelve_weeks: "every twelve weeks" };

const firstOf = (name: string): string => name.trim().split(/\s+/)[0] || name;
const day = (iso: string): string => iso.slice(0, 10);

/**
 * Pure. The opportunities one brief would carry: what was sent and still
 * waits for an answer first, then what Prospera found, three at most, and
 * none that an earlier brief already used.
 *
 * `own` says whether the person's private answers are known. They are for
 * the real send, which leaves out what the person already answered for
 * themselves. They are not for the dry run a strategist sees.
 */
export function pickBrief(cards: readonly CardFacts[], covered: ReadonlySet<string>, opts: { own: boolean }): CardFacts[] {
  return orderCards(cards)
    .filter((c) => !covered.has(c.opportunityId))
    .filter((c) => (c.invitation ? !c.invitation.answer : !(opts.own && c.own)))
    .slice(0, BRIEF_MAX);
}

export type BriefPerson = { name: string; hasEmail: boolean; archived: boolean; doNotContact: boolean };
export type BriefSettings = { cadence: Cadence; approvedAt: string | null; approvedByName: string | null; lastSentAt: string | null };
export const NO_SETTINGS: BriefSettings = { cadence: DEFAULT_CADENCE, approvedAt: null, approvedByName: null, lastSentAt: null };

/**
 * send     would go out on the next run
 * approve  would go out once a person approves this investigator's first one
 * wait     would go out, but not yet
 * skip     would not go out
 */
export type BriefAction = "send" | "approve" | "wait" | "skip";
export type BriefDecision = { action: BriefAction; reason: string; /** Whether it is worth working out what the brief would hold. */ content: boolean };

/** Pure. When the next brief is due, or null when one is due now. */
export function dueOn(settings: BriefSettings, today: string): string | null {
  if (settings.cadence === "never" || !settings.lastSentAt) return null;
  const due = addDays(day(settings.lastSentAt), CADENCE_DAYS[settings.cadence]);
  return due > today ? due : null;
}

/**
 * Pure. Whether this investigator would get a brief, and why. The order is
 * the order of the rules: someone who must not be contacted is never looked
 * at further.
 */
export function decideBrief(input: { teamOn: boolean; person: BriefPerson; settings: BriefSettings; today: string; items: number | null }): BriefDecision {
  const { person, settings, today } = input;
  const first = firstOf(person.name);
  if (person.doNotContact) return { action: "skip", reason: "Marked do not contact.", content: false };
  if (person.archived) return { action: "skip", reason: "Archived in the directory.", content: false };
  if (!person.hasEmail) return { action: "skip", reason: "No email address on file.", content: false };
  if (settings.cadence === "never") return { action: "skip", reason: `${first} asked not to get the brief.`, content: false };
  const due = dueOn(settings, today);
  if (due) return { action: "wait", reason: `Not due until ${shortDate(due, today)}. The last one went on ${shortDate(settings.lastSentAt!, today)}, and ${first} gets it ${CADENCE_PHRASE[settings.cadence]}.`, content: false };
  if (input.items === 0) return { action: "skip", reason: "Nothing new to send: no open opportunity that an earlier brief has not covered.", content: true };
  if (!settings.approvedAt) return { action: "approve", reason: `Waits for a person to approve ${first}’s first brief.`, content: true };
  const why = settings.lastSentAt
    ? `Due: the last one went on ${shortDate(settings.lastSentAt, today)}.`
    : `The first one, approved${settings.approvedByName ? ` by ${settings.approvedByName}` : ""} on ${shortDate(settings.approvedAt, today)}.`;
  if (!input.teamOn) return { action: "wait", reason: `${why} Held: the brief is off for this team.`, content: true };
  return { action: "send", reason: why, content: true };
}

export type BriefItem = {
  id: string;
  /** "From Alex Rivera" or "Found by Prospera. No one has been told." */
  from: string;
  overline: string;
  title: string;
  /** Safe to show: the strategist's line, or one cited record's title. Null leaves the row out. */
  why: string | null;
  /** Stored facts in one line: dates, amount, the trial rule. */
  takes: string | null;
  urls: Record<Answer, string>;
  /** Who sees an answer. */
  note: string;
};

export type BriefEmail = {
  subject: string;
  preheader: string;
  from: string;
  heading: string;
  sub: string;
  items: BriefItem[];
  /** "1 more on your page." or null. */
  more: string | null;
  footer: string;
  pageUrl: string;
};

const COUNT_WORD = ["No", "One", "Two", "Three"] as const;

/** Pure. Where one answer in the email lands: the person's page, on that card, with the answer chosen and not sent. */
export function answerUrl(pageUrl: string, opportunityId: string, answer: Answer): string {
  return `${pageUrl}?o=${encodeURIComponent(opportunityId)}&a=${answer}`;
}

function whyOf(c: CardFacts): string | null {
  const line = c.invitation?.line?.trim();
  if (line) return line;
  const cited = c.cited[0];
  if (!cited) return null;
  return `Prospera connected this with your ${cited.kindWord.toLowerCase()} “${cited.title}”.`;
}

/**
 * Pure. The email for one investigator. `pageUrl` is their own page; the
 * dry run passes a stand-in, because a real address exists only once a link
 * is made for a real send.
 */
export function buildBriefEmail(facts: InvestigatorFacts, picked: readonly CardFacts[], opts: { pageUrl: string; /** Where "Open your page" leads: the list this email is drawn from. The person's own address where none is given. */ openUrl?: string; cadence: Cadence; waitingElsewhere: number }): BriefEmail {
  const first = firstOf(facts.person.name);
  const n = picked.length;
  const noun = n === 1 ? "opportunity" : "opportunities";
  const heading = `${COUNT_WORD[n] ?? String(n)} ${noun} worth a minute, ${first}`;
  const items = picked.map((c): BriefItem => {
    const sender = c.invitation?.senderName?.trim() || null;
    const takes = takesOf(c, facts.today);
    return {
      id: c.opportunityId,
      from: c.invitation ? `From ${sender ?? facts.office}` : "Found by Prospera. No one has been told.",
      overline: [c.notice.funder, ...c.notice.ics, c.notice.code].filter(Boolean).join(" · "),
      title: c.notice.title,
      why: whyOf(c),
      takes: takes.length ? takes.join(" ") : null,
      urls: { interested: answerUrl(opts.pageUrl, c.opportunityId, "interested"), not_now: answerUrl(opts.pageUrl, c.opportunityId, "not_now"), not_for_me: answerUrl(opts.pageUrl, c.opportunityId, "not_for_me") },
      note: c.invitation ? `Your answer goes to ${sender ? `${sender} in ${facts.office}` : facts.office}, and to no one else.` : `Private until you say Interested. Then ${facts.office} sees it.`,
    };
  });
  const often = opts.cadence === "never" ? "" : `You get this ${CADENCE_PHRASE[opts.cadence]}. `;
  return {
    subject: heading,
    preheader: items.map((i) => i.title).join(" · "),
    from: `From Prospera at ${facts.office}`,
    heading,
    sub: "Three at most, chosen from your research record.",
    items,
    more: opts.waitingElsewhere > 0 ? `${countOf(opts.waitingElsewhere, "more is", "more are")} on your page.` : null,
    footer: `${often}Change how often, or stop it, under Overview on your page. Choosing an answer opens your page with that answer picked. Nothing is sent until you press Send there.`,
    pageUrl: opts.openUrl ?? opts.pageUrl,
  };
}

/** Pure. The same email as plain text, for mail programs that show no HTML. */
export function briefText(email: BriefEmail): string {
  const blocks = email.items.map((i) =>
    [i.from + (i.overline ? ` · ${i.overline}` : ""), i.title, i.why, i.takes, ...ANSWERS.map((a) => `${ANSWER_WORD[a]}: ${i.urls[a]}`), i.note].filter(Boolean).join("\n"),
  );
  return [email.heading, email.sub, ...blocks, [email.more, email.footer, `Your page: ${email.pageUrl}`].filter(Boolean).join("\n")].join("\n\n");
}

/** One line of a dry run: a person, what they would get, and why. */
export type BriefRow = {
  investigatorId: string;
  name: string;
  action: BriefAction;
  reason: string;
  cadence: Cadence;
  approved: boolean;
  /** What the brief would hold, before the person's private answers are taken into account. */
  items: Array<{ id: string; title: string; kind: "sent" | "found" }>;
};

const ACTION_RANK: Record<BriefAction, number> = { send: 0, approve: 1, wait: 2, skip: 3 };

/** Pure. Who would get one first, then who waits for approval, then who waits, then who would not. */
export function orderRows(rows: readonly BriefRow[]): BriefRow[] {
  return [...rows].sort((a, b) => ACTION_RANK[a.action] - ACTION_RANK[b.action] || a.name.localeCompare(b.name));
}

export type BriefPlan = {
  /** False on a database without the brief's tables. */
  available: boolean;
  teamOn: boolean;
  rows: BriefRow[];
  /** "2 would be sent · 3 wait for approval · 1 waits · 4 would not be sent" */
  summary: string;
};

export function summaryOf(rows: readonly BriefRow[]): string {
  const n = (a: BriefAction) => rows.filter((r) => r.action === a).length;
  return [`${n("send")} would be sent`, `${countOf(n("approve"), "waits", "wait")} for approval`, `${countOf(n("wait"), "is", "are")} held or not due`, `${n("skip")} would not be sent`].join(" · ");
}
