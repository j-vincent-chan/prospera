import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES } from "@/lib/orbit/fixtures/data";
import { FIXTURE_DAYS, fixtureDayOf, fixtureMorning } from "@/lib/orbit/fixtures/morning";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildMorning } from "@/lib/orbit/morning/model";

const routing = { days: 5, dayType: "business", holidayCalendar: "ucsf" } as const;
const day = (d: (typeof FIXTURE_DAYS)[number]) => buildMorning({ ...fixtureMorning(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }), d), routing });
const key = (id: string) => FIXTURE_NOTICES.find((n) => n.id === id)?.key ?? id;

describe("the invented mornings", () => {
  it("opens with a reply, whom to ask and the campus calls", () => {
    const p = day("start");
    expect(p.decisions.map((d) => [d.kind, d.notices.map((n) => key(n.id))])).toMatchInlineSnapshot(`
      [
        [
          "reply",
          [
            "early",
          ],
        ],
        [
          "whom",
          [
            "repair",
          ],
        ],
        [
          "campus",
          [
            "tolerance",
            "spatial",
            "therapy",
          ],
        ],
      ]
    `);
    expect(p.progress.handled).toBe(0);
    expect(p.returns).toEqual([]);
  });
  it("keeps the same notices in the same order once they are worked", () => {
    expect(day("worked").decisions.map((d) => [d.kind, d.notices.map((n) => key(n.id))])).toEqual(day("start").decisions.map((d) => [d.kind, d.notices.map((n) => key(n.id))]));
    expect(day("worked").progress).toEqual({ handled: 4, total: 5 });
  });
  it("shows a due reminder first, with what did and did not come back", () => {
    const p = day("returned");
    expect(p.decisions[0]).toMatchObject({ kind: "campus", over: "Follow-up due" });
    expect(p.returns.map((r) => [key(r.id), r.tag])).toEqual(expect.arrayContaining([["spatial", "returned"], ["therapy", "not_yet"], ["tolerance", "not_returned"]]));
  });
  it("has a day with nothing left, and reads an unknown word as the start", () => {
    expect(day("clear").decisions).toEqual([]);
    expect(fixtureDayOf("nonsense")).toBe("start");
  });
});
