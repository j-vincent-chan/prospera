import { describe, expect, it } from "vitest";
import { settledLines, settledSince, settledUndoOf, type SettledRecord } from "@/lib/orbit/today-settled";

const record = (id: string, settledAt: string, over: Partial<SettledRecord> = {}): SettledRecord => ({ id, rowId: `row:${id}`, opportunityId: null, noticeTitle: null, line: `Line ${id}.`, undo: null, settledAt, ...over });

describe("the Settled tab's lines", () => {
  it("reaches back thirty days and no further", () => {
    expect(settledSince("2026-12-21")).toBe("2026-11-21");
    const lines = settledLines([record("a", "2026-11-20T23:00:00Z"), record("b", "2026-11-21T00:00:00Z"), record("c", "2026-12-21T09:00:00Z")], "2026-12-21", null);
    expect(lines.map((l) => [l.id, l.when])).toEqual([["c", "Today"], ["b", "Nov 21"]]);
  });

  it("links a line to its notice, in the chosen community, and still reads when the title is gone", () => {
    const [line] = settledLines([record("a", "2026-12-20T09:00:00Z", { opportunityId: "00000000-0000-4000-8000-000000000101" })], "2026-12-21", "immunox");
    expect(line!.notice).toEqual({ title: "the notice", href: "/orbit/opportunities/00000000-0000-4000-8000-000000000101?community=immunox" });
  });

  it("reads a stored value as an Undo only when it is one", () => {
    expect(settledUndoOf({ do: "set_aside", opportunityId: "x", people: [] })?.do).toBe("set_aside");
    expect(settledUndoOf({ do: "delete_everything", opportunityId: "x" })).toBeNull();
    expect(settledUndoOf("shortlist")).toBeNull();
    expect(settledUndoOf(null)).toBeNull();
  });
});
