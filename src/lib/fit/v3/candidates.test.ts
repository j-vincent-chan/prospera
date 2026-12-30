import { expect, it } from "vitest";
import { awardHolders, candidates } from "./candidates";

const text =
  "The purpose of this notice is to continue the tolerance network through trials and mechanistic studies of tolerance.";
const notice = { id: "n1", title: "Tolerance Network", notice: "RFA-XX-28-001", sponsor_document: text, vector: [] };
// Twelve people with records. The first eleven share the notice's rare word; the last has none of its words.
const profiles = Array.from({ length: 12 }, (_, i): { id: string; vector: number[]; records: Record<string, string> } => ({
  id: "p" + String(i + 1).padStart(2, "0"),
  vector: [],
  records:
    i < 11
      ? { P1: "2026 | Tolerance trials number " + i + " | first | PMID " + (100 + i) }
      : {
          P1: "2026 | Thymic epithelium biology | last | PMID 999",
          G1: "2023–2026 | Core grant | UM1AI000001 | PI (not contact)",
        },
}));
const ids = async (source: Parameters<typeof candidates>[0]) =>
  (await candidates(source)).map((c) => c.investigator_id + ":" + c.why);
const tokenOf = async (id: string) =>
  (await candidates({ profiles: profiles.filter((p) => p.id === id), notices: [notice], skipped: [] }))[0]!.token;

it("leaves the ordinary shortlist as it was when nothing is kept and no award is known", async () => {
  const list = await ids({ profiles, notices: [notice], skipped: [] });
  expect(list).toHaveLength(10);
  expect(list.every((x) => x.endsWith(":search"))).toBe(true);
  expect(list).not.toContain("p12:search");
});

it("always scores someone whose own award is one the notice has funded, without taking a place", async () => {
  const list = await ids({ profiles, notices: [{ ...notice, awards: ["um1ai000001"] }], skipped: [] });
  expect(list).toHaveLength(11);
  expect(list.slice(0, 10).every((x) => x.endsWith(":search"))).toBe(true);
  expect(list[10]).toBe("p12:award");
  expect(awardHolders(profiles).get("UM1AI000001")).toEqual(["p12"]);
});

it("keeps a live good grade off the shortlist only while its evidence is unchanged", async () => {
  const kept = { investigator_id: "p12", opportunity_id: "n1", token: await tokenOf("p12") };
  expect(await ids({ profiles, notices: [notice], skipped: [], kept: [kept] })).toContain("p12:kept");
  const stale = { ...kept, token: "0".repeat(24) };
  expect(await ids({ profiles, notices: [notice], skipped: [], kept: [stale] })).toHaveLength(10);
});

it("lists a pair once, and ignores a kept grade for someone with no records or another notice", async () => {
  const everyone = [...profiles, { id: "p13", vector: [], records: {} }];
  const kept = [
    { investigator_id: "p01", opportunity_id: "n1", token: await tokenOf("p01") },
    { investigator_id: "p13", opportunity_id: "n1", token: "0".repeat(24) },
    { investigator_id: "p12", opportunity_id: "other", token: await tokenOf("p12") },
  ];
  const rows = await candidates({ profiles: everyone, notices: [notice], skipped: [], kept });
  expect(new Set(rows.map((r) => r.investigator_id)).size).toBe(rows.length);
  expect(rows).toHaveLength(10);
});
