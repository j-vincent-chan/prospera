/**
 * "Also in range for what you might raise" (profile spec, section 11): who
 * is listed under a person's Connections map, in what order, and what is
 * said of each. Every person and notice here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildOpportunityPage } from "@/lib/orbit/opportunity/model";
import { alsoNotices, buildAlso, type AlsoFacts } from "@/lib/orbit/people/also";
import { buildPerson } from "@/lib/orbit/people/model";
import { ownFunding } from "@/lib/orbit/people/profile";
import { ALSO_NOTICES, ALSO_NOTICES_NAMED, ALSO_PEOPLE } from "@/lib/orbit/people/profile-rules";
import { groupToRaise, type RaiseRow, type RaiseView } from "@/lib/orbit/people/raise";
import { othersInRange, raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch } from "@/lib/orbit/people/research";
import type { OrbitTier } from "@/lib/orbit/tiers";

const ME = "00000000-0000-4000-8000-0000000000aa";
const id = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const who = (n: number) => `00000000-0000-4000-8000-0000000008${String(n).padStart(2, "0")}`;

const row = (n: number, over: Partial<RaiseRow> = {}) => ({ opportunityId: id(n), title: `Invented notice ${n}`, href: `/orbit/opportunities/${id(n)}`, general: false, ...over }) as RaiseRow;
/** A list with one group for each array of rows. */
const list = (groups: RaiseRow[][], shown = 3) => ({ groups: groups.map((rows, i) => ({ id: `g${i}`, rows })), shown }) as unknown as Pick<RaiseView, "groups" | "shown">;
const inRange = (n: number, people: Array<[number, OrbitTier]>) => ({ opportunityId: id(n), people: people.map(([p, tier]) => ({ id: who(p), name: `Person ${String.fromCharCode(64 + p)}`, tier })) });
const also = (facts: AlsoFacts, raise: Pick<RaiseView, "groups" | "shown">) => buildAlso({ facts, raise, personId: ME, firstName: "Maya", slug: null });

describe("the notices the list is read from", () => {
  it("are the listed notices in the order “What to raise” shows them: each group's first rows, then the rest", () => {
    const raise = list([[row(1), row(2), row(3)], [row(4), row(5)]], 1);
    expect(alsoNotices(raise)).toEqual({ ids: [id(1), id(4), id(2), id(3), id(5)], total: 5 });
  });

  it("leave out a general NIH notice, which sets no topic", () => {
    const raise = list([[row(1)], [row(2, { general: true }), row(3, { general: true })]]);
    expect(alsoNotices(raise)).toEqual({ ids: [id(1)], total: 1 });
  });

  it("stop at the most that are read, and still count the rest", () => {
    const raise = list([Array.from({ length: ALSO_NOTICES + 4 }, (_, i) => row(i + 1))], 20);
    const asked = alsoNotices(raise);
    expect(asked.ids).toHaveLength(ALSO_NOTICES);
    expect(asked.total).toBe(ALSO_NOTICES + 4);
  });
});

describe("also in range", () => {
  const raise = list([[row(1), row(2)], [row(3)]]);

  it("lists each other person once, with the notice and the fit word the stored answer gives them there", () => {
    const view = also({ notices: [inRange(1, [[1, "close_fit"], [2, "worth_checking"]]), inRange(2, [[2, "close_fit"]])], together: null }, raise);
    expect(view.heading).toBe("Also in range for what you might raise");
    expect(view.people.map((p) => [p.name, p.notices.map((n) => `${n.tier}: ${n.title}`)])).toEqual([
      ["Person A", ["close_fit: Invented notice 1"]],
      ["Person B", ["close_fit: Invented notice 2", "worth_checking: Invented notice 1"]],
    ]);
    expect(view.people[0]!.href).toBe(`/orbit/people/${who(1)}`);
    expect(view.people[0]!.notices[0]!.href).toBe(`/orbit/opportunities/${id(1)}`);
    expect(view.none).toBeNull();
  });

  it("says how many papers each shares with the person, and puts those who share papers first", () => {
    const view = also({ notices: [inRange(1, [[1, "close_fit"], [2, "worth_checking"], [3, "worth_checking"]])], together: { [who(1)]: 0, [who(2)]: 1, [who(3)]: 4 } }, raise);
    expect(view.people.map((p) => [p.name, p.papers])).toEqual([
      ["Person C", "4 papers with Maya in Atlas."],
      ["Person B", "1 paper with Maya in Atlas."],
      ["Person A", "No papers with Maya in Atlas."],
    ]);
    expect(view.line).toContain("People who share papers with Maya come first.");
  });

  it("says nothing about papers where Atlas cannot say, and does not claim there are none", () => {
    const none = also({ notices: [inRange(1, [[1, "close_fit"]])], together: null }, raise);
    expect(none.people[0]!.papers).toBeNull();
    expect(none.line).not.toContain("come first");
    // Atlas holds the person, and not this other one: still nothing is said.
    const partly = also({ notices: [inRange(1, [[1, "close_fit"], [2, "close_fit"]])], together: { [who(2)]: 0 } }, raise);
    expect(partly.people.map((p) => p.papers)).toEqual([null, "No papers with Maya in Atlas."]);
  });

  it("orders people with no shared papers by the closer fit, then by the person's own list, then by name", () => {
    const view = also({ notices: [inRange(3, [[4, "close_fit"]]), inRange(2, [[3, "worth_checking"], [2, "close_fit"]]), inRange(1, [[1, "worth_checking"], [5, "close_fit"]])], together: null }, raise);
    // Close fits first, in list order (notice 1, then 2, then 3); then the ones worth checking.
    expect(view.people.map((p) => p.name)).toEqual(["Person E", "Person B", "Person D", "Person A", "Person C"]);
  });

  it("names at most two notices for a person and counts the rest", () => {
    const three = list([[row(1), row(2), row(3), row(4)]], 4);
    const view = also({ notices: [1, 2, 3, 4].map((n) => inRange(n, [[1, n === 3 ? "close_fit" : "worth_checking"]])), together: null }, three);
    expect(view.people[0]!.notices.map((n) => n.title)).toEqual(["Invented notice 3", "Invented notice 1"]);
    expect(view.people[0]!.notices).toHaveLength(ALSO_NOTICES_NAMED);
    expect(view.people[0]!.more).toBe("And in range for 2 more of these notices.");
  });

  it("lists at most six people and says how many more there are", () => {
    const view = also({ notices: [inRange(1, Array.from({ length: ALSO_PEOPLE + 3 }, (_, i) => [i + 1, "close_fit"] as [number, OrbitTier]))], together: null }, raise);
    expect(view.people).toHaveLength(ALSO_PEOPLE);
    expect(view.morePeople).toBe("3 more people are in range for these notices. Each notice’s page lists everyone.");
    const one = also({ notices: [inRange(1, Array.from({ length: ALSO_PEOPLE + 1 }, (_, i) => [i + 1, "close_fit"] as [number, OrbitTier]))], together: null }, raise);
    expect(one.morePeople).toBe("1 more person is in range for these notices. Each notice’s page lists everyone.");
  });

  it("never lists the person, a possible lead, someone ruled out, or anyone for a notice that is not in the list", () => {
    const view = also(
      {
        notices: [
          { opportunityId: id(1), people: [{ id: ME, name: "Maya Chen", tier: "close_fit" }, { id: who(1), name: "Person A", tier: "possible_lead" }, { id: who(2), name: "Person B", tier: "ruled_out" }, { id: who(3), name: "Person C", tier: "not_assessed" }] },
          inRange(40, [[4, "close_fit"]]),
        ],
        together: null,
      },
      raise,
    );
    expect(view.people).toEqual([]);
    expect(view.none).toBe("No one else is in range for the notices in Maya’s list.");
  });

  it("says so where the person has no listed notice to read from", () => {
    const view = also({ notices: [], together: null }, list([[row(1, { general: true })]]));
    expect(view.none).toBe("Maya has no listed notice to read this from. General NIH notices are not counted, because they set no topic.");
  });

  it("says when the list is longer than what was read", () => {
    const long = list([Array.from({ length: ALSO_NOTICES + 2 }, (_, i) => row(i + 1))], 20);
    expect(also({ notices: [inRange(1, [[1, "close_fit"]])], together: null }, long).cut).toBe(`Read from the first ${ALSO_NOTICES} of the ${ALSO_NOTICES + 2} notices in Maya’s list.`);
    expect(also({ notices: [inRange(1, [[1, "close_fit"]])], together: null }, raise).cut).toBeNull();
  });

  it("never says that anyone fills a gap, and never guesses a pronoun", () => {
    const view = also({ notices: [inRange(1, [[1, "close_fit"]]), inRange(2, [[1, "close_fit"]]), inRange(3, [[1, "close_fit"], [2, "worth_checking"]])], together: { [who(1)]: 2 } }, raise);
    const said = [view.heading, view.line, view.none, view.morePeople, view.cut, ...view.people.flatMap((p) => [p.papers, p.more])].filter(Boolean).join(" ");
    expect(view.line).toMatch(/Prospera does not say that anyone here fills a gap\.$/);
    expect(said.replace(view.line, "")).not.toMatch(/gap|could help|complement|partner/i);
    expect(said).not.toMatch(/\b(she|he|her|hers|his|him)\b/i);
    expect(said).not.toMatch(/\d\s?%|score|probab/i);
  });
});

describe("for the invented people", () => {
  /** What the server reads for one invented person: each asked notice, as its own page lists it. */
  const read = (key: string) => {
    const person = FIXTURE_PEOPLE.find((p) => p.key === key)!;
    const page = buildPerson({ ...fixturePersonFacts(person.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
    const record = fixtureResearch(person.id);
    const grants = record ? buildResearch({ id: person.id, name: person.name, today: FIXTURE_TODAY, record }).grants.rows : null;
    const stored = raiseFactsOf({ results: fixtureReadResults(person.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(person.id), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
    const raise = groupToRaise({ firstName: page.firstName, today: FIXTURE_TODAY, rows: page.open.rows, general: stored.general, funding: ownFunding(grants, FIXTURE_TODAY), grants });
    const pages = alsoNotices(raise).ids.map((opportunityId) => ({ opportunityId, page: buildOpportunityPage(fixturePageFacts(opportunityId, { community: null, includeLeads: false })!) }));
    const facts: AlsoFacts = { notices: pages.map((n) => ({ opportunityId: n.opportunityId, people: othersInRange(n.page, person.id) })), together: null };
    return { person, pages, view: buildAlso({ facts, raise, personId: person.id, firstName: page.firstName, slug: null }) };
  };

  it("names only people the notice's own page lists in range, with the fit word that page gives them", () => {
    for (const key of ["maya", "eli", "sana", "omar", "ines", "theo"]) {
      const { person, pages, view } = read(key);
      for (const p of view.people) {
        expect(p.id, key).not.toBe(person.id);
        for (const n of p.notices) {
          const onPage = pages.find((x) => x.opportunityId === n.opportunityId)!.page.people.rows.find((r) => r.id === p.id);
          expect(onPage, `${key}: ${p.name}`).toBeDefined();
          expect(onPage!.tier).toBe(n.tier);
          expect(["close_fit", "worth_checking"]).toContain(n.tier);
        }
      }
    }
  });

  it("lists the three others the invented notices bring up for Maya, and nobody for someone whose notices bring up no one else", () => {
    expect(read("maya").view.people.map((p) => [p.name, p.notices.length])).toEqual([
      ["Theo Shah", 2],
      ["Eli Navarro", 2],
      ["Sana Ellis", 1],
    ]);
    expect(read("ines").view.people).toEqual([]);
    expect(read("ines").view.none).toBe("No one else is in range for the notices in Inés’s list.");
  });
});
