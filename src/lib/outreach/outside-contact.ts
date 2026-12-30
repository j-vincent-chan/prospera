/**
 * A first contact made outside Prospera: the strategist wrote from their own
 * email, rang, or spoke to the person. Prospera sent nothing, so there is no
 * message row. What is kept is the match's place (Contacted, with the day)
 * and one note on the notice's activity, keyed to the person so the match's
 * thread shows it.
 *
 * Pure: the ways, the words, and the note's text and payload. The writes are
 * in `outreach-match-actions.ts`.
 */

export const OUTSIDE_WAYS = ["email", "conversation", "other"] as const;
export type OutsideWay = (typeof OUTSIDE_WAYS)[number];

/** What the form offers. */
export const OUTSIDE_WAY_LABEL: Record<OutsideWay, string> = { email: "By email", conversation: "By phone or in person", other: "Another way" };

/** The same, inside a sentence: "contacted them outside Prospera, by email". */
const WAY_PHRASE: Record<OutsideWay, string> = { email: ", by email", conversation: ", by phone or in person", other: "" };

/** What the activity note carries beside the person: that it marks a contact made elsewhere, how, and the day. */
export type OutsidePayload = { outside: true; how: OutsideWay; on: string };

/** Pure. The payload of an outside-contact note, or null for any other note. */
export function outsidePayload(payload: unknown): OutsidePayload | null {
  if (typeof payload !== "object" || payload === null) return null;
  const p = payload as { outside?: unknown; how?: unknown; on?: unknown };
  if (p.outside !== true) return null;
  const how = (OUTSIDE_WAYS as readonly string[]).includes(p.how as string) ? (p.how as OutsideWay) : "other";
  return { outside: true, how, on: typeof p.on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.on) ? p.on : "" };
}

const SEPARATOR = " — ";

/** Pure. The note as the notice's activity feed reads it: "contacted Maya Okafor outside Prospera, by email — sent the notice Tuesday". */
export function outsideNoteText(name: string, how: OutsideWay, note: string | null): string {
  const said = note?.trim();
  return `contacted ${name} outside Prospera${WAY_PHRASE[how]}${said ? `${SEPARATOR}${said}` : ""}`;
}

/** Pure. What the match's thread says after the day and the teammate's name. The thread already knows who was contacted. */
export function outsideThreadWords(how: OutsideWay): string {
  return `contacted them outside Prospera${WAY_PHRASE[how]}`;
}

/** Pure. The strategist's own words from a note written by `outsideNoteText`, or null when they wrote none. */
export function outsideNoteBody(text: string): string | null {
  const at = text.indexOf(SEPARATOR);
  return at < 0 ? null : text.slice(at + SEPARATOR.length).trim() || null;
}

/** Pure. The moment to keep for a contact made on `day`: now when it was today, midday Pacific on an earlier day. */
export function outsideMoment(day: string, today: string, now: Date): string {
  return day === today ? now.toISOString() : `${day}T20:00:00.000Z`;
}
