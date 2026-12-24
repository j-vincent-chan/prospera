import { describe, expect, it } from "vitest";
import type { TodayRow, TodaySub } from "@/lib/orbit/today";
import { countRows, keepPlaces, keepRows, rowSettled } from "@/lib/orbit/today-settle";

const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);
const row = (id: string, v = 1) => ({ id, v });
const set = (...s: string[]) => new Set(s);

describe("keeping rows in their places", () => {
  it("leaves the list as it is when nothing changed, taking the server's newer copy of each row", () => {
    const out = keepPlaces([row("a"), row("b")], [row("a", 2), row("b", 2)], set());
    expect(out).toEqual([row("a", 2), row("b", 2)]);
  });

  it("keeps a settled row where it was once the server stops listing it", () => {
    expect(ids(keepPlaces([row("a"), row("b"), row("c")], [row("a"), row("c")], set("b")))).toEqual(["a", "b", "c"]);
    expect(ids(keepPlaces([row("a"), row("b"), row("c")], [row("b"), row("c")], set("a")))).toEqual(["a", "b", "c"]);
    expect(ids(keepPlaces([row("a"), row("b"), row("c")], [], set("a", "b", "c")))).toEqual(["a", "b", "c"]);
  });

  it("lets go of a row that is gone for another reason", () => {
    expect(ids(keepPlaces([row("a"), row("b"), row("c")], [row("a"), row("c")], set()))).toEqual(["a", "c"]);
  });

  it("puts a new row after the row the server puts before it", () => {
    expect(ids(keepPlaces([row("a"), row("c")], [row("a"), row("b"), row("c")], set()))).toEqual(["a", "b", "c"]);
    expect(ids(keepPlaces([row("a"), row("s"), row("c")], [row("a"), row("b"), row("c")], set("s")))).toEqual(["a", "b", "s", "c"]);
    expect(ids(keepPlaces([row("b")], [row("a"), row("b")], set()))).toEqual(["a", "b"]);
    expect(ids(keepPlaces([], [row("a"), row("b")], set()))).toEqual(["a", "b"]);
  });

  it("shows a row again in its old place when an Undo brought it back", () => {
    // Settled, kept, then no longer settled and listed again.
    const kept = keepPlaces([row("a"), row("b"), row("c")], [row("a"), row("c")], set("b"));
    expect(ids(keepPlaces(kept, [row("a"), row("b", 2), row("c")], set()))).toEqual(["a", "b", "c"]);
  });

  it("follows the server when the order of the rows it lists changes only by additions", () => {
    const out = keepPlaces([row("a"), row("b")], [row("x"), row("a"), row("y"), row("b"), row("z")], set());
    expect(ids(out)).toEqual(["x", "a", "y", "b", "z"]);
  });
});

const sub = (id: string): TodaySub => ({ id, title: id, href: "#", facts: [], tier: null, names: "", main: { do: "link", label: "x", href: "#" }, second: { do: "link", label: "y", href: "#" } });
const today = (id: string, kind: TodayRow["kind"], group: TodayRow["group"], subs: TodaySub[] = []): TodayRow => ({ id, group, kind, figure: { value: "1", label: "", warn: false }, over: "", overWarn: false, status: null, headline: id, body: null, note: null, facts: [], tier: null, notice: null, why: "", main: null, second: null, quiet: [], campus: null, subs });

describe("keeping the New row's notices in their places", () => {
  const shown = [today("reply:1", "reply", "you"), today("new", "new", "new", [sub("n1"), sub("n2"), sub("n3")]), today("fact:1", "fact", "facts")];

  it("keeps a settled notice in the row while the server still lists the others", () => {
    const next = [shown[0]!, today("new", "new", "new", [sub("n1"), sub("n3")]), shown[2]!];
    const out = keepRows(shown, next, set("n2"));
    expect(ids(out)).toEqual(["reply:1", "new", "fact:1"]);
    expect(ids(out[1]!.subs)).toEqual(["n1", "n2", "n3"]);
  });

  it("keeps the row itself once every notice in it is settled and the server lists none", () => {
    const out = keepRows(shown, [shown[0]!, shown[2]!], set("n1", "n2", "n3"));
    expect(ids(out)).toEqual(["reply:1", "new", "fact:1"]);
    expect(ids(out[1]!.subs)).toEqual(["n1", "n2", "n3"]);
  });

  it("drops the notices a teammate dealt with, and the row with them when none is left", () => {
    const out = keepRows(shown, [shown[0]!, shown[2]!], set("n2"));
    expect(ids(out[1]!.subs)).toEqual(["n2"]);
    expect(ids(keepRows(shown, [shown[0]!, shown[2]!], set()))).toEqual(["reply:1", "fact:1"]);
  });

  it("adds a notice that arrived, and a New row that was not there before", () => {
    const next = [shown[0]!, today("new", "new", "new", [sub("n0"), sub("n1"), sub("n2"), sub("n3")]), shown[2]!];
    expect(ids(keepRows(shown, next, set())[1]!.subs)).toEqual(["n0", "n1", "n2", "n3"]);
    expect(ids(keepRows([shown[0]!, shown[2]!], shown, set()))).toEqual(["reply:1", "new", "fact:1"]);
  });
});

describe("counting what still needs the person", () => {
  const rows = [today("reply:1", "reply", "you"), today("write:2", "write", "you"), today("quiet:3", "quiet", "quiet"), today("new", "new", "new", [sub("n1"), sub("n2")])];

  it("counts a row for its group", () => {
    expect(countRows(rows, set())).toEqual({ you: 2, dates: 0, quiet: 1, new: 1, facts: 0 });
  });

  it("does not count a settled row", () => {
    expect(countRows(rows, set("reply:1", "quiet:3"))).toEqual({ you: 1, dates: 0, quiet: 0, new: 1, facts: 0 });
  });

  it("counts the New row until every notice in it is settled", () => {
    expect(countRows(rows, set("n1")).new).toBe(1);
    expect(countRows(rows, set("n1", "n2")).new).toBe(0);
    expect(rowSettled(rows[3]!, set("n1"))).toBe(false);
    expect(rowSettled(rows[3]!, set("n1", "n2"))).toBe(true);
    expect(rowSettled(rows[0]!, set())).toBe(false);
  });
});
