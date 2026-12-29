import { describe, expect, it } from "vitest";
import type { ProsperaPerson, Unsettled } from "@/lib/atlas-share/link";
import { MAX_NEW_PEOPLE_PER_RUN, planNewPeople, type NewPersonDetail, type ProsperaCommunity } from "@/lib/atlas-share/new-people";

// Invented people only.
const COMMUNITIES: ProsperaCommunity[] = [
  { id: "c-dc", slug: "diabetes_center" },
  { id: "c-ix", slug: "immunox" },
  { id: "c-other", slug: "ighs" },
  { id: "c-iha", slug: "iha" },
];
const unmatched = (over: Partial<Unsettled> & { person_id: string; name: string | null }): Unsettled => ({ orcid: null, profile_url: null, reason: "No Prospera investigator has this ORCID iD, Profiles page or name.", candidates: [], ...over });
const detail = (over: Partial<NewPersonDetail> = {}): NewPersonDetail => ({ degrees: null, title: null, department: null, communities: [], ...over });

describe("planNewPeople", () => {
  it("makes a bare record: name, identifiers and community, and nothing a model reads", () => {
    const plan = planNewPeople(
      [unmatched({ person_id: "dc-full:DC-901", name: "Ana María O'Neil-Ruiz", orcid: "https://orcid.org/0000-0002-1825-0097", profile_url: "https://profiles.ucsf.edu/ana.ruiz" })],
      new Map([["dc-full:DC-901", detail({ degrees: "MD, PhD", title: "Professor", department: "Medicine", communities: ["dc"] })]]),
      COMMUNITIES,
      [],
    );
    expect(plan.held).toEqual([]);
    expect(plan.create).toHaveLength(1);
    const made = plan.create[0]!;
    expect(made.investigator).toEqual({
      first_name: "Ana",
      last_name: "O'Neil-Ruiz",
      middle_initial: "M",
      full_name: "Ana María O'Neil-Ruiz",
      orcid: "0000-0002-1825-0097",
      profiles_url_name: "ana.ruiz",
      home_department: "Medicine",
      rank: "Professor",
      degrees: ["MD", "PhD"],
      research_community_id: "c-dc",
      affiliations: [],
      raw_profile_json: { source: "atlas", atlas_person_id: "dc-full:DC-901" },
    });
    // No email, no research text: nothing here is evidence, and nothing here reaches a classifier.
    expect(Object.keys(made.investigator)).not.toContain("email");
    expect(JSON.stringify(made.investigator.raw_profile_json)).not.toMatch(/research|focus|brief/);
  });

  it("gives the first community as the primary one and the rest as memberships, and reports a community Prospera does not have", () => {
    const plan = planNewPeople(
      [unmatched({ person_id: "x:1", name: "Bo Chen" })],
      new Map([["x:1", detail({ communities: ["dc", "bakar-immunox-initiative", "a-new-atlas-community"] })]]),
      COMMUNITIES,
      [],
    );
    const made = plan.create[0]!;
    expect(made.investigator.research_community_id).toBe("c-ix");
    expect(made.otherCommunityIds).toEqual(["c-dc"]);
    expect(made.unmappedCommunities).toEqual(["a-new-atlas-community"]);
  });

  it("files someone from the Institute for Health and Aging under IHA", () => {
    const plan = planNewPeople([unmatched({ person_id: "x:1", name: "Bo Chen" })], new Map([["x:1", detail({ communities: ["institute-for-health-and-aging"] })]]), COMMUNITIES, []);
    expect(plan.create[0]!.investigator.research_community_id).toBe("c-iha");
    expect(plan.create[0]!.unmappedCommunities).toEqual([]);
  });

  it("makes a record with no community when Atlas lists none they still belong to", () => {
    const plan = planNewPeople([unmatched({ person_id: "x:1", name: "Bo Chen" })], new Map(), COMMUNITIES, []);
    expect(plan.create[0]!.investigator.research_community_id).toBeNull();
    expect(plan.create[0]!.otherCommunityIds).toEqual([]);
  });

  it("holds a person when Prospera has someone with the same last name who cannot be shown to be someone else", () => {
    const prospera: ProsperaPerson[] = [{ id: "inv-1", full_name: "Karl M Lindqvist", orcid: null, profiles_url_name: null }];
    const plan = planNewPeople([unmatched({ person_id: "x:1", name: "Mark Lindqvist", candidates: [{ id: "inv-1", name: "Karl M Lindqvist", why: "Same last name" }] })], new Map(), COMMUNITIES, prospera);
    expect(plan.create).toEqual([]);
    expect(plan.held).toEqual([{ person_id: "x:1", name: "Mark Lindqvist", reason: expect.stringContaining("Prospera already has Karl M Lindqvist") }]);
  });

  it("does not hold them when an ORCID iD or a Profiles page shows the namesake is someone else", () => {
    const byOrcid = planNewPeople(
      [unmatched({ person_id: "x:1", name: "Sara Kim", orcid: "0000-0002-1825-0097", candidates: [{ id: "inv-1", name: "Jin Kim", why: "Same last name" }] })],
      new Map(),
      COMMUNITIES,
      [{ id: "inv-1", full_name: "Jin Kim", orcid: "0000-0001-5109-3700", profiles_url_name: null }],
    );
    expect(byOrcid.create.map((p) => p.name)).toEqual(["Sara Kim"]);

    const byPage = planNewPeople(
      [unmatched({ person_id: "x:1", name: "Sara Kim", profile_url: "https://profiles.ucsf.edu/sara.kim", candidates: [{ id: "inv-1", name: "Jin Kim", why: "Same last name" }] })],
      new Map(),
      COMMUNITIES,
      [{ id: "inv-1", full_name: "Jin Kim", orcid: null, profiles_url_name: "jin.kim" }],
    );
    expect(byPage.create.map((p) => p.name)).toEqual(["Sara Kim"]);
  });

  it("holds a person whose name does not split into a first and a last name", () => {
    const plan = planNewPeople([unmatched({ person_id: "x:1", name: "Madonna" }), unmatched({ person_id: "x:2", name: null })], new Map(), COMMUNITIES, []);
    expect(plan.create).toEqual([]);
    expect(plan.held.map((h) => h.person_id)).toEqual(["x:1", "x:2"]);
  });

  it("makes at most the run's limit and says how many wait", () => {
    const many = Array.from({ length: MAX_NEW_PEOPLE_PER_RUN + 3 }, (_, i) => unmatched({ person_id: `x:${i}`, name: `Person${String.fromCharCode(65 + (i % 26))} Invented${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}` }));
    const plan = planNewPeople(many, new Map(), COMMUNITIES, []);
    expect(plan.create).toHaveLength(MAX_NEW_PEOPLE_PER_RUN);
    expect(plan.deferred).toBe(3);
  });
});
