import { describe, expect, it } from "vitest";
import { asideLine, noveltyOf, scopeKeyOf, seenMark, settleReader, signatureOf, standsAside, verdictOf, type Item, type SetAside } from "@/lib/orbit/insights/settle";

const TODAY = "2026-12-21";
const items: Item[] = [{ id: "a", day: "2027-01-10", funder: "NIH" }, { id: "b", day: "2027-03-01", funder: "NIH" }];
const aside = (over: Partial<SetAside> = {}): SetAside => ({ id: "1", key: "unasked:all", subject: null, signature: signatureOf(items), reason: "in_hand", note: null, by: null, mine: false, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false, ...over });
const reader = (...asides: SetAside[]) => settleReader({ state: "ready", asides, seen: null });

describe("a signature", () => {
  it("is the same whatever order the record is read in, and holds no id", () => {
    const uuid = "00000000-0000-4000-8000-000000000001";
    expect(signatureOf([...items].reverse())).toBe(signatureOf(items));
    expect(signatureOf([{ id: uuid, day: "2027-01-10" }])).not.toContain(uuid.slice(0, 8));
  });
  it("holds while the record is the same, and while dates only pass", () => {
    expect(verdictOf(signatureOf(items), items)).toBe("held");
    expect(verdictOf(signatureOf(items), items.slice(1))).toBe("held");
    expect(verdictOf(signatureOf(items), [])).toBe("held");
  });
  it("does not hold once something is added, or a date moves", () => {
    expect(verdictOf(signatureOf(items), [...items, { id: "c", day: "2027-02-01" }])).toBe("changed");
    expect(verdictOf(signatureOf(items), [{ ...items[0]!, day: "2027-01-11" }])).toBe("changed");
    expect(verdictOf(signatureOf([{ id: "p" }]), [{ id: "p", day: "2026-12-20" }])).toBe("changed");
    expect(verdictOf(signatureOf([]), items)).toBe("changed");
  });
  it("tells a wider view from a changed record", () => {
    const narrow = signatureOf(items, { until: "2027-06-21", funder: "NIH" });
    expect(verdictOf(narrow, [...items, { id: "c", day: "2027-09-01", funder: "NIH" }, { id: "d", day: "2027-02-01", funder: "NSF" }])).toBe("wider");
    expect(verdictOf(narrow, [...items, { id: "c", day: "2027-09-01", funder: "NIH" }, { id: "d", day: "2027-02-01", funder: "NIH" }])).toBe("changed");
    // One it covered, moved out past its window, is a change and not a wider view.
    expect(verdictOf(narrow, [{ ...items[0]!, day: "2027-09-01" }])).toBe("changed");
  });
  it("calls no date changed when the internal deadlines were not read", () => {
    expect(verdictOf(signatureOf(items), [{ ...items[0]!, day: "2027-01-20" }], false)).toBe("held");
    expect(verdictOf(signatureOf(items), [{ id: "c", day: "2027-01-20" }], false)).toBe("changed");
  });
});

describe("the answer in force", () => {
  it("is the latest, and none once that one is undone", () => {
    const later = aside({ id: "2", at: "2026-12-14T10:00:00Z", day: "2026-12-14" });
    expect(reader(later, aside()).whole("unasked:all")!.id).toBe("2");
    expect(reader(aside(), { ...later, undone: true }).whole("unasked:all")).toBeNull();
    expect(reader(aside()).whole("unasked:alpha")).toBeNull();
  });
  it("for one person or pair is the same in every scope, and only for that kind of finding", () => {
    const r = reader(aside({ key: "asking:alpha", subject: { kind: "person", id: "p" } }));
    expect(r.part("asking", { kind: "person", id: "p" })).not.toBeNull();
    expect([r.part("unasked", { kind: "person", id: "p" }), r.whole("asking:alpha")]).toEqual([null, null]);
  });
  it("offers nothing without the tables, or when they could not be read", () => {
    expect([settleReader({ state: "missing" }).ready, settleReader({ state: "unread" }).ready, reader().ready]).toEqual([false, false, true]);
  });
  it("says why something is back", () => {
    expect(standsAside(aside(), [...items, { id: "c" }], TODAY)).toEqual({ held: null, back: "Back because the record changed since Dec 12." });
    expect(standsAside(aside({ signature: signatureOf(items, { until: "2027-03-01" }) }), [...items, { id: "c", day: "2027-09-01" }], TODAY).back).toBe("Back because it covers more than when it was set aside on Dec 12.");
    expect(standsAside(null, items, TODAY)).toEqual({ held: null, back: null });
  });
});

describe("words", () => {
  it("says the reason, who and when", () => {
    expect(asideLine(aside({ by: "Fixtures teammate" }), "T", TODAY)).toMatchObject({ text: "Set aside: already in hand. Prospera will not raise it again unless the record changes.", who: "By Fixtures teammate, Dec 12" });
    expect(asideLine(aside({ mine: true, day: TODAY, reason: "record_wrong" }), "T", TODAY, "Not pursuing")).toMatchObject({ what: "T", text: "Not pursuing: the record is wrong. Prospera will not raise it again unless the record changes.", who: "By you, today" });
    expect(asideLine(aside(), "T", TODAY).who).toBe("By someone on the team, Dec 12");
  });
  it("names a person's own communities as a scope that is not everyone's", () => {
    expect(scopeKeyOf(null, [])).toBe("all");
    expect(scopeKeyOf({ slug: "alpha" }, [{ slug: "alpha" }])).toBe("alpha");
    expect(scopeKeyOf({ slug: "" }, [{ slug: "b" }, { slug: "a" }])).toBe("own.a+b");
  });
});

describe("what is new", () => {
  const seen = (findings: Record<string, string>) => ({ day: "2026-12-18", findings });
  it("compares with the last visit, by what was there and by its count", () => {
    expect(noveltyOf("k", items, null)).toBeNull();
    expect(noveltyOf("k", items, seen({}))).toBe("New");
    expect(noveltyOf("k", items, seen({ k: seenMark(items) }))).toBeNull();
    expect(noveltyOf("k", items, seen({ k: seenMark(items.slice(1)) }))).toBe("Changed");
    // The same count of different things is not a different count.
    expect(noveltyOf("k", items, seen({ k: "2.other" }))).toBeNull();
  });
});
