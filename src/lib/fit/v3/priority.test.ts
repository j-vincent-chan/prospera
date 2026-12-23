import { it, expect } from "vitest";
import { fakeDb } from "../__fixtures__/fake-db";
import { loadFitVerdictsForInvestigator, loadFitVerdictsForNotice, sortByCurrentFit } from "../results";
import { groupFitRows } from "../explain-view";
import { rankNoticeFitRows } from "../../funding-opportunities/notice-fit";
import { listedPairs } from "../../review/queue";
import { communityFitRowsFromResults } from "../../communities/fits";

const pair = (investigator_id: string, tier: "strong" | "moderate", eligibility_priority: number) => ({
  investigator_id,
  opportunity_id: "notice",
  tier,
  eligibility_priority,
  score: tier === "strong" ? 3 : 2,
});
const rows = [
  pair("a", "moderate", 1),
  pair("b", "moderate", 0),
  pair("c", "strong", 1),
  pair("d", "strong", 0),
];
const expected = ["d", "c", "b", "a"];

it("ranks science first, then eligibility in Discover, notice, investigator and community lists", () => {
  expect(
    listedPairs(
      rows.map((r) => ({ ...r, investigatorId: r.investigator_id, opportunityId: r.opportunity_id })),
      0,
    ).map((r) => r.investigatorId),
  ).toEqual(expected);
  expect(rankNoticeFitRows(rows, 3).map((r) => r.investigator_id)).toEqual(expected.slice(0, 3));
  expect(
    groupFitRows(rows, (r) => r.investigator_id, "strategist").recommended.map((r) => r.investigator_id),
  ).toEqual(expected);
  expect(communityFitRowsFromResults("community", rows, new Set(["notice"]), "today")[0]).toMatchObject({
    investigator_ids: expected,
    strong_count: 2,
    potential_count: 2,
    score: 3,
  });
});

it("selects the confirmed match before limiting database reads in both directions", async () => {
  const db = fakeDb({
    fit_v3_recommendations: [
      ...rows,
      ...rows.map((r) => ({ ...r, investigator_id: "pi", opportunity_id: r.investigator_id })),
    ],
  });
  const opts = { engine: "fit-v3" as const, limit: 1 };
  expect((await loadFitVerdictsForInvestigator(db, "pi", opts)).rows.map((r) => r.opportunity_id)).toEqual([
    "d",
  ]);
  expect((await loadFitVerdictsForNotice(db, "notice", opts)).rows.map((r) => r.investigator_id)).toEqual([
    "d",
  ]);
  expect(db.log.reads.every((r) => r.includes("eligibility_priority"))).toBe(true);
});

it("reorders saved Outreach suggestions after an eligibility review without altering scores", () => {
  const suggestions = rows.map((r) => ({ investigatorId: r.investigator_id }));
  const current = new Map(rows.map((r) => [r.investigator_id, r]));
  sortByCurrentFit(suggestions, current);
  expect(suggestions.map((s) => s.investigatorId)).toEqual(expected);
  current.set("c", pair("c", "strong", 0));
  sortByCurrentFit(suggestions, current);
  expect(suggestions.map((s) => s.investigatorId)).toEqual(["c", "d", "b", "a"]);
  expect([...current.values()].map((r) => r.score)).toEqual([2, 2, 3, 3]);
});
