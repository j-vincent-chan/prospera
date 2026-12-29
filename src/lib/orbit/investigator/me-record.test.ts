/**
 * A correction made in My record is seen on every page of the person's at
 * once, and an undo puts every one of them back. Saved and undone through
 * the real rules and the real store, over an invented database. Everyone
 * here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ reads: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/record/on", () => ({ recordOn: () => true, recordSendOn: () => false }));
vi.mock("@/lib/orbit/people/atlas-source", async () => {
  const { fixtureResearch } = await import("@/lib/orbit/fixtures/research");
  return {
    readAtlasRecord: async (_db: unknown, id: string, opts: unknown) => (world.reads.push(opts), { state: "ready", record: fixtureResearch(id)! }),
    readAtlasGrants: async (_db: unknown, id: string) => ({ state: "ready", grants: fixtureResearch(id)!.grants }),
  };
});

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildMeRecord } from "@/lib/orbit/investigator/me-record";
import { buildMeResearch } from "@/lib/orbit/investigator/me-research";
import { loadMeRecord } from "@/lib/orbit/investigator/me-research-load";
import { buildMeFunding } from "@/lib/orbit/investigator/time";
import { loadMeGrants } from "@/lib/orbit/investigator/time-load";
import { loadRecordFacts } from "@/lib/orbit/record/load";
import { checkCorrection, MATCHING_WAITS, type Asked } from "@/lib/orbit/record/rules";
import { keepCorrection, readOwnCorrections, undoCorrection } from "@/lib/orbit/record/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!.id;
const OFFICE = "00000000-0000-4000-8000-0000000000a1";
const AWARD = "fixture-award-maya";
const LINK = { investigatorId: MAYA, teamId: OFFICE };
let db: ReturnType<typeof memoryDb>;

/** What each of the person's pages says about the award and the paper counts. */
async function pages() {
  const [facts, grants, record] = await Promise.all([loadRecordFacts(db as never, LINK as never, FIXTURE_TODAY), loadMeGrants(db as never, LINK as never, FIXTURE_TODAY), loadMeRecord(db as never, LINK as never, FIXTURE_TODAY)]);
  const today = buildMeFunding(grants, FIXTURE_TODAY, "ucsf");
  const research = buildMeResearch({ facts: fixtureResearchFacts(), answer: record });
  const mine = buildMeRecord(facts!, "ucsf");
  return {
    bar: today.items.find((i) => i.id === `grant:${AWARD}`)?.due ?? null,
    renewal: today.items.find((i) => i.id === "renewal")?.due ?? null,
    said: today.items.find((i) => i.id === `grant:${AWARD}`)?.said,
    career: JSON.stringify(research.record!.career.lanes),
    papers: research.record!.papers.counts.all,
    today,
    mine,
  };
}
async function save(asked: Asked): Promise<string> {
  const have = (await readOwnCorrections(db as never, MAYA))!;
  const checked = checkCorrection(asked, { source: fixtureResearch(MAYA)!, have, now: `${FIXTURE_TODAY}T12:00:00.000Z` });
  if (!checked.ok) throw new Error(checked.error);
  const kept = await keepCorrection(db as never, { investigatorId: MAYA, teamId: OFFICE, row: checked.row, replaces: checked.replaces, now: new Date(`${FIXTURE_TODAY}T18:00:00Z`) });
  if (!kept.ok) throw new Error(kept.why);
  return kept.id;
}

beforeEach(() => {
  world.reads = [];
  db = memoryDb({ record_corrections: [], investigators: [{ id: MAYA, full_name: "Maya Chen", archived_at: null }], teams: [{ id: OFFICE, name: "Research Development" }] });
});

describe("a corrected end date", () => {
  it("moves the funding bar, the renewal date and the career line at once, and undo puts all of them back", async () => {
    const before = await pages();
    expect([before.bar, before.renewal]).toEqual(["2027-08-31", "2027-03-05"]);
    expect(before.mine.funding!.lines.every((l) => l.was === null)).toBe(true);

    const id = await save({ kind: "grant", key: AWARD, field: "end_date", value: "2028-08-31", note: null });
    const after = await pages();
    // The award now ends too far ahead for a renewal to be next.
    expect([after.bar, after.renewal]).toEqual(["2028-08-31", null]);
    expect(after.said).toContain("Your change, ");
    expect(after.career).not.toBe(before.career);
    expect(after.mine.made[`grant:${AWARD}`]).toEqual([{ id, line: "The end date: August 31, 2028. NIH says: August 31, 2027." }]);
    expect(after.mine.funding!.lines.filter((l) => l.was)).toEqual([
      { id: `grant:${AWARD}`, title: "R01 Regulatory T cells and beta cell survival", now: "Ends August 31, 2028", was: "ends August 31, 2027" },
      { id: "renewal", title: "Next renewal date for your R01", now: null, was: "March 5, 2027" },
    ]);

    expect(await undoCorrection(db as never, { investigatorId: MAYA, id })).toBeTruthy();
    const back = await pages();
    expect([back.bar, back.renewal, back.said, back.career]).toEqual([before.bar, before.renewal, before.said, before.career]);
    expect(back.mine.made).toEqual({});
    expect(back.mine.funding).toEqual(before.mine.funding);
  });

  it("My record says what Today says, line for line", async () => {
    await save({ kind: "grant", key: AWARD, field: "counted_as", value: "shared", note: null });
    const p = await pages();
    expect(p.mine.funding!.lines.filter((l) => l.now).map((l) => [l.id, l.title])).toEqual(p.today.items.map((i) => [i.id, i.title]));
    expect(p.mine.funding!.note).toBe(p.today.note);
  });
});

describe("a paper that is not theirs", () => {
  it("leaves My research at once, stays in My record so it can be undone, and comes back", async () => {
    const before = await pages();
    const id = await save({ kind: "paper", key: "fixture-maya-0-02", field: "not_mine", value: null, note: null });
    const after = await pages();
    expect(after.papers).toBe(before.papers - 1);
    expect(after.mine.papers.rows.find((r) => r.key === "fixture-maya-0-02")).toMatchObject({ notMine: true });
    expect(after.mine.made["paper:fixture-maya-0-02"]).toEqual([{ id, line: "Paper marked as not yours." }]);
    await undoCorrection(db as never, { investigatorId: MAYA, id });
    expect((await pages()).papers).toBe(before.papers);
  });
});

describe("what the page says", () => {
  it("that matching does not change, on every form", () => {
    expect(buildMeRecord(fixtureRecordFacts(), "ucsf").waits).toBe(MATCHING_WAITS);
  });

  it("speaks to someone who came by their own account", () => {
    for (const facts of [fixtureRecordFacts(), fixtureRecordFacts({ look: "none" }), fixtureRecordFacts({ look: "unread" })]) {
      const text = JSON.stringify(buildMeRecord(facts, "ucsf"));
      expect(text).not.toMatch(/sent you this link|sent you the link/);
      expect(text).not.toMatch(/"tier"|"score"|close fit|worth checking/i);
    }
  });

  it("nothing about funding where there are no grants to work from", () => {
    const facts = fixtureRecordFacts();
    expect(buildMeRecord({ ...facts, record: { ...facts.record!, grants: null } }, "ucsf").funding).toBeNull();
    expect(buildMeRecord(fixtureRecordFacts({ look: "none" }), "ucsf").funding).toBeNull();
  });

  it("reads no one the person is connected with", async () => {
    await pages();
    expect(world.reads.length).toBeGreaterThan(0);
    expect(world.reads.every((o) => (o as { alone?: boolean } | undefined)?.alone === true)).toBe(true);
  });
});
