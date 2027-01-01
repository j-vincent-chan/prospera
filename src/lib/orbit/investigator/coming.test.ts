import { describe, expect, it, vi } from "vitest";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const catalog = vi.hoisted(() => ({ notices: [] as CatalogNotice[], fails: false }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({
  getCatalogIndex: async () => {
    if (catalog.fails) throw new Error("the catalog could not be read");
    return { byId: new Map(catalog.notices.map((notice) => [notice.id, { notice }])) };
  },
}));

import { buildComing, COMING_NOTE, COMING_SHOWN, type ComingNotice } from "@/lib/orbit/investigator/coming";
import { loadComing } from "@/lib/orbit/investigator/coming-load";
import { fixtureComing } from "@/lib/orbit/fixtures/investigator";

const TODAY = "2026-12-21";
const notice = (n: number, over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id: `00000000-0000-4000-8000-00000000c${String(n).padStart(3, "0")}`, title: `An invented forecast ${n}`, funder: "NIH", ics: ["NIDDK"], number: null, code: "R01", mechanism: null, bucket: "forecasted", due: null, dueNote: "Dates to be announced", opens: "2027-03-15", ceiling: null, loi: null, early: false, trial: "unknown", ...over });
const flagged = (...notices: CatalogNotice[]): ComingNotice[] => notices.map((n) => ({ notice: n, noticeUrl: `https://example.org/${n.id}` }));
const none = new Set<string>();

describe("the forecasts an early look flags for a person", () => {
  it("lists them with the sponsor, the award and when each is expected to open, the soonest first", () => {
    const out = buildComing(flagged(notice(1, { opens: "2027-05-01" }), notice(2, { opens: "2027-01-15", code: "U24" }), notice(3, { opens: null })), none, TODAY)!;
    expect(out.rows.map((r) => [r.title, r.source, r.when])).toEqual([
      ["An invented forecast 2", "NIH · NIDDK · U24", "Expected to open about Jan 15"],
      ["An invented forecast 1", "NIH · NIDDK · R01", "Expected to open about May 1"],
      ["An invented forecast 3", "NIH · NIDDK · R01", "Opening date not announced"],
    ]);
    expect(out.rows[0]!.noticeUrl).toBe(`https://example.org/${notice(2).id}`);
    expect(out.more).toBe(0);
  });
  it("says so when the date has passed and the notice is still a forecast", () => {
    const row = buildComing(flagged(notice(1, { opens: "2026-11-02" })), none, TODAY)!.rows[0]!;
    expect(row.when).toBe("Was expected to open about Nov 2");
    expect(row.overdue).toBe(true);
  });
  it("leaves out a notice that has opened or closed: from then on it is a notice like any other", () => {
    expect(buildComing(flagged(notice(1, { bucket: "open" }), notice(2, { bucket: "closed" })), none, TODAY)).toBeNull();
  });
  it("leaves out one the person already has on their own list, and NIH's general announcements", () => {
    const parent = notice(2, { title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)" });
    const out = buildComing(flagged(notice(1), parent, notice(3)), new Set([notice(1).id]), TODAY)!;
    expect(out.rows.map((r) => r.title)).toEqual(["An invented forecast 3"]);
  });
  it("lists a forecast once, and shows the nearest few with a count of the rest", () => {
    const many = Array.from({ length: COMING_SHOWN + 3 }, (_, i) => notice(i + 1, { opens: `2027-02-${String(i + 1).padStart(2, "0")}` }));
    const out = buildComing(flagged(...many, many[0]!), none, TODAY)!;
    expect(out.rows).toHaveLength(COMING_SHOWN);
    expect(out.more).toBe(3);
    expect(out.rows[0]!.title).toBe("An invented forecast 1");
  });
  it("is nothing at all where nothing is flagged", () => {
    expect(buildComing([], none, TODAY)).toBeNull();
  });
  it("shows no grade, no score, no reason and no gap: only what the notice is and when", () => {
    const out = buildComing(flagged(notice(1)), none, TODAY)!;
    expect(Object.keys(out.rows[0]!).sort()).toEqual(["id", "noticeUrl", "overdue", "source", "title", "when"]);
    expect(JSON.stringify(out)).not.toMatch(/strong|moderate|grade|score|why|gap/i);
    expect(COMING_NOTE).toContain("not a full assessment");
    expect(COMING_NOTE).toContain("nothing about eligibility");
  });
  it("has two invented forecasts for the invented person", () => {
    expect(buildComing(fixtureComing(), none, TODAY)!.rows.map((r) => [r.title, r.when])).toEqual([
      ["A shared atlas of human islet tissue", "Expected to open about Jan 15"],
      ["Imaging methods for islet immunity", "Expected to open about Mar 15"],
    ]);
  });
});

describe("reading one person's early looks", () => {
  const ME = "00000000-0000-4000-8000-0000000000a1";
  type Ask = { table: string; columns: string; filters: Record<string, unknown> };
  /** A stand-in that can only read, and notes what it was asked. */
  function db(tables: Record<string, Array<Record<string, unknown>>>, failing: string | null = null) {
    const asks: Ask[] = [];
    const from = (table: string) => {
      let rows = [...(tables[table] ?? [])];
      const ask: Ask = { table, columns: "", filters: {} };
      asks.push(ask);
      const q: Record<string, unknown> = {
        select: (columns: string) => ((ask.columns = columns), q),
        eq: (column: string, value: unknown) => ((ask.filters[column] = value), (rows = rows.filter((r) => r[column] === value)), q),
        in: (column: string, values: unknown[]) => ((ask.filters[column] = values), (rows = rows.filter((r) => values.includes(r[column]))), q),
        limit: () => q,
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(failing && table === "forecast_early_looks" ? { data: null, error: { message: failing } } : { data: rows, error: null }).then(resolve),
      };
      for (const write of ["insert", "update", "upsert", "delete", "rpc"]) q[write] = () => { throw new Error(`tried to ${write} ${table}`); };
      return q;
    };
    return { client: { from } as never, asks };
  }
  const look = (n: CatalogNotice, grade: string, who = ME) => ({ investigator_id: who, opportunity_id: n.id, grade });

  it("asks for this person's Strong looks only, and gives each as the catalog has it now", async () => {
    catalog.fails = false;
    catalog.notices = [notice(1), notice(2), notice(3), notice(4, { bucket: "open" })];
    const { client, asks } = db({ forecast_early_looks: [look(notice(1), "Strong"), look(notice(2), "Moderate"), look(notice(3), "Strong", "someone-else"), look(notice(4), "Strong")], funding_opportunities: [{ id: notice(1).id, source_system: "simpler", source_opportunity_id: "abc" }] });
    const out = (await loadComing(client, ME, TODAY))!;
    expect(out.map((f) => f.notice.title)).toEqual(["An invented forecast 1"]);
    expect(asks[0]).toEqual({ table: "forecast_early_looks", columns: "opportunity_id", filters: { investigator_id: ME, grade: "Strong" } });
  });
  it("is an empty list where they have none, and reads nothing further", async () => {
    const { client, asks } = db({ forecast_early_looks: [] });
    expect(await loadComing(client, ME, TODAY)).toEqual([]);
    expect(asks.map((a) => a.table)).toEqual(["forecast_early_looks"]);
  });
  it("is null where the table is not there or the catalog cannot be read, and the page is shown without the list", async () => {
    expect(await loadComing(db({}, "Could not find the table 'public.forecast_early_looks' in the schema cache").client, ME, TODAY)).toBeNull();
    catalog.fails = true;
    expect(await loadComing(db({ forecast_early_looks: [look(notice(1), "Strong")] }).client, ME, TODAY)).toBeNull();
    catalog.fails = false;
  });
});
