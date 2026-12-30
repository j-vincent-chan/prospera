/**
 * Writing to people from Orbit: who may, what is refused, and that every
 * message is the classic sender's (one set of facts, one sender). The classic
 * actions are stood in for here and only write down what they were asked, so
 * nothing in this file can send. `orbit-write-story.test.ts` runs the real
 * sender behind the same actions, with a mail client that sends nothing.
 *
 * Everyone here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  context: null as unknown,
  change: ((f: unknown) => f) as (f: never) => unknown,
  factAsks: [] as Array<{ opportunityId: string; people: string[] }>,
  sends: [] as Array<Record<string, unknown>>,
  sendAnswer: null as unknown,
  decides: [] as Array<Record<string, unknown>>,
  decideAnswer: null as unknown,
  steps: [] as Array<Record<string, unknown>>,
  answers: [] as Array<Record<string, unknown>>,
  answerResult: { ok: true } as unknown,
  outside: [] as Array<Record<string, unknown>>,
  outsideResult: { ok: true } as unknown,
  outsideUndos: [] as Array<Record<string, unknown>>,
  outsideUndoResult: { ok: true } as unknown,
  paths: [] as string[],
  onDecide: (() => {}) as (input: Record<string, unknown>) => void,
}));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: (p: string) => void world.paths.push(p), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({
  requireTeamRole: async (minRole: string) => {
    world.guardAsks.push(minRole);
    return world.guard;
  },
}));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => world.teamInterface }));
vi.mock("@/lib/orbit/context", () => ({ getOrbitContext: async () => world.context }));
vi.mock("@/lib/orbit/write/load", async () => {
  const { fixtureWriteFacts } = await import("@/lib/orbit/fixtures/write");
  const { buildComposer } = await import("@/lib/orbit/write/model");
  const factsFor = (request: { opportunityId: string; people: string[] }) => {
    world.factAsks.push(request);
    const facts = fixtureWriteFacts(request.opportunityId, request.people);
    return facts ? world.change(facts as never) : null;
  };
  return {
    loadWriteFacts: async (_c: unknown, request: { opportunityId: string; people: string[] }) => factsFor(request),
    loadComposer: async (_c: unknown, request: { opportunityId: string; people: string[] }) => {
      const facts = factsFor(request);
      return facts ? buildComposer(facts as never) : null;
    },
  };
});
vi.mock("@/app/actions/outreach-actions", () => ({
  sendOutreachAction: async (input: Record<string, unknown>) => (world.sends.push(input), world.sendAnswer ?? { ok: true, sent: (input.recipientIds as string[]).length, failed: [] }),
  recordReplyAction: async (input: Record<string, unknown>) => (world.answers.push(input), world.answerResult),
}));
vi.mock("@/app/actions/outreach-match-actions", () => ({
  setMatchNextStepAction: async (input: Record<string, unknown>) => (world.steps.push(input), { ok: true }),
  markContactedOutsideAction: async (input: Record<string, unknown>) => (world.outside.push(input), world.outsideResult),
  undoContactedOutsideAction: async (input: Record<string, unknown>) => (world.outsideUndos.push(input), world.outsideUndoResult),
}));
vi.mock("@/app/actions/review-actions", () => ({
  decideMatchAction: async (input: Record<string, unknown>) => {
    world.decides.push(input);
    const answer = world.decideAnswer ?? { ok: true, decision: {}, cleared: [], itemId: "item-1" };
    if ((answer as { ok: boolean }).ok) world.onDecide(input);
    return answer;
  },
}));

import { openComposerAction, recordAnswerAction, recordContactedOutsideAction, sendFollowUpAction, sendMessageAction, undoContactedOutsideOrbitAction } from "@/app/actions/orbit-write-actions";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import type { PersonFacts } from "@/lib/orbit/opportunity/model";
import type { WriteFacts } from "@/lib/orbit/write/model";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";
import { LAST_NAME_TOKEN, PERSONAL_LINE_TOKEN } from "@/lib/outreach/draft";

const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const FIXTURES_REFUSAL = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };

let db: MemoryDb;
/** Someone's place on a notice in Outreach, with the item it belongs to as the query joins it. */
const place = (id: string, key: string, status: string, on: string, over: Record<string, unknown> = {}) => ({ id, item_id: "item-1", investigator_id: person(key), kind: "person", status, removed_at: null, outreach_items: { team_id: FIXTURE_TEAM.id, opportunity_id: notice(on) }, ...over });
/** The same facts with one person's record changed, as it would read after something happened elsewhere. */
const withPerson = (key: string, over: Partial<PersonFacts>) => (f: WriteFacts): WriteFacts => ({ ...f, page: { ...f.page, people: f.page.people.map((p) => (p.id === person(key) ? { ...p, ...over } : p)) } });
const answered = { id: "rec-x", status: "replied_interested" as const, removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: "2026-12-10", repliedAt: "2026-12-20" };

const first = (people: string[], over: Record<string, unknown> = {}) => ({
  opportunityId: notice("repair"),
  mode: "first" as const,
  people: people.map((k) => ({ investigatorId: person(k), why: `A line for ${k}.` })),
  subject: "Funding opportunity: Islet repair",
  relevant: "The foundation has posted this.",
  know: "One per institution.",
  next: "Reply here and we will find a time.",
  lookAgain: null as string | null,
  ...over,
});
const nudge = (over: Record<string, unknown> = {}) => ({ ...first(["maya"]), opportunityId: notice("tolerance"), mode: "nudge" as const, ...over });
const reply = (over: Record<string, unknown> = {}) => ({ opportunityId: notice("early"), investigatorId: person("sana"), subject: "Re: An R21", body: "Dear Dr. Ellis,\n\nTuesday at 2 works.\n\nBest,\nAlex", lookAgain: null as string | null, ...over });
const answer = (over: Record<string, unknown> = {}) => ({ opportunityId: notice("tolerance"), investigatorId: person("maya"), answer: "replied_interested" as const, note: "Yes, send the details." as string | null, ...over });

/** A first contact the strategist made themself. Maya is new on the repair notice. */
const outside = (over: Record<string, unknown> = {}) => ({ opportunityId: notice("repair"), investigatorId: person("maya"), how: "email" as const, on: FIXTURE_TODAY, note: "Sent her the notice from my own inbox." as string | null, ...over });

const wrote = () => world.sends.length + world.decides.length + world.steps.length + world.answers.length + world.outside.length + world.outsideUndos.length;

beforeEach(() => {
  db = memoryDb({ outreach_recipients: [place("rec-tolerance-maya", "maya", "contacted", "tolerance"), place("rec-early-sana", "sana", "replied_interested", "early")] });
  world.guard = { ok: true, actor: { userId: FIXTURE_VIEWER.id, teamId: FIXTURE_TEAM.id, role: "member", email: null, authEmail: null, fullName: "Alex Rivera" }, admin: db, session: {} };
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.context = { fixtures: false, team: { id: FIXTURE_TEAM.id, name: "An invented office", archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: null, communities: [], today: FIXTURE_TODAY, classicAvailable: true };
  world.change = (f) => f;
  world.factAsks = [];
  world.sends = [];
  world.sendAnswer = null;
  world.decides = [];
  world.decideAnswer = null;
  world.steps = [];
  world.answers = [];
  world.answerResult = { ok: true };
  world.outside = [];
  world.outsideResult = { ok: true };
  world.outsideUndos = [];
  world.outsideUndoResult = { ok: true };
  world.paths = [];
  // The classic decision queues the person on the notice in Outreach.
  world.onDecide = (input) => void db.tables.outreach_recipients!.push(place(`rec-new-${String(input.investigatorId).slice(-1)}`, FIXTURE_PEOPLE.find((p) => p.id === input.investigatorId)!.key, "selected", "repair"));
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("who may write", () => {
  const every = [
    ["send a message", () => sendMessageAction(first(["maya"]))],
    ["reply", () => sendFollowUpAction(reply())],
    ["record an answer", () => recordAnswerAction(answer())],
    ["record a contact made outside Prospera", () => recordContactedOutsideAction(outside())],
    ["take such a record back", () => undoContactedOutsideOrbitAction({ opportunityId: notice("tolerance"), investigatorId: person("maya") })],
  ] as const;

  it.each(every)("fixtures mode answers and stops before anyone is asked who they are: %s", async (_n, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual(FIXTURES_REFUSAL);
    expect(world.guardAsks).toEqual([]);
    expect(world.factAsks).toEqual([]);
    expect(wrote()).toBe(0);
  });
  it.each(every)("someone not on the team is refused: %s", async (_n, run) => {
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await run()).toEqual({ ok: false, error: "Sign in to continue." });
    expect(wrote()).toBe(0);
  });
  it.each(every)("a team with Orbit off is refused, though the action was called directly: %s", async (_n, run) => {
    world.teamInterface = "classic";
    expect(await run()).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(wrote()).toBe(0);
  });
  it.each(every)("a member is enough: %s", async (_n, run) => {
    expect(await run()).toMatchObject({ ok: true });
    expect(world.guardAsks).toEqual(["member"]);
  });
});

describe("opening the composer", () => {
  const open = { opportunityId: notice("repair"), people: [person("maya"), person("theo")] };

  it("reads the composer for a member, and writes nothing", async () => {
    const res = await openComposerAction(open);
    expect(res).toMatchObject({ ok: true, composer: { mode: "first", eyebrow: "Write to 2 people" } });
    expect(world.guardAsks).toEqual(["member"]);
    expect(wrote()).toBe(0);
    expect(db.writes).toEqual([]);
  });
  it("shows the invented composer in fixtures mode without asking who is looking", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await openComposerAction(open)).toMatchObject({ ok: true, composer: { eyebrow: "Write to 2 people" } });
    expect(world.guardAsks).toEqual([]);
  });
  it("is refused for someone not on the team, or a team with Orbit off", async () => {
    world.teamInterface = "classic";
    expect(await openComposerAction(open)).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await openComposerAction(open)).toEqual({ ok: false, error: "Sign in to continue." });
    expect(world.factAsks).toEqual([]);
  });
  it("needs someone to write to, and a notice that can be opened", async () => {
    expect(await openComposerAction({ ...open, people: [] })).toEqual({ ok: false, error: "Choose who to write to." });
    expect(await openComposerAction({ ...open, opportunityId: "00000000-0000-4000-8000-00000000ffff" })).toEqual({ ok: false, error: "That opportunity could not be opened." });
  });
});

describe("a first message", () => {
  it("shortlists someone new first, as Discover would, then sends through the classic sender", async () => {
    const res = await sendMessageAction(first(["maya", "theo"]));
    expect(res).toEqual({ ok: true, sent: 2, failed: [] });
    expect(world.decides).toEqual([
      { opportunityId: notice("repair"), investigatorId: person("maya"), status: "confirmed", label: expect.anything() },
      { opportunityId: notice("repair"), investigatorId: person("theo"), status: "confirmed", label: expect.anything() },
    ]);
    expect(world.sends).toHaveLength(1);
    expect(world.sends[0]).toMatchObject({ itemId: "item-1", mode: "personalized", subject: "Funding opportunity: Islet repair", recipientIds: ["rec-new-1", "rec-new-6"], hooks: { "rec-new-1": "A line for maya.", "rec-new-6": "A line for theo." }, email: { relevant: "The foundation has posted this.", know: "One per institution.", next: "Reply here and we will find a time." } });
  });
  it("is never sent as a follow-up: it carries the answer buttons and marks the person Asked", async () => {
    await sendMessageAction(first(["maya"]));
    expect(world.sends[0]!.followUp).toBeUndefined();
  });
  it("hands the sender a body with a place for each person's name and line, and the strategist's own sign-off", async () => {
    await sendMessageAction(first(["maya"]));
    const body = world.sends[0]!.body as string;
    expect(body.startsWith(`Dear Dr. ${LAST_NAME_TOKEN},\n\nThe foundation has posted this.\n\n${PERSONAL_LINE_TOKEN}\n\nOne per institution.\n\nReply here and we will find a time.\n\nBest,\nFixtures strategist`)).toBe(true);
  });
  it("does not shortlist again someone already shortlisted", async () => {
    db.tables.outreach_recipients!.push(place("rec-repair-maya", "maya", "selected", "repair"));
    world.change = withPerson("maya", { decision: { opportunityId: notice("repair"), investigatorId: person("maya"), status: "confirmed", reason: null, scope: "pair", auto: false, resurfaceOn: null, verdictLabel: null } as PersonFacts["decision"], recipient: { ...answered, id: "rec-repair-maya", status: "selected", contactedAt: null, repliedAt: null } });
    expect(await sendMessageAction(first(["maya"]))).toEqual({ ok: true, sent: 1, failed: [] });
    expect(world.decides).toEqual([]);
    expect(world.sends[0]!.recipientIds).toEqual(["rec-repair-maya"]);
  });
  it("needs the line about why for every person, so the sender's stock sentence is never used", async () => {
    const input = first(["maya", "theo"]);
    input.people[1]!.why = "   ";
    expect(await sendMessageAction(input)).toEqual({ ok: false, error: "Write the line about why for each person first." });
    expect(world.guardAsks).toEqual([]);
    expect(wrote()).toBe(0);
  });
  it("needs a subject, an opening and a closing line", async () => {
    expect(await sendMessageAction(first(["maya"], { subject: " " }))).toEqual({ ok: false, error: "The message needs a subject." });
    expect(await sendMessageAction(first(["maya"], { relevant: "" }))).toEqual({ ok: false, error: "The message needs its opening and its closing line." });
    expect(await sendMessageAction(first(["maya"], { next: "" }))).toEqual({ ok: false, error: "The message needs its opening and its closing line." });
    expect(await sendMessageAction(first(["maya"], { know: "" }))).toMatchObject({ ok: true });
  });
  it("refuses more people than can be read before sending, and the same person twice", async () => {
    const crowd = { ...first(["maya"]), people: Array.from({ length: 11 }, (_, i) => ({ investigatorId: `00000000-0000-4000-8000-0000000009${String(i).padStart(2, "0")}`, why: "A line." })) };
    expect(await sendMessageAction(crowd)).toEqual({ ok: false, error: "The message could not be read." });
    expect(await sendMessageAction(first(["maya", "maya"]))).toEqual({ ok: false, error: "The message could not be read." });
    expect(wrote()).toBe(0);
  });
  it("sends nothing when one person cannot be written to, and says who and why", async () => {
    expect(await sendMessageAction(first(["maya", "eli"]))).toEqual({ ok: false, error: "Nothing was sent. Eli Navarro: No email address is on file for Eli. Add one on their profile first." });
    world.change = withPerson("maya", { doNotContact: true });
    expect(await sendMessageAction(first(["maya"]))).toEqual({ ok: false, error: "Nothing was sent. Maya Chen: Maya is marked do not contact on the profile." });
    expect(await sendMessageAction({ ...first(["ines"]), opportunityId: notice("therapy") })).toEqual({ ok: false, error: "Nothing was sent. Inés Duarte: Inés has had 2 of 2 messages from the team this quarter, which is the team’s limit." });
    expect(wrote()).toBe(0);
  });
  it("sends nothing to someone who answered while the panel was open: an interested person is never put back to Asked", async () => {
    world.change = withPerson("maya", { recipient: answered });
    expect(await sendMessageAction(first(["maya"]))).toEqual({ ok: false, error: "Nothing was sent, because something changed while this was open. Open it again to see where things stand." });
    expect(await sendMessageAction({ ...nudge(), opportunityId: notice("repair") })).toMatchObject({ ok: false });
    expect(wrote()).toBe(0);
  });
  it("sends nothing when the stored place is not what the message was written for", async () => {
    world.onDecide = (input) => void db.tables.outreach_recipients!.push(place("rec-new", FIXTURE_PEOPLE.find((p) => p.id === input.investigatorId)!.key, "replied_interested", "repair"));
    expect(await sendMessageAction(first(["maya"]))).toEqual({ ok: false, error: "Nothing was sent, because Maya’s place on this notice changed while this was open. Open it again to see where things stand." });
    expect(world.sends).toEqual([]);
  });
  it("stops when someone cannot be shortlisted", async () => {
    world.decideAnswer = { ok: false, error: "That match is not one the engine produced for this notice." };
    expect(await sendMessageAction(first(["maya"]))).toEqual({ ok: false, error: "Nothing was sent. Maya Chen could not be shortlisted: That match is not one the engine produced for this notice." });
    expect(world.sends).toEqual([]);
  });
  it("passes on the sender's refusal, and what it could not deliver", async () => {
    world.sendAnswer = { ok: false, error: "Maya Chen is marked do not contact." };
    expect(await sendMessageAction(first(["maya"]))).toEqual({ ok: false, error: "Maya Chen is marked do not contact." });
    world.sendAnswer = { ok: true, sent: 1, failed: [{ name: "Theo Shah", error: "The address was refused." }] };
    expect(await sendMessageAction(first(["maya", "theo"], { lookAgain: "2027-01-08" }))).toEqual({ ok: true, sent: 1, failed: [{ name: "Theo Shah", error: "The address was refused." }] });
    expect(world.steps.map((s) => s.recipientId)).toEqual(["rec-new-1"]);
  });
  it("refreshes Orbit's pages", async () => {
    await sendMessageAction(first(["maya"]));
    expect(world.paths).toEqual([`/orbit/opportunities/${notice("repair")}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity"]);
  });
});

describe("when to look again", () => {
  it("is left to the team's reply window unless the strategist chose a day", async () => {
    await sendMessageAction(first(["maya"]));
    expect(world.steps).toEqual([]);
  });
  it("is kept on the match as the classic board keeps a next step", async () => {
    await sendMessageAction(first(["maya", "theo"], { lookAgain: "2027-01-08" }));
    expect(world.steps).toEqual([
      { recipientId: "rec-new-1", text: "Look again", date: "2027-01-08" },
      { recipientId: "rec-new-6", text: "Look again", date: "2027-01-08" },
    ]);
  });
  it("cannot be a day that has passed", async () => {
    expect(await sendMessageAction(first(["maya"], { lookAgain: "2026-12-20" }))).toEqual({ ok: false, error: "The day to look again has passed. Choose another." });
    expect(await sendFollowUpAction(reply({ lookAgain: "2026-12-20" }))).toEqual({ ok: false, error: "The day to look again has passed. Choose another." });
    expect(await sendMessageAction(first(["maya"], { lookAgain: "soon" }))).toEqual({ ok: false, error: "The message could not be read." });
    expect(wrote()).toBe(0);
  });
});

describe("a nudge", () => {
  it("is the same email again to someone asked, through the classic sender, and not a follow-up", async () => {
    expect(await sendMessageAction(nudge())).toEqual({ ok: true, sent: 1, failed: [] });
    expect(world.decides).toEqual([]);
    expect(world.sends[0]).toMatchObject({ itemId: "item-1", mode: "personalized", recipientIds: ["rec-tolerance-maya"], hooks: { "rec-tolerance-maya": "A line for maya." } });
    expect(world.sends[0]!.followUp).toBeUndefined();
  });
  it("is refused as a first message, and a first message is refused as a nudge", async () => {
    expect(await sendMessageAction({ ...nudge(), mode: "first" })).toMatchObject({ ok: false, error: expect.stringContaining("something changed") });
    expect(await sendMessageAction(first(["maya"], { mode: "nudge" }))).toMatchObject({ ok: false, error: expect.stringContaining("something changed") });
    expect(wrote()).toBe(0);
  });
});

describe("a reply to someone who has answered", () => {
  it("goes through the classic sender as a follow-up: plain text, exactly as written", async () => {
    expect(await sendFollowUpAction(reply())).toEqual({ ok: true, sent: 1, failed: [] });
    expect(world.sends).toEqual([{ itemId: "item-1", subject: "Re: An R21", body: "Dear Dr. Ellis,\n\nTuesday at 2 works.\n\nBest,\nAlex", mode: "one", recipientIds: ["rec-early-sana"], hooks: {}, email: null, followUp: true }]);
    expect(world.decides).toEqual([]);
  });
  it("needs something written: not nothing, and not only the starting text", async () => {
    expect(await sendFollowUpAction(reply({ body: "  \n " }))).toEqual({ ok: false, error: "Write your reply first." });
    const start = "Dear Dr. Ellis,\n\nThank you for your reply about “New investigators in autoimmunity”.\n\n\n\nBest,\nFixtures strategist\nResearch Development Strategist · Office of Collaborative Research";
    expect(await sendFollowUpAction(reply({ body: start }))).toEqual({ ok: false, error: "Write your reply first." });
    expect(await sendFollowUpAction(reply({ subject: "" }))).toEqual({ ok: false, error: "The message needs a subject." });
    expect(world.sends).toEqual([]);
  });
  it("is refused for someone who has not been written to, or has only been asked: they get the message with the answer buttons", async () => {
    const refusal = { ok: false, error: "Nothing was sent, because this is not a conversation that can be replied to. Open it again to see where things stand." };
    expect(await sendFollowUpAction(reply({ opportunityId: notice("repair"), investigatorId: person("maya") }))).toEqual(refusal);
    expect(await sendFollowUpAction(reply({ opportunityId: notice("tolerance"), investigatorId: person("maya") }))).toEqual(refusal);
    expect(world.sends).toEqual([]);
  });
  it("is refused for someone who cannot be written to, with the reason", async () => {
    world.change = withPerson("sana", { doNotContact: true });
    expect(await sendFollowUpAction(reply())).toEqual({ ok: false, error: "Nothing was sent. Sana Ellis: Sana is marked do not contact on the profile." });
    world.change = withPerson("sana", { recipient: { ...answered, status: "declined" } });
    expect(await sendFollowUpAction(reply())).toEqual({ ok: false, error: "Nothing was sent. Sana Ellis: Sana answered that this one is not for them." });
    expect(world.sends).toEqual([]);
  });
  it("is refused when the stored place says nobody has written yet, so it can never go out as a first message", async () => {
    db.tables.outreach_recipients!.find((r) => r.id === "rec-early-sana")!.status = "selected";
    expect(await sendFollowUpAction(reply())).toEqual({ ok: false, error: "Nothing was sent, because Sana’s place on this notice changed while this was open. Open it again to see where things stand." });
    expect(world.sends).toEqual([]);
  });
  it("keeps the day to look again when one was chosen, and refreshes Orbit's pages", async () => {
    await sendFollowUpAction(reply({ lookAgain: "2027-01-12" }));
    expect(world.steps).toEqual([{ recipientId: "rec-early-sana", text: "Look again", date: "2027-01-12" }]);
    expect(world.paths).toEqual([`/orbit/opportunities/${notice("early")}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity"]);
  });
  it("uses the place the page showed where an old duplicate item holds another", async () => {
    db.tables.outreach_recipients!.unshift(place("rec-old-duplicate", "sana", "contacted", "early", { item_id: "item-0" }));
    world.change = withPerson("sana", { recipient: { ...answered, id: "rec-early-sana" } });
    await sendFollowUpAction(reply());
    expect(world.sends[0]).toMatchObject({ itemId: "item-1", recipientIds: ["rec-early-sana"] });
  });
});

describe("recording an answer that came by email", () => {
  it("is the classic record of a reply, on the person's own place on the notice", async () => {
    expect(await recordAnswerAction(answer())).toEqual({ ok: true });
    expect(world.answers).toEqual([{ recipientId: "rec-tolerance-maya", kind: "replied_interested", note: "Yes, send the details." }]);
    expect(world.paths).toEqual([`/orbit/opportunities/${notice("tolerance")}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity"]);
  });
  it("takes an answer without a note", async () => {
    await recordAnswerAction(answer({ answer: "declined", note: "  " }));
    expect(world.answers).toEqual([{ recipientId: "rec-tolerance-maya", kind: "declined", note: null }]);
  });
  it("never reaches into another team's records, or another notice's", async () => {
    db.tables.outreach_recipients!.find((r) => r.id === "rec-tolerance-maya")!.outreach_items = { team_id: "another-team", opportunity_id: notice("tolerance") };
    expect(await recordAnswerAction(answer())).toEqual({ ok: false, error: "Nobody has written to them about this notice yet." });
    expect(await recordAnswerAction(answer({ opportunityId: notice("early"), investigatorId: person("maya") }))).toEqual({ ok: false, error: "Nobody has written to them about this notice yet." });
    expect(world.answers).toEqual([]);
  });
  it("is refused for someone nobody has written to", async () => {
    expect(await recordAnswerAction(answer({ investigatorId: person("theo") }))).toEqual({ ok: false, error: "Nobody has written to them about this notice yet." });
    db.tables.outreach_recipients!.find((r) => r.id === "rec-tolerance-maya")!.status = "selected";
    expect(await recordAnswerAction(answer())).toEqual({ ok: false, error: "Nobody has written to them about this notice yet." });
    expect(world.answers).toEqual([]);
  });
  it("takes only the four answers the classic screen records", async () => {
    expect(await recordAnswerAction(answer({ answer: "contacted" }))).toEqual({ ok: false, error: "Choose what they said." });
    expect(world.answers).toEqual([]);
  });
});

describe("a first contact made outside Prospera", () => {
  const shortlisted = { id: "rec-memory-maya", status: "selected" as const, removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null };

  it("records it for someone shortlisted through the classic action, and sends nothing", async () => {
    db.tables.outreach_recipients!.push(place("rec-memory-maya", "maya", "selected", "memory"));
    expect(await recordContactedOutsideAction(outside({ opportunityId: notice("memory"), how: "conversation", note: "  " }))).toEqual({ ok: true, shortlisted: false });
    expect(world.outside).toEqual([{ recipientId: "rec-memory-maya", how: "conversation", on: FIXTURE_TODAY, note: null }]);
    expect(world.decides).toEqual([]);
    expect(world.sends).toEqual([]);
    expect(world.paths).toContain(`/orbit/opportunities/${notice("memory")}`);
  });
  it("shortlists someone new on the way, as a first message does", async () => {
    expect(await recordContactedOutsideAction(outside())).toEqual({ ok: true, shortlisted: true });
    expect(world.decides).toEqual([{ opportunityId: notice("repair"), investigatorId: person("maya"), status: "confirmed", label: "moderate" }]);
    expect(world.outside).toEqual([{ recipientId: `rec-new-${person("maya").slice(-1)}`, how: "email", on: FIXTURE_TODAY, note: "Sent her the notice from my own inbox." }]);
    expect(world.sends).toEqual([]);
  });
  it("does not ask for an address on file or room under the team's limit, since nothing is sent", async () => {
    db.tables.outreach_recipients!.push(place("rec-memory-maya", "maya", "selected", "memory"));
    world.change = (f: WriteFacts): WriteFacts => ({ ...f, contacts: new Map(), team: { ...f.team, limit: 1 } });
    expect(await recordContactedOutsideAction(outside({ opportunityId: notice("memory") }))).toEqual({ ok: true, shortlisted: false });
    expect(world.outside).toHaveLength(1);
  });
  it("refuses someone Prospera has already written to, or who has answered", async () => {
    expect(await recordContactedOutsideAction(outside({ opportunityId: notice("tolerance") }))).toMatchObject({ ok: false, error: expect.stringContaining("a conversation with Maya is already on file") });
    expect(await recordContactedOutsideAction(outside({ opportunityId: notice("early"), investigatorId: person("sana") }))).toMatchObject({ ok: false, error: expect.stringContaining("already on file") });
    expect(wrote()).toBe(0);
  });
  it("refuses someone marked do not contact, someone not on the notice, and a notice that cannot be opened", async () => {
    world.change = withPerson("maya", { doNotContact: true });
    expect(await recordContactedOutsideAction(outside())).toEqual({ ok: false, error: "Nothing was recorded. Maya is marked do not contact on the profile." });
    world.change = (f: WriteFacts): WriteFacts => ({ ...f, page: { ...f.page, people: [] } });
    expect(await recordContactedOutsideAction(outside())).toEqual({ ok: false, error: "Nothing was recorded. They are not listed on this notice." });
    world.change = () => null;
    expect(await recordContactedOutsideAction(outside())).toEqual({ ok: false, error: "That opportunity could not be opened." });
    expect(wrote()).toBe(0);
  });
  it("refuses a day that has not come, a way it does not know, and an id that is not one", async () => {
    expect(await recordContactedOutsideAction(outside({ on: "2099-01-01" }))).toEqual({ ok: false, error: "That day has not come yet. Choose today or an earlier day." });
    for (const bad of [{ how: "fax" }, { on: "yesterday" }, { investigatorId: "x" }]) expect(await recordContactedOutsideAction(outside(bad) as never)).toEqual({ ok: false, error: "Choose how and when you contacted them." });
    expect(wrote()).toBe(0);
  });
  it("records nothing when the place on the notice changed while the form was open", async () => {
    // The page read them as shortlisted; by now someone has written to them.
    db.tables.outreach_recipients!.push(place("rec-memory-maya", "maya", "contacted", "memory"));
    world.change = withPerson("maya", { recipient: shortlisted });
    expect(await recordContactedOutsideAction(outside({ opportunityId: notice("memory") }))).toMatchObject({ ok: false, error: expect.stringContaining("place on this notice changed while this was open") });
    expect(world.outside).toEqual([]);
  });
  it("passes a refusal from the classic action through", async () => {
    db.tables.outreach_recipients!.push(place("rec-memory-maya", "maya", "selected", "memory"));
    world.outsideResult = { ok: false, error: "A conversation with Maya Chen is already on file for this notice. Nothing was changed." };
    expect(await recordContactedOutsideAction(outside({ opportunityId: notice("memory") }))).toEqual(world.outsideResult);
  });
  it("takes it back through the classic undo, for the person's own place on the notice", async () => {
    expect(await undoContactedOutsideOrbitAction({ opportunityId: notice("tolerance"), investigatorId: person("maya") })).toEqual({ ok: true });
    expect(world.outsideUndos).toEqual([{ recipientId: "rec-tolerance-maya" }]);
    expect(world.paths).toContain(`/orbit/opportunities/${notice("tolerance")}`);
  });
  it("says so when there is nothing to take back, or the classic undo refuses", async () => {
    expect(await undoContactedOutsideOrbitAction({ opportunityId: notice("repair"), investigatorId: person("maya") })).toEqual({ ok: false, error: "They are not on this notice any more. Nothing was undone." });
    world.outsideUndoResult = { ok: false, error: "Maya Chen was written to from Prospera, so there is nothing to undo here." };
    expect(await undoContactedOutsideOrbitAction({ opportunityId: notice("tolerance"), investigatorId: person("maya") })).toEqual(world.outsideUndoResult);
    expect(world.paths).toEqual([]);
  });
});
