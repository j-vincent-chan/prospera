import { describe, expect, it } from "vitest";
import { fixtureBriefingFacts, INSIGHTS_CASES, type InsightsCase } from "@/lib/orbit/fixtures/insights";
import { buildBriefing, buildPositioning, DEFAULT_BRIEFING, fieldDetail, fieldMapOf, ORDER_NOTE, UNREAD, type BriefingFacts, type Finding } from "@/lib/orbit/insights/briefing";
import { bridgesOf, FIELD_LENSES, FIT_MARK_WORD, fieldHref, noticeMarks, outAt, pictureOf, REACH_MARK_WORD, readFieldRequest, runupDays, thinFields, type FieldFacts, type NoticeField } from "@/lib/orbit/insights/field";
import { buildField, FIELD_ORDER } from "@/lib/orbit/insights/field-view";
import type { PersonFields, ShelfKey } from "@/lib/orbit/insights/fields";
import { BRIDGE_PAIRS, BRIDGE_PEOPLE, QUIET_NOTICES, QUIET_PEOPLE, THIN_BENCH, THIN_FINDINGS, THIN_NOTICES } from "@/lib/orbit/insights/rules";
import { signatureOf } from "@/lib/orbit/insights/settle";
import { joinKey, type Join } from "@/lib/orbit/connections/together";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-21";
const notice = (id: string, over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id, title: `Notice ${id}`, funder: "NIH", ics: [], number: null, code: "R01", mechanism: null, bucket: "open", due: "2027-03-01", dueNote: null, ceiling: null, loi: null, early: false, trial: "unknown", ...over });
const read = (over: Partial<NoticeField> = {}): NoticeField => ({ kind: "subjects", shelves: ["cancer"], research: true, subjects: ["Neoplasms"], quote: "for research on cancer", ...over });
const placed = (...fields: ShelfKey[]): PersonFields => ({ placed: fields.map((field) => ({ field, themes: ["A Theme"], papers: 4 })), why: fields.length ? null : "no_field" });
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const NAMES = new Map<ShelfKey, string>([["cancer", "Cancer and tumor immunity"], ["brain", "Brain and nervous system"], ["t_b_cells", "T and B cells"], ["data_imaging", "Data science and imaging"]]);

/** `people` in cancer, `notices` on it, and nothing else on record. */
function world(people: number, notices: number, over: Partial<BriefingFacts> = {}, fields: Partial<FieldFacts> = {}): BriefingFacts {
  return {
    today: TODAY, calendar: "ucsf", community: null, people: range(people).map((i) => ({ id: `p${i}`, name: `Person ${String(i).padStart(2, "0")}`, role: null, open: 0 })), communities: [], matching: "ready", pairs: [], cutShort: false, standingRead: true, motion: new Map(), watching: null,
    notices: new Map(range(notices).map((i) => [`n${i}`, notice(`n${i}`)])), internal: new Map(), messages: { written: new Set(["p1"]), sends: [] }, stands: new Map(), coverage: { assessments: 0, waiting: new Set() }, withRecord: null, watched: null, atlasAsOf: null, awards: new Map(), together: "off", leads: null,
    fields: { names: NAMES, people: new Map(range(people).map((i) => [`p${i}`, placed("cancer")])), notices: new Map(range(notices).map((i) => [`n${i}`, read()])), labels: new Set(["ethnicity"]), ...fields },
    settle: { state: "ready", asides: [], seen: null }, classic: true, ...over,
  };
}
const positioning = (f: BriefingFacts, field: string | null = null) => buildPositioning(f, { funder: null, field });
const kinds = (f: BriefingFacts) => positioning(f).map((d) => d.key.split(":")[0]);
const only = (f: BriefingFacts) => fieldMapOf(f)!.fields[0]!;

describe("the address", () => {
  it("reads what could be a field, and falls back for anything else", () => {
    expect(readFieldRequest({ lens: "quiet", field: "mesh:C08" })).toEqual({ lens: "quiet", field: "mesh:C08" });
    expect(readFieldRequest({ lens: "rising", field: "<script>" })).toEqual({ lens: null, field: null });
    const query = new URL(fieldHref({ lens: "bridges", field: "mesh:C08" }, "alpha"), "http://x").searchParams;
    expect([query.get("view"), query.get("community"), readFieldRequest(Object.fromEntries(query))]).toEqual(["field", "alpha", { lens: "bridges", field: "mesh:C08" }]);
  });
  it("reads a field that is not there as none chosen, in the Field and the Briefing", () => {
    const f = world(3, 5);
    expect(buildField(f, { lens: null, field: "elsewhere" }).chosen).toBeNull();
    expect(buildBriefing(f, { ...DEFAULT_BRIEFING, field: "elsewhere" })).toMatchObject({ note: null, filters: { field: null } });
  });
  it("keeps a field with nothing open, says so, and shows none of the other fields' findings", () => {
    const v = buildBriefing(world(3, 5), { ...DEFAULT_BRIEFING, field: "brain" });
    expect([v.note, v.filters.field, v.filters.fields.map((x) => x.value)]).toEqual(["No open research notice is placed in Brain and nervous system.", "brain", ["brain", "cancer"]]);
    expect(v.findings.filter((x) => x.lens === "positioning")).toEqual([]);
    expect(buildBriefing(world(3, 5), DEFAULT_BRIEFING).filters.fields.map((x) => x.value)).toEqual(["cancer"]);
    expect(buildBriefing(world(3, 5), { ...DEFAULT_BRIEFING, field: "cancer" }).note).toBeNull();
  });
});

describe("who and what is counted", () => {
  it("keeps a notice nobody has read apart from one about something else", () => {
    const f = world(1, 6, {}, { notices: new Map([["n1", read()], ["n2", read({ kind: "any", shelves: [] })], ["n3", read({ kind: "outside", shelves: [] })], ["n4", read({ kind: "unsettled", shelves: [] })], ["n5", read({ shelves: [] })]]) });
    expect(fieldMapOf(f)!.notices).toEqual({ open: 6, placed: 1, any: 1, elsewhere: 2, unsettled: 1, unread: 1 });
  });
  it("leaves out services, forecasts, closed notices and parent announcements, and says how many of the first two", () => {
    const f = world(1, 5, {}, { notices: new Map(range(5).map((i) => [`n${i}`, read(i === 2 ? { research: false } : i === 3 ? { research: null } : {})])) });
    const notices = new Map(f.notices!).set("n1", notice("n1", { bucket: "forecasted" })).set("n4", notice("n4", { bucket: "closed" })).set("n5", notice("n5", { title: "A grant (Parent R01 Clinical Trial Not Allowed)" }));
    const at = only({ ...f, notices });
    expect([at.notices.map((n) => n.id), at.services, at.forecasts]).toEqual([["n3"], 1, 1]);
    expect(fieldDetail(at, { ...f, notices }).left.join(" ")).toBe("One more open notice pays for services or programs and not for research. It is not counted here. One is announced and not open yet.");
  });
  it("counts only what someone could apply to now, and says how many more are listed as open", () => {
    const f = world(1, 4);
    const stuck = { bucket: "closed", source: "open" } as const;
    f.notices = new Map(f.notices!).set("n1", notice("n1", { ...stuck, standing: "not_actionable" })).set("n2", notice("n2", { ...stuck, standing: "verify" })).set("n3", notice("n3", { bucket: "closed" }));
    expect(only(f).notices.map((n) => n.id)).toEqual(["n4"]);
    expect(buildBriefing(f, DEFAULT_BRIEFING).blind.find((b) => b.key === "listed-only")).toMatchObject({ count: "2", text: "notices are listed as open by the sponsor and not counted here, because nothing can be sent in now or the dates need checking." });
    expect(buildBriefing(world(1, 4), DEFAULT_BRIEFING).blind.some((b) => b.key === "listed-only")).toBe(false);
  });
  it("lists people by name, says who is not placed, and holds only people in scope", () => {
    const f = world(4, 0, {}, { people: new Map([["p2", placed("cancer")], ["p1", placed("cancer")], ["p3", placed()], ["stranger", placed("cancer")]]) });
    expect(only(f).people.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(fieldMapOf(f)!.people).toEqual({ placed: 2, notInAtlas: 1, unplaced: 1 });
  });
  it("puts most notices for each person first, and a field with nobody last", () => {
    const f = world(3, 9, {}, { people: new Map([["p1", placed("brain")], ["p2", placed("cancer")], ["p3", placed("cancer")]]), notices: new Map(range(9).map((i) => [`n${i}`, read({ shelves: [i < 3 ? "brain" : i < 5 ? "cancer" : "t_b_cells"] })])) });
    expect(fieldMapOf(f)!.fields.map((x) => x.key)).toEqual(["brain", "cancer", "t_b_cells"]);
  });
});

describe("many notices, few people", () => {
  it("shows at each threshold, and not one past it", () => {
    expect(kinds(world(THIN_BENCH, THIN_NOTICES))).toEqual(["thin"]);
    expect(kinds(world(THIN_BENCH + 1, THIN_NOTICES))).toEqual([]);
    expect(kinds(world(THIN_BENCH, THIN_NOTICES - 1))).toEqual([]);
    // Inside one community it would name every field but its own, so it is not looked for, and the page says so.
    const inside = { ...world(THIN_BENCH, THIN_NOTICES), community: { label: "Alpha", slug: "alpha" } };
    expect([kinds(inside), buildBriefing(inside, DEFAULT_BRIEFING).blind.some((b) => b.key === "thin-scope")]).toEqual([[], true]);
    expect(kinds({ ...world(THIN_BENCH, THIN_NOTICES), community: { label: "Your communities", slug: "" } })).toEqual(["thin"]);
    expect(kinds(world(0, THIN_NOTICES, { people: [{ id: "x", name: "X", role: null, open: 0 }] }))).toEqual([]);
  });
  it("says how many of each, and federal only while they all are", () => {
    const f = world(3, 5);
    expect(positioning(f)[0]).toMatchObject({ headline: "Five federal notices on cancer and tumor immunity are open. Three people here work on it.", start: null, careful: false, figure: { value: "5", label: "Open notices, 3 people" }, move: { href: "/orbit/landscape?view=field&field=cancer" } });
    expect(positioning({ ...f, notices: new Map(f.notices!).set("n1", notice("n1", { foundation: true })) })[0]!.headline).toMatch(/^Five notices on/);
  });
  it("says who is in range and asked only when that is known", () => {
    const f = world(3, 5);
    expect(positioning(f)[0]!.why.join(" ")).toBe("The nearest date is Mar 1, 2027. Nobody is in range for any of them. Nobody has been asked or shortlisted for any of them.");
    for (const over of [{ cutShort: true }, { coverage: null }, { matching: "unavailable" }] as Array<Partial<BriefingFacts>>) expect(positioning({ ...f, ...over })[0]!.why.join(" ")).not.toMatch(/in range/);
    expect(positioning({ ...f, standingRead: false })[0]!.why.join(" ")).toBe("The nearest date is Mar 1, 2027.");
  });
  it("is never made of work that serves every field, and shows two at most", () => {
    const shelves: ShelfKey[] = ["cancer", "brain", "t_b_cells", "data_imaging"];
    const f = world(1, 5, {}, { people: new Map([["p1", placed(...shelves)]]), notices: new Map(range(5).map((i) => [`n${i}`, read({ shelves })])) });
    expect(thinFields(fieldMapOf(f)!).map((x) => x.key)).toEqual(["t_b_cells", "cancer", "brain"]);
    expect(positioning(f)).toHaveLength(THIN_FINDINGS);
  });
  it("goes when set aside, makes room for the next, and is back once another notice opens", () => {
    const f = world(3, 5);
    const d = positioning(f)[0]!;
    const settle: BriefingFacts["settle"] = { state: "ready", seen: null, asides: [{ id: "a", key: d.key, subject: null, signature: signatureOf(d.items), reason: "in_hand", note: null, by: null, mine: true, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false }] };
    expect(buildBriefing({ ...f, settle }, DEFAULT_BRIEFING)).toMatchObject({ findings: [], settled: [{ what: "Cancer and tumor immunity, many notices and few people" }] });
    expect(buildBriefing({ ...world(3, 6), settle }, DEFAULT_BRIEFING).findings[0]!.back).toMatch(/^Back because the record changed/);
  });
});

describe("a quiet strength", () => {
  it("shows at each threshold, and not one past it", () => {
    expect(kinds(world(QUIET_PEOPLE, QUIET_NOTICES))).toEqual(["quiet"]);
    expect(kinds(world(QUIET_PEOPLE - 1, QUIET_NOTICES))).toEqual([]);
    expect(kinds(world(QUIET_PEOPLE, QUIET_NOTICES + 1))).toEqual([]);
  });
  it("always carries the catalog caveat, reads with care and comes last", () => {
    const f = world(12, 1);
    const d = positioning(f)[0]!;
    expect(d.headline).toBe("Twelve people work on cancer and tumor immunity. One federal notice is open for them.");
    expect(d.why).toEqual(["This may be a gap in the catalog and not in the funding. Prospera holds federal notices only, and foundations and industry pay for much of this field. NIH parent announcements are always open and are not counted here."]);
    const v = buildBriefing(fixtureBriefingFacts({ community: null, watched: null }), DEFAULT_BRIEFING);
    expect(v.findings.at(-1)).toMatchObject({ key: "quiet:all.t_b_cells", overline: "A quiet strength · read with care" });
    expect(v.lead).toContain("One rests on an incomplete record, and says so.");
  });
  it("is not claimed while more than one in twenty notices is unread, and the page says why", () => {
    const quiet = (unread: number) => {
      const f = world(12, 100, {}, { notices: new Map(range(100 - unread).map((i) => [`n${i}`, read({ shelves: i === 1 ? ["cancer"] : ["brain"] })])) });
      return [positioning(f).length, buildBriefing(f, DEFAULT_BRIEFING).lenses.find((l) => l.lens === "positioning")!.count, buildBriefing(f, DEFAULT_BRIEFING).blind.find((b) => b.key === "not-read")?.text];
    };
    expect(quiet(5)).toEqual([1, 1, "open notices have not been read for what they are about, so no field counts them."]);
    expect(quiet(6)).toEqual([0, null, "open notices have not been read for what they are about, so no field counts them. Until more are read, no field here is called quiet."]);
  });
});

describe("the Briefing with a field chosen", () => {
  const f = fixtureBriefingFacts({ community: null, watched: null });
  const v = buildBriefing(f, { ...DEFAULT_BRIEFING, field: "infection" });
  const unasked = v.findings.find((x) => x.lens === "unasked")!;
  it("keeps to its notices, says what it does not narrow, and sets aside no part of a finding for the whole", () => {
    const facts = f.fields as FieldFacts;
    expect(unasked.evidence.kind === "unasked" && unasked.evidence.rows.every((r) => facts.notices.get(r.opportunityId)!.shelves.includes("infection"))).toBe(true);
    expect([unasked.target, v.seen]).toEqual([null, null]);
    expect(v.findings.find((x) => x.lens === "continuity")!.notes.at(-1)).toBe("This finding is about people, so the chosen field does not narrow it.");
    expect(v.findings.every((x) => x.novelty === null)).toBe(true);
    expect(v.filters.fields.find((x) => x.value === "infection")!.href).toContain("field=infection");
  });
});

describe("the picture", () => {
  const f = world(12, 4, { notices: new Map([["n1", notice("n1", { due: "2027-01-10" })], ["n2", notice("n2", { due: "2027-06-01" })], ["n3", notice("n3", { due: null, dueNote: "Rolling, no deadline" })], ["n4", notice("n4", { due: "2029-01-01" })]]), withRecord: new Set(["p1", "p2"]) });
  const marks = noticeMarks(f, new Set(["n2"]));
  const p = pictureOf(only(f), f, marks, runupDays(f));
  const out = p.notices.map((n) => Math.hypot(n.x, n.y));
  it("stands a notice further out the later its date, and one with none on the edge", () => {
    expect(out[0]!).toBeLessThan(out[1]!);
    for (const i of [2, 3]) expect(out[i]).toBeCloseTo(outAt(null), 2);
    expect(p.runup).toBeGreaterThan(outAt(29));
    expect(p.runup).toBeLessThan(outAt(60));
  });
  it("keeps people inside every notice, one mark each, by what is on record", () => {
    expect(Math.max(...p.people.map((x) => Math.hypot(x.x, x.y)))).toBeLessThan(outAt(0));
    expect([p.people.length, new Set(p.people.map((x) => `${x.x},${x.y}`)).size]).toEqual([12, 12]);
    expect(p.people.map((x) => x.mark).slice(0, 3)).toEqual(["message", "none", "no_record"]);
    expect(p.notices.map((n) => n.asked)).toEqual([false, true, false, false]);
  });
});

describe("the mark of a notice", () => {
  const pair = (tier: "strong" | "moderate", state: "new" | "rejected" = "new") => ({ opportunityId: "n1", personId: "p1", tier, state }) as BriefingFacts["pairs"][number];
  const mark = (over: Partial<BriefingFacts>) => noticeMarks(world(1, 1, over), new Set())("n1").fit;
  it("tells nobody in range from not assessed, not known, and a lead only some may see", () => {
    expect(mark({ pairs: [pair("moderate"), pair("strong")] })).toBe("close_fit");
    expect(mark({ pairs: [pair("moderate")] })).toBe("worth_checking");
    expect(mark({})).toBe("nobody");
    expect(mark({ leads: new Set(["n1"]) })).toBe("possible_lead");
    expect(mark({ coverage: { assessments: 0, waiting: new Set(["n1"]) } })).toBe("not_assessed");
    for (const over of [{ cutShort: true }, { coverage: null }, { standingRead: false }, { matching: "unavailable" }] as Array<Partial<BriefingFacts>>) expect(mark(over)).toBe("unknown");
  });
});

describe("bridges", () => {
  const f = world(8, 1, {}, { people: new Map(range(8).map((i) => [`p${i}`, i === 8 ? placed("cancer", "brain") : placed(i < 5 ? "cancer" : "brain")])) });
  const pairs = range(4).flatMap((a) => [5, 6, 7].map((b) => [`p${a}`, `p${b}`] as const));
  const together = (subjects: number, papers: number) => ({ held: new Set<string>(), joins: new Map(pairs.map(([a, b], i) => [joinKey(a, b), { papers: i >= subjects && i < subjects + papers ? 1 : 0, other: null, subjects: i < subjects ? ["Shared"] : [] }] as const)) });
  const count = (subjects: number, papers: number) => bridgesOf(fieldMapOf(f)!, together(subjects, papers), NONE).length;
  const NONE = new Set<string>();
  it("needs enough pairs with shared subjects, and few with papers", () => {
    expect([count(BRIDGE_PAIRS, 1), count(BRIDGE_PAIRS - 1, 0), count(BRIDGE_PAIRS, 2)]).toEqual([1, 0, 0]);
  });
  it("counts no one who works in both", () => {
    const t = { held: new Set<string>(), joins: new Map(range(7).map((i) => [joinKey(`p${i}`, "p8"), { papers: 0, other: null, subjects: ["Shared"] }] as [string, Join])) };
    expect(bridgesOf(fieldMapOf(f)!, t, NONE)).toEqual([]);
  });
  it("counts a pair only for a science they share, and names only that", () => {
    const t = together(BRIDGE_PAIRS, 0);
    const labels = new Set(["ethnicity"]);
    const share = (subjects: string[]) => bridgesOf(fieldMapOf(f)!, { ...t, joins: new Map(Array.from(t.joins).map(([k, j]) => [k, j.subjects.length ? { ...j, subjects } : j])) }, labels);
    expect(share(["Ethnicity"])).toEqual([]);
    expect(share(["Ethnicity", "Shared"])[0]!.pairs.every((p) => p.subjects.join() === "Shared")).toBe(true);
  });
  it("needs enough people in each field", () => {
    const few = (n: number) => { const g = world(12, 1, {}, { people: new Map(range(12).map((i) => [`p${i}`, placed(i <= n ? "cancer" : "brain")])) }); return bridgesOf(fieldMapOf(g)!, { held: new Set<string>(), joins: new Map(range(n).flatMap((a) => range(12 - n).map((b) => [joinKey(`p${a}`, `p${b + n}`), { papers: 0, other: null, subjects: ["Shared"] }] as [string, Join]))) }, NONE).length; };
    expect([few(BRIDGE_PEOPLE - 1), few(BRIDGE_PEOPLE)]).toEqual([0, 1]);
  });
  it("names the pairs", () => {
    const [b] = buildField(fixtureBriefingFacts({ community: null, show: "bridges", watched: null }), { lens: "bridges", field: null }).bridges;
    expect(b!.why).toMatch(/pairs of people share subjects and have no paper together/);
    expect(b!.pairs.length).toBeGreaterThan(0);
  });
});

describe("the Field", () => {
  const view = (show: InsightsCase | null, lens: (typeof FIELD_LENSES)[number] | null = null, field: string | null = null) => buildField(fixtureBriefingFacts({ community: null, show, watched: null }), { lens, field });
  it("counts what the Briefing counts", () => {
    const f = fixtureBriefingFacts({ community: null, watched: null });
    for (const x of buildBriefing(f, { ...DEFAULT_BRIEFING, lens: "positioning" }).findings) {
      const e = x.evidence as Extract<Finding["evidence"], { kind: "field" }>;
      const tile = buildField(f, { lens: null, field: null }).tiles.find((t) => t.key === e.detail.key)!;
      expect([tile.people, tile.open]).toEqual([e.detail.people.length, e.detail.notices.length]);
    }
  });
  it("speaks of one notice as one", () => {
    expect([1, 2].map((n) => buildField(world(2, n), { lens: null, field: null }).tiles[0]!.says)).toEqual(["2 people and 1 open notice. Nobody has been asked or shortlisted for it.", "2 people and 2 open notices. Nobody has been asked or shortlisted for any of them."]);
  });
  it("has every mark of a picture as a row", () => {
    const { detail } = view(null, null, "infection").chosen!;
    expect([detail.people.length, detail.notices.length]).toEqual([detail.picture.people.length, detail.picture.notices.length]);
    expect(detail.notices.map((n) => n.fit)).toEqual(detail.picture.notices.map((n) => n.fit));
  });
  it("says what could not be read and draws nothing from it", () => {
    for (const [show, line] of [["no-fields", UNREAD.fields], ["no-people", UNREAD.directory], ["no-catalog", UNREAD.catalog]] as const) {
      const v = view(show);
      expect([v.unread.includes(line), v.tiles, v.lead, v.lenses]).toEqual([true, [], null, []]);
    }
    expect(view("few-read", "quiet").note).toMatch(/^Too many open notices/);
    expect(view("few-read").lenses.map((l) => l.count)[2]).toBeNull();
    expect(view("no-standing").tiles.every((t) => t.asked === null && t.unasked === null)).toBe(true);
  });
  it("shows a possible lead only to a viewer who turned them on", () => {
    const has = (show: InsightsCase | null) => view(show).key.notices.some((k) => k.mark === "possible_lead");
    expect([has(null), has("leads")]).toEqual([false, true]);
  });
});

describe("words", () => {
  /** The left column of spec section 8. */
  const NEVER = [/overlook/i, /neglect/i, /ignor/i, /\bnot pursued\b/i, /\bmissed\b/i, /not interested/i, /unresponsive/i, /poor fit/i, /\bno fit\b/i, /nobody could apply/i, /unfunded/i, /no funding/i, /funding gap/i, /underfunded/i, /funding has/i, /nothing in motion/i, /(?<!usually )\btakes? \d+ working/i, /\bscores?\b/i, /\brank/i, /\btop\b/i, /\bbest\b/i, /percent|%/i, /\b(he|she|him|her|his|hers)\b/i];
  it("never uses a word from the list, in any case, scope or lens", () => {
    const said = new Set<string>([...Object.values(FIT_MARK_WORD), ...Object.values(REACH_MARK_WORD)]);
    for (const show of [null, ...(Object.keys(INSIGHTS_CASES) as InsightsCase[])])
      for (const slug of [null, "immunox"]) {
        const facts = fixtureBriefingFacts({ community: slug, show, watched: null });
        for (const lens of [null, ...FIELD_LENSES])
          for (const field of [null, "infection", "t_b_cells", "genes_cells", "mesh:C11"]) {
            const v = buildField(facts, { lens, field });
            const d = v.chosen?.detail;
            for (const s of [v.headline, v.count, v.lead, v.note, v.key.says, ...v.unread, ...v.apart, ...v.lenses.map((l) => l.word), ...v.tiles.flatMap((t) => [t.name, t.says, t.note]), ...v.bridges.flatMap((b) => [b.headline, b.why, b.more]), v.chosen?.line, v.chosen?.note, ...(d ? [d.defined, ...d.left, ...d.people.map((p) => p.why), ...d.notices.map((n) => n.date)] : []), ...v.blind.map((b) => b.text)]) if (s) said.add(s);
          }
      }
    expect(said.size).toBeGreaterThan(80);
    // The two sentences that name a score say that nothing here is one.
    for (const s of [FIELD_ORDER, ORDER_NOTE]) said.delete(s);
    expect(Array.from(said).flatMap((s) => NEVER.filter((bad) => bad.test(s)).map((bad) => `${bad}: ${s}`))).toEqual([]);
    // Several hundred pages are built here. Beside the whole suite that can pass the usual five seconds.
  }, 20_000);
});
