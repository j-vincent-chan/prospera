/** The review queue says when its read came back full, so a count from it can be "at least". Everyone here is invented. */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseClient } from "@supabase/supabase-js";
import { fromCacheable, toCacheable } from "@/lib/review/cached-queue";
import { loadQueuePairs, type ReviewQueue } from "@/lib/review/queries";

/** A database holding `n` Strong rows on one notice, that can only read. */
function dbWith(n: number, due: string): SupabaseClient {
  const strong = Array.from({ length: n }, (_, i) => ({ investigator_id: `p${i}`, opportunity_id: "n1", tier: "strong", score: 1, funding_opportunities: { id: "n1", title: "An invented notice", status: "posted", close_date: due, posted_date: "2026-10-01" } }));
  return {
    from(table: string) {
      let rows: unknown[] = table === "investigators" ? strong.map((r) => ({ id: r.investigator_id })) : strong;
      const q: Record<string, unknown> = {
        select: () => q,
        in: () => q,
        is: () => q,
        order: () => q,
        eq: () => ((rows = []), q),
        limit: (k: number) => ((rows = rows.slice(0, k)), q),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}
const read = (n: number, due = "2027-03-01") => loadQueuePairs(dbWith(n, due), "2026-12-21", 0, "fit-v3");

describe("a queue read that came back full", () => {
  it("is marked at a thousand rows, and not at one fewer", async () => {
    expect((await read(1000)).cutShort).toBe(true);
    const under = await read(999);
    expect(under.pairs).toHaveLength(999);
    expect("cutShort" in under).toBe(false);
  });
  it("is marked even when every notice in it has closed", async () => {
    expect(await read(1000, "2026-01-01")).toMatchObject({ pairs: [], cutShort: true });
  });
  it("keeps its mark across the data cache", async () => {
    const q = { pairs: await read(1000), decisions: new Map(), doNotContact: new Set(), limited: new Set() } as unknown as ReviewQueue;
    expect(fromCacheable(JSON.parse(JSON.stringify(toCacheable(q)))).pairs.cutShort).toBe(true);
  });
});
