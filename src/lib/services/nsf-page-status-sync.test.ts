import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import pages from "@/lib/ingestion/__fixtures__/nsf-program-pages.json";
import type { NsfDocument } from "@/lib/ingestion/announcement/adapters/nsf-solicitation";
import { decide, MAX_NEW_HOLDS, syncNsfPageStatus, type NsfNotice, type StoredCheck } from "./nsf-page-status-sync";

const PAGE = "https://www.nsf.gov/funding/opportunities/x";
const notice = (over: Partial<NsfNotice> = {}): NsfNotice => ({ id: "n1", opportunity_number: "25-502", title: "T", guide_url: `${PAGE}/nsf25-502/solicitation`, info_url: null, source_updated_at: "v1", announcement_text_hash: "h1", availability: "open", ...over });
const check = (over: Partial<StoredCheck> = {}): StoredCheck => ({ opportunity_id: "n1", source_version: "v1", document_version: "h1", finding: "closed", reason: "NSF's page says it is waiting for a new publication", ...over });
const doc = (html: string, finalUrl = PAGE): NsfDocument => ({ status: "ok", url: PAGE, finalUrl, bytes: new TextEncoder().encode(html), contentType: "text/html" });
const waiting = pages["25-502"];
const open = pages["24-573"];

/** Just enough of the client for this job, recording what it writes. */
function fakeDb(notices: NsfNotice[], checks: StoredCheck[] = [], failRead = false) {
  const writes: Array<{ table: string; op: string; value: unknown }> = [];
  const db = {
    from(table: string) {
      let op = "select";
      let value: unknown = null;
      const filters: unknown[] = [];
      const q: Record<string, unknown> = {};
      for (const m of ["eq", "order", "limit", "single"]) q[m] = () => q;
      q.like = (...a: unknown[]) => (filters.push(["like", ...a]), q);
      q.in = (...a: unknown[]) => (filters.push(["in", ...a]), q);
      q.select = () => q;
      for (const m of ["insert", "update", "upsert", "delete"]) q[m] = (v: unknown) => ((op = m), (value = v), q);
      q.then = (done: (r: unknown) => unknown) => {
        if (op !== "select") writes.push({ table, op, value: op === "delete" ? filters : value });
        if (failRead && table === "funding_catalog") return done({ data: null, error: { message: "timeout" } });
        const data = op === "insert" ? { id: "log" } : table === "funding_catalog" ? notices : table === "funding_window_checks" ? checks : null;
        return done({ data, error: null });
      };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient, writes, stored: () => writes.filter((w) => w.table === "funding_window_checks") };
}
const run = (f: ReturnType<typeof fakeDb>, html: string, params = {}) => syncNsfPageStatus(f.db, params, { fetchDocument: async () => doc(html), minIntervalMs: 0 });

describe("decide", () => {
  it("holds an open notice NSF is not taking proposals for", () => {
    expect(decide(notice(), PAGE, doc(waiting), null)).toMatchObject({ action: "hold", finding: "closed", newlyHeld: true });
  });
  it("keeps a finding that still applies, and renews one that lapsed when the source revised the notice", () => {
    expect(decide(notice({ availability: "closed" }), PAGE, doc(waiting), check()).action).toBe("keep");
    expect(decide(notice({ source_updated_at: "v2" }), PAGE, doc(waiting), check())).toMatchObject({ action: "hold", newlyHeld: true });
  });
  it("clears its own finding once NSF shows due dates again", () => {
    expect(decide(notice({ opportunity_number: "24-573" }), PAGE, doc(open), check()).action).toBe("clear");
  });
  it("never replaces or clears a person's finding while it applies", () => {
    const theirs = check({ reason: "NSF archived this solicitation" });
    expect(decide(notice(), PAGE, doc(waiting), theirs).action).toBe("left_to_person");
    expect(decide(notice({ opportunity_number: "24-573" }), PAGE, doc(open), theirs).action).toBe("left_to_person");
    expect(decide(notice({ opportunity_number: "24-573", source_updated_at: "v2" }), PAGE, doc(open), theirs).action).toBe("none");
  });
  it("changes nothing when the page fails, leaves nsf.gov or cannot be understood", () => {
    expect(decide(notice(), PAGE, { status: "error", url: PAGE, error: "HTTP 503" }, check()).action).toBe("failed");
    expect(decide(notice(), PAGE, { status: "not_found", url: PAGE }, check()).action).toBe("failed");
    expect(decide(notice(), PAGE, doc(waiting, "https://elsewhere.example/x"), null).action).toBe("failed");
    expect(decide(notice(), PAGE, doc("<p>new design</p>"), check()).action).toBe("unknown");
    expect(decide(notice(), null, null, null).action).toBe("no_page");
  });
});

describe("syncNsfPageStatus", () => {
  it("stores the finding against the version of the notice it read", async () => {
    const f = fakeDb([notice()]);
    const r = await run(f, waiting);
    expect(r).toMatchObject({ ok: true, newlyHeld: 1 });
    expect(f.stored()).toHaveLength(1);
    expect(f.stored()[0]).toMatchObject({ op: "upsert", value: [{ opportunity_id: "n1", source_version: "v1", document_version: "h1", finding: "closed", source_url: PAGE }] });
  });
  it("deletes only findings that carry its own words", async () => {
    const f = fakeDb([notice({ opportunity_number: "24-573" })], [check()]);
    await run(f, open);
    expect(f.stored()).toEqual([{ table: "funding_window_checks", op: "delete", value: [["in", "opportunity_id", ["n1"]], ["like", "reason", "NSF's page %"]] }]);
  });
  it("writes nothing at all on a dry run", async () => {
    const f = fakeDb([notice()]);
    expect((await run(f, waiting, { dryRun: true })).newlyHeld).toBe(1);
    expect(f.writes).toEqual([]);
  });
  it("holds back a run that would take out too many notices, unless allowed", async () => {
    const many = Array.from({ length: MAX_NEW_HOLDS + 1 }, (_, i) => notice({ id: `n${i}`, guide_url: `${PAGE}${i}` }));
    const f = fakeDb(many);
    expect((await run(f, waiting)).ok).toBe(false);
    expect(f.stored()).toEqual([]);
    expect((await run(f, waiting, { allowLarge: true })).ok).toBe(true);
    expect(f.stored()).toHaveLength(1);
  });
  it("fails loudly when most pages cannot be read, or the catalog cannot", async () => {
    const r = await run(fakeDb([notice()]), "<p>new design</p>");
    expect(r).toMatchObject({ ok: false, newlyHeld: 0 });
    expect((await run(fakeDb([], [], true), waiting)).message).toContain("timeout");
  });
  it("goes from an unresolved link to the solicitation to its program page", async () => {
    const asked: string[] = [];
    const f = fakeDb([notice({ guide_url: null, info_url: "http://www.nsf.gov/publications/pub_summ.jsp?ods_key=nsf25502" })]);
    const r = await syncNsfPageStatus(f.db, {}, { minIntervalMs: 0, fetchDocument: async (u) => (asked.push(u), asked.length === 1 ? doc("<p>solicitation</p>", `${PAGE}/nsf25-502/solicitation`) : doc(waiting)) });
    expect(asked[1]).toBe(PAGE);
    expect(r.newlyHeld).toBe(1);
  });
  it("stops at the time budget and says how many it did not reach", async () => {
    let t = 0;
    const f = fakeDb([notice(), notice({ id: "n2" }), notice({ id: "n3" })]);
    const r = await syncNsfPageStatus(f.db, { timeBudgetMs: 15 }, { minIntervalMs: 0, now: () => (t += 10), fetchDocument: async () => doc(waiting) });
    expect(r.unchecked).toBe(2);
  });
});
