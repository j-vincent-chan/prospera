/**
 * Invented messages between invented people (investigator plan, step 9).
 * Fixtures mode refuses every write, so `?talk=1` is how a conversation is
 * looked at there, and `?talk=off` or `?talk=unread` a database without the
 * tables or one that did not answer. Nobody here is real.
 */
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_VIEWER, type FixtureNoticeKey, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { NO_TALK, type MessageFact, type Side, type Talk, type TaskFact } from "@/lib/orbit/talk/model";

const personId = (k: FixturePersonKey): string => FIXTURE_PEOPLE.find((p) => p.key === k)!.id;
const personName = (k: FixturePersonKey): string => FIXTURE_PEOPLE.find((p) => p.key === k)!.name;
const noticeId = (k: FixtureNoticeKey): string => FIXTURE_NOTICES.find((n) => n.key === k)!.id;
const id = (n: number): string => `00000000-0000-4000-8000-0000009${String(n).padStart(5, "0")}`;

/** Whose pages fixtures mode opens at /orbit/me. */
export const FIXTURE_ME = personId("maya");

export function fixtureTalk(look?: string | string[]): Talk {
  if (look === "off") return NO_TALK;
  if (look === "unread") return { ...NO_TALK, state: "unread" };
  if (look !== "1") return { state: "ready", messages: [], tasks: [] };
  const say = (n: number, who: FixturePersonKey, opportunityId: string, side: Side, at: string, body: string, over: Partial<MessageFact> = {}): MessageFact => ({ id: id(n), investigatorId: personId(who), opportunityId, side, author: side === "office" ? FIXTURE_VIEWER.name : personName(who), to: null, body, at, settledAt: null, ...over });
  const todo = (n: number, who: FixturePersonKey, opportunityId: string, side: Side, body: string, done: string | null = null): TaskFact => ({ id: id(n), investigatorId: personId(who), opportunityId, side, author: side === "office" ? FIXTURE_VIEWER.name : personName(who), body, at: `2026-12-1${n % 10}T17:00:00Z`, doneAt: done, doneBy: done ? personName(who) : null });
  return {
    state: "ready",
    messages: [
      say(1, "maya", noticeId("tolerance"), "investigator", "2026-12-18T17:00:00Z", "Could a second lab join as a multiple-PI team? I would want a computational partner.", { to: FIXTURE_VIEWER.name }),
      say(2, "maya", noticeId("tolerance"), "office", "2026-12-19T18:00:00Z", "Yes, it allows more than one PI.\n\nWho did you have in mind? I can ask whether they are free this spring."),
      say(3, "maya", "fixture-pursuit-pilot", "office", "2026-12-12T18:00:00Z", "The budget form is in. Nothing else is needed this week.", { settledAt: "2026-12-13T18:00:00Z" }),
      say(4, "sana", noticeId("early"), "investigator", "2026-12-20T17:00:00Z", "Does my start date leave me eligible as a new investigator? I came here in July 2020, and the notice counts from the first independent position.", { to: FIXTURE_VIEWER.name }),
      say(5, "eli", noticeId("repair"), "investigator", "2026-12-18T19:00:00Z", "Is anyone else here putting a team together for this one?"),
    ],
    tasks: [
      todo(11, "maya", "fixture-pursuit-pilot", "office", "Send the budget form", "2026-12-12T17:00:00Z"),
      todo(12, "maya", "fixture-pursuit-pilot", "investigator", "Draft the one-page summary"),
      todo(13, "maya", "fixture-pursuit-pilot", "office", "Ask for the letter of support"),
      todo(14, "sana", noticeId("early"), "office", "Check the eligibility dates"),
    ],
  };
}

export const fixtureTalkKnown = () => ({
  people: new Map(FIXTURE_PEOPLE.map((p) => [p.id, p.name])),
  titles: new Map<string, string>([...FIXTURE_NOTICES.map((n) => [n.id, n.title] as const), ["fixture-pursuit-pilot", "Rapid pilots in islet autoimmunity"]]),
  reachable: new Set([personId("maya"), personId("sana"), personId("eli")]),
});
