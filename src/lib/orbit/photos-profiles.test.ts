/**
 * Who is asked about for a UCSF Profiles photo address, and what is kept
 * from the answer. Nobody here is real.
 */
import { describe, expect, it } from "vitest";
import { copyTargets, fetchablePhoto, photoAddresses, photoAnswer, photoTargets, surnameOf, type PhotoSourceRow } from "@/lib/orbit/photos-profiles";

const row = (over: Partial<PhotoSourceRow> = {}): PhotoSourceRow => ({ investigatorId: "p1", fullName: "Maya Chen, PhD", lastName: "Chen", archived: false, externalId: "maya.chen", urlName: null, meta: null, ...over });
const page = (over: Record<string, unknown> = {}) => ({ name: "Maya Chen", firstName: "Maya", lastName: "Chen", photoUrl: "https://researcherprofiles.org/profile/Modules/CustomViewPersonGeneralInfo/PhotoHandler.ashx?NodeID=1", ...over });

describe("who is asked about", () => {
  it("someone whose page is on file and whose photo address is not", () => {
    const { targets, have, noPage } = photoTargets([row()]);
    expect(targets).toEqual([{ investigatorId: "p1", fullName: "Maya Chen, PhD", surname: "Chen", urlName: "maya.chen", readBefore: false }]);
    expect([have, noPage]).toEqual([0, 0]);
  });

  it("not someone who has an address, and an address that is not https does not count as one", () => {
    expect(photoTargets([row({ meta: { photo_url: "https://profiles.example/p.jpg" } })])).toMatchObject({ targets: [], have: 1 });
    expect(photoTargets([row({ meta: { photo_url: "http://profiles.example/p.jpg" } })]).targets).toHaveLength(1);
    expect(photoTargets([row({ meta: { photo_url: null, name: "Maya Chen" } })]).targets).toEqual([expect.objectContaining({ readBefore: true })]);
  });

  it("never guesses a page from a name: with none on file there is nothing to ask for", () => {
    expect(photoTargets([row({ externalId: null, urlName: null })])).toMatchObject({ targets: [], noPage: 1 });
    expect(photoTargets([row({ externalId: null, urlName: null, meta: { tried: "maya.chen" } })])).toMatchObject({ targets: [], noPage: 1 });
    // What is on file is used only if it has the shape of a page's name.
    expect(photoTargets([row({ externalId: "https://evil.example/?x=1" })])).toMatchObject({ targets: [], noPage: 1 });
  });

  it("takes the page a strategist set where the source's own row has none, and leaves archived people out", () => {
    expect(photoTargets([row({ externalId: " ", urlName: "Maya.Chen" })]).targets[0]!.urlName).toBe("maya.chen");
    expect(photoTargets([row({ archived: true })])).toMatchObject({ targets: [], archived: 1 });
  });

  it("reads the surname from the name where none is stored", () => {
    expect(surnameOf({ fullName: "Eli J. Navarro, MD, PhD", lastName: null })).toBe("Navarro");
    expect(surnameOf({ fullName: "Eli Navarro", lastName: " Navarro " })).toBe("Navarro");
  });
});

describe("what is kept from the page", () => {
  it("its photo address, where the surname agrees", () => {
    expect(photoAnswer(page(), "Chen")).toEqual({ keep: page().photoUrl });
  });

  it("nothing from a page that belongs to someone else", () => {
    expect(photoAnswer(page({ name: "Maya Okafor", lastName: "Okafor" }), "Chen")).toEqual({ skip: "other_person" });
  });

  it("nothing where the page has no photo, or an address a page may not show", () => {
    expect(photoAnswer(page({ photoUrl: null }), "Chen")).toEqual({ skip: "no_photo" });
    expect(photoAnswer(page({ photoUrl: "javascript:alert(1)" }), "Chen")).toEqual({ skip: "no_photo" });
    expect(photoAnswer(page({ photoUrl: "http://profiles.example/p.jpg" }), "Chen")).toEqual({ skip: "no_photo" });
  });
});

describe("whose photo is copied", () => {
  const NOW = Date.parse("2026-12-31T12:00:00Z");
  const at = (n: number) => `https://researcherprofiles.org/profile/PhotoHandler.ashx?NodeID=${n}`;
  const copy = (id: string) => `${id}/profiles-${"a".repeat(16)}.jpg`;
  const has = (id: string, n: number, when: string, from = at(n)) => row({ investigatorId: id, meta: { photo_url: at(n), photo_path: copy(id), photo_copied_from: from, photo_copied_at: when } });

  it("someone with an address and no copy; not someone with no address, or one this code will not fetch from", () => {
    const { targets, have } = copyTargets([row({ investigatorId: "p1", meta: { photo_url: at(1) } }), row({ investigatorId: "p2", meta: null }), row({ investigatorId: "p3", meta: { photo_url: "https://elsewhere.example/p.jpg" } })], NOW);
    expect(targets).toEqual([{ investigatorId: "p1", fullName: "Maya Chen, PhD", why: "none", from: at(1), oldPath: null }]);
    expect(have).toBe(0);
  });

  it("a fresh copy is left alone; an old one, and one made from another address, are made again", () => {
    const { targets, have } = copyTargets([has("p1", 1, "2026-12-01T00:00:00Z"), has("p2", 2, "2026-09-01T00:00:00Z"), has("p3", 3, "2026-12-30T00:00:00Z", at(33)), row({ investigatorId: "p4", meta: { photo_url: at(4) } })], NOW);
    expect(have).toBe(1);
    // No copy first, then a changed address, then the old ones.
    expect(targets.map((t) => [t.investigatorId, t.why])).toEqual([["p4", "none"], ["p3", "moved"], ["p2", "old"]]);
    expect(targets[2]!.oldPath).toBe(copy("p2"));
  });

  it("a copy with no address behind it is put up to be taken away, but not one whose address is merely somewhere else", () => {
    expect(copyTargets([row({ investigatorId: "p1", meta: { photo_url: null, photo_path: copy("p1") } })], NOW).targets).toEqual([expect.objectContaining({ why: "gone", from: null, oldPath: copy("p1") })]);
    expect(copyTargets([row({ investigatorId: "p1", meta: { photo_url: "https://elsewhere.example/p.jpg", photo_path: copy("p1") } })], NOW).targets).toEqual([]);
  });

  it("fetches only from the two hosts Profiles serves photos from", () => {
    expect(fetchablePhoto(at(1))?.hostname).toBe("researcherprofiles.org");
    expect(fetchablePhoto("https://profiles.ucsf.edu/profile/PhotoHandler.ashx?NodeID=1")?.hostname).toBe("profiles.ucsf.edu");
    for (const no of ["https://evil.example/x", "http://profiles.ucsf.edu/x", "https://profiles.ucsf.edu.evil.example/x", "https://a@profiles.ucsf.edu/x", "https://profiles.ucsf.edu:444/x", null, 7]) expect(fetchablePhoto(no)).toBeNull();
    expect(photoAddresses(at(9))).toEqual([at(9), at(9).replace("researcherprofiles.org", "profiles.ucsf.edu")]);
    expect(photoAddresses("https://evil.example/x")).toEqual([]);
  });
});
