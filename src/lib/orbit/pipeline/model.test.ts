/**
 * The Pipeline's rules: that its columns are the Outreach board's own rows
 * (so the counts cannot differ), that a match is in the Outcome column or
 * the parked list in exactly the cases where the board leaves it out, and
 * the words each row and date is given.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePipelineFacts } from "@/lib/orbit/fixtures/pipeline";
import { BOARD_STAGE, BOARD_STATE, buildDates, buildPipeline, DATE_WORD, endOf, namesLine, pipelineHref, pipelineViewOf, PIPELINE_STAGES, stepWords, suggestPerson, type EndedFacts, type LiveFacts, type PipelineFacts } from "@/lib/orbit/pipeline/model";
import { STATE_WORD } from "@/lib/orbit/state";
import { matchView, type MatchState, type PursuitStage } from "@/lib/outreach/matches";
import type { OutreachStage, RecipientStatus } from "@/lib/outreach/types";

const TODAY = "2026-12-21";
const STATUSES: RecipientStatus[] = ["selected", "contacted", "replied_interested", "replied_maybe", "replied_not_now", "declined", "bounced"];
const PURSUITS: Array<PursuitStage | null> = [null, "pursuing", "submitted", "outcome", "parked", "closed"];
const ITEM_STAGES: OutreachStage[] = ["triage", "contacting", "developing", "submitted", "outcome", "parked"];
const BOARD_STATES = Object.keys(BOARD_STAGE) as MatchState[];

const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function live(n: number, state: MatchState, over: Partial<LiveFacts> = {}): LiveFacts {
  return { recipientId: uid(500 + n), opportunityId: uid(100 + n), investigatorId: uid(n), name: `Person ${n}`, title: `Notice ${n}`, state, contactedAt: "2026-12-10T17:00:00Z", repliedAt: null, stageChangedAt: null, due: "2027-02-05", step: null, thread: [], ...over };
}

function ended(n: number, end: EndedFacts["end"], over: Partial<EndedFacts> = {}): EndedFacts {
  return { recipientId: uid(700 + n), opportunityId: uid(100 + n), investigatorId: uid(n), name: `Person ${n}`, title: `Notice ${n}`, end, outcome: null, note: null, changedAt: "2026-12-01T17:00:00Z", ...over };
}

function facts(over: Partial<PipelineFacts> = {}): PipelineFacts {
  return { today: TODAY, view: "stage", community: null, members: null, live: [], ended: [], replyWindowDays: 10, canMove: true, dates: null, ...over };
}

describe("where a match sits", () => {
  it("is off the Outreach board in exactly the cases where the Pipeline calls it ended", () => {
    let checked = 0;
    for (const status of STATUSES) {
      for (const pursuitStage of PURSUITS) {
        for (const itemStage of ITEM_STAGES) {
          const view = matchView({ status, contactedAt: "2026-12-10T17:00:00Z", pursuitStage, nextStep: null, nextStepDate: null, itemStage, routingDate: null, confirmed: false, replyWindowDays: 10, council: null, today: TODAY });
          const end = endOf({ status, pursuitStage, itemStage });
          expect(end == null, `${status} / ${pursuitStage} / ${itemStage}`).toBe(view != null);
          checked++;
        }
      }
    }
    expect(checked).toBe(STATUSES.length * PURSUITS.length * ITEM_STAGES.length);
  });

  it("says a match's own stage before the notice's", () => {
    expect(endOf({ status: "contacted", pursuitStage: "outcome", itemStage: "parked" })).toBe("outcome");
    expect(endOf({ status: "declined", pursuitStage: "closed", itemStage: "contacting" })).toBe("closed");
    expect(endOf({ status: "declined", pursuitStage: null, itemStage: "contacting" })).toBe("not_for_me");
    expect(endOf({ status: "contacted", pursuitStage: null, itemStage: "parked" })).toBe("parked");
    expect(endOf({ status: "contacted", pursuitStage: "pursuing", itemStage: "developing" })).toBeNull();
  });

  it("gives every state the board has a column, except ready to send", () => {
    for (const state of BOARD_STATES) {
      expect(BOARD_STATE[state]).toBeTruthy();
      if (state === "ready") expect(BOARD_STAGE[state]).toBeNull();
      else expect(PIPELINE_STAGES).toContain(BOARD_STAGE[state]);
    }
  });
});

describe("the stage counts", () => {
  // One row of the board in every state it has, and two in some.
  const rows = [live(1, "ready"), live(2, "ready"), live(3, "sent_waiting"), live(4, "sent_no_reply"), live(5, "bounced"), live(6, "replied_interested"), live(7, "replied_maybe"), live(8, "replied_not_now"), live(9, "pursuing"), live(10, "pursuing"), live(11, "submitted")];

  it("are the Outreach board's own rows, counted by the state the board gave each", () => {
    const page = buildPipeline(facts({ live: rows }));
    const count = (...states: MatchState[]): number => rows.filter((r) => states.includes(r.state)).length;
    const column = (stage: string) => page.columns.find((c) => c.stage === stage)!;
    expect(column("asked").count).toBe(count("sent_waiting", "sent_no_reply", "bounced"));
    expect(column("answered").count).toBe(count("replied_interested", "replied_maybe", "replied_not_now"));
    expect(column("developing").count).toBe(count("pursuing"));
    expect(column("submitted").count).toBe(count("submitted"));
    for (const c of page.columns) expect(c.count).toBe(c.rows.length);
    // Every row of the board is in one of the four columns, or is counted as not asked: nothing is lost or counted twice.
    const moving = page.columns.filter((c) => c.stage !== "outcome").reduce((n, c) => n + c.count, 0);
    expect(moving + page.notAsked).toBe(rows.length);
    expect(page.notAsked).toBe(count("ready"));
    const ids = page.columns.flatMap((c) => c.rows.map((r) => r.recipientId));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("add up to the numbers the Outreach board shows over its own groups", () => {
    // Every match the board can list, through the board's own rule, with the group it files each under.
    const listed: Array<{ row: LiveFacts; group: string }> = [];
    let n = 0;
    for (const status of STATUSES) {
      for (const pursuitStage of PURSUITS) {
        for (const contactedAt of ["2026-12-01T17:00:00Z", "2026-12-18T17:00:00Z"]) {
          const view = matchView({ status, contactedAt, pursuitStage, nextStep: null, nextStepDate: null, itemStage: "contacting", routingDate: null, confirmed: false, replyWindowDays: 10, council: null, today: TODAY });
          if (view) listed.push({ row: live(++n, view.state, { contactedAt }), group: view.group });
        }
      }
    }
    const page = buildPipeline(facts({ live: listed.map((x) => x.row) }));
    const inGroup = (group: string): number => listed.filter((x) => x.group === group).length;
    const count = (stage: string): number => page.columns.find((c) => c.stage === stage)!.count;
    // "In progress" on the board is Developing and Submitted here.
    expect(count("developing") + count("submitted")).toBe(inGroup("progress"));
    // "Needs you now" and "Waiting" on the board are Asked, Answered and the shortlisted matches not sent yet.
    expect(count("asked") + count("answered") + page.notAsked).toBe(inGroup("now") + inGroup("waiting"));
    // The board's "No reply in 10 days" filter is the Asked rows that say no answer yet.
    expect(page.columns[0]!.rows.filter((r) => r.wait.startsWith("No answer yet")).length).toBe(listed.filter((x) => x.row.state === "sent_no_reply").length);
    // And "Everything" on the board is all of it.
    expect(count("asked") + count("answered") + count("developing") + count("submitted") + page.notAsked).toBe(listed.length);
    expect(listed.length).toBeGreaterThan(20);
  });

  it("says in a sentence how the columns add up to the board", () => {
    expect(buildPipeline(facts({ live: rows })).tally).toBe("2 shortlisted matches are not sent yet and in no column. Asked, Answered, Developing and Submitted hold the other 9 of the 11 matches Outreach lists.");
    expect(buildPipeline(facts({ live: rows.slice(1, 4) })).tally).toBe("1 shortlisted match is not sent yet and in no column. Asked, Answered, Developing and Submitted hold the other 2 of the 3 matches Outreach lists.");
    expect(buildPipeline(facts({ live: rows.slice(2, 5) })).tally).toBe("Asked, Answered, Developing and Submitted hold the 3 matches Outreach lists.");
    expect(buildPipeline(facts({ live: [] })).tally).toBeNull();
  });

  it("holds for the invented board, with and without the later stages", () => {
    for (const later of [false, true]) {
      const f = fixturePipelineFacts({ community: null, view: "stage", later });
      const page = buildPipeline(f);
      const byStage = (stage: string) => f.live!.filter((m) => BOARD_STAGE[m.state] === stage).length;
      for (const c of page.columns.filter((x) => x.stage !== "outcome")) expect(c.count, `${c.stage} later=${later}`).toBe(byStage(c.stage));
      expect(page.columns.find((c) => c.stage === "outcome")!.count).toBe(f.ended!.filter((e) => e.end !== "parked").length);
      expect(page.parked.length).toBe(f.ended!.filter((e) => e.end === "parked").length);
    }
    const opening = buildPipeline(fixturePipelineFacts({ community: null, view: "stage", later: false }));
    expect(opening.columns.map((c) => [c.word, c.count])).toEqual([["Asked", 3], ["Answered", 2], ["Developing", 0], ["Submitted", 0], ["Outcome", 0]]);
    expect(opening.notAsked).toBe(1);
  });

  it("counts only the chosen community's people, in the columns and in the sentence", () => {
    const page = buildPipeline(facts({ live: rows, members: new Set([uid(1), uid(3), uid(9)]), community: { label: "ImmunoX", slug: "immunox" } }));
    expect(page.overline).toBe("Pipeline · ImmunoX");
    expect(page.columns.map((c) => c.count)).toEqual([1, 0, 1, 0, 0]);
    expect(page.notAsked).toBe(1);
    expect(page.tally).toContain("the other 2 of the 3 matches");
    expect(page.hrefs).toEqual({ stage: "/orbit/pipeline?community=immunox", dates: "/orbit/pipeline?view=dates&community=immunox" });
  });

  it("puts what is finished in Outcome, and what is parked below, never in a moving column", () => {
    const page = buildPipeline(facts({ live: rows, ended: [ended(20, "outcome", { outcome: "funded" }), ended(21, "closed", { note: "Not this cycle." }), ended(22, "not_for_me"), ended(23, "parked", { note: "Waiting on the core." })] }));
    const outcome = page.columns.find((c) => c.stage === "outcome")!;
    expect(outcome.rows.map((r) => [r.name, r.stateWord, r.wait])).toEqual([
      ["Person 20", "Funded", "Recorded Dec 1"],
      ["Person 21", STATE_WORD.closed, "Closed for this round, Dec 1"],
      ["Person 22", STATE_WORD.not_for_me, "They said it is not for them, Dec 1"],
    ]);
    expect(outcome.rows[0]!.tone).toBe("mint");
    expect(outcome.rows[1]!.lines).toEqual(["Closed for this round, Dec 1.", "The note that went with it: Not this cycle."]);
    expect(page.parked.map((r) => [r.name, r.wait])).toEqual([["Person 23", "Set down for now, Dec 1"]]);
    for (const r of [...outcome.rows, ...page.parked]) expect([r.moves, r.outcomes, r.canStep]).toEqual([[], [], false]);
  });
});

describe("a row", () => {
  const row = (m: LiveFacts, over: Partial<PipelineFacts> = {}) => buildPipeline(facts({ live: [m], ...over })).columns.flatMap((c) => c.rows)[0]!;

  it("says who is waiting on whom, and for how long", () => {
    expect(row(live(1, "sent_waiting", { name: "Maya Chen", contactedAt: "2026-12-17T17:00:00Z" })).wait).toBe("Waiting on Maya, 4 days");
    expect(row(live(1, "sent_waiting", { name: "Maya Chen", contactedAt: `${TODAY}T08:00:00Z` })).wait).toBe("Waiting on Maya, since today");
    expect(row(live(1, "sent_waiting", { name: "Maya Chen", contactedAt: null })).wait).toBe("Waiting on Maya");
    expect(row(live(1, "replied_interested", { repliedAt: "2026-12-19T17:00:00Z" })).wait).toBe("Waiting on you, 2 days");
    expect(row(live(1, "pursuing")).wait).toBe("Sponsor date Feb 5");
    expect(row(live(1, "pursuing", { due: null })).wait).toBe("No sponsor date published");
    expect(row(live(1, "submitted", { stageChangedAt: "2026-12-11T17:00:00Z" })).wait).toBe("Submitted Dec 11");
    expect(row(live(1, "submitted")).wait).toBe("The day was not recorded");
  });

  it("says no answer yet, never quiet, once the team's own window has passed", () => {
    const r = row(live(1, "sent_no_reply", { contactedAt: "2026-12-10T17:00:00Z" }));
    expect(r.wait).toBe("No answer yet, 11 days");
    expect(r.late).toBe(true);
    expect(r.lines).toContain("The team waits 10 days for an answer, and 11 have passed.");
    expect(JSON.stringify(buildPipeline(fixturePipelineFacts({ community: null, view: "stage", later: true })))).not.toMatch(/quiet/i);
  });

  it("says a failed address in words", () => {
    const r = row(live(1, "bounced"));
    expect([r.stateWord, r.wait, r.late, r.tone]).toEqual([STATE_WORD.address_failed, "The message did not arrive", true, "red"]);
  });

  it("shows the strategist's own step, and marks one past its day", () => {
    expect(stepWords({ text: " Call about aims ", date: "2027-01-05" }, TODAY)).toEqual({ text: "Next: Call about aims, Jan 5", late: false });
    expect(stepWords({ text: "Look again", date: "2026-12-18" }, TODAY)).toEqual({ text: "Next: Look again, was due Dec 18", late: true });
    expect(stepWords({ text: "Look again", date: null }, TODAY)).toEqual({ text: "Next: Look again", late: false });
    expect(stepWords({ text: "   ", date: "2027-01-05" }, TODAY)).toBeNull();
    const r = row(live(1, "sent_waiting", { step: { text: "Look again", date: "2026-12-18" } }));
    expect([r.next, r.late]).toEqual(["Next: Look again, was due Dec 18", true]);
  });

  it("offers the stages a match can move to, with one primary at most", () => {
    const ids = (state: MatchState) => row(live(1, state)).moves.map((m) => `${m.id}${m.primary ? "*" : ""}`);
    expect(ids("sent_waiting")).toEqual(["park"]);
    expect(ids("sent_no_reply")).toEqual(["park"]);
    expect(ids("bounced")).toEqual(["close", "park"]);
    expect(ids("replied_interested")).toEqual(["developing*", "close"]);
    expect(ids("replied_maybe")).toEqual(["developing", "close"]);
    expect(ids("replied_not_now")).toEqual(["close*", "park"]);
    expect(ids("pursuing")).toEqual(["submitted*", "park", "close"]);
    expect(ids("submitted")).toEqual([]);
    for (const state of BOARD_STATES.filter((s) => s !== "ready")) expect(row(live(1, state)).moves.filter((m) => m.primary).length).toBeLessThanOrEqual(1);
  });

  it("offers an outcome for a submitted match only: funded, not funded or withdrawn", () => {
    expect(row(live(1, "submitted")).outcomes.map((m) => [m.label, m.stage, m.outcome])).toEqual([["Funded", "outcome", "funded"], ["Not funded", "outcome", "not_funded"], ["Withdrawn", "outcome", "withdrawn"]]);
    expect(row(live(1, "pursuing")).outcomes).toEqual([]);
  });

  it("offers nothing to move where the database cannot hold a stage, and says so", () => {
    const page = buildPipeline(facts({ live: [live(1, "replied_interested"), live(2, "submitted")], canMove: false }));
    for (const r of page.columns.flatMap((c) => c.rows)) expect([r.moves, r.outcomes, r.canStep]).toEqual([[], [], false]);
    expect(page.notes).toEqual(["This database cannot hold a stage yet, so nothing can be moved from here."]);
  });

  it("links to the match on its notice's page and to the person, keeping the community", () => {
    const r = buildPipeline(facts({ live: [live(1, "sent_waiting")], community: { label: "ImmunoX", slug: "immunox" } })).columns[0]!.rows[0]!;
    expect(r.matchHref).toBe(`/orbit/opportunities/${uid(101)}?community=immunox&evidence=${uid(1)}`);
    expect(r.personHref).toBe(`/orbit/people/${uid(1)}?community=immunox`);
  });

  it("never shows a score, a percentage or a probability", () => {
    const text = JSON.stringify(buildPipeline(fixturePipelineFacts({ community: null, view: "dates", later: true })));
    expect(text).not.toMatch(/\d\s?%|\bscore\b|probab/i);
  });
});

describe("when something could not be read", () => {
  it("lists nothing and says so, and does not call it empty", () => {
    const page = buildPipeline(facts({ live: null, ended: null }));
    expect(page.notes).toEqual(["The Outreach records could not be read, so nothing is listed here."]);
    expect(page.tally).toBeNull();
    expect(page.columns.every((c) => c.count === 0)).toBe(true);
  });

  it("says the Outcome column is empty because it could not be read", () => {
    expect(buildPipeline(facts({ live: [live(1, "sent_waiting")], ended: null })).notes).toEqual(["Finished and parked matches could not be read, so the Outcome column is empty."]);
  });

  it("says the dates could not be read", () => {
    const page = buildPipeline(facts({ view: "dates", live: [live(1, "sent_waiting")], dates: null }));
    expect(page.notes).toContain("The dates could not be read.");
    expect(page.dates).toBeNull();
    expect(page.datesEmpty).toBeNull();
  });
});

describe("by date", () => {
  const moving = [live(1, "sent_waiting", { name: "Omar Bell" }), live(2, "pursuing", { name: "Maya Chen", opportunityId: uid(101) }), live(3, "replied_maybe", { name: "Theo Shah", opportunityId: uid(101) }), live(4, "submitted", { name: "Sana Ellis" })];
  const opts = { today: TODAY, slug: null };

  it("lists a notice's date once, with everyone moving on it", () => {
    const rows = buildDates([{ date: "2027-01-27", kind: "sponsor", opportunityId: uid(101) }, { date: "2027-01-27", kind: "sponsor", opportunityId: uid(101) }], moving, opts);
    expect(rows.map((r) => [r.day, r.word, r.who, r.when, r.href])).toEqual([["Jan 27", "Sponsor date", "Maya Chen and 2 more", "in 37 days", `/orbit/opportunities/${uid(101)}`]]);
    expect(namesLine(["Maya Chen", "Theo Shah"])).toBe("Maya Chen and Theo Shah");
    expect(namesLine(["Maya Chen"])).toBe("Maya Chen");
  });

  it("leaves out a date on a notice nobody is moving on", () => {
    expect(buildDates([{ date: "2027-01-27", kind: "sponsor", opportunityId: uid(999) }], moving, opts)).toEqual([]);
    // Ready to send is not moving: the caller passes only the rows that are in a column.
    const page = buildPipeline(facts({ view: "dates", live: [live(1, "ready")], dates: [{ date: "2027-01-27", kind: "sponsor", opportunityId: uid(101) }] }));
    expect(page.dates).toEqual([]);
    expect(page.datesEmpty).toBe("No dates yet. They appear when someone is asked.");
  });

  it("drops a date that has passed, but keeps a follow-up until it is cleared", () => {
    const rows = buildDates(
      [
        { date: "2026-12-01", kind: "sponsor", opportunityId: uid(101) },
        { date: "2026-12-18", kind: "follow", opportunityId: uid(101), recipientId: uid(501), text: "Look again" },
      ],
      moving,
      opts,
    );
    expect(rows.map((r) => [r.word, r.who, r.when, r.past, r.text, r.href])).toEqual([["Follow up", "Omar Bell", "3 days ago", true, "Look again", `/orbit/opportunities/${uid(101)}?evidence=${uid(1)}`]]);
  });

  it("calls the office's routing day OSR routing, and keeps Internal deadline for the campus program's", () => {
    expect(DATE_WORD.routing).toBe("OSR routing");
    expect(DATE_WORD.internal).toBe("Internal deadline");
    const rows = buildDates([{ date: "2027-01-20", kind: "routing", opportunityId: uid(104) }, { date: "2027-01-20", kind: "internal", opportunityId: uid(104) }, { date: "2027-01-20", kind: "sponsor", opportunityId: uid(104) }], moving, opts);
    // The office's dates before the sponsor's own, where they share a day.
    expect(rows.map((r) => [r.word, r.office])).toEqual([["Internal deadline", true], ["OSR routing", true], ["Sponsor date", false]]);
  });

  it("puts the soonest first and names the month of each", () => {
    const rows = buildDates([{ date: "2027-02-05", kind: "sponsor", opportunityId: uid(104) }, { date: "2026-12-29", kind: "internal", opportunityId: uid(104) }, { date: `${TODAY}`, kind: "letter", opportunityId: uid(104) }], moving, opts);
    expect(rows.map((r) => [r.month, r.day, r.when])).toEqual([["December 2026", "Dec 21", "today"], ["December 2026", "Dec 29", "in 8 days"], ["February 2027", "Feb 5", "in 46 days"]]);
  });

  it("ignores a date that is not a day", () => {
    expect(buildDates([{ date: "soon", kind: "sponsor", opportunityId: uid(101) }], moving, opts)).toEqual([]);
  });

  it("lists the invented dates for the people who have been asked", () => {
    const page = buildPipeline(fixturePipelineFacts({ community: null, view: "dates", later: false }));
    expect(page.dates!.length).toBeGreaterThan(4);
    expect(page.dates![0]).toMatchObject({ word: "Follow up", who: "Omar Bell", past: true, text: "Look again" });
    // Nothing for the notice whose only match is still on the shortlist.
    const shortlisted = fixturePipelineFacts({ community: null, view: "dates", later: false }).live!.filter((m) => m.state === "ready");
    expect(shortlisted.length).toBe(1);
    const others = new Set(fixturePipelineFacts({ community: null, view: "dates", later: false }).live!.filter((m) => m.state !== "ready").map((m) => m.opportunityId));
    if (!others.has(shortlisted[0]!.opportunityId)) expect(page.dates!.some((d) => d.href.includes(shortlisted[0]!.opportunityId))).toBe(false);
    expect(FIXTURE_TODAY).toBe(TODAY);
  });
});

describe("the address", () => {
  it("names the view, and falls back to by stage", () => {
    expect(pipelineViewOf("dates")).toBe("dates");
    for (const other of [undefined, null, "stage", "nonsense", ["dates"]]) expect(pipelineViewOf(other)).toBe("stage");
    expect(pipelineHref("stage", null)).toBe("/orbit/pipeline");
    expect(pipelineHref("dates", null)).toBe("/orbit/pipeline?view=dates");
  });
});

describe("filing a conversation", () => {
  it("lists everyone with a place, with each place and where it stands", () => {
    const page = buildPipeline(facts({ live: [live(1, "sent_waiting", { name: "Omar Bell", title: "B notice" }), live(2, "ready", { name: "Omar Bell", investigatorId: uid(1), title: "A notice" })], ended: [ended(3, "outcome", { name: "Theo Shah", outcome: "funded" })] }));
    expect(page.log).toEqual([
      { id: uid(1), name: "Omar Bell", places: [{ recipientId: uid(502), title: "A notice", stateWord: STATE_WORD.shortlisted }, { recipientId: uid(501), title: "B notice", stateWord: STATE_WORD.asked }] },
      { id: uid(3), name: "Theo Shah", places: [{ recipientId: uid(703), title: "Notice 3", stateWord: "Funded" }] },
    ]);
  });

  const people = [{ id: "maya", name: "Maya Chen" }, { id: "omar", name: "Omar Bell" }, { id: "ines", name: "Inés Duarte" }, { id: "theo", name: "Theo Shah" }];

  /** Two placeholders who share a family name. */
  const SHARED = [{ id: "a", name: "First Example" }, { id: "b", name: "Second Example" }];

  it("suggests the one person a pasted note names", () => {
    expect(suggestPerson("Spoke with Maya Chen this morning about the aims.", people)).toBe("maya");
    expect(suggestPerson("Call with Dr. Bell: wants to wait for the spring cycle.", people)).toBe("omar");
    expect(suggestPerson("theo says the imaging core is booked", people)).toBe("theo");
    // An accent in the name, and none in what was pasted.
    expect(suggestPerson("Ines Duarte replied by phone.", people)).toBe("ines");
  });

  it("suggests nobody when no one is named, or when more than one could be meant", () => {
    expect(suggestPerson("Spoke with the lab manager about timing.", people)).toBeNull();
    expect(suggestPerson("Maya and Omar both joined.", people)).toBeNull();
    expect(suggestPerson("", people)).toBeNull();
    expect(suggestPerson("Met Example today.", SHARED)).toBeNull();
    // A name inside a longer word is not that name.
    expect(suggestPerson("The bellwether result came in.", people)).toBeNull();
  });

  it("prefers the whole name where a family name is shared", () => {
    expect(suggestPerson("Met Second Example today.", SHARED)).toBe("b");
  });
});
