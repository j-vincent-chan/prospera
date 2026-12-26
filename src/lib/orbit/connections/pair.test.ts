/**
 * The papers behind one pair. Every person, paper and subject here is
 * invented.
 */
import { describe, expect, it } from "vitest";
import { EMPTY_PAIR, pairEvidence, type PairRows } from "@/lib/orbit/connections/pair";

const MAYA = "fixture:A-001";
const ELI = "fixture:A-002";

type Paper = PairRows["papers"][number];
const paper = (person_id: string, pmid: string, year: number | null, title: string | null, extra: Partial<Paper> = {}): Paper => ({ person_id, pmid, year, title, author_role: "middle", is_correction_notice: false, retracted: false, ...extra });

const connection = (over: Partial<NonNullable<PairRows["connection"]>> = {}): NonNullable<PairRows["connection"]> => ({
  person_id_a: MAYA,
  person_id_b: ELI,
  shared_subjects: [],
  a_brings: [],
  b_brings: [],
  a_methods: [],
  b_methods: [],
  a_example_pmids: [],
  b_example_pmids: [],
  suggested: false,
  suggested_subjects: [],
  suggested_a_pmids: [],
  suggested_b_pmids: [],
  ...over,
});

describe("the papers two people share", () => {
  const rows: PairRows = {
    connection: connection({ shared_subjects: ["Islet repair", "Immune tolerance", "Mouse models", "Cell survival"], a_example_pmids: ["90000001"], b_example_pmids: ["90000001"] }),
    shared: [
      { pmid: "90000003", through_group: false },
      { pmid: "90000001", through_group: false },
      { pmid: "90000002", through_group: false },
      { pmid: "90000009", through_group: false },
      { pmid: "90000008", through_group: false },
      { pmid: "90000007", through_group: true },
    ],
    papers: [
      paper(MAYA, "90000001", 2019, "An invented paper on islets"),
      paper(MAYA, "90000002", 2024, "  "),
      paper(MAYA, "90000003", null, "An invented paper with no year"),
      paper(MAYA, "90000009", 2021, "An invented paper since retracted", { retracted: true }),
      paper(MAYA, "90000008", 2022, "Correction: an invented paper", { is_correction_notice: true }),
      paper(MAYA, "90000007", 2022, "An invented consortium paper", { author_role: "consortium" }),
      paper(ELI, "90000001", 2019, "An invented paper on islets"),
      paper(ELI, "90000007", 2022, "An invented consortium paper", { author_role: "last" }),
    ],
  };
  const e = pairEvidence(rows, MAYA, ELI);

  it("lists the papers that name both as authors, newest first, with papers of no year last", () => {
    expect(e.together.map((p) => [p.pmid, p.year, p.who])).toEqual([["90000002", 2024, null], ["90000001", 2019, null], ["90000003", null, null]]);
  });

  it("never lists a retracted paper or a correction notice, and leaves a blank title empty for the screen to word", () => {
    expect(e.together.some((p) => p.pmid === "90000009" || p.pmid === "90000008")).toBe(false);
    expect(e.together[0]!.title).toBeNull();
    expect(e.together[1]!.title).toBe("An invented paper on islets");
  });

  it("keeps a paper shared through a study group apart, and says who is the group member", () => {
    expect(e.group.map((p) => [p.pmid, p.who])).toEqual([["90000007", "first"]]);
  });

  it("hands over the subjects both publish on, and no example papers for a pair that has papers together", () => {
    expect(e.subjects).toEqual(["Islet repair", "Immune tolerance", "Mouse models", "Cell survival"]);
    expect(e.onShared).toEqual([]);
  });
});

describe("a pair with no paper together", () => {
  const papers = [paper(MAYA, "90000011", 2023, "Maya's invented example"), paper(ELI, "90000012", 2022, "Eli's invented example"), paper(ELI, "90000013", 2020, "Eli's other invented example")];

  it("gives each one's example papers on the subjects Atlas lists them under, in Atlas's order", () => {
    const e = pairEvidence({ connection: connection({ suggested: true, suggested_subjects: [{ subject: "Islet repair", a_papers: 4, b_papers: 6 }], suggested_a_pmids: ["90000011"], suggested_b_pmids: ["90000013", "90000012"], shared_subjects: ["Islet repair"], a_example_pmids: ["90000099"] }), shared: [], papers }, MAYA, ELI);
    expect(e.together).toEqual([]);
    expect(e.onShared.map((p) => [p.who, p.pmid])).toEqual([["first", "90000011"], ["second", "90000013"], ["second", "90000012"]]);
  });

  it("falls back to Atlas's looser examples where the two are not listed under shared subjects but their subjects meet", () => {
    const e = pairEvidence({ connection: connection({ shared_subjects: ["Cell survival"], a_example_pmids: ["90000011"], b_example_pmids: ["90000012", "90000404"] }), shared: [], papers }, MAYA, ELI);
    expect(e.onShared.map((p) => [p.who, p.pmid])).toEqual([["first", "90000011"], ["second", "90000012"]]);
    expect(e.subjects).toEqual(["Cell survival"]);
  });

  it("swaps every a/b field when the pair is seen from Atlas's second person", () => {
    const stored = connection({ a_brings: ["Regulatory T cells"], b_brings: ["Islet isolation", "Hormone secretion"], a_methods: ["Flow cytometry"], b_methods: ["Live imaging"], shared_subjects: ["Cell survival"], a_example_pmids: ["90000011"], b_example_pmids: ["90000012"] });
    const fromEli = pairEvidence({ connection: stored, shared: [], papers }, ELI, MAYA);
    expect(fromEli.onlyFirst).toEqual(["Islet isolation", "Hormone secretion", "Live imaging"]);
    expect(fromEli.onlySecond).toEqual(["Regulatory T cells", "Flow cytometry"]);
    expect(fromEli.onShared.map((p) => [p.who, p.pmid])).toEqual([["first", "90000012"], ["second", "90000011"]]);
  });

  it("says which subjects Atlas lists the two under, with each one's papers on it, the first person's first", () => {
    const stored = connection({ suggested: true, suggested_subjects: [{ subject: "Islet repair", a_papers: 4, b_papers: 6 }, { subject: "Cell survival", a_papers: 3, b_papers: null }] });
    expect(pairEvidence({ connection: stored, shared: [], papers }, MAYA, ELI).listed).toEqual([["Islet repair", 4, 6], ["Cell survival", 3, 0]]);
    expect(pairEvidence({ connection: stored, shared: [], papers }, ELI, MAYA).listed).toEqual([["Islet repair", 6, 4], ["Cell survival", 0, 3]]);
    // Not marked by Atlas: nothing is listed, whatever subjects the row carries.
    expect(pairEvidence({ connection: connection({ suggested: false, suggested_subjects: [{ subject: "Islet repair", a_papers: 4, b_papers: 6 }] }), shared: [], papers }, MAYA, ELI).listed).toEqual([]);
  });

  it("keeps five subjects at most for each of the two", () => {
    const e = pairEvidence({ connection: connection({ a_brings: ["a", "b", "c", "d"], a_methods: ["e", "f", "g"] }), shared: [], papers: [] }, MAYA, ELI);
    expect(e.onlyFirst).toEqual(["a", "b", "c", "d", "e"]);
    expect(e.onlySecond).toEqual([]);
  });

  it("is empty where Atlas has no row for the two", () => {
    expect(pairEvidence({ connection: null, shared: [], papers: [] }, MAYA, ELI)).toEqual(EMPTY_PAIR);
  });

  it("names both as group members when both are, and the second when only they are", () => {
    const e = pairEvidence(
      {
        connection: null,
        shared: [{ pmid: "90000021", through_group: true }, { pmid: "90000022", through_group: true }],
        papers: [paper(MAYA, "90000021", 2020, "One", { author_role: "consortium" }), paper(ELI, "90000021", 2020, "One", { author_role: "consortium" }), paper(MAYA, "90000022", 2021, "Two", { author_role: "first" }), paper(ELI, "90000022", 2021, "Two", { author_role: "consortium" })],
      },
      MAYA,
      ELI,
    );
    expect(e.group.map((p) => [p.pmid, p.who])).toEqual([["90000022", "second"], ["90000021", "both"]]);
  });
});
