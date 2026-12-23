/**
 * "Watch this search" in the table saved searches already use (live map,
 * trap 9): what is stored, what the classic list and the email digest can
 * and cannot read from it, and what Orbit reads back.
 */
import { describe, expect, it } from "vitest";
import { defaultFundingListClientState } from "@/lib/funding-opportunities/funding-list-url";
import { ORBIT_SAVED_ALERTS, orbitOnlyFilters, orbitQueryOf, orbitSavedSearches, queryKey, SAVED_QUERY_MAX, savedStateFor } from "@/lib/orbit/opportunities/saved";
import { parseSearch, type ParseContext } from "@/lib/orbit/search/parse";

const ctx: ParseContext = {
  today: "2026-12-21",
  facets: { mechanisms: new Set(["R01", "R21", "K08"]), sponsors: new Set(["NIH", "NSF", "DoD"]), institutes: new Set(["NIAID", "NIDDK", "NCI"]) },
  people: [{ id: "p1", firstName: "Maya", lastName: "Chen", fullName: "Maya Chen" }],
};
const saved = (query: string) => savedStateFor(query, parseSearch(query, ctx));
/** A state without some of its keys. */
const without = (state: object, ...keys: string[]) => Object.fromEntries(Object.entries(state).filter(([key]) => !keys.includes(key)));

describe("what an Orbit search is stored as", () => {
  it("never asks for email", () => {
    expect(ORBIT_SAVED_ALERTS).toBe("none");
  });

  it("keeps the typed words under its own key, and the topic as the classic search text", () => {
    const state = saved("  T cell   memory ");
    expect(state.orbit).toEqual({ v: 1, q: "T cell memory" });
    // The topic words as the search read them: a single letter is not a word it matches on.
    expect(state.q).toBe("cell memory");
  });

  it("is the classic default state everywhere it says nothing", () => {
    expect(without(saved("islet repair"), "orbit", "q")).toEqual(without(defaultFundingListClientState(), "q"));
  });

  it("narrows the classic list to NIH for NIH or one of its institutes", () => {
    const nih = saved("NIH tolerance") as ReturnType<typeof defaultFundingListClientState>;
    const institute = saved("NIAID tolerance") as ReturnType<typeof defaultFundingListClientState>;
    expect(nih.rd.nihIc).toEqual([]);
    expect(institute.rd.nihIc).toEqual(["NIAID"]);
    expect(JSON.stringify(nih)).not.toBe(JSON.stringify(saved("tolerance")));
    expect(JSON.stringify(institute)).not.toBe(JSON.stringify(nih));
  });

  it("does not narrow to NIH when another sponsor widens the search past it", () => {
    expect(without(saved("NIH NSF tolerance"), "orbit")).toEqual(without(saved("tolerance"), "orbit"));
  });

  it("carries early-career and no clinical trial into the classic filters", () => {
    const state = saved("early-career no clinical trial") as ReturnType<typeof defaultFundingListClientState>;
    expect(state.rd.investigatorTags).toEqual(["early_stage_investigator", "new_investigator"]);
    expect(state.rd.clinicalTrialMode).toBe("not_allowed");
  });

  it("cuts a very long search to the stored length", () => {
    const long = "islet ".repeat(80);
    expect((saved(long).orbit as { q: string }).q.length).toBeLessThanOrEqual(SAVED_QUERY_MAX);
  });
});

describe("the parts the classic list and the email digest cannot apply", () => {
  it("names a date, an amount, a mechanism, a person and one per institution", () => {
    const parsed = parseSearch("R01 due before March over $150k one per institution for Maya Chen", ctx);
    expect(orbitOnlyFilters(parsed)).toEqual(expect.arrayContaining(["R01", "Due before March", "At least $150,000", "One per institution", "In range for Maya Chen"]));
  });

  it("names a sponsor other than NIH", () => {
    expect(orbitOnlyFilters(parseSearch("NSF", ctx))).toEqual(["NSF"]);
  });

  it("names nothing when every part has a classic equivalent", () => {
    expect(orbitOnlyFilters(parseSearch("NIH NIAID early-career no clinical trial tolerance", ctx))).toEqual([]);
  });
});

describe("reading saved searches back", () => {
  it("reads the words of a search saved from Orbit", () => {
    expect(orbitQueryOf(saved("heart failure"))).toBe("heart failure");
  });

  it("reads nothing from a search saved in the classic screen, or from anything malformed", () => {
    expect(orbitQueryOf(defaultFundingListClientState())).toBeNull();
    expect(orbitQueryOf(null)).toBeNull();
    expect(orbitQueryOf("orbit")).toBeNull();
    expect(orbitQueryOf({ orbit: "x" })).toBeNull();
    expect(orbitQueryOf({ orbit: { q: 3 } })).toBeNull();
    expect(orbitQueryOf({ orbit: { q: "   " } })).toBeNull();
  });

  it("splits the team's saved searches into Orbit's and the classic ones, one for each distinct search", () => {
    const rows = [
      { id: "a", state: saved("T cell memory") },
      { id: "b", state: defaultFundingListClientState() },
      { id: "c", state: saved("t  cell MEMORY") },
      { id: "d", state: saved("heart failure") },
    ];
    expect(orbitSavedSearches(rows)).toEqual({ orbit: [{ id: "a", query: "T cell memory" }, { id: "d", query: "heart failure" }], classic: 1 });
  });

  it("treats case, spacing and a curly apostrophe as the same search", () => {
    expect(queryKey("  Parkinson’s   Disease ")).toBe(queryKey("parkinson's disease"));
    expect(queryKey("R01")).not.toBe(queryKey("R21"));
  });
});
