/**
 * The composer's records in fixtures mode. Everything here is invented: the
 * people are the prototype's, the addresses end in `.test` (a name that can
 * never resolve), and nothing built from this file can be sent, because every
 * Orbit write answers the fixtures refusal before it does anything.
 *
 * The page facts are the ones the invented opportunity page is built from, so
 * the composer and the page agree here the way they do on live data.
 */
import type { OutreachEmailCard } from "@/lib/email/outreach-email-html";
import { FIXTURE_MATCHES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_REPLY_WINDOW_DAYS, FIXTURE_VIEWER, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { PageFacts } from "@/lib/orbit/opportunity/model";
import type { WriteContact, WriteFacts } from "@/lib/orbit/write/model";
import { shortTitleOf, type BeatNotice } from "@/lib/outreach/beats";
import { signoffOf } from "@/lib/outreach/draft";
import type { MatchState as BoardState } from "@/lib/outreach/matches";

const TEAM_LIMIT = 2;
const REPLY_WINDOW_DAYS = FIXTURE_REPLY_WINDOW_DAYS;
const SENDER_TITLE = "Research Development Strategist";
const SENDER_ADDRESS = "strategist@orbit-fixtures.test";

/** Someone with no address on file, and someone the team has already written to twice this quarter, so the two refusals can be seen. */
const NO_ADDRESS: ReadonlySet<FixturePersonKey> = new Set<FixturePersonKey>(["eli"]);
const SENT_THIS_QUARTER: Partial<Record<FixturePersonKey, number>> = { ines: 2, maya: 1, sana: 1, theo: 1, omar: 1 };
const COMMUNITY_LABEL: Record<string, string> = { immunox: "ImmunoX", "diabetes-center": "Diabetes Center" };

/** "Inés Duarte" becomes "ines.duarte@orbit-fixtures.test". */
function addressOf(name: string): string {
  const plain = name.normalize("NFD").toLowerCase().split("").filter((ch) => (ch >= "a" && ch <= "z") || ch === " ").join("");
  return `${plain.trim().split(" ").filter(Boolean).join(".")}@orbit-fixtures.test`;
}

/** How a stored status reads on the Outreach board, for "also open with". */
function boardStateOf(status: string): BoardState | null {
  if (status === "selected") return "ready";
  if (status === "contacted") return "sent_waiting";
  if (status === "replied_interested" || status === "replied_maybe" || status === "replied_not_now") return status;
  return null;
}

function contactOf(key: FixturePersonKey, opportunityId: string): WriteContact {
  const person = FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const elsewhere = FIXTURE_MATCHES.filter((m) => m.personKey === key && m.noticeId !== opportunityId && m.records.recipient).flatMap((m) => {
    const state = boardStateOf(m.records.recipient!.status);
    const notice = FIXTURE_NOTICES.find((n) => n.id === m.noticeId);
    return state && notice ? [{ title: shortTitleOf(notice.title), state }] : [];
  });
  return {
    email: NO_ADDRESS.has(key) ? null : addressOf(person.name),
    lastName: person.name.split(" ").slice(-1)[0]!,
    community: COMMUNITY_LABEL[person.communities[0] ?? ""] ?? null,
    sentThisQuarter: SENT_THIS_QUARTER[key] ?? 0,
    elsewhere,
    savedLine: null,
  };
}

/** What the classic draft would read from the notice, from the invented catalog's own fields. */
function noticeOf(page: PageFacts): BeatNotice {
  const n = page.notice;
  return {
    sponsor: n.funder,
    number: n.number,
    shortTitle: shortTitleOf(n.title),
    dueDate: n.due,
    ceilingPerYear: n.ceiling,
    periodYears: null,
    awardSection: null,
    limited: Boolean(page.overlay),
    cap: page.overlay?.cap ?? null,
    consortiumRequired: false,
    requiredPartners: [],
    clinicalTrial: n.trial === "required" || n.trial === "not_allowed" ? n.trial : null,
    humanMaterialsRequired: false,
    loiDue: n.loi,
    routingDate: page.routing,
    requiredApproaches: [],
    population: null,
  };
}

function cardOf(page: PageFacts): OutreachEmailCard {
  const n = page.notice;
  return {
    sponsor: n.funder,
    mechanism: [n.code, n.mechanism].filter(Boolean).join(" · ") || null,
    number: n.number,
    title: shortTitleOf(n.title),
    summary: page.summary,
    dueDate: n.due,
    awardLine: n.ceiling ? `$${n.ceiling.toLocaleString("en-US")} direct / year` : null,
    url: null,
  };
}

/** The composer's records for an invented notice, or null for an id the invented catalog does not hold. */
export function fixtureWriteFacts(opportunityId: string, requested: readonly string[]): WriteFacts | null {
  const page = fixturePageFacts(opportunityId, { community: null, includeLeads: false });
  if (!page) return null;
  const contacts = new Map<string, WriteContact>();
  for (const id of requested) {
    const person = FIXTURE_PEOPLE.find((p) => p.id === id);
    if (person) contacts.set(id, contactOf(person.key, opportunityId));
  }
  return {
    page,
    requested,
    notice: noticeOf(page),
    card: cardOf(page),
    closingLine: null,
    sender: { name: FIXTURE_VIEWER.name, title: SENDER_TITLE, signoff: signoffOf({ name: FIXTURE_VIEWER.name, title: SENDER_TITLE, signature: null }), email: SENDER_ADDRESS },
    team: { sentAs: `${FIXTURE_VIEWER.name} · Fixtures office`, fromAddress: "outreach@orbit-fixtures.test", replyTo: null, limit: TEAM_LIMIT, replyWindowDays: REPLY_WINDOW_DAYS },
    contacts,
    saved: null,
  };
}
