/**
 * The invented network the Connections maps draw in fixtures mode: that it
 * is invented, that it is the same every time, and that it still holds one
 * of each thing the maps have to show. If a change to Atlas's rules or to
 * the network takes one of them away, this says so before a screen has to.
 */
import { describe, expect, it } from "vitest";
import { buildPack, hydrate } from "@/lib/orbit/connections/pack";
import { pairEvidence } from "@/lib/orbit/connections/pair";
import { FIXTURE_NET_YEAR, fixtureAtlasId, fixtureNetCommunities, fixtureNetInput, fixturePairRows } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_COMMUNITIES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";

const input = fixtureNetInput();
const pack = buildPack(input, { generation: null, resultsDate: "2026-12-18" });
const net = hydrate(pack);
const named = (name: string) => input.people.find((p) => p.name === name)!;
const placeOf = (name: string) => pack.people.findIndex((p) => p[1] === name);
const tieOf = (a: string, b: string) => pack.ties.find((t) => (t[0] === placeOf(a) && t[1] === placeOf(b)) || (t[0] === placeOf(b) && t[1] === placeOf(a)));

describe("the invented network", () => {
  it("is invented: ids, papers, awards and trials that no register holds", () => {
    expect(input.people).toHaveLength(36);
    expect(input.resultsYear).toBe(FIXTURE_NET_YEAR);
    for (const p of input.people) {
      expect(p.id).toMatch(/^fixture-atlas-\d{2}$/);
      // PubMed's ids are far below ninety million, and every id here is above it. The award and trial numbers are marked the same way, and say "Invented" in their titles.
      for (const paper of p.papers) expect(paper.pmid).toMatch(/^90000\d{3}$/);
      for (const award of p.awards) for (const core of award.cores) expect(core).toMatch(/^[A-Z]\d\d[A-Z]{2}99\d{4}$/);
      for (const trial of p.trials) expect(trial.nct).toMatch(/^NCT099\d{5}$/);
      for (const award of p.awards) expect(award.title).toMatch(/^Invented /);
      for (const trial of p.trials) expect(trial.title).toMatch(/^Invented /);
    }
    expect(new Set(input.people.map((p) => p.name)).size).toBe(36);
    expect(new Set(input.people.map((p) => p.id)).size).toBe(36);
  });

  it("is the same every time it is built", () => {
    expect(fixtureNetInput()).toEqual(input);
    expect(fixtureNetInput().people).toBe(input.people);
    expect(JSON.stringify(buildPack(fixtureNetInput(), { generation: null, resultsDate: "2026-12-18" }))).toBe(JSON.stringify(pack));
  });

  it("puts the invented directory's five people with a research record on it, and not the one Atlas does not hold", () => {
    const withPage = input.people.filter((p) => p.investigatorId).map((p) => p.name).sort();
    expect(withPage).toEqual(["Eli Navarro", "Inés Duarte", "Maya Chen", "Omar Bell", "Sana Ellis"]);
    for (const p of FIXTURE_PEOPLE) {
      // On the map exactly when the invented Atlas holds a record for them.
      expect(fixtureAtlasId(p.id) != null).toBe(fixtureResearch(p.id) != null);
      if (fixtureAtlasId(p.id)) expect(named(p.name).investigatorId).toBe(p.id);
    }
    expect(fixtureAtlasId(FIXTURE_PEOPLE.find((p) => p.key === "theo")!.id)).toBeNull();
    expect(fixtureAtlasId("someone-else")).toBeNull();
  });

  it("puts everyone in one of the invented communities, and some in both", () => {
    const where = fixtureNetCommunities();
    const slugs = FIXTURE_COMMUNITIES.map((c) => c.slug);
    expect(where.size).toBe(36);
    for (const [id, list] of Array.from(where)) {
      expect(input.people.some((p) => p.id === id)).toBe(true);
      expect(list.length).toBeGreaterThan(0);
      for (const slug of list) expect(slugs).toContain(slug);
    }
    for (const slug of slugs) expect(Array.from(where.values()).filter((list) => list.includes(slug)).length).toBeGreaterThan(10);
    expect(Array.from(where.values()).filter((list) => list.length === 2).length).toBeGreaterThan(2);
  });
});

describe("what the maps have to show, one of each", () => {
  it("falls into several collaboration groups, each large enough to draw and each with a title", () => {
    const sizes = pack.groups.G.map((g) => g[0].length);
    expect(sizes.length).toBeGreaterThanOrEqual(4);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(3);
    for (let g = 0; g < sizes.length; g++) expect(net.title(g)).toMatch(/\S/);
  });

  it("has connections of each kind: papers together, an NIH project with no joint paper, and a trial with no joint paper", () => {
    const kinds = [0, 1, 2].map((kind) => pack.ties.filter((t) => t[2] === kind).length);
    expect(kinds[0]).toBeGreaterThan(40);
    expect(kinds[1]).toBeGreaterThanOrEqual(1);
    expect(kinds[2]).toBeGreaterThanOrEqual(1);
    expect(tieOf("Omar Bell", "Tomas Okoro")![2]).toBe(1);
    expect(tieOf("Sana Ellis", "Inés Duarte")![2]).toBe(2);
    // A centre grant is listed for context and joins nobody.
    expect(pack.context.length).toBeGreaterThan(0);
    // A person who leads a part of an award is not joined by it to the person who leads the whole: these two are joined by their papers.
    expect(tieOf("Eli Navarro", "Lena Brandt")![2]).toBe(0);
  });

  it("has collaborations that began recently, and long ones", () => {
    const fresh = pack.ties.filter((t) => t[12] === 1);
    expect(fresh.length).toBeGreaterThanOrEqual(3);
    expect(tieOf("Mira Chen", "Henrik Marchetti")![12]).toBe(1);
    expect(tieOf("Maya Chen", "Sana Ellis")![12]).toBe(0);
    // Eleven papers written as a pair, and three more with a third author.
    expect(tieOf("Maya Chen", "Sana Ellis")![3]).toBe(14);
  });

  it("has pairs who share subjects and no paper, and none of them is also a connection", () => {
    expect(pack.shared.length).toBeGreaterThanOrEqual(8);
    for (const [a, b] of pack.shared) expect(pack.ties.some((t) => (t[0] === a && t[1] === b) || (t[0] === b && t[1] === a))).toBe(false);
  });

  it("has people with no connection at all, one of whom Atlas knows nothing about", () => {
    const joined = new Set(pack.ties.flatMap((t) => [t[0], t[1]]));
    const alone = pack.people.filter((_, i) => !joined.has(i)).map((p) => p[1]).sort();
    expect(alone).toEqual(["Emeka Brightwater", "Greta Corwin", "Nils Delacroix"]);
    expect(pack.groups.loose.filter(Boolean)).toHaveLength(3);
    expect(named("Nils Delacroix").subjects).toEqual([]);
    // The other two still share subjects with someone, so they are not without a reason to be looked at.
    const inShared = new Set(pack.shared.flatMap((s) => [s[0], s[1]]));
    expect(inShared.has(placeOf("Emeka Brightwater"))).toBe(true);
    expect(inShared.has(placeOf("Greta Corwin"))).toBe(true);
  });

  it("has people who share a last name, so short names are told apart the way Atlas tells them", () => {
    const short = (name: string) => net.people[placeOf(name)]!.short;
    // The same initial too: only the whole name tells them apart.
    expect([short("Maya Chen"), short("Mira Chen")]).toEqual(["Maya Chen", "Mira Chen"]);
    expect([short("Omar Bell"), short("Ravi Bell")]).toEqual(["O. Bell", "R. Bell"]);
    expect(short("Sana Ellis")).toBe("Ellis");
  });
});

describe("the papers behind an invented pair", () => {
  const maya = named("Maya Chen");
  const sana = named("Sana Ellis");

  it("are the papers both are on, with each one's own row", () => {
    const rows = fixturePairRows(maya.id, sana.id)!;
    const joint = maya.papers.filter((p) => p.with.includes(sana.id));
    expect(rows.shared.map((s) => s.pmid).sort()).toEqual(joint.map((p) => p.pmid).sort());
    expect(rows.shared.every((s) => !s.through_group)).toBe(true);
    for (const pmid of joint.map((p) => p.pmid)) expect(rows.papers.filter((p) => p.pmid === pmid).map((p) => p.person_id).sort()).toEqual([maya.id, sana.id].sort());
    const evidence = pairEvidence(rows, maya.id, sana.id);
    expect(evidence.together).toHaveLength(joint.length);
    // Newest first.
    const years = evidence.together.map((p) => p.year ?? 0);
    expect(years).toEqual([...years].sort((a, b) => b - a));
    expect(evidence.group).toEqual([]);
  });

  it("reads the same from either side, with what each one brings swapped", () => {
    const one = pairEvidence(fixturePairRows(maya.id, sana.id)!, maya.id, sana.id);
    const other = pairEvidence(fixturePairRows(sana.id, maya.id)!, sana.id, maya.id);
    expect(other.together.map((p) => p.pmid)).toEqual(one.together.map((p) => p.pmid));
    expect(other.onlyFirst).toEqual(one.onlySecond);
    expect(other.onlySecond).toEqual(one.onlyFirst);
  });

  it("gives example papers on the subjects two people share where they have no paper together", () => {
    const omar = named("Omar Bell");
    const rows = fixturePairRows(maya.id, omar.id)!;
    expect(rows.shared).toEqual([]);
    expect(rows.connection.suggested).toBe(true);
    expect(rows.connection.suggested_subjects.map((s) => s.subject)).toEqual(["Type 1 diabetes", "Immune tolerance"]);
    const evidence = pairEvidence(rows, maya.id, omar.id);
    expect(evidence.together).toEqual([]);
    expect(evidence.onShared.map((p) => p.who)).toEqual(["first", "first", "second", "second"]);
    // Seen from Omar, the counts beside each subject are his first.
    const back = fixturePairRows(omar.id, maya.id)!;
    expect(back.connection.suggested_subjects).toEqual(rows.connection.suggested_subjects.map((s) => ({ subject: s.subject, a_papers: s.b_papers, b_papers: s.a_papers })));
  });

  it("is nothing for someone who is not on the network", () => {
    expect(fixturePairRows(maya.id, "fixture-atlas-99")).toBeNull();
    expect(fixturePairRows("someone:else", maya.id)).toBeNull();
  });
});
