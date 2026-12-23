import { describe, expect, it } from "vitest";
import {
  buildRing,
  chooseThemes,
  hash01,
  isGeneralHeading,
  miniRing,
  OTHER_TOPICS,
  RING_MIN_PAPERS,
  ringAngle,
  ringLabel,
  ringOmissions,
  ringRadius,
  ringWords,
  sectorLine,
  seeded,
  themeHeadings,
  yearShare,
  type RingSource,
} from "./ring";

/** Invented papers. Headings are subject words, with some starred as major. */
const paper = (pmid: number, year: number | null, majors: string[], over: Partial<RingSource> = {}): RingSource => ({
  pmid: String(pmid),
  year,
  position: "middle",
  headings: [...majors.map((name) => ({ name, major: true })), { name: "Humans", major: false }],
  verified: true,
  ...over,
});

/** Twelve papers on two themes, and two on neither. */
const record = (): RingSource[] => [
  paper(101, 2015, ["Islets of Langerhans"], { position: "first" }),
  paper(102, 2016, ["Islets of Langerhans", "Autoimmunity"]),
  paper(103, 2017, ["Islets of Langerhans"]),
  paper(104, 2018, ["Islets of Langerhans"], { position: "last" }),
  paper(105, 2019, ["Islets of Langerhans"]),
  paper(106, 2019, ["Islets of Langerhans"]),
  paper(107, 2020, ["Autoimmunity"]),
  paper(108, 2021, ["Autoimmunity"], { position: "corresponding" }),
  paper(109, 2022, ["Autoimmunity"]),
  paper(110, 2023, ["Autoimmunity"]),
  paper(111, 2024, ["Spleen"]),
  paper(112, 2024, ["Thymus Gland"]),
];

const shuffled = <T,>(rows: readonly T[]): T[] => [...rows].reverse().map((r, i, all) => all[(i * 5) % all.length]!);

describe("general headings", () => {
  it("leaves out people, animals and methods in general", () => {
    for (const name of ["Humans", "Male", "Middle Aged", "Animals", "Mice", "Mice, Inbred C57BL", "Rats, Sprague-Dawley", "Disease Models, Animal", "Models, Biological", "Cohort Studies", "Risk Factors", "Cells, Cultured", " humans ", ""]) {
      expect(isGeneralHeading(name), name).toBe(true);
    }
  });

  it("keeps a heading that names a subject", () => {
    for (const name of ["Autoimmunity", "Islets of Langerhans", "Diabetes Mellitus, Type 1", "T-Lymphocytes, Regulatory", "Flow Cytometry", "Micelles"]) {
      expect(isGeneralHeading(name), name).toBe(false);
    }
  });

  it("takes only major headings, each once, in a fixed order", () => {
    expect(themeHeadings([{ name: "Spleen", major: true }, { name: "Autoimmunity", major: true }, { name: "Spleen", major: true }, { name: "Liver", major: false }, { name: "Mice", major: true }])).toEqual(["Autoimmunity", "Spleen"]);
  });
});

describe("choosing themes", () => {
  it("picks the headings that together hold the most papers, and gives each paper to one", () => {
    const papers = record().map((p) => ({ majors: themeHeadings(p.headings) }));
    const { themes, themeOf } = chooseThemes(papers);
    expect(themes).toEqual(["Islets of Langerhans", "Autoimmunity"]);
    // Paper 102 carries both. It goes to the first chosen.
    expect(themeOf.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(themeOf.slice(6, 10)).toEqual([1, 1, 1, 1]);
    // A heading on a single paper is not a theme.
    expect(themeOf.slice(10)).toEqual([null, null]);
  });

  it("stops at four", () => {
    const papers = ["A", "B", "C", "D", "E"].flatMap((name) => [{ majors: [name] }, { majors: [name] }, { majors: [name] }]);
    expect(chooseThemes(papers).themes).toEqual(["A", "B", "C", "D"]);
  });

  it("counts a paper once: the second theme is the one that adds the most, not the one on the most papers", () => {
    const papers = [
      ...Array.from({ length: 6 }, () => ({ majors: ["A", "B"] })),
      ...Array.from({ length: 2 }, () => ({ majors: ["A"] })),
      { majors: ["B"] },
      ...Array.from({ length: 3 }, () => ({ majors: ["C"] })),
    ];
    // B is on seven papers, but six are already held by A. C adds three.
    expect(chooseThemes(papers).themes).toEqual(["A", "C"]);
  });

  it("breaks a tie the same way whatever order the papers arrive in", () => {
    const papers = [{ majors: ["Zeta"] }, { majors: ["Zeta"] }, { majors: ["Alpha"] }, { majors: ["Alpha"] }];
    expect(chooseThemes(papers).themes).toEqual(["Alpha", "Zeta"]);
    expect(chooseThemes([...papers].reverse()).themes).toEqual(["Alpha", "Zeta"]);
  });
});

describe("the ring", () => {
  it("is the same ring every time, whatever order the rows arrive in", () => {
    const a = buildRing(record(), "person-1");
    const b = buildRing(shuffled(record()), "person-1");
    expect(b).toEqual(a);
    expect(buildRing(record(), "person-1")).toEqual(a);
  });

  it("places every indexed paper once: themes first, then other topics", () => {
    const ring = buildRing(record(), "person-1");
    expect(ring.drawable).toBe(true);
    expect(ring.sectors.map((s) => [s.name, s.papers, s.led, s.tone])).toEqual([
      ["Islets of Langerhans", 6, 2, 0],
      ["Autoimmunity", 4, 1, 1],
      [OTHER_TOPICS, 2, 0, 4],
    ]);
    expect(ring.sectors[2]!.other).toBe(true);
    expect(ring.dashes).toHaveLength(12);
    expect(new Set(ring.dashes.map((d) => d.pmid)).size).toBe(12);
    expect([ring.firstYear, ring.lastYear]).toEqual([2015, 2024]);
  });

  it("puts the oldest year at the center and the newest at the edge", () => {
    const ring = buildRing(record(), "person-1");
    const oldest = ring.dashes.find((d) => d.year === 2015)!;
    const newest = ring.dashes.find((d) => d.year === 2024)!;
    expect(oldest.radius).toBeCloseTo(ringRadius(0));
    expect(newest.radius).toBeCloseTo(1);
    expect(yearShare(2020, 2020, 2020)).toBe(1);
  });

  it("keeps every dash inside its own part of the circle", () => {
    const ring = buildRing(record(), "person-1");
    const n = ring.sectors.length;
    for (const d of ring.dashes) {
      const f = yearShare(d.year, ring.firstYear!, ring.lastYear!);
      expect(d.angle - d.half).toBeGreaterThanOrEqual(ringAngle(d.sector, n, f, 0) - 1e-9);
      expect(d.angle + d.half).toBeLessThanOrEqual(ringAngle(d.sector, n, f, 1) + 1e-9);
    }
  });

  it("never lets one dash hide another in the same year", () => {
    const busy = Array.from({ length: 14 }, (_, i) => paper(200 + i, 2020, ["Autoimmunity"]));
    const ring = buildRing(busy, "person-2");
    const row = ring.dashes.filter((d) => d.year === 2020).sort((a, b) => a.angle - b.angle);
    expect(row).toHaveLength(14);
    for (let i = 1; i < row.length; i++) expect(row[i]!.angle - row[i]!.half).toBeGreaterThan(row[i - 1]!.angle + row[i - 1]!.half);
  });

  it("marks a paper the person led", () => {
    const ring = buildRing(record(), "person-1");
    expect(ring.dashes.filter((d) => d.led).map((d) => d.pmid)).toEqual(["101", "104", "108"]);
  });

  it("does not move the papers already there when one is added in another year", () => {
    const before = buildRing(record(), "person-1");
    const after = buildRing([...record(), paper(113, 2021, ["Islets of Langerhans"])], "person-1");
    // The new paper sits in a year of its own, and its year lies inside the span already drawn.
    expect(after.dashes.filter((d) => d.pmid !== "113")).toEqual(before.dashes);
    expect(after.dashes.find((d) => d.pmid === "113")).toMatchObject({ sector: 0, year: 2021 });
  });

  it("never draws a publication that is not verified", () => {
    const rows = [...record(), paper(900, 2022, ["Islets of Langerhans"], { verified: false }), paper(901, 2023, ["Autoimmunity"], { verified: false })];
    const ring = buildRing(rows, "person-1");
    expect(ring).toEqual(buildRing(record(), "person-1"));
    expect(ring.dashes.some((d) => d.pmid === "900" || d.pmid === "901")).toBe(false);
    expect(ring.counts.verified).toBe(12);
  });

  it("does not let unverified papers make up the eight", () => {
    const rows = [...record().slice(0, 5), ...Array.from({ length: 10 }, (_, i) => paper(950 + i, 2020, ["Autoimmunity"], { verified: false }))];
    expect(buildRing(rows, "person-1").drawable).toBe(false);
  });

  it("counts a paper once when it is on file twice", () => {
    const ring = buildRing([...record(), ...record()], "person-1");
    expect(ring.counts.verified).toBe(12);
    expect(ring.dashes).toHaveLength(12);
  });

  it("leaves out papers PubMed has not indexed, and says how many", () => {
    const rows = [...record(), paper(120, 2025, [], { headings: [] }), paper(121, 2025, [], { headings: [] }), paper(122, null, ["Autoimmunity"])];
    const ring = buildRing(rows, "person-1");
    expect(ring.counts).toMatchObject({ verified: 15, indexed: 12, unindexed: 2, undated: 1, firstYear: 2015, lastYear: 2025 });
    expect(ring.dashes).toHaveLength(12);
    expect(ringOmissions(ring)).toEqual(["2 more verified papers are not indexed by PubMed yet, and are not drawn.", "1 paper with no date on file is not drawn."]);
    expect(ringOmissions(buildRing(record(), "person-1"))).toEqual([]);
  });

  it("puts everything under other topics when no heading repeats", () => {
    const rows = Array.from({ length: 9 }, (_, i) => paper(300 + i, 2015 + i, [`Subject ${i}`]));
    const ring = buildRing(rows, "person-3");
    expect(ring.sectors.map((s) => s.name)).toEqual([OTHER_TOPICS]);
    expect(ring.dashes).toHaveLength(9);
    expect(miniRing(ring)).toBeNull();
  });

  it("has no other topics when the themes hold every paper", () => {
    const rows = Array.from({ length: 8 }, (_, i) => paper(400 + i, 2018 + (i % 4), [i % 2 ? "Autoimmunity" : "Spleen"]));
    expect(buildRing(rows, "person-4").sectors.map((s) => s.name)).toEqual(["Autoimmunity", "Spleen"]);
  });
});

describe("too few papers", () => {
  it("draws no ring under eight indexed papers, and says the counts and years in words", () => {
    const ring = buildRing(record().slice(0, RING_MIN_PAPERS - 1), "person-1");
    expect(ring.drawable).toBe(false);
    expect(ring.sectors).toEqual([]);
    expect(ring.dashes).toEqual([]);
    expect(ringWords(ring, "Theo")).toEqual(["7 verified papers are on file for Theo, from 2015 to 2020.", "The ring is drawn once 8 papers are indexed."]);
    expect(ringLabel("Theo Shah", ring)).toBe("");
  });

  it("draws one at eight", () => {
    expect(buildRing(record().slice(0, RING_MIN_PAPERS), "person-1").drawable).toBe(true);
  });

  it("says so when there is nothing verified at all", () => {
    const ring = buildRing([paper(1, 2020, ["Autoimmunity"], { verified: false })], "person-1");
    expect(ring.counts.verified).toBe(0);
    expect(ringWords(ring, "Eli")).toEqual(["No verified papers are on file for Eli.", "The ring is drawn from verified papers only, so there is nothing to draw."]);
  });

  it("says how many are indexed when some are not", () => {
    const rows = [paper(1, 2024, ["Autoimmunity"]), paper(2, 2024, [], { headings: [] }), paper(3, 2024, [], { headings: [] })];
    expect(ringWords(buildRing(rows, "p"), "Sana")).toEqual(["3 verified papers are on file for Sana, in 2024.", "1 of them has PubMed subject headings so far.", "The ring is drawn once 8 papers are indexed."]);
    expect(ringWords(buildRing([paper(2, 2024, [], { headings: [] })], "p"), "Sana")).toEqual(["1 verified paper is on file for Sana, in 2024.", "None of them has PubMed subject headings yet.", "The ring is drawn once 8 papers are indexed."]);
  });
});

describe("the words beside the ring", () => {
  it("says the picture in one sentence", () => {
    expect(ringLabel("Maya Chen", buildRing(record(), "person-1"))).toBe("Maya Chen’s research from 2015 to 2024: Islets of Langerhans, 6 papers; Autoimmunity, 4 papers; Other topics, 2 papers.");
  });

  it("gives each part's papers, years and how many the person led", () => {
    const ring = buildRing(record(), "person-1");
    expect(ring.sectors.map(sectorLine)).toEqual([
      "6 papers, 2015 to 2019, 2 as first, last or corresponding author",
      "4 papers, 2020 to 2023, 1 as first, last or corresponding author",
      "2 papers, 2024, none as first, last or corresponding author",
    ]);
  });
});

describe("the small version", () => {
  it("draws one arc for each named theme, from the same numbers", () => {
    const mini = miniRing(buildRing(record(), "person-1"))!;
    expect(mini.arcs.map((a) => a.tone)).toEqual([0, 1]);
    expect(mini.arcs.every((a) => /^M[\d. -]+A[\d. ]+ 0 [01] 1 [\d. -]+$/.test(a.d))).toBe(true);
    expect(miniRing(buildRing(record(), "person-1"))).toEqual(mini);
  });

  it("makes the arc of a smaller theme shorter", () => {
    const sweep = (d: string): number => {
      const [, x1, y1, x2, y2] = /^M([\d.-]+) ([\d.-]+)A[\d.]+ [\d.]+ 0 [01] 1 ([\d.-]+) ([\d.-]+)$/.exec(d)!.map(Number);
      return Math.hypot(x2! - x1!, y2! - y1!);
    };
    const mini = miniRing({ sectors: [{ name: "A", other: false, tone: 0, papers: 30, led: 0, firstYear: 2010, lastYear: 2020 }, { name: "B", other: false, tone: 1, papers: 10, led: 0, firstYear: 2010, lastYear: 2020 }, { name: "C", other: false, tone: 2, papers: 30, led: 0, firstYear: 2010, lastYear: 2020 }] })!;
    expect(sweep(mini.arcs[1]!.d)).toBeLessThan(sweep(mini.arcs[0]!.d));
    expect(sweep(mini.arcs[2]!.d)).toBeCloseTo(sweep(mini.arcs[0]!.d), 0);
  });
});

describe("repeatable numbers", () => {
  it("gives the same number for the same string, and the same stream for the same seed", () => {
    expect(hash01("a|2020")).toBe(hash01("a|2020"));
    expect(hash01("a|2020")).not.toBe(hash01("a|2021"));
    expect(hash01("a|2020")).toBeGreaterThanOrEqual(0);
    expect(hash01("a|2020")).toBeLessThan(1);
    // Ids that differ in their last digit land far apart, so neighbouring papers and years do not line up.
    const near = Array.from({ length: 10 }, (_, i) => hash01(`dash:3123456${i}`)).sort((a, b) => a - b);
    expect(near[9]! - near[0]!).toBeGreaterThan(0.4);
    const one = seeded(7);
    const two = seeded(7);
    expect([one(), one(), one()]).toEqual([two(), two(), two()]);
  });
});
