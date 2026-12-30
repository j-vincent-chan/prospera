/** What fields are worked out from, through a stand-in database that can only read. Everyone here is invented. */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const world = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, failing: "", on: true, service: true, asOf: { generation: 3 } as unknown }));

function fakeDb() {
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      const q: Row = {
        select: () => q,
        order: () => q,
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), q),
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        not: (c: string) => ((rows = rows.filter((r) => r[c] != null)), q),
        range: async (a: number, b: number) => (world.failing === table ? { data: null, error: { message: "statement timeout" } } : { data: rows.slice(a, b + 1), error: null }),
      };
      for (const w of ["insert", "update", "upsert", "delete"]) q[w] = () => { throw new Error(`a loader tried to ${w} ${table}`); };
      return q;
    },
  };
}
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => (world.service ? fakeDb() : null) }));
vi.mock("@/lib/orbit/people/atlas-on", () => ({ peopleAtlasOn: () => world.on }));
vi.mock("@/lib/atlas-share/people", async (orig) => ({ ...(await orig<Row>()), readAtlasAsOf: async () => world.asOf }));
vi.mock("@/lib/fit/classify/mesh-db", () => ({ fetchMeshDescriptorRows: async () => world.tables.mesh_descriptors }));

import { loadFieldFacts } from "@/lib/orbit/insights/field-load";
import type { FieldFacts } from "@/lib/orbit/insights/field";

const warned: string[] = [];
const load = () => loadFieldFacts({ fixtures: false, today: "2026-12-21" } as Parameters<typeof loadFieldFacts>[0], fakeDb() as never);
const evidence = (over: Row = {}) => ({ subjects: [{ ui: "D1", name: "Neoplasms", quote: "research on cancer in adults", lead: true }], reason: "", research: true, ...over });

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation((m) => void warned.push(String(m)));
  warned.length = 0;
  Object.assign(world, { failing: "", on: true, service: true, asOf: { generation: 3 } });
  world.tables = {
    mesh_descriptors: [
      { ui: "D1", name: "Neoplasms", tree_numbers: ["C04"], is_check_tag: false },
      { ui: "D2", name: "Eye Diseases", tree_numbers: ["C11"], is_check_tag: false },
      { ui: "D3", name: "Interviews as Topic", tree_numbers: ["E05.318.308.420", "N05.715.360.300.400"], is_check_tag: false },
    ],
    atlas_people_summary: [{ person_id: "a1", investigator_id: "p1" }, { person_id: "a2", investigator_id: null }, { person_id: "a3", investigator_id: "p3" }],
    atlas_themes: [{ person_id: "a1", community: "x", theme_index: 0, name: "Neoplasms", is_primary: true, is_other: false, subjects: ["Neoplasms"] }],
    atlas_paper_themes: ["1", "2", "3"].map((pmid) => ({ person_id: "a1", community: "x", is_primary: true, pmid, theme_index: 0, theme_subjects: ["Neoplasms"] })),
    atlas_papers: ["1", "2", "3"].map((pmid) => ({ person_id: "a1", pmid, year: 2025, is_correction_notice: false, retracted: false })),
    funding_opportunities: [
      { id: "n1", insight_subjects_kind: "subjects", insight_subjects_evidence: evidence() },
      { id: "n2", insight_subjects_kind: "unsettled", insight_subjects_evidence: evidence() },
      { id: "n3", insight_subjects_kind: null, insight_subjects_evidence: null },
      { id: "n4", insight_subjects_kind: "subjects", insight_subjects_evidence: evidence({ subjects: [{ ui: "D2", name: "Eye Diseases", quote: "diseases of the eye", lead: true }] }) },
    ],
  };
});

describe("fields for a live team", () => {
  it("places people by their themes, and only those Prospera knows", async () => {
    const f = (await load()) as FieldFacts;
    expect(warned).toEqual([]);
    expect(Array.from(f.people.keys())).toEqual(["p1", "p3"]);
    expect(f.people.get("p1")!.placed).toEqual([expect.objectContaining({ field: "cancer", papers: 3 })]);
    expect(f.people.get("p3")!.placed).toEqual([]);
    expect(f.names.get("cancer")).toBeTruthy();
    expect(f.names.get("mesh:C11")).toBe("Eye Diseases");
    expect(Array.from(f.labels)).toEqual(["interviews as topic"]);
  });
  it("gives a read notice its fields, an unsettled one none, and leaves an unread one out", async () => {
    const f = (await load()) as FieldFacts;
    expect(warned).toEqual([]);
    expect(Array.from(f.notices)).toEqual([
      ["n1", { kind: "subjects", shelves: ["cancer"], research: true, subjects: ["Neoplasms"], quote: "research on cancer in adults" }],
      ["n2", { kind: "unsettled", shelves: [], research: true, subjects: [], quote: null }],
      ["n4", expect.objectContaining({ shelves: ["mesh:C11"] })],
    ]);
  });
  it("is off without Atlas, and not known when anything it rests on fails", async () => {
    for (const table of ["atlas_people_summary", "atlas_themes", "atlas_paper_themes", "atlas_papers", "funding_opportunities", "mesh_descriptors"]) {
      world.failing = table;
      expect(await load(), table).toBeNull();
    }
    world.failing = "";
    world.service = false;
    expect(await load()).toBeNull();
    world.service = true;
    world.asOf = null;
    expect(await load()).toBeNull();
    world.on = false;
    expect(await load()).toBe("off");
  });
});
