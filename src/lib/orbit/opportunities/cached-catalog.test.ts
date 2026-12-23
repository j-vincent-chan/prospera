/**
 * Reading the catalog in pages, and telling one catalog from another
 * (plan, PR 2: "No page reads the whole catalog twice").
 */
import { describe, expect, it, vi } from "vitest";

// The request cache and the data cache are Next's. Outside it, each is the function it wraps.
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => { throw new Error("no request here"); } }));

import { CATALOG_PAGE_SIZE, readCatalog, stampOf } from "@/lib/orbit/opportunities/cached-catalog";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const notice = (n: number, over: Partial<CatalogNotice> = {}): CatalogNotice => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  title: `Notice ${n}`,
  funder: "NIH",
  ics: ["NIAID"],
  number: null,
  code: "R01",
  mechanism: null,
  bucket: "open",
  due: "2027-02-05",
  dueNote: null,
  ceiling: 500_000,
  loi: null,
  early: false,
  trial: "unknown",
  ...over,
});

/** A catalog of `total` notices, served a page at a time, counting how often each page is asked for. */
function paged(total: number) {
  const asked: number[] = [];
  const page = async (n: number) => {
    asked.push(n);
    const from = n * CATALOG_PAGE_SIZE;
    return Array.from({ length: Math.max(0, Math.min(CATALOG_PAGE_SIZE, total - from)) }, (_, i) => notice(from + i));
  };
  return { asked, page };
}

describe("reading the catalog in pages", () => {
  it.each([0, 1, 999, 1000, 1001, 3999, 4000, 4001, 5000, 9300])("reads all %i notices, each page once", async (total) => {
    const { asked, page } = paged(total);
    const notices = await readCatalog(page);
    expect(notices).toHaveLength(total);
    expect(new Set(notices.map((n) => n.id)).size).toBe(total);
    // No page is asked for twice, and none is skipped.
    expect([...asked].sort((a, b) => a - b)).toEqual(Array.from({ length: asked.length }, (_, i) => i));
  });

  it("keeps the order the pages came in", async () => {
    const notices = await readCatalog(paged(2500).page);
    expect(notices.map((n) => n.title).slice(998, 1002)).toEqual(["Notice 998", "Notice 999", "Notice 1000", "Notice 1001"]);
  });

  it("stops at a ceiling instead of reading without end", async () => {
    const asked: number[] = [];
    const endless = async (n: number) => {
      asked.push(n);
      return Array.from({ length: CATALOG_PAGE_SIZE }, (_, i) => notice(n * CATALOG_PAGE_SIZE + i));
    };
    await readCatalog(endless);
    expect(asked.length).toBe(40);
  });

  it("fails as a whole when a page fails, so a partial catalog is never shown as the catalog", async () => {
    const broken = async (n: number) => {
      if (n === 1) throw new Error("funding_catalog: timeout");
      return paged(3000).page(n);
    };
    await expect(readCatalog(broken)).rejects.toThrow("timeout");
  });
});

describe("telling one catalog from another", () => {
  const base = Array.from({ length: 50 }, (_, i) => notice(i));
  const stamp = (notices: CatalogNotice[], scope: "current" | "all" = "current", today = "2026-12-21") => stampOf(scope, today, notices);

  it("is the same for the same records, even as fresh objects", () => {
    expect(stamp(base.map((n) => ({ ...n, ics: [...n.ics] })))).toBe(stamp(base));
  });

  it.each<[string, Partial<CatalogNotice>]>([
    ["a title of the same length", { title: "Notice X" }],
    ["a date", { due: "2027-02-06" }],
    ["an amount", { ceiling: 500_001 }],
    ["a sponsor", { funder: "NSF" }],
    ["an institute", { ics: ["NIDDK"] }],
    ["a mechanism", { code: "R21" }],
    ["a letter date", { loi: "2027-01-05" }],
    ["closing", { bucket: "closed" }],
    ["the early-career mark", { early: true }],
    ["the clinical trial rule", { trial: "not_allowed" }],
  ])("changes when one notice changes %s", (_what, over) => {
    const changed = base.map((n, i) => (i === 7 ? { ...n, ...over } : n));
    expect(stamp(changed)).not.toBe(stamp(base));
  });

  it("changes with the day, the scope and the number of notices", () => {
    expect(stamp(base, "current", "2026-12-22")).not.toBe(stamp(base));
    expect(stamp(base, "all")).not.toBe(stamp(base));
    expect(stamp(base.slice(1))).not.toBe(stamp(base));
  });

  it("does not confuse a word moved between two fields", () => {
    const a = [notice(1, { title: "ab", funder: "c" })];
    const b = [notice(1, { title: "a", funder: "bc" })];
    expect(stamp(a)).not.toBe(stamp(b));
  });
});
