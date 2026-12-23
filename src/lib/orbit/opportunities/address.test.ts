/**
 * The Opportunities address (plan, PR 2: "Filters survive reload and can be
 * shared as an address").
 */
import { describe, expect, it } from "vitest";
import { OPPORTUNITIES_PATH, OPPORTUNITIES_SEARCH_PATH, oppAddress, oppQuery, QUERY_MAX, readOppRequest } from "@/lib/orbit/opportunities/address";
import { DEFAULT_REQUEST, MAX_SHOWN, OPP_SORTS, OPP_VIEWS, type OppRequest } from "@/lib/orbit/opportunities/request";

describe("writing the address", () => {
  it("is the plain page for the default request", () => {
    expect(oppAddress(DEFAULT_REQUEST, null)).toBe("/orbit/opportunities");
    expect(oppQuery(DEFAULT_REQUEST, null)).toBe("");
  });

  it("names only what differs from the default", () => {
    expect(oppAddress({ ...DEFAULT_REQUEST, view: "all" }, null)).toBe("/orbit/opportunities?view=all");
    expect(oppAddress({ ...DEFAULT_REQUEST, q: "R01 due before March", sort: "date", shown: 50, closed: true }, "immunox")).toBe("/orbit/opportunities?q=R01+due+before+March&sort=date&n=50&closed=1&community=immunox");
  });

  it("writes the search endpoint's address the same way", () => {
    expect(oppAddress({ ...DEFAULT_REQUEST, q: "for Theo" }, null, OPPORTUNITIES_SEARCH_PATH)).toBe("/orbit/opportunities/search?q=for+Theo");
    expect(OPPORTUNITIES_SEARCH_PATH.startsWith(`${OPPORTUNITIES_PATH}/`)).toBe(true);
  });
});

describe("reading the address", () => {
  it("is the default request for the plain page", () => {
    expect(readOppRequest({})).toEqual(DEFAULT_REQUEST);
    expect(readOppRequest(new URLSearchParams())).toEqual(DEFAULT_REQUEST);
  });

  it("returns every request it wrote", () => {
    const requests: OppRequest[] = [];
    for (const view of OPP_VIEWS) for (const sort of OPP_SORTS) for (const closed of [false, true]) requests.push({ q: "early-career over $150k & more", view, sort, shown: 75, closed });
    for (const request of requests) {
      const query = oppQuery(request, "diabetes-center");
      expect(readOppRequest(new URLSearchParams(query))).toEqual(request);
      // The server hands a page its address as a plain record.
      expect(readOppRequest(Object.fromEntries(new URLSearchParams(query)))).toEqual(request);
    }
  });

  it("falls back to the default for anything it does not know", () => {
    expect(readOppRequest({ view: "everything", sort: "random", n: "lots", closed: "yes" })).toEqual(DEFAULT_REQUEST);
  });

  it("takes the first value when one is given twice", () => {
    expect(readOppRequest({ view: ["all", "matched"], q: ["one", "two"] })).toMatchObject({ view: "all", q: "one" });
  });

  it("keeps the number of rows a whole number of steps, within the ceiling", () => {
    expect(readOppRequest({ n: "1" }).shown).toBe(25);
    expect(readOppRequest({ n: "-40" }).shown).toBe(25);
    expect(readOppRequest({ n: "26" }).shown).toBe(50);
    expect(readOppRequest({ n: "999999" }).shown).toBe(MAX_SHOWN);
  });

  it("tidies the search text and cuts it to length", () => {
    expect(readOppRequest({ q: "  heart   failure \n" }).q).toBe("heart failure");
    expect(readOppRequest({ q: "x".repeat(QUERY_MAX + 50) }).q).toHaveLength(QUERY_MAX);
  });
});
