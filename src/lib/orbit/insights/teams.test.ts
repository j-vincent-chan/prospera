import { describe, expect, it } from "vitest";
import { fixtureNetInput } from "@/lib/orbit/fixtures/connections";
import { hydrate, buildPack } from "@/lib/orbit/connections/pack";
import { joinKey, joinOf, togetherOf, type Join, type Together } from "@/lib/orbit/connections/together";
import { buildBriefing, buildTeams, DEFAULT_BRIEFING, type BriefingFacts, type BriefingPair, type Draft, type Evidence } from "@/lib/orbit/insights/briefing";
import { LINE_PEOPLE, PAIR_FINDINGS, ROWS_SHOWN, TEAM_FINDINGS, TEAM_MIN } from "@/lib/orbit/insights/rules";
import { signatureOf, type SetAside } from "@/lib/orbit/insights/settle";
import { isTeamAward, isTeamCode, lineOf, papersWhy, subjectsWhy } from "@/lib/orbit/insights/teams";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-21";
const PERIOD = { funder: null, months: 6 as const };
const notice = (id: string, over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id, title: `Notice ${id}`, funder: "NIH", ics: [], number: null, code: "P01", mechanism: null, bucket: "open", due: "2027-03-01", dueNote: null, ceiling: null, loi: null, early: false, trial: "unknown", ...over });
const names = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Person ${i + 1}` }));
const inRange = (opportunityId: string, people: readonly number[], over: Partial<BriefingPair> = {}): BriefingPair[] => people.map((n) => ({ opportunityId, personId: `p${n}`, tier: "moderate", state: "new", ...over }));
const join = (over: Partial<Join>): Join => ({ papers: 0, other: null, subjects: [], ...over });
/** `held` is how many of p1..pn Atlas holds. */
const atlas = (held: number, joins: Record<string, Partial<Join>> = {}): Together => ({ held: new Set(names(held).map((p) => p.id)), joins: new Map(Object.entries(joins).map(([k, j]) => [joinKey(...(k.split("-") as [string, string])), join(j)])) });
function world(notices: CatalogNotice[], pairs: BriefingPair[], over: Partial<BriefingFacts> = {}): BriefingFacts {
  return {
    today: TODAY, calendar: "ucsf", community: null, people: names(9).map((p) => ({ ...p, role: null, open: 0 })), communities: [], matching: "ready", pairs, cutShort: false, standingRead: true, motion: new Map(), watching: null,
    notices: new Map(notices.map((n) => [n.id, n])), internal: new Map(), messages: null, stands: new Map(), coverage: null, withRecord: null, watched: null, atlasAsOf: null, awards: new Map(), together: atlas(9), fields: "off", leads: null, settle: { state: "ready", asides: [], seen: null }, classic: true, ...over,
  };
}
const keys = (f: BriefingFacts, request: { funder: string | null; months: 3 | 6 | 12 } = PERIOD) => buildTeams(f, request).drafts.map((d) => d.key);
const team = (e: Evidence) => e as Extract<Evidence, { kind: "team" }>;

describe("a team award", () => {
  it("is a type in the P or U family, in either shape", () => {
    expect(["P01", "P50", "U01", "u54", "UG3", "UM1", "UG3/UH3", "R61/U01"].filter((c) => !isTeamCode(c))).toEqual([]);
    expect(["R01", "K23", "T32", "RM1", "PA-26-001", "PAR", "UNKNOWN", "", null].filter(isTeamCode)).toEqual([]);
  });
  it("needs enough people in range", () => {
    expect([isTeamAward("P01", TEAM_MIN), isTeamAward("P01", TEAM_MIN - 1), isTeamAward("R01", 9)]).toEqual([true, false, false]);
  });
});

describe("one set of facts with Connections", () => {
  const pack = buildPack(fixtureNetInput(), { generation: null, resultsDate: null });
  it("says of every pair what the map draws, and nothing where it draws nothing", () => {
    const t = togetherOf(pack, ([id]) => id);
    const net = hydrate(pack);
    const drawn = new Map([...net.E.list, ...net.P.list].map((x) => [joinKey(net.people[x.a]!.id, net.people[x.b]!.id), x]));
    let seen = 0;
    net.people.forEach((a, i) => net.people.slice(i + 1).forEach((b) => {
      const tie = drawn.get(joinKey(a.id, b.id));
      expect(joinOf(t, a.id, b.id)).toEqual(tie ? { papers: tie.co, other: tie.kind === "award" ? "NIH project" : tie.kind === "trial" ? "trial" : null, subjects: (tie.shared ?? []).map((s) => s[0]) } : null);
      seen += tie ? 1 : 0;
    }));
    expect(seen).toBe(pack.ties.length + pack.shared.length);
    expect(new Set(Array.from(t.joins.values(), (j) => (j.papers ? "papers" : (j.other ?? "subjects"))))).toEqual(new Set(["papers", "NIH project", "trial", "subjects"]));
  });
  it("holds only people Prospera has an id for", () => {
    const t = togetherOf(pack);
    expect(t.held.size).toBe(pack.people.filter((p) => p[2]).length);
    for (const key of Array.from(t.joins.keys())) for (const id of key.split("|")) expect(t.held.has(id)).toBe(true);
  });
});

describe("what is on record between several people", () => {
  it("says one pair, several, or none", () => {
    expect(papersWhy(names(4), atlas(4, { "p1-p2": { papers: 6 }, "p2-p3": { papers: 1 } }))).toEqual(["Two pairs among them have papers together, the most being six.", "Person 4 has no paper with any of the other three."]);
    expect(papersWhy(names(3), atlas(3, { "p1-p2": { papers: 1 } }))).toEqual(["Two of them have one paper together.", "Person 3 has no paper with either of the other two."]);
    expect(papersWhy(names(3), atlas(3))).toEqual(["No paper in Atlas names any two of them."]);
  });
  it("never says no paper of someone Atlas does not hold", () => {
    expect(papersWhy(names(4), atlas(3, { "p1-p2": { papers: 6 } }))).toEqual(["Two of them have six papers together.", "Person 3 has no paper with anyone else here that Atlas holds.", "Person 4 is not in Atlas, so papers with them are not known."]);
    expect(papersWhy(names(3), atlas(1))).toEqual(["Person 2 and Person 3 are not in Atlas, so papers with them are not known."]);
    expect(lineOf(names(3), atlas(1)).says).toEqual(["Person 2 and Person 3 are not in Atlas, so papers with them are not known."]);
    expect(lineOf(names(3), atlas(2)).says[0]).toBe("Nothing on record joins the two Atlas holds.");
  });
  it("names up to three subjects", () => {
    expect(subjectsWhy(join({ subjects: ["A"] }))).toBe("They share one subject and no paper: A.");
    expect(subjectsWhy(join({ subjects: ["A", "B", "C", "D"] }))).toBe("They share four subjects and no paper, among them A, B and C.");
  });
});

describe("the line of people", () => {
  it("puts people something joins side by side, and draws each join once", () => {
    const line = lineOf(names(4), atlas(4, { "p1-p4": { papers: 6 }, "p2-p4": { subjects: ["A", "B"] } }));
    const at = (id: string) => line.order.findIndex((p) => p.id === id);
    expect([Math.abs(at("p1") - at("p4")), Math.abs(at("p2") - at("p4"))]).toEqual([1, 1]);
    expect(line.links.map((l) => [l.kind, l.label])).toEqual([["papers", "6 papers"], ["subjects", "2 subjects"]]);
    expect(line.says).toContain("Nothing on record joins Person 3 to the others.");
  });
  it("does not say nothing joins two people who share a project or a trial", () => {
    const line = lineOf(names(3), atlas(3, { "p1-p2": { other: "NIH project" }, "p2-p3": { other: "trial" } }));
    expect(line.links.map((l) => [l.kind, l.label])).toEqual([["other", "NIH project"], ["other", "trial"]]);
    expect(line.says).toEqual(["Person 1 and Person 2 share an NIH project and no paper.", "Person 2 and Person 3 share a clinical trial and no paper."]);
  });
  it("draws up to the limit, and says so above it", () => {
    const t = atlas(9, { "p8-p9": { papers: 2 } });
    expect(lineOf(names(LINE_PEOPLE), t).note).toBeNull();
    const line = lineOf(names(LINE_PEOPLE + 3), t);
    expect(line.order).toHaveLength(LINE_PEOPLE);
    expect(line.order.map((p) => p.id)).toEqual(expect.arrayContaining(["p8", "p9"]));
    expect(line.note).toBe("The line shows six of the nine, and what joins those six.");
  });
});

describe("several people, one team award", () => {
  const three = [1, 2, 3];
  it("needs a team type, three people, and nobody asked or shortlisted", () => {
    expect(keys(world([notice("a")], inRange("a", three)))).toEqual(["team:a"]);
    expect(keys(world([notice("a")], inRange("a", [1, 2])))).toEqual([]);
    expect(keys(world([notice("a", { code: "R01" })], inRange("a", three)))).toEqual([]);
    for (const state of ["asked", "shortlisted", "developing"] as const) expect(keys(world([notice("a")], [...inRange("a", three), ...inRange("a", [4], { state })]))).toEqual([]);
    expect(keys(world([notice("a")], inRange("a", three), { motion: new Map([["a", { stage: "none", standing: "", queued: true }]]) }))).toEqual([]);
  });
  it("keeps to the period, the funder and the scope", () => {
    const f = world([notice("a", { due: "2027-07-01" })], inRange("a", three));
    expect([keys(f), keys(f, { funder: null, months: 12 }), keys(f, { funder: "Other", months: 12 })]).toEqual([[], ["team:a"], []]);
    expect(keys(world([notice("a")], inRange("a", three), { people: names(2).map((p) => ({ ...p, role: null, open: 0 })) }))).toEqual([]);
  });
  it("lists the nearest start still ahead first, up to the limit, before any whose start has passed", () => {
    const dues = { a: "2027-04-15", b: "2027-03-01", c: "2027-05-15", late: "2027-01-08" };
    const f = (ids: string[]) => world(ids.map((id) => notice(id, { due: dues[id as keyof typeof dues] })), ids.flatMap((id) => inRange(id, three)));
    expect(keys(f(["a", "b", "c", "late"]))).toEqual(["team:b", "team:a"]);
    expect(keys(f(["a", "b", "c", "late"]))).toHaveLength(TEAM_FINDINGS);
    expect(keys(f(["late"]))).toEqual(["team:late"]);
  });
  it("counts the days to its start, and what is left once that has passed", () => {
    const draft = (due: string) => buildTeams(world([notice("a", { due })], inRange("a", three)), PERIOD).drafts[0]!;
    expect(draft("2027-03-01")).toMatchObject({ figure: { label: "Working days to start" }, because: { reason: expect.stringMatching(/^because a team award usually takes 30 working days to bring together\. That puts the start at /) } });
    expect(draft("2027-01-08")).toMatchObject({ figure: { label: "Working days left" }, because: { reason: expect.stringContaining("what is left is short of that") } });
  });
  it("says how many are not listed", () => {
    const e = team(buildTeams(world([notice("a")], inRange("a", [1, 2, 3, 4, 5, 6, 7, 8, 9])), PERIOD).drafts[0]!.evidence);
    expect([e.rows.length, e.more]).toEqual([ROWS_SHOWN, "One more is on the notice’s page."]);
  });
  it("says where they sit only when it is known of all of them", () => {
    const c = (slug: string, ...n: number[]) => ({ slug, label: slug.toUpperCase(), members: new Set(n.map((i) => `p${i}`)), since: null });
    const why = (communities: BriefingFacts["communities"]) => buildTeams(world([notice("a")], inRange("a", three), { communities }), PERIOD).drafts[0]!.why[0];
    expect(why([c("x", 1, 2), c("y", 3)])).toBe("They sit in two communities.");
    expect(why([c("x", 1, 2, 3), c("y", 3)])).toBe("All are in X.");
    const none = "No paper in Atlas names any two of them.";
    expect([why([c("x", 1), c("y", 3)]), why([c("x", 1, 2), { ...c("y", 3), members: null }])]).toEqual([none, none]);
  });
  it("still shows without Atlas, draws no line, and says why", () => {
    for (const [together, says] of [["off", /does not read Atlas/], [null, /could not be read/]] as const) {
      const [d] = buildTeams(world([notice("a")], inRange("a", three), { together }), PERIOD).drafts;
      expect(team(d!.evidence)).toMatchObject({ line: null, unread: expect.stringMatching(says) });
      expect([d!.why, d!.notes, JSON.stringify(d!.grades)]).toEqual([[], [], expect.not.stringMatching(/papers together/i)]);
    }
  });
});

describe("two people, one notice", () => {
  const share = (n: number): Partial<Join> => ({ subjects: ["A", "B", "C", "D"].slice(0, n) });
  const small = (id: string, over: Partial<CatalogNotice> = {}) => notice(id, { code: "R01", ...over });
  const pairs = (f: BriefingFacts) => keys(f).filter((k) => k.startsWith("pair:"));
  it("needs shared subjects, no paper, and neither asked", () => {
    const f = (join: Partial<Join>, p = inRange("a", [1, 2])) => pairs(world([small("a")], p, { together: atlas(9, { "p1-p2": join }) }));
    expect(f(share(2))).toEqual(["pair:p1.p2"]);
    for (const j of [{}, { papers: 1 }, { other: "trial" as const }]) expect(f(j)).toEqual([]);
    expect(f(share(2), [...inRange("a", [1]), ...inRange("a", [2], { state: "asked" })])).toEqual([]);
    // Someone else asked about it does not change what is so of these two.
    expect(f(share(2), [...inRange("a", [1, 2]), ...inRange("a", [3], { state: "asked" })])).toEqual(["pair:p1.p2"]);
  });
  it("puts the most shared subjects first, up to the limit", () => {
    const f = world([small("a")], inRange("a", [1, 2, 3]), { together: atlas(9, { "p1-p2": share(1), "p1-p3": share(3), "p2-p3": share(2) }) });
    expect(pairs(f)).toEqual(["pair:p1.p3", "pair:p2.p3"]);
    expect(pairs(f)).toHaveLength(PAIR_FINDINGS);
  });
  it("is one finding for two people, on the nearest notice, however many they are both in range for", () => {
    const f = world([small("a", { due: "2027-05-15" }), small("b")], [...inRange("a", [1, 2]), ...inRange("b", [1, 2])], { together: atlas(9, { "p1-p2": share(2) }) });
    const { drafts } = buildTeams(f, PERIOD);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ notice: { title: "Notice b" }, why: ["They share two subjects and no paper: A and B.", "They are both in range for one more notice in this period."], also: { href: "/orbit/people/p1?tab=connections" } });
  });
  it("is not said again of two people a team finding already draws", () => {
    expect(keys(world([notice("a")], inRange("a", [1, 2, 3]), { together: atlas(9, { "p1-p2": share(2) }) }))).toEqual(["team:a"]);
  });
  it("is absent without Atlas", () => {
    for (const together of ["off", null] as const) expect(pairs(world([small("a")], inRange("a", [1, 2]), { together }))).toEqual([]);
  });
});

describe("setting aside", () => {
  const aside = (key: string, signature: string): SetAside => ({ id: key, key, subject: null, signature, reason: "in_hand", note: null, by: null, mine: true, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false });
  const settled = (f: BriefingFacts, asides: SetAside[]): BriefingFacts => ({ ...f, settle: { state: "ready", asides, seen: null } });
  const ids = ["a", "b", "c"];
  const f = world(ids.map((id, i) => notice(id, { due: `2027-0${i + 3}-15` })), ids.flatMap((id) => inRange(id, [1, 2, 3])));
  const of = (d: Draft) => aside(d.key, d.signature);
  const build = (x: BriefingFacts) => buildBriefing(x, { ...DEFAULT_BRIEFING, lens: "teams" });

  it("becomes a line that names the notice, and gives its place to the next", () => {
    const v = build(settled(f, [of(buildTeams(f, PERIOD).drafts[0]!)]));
    expect([v.findings.map((x) => x.key), v.settled.map((s) => s.what)]).toEqual([["team:b", "team:c"], ["A team, Notice a"]]);
  });
  it("comes back when someone joins it or its date moves, and not when someone leaves", () => {
    const held = [of(buildTeams(f, PERIOD).drafts[0]!)];
    const more = { ...f, pairs: [...f.pairs, ...inRange("a", [4])] };
    expect(build(settled(more, held)).findings[0]).toMatchObject({ key: "team:a", back: expect.stringMatching(/^Back because the record changed/) });
    const four = settled(f, [aside("team:a", buildTeams(more, PERIOD).drafts[0]!.signature)]);
    expect(build(four).findings.map((x) => x.key)).not.toContain("team:a");
  });
  it("leaves out a notice the team is not pursuing, and keeps the way back", () => {
    const v = build(settled(f, [aside("notice:a", signatureOf([{ id: "a", day: "2027-03-15" }]))]));
    expect([v.findings.map((x) => x.key), v.loose.map((l) => [l.what, l.text.slice(0, 12)])]).toEqual([["team:b", "team:c"], [["Notice a", "Not pursuing"]]]);
  });
});
