/**
 * "Not a gap", and what is new (Insights spec, 3.9). Pure, and small enough
 * for the browser. No Supabase, no clock.
 *
 * A set-aside is one team's answer about one finding, or about one person or
 * notice inside it. It changes no match and no decision. It holds while the
 * record behind it is the same, and the record is compared by signature: a
 * digest of each id the finding rests on, with its date.
 *
 * A date that passes takes something out of a finding without anything
 * having changed, so what has left never brings a finding back. Something
 * added, or a date that moved, does.
 */
import { shortDate } from "@/lib/orbit/dates";

export const REASONS = ["in_hand", "not_now", "record_wrong"] as const;
export type Reason = (typeof REASONS)[number];
export const REASON_WORD: Record<Reason, string> = { in_hand: "Already in hand", not_now: "Not a priority now", record_wrong: "The record is wrong" };

export const NOTE_MAX = 300;

export type Subject = { kind: "person" | "notice" | "pair"; id: string };
/** What a "Not a gap" on the page would set aside. */
export type SettleTarget = { key: string; subject: Subject | null; signature: string };

/** One stored answer, undone or not. */
export type SetAside = SettleTarget & { id: string; reason: Reason; note: string | null; /** A teammate's name, where it is on file. */ by: string | null; mine: boolean; /** The day and the moment. */ day: string; at: string; undone: boolean };
/** What this viewer's Briefing showed on their last visit on an earlier day. */
export type SeenBefore = { day: string; findings: Readonly<Record<string, string>> };

/** `missing` is a database without the tables. `unread` is a read that failed. */
export type Settle = { state: "ready"; asides: readonly SetAside[]; seen: SeenBefore | null } | { state: "missing" } | { state: "unread" };

/** One answer, as the page shows it. */
export type AsideLine = { id: string; /** Who or what it is about. For a whole finding, its kind. */ what: string; text: string; who: string; note: string | null };

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

/** One thing a finding rests on. `funder` is read only to tell a wider view from a changed record. */
export type Item = { id: string; day?: string | null; funder?: string | null };
/** How much a view covers: dates up to `until`, from one funder. Empty where neither narrows it. */
export type Reach = { until?: string; funder?: string | null };

/** Pure. A short digest of a text (cyrb53). It tells two records apart. It is not a secret. */
export function digest(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const mark = (i: Item) => `${digest(i.id)}${i.day ? `:${i.day.replace(/-/g, "")}` : ""}`;

/** Pure. What a finding rests on, and how much the view covered: "<until>;<funder>;<ids and dates, sorted>". */
export function signatureOf(items: readonly Item[], reach: Reach = {}): string {
  return [reach.until ?? "", reach.funder ? digest(reach.funder) : "", items.map(mark).sort().join(",")].join(";");
}

/** Pure. The same in a few characters, for the record of what was seen: how many, and a digest. */
export const seenMark = (items: readonly Item[]): string => `${items.length}.${digest(items.map(mark).sort().join(","))}`;
const countIn = (seen: string): number => Number(seen.split(".")[0]);

export type Verdict = "held" | "changed" | "wider";

/**
 * Pure. Whether a set-aside still holds. `wider` is a view that covers more
 * than the one it was set aside in, where nothing it covered has changed.
 * Without the dates the office works to (`datesKnown`), a different date is
 * not a change.
 */
export function verdictOf(signature: string, items: readonly Item[], datesKnown = true): Verdict {
  const [until = "", funder = "", list = ""] = signature.split(";");
  const had = new Set(list.split(","));
  const ids = new Set(Array.from(had, (m) => m.split(":")[0]!));
  const added = items.filter((i) => !(had.has(mark(i)) || (!datesKnown && ids.has(digest(i.id)))));
  if (!added.length) return "held";
  const outside = (i: Item) => !ids.has(digest(i.id)) && Boolean((until && i.day && i.day > until) || (funder && digest(i.funder ?? "") !== funder));
  return added.every(outside) ? "wider" : "changed";
}

// ---------------------------------------------------------------------------
// Reading the answers
// ---------------------------------------------------------------------------

/** The scope as a finding's key names it. A person's own communities together are a scope of their own, and never everyone's. */
export function scopeKeyOf(community: { slug: string } | null, communities: ReadonlyArray<{ slug: string }>): string {
  if (!community) return "all";
  return community.slug || `own.${communities.map((c) => c.slug).sort().join("+")}`.slice(0, 300);
}

const kindOf = (key: string) => key.split(":")[0]!;
const inside = (kind: string, s: Subject) => `${kind}|${s.kind}|${s.id}`;

export type SettleReader = {
  /** Whether the page can offer "Not a gap" at all. */
  ready: boolean;
  /** The answer in force for a whole finding, or for a person or notice inside a kind of finding, whichever scope it was given in. */
  whole: (key: string) => SetAside | null;
  part: (kind: string, subject: Subject) => SetAside | null;
};

/** Pure. The latest answer for each thing. One that was undone leaves nothing in force. */
export function settleReader(settle: Settle): SettleReader {
  const last = new Map<string, SetAside>();
  for (const a of settle.state === "ready" ? settle.asides : []) {
    const key = a.subject ? inside(kindOf(a.key), a.subject) : a.key;
    const had = last.get(key);
    if (!had || had.at < a.at) last.set(key, a);
  }
  const get = (key: string) => {
    const a = last.get(key);
    return a && !a.undone ? a : null;
  };
  return { ready: settle.state === "ready", whole: get, part: (kind, subject) => get(inside(kind, subject)) };
}

/** Pure. The answer if it still holds, or else the sentence that says why this is back. Both null where nobody set it aside. */
export function standsAside(a: SetAside | null, items: readonly Item[], today: string, datesKnown = true): { held: SetAside | null; back: string | null } {
  if (!a) return { held: null, back: null };
  const verdict = verdictOf(a.signature, items, datesKnown);
  if (verdict === "held") return { held: a, back: null };
  const day = shortDate(a.day, today);
  return { held: null, back: verdict === "wider" ? `Back because it covers more than when it was set aside on ${day}.` : `Back because the record changed since ${day}.` };
}

/** Pure. One answer in words. */
export function asideLine(a: SetAside, what: string, today: string, verb = "Set aside"): AsideLine {
  const when = a.day >= today ? "today" : shortDate(a.day, today);
  return { id: a.id, what, text: `${verb}: ${REASON_WORD[a.reason].toLowerCase()}. Prospera will not raise it again unless the record changes.`, who: `By ${a.mine ? "you" : (a.by ?? "someone on the team")}, ${when}`, note: a.note };
}

/** Pure. "New" where the finding was not there on the last visit on an earlier day, "Changed" where its count was different. */
export function noveltyOf(key: string, items: readonly Item[], seen: SeenBefore | null): "New" | "Changed" | null {
  if (!seen) return null;
  if (!Object.hasOwn(seen.findings, key)) return "New";
  return countIn(seen.findings[key]!) === items.length ? null : "Changed";
}
