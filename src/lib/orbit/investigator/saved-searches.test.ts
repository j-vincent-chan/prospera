/**
 * An investigator's saved searches, as they are kept. Everyone here is
 * invented.
 */
import { describe, expect, it } from "vitest";
import { readOwnSavedSearches, removeSavedSearch, SAVED_SEARCH_MAX, SAVED_SEARCHES_TABLE, savedWords, saveSearch, setSavedSearchEmail } from "@/lib/orbit/investigator/saved-searches";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAYA = "00000000-0000-4000-8000-0000000000a1";
const ELI = "00000000-0000-4000-8000-0000000000a2";
const world = (rows: Array<Record<string, unknown>> = []) => {
  const db = memoryDb({ [SAVED_SEARCHES_TABLE]: rows });
  return { db, admin: db as unknown as SupabaseClient };
};

describe("the words kept", () => {
  it("are tidied, and no longer than a search may be", () => {
    expect(savedWords("  islet   repair \n R01 ")).toBe("islet repair R01");
    expect(savedWords("x".repeat(500))).toHaveLength(200);
    expect(savedWords("   ")).toBe("");
  });
});

describe("saving", () => {
  it("keeps the words for that person, with email on, and gives the same search back for the same words", async () => {
    const { db, admin } = world();
    const first = await saveSearch(admin, MAYA, "  Islet  repair ");
    expect(first).toMatchObject({ ok: true, search: { query: "Islet repair", email: true } });
    expect(db.tables[SAVED_SEARCHES_TABLE]).toEqual([expect.objectContaining({ investigator_id: MAYA, query: "Islet repair", email_alerts: true })]);
    const again = await saveSearch(admin, MAYA, "islet repair");
    expect(again.ok && first.ok && again.search.id === first.search.id).toBe(true);
    expect(db.tables[SAVED_SEARCHES_TABLE]).toHaveLength(1);
    // The same words are another person's own search.
    expect((await saveSearch(admin, ELI, "islet repair")).ok).toBe(true);
    expect(db.tables[SAVED_SEARCHES_TABLE]).toHaveLength(2);
  });

  it("refuses nothing typed, and more than a person may keep", async () => {
    const { db, admin } = world(Array.from({ length: SAVED_SEARCH_MAX }, (_, i) => ({ id: `s${i}`, investigator_id: MAYA, query: `search ${i}`, email_alerts: true })));
    expect(await saveSearch(admin, MAYA, "   ")).toEqual({ ok: false, why: "empty" });
    expect(await saveSearch(admin, MAYA, "one more")).toEqual({ ok: false, why: "full" });
    expect(db.writes).toEqual([]);
  });
});

describe("a person's own", () => {
  const rows = [
    { id: "s1", investigator_id: MAYA, query: "islet", email_alerts: true, notified_through: "2026-12-01T00:00:00.000Z" },
    { id: "s2", investigator_id: ELI, query: "kidney", email_alerts: true, notified_through: "2026-12-01T00:00:00.000Z" },
  ];

  it("are read for that person alone", async () => {
    const { admin } = world(rows);
    expect(await readOwnSavedSearches(admin, MAYA)).toEqual([{ id: "s1", query: "islet", email: true }]);
    expect(await readOwnSavedSearches(admin, "00000000-0000-4000-8000-0000000000a9")).toEqual([]);
  });

  it("cannot be removed or changed by anyone else", async () => {
    const { db, admin } = world(rows);
    await removeSavedSearch(admin, MAYA, "s2");
    await setSavedSearchEmail(admin, MAYA, "s2", false, new Date("2026-12-20T00:00:00Z"));
    expect(db.tables[SAVED_SEARCHES_TABLE]).toEqual(rows);
    await removeSavedSearch(admin, ELI, "s2");
    expect(db.tables[SAVED_SEARCHES_TABLE]!.map((r) => r.id)).toEqual(["s1"]);
  });

  it("email turned off keeps the search, and turned on again starts from now", async () => {
    const { db, admin } = world(rows);
    await setSavedSearchEmail(admin, MAYA, "s1", false, new Date("2026-12-20T00:00:00Z"));
    expect(db.tables[SAVED_SEARCHES_TABLE]![0]).toMatchObject({ email_alerts: false, notified_through: "2026-12-01T00:00:00.000Z" });
    await setSavedSearchEmail(admin, MAYA, "s1", true, new Date("2026-12-22T00:00:00Z"));
    expect(db.tables[SAVED_SEARCHES_TABLE]![0]).toMatchObject({ email_alerts: true, notified_through: "2026-12-22T00:00:00.000Z" });
  });
});
