/**
 * A pair's papers, fitted into the panel that is open for the pair. The
 * panels are real ones, built from the invented network by the same rules
 * the screens use; the papers are invented here.
 */
import { describe, expect, it } from "vitest";
import type { MapScope } from "@/lib/orbit/connections/model";
import { buildPack, hydrate } from "@/lib/orbit/connections/pack";
import { EMPTY_PAIR, type PairEvidence, type PairPaper } from "@/lib/orbit/connections/pair";
import { PAIR_FIRST, PAIR_READING, PAIR_UNREAD, pubmedHref, withPairEvidence, type ScreenBlock, type ScreenSection } from "@/lib/orbit/connections/pair-blocks";
import { panelOf } from "@/lib/orbit/connections/panel";
import { initialState } from "@/lib/orbit/connections/view";
import { pairWords } from "@/lib/orbit/connections/words";
import { fixtureNetInput } from "@/lib/orbit/fixtures/connections";

const net = hydrate(buildPack(fixtureNetInput(), { generation: null, resultsDate: "2026-12-18" }));
const scope: MapScope = { communities: [], chosen: null, ownOnly: false, hrefs: net.people.map(() => null) };
const idOf = (name: string) => net.people.find((p) => p.name === name)!.id;

/** The panel of one person's own map, with the pair they make with `other` open. */
const pairPanel = (ego: string, other: string) => panelOf("ego", net, scope, { ...initialState("ego", net, scope, idOf(ego)), np: idOf(other) });
/** The same pair opened from the map of everyone. */
const webPanel = (first: string, second: string) => panelOf("web", net, scope, { ...initialState("web", net, scope), pid: idOf(first), np: idOf(second) });

const paper = (n: number, year: number | null = 2020 + (n % 6), title: string | null = `Invented paper ${n}`, who: PairPaper["who"] = null): PairPaper => ({ pmid: String(90000900 + n), year, title, who });
const ready = (over: Partial<PairEvidence>) => ({ state: "ready" as const, evidence: { ...EMPTY_PAIR, ...over } });

const blocks = (sections: ScreenSection[]): ScreenBlock[] => sections.flatMap((s) => s.blocks.flatMap((b): ScreenBlock[] => (b.type === "fold" ? [b, ...b.blocks] : [b])));
const find = <T extends ScreenBlock["type"]>(sections: ScreenSection[], type: T, key: string) => blocks(sections).find((b): b is Extract<ScreenBlock, { type: T }> => b.type === type && b.key === key);
const said = (sections: ScreenSection[], key: string) => find(sections, "text", key)?.text ?? null;
const headings = (sections: ScreenSection[]) => blocks(sections).flatMap((b) => (b.type === "heading" && b.level === 3 ? [b.parts.map((p) => p.text).join("")] : []));

describe("before a pair is opened", () => {
  it("leaves the panel as it is", () => {
    const panel = panelOf("ego", net, scope, initialState("ego", net, scope, idOf("Maya Chen")));
    expect(panel.pair).toBeNull();
    expect(withPairEvidence(panel, null)).toBe(panel.sections);
    expect(blocks(panel.sections).some((b) => b.type === "slot")).toBe(false);
  });
});

describe("while a pair's papers are on their way", () => {
  const panel = pairPanel("Maya Chen", "Sana Ellis");

  it("has the panel leave a place for each list", () => {
    expect(panel.pair).toMatchObject({ first: { name: "Maya Chen" }, second: { name: "Sana Ellis" }, co: 14 });
    expect(blocks(panel.sections).filter((b) => b.type === "slot").length).toBeGreaterThan(0);
  });

  it("says once that they are being read, where the first list will be, and shows everything the map already knows", () => {
    const sections = withPairEvidence(panel, { state: "loading" });
    expect(blocks(sections).some((b) => b.type === "slot")).toBe(false);
    const status = blocks(sections).filter((b) => b.type === "text" && b.status);
    expect(status).toHaveLength(1);
    expect(status[0]).toMatchObject({ key: "pair-reading", text: PAIR_READING });
    // The tags and the sentence under the names are the map's own, and are there at once.
    expect(find(sections, "pills", "pair-tags")!.items).toEqual(find(panel.sections, "pills", "pair-tags")!.items);
    expect(said(sections, "pair-why")).toBe(said(panel.sections, "pair-why"));
    // Nothing is left behind where a list would have been.
    expect(sections.every((s) => s.blocks.length > 0)).toBe(true);
    // Until an answer arrives, the screen treats the pair as being read.
    expect(withPairEvidence(panel, null)).toEqual(sections);
  });

  it("says so where they could not be read, and still shows what the map knows", () => {
    const sections = withPairEvidence(panel, { state: "failed" });
    const status = blocks(sections).filter((b) => b.type === "text" && b.status);
    expect(status).toHaveLength(1);
    expect(status[0]).toMatchObject({ key: "pair-unread", text: PAIR_UNREAD });
    expect(said(sections, "pair-why")).toBe(said(panel.sections, "pair-why"));
    expect(blocks(sections).some((b) => b.type === "slot")).toBe(false);
  });
});

describe("a pair with papers together", () => {
  const panel = pairPanel("Maya Chen", "Sana Ellis");
  const together = [paper(1, 2026), paper(2, 2025, "  "), paper(3, 2025), paper(4, 2024), paper(5, 2023), paper(6, 2022), paper(7, null, null)];

  it("lists the newest five, each a link to PubMed, and folds the rest under the list", () => {
    const sections = withPairEvidence(panel, ready({ together }));
    expect(headings(sections)).toContain(pairWords.together);
    const first = find(sections, "records", "pair-papers")!;
    expect(first.items).toHaveLength(PAIR_FIRST);
    expect(first.items[0]).toMatchObject({ by: "2026", text: "Invented paper 1", href: "https://pubmed.ncbi.nlm.nih.gov/90000901/" });
    const fold = find(sections, "fold", "pair-papers-rest")!;
    expect(fold.title).toBe("Show 2 more papers");
    expect(find(sections, "records", "pair-papers-more")!.items.map((r) => [r.by, r.text])).toEqual([["2022", "Invented paper 6"], ["n/a", "Title not given"]]);
    expect(blocks(sections).some((b) => b.type === "slot")).toBe(false);
  });

  it("has no fold where five or fewer are all there is, and counts one paper as one", () => {
    expect(find(withPairEvidence(panel, ready({ together: together.slice(0, 5) })), "fold", "pair-papers-rest")).toBeUndefined();
    expect(find(withPairEvidence(panel, ready({ together: together.slice(0, 6) })), "fold", "pair-papers-rest")!.title).toBe("Show 1 more paper");
  });

  it("adds what both publish on to the sentence under the names", () => {
    const before = said(panel.sections, "pair-why")!;
    expect(panel.pair!.whyMore).toBe("both");
    expect(said(withPairEvidence(panel, ready({ together, subjects: ["Immune tolerance", "Autoimmunity", "T cell memory", "Antigen presentation"] })), "pair-why")).toBe(`${before} Both publish on Immune tolerance, Autoimmunity and T cell memory.`);
    // Nothing found in both: the sentence stays as the map wrote it.
    expect(said(withPairEvidence(panel, ready({ together })), "pair-why")).toBe(before);
  });

  it("keeps papers in common through a study group apart, says why, and adds a tag beside the others", () => {
    const group = [paper(11, 2024, "An invented consortium paper", "both"), paper(12, 2021, "Another invented consortium paper", "second")];
    const sections = withPairEvidence(panel, ready({ together, group }));
    const tags = find(sections, "pills", "pair-tags")!.items;
    const had = find(panel.sections, "pills", "pair-tags")!.items;
    expect(tags).toHaveLength(had.length + 1);
    expect(tags[panel.pair!.groupTagAt]).toBe("2 more through a group");
    expect(tags.filter((t) => t !== "2 more through a group")).toEqual(had);
    expect(headings(sections)).toContain(pairWords.group);
    expect(said(sections, "pair-group-why")).toBe(pairWords.groupWhy(2, 14));
    expect(said(sections, "pair-group-why")).toContain("not counted as papers together");
    expect(find(sections, "fold", "pair-group-fold")!.title).toBe("Show all 2 papers");
    expect(find(sections, "records", "pair-group")!.items.map((r) => r.by)).toEqual(["Both in the group · 2024", "Ellis in the group · 2021"]);
  });

  it("lists what only one of them publishes on, side by side under each one's short name", () => {
    const sections = withPairEvidence(panel, ready({ together, onlyFirst: ["Immune checkpoints"], onlySecond: [] }));
    expect(headings(sections)).toContain(pairWords.onlyOne);
    // Inside a pair each is called by their last name, as on Atlas's page.
    expect(find(sections, "sides", "pair-only")!.sides).toEqual([{ label: "Chen", items: ["Immune checkpoints"] }, { label: "Ellis", items: [] }]);
    // Nothing on either side: no heading is left behind.
    expect(headings(withPairEvidence(panel, ready({ together })))).not.toContain(pairWords.onlyOne);
  });

  it("leaves no heading behind for a list with nothing in it", () => {
    const sections = withPairEvidence(panel, ready({}));
    expect(headings(sections)).not.toContain(pairWords.together);
    expect(headings(sections)).not.toContain(pairWords.group);
    expect(headings(sections)).not.toContain(pairWords.onShared);
    expect(sections.every((s) => s.blocks.length > 0)).toBe(true);
    expect(blocks(sections).some((b) => b.type === "slot")).toBe(false);
  });
});

describe("a pair Atlas lists under shared subjects", () => {
  const panel = pairPanel("Maya Chen", "Omar Bell");

  it("already says so, and gains each one's papers on those subjects", () => {
    expect(panel.pair).toMatchObject({ co: 0, listed: true, whyMore: null });
    const before = said(panel.sections, "pair-why")!;
    expect(before).toContain("Type 1 diabetes");
    const sections = withPairEvidence(panel, ready({ onShared: [paper(21, 2025, "Maya's invented example", "first"), paper(22, 2023, "Omar's invented example", "second")], subjects: ["Type 1 diabetes"], listed: [["Type 1 diabetes", 6, 9]] }));
    // The sentence and the tags are the map's: nothing is said twice.
    expect(said(sections, "pair-why")).toBe(before);
    expect(find(sections, "pills", "pair-tags")!.items).toEqual(find(panel.sections, "pills", "pair-tags")!.items);
    expect(headings(sections)).toContain(pairWords.onShared);
    expect(find(sections, "records", "pair-subjects")!.items.map((r) => [r.by, r.text])).toEqual([["Chen · 2025", "Maya's invented example"], ["Bell · 2023", "Omar's invented example"]]);
  });
});

describe("a pair joined only by an NIH project or a trial", () => {
  const panel = pairPanel("Omar Bell", "Tomas Okoro");

  it("is the one case where the map cannot say whether Atlas lists the two under shared subjects", () => {
    expect(panel.pair).toMatchObject({ co: 0, listed: null, whyMore: null });
  });

  it("says it once their papers are read: the tag, and the sentence in place of the map's", () => {
    const listed: PairEvidence["listed"] = [["Tissue maps", 3, 7], ["Risk prediction", 9, 3]];
    const sections = withPairEvidence(panel, ready({ listed, subjects: ["Tissue maps", "Risk prediction"] }));
    expect(find(sections, "pills", "pair-tags")!.items[panel.pair!.groupTagAt]).toBe("2 shared subjects");
    expect(said(sections, "pair-why")).toBe(pairWords.listed(listed, "Bell", "Okoro"));
    expect(said(sections, "pair-why")).toContain("Tissue maps (3 and 7)");
  });

  it("puts the shared-subjects tag before the study-group tag", () => {
    const sections = withPairEvidence(panel, ready({ listed: [["Tissue maps", 3, 7]], group: [paper(31, 2022, "An invented consortium paper", "first")] }));
    const at = panel.pair!.groupTagAt;
    expect(find(sections, "pills", "pair-tags")!.items.slice(at, at + 2)).toEqual(["1 shared subjects", "1 through a group"]);
  });

  it("says what their papers have in common where Atlas does not list them", () => {
    const before = said(panel.sections, "pair-why")!;
    expect(said(withPairEvidence(panel, ready({ subjects: ["Tissue maps"] })), "pair-why")).toBe(`${before} ${pairWords.touch(["Tissue maps"])}`);
    expect(said(withPairEvidence(panel, ready({})), "pair-why")).toBe(`${before} Their accepted papers share little subject matter.`);
    // And nothing either way until the papers have been read.
    expect(said(withPairEvidence(panel, { state: "loading" }), "pair-why")).toBe(before);
  });
});

describe("two people nothing joins", () => {
  const panel = pairPanel("Maya Chen", "Greta Corwin");

  it("says what their papers have in common, if anything", () => {
    expect(panel.pair).toMatchObject({ co: 0, listed: false, whyMore: "touch" });
    const before = said(panel.sections, "pair-why")!;
    expect(said(withPairEvidence(panel, ready({ subjects: ["Type 1 diabetes"] })), "pair-why")).toBe(`${before} ${pairWords.touch(["Type 1 diabetes"])}`);
    // A subject Atlas happens to list for them elsewhere changes nothing here: the map already knows they are not listed.
    expect(find(withPairEvidence(panel, ready({ listed: [["Type 1 diabetes", 1, 1]] })), "pills", "pair-tags")!.items).toEqual(find(panel.sections, "pills", "pair-tags")!.items);
  });
});

describe("a pair opened from the map of everyone", () => {
  it("is fitted the same way", () => {
    const panel = webPanel("Eli Navarro", "Lena Brandt");
    expect(panel.pair).toMatchObject({ first: { name: "Eli Navarro" }, second: { name: "Lena Brandt" } });
    expect(panel.pair!.co).toBeGreaterThan(10);
    const sections = withPairEvidence(panel, ready({ together: [paper(41), paper(42)] }));
    expect(find(sections, "records", "pair-papers")!.items).toHaveLength(2);
    expect(blocks(sections).some((b) => b.type === "slot")).toBe(false);
  });
});

describe("two people with one last name", () => {
  it("are called by their whole names, so the lists say who is who", () => {
    const panel = pairPanel("Maya Chen", "Mira Chen");
    expect(panel.pair).toMatchObject({ first: { short: "Maya Chen" }, second: { short: "Mira Chen" } });
    const sections = withPairEvidence(panel, ready({ onlyFirst: ["a"], onlySecond: ["b"] }));
    expect(find(sections, "sides", "pair-only")!.sides.map((side) => side.label)).toEqual(["Maya Chen", "Mira Chen"]);
  });
});

describe("the small pieces", () => {
  it("links a paper to PubMed by its id", () => {
    expect(pubmedHref("90000901")).toBe("https://pubmed.ncbi.nlm.nih.gov/90000901/");
    expect(pubmedHref("12 34")).toBe("https://pubmed.ncbi.nlm.nih.gov/12%2034/");
  });

  it("gives every block of a filled panel a key of its own within its section", () => {
    const panel = pairPanel("Maya Chen", "Sana Ellis");
    const sections = withPairEvidence(panel, ready({ together: Array.from({ length: 8 }, (_, n) => paper(n)), group: [paper(51, 2020, "x", "both")], onlyFirst: ["a"], onlySecond: ["b"], subjects: ["c"] }));
    for (const section of sections) expect(new Set(section.blocks.map((b) => b.key)).size).toBe(section.blocks.length);
    for (const b of blocks(sections)) if (b.type === "records") expect(new Set(b.items.map((r) => r.key)).size).toBe(b.items.length);
  });
});
