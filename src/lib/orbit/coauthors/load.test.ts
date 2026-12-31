/** Reading who wrote some papers. Everyone here is invented. */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadOwnCoAuthors, loadPaperAuthors } from "@/lib/orbit/coauthors/load";

type Row = { pmid: string; authors: unknown; author_count: number | null; full_names?: unknown };
/** `fail` "old": a database without the full names column. */
function db(rows: Row[], fail: "error" | "throw" | "old" | null = null) {
  const asked: Array<{ table: string; columns: string; pmids: string[] }> = [];
  const admin = {
    from: (table: string) => ({
      select: (columns: string) => ({
        in: (_c: string, pmids: string[]) => ({
          limit: async () => {
            asked.push({ table, columns, pmids });
            if (fail === "throw") throw new Error("down");
            if (fail === "old" && !columns.includes("full_names")) return { data: rows.filter((r) => pmids.includes(r.pmid)), error: null };
            return fail ? { data: null, error: { message: "no such table" } } : { data: rows.filter((r) => pmids.includes(r.pmid)), error: null };
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { admin, asked };
}

describe("who wrote some papers", () => {
  it("reads the named papers only, a chunk at a time, and only what the list needs", async () => {
    const pmids = Array.from({ length: 450 }, (_, i) => String(1000 + i));
    const { admin, asked } = db([{ pmid: "1000", authors: ["Duarte I", "Chen M", 7], author_count: 2 }, { pmid: "1449", authors: [], author_count: 412 }, { pmid: "9", authors: ["Nobody N"], author_count: 1 }]);
    const out = await loadPaperAuthors(admin, [...pmids, "1000", "not-a-number", "1; drop"]);
    expect(asked.map((a) => [a.table, a.columns, a.pmids.length])).toEqual([["paper_authors", "pmid, authors, author_count, full_names", 200], ["paper_authors", "pmid, authors, author_count, full_names", 200], ["paper_authors", "pmid, authors, author_count, full_names", 50]]);
    expect(Array.from(out!)).toEqual([["1000", { authors: ["Duarte I", "Chen M"], count: 2 }], ["1449", { authors: [], count: 412 }]]);
  });

  it("reads full names beside the names they belong to, and only where the two lists are the same length", async () => {
    const { admin } = db([
      { pmid: "1", authors: ["Chen M", "Duarte I"], author_count: 2, full_names: ["Maya Chen", ""] },
      { pmid: "2", authors: ["Chen M", "Duarte I"], author_count: 2, full_names: ["Maya Chen"] },
      { pmid: "3", authors: ["Chen M", 7], author_count: 2, full_names: ["Maya Chen", "Seven"] },
      { pmid: "4", authors: ["Chen M"], author_count: 1, full_names: null },
      { pmid: "5", authors: ["Chen M"], author_count: 1, full_names: [7] },
    ]);
    expect(Array.from((await loadPaperAuthors(admin, ["1", "2", "3", "4", "5"]))!)).toEqual([["1", { authors: ["Chen M", "Duarte I"], count: 2, full: ["Maya Chen", ""] }], ["2", { authors: ["Chen M", "Duarte I"], count: 2 }], ["3", { authors: ["Chen M"], count: 2 }], ["4", { authors: ["Chen M"], count: 1 }], ["5", { authors: ["Chen M"], count: 1 }]]);
  });

  it("reads a database that has no full names yet as before, and asks for them once only", async () => {
    const pmids = Array.from({ length: 450 }, (_, i) => String(1000 + i));
    const { admin, asked } = db([{ pmid: "1000", authors: ["Duarte I", "Chen M"], author_count: 2 }], "old");
    expect(Array.from((await loadPaperAuthors(admin, pmids))!)).toEqual([["1000", { authors: ["Duarte I", "Chen M"], count: 2 }]]);
    expect(asked.map((a) => a.columns.includes("full_names"))).toEqual([true, false, false, false]);
  });

  it.each(["error", "throw"] as const)("is null, never a short list, where the table cannot be read (%s)", async (fail) => {
    expect(await loadPaperAuthors(db([], fail).admin, ["1"])).toBeNull();
    expect(await loadOwnCoAuthors(db([], fail).admin, { name: "Maya Chen", today: "2026-12-30", papers: [{ pmid: "1", year: 2020, led: false }] })).toMatchObject({ state: "unread", rows: [] });
  });

  it("counts a person's co-authors from their papers, and from invented lists with no database", async () => {
    const papers = [{ pmid: "1", year: 2020, led: true }, { pmid: "2", year: 2021, led: false }];
    const { admin } = db([{ pmid: "1", authors: ["Chen M", "Duarte I"], author_count: 2 }, { pmid: "2", authors: ["Duarte I", "Chen M"], author_count: 2 }]);
    expect((await loadOwnCoAuthors(admin, { name: "Maya Chen", today: "2026-12-30", papers })).rows).toMatchObject([{ name: "Duarte I", papers: 2, youLed: 1 }]);
    expect((await loadOwnCoAuthors(null, { name: "Maya Chen", today: "2026-12-30", papers })).state).toBe("ready");
  });
});
