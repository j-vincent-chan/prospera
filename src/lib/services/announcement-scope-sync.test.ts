import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reconcileAnnouncementScopes } from "./announcement-scope-sync";

type Row = Record<string, unknown> & { id: string; title: string };
const blank = { announcement_scope: null, announcement_scope_basis: null, announcement_scope_reason: null, announcement_scope_evidence: null, announcement_scope_text_hash: null, announcement_scope_at: null };

/** The two calls the step makes: a paged read, and one update per changed row. */
function fakeDb(rows: Row[], opts: { missingColumns?: boolean } = {}) {
  const writes: Array<{ id: string; values: Record<string, unknown> }> = [];
  const db = {
    from: () => ({
      select: () => ({
        order: () => ({
          range: async (from: number, to: number) => (opts.missingColumns ? { data: null, error: { message: "column funding_opportunities.announcement_scope does not exist" } } : { data: rows.slice(from, to + 1), error: null }),
        }),
      }),
      update: (values: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          writes.push({ id, values });
          Object.assign(rows.find((r) => r.id === id)!, values);
          return { error: null };
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { db, writes };
}

const NOW = "2026-12-25T12:00:00.000Z";

describe("keeping stored scope in step with titles", () => {
  const rows = (): Row[] => [
    { id: "new-parent", title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", opportunity_number: "PA-28-001", ...blank },
    { id: "targeted", title: "Bioengineering Research Grants (BRG) (R01 Clinical Trial Optional)", opportunity_number: "PAR-27-072", ...blank },
    { id: "read", title: "Alzheimer's Drug-Development Program (U01 Clinical Trial Optional)", opportunity_number: "PAR-25-297", ...blank, announcement_scope: "scientific", announcement_scope_basis: "assessment", announcement_scope_reason: "Targets Alzheimer's drug development.", announcement_scope_evidence: { quote: "x" }, announcement_scope_text_hash: "h" },
    { id: "decided", title: "Mentored award (Parent K08 Independent Clinical Trial Required)", opportunity_number: "PA-24-181", ...blank, announcement_scope: "eligibility", announcement_scope_basis: "reviewer", announcement_scope_reason: "A person decided." },
  ];

  it("makes a newly listed parent announcement a parent, and touches nothing else", async () => {
    const { db, writes } = fakeDb(rows());
    const r = await reconcileAnnouncementScopes(db, { apply: true, now: NOW });
    expect(r).toMatchObject({ migrated: true, checked: 4, written: 1, errors: [] });
    expect(r.changes).toEqual([{ id: "new-parent", number: "PA-28-001", title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", from: null, to: "parent" }]);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.values).toMatchObject({ announcement_scope: "parent", announcement_scope_basis: "sponsor_designation", announcement_scope_at: NOW });
  });

  it("puts a newly listed career development or fellowship parent into matching, on eligibility, and leaves a training grant a parent", async () => {
    const data: Row[] = [
      { id: "k", title: "Mentored Clinical Scientist Research Career Development Award (Parent K08 Independent Clinical Trial Required)", opportunity_number: "PA-28-181", ...blank },
      { id: "t", title: "Institutional Research Training Grant (Parent T32)", opportunity_number: "PA-28-168", ...blank },
    ];
    const { db, writes } = fakeDb(data);
    const r = await reconcileAnnouncementScopes(db, { apply: true, now: NOW });
    expect(r.changes.map((c) => [c.id, c.to])).toEqual([["k", "eligibility"], ["t", "parent"]]);
    expect(writes.map((w) => w.values.announcement_scope_basis)).toEqual(["sponsor_designation", "sponsor_designation"]);
    expect((await reconcileAnnouncementScopes(fakeDb(data).db, { apply: true, now: NOW })).changes).toEqual([]);
  });

  it("writes nothing on a second run", async () => {
    const data = rows();
    await reconcileAnnouncementScopes(fakeDb(data).db, { apply: true, now: NOW });
    const again = fakeDb(data);
    const r = await reconcileAnnouncementScopes(again.db, { apply: true, now: "2026-12-26T12:00:00.000Z" });
    expect(r.changes).toEqual([]);
    expect(again.writes).toEqual([]);
  });

  it("reports without writing on a dry run", async () => {
    const { db, writes } = fakeDb(rows());
    const r = await reconcileAnnouncementScopes(db, { apply: false, now: NOW });
    expect(r.changes).toHaveLength(1);
    expect(r.written).toBe(0);
    expect(writes).toEqual([]);
  });

  it("returns a notice to matching when its title loses the designation", async () => {
    const data = rows();
    await reconcileAnnouncementScopes(fakeDb(data).db, { apply: true, now: NOW });
    data[0]!.title = "NIH Research Project Grant (R01 Clinical Trial Not Allowed)";
    const r = await reconcileAnnouncementScopes(fakeDb(data).db, { apply: true, now: NOW });
    expect(r.changes).toEqual([expect.objectContaining({ id: "new-parent", from: "parent", to: null })]);
    expect(data[0]!.announcement_scope).toBeNull();
  });

  it("does nothing, and says so, on a database without the columns yet", async () => {
    const { db, writes } = fakeDb(rows(), { missingColumns: true });
    const r = await reconcileAnnouncementScopes(db, { apply: true, now: NOW });
    expect(r).toMatchObject({ migrated: false, checked: 0, written: 0, errors: [] });
    expect(writes).toEqual([]);
  });
});
