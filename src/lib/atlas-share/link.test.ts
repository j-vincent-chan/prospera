import { describe, expect, it } from "vitest";
import { linkPeople, linkSummary, nameParts, normalizeOrcid, profileKey, sameName, type AtlasPerson, type ProsperaPerson } from "@/lib/atlas-share/link";

// Invented people throughout.
const atlas = (person_id: string, name: string | null, orcid: string | null = null, profile_url: string | null = null): AtlasPerson => ({ person_id, name, orcid, profile_url });
const prospera = (id: string, full_name: string, orcid: string | null = null, profiles_url_name: string | null = null): ProsperaPerson => ({ id, full_name, orcid, profiles_url_name });

describe("normal forms", () => {
  it("reads an ORCID iD from a bare iD or a link", () => {
    expect(normalizeOrcid("0000-0001-2345-678X")).toBe("0000-0001-2345-678X");
    expect(normalizeOrcid("https://orcid.org/0000-0001-2345-678x")).toBe("0000-0001-2345-678X");
    expect(normalizeOrcid(" 000000012345678X ")).toBe("0000-0001-2345-678X");
    expect(normalizeOrcid("0000-0001-2345")).toBeNull();
    expect(normalizeOrcid("")).toBeNull();
    expect(normalizeOrcid(null)).toBeNull();
  });

  it("reads the first.last part of a Profiles link, and does not take a name for a link", () => {
    expect(profileKey("https://profiles.ucsf.edu/Ana.Ruiz")).toBe("ana.ruiz");
    expect(profileKey("ana.ruiz")).toBe("ana.ruiz");
    expect(profileKey("Ana Ruiz")).toBeNull();
    // Atlas sometimes holds another page for a person. That is not a UCSF Profiles page, so it is no key.
    expect(profileKey("https://diabetes.ucsf.edu/people/ana-ruiz")).toBeNull();
    expect(profileKey("https://cancer.ucsf.edu/people/ruiz.ana")).toBeNull();
    expect(profileKey("https://profiles.ucla.edu/ana.ruiz")).toBeNull();
    expect(profileKey(null)).toBeNull();
  });

  it("reduces a name to what two spellings of it share", () => {
    expect(nameParts("Ana María Ruíz-Peña, MD, PhD")).toEqual({ full: "ana maria ruizpena", first: "ana", last: "ruizpena", middles: ["maria"] });
    expect(nameParts("Dr. Bo S. Chen Jr.")).toEqual({ full: "bo s chen", first: "bo", last: "chen", middles: ["s"] });
    expect(nameParts("Bo S. Chen PhD")).toEqual({ full: "bo s chen", first: "bo", last: "chen", middles: ["s"] });
    expect(nameParts("Cher")).toBeNull();
    expect(nameParts(null)).toBeNull();
  });

  it("calls two names the same only when nothing in them disagrees", () => {
    const same = (a: string, b: string) => sameName(nameParts(a)!, nameParts(b)!);
    expect(same("Bo Chen", "Bo Chen")).toBe(true);
    expect(same("Bo S. Chen", "Bo Chen")).toBe(true);
    expect(same("Bo S. Chen", "Bo Samuel Chen")).toBe(true);
    expect(same("Bo S. Chen", "Bo T. Chen")).toBe(false);
    expect(same("Bo Samuel Chen", "Bo Simon Chen")).toBe(false);
    expect(same("Jeff Okafor", "Jeffrey Okafor")).toBe(false);
    expect(same("Bo Chen", "Bo Cheng")).toBe(false);
  });
});

describe("linking, in the order ORCID, Profiles page, name", () => {
  it("links on the same ORCID iD first, whatever the names say", () => {
    const r = linkPeople([atlas("a1", "Ana Ruiz", "0000-0001-0000-0001", "https://profiles.ucsf.edu/ana.ruiz")], [prospera("p1", "Ana M. Ruiz-Lopez", "https://orcid.org/0000-0001-0000-0001"), prospera("p2", "Ana Ruiz", null, "ana.ruiz")]);
    expect(r.proposed).toEqual([{ person_id: "a1", investigator_id: "p1", method: "orcid", detail: "Same ORCID iD (0000-0001-0000-0001)", atlasName: "Ana Ruiz", prosperaName: "Ana M. Ruiz-Lopez" }]);
    expect(r.ambiguous).toEqual([]);
    expect(r.prosperaOnly).toEqual([{ id: "p2", name: "Ana Ruiz" }]);
  });

  it("falls to the Profiles page when no ORCID iD matches", () => {
    const r = linkPeople([atlas("a1", "Bo Chen", null, "https://profiles.ucsf.edu/bo.chen")], [prospera("p1", "Robert Chen", null, "bo.chen"), prospera("p2", "Bo Chen")]);
    expect(r.proposed.map((p) => [p.investigator_id, p.method])).toEqual([["p1", "profile_url"]]);
  });

  it("falls to the name when nothing else matches, and only when one person on each side has it", () => {
    const r = linkPeople([atlas("a1", "Cy Okafor"), atlas("a2", "Dee Park, PhD")], [prospera("p1", "Cy A. Okafor"), prospera("p2", "Dee Park"), prospera("p3", "Eli Park")]);
    expect(r.proposed.map((p) => [p.person_id, p.investigator_id, p.method])).toEqual([
      ["a1", "p1", "name"],
      ["a2", "p2", "name"],
    ]);
    expect(r.unmatched).toEqual([]);
  });

  it("does not guess a nickname: the person is unmatched, with same-last-name people offered", () => {
    const r = linkPeople([atlas("a1", "Jeff Okafor")], [prospera("p1", "Jeffrey Okafor"), prospera("p2", "Mina Okafor"), prospera("p3", "Bo Chen")]);
    expect(r.proposed).toEqual([]);
    expect(r.unmatched).toHaveLength(1);
    expect(r.unmatched[0]!.candidates.map((c) => c.id)).toEqual(["p1", "p2"]);
    expect(r.unmatched[0]!.candidates[0]!.why).toBe("Same last name");
  });

  it("lists as ambiguous a name two Prospera investigators carry", () => {
    const r = linkPeople([atlas("a1", "Bo Chen")], [prospera("p1", "Bo Chen"), prospera("p2", "Bo S. Chen")]);
    expect(r.proposed).toEqual([]);
    expect(r.ambiguous[0]!.reason).toMatch(/^2 Prospera investigators fit/);
    expect(r.ambiguous[0]!.candidates.map((c) => c.id)).toEqual(["p1", "p2"]);
  });

  it("lists as ambiguous a name two Atlas people carry", () => {
    const r = linkPeople([atlas("a1", "Bo Chen"), atlas("a2", "Bo Chen")], [prospera("p1", "Bo Chen")]);
    expect(r.proposed).toEqual([]);
    expect(r.ambiguous.map((u) => u.person_id).sort()).toEqual(["a1", "a2"]);
    expect(r.ambiguous[0]!.reason).toMatch(/2 Atlas people share this name/);
  });

  it("does not link on a name when the ORCID iDs disagree", () => {
    const r = linkPeople([atlas("a1", "Bo Chen", "0000-0001-0000-0001")], [prospera("p1", "Bo Chen", "0000-0002-0000-0002")]);
    expect(r.proposed).toEqual([]);
    expect(r.ambiguous[0]!.reason).toMatch(/Same name.*but Atlas has ORCID 0000-0001-0000-0001 and Prospera has 0000-0002-0000-0002/);
  });

  it("does not link on a Profiles page when the ORCID iDs disagree, or on a name when the Profiles pages disagree", () => {
    const byPage = linkPeople([atlas("a1", "Bo Chen", "0000-0001-0000-0001", "https://profiles.ucsf.edu/bo.chen")], [prospera("p1", "Bo Chen", "0000-0002-0000-0002", "bo.chen")]);
    expect(byPage.proposed).toEqual([]);
    expect(byPage.ambiguous).toHaveLength(1);
    const byName = linkPeople([atlas("a1", "Bo Chen", null, "https://profiles.ucsf.edu/bo.chen")], [prospera("p1", "Bo Chen", null, "bo.chen.2")]);
    expect(byName.proposed).toEqual([]);
    expect(byName.ambiguous[0]!.reason).toMatch(/Profiles page bo\.chen and Prospera has bo\.chen\.2/);
  });

  it("links neither of two Atlas people who fit the same Prospera investigator", () => {
    const r = linkPeople([atlas("a1", "Bo Chen", "0000-0001-0000-0001"), atlas("a2", "Robert Chen", null, "https://profiles.ucsf.edu/bo.chen")], [prospera("p1", "Bo Chen", "0000-0001-0000-0001", "bo.chen")]);
    expect(r.proposed).toEqual([]);
    expect(r.ambiguous.map((u) => u.person_id).sort()).toEqual(["a1", "a2"]);
    expect(r.prosperaOnly).toEqual([{ id: "p1", name: "Bo Chen" }]);
  });

  it("keeps a link that exists, and never re-decides it", () => {
    const people = [atlas("a1", "Bo Chen", "0000-0001-0000-0001"), atlas("a2", "Cy Okafor")];
    const records = [prospera("p1", "Bo Chen", "0000-0001-0000-0001"), prospera("p2", "Someone Else"), prospera("p3", "Cy Okafor")];
    // A person tied a1 to p2 by hand, although the ORCID iD points at p1.
    const r = linkPeople(people, records, [{ person_id: "a1", investigator_id: "p2", method: "manual" }]);
    expect(r.kept).toEqual([{ person_id: "a1", investigator_id: "p2", method: "manual" }]);
    expect(r.proposed.map((p) => p.person_id)).toEqual(["a2"]);
    expect(r.prosperaOnly).toEqual([{ id: "p1", name: "Bo Chen" }]);
  });

  it("does not give a linked Prospera investigator to a second Atlas person", () => {
    const r = linkPeople([atlas("a1", "Bo Chen"), atlas("a2", "Bo Chen")], [prospera("p1", "Bo Chen")], [{ person_id: "a1", investigator_id: "p1", method: "name" }]);
    expect(r.proposed).toEqual([]);
    expect(r.ambiguous.map((u) => u.person_id)).toEqual(["a2"]);
  });

  it("reports a link whose Prospera investigator is gone, and does not replace it", () => {
    const r = linkPeople([atlas("a1", "Bo Chen")], [prospera("p9", "Bo Chen")], [{ person_id: "a1", investigator_id: "p-archived", method: "orcid" }]);
    expect(r.broken).toEqual([{ person_id: "a1", investigator_id: "p-archived", method: "orcid", name: "Bo Chen" }]);
    expect(r.proposed).toEqual([]);
    expect(r.kept).toEqual([]);
  });

  it("does not link a go-by name to a formal one, and offers the same-last-name record instead", () => {
    // Atlas holds the name the person goes by; Prospera holds the formal first name, with no ORCID iD or Profiles page to settle it.
    const r = linkPeople([atlas("a1", "Mark Lindqvist", "0000-0001-0000-0009", "https://profiles.ucsf.edu/mark.lindqvist")], [prospera("p1", "Karl M Lindqvist")]);
    expect(r.proposed).toEqual([]);
    expect(r.unmatched[0]!.candidates).toEqual([{ id: "p1", name: "Karl M Lindqvist", why: "Same last name" }]);
  });

  it("leaves a person with no name and no identifiers unmatched", () => {
    const r = linkPeople([atlas("a1", null)], [prospera("p1", "Bo Chen")]);
    expect(r.unmatched.map((u) => u.person_id)).toEqual(["a1"]);
    expect(r.unmatched[0]!.candidates).toEqual([]);
  });

  it("sums up in one line", () => {
    const r = linkPeople([atlas("a1", "Bo Chen"), atlas("a2", "Jeff Okafor"), atlas("a3", "Dee Park"), atlas("a4", "Dee Park")], [prospera("p1", "Bo Chen"), prospera("p2", "Dee Park")]);
    expect(linkSummary(r)).toBe("1 linked (1 new) · 2 ambiguous · 1 unmatched");
  });
});
