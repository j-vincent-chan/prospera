/**
 * My research says what the office's profile of the person says: the same
 * papers, grants, studies and themes, counted the same way, and the same
 * records behind a notice. And it says nothing the investigator's side never
 * says. Everyone here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ on: true, asked: [] as Array<[string, unknown]>, fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/record/on", () => ({ recordOn: () => world.on }));
vi.mock("@/lib/orbit/people/atlas-source", async () => {
  const { fixtureResearch } = await import("@/lib/orbit/fixtures/research");
  return {
    readAtlasRecord: async (_db: unknown, id: string, opts: unknown) => {
      world.asked.push([id, opts]);
      if (world.fail) throw new Error("no answer");
      const record = fixtureResearch(id);
      return record ? { state: "ready", name: null, record } : { state: "not_in_atlas" };
    },
  };
});

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureMeRecord, fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureCorrections } from "@/lib/orbit/fixtures/record";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildInvestigatorPage } from "@/lib/orbit/investigator/model";
import { buildMeResearch, litWords, type RecordAnswer } from "@/lib/orbit/investigator/me-research";
import { isMeTab, ME_TABS, meTabOf } from "@/lib/orbit/investigator/me-tabs";
import { loadMeRecord } from "@/lib/orbit/investigator/me-research-load";
import { opportunityPath } from "@/lib/orbit/links/paths";
import { buildCareer } from "@/lib/orbit/people/career";
import { buildDirection } from "@/lib/orbit/people/direction";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildPapers, type ListedNotice } from "@/lib/orbit/people/papers";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch, type ResearchRecord } from "@/lib/orbit/people/research";
import { applyCorrections } from "@/lib/orbit/record/rules";
import { keepCorrection } from "@/lib/orbit/record/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!.id;
const maya = (papers: number | null = null) => fixtureResearch(MAYA, { papers })!;
const mine = (record: ResearchRecord) => buildMeResearch({ facts: fixtureResearchFacts(), answer: { state: "ready", record } });

/** The office's profile of the same person, built the way its page builds it. */
function office(record: ResearchRecord) {
  const view = buildResearch({ id: MAYA, name: "Maya Chen", today: FIXTURE_TODAY, record: withProfileColors(record) });
  const listed: ListedNotice[] = Array.from(fixtureStoredDetails(MAYA)).map(([id, d]) => ({ opportunityId: id, title: id, href: `/orbit/${id}`, pmids: d.pmids, awards: d.awards, trials: d.trials }));
  return { view, papers: buildPapers({ research: view, listed, firstName: "Maya" }), career: buildCareer({ research: view, listed, offered: [], firstName: "Maya", today: FIXTURE_TODAY }), funding: buildFunding({ research: view, listed, firstName: "Maya", today: FIXTURE_TODAY }), direction: buildDirection({ research: view, firstName: "Maya", today: FIXTURE_TODAY }) };
}

beforeEach(() => void Object.assign(world, { on: true, asked: [], fail: false }));

describe("the same counts as the office's profile", () => {
  const changed = applyCorrections(maya(), fixtureCorrections(MAYA), { who: null, today: FIXTURE_TODAY }).record;
  it.each([["as Atlas holds it", maya()], ["with six hundred papers", maya(600)], ["with the person's own corrections", changed], ["with a paper that is not counted", { ...maya(), papers: maya().papers.map((p, i) => (i ? p : { ...p, uncounted: true })) }]] as Array<[string, ResearchRecord]>)("%s", (_what, record) => {
    const me = mine(record);
    const theirs = office(record);
    const r = me.record!;
    const counted = theirs.papers.rows.filter((p) => !p.note).length;
    expect(me.lead).toMatch(new RegExp(`^${counted.toLocaleString("en-US")} papers, ${theirs.view.grants.rows!.length} grants and ${theirs.view.trials.rows!.length} study\\.`));
    expect(theirs.papers.line).toContain(`${counted.toLocaleString("en-US")} accepted papers`);
    expect(r.papers.line).toBe(theirs.papers.line.replace("Maya led", "You led"));
    expect([r.papers.counts.led, r.papers.counts.all]).toEqual([theirs.papers.counts.led, theirs.papers.counts.all]);
    // The same drawing: every dash, every bar, every year.
    expect(r.career.papers).toEqual(theirs.career.papers);
    expect(r.career.lanes.map((l) => [l.id, l.bars])).toEqual(theirs.career.lanes.map((l) => [l.id, l.bars]));
    expect(r.career.list).toEqual(theirs.career.list);
    // The same themes and the same ring.
    expect(r.themes.rows).toEqual(theirs.view.research.rows);
    expect(r.themes.who).toEqual(theirs.view.research.who);
    expect({ ...r.fingerprint, id: MAYA }).toEqual(theirs.view.fingerprint);
    // The same chart of when the grants end, the same awards and the same studies.
    const bars = (f: typeof r.funding) => f.chart && { own: f.chart.own.map((b) => [b.key, b.x, b.gold, b.gapX, b.note]), shared: f.chart.shared.map((b) => [b.key, b.x, b.note]), mark: f.chart.mark, years: f.chart.years };
    expect(bars(r.funding)).toEqual(bars(theirs.funding));
    const rows = (f: typeof r.funding) => [f.awards.rows?.map((a) => [a.key, a.part, a.years, a.ends, a.tone]), f.trials.rows?.map((t) => [t.nct, t.kind, t.years, t.status])];
    expect(rows(r.funding)).toEqual(rows(theirs.funding));
    // The same counts of where the work is heading.
    const cards = (d: typeof r.direction) => d && [...d.themes, d.led].map((c) => [c.key, c.word, c.bars]);
    expect(cards(r.direction)).toEqual(cards(theirs.direction));
    expect(r.background).toEqual({ education: theirs.view.summary.education, worksOn: theirs.view.summary.worksOn });
  });

  it("the key facts are counted from the same record, and each opens the section it came from", () => {
    const r = mine(maya()).record!;
    const theirs = office(maya());
    const counted = theirs.papers.rows.filter((p) => !p.note);
    const fact = (id: string) => r.facts.find((f) => f.id === id)!;
    expect([fact("papers").value, fact("led").value]).toEqual([String(counted.length), String(counted.filter((p) => p.led).length)]);
    expect([fact("awards").value, fact("studies").value]).toEqual([String(theirs.view.grants.rows!.length), String(theirs.view.trials.rows!.length)]);
    // The one grant of their own ends within a year, so the month is gold, as its bar is.
    expect([fact("runs").value, fact("runs").gold]).toEqual(["Aug 2027", true]);
    expect(r.facts.map((f) => f.tab)).toEqual(["research", "research", "grants", "grants", "trials"]);
    const few = buildMeResearch({ facts: fixtureResearchFacts(), answer: fixtureMeRecord("few") }).record!;
    expect(few.facts.find((f) => f.id === "awards")!.value).toBe("Not loaded yet");
  });

  it("has the profile's sections without Opportunities, and an address names one", () => {
    expect(ME_TABS).toEqual([["overview", "Overview"], ["research", "Research"], ["grants", "Grants"], ["trials", "Clinical Trials"], ["collaborators", "Collaborators"]]);
    expect(["grants", "opportunities", undefined, "record"].map((v) => isMeTab(v))).toEqual([true, false, false, false]);
    // Addresses from when the sections were tabs of one page still lead somewhere.
    expect([meTabOf("funding"), meTabOf("connections"), meTabOf("overview"), meTabOf("opportunities"), meTabOf(undefined), meTabOf(["research"])]).toEqual(["grants", "collaborators", "overview", null, null, null]);
  });
});

describe("read against an opportunity", () => {
  it("lights the records the office's profile lights for the same notice", () => {
    const r = mine(maya()).record!;
    const theirs = office(maya()).career.lit;
    expect(r.against.length).toBeGreaterThan(1);
    for (const a of r.against) {
      expect(r.career.lit[a.id]!.length, a.title).toBeGreaterThan(0);
      expect(r.career.lit[a.id], a.title).toEqual(theirs[a.id]);
      expect(a.href).toBe(opportunityPath("me", a.id));
    }
  });

  it("offers only what is on their own page and rests on a record of theirs", () => {
    const facts = fixtureResearchFacts();
    facts.facts.cards[0]!.cited = [];
    const r = buildMeResearch({ facts, answer: fixtureMeRecord() }).record!;
    const onPage = facts.facts.cards.map((c) => c.opportunityId);
    expect(r.against.every((a) => onPage.includes(a.id))).toBe(true);
    expect(r.against.map((a) => a.id)).not.toContain(onPage[0]);
  });

  it("says how many light up, and does not say all where some are not drawn", () => {
    expect(litWords(3, 3)).toBe("Three records light up. They are what connected you with this.");
    expect(litWords(1, 1)).toBe("One record lights up. It is what connected you with this.");
    expect(litWords(3, 2)).toBe("3 records connected you with this. Two are in the drawing.");
    expect(litWords(1, 0)).toBe("The record that connected you with this is not in the drawing.");
    expect(litWords(2, 0)).toBe("The 2 records that connected you with this are not in the drawing.");
  });
});

describe("what it never says", () => {
  it("no fit, score or gap, no one else's name, nothing addressed to the office, and no id of the person's", () => {
    const me = mine(maya());
    // Their own name heads their own page, and is said nowhere else.
    expect(me.name).toBe("Maya Chen");
    const text = JSON.stringify({ ...me, name: "" });
    // "gap" here is only ever the time between a grant ending and its renewal starting.
    expect(text).not.toMatch(/"tier"|"score"|"gap":"|close fit|worth checking|possible lead|stored answer|"why"|recommended/i);
    for (const p of FIXTURE_PEOPLE) expect(text, p.name).not.toContain(p.name);
    expect(text).not.toMatch(/Maya|\btheir own\b|this person|helps run|Ask about|bridge/);
    expect(me.record!.funding.notes.map((n) => n.id)).toEqual(["gap", "unseen"]);
    expect(me.record!.funding.sentence).toBe("The grant that pays for your own research ends within 9 months, on August 31, 2027.");
    expect(me.record!.funding.shared).toBe("A program you help run lasts to 2030.");
    expect(me.record!.direction!.heading).toBe("Where your work is heading");
    expect(me.record!.direction!.led.text).toMatch(/^You led /);
    expect(me.record!.who.brief!.from).toBe("From your UCSF profile");
    expect(text).not.toContain(MAYA);
    expect(text).not.toContain("/orbit/opportunities");
  });

  it("the cards themselves do not carry the numbers", () => {
    const { facts } = fixtureResearchFacts();
    expect(facts.cards.some((c) => c.numbers?.pmids.length)).toBe(true);
    expect(JSON.stringify(buildInvestigatorPage(facts))).not.toMatch(/"numbers"|"pmids"/);
  });
});

describe("someone with little or nothing on record", () => {
  it.each([["not_in_atlas", "no research record for you yet"], ["unavailable", "try again"]] as const)("%s keeps their own words and says why", (state, said) => {
    const me = buildMeResearch({ facts: fixtureResearchFacts({ learned: true }), answer: { state } as RecordAnswer });
    expect(me.record).toBeNull();
    expect(me.none).toContain(said);
    expect(me.own.directions.rows).toHaveLength(1);
    expect(me.own.learned).toHaveLength(1);
    expect(me.own.cadence).toBe("four_weeks");
  });

  it("too few to draw is a list, with nothing to read it against, and grants not loaded are not called none", () => {
    const me = buildMeResearch({ facts: fixtureResearchFacts(), answer: fixtureMeRecord("few") });
    expect(me.record!.career.mode).toBe("list");
    expect(me.record!.against).toEqual([]);
    expect(me.lead).toBe("2 papers.");
    expect(me.record!.career.notes.join(" ")).toContain("not loaded yet for you");
  });

  it("an empty record says so", () => {
    const me = mine({ ...maya(), themes: [], papers: [], grants: [], trials: [] });
    expect(me.lead).toBe("No paper, grant or study of yours is on file.");
    expect(me.record!.themes.rows).toEqual([]);
    expect(me.record!.themes.sentence).toBe("No paper of yours is on file, so there is nothing to group into themes.");
    expect(me.record!.funding.awards.line).toBe("No NIH award on record.");
    expect(me.record!.direction).toBeNull();
  });
});

describe("reading it", () => {
  const OFFICE = "00000000-0000-4000-8000-0000000000a1";
  const OTHER = "00000000-0000-4000-8000-0000000000a2";
  const papersFor = async (db: ReturnType<typeof memoryDb>, teamId: string) => {
    const a = await loadMeRecord(db as never, { investigatorId: MAYA, teamId }, FIXTURE_TODAY);
    return a.state === "ready" ? a.record.papers.length : a.state;
  };
  const kept = async () => {
    const db = memoryDb({ record_corrections: [] });
    await keepCorrection(db as never, { investigatorId: MAYA, teamId: OFFICE, row: { kind: "paper", key: "fixture-maya-0-02", label: "A paper", field: "not_mine", oldValue: "mine", newValue: "not_mine", note: null }, replaces: [], now: new Date(`${FIXTURE_TODAY}T18:00:00Z`) });
    return db;
  };

  it("carries the corrections this office's profile shows, no other office's, and asks for no one else", async () => {
    const db = await kept();
    const all = maya().papers.length;
    expect(await papersFor(db, OFFICE)).toBe(all - 1);
    expect(await papersFor(db, OTHER)).toBe(all);
    world.on = false;
    expect(await papersFor(db, OFFICE)).toBe(all);
    expect(world.asked).toEqual(Array.from({ length: 3 }, () => [MAYA, { alone: true }]));
  });

  it("answers that it could not be read rather than fail the page", async () => {
    world.fail = true;
    expect(await papersFor(await kept(), OFFICE)).toBe("unavailable");
  });
});
