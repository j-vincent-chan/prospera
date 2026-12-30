import { describe, expect, it } from "vitest";
import type { AtlasPaper, AtlasPaperTheme, AtlasTheme } from "@/lib/atlas-share/contract";
import { FIELDS, type Field } from "@/lib/orbit/insights/field-list";
import { checkFields, fieldsOfHeading, fieldsOfPerson, fieldsOfTheme, headingIndex, labelsOf, shelfNames, shelvesOfHeading, tallyFields, type PersonFields } from "@/lib/orbit/insights/fields";

/** Headings and their places, from the public MeSH tree. */
const HEADINGS = [
  { name: "Diabetes Mellitus, Type 1", tree_numbers: ["C18.452.394.750.124", "C19.246.267", "C20.111.327"] },
  { name: "Diabetes Mellitus, Type 2", tree_numbers: ["C18.452.394.750.149", "C19.246.300"] },
  { name: "Insulin-Secreting Cells", tree_numbers: ["A03.734.414.131", "A06.300.414.087", "A11.382.625.092"] },
  { name: "Lupus Erythematosus, Systemic", tree_numbers: ["C17.300.480", "C20.111.590"] },
  { name: "Liver Neoplasms", tree_numbers: ["C04.588.274.623", "C06.301.623", "C06.552.697"] },
  { name: "Hepatitis C", tree_numbers: ["C01.221.250.750", "C01.925.440.440", "C06.552.380.705.440"] },
  { name: "T-Lymphocytes", tree_numbers: ["A11.118.637.555.567.569", "A15.382.490.555.567.569"] },
  { name: "T-Lymphocytes, Regulatory", tree_numbers: ["A11.118.637.555.567.569.500.700"] },
  { name: "Zebrafish", tree_numbers: ["B01.050.150.900.493.200.244.828"] },
  { name: "Cilia", tree_numbers: ["A11.284.180.165"] },
  { name: "Endoplasmic Reticulum", tree_numbers: ["A11.284.430.214.190.875.248"] },
  { name: "Asthma", tree_numbers: ["C08.127.108", "C20.543.480.680.095"] },
  { name: "Dementia", tree_numbers: ["C10.228.140.380", "F03.615.400"] },
  { name: "HIV Infections", tree_numbers: ["C01.221.250.875", "C01.925.782.815.616.400", "C20.673.480"] },
  { name: "Liver Transplantation", tree_numbers: ["E02.095.147.725.490", "E04.936.450.490", "E04.936.580.490"] },
  { name: "Depression", tree_numbers: ["F01.145.126.350", "F01.470.282"] },
  { name: "Killer Cells, Natural", tree_numbers: ["A11.118.637.555.567.537", "A15.382.490.555.567.537"] },
  { name: "Neutrophils", tree_numbers: ["A11.118.637.415.583", "A11.627.340.583", "A15.382.490.315.583"] },
  { name: "Smoking", tree_numbers: ["F01.145.805"] },
  { name: "Medicaid", tree_numbers: ["N03.219.521.346.506.564.655", "N03.706.615.693"] },
  { name: "Immunity", tree_numbers: ["G12.450"] },
  { name: "Qualitative Research", tree_numbers: ["H01.770.644.241.850"] },
];
const INDEX = headingIndex(HEADINGS);
const TODAY = "2026-12-21";

const theme = (name: string, subjects: string[], i = 0, more: Partial<AtlasTheme> = {}): AtlasTheme =>
  ({ person_id: "p", case_id: "c", community: "one", is_primary: true, theme_index: i, name, is_other: false, subjects, methods: [], paper_count: null, summary: null, key_pmids: [], field: null, color: null, ...more });

/** A person with `years` of papers in each theme. */
function person(themes: AtlasTheme[], years: number[][], paper: Partial<AtlasPaper> = {}) {
  const papers: AtlasPaper[] = [];
  const paperThemes: AtlasPaperTheme[] = [];
  years.forEach((ys, i) =>
    ys.forEach((year, k) => {
      const pmid = `fixture-${i}-${k}`;
      papers.push({ person_id: "p", pmid, year, is_correction_notice: false, retracted: false, ...paper } as AtlasPaper);
      paperThemes.push({ person_id: "p", case_id: "c", community: "one", is_primary: true, pmid, theme_index: i, theme_subjects: [] });
    }),
  );
  return { id: "p", themes, papers, paperThemes };
}

describe("the list", () => {
  it("names each field once, and shares a branch between two fields at most", () => {
    const list: readonly Field[] = FIELDS;
    const holders = (tree: string) => list.filter((f) => f.branches.some(([t]) => t === tree)).length;
    expect(new Set(list.map((f) => f.key)).size).toBe(list.length);
    expect(new Set(list.map((f) => f.name)).size).toBe(list.length);
    for (const f of list) {
      expect(new Set(f.branches.map(([t]) => t)).size, f.name).toBe(f.branches.length);
      for (const [tree] of f.branches) expect(holders(tree), tree).toBeLessThanOrEqual(2);
    }
  });

  it("notices a branch that has moved or been renamed", () => {
    const rows = (FIELDS as readonly Field[]).flatMap((f) => f.branches.map(([tree, name]) => ({ name, tree_numbers: [tree] })));
    expect(checkFields(rows)).toEqual([]);
    expect(checkFields(rows.filter((r) => r.tree_numbers[0] !== "C04"))).toEqual([{ field: "Cancer and tumor immunity", tree: "C04", heading: "Neoplasms", now: null }]);
    expect(checkFields(rows.map((r) => (r.tree_numbers[0] === "C04" ? { ...r, name: "Tumors" } : r)))[0]?.now).toBe("Tumors");
  });
});

describe("a heading", () => {
  const of = (name: string) => fieldsOfHeading(INDEX.get(name.toLowerCase()) ?? []);
  it("goes to the longest branch above it, in any part of the tree", () => {
    expect(of("Type 1 Diabetes Mellitus")).toEqual(["type1_islets"]);
    expect(of("Type 2 Diabetes Mellitus")).toEqual(["type2_metabolism"]);
    expect(of("Systemic Lupus Erythematosus")).toEqual(["autoimmunity"]);
    expect(of("Liver Neoplasms")).toEqual(["cancer"]);
    expect(of("Liver Transplantation")).toEqual(["transplantation"]);
    expect(of("Hepatitis C")).toEqual(["infection"]);
    expect(of("T-Lymphocytes")).toEqual(["t_b_cells"]);
    expect(of("Natural Killer Cells")).toEqual(["innate"]);
    expect(of("Neutrophils")).toEqual(["innate"]);
    expect(of("Depression")).toEqual(["mental_health"]);
    expect(of("Smoking")).toEqual(["tobacco_alcohol"]);
    expect(of("Medicaid")).toEqual(["health_systems"]);
    expect(of("Immunity")).toEqual(["t_b_cells", "innate"]);
    expect(of("Regulatory T-Lymphocytes")).toEqual(["autoimmunity"]);
    expect(of("Insulin-Secreting Cells")).toEqual(["type1_islets"]);
    expect(of("Asthma")).toEqual(["allergy"]);
    expect(of("Dementia")).toEqual(["aging"]);
    expect(of("HIV Infections")).toEqual(["infection"]);
  });

  it("tells apart the five parts of public health and society", () => {
    const at = (...trees: string[]) => fieldsOfHeading(trees);
    expect(at("F01.145.022.750", "F01.145.317.269.875", "I01.880.735.878")).toEqual(["tobacco_alcohol"]);
    expect(at("J01.576.423.850.730.500", "N06.850.601.500")).toEqual(["environment_work"]);
    expect(at("N01.400.525")).toEqual(["environment_work"]);
    expect(at("I01.198.240.856", "I01.880.735.900")).toEqual(["violence_safety"]);
    expect(at("I01.240.425.513.500", "N01.224.425.394.500", "N06.850.505.400.425.675")).toEqual(["social_conditions"]);
    expect(at("N01.400.535")).toEqual(["public_health"]);
    // Suicide stands with mental health, though the tree also lists it as a social problem.
    expect(at("F01.145.126.980.875.225", "I01.880.735.856.225")).toEqual(["mental_health"]);
  });

  it("is found by its own name as well as Atlas's, and belongs nowhere when no branch holds it", () => {
    expect(INDEX.get("diabetes mellitus, type 1")).toEqual(INDEX.get("type 1 diabetes mellitus"));
    expect(of("Qualitative Research")).toEqual([]);
    expect(of("Not a heading")).toEqual([]);
  });
});

describe("a shelf the tree names", () => {
  it("takes a medical subject no field holds, and leaves the rest without one", () => {
    expect(shelvesOfHeading(["C11.525.381"])).toEqual(["mesh:C11"]);
    expect(shelvesOfHeading(["C08.381", "C23.888"])).toEqual(["mesh:C08"]);
    expect(shelvesOfHeading(["C04.588.364", "C11.319"])).toEqual(["cancer"]);
    for (const none of ["C23.550.291", "C22.180", "Z01.107", "H01.770.644"]) expect(shelvesOfHeading([none]), none).toEqual([]);
  });

  it("keeps the plainer name the owner gave one", () => {
    expect(shelfNames([{ name: "Respiratory Tract Diseases", tree_numbers: ["C08"] }])("mesh:C08")).toBe("Lungs and breathing");
  });

  it("puts a body part with its diseases", () => {
    expect(shelvesOfHeading(["A09.371.729"])).toEqual(["mesh:C11"]);
    expect(shelvesOfHeading(["A04.411"])).toEqual(["mesh:C08"]);
  });

  it("is named by the tree, and holds people the day they arrive", () => {
    const rows = [...HEADINGS, { name: "Eye Diseases", tree_numbers: ["C11"] }, { name: "Glaucoma", tree_numbers: ["C11.525.381"] }, { name: "Retina", tree_numbers: ["A09.371.729"] }];
    const index = headingIndex(rows);
    const fields = fieldsOfPerson(person([theme("Glaucoma", ["Retina"])], [[2024, 2025, 2026]]), TODAY, index);
    expect(fields.placed).toEqual([{ field: "mesh:C11", themes: ["Glaucoma"], papers: 3 }]);
    const t = tallyFields([{ communities: ["new"], fields }], ["new"], shelfNames(rows));
    expect(t.rows).toHaveLength(FIELDS.length + 1);
    expect(t.rows.at(-1)).toMatchObject({ field: "mesh:C11", name: "Eye Diseases", people: 1, by: [1] });
  });
});

describe("a theme", () => {
  it("goes where its name points, unless its subjects outweigh it", () => {
    expect(fieldsOfTheme(theme("Type 1 Diabetes Mellitus", ["Type 1 Diabetes Mellitus", "T-Lymphocytes"]), INDEX)).toEqual(["type1_islets"]);
    expect(fieldsOfTheme(theme("Asthma", ["T-Lymphocytes", "Dementia", "Type 1 Diabetes Mellitus", "Insulin-Secreting Cells", "Insulin-Secreting Cells"]), INDEX)).toEqual(["allergy", "type1_islets"]);
  });

  it("goes to a general field only when no other holds it", () => {
    expect(fieldsOfTheme(theme("Cilia", ["Zebrafish"]), INDEX)).toEqual(["genes_cells"]);
    expect(fieldsOfTheme(theme("Cilia", ["Zebrafish", "Endoplasmic Reticulum", "Type 1 Diabetes Mellitus", "Insulin-Secreting Cells"]), INDEX)).toEqual(["type1_islets"]);
  });

  it("is not placed by one subject alone, or when three fields tie", () => {
    expect(fieldsOfTheme(theme("Qualitative Research", ["Dementia"]), INDEX)).toEqual([]);
    expect(fieldsOfTheme(theme("Asthma", ["Dementia", "Dementia", "Type 1 Diabetes Mellitus", "Insulin-Secreting Cells", "Hepatitis C", "Hepatitis C"]), INDEX)).toEqual(["allergy", "type1_islets"]);
    expect(fieldsOfTheme(theme("Qualitative Research", ["Type 1 Diabetes Mellitus", "Insulin-Secreting Cells", "T-Lymphocytes", "Regulatory T-Lymphocytes", "Systemic Lupus Erythematosus", "Asthma"]), INDEX)).toEqual(["autoimmunity", "type1_islets"]);
    // Its own name settles a tie of three.
    expect(fieldsOfTheme(theme("Asthma", ["T-Lymphocytes", "Immunity", "Neutrophils"]), INDEX)).toEqual(["allergy"]);
    const cancer = headingIndex([...HEADINGS, { name: "Sarcoma", tree_numbers: ["C04.557.450"] }, { name: "Glioma", tree_numbers: ["C04.557.465"] }]);
    expect(fieldsOfTheme(theme("Qualitative Research", ["Sarcoma", "Glioma", "Type 1 Diabetes Mellitus", "Insulin-Secreting Cells", "Regulatory T-Lymphocytes", "Systemic Lupus Erythematosus"]), cancer)).toEqual([]);
  });
});

describe("a person", () => {
  const t1 = theme("Type 1 Diabetes Mellitus", ["Insulin-Secreting Cells"]);

  it("is in a field with three papers from the last ten years, and says what that rests on", () => {
    expect(fieldsOfPerson(person([t1], [[2017, 2020, 2026]]), TODAY, INDEX)).toEqual({ placed: [{ field: "type1_islets", themes: ["Type 1 Diabetes Mellitus"], papers: 3 }], why: null });
    expect(fieldsOfPerson(person([t1], [[2016, 2020, 2026]]), TODAY, INDEX)).toEqual({ placed: [], why: "few_recent" });
  });

  it("adds up two themes in one field, and can be in several fields, in the list's order", () => {
    const themes = [t1, theme("Insulin-Secreting Cells", [], 1), theme("Systemic Lupus Erythematosus", [], 2)];
    expect(fieldsOfPerson(person(themes, [[2024, 2025], [2025], [2022, 2023, 2024]]), TODAY, INDEX).placed).toEqual([
      { field: "autoimmunity", themes: ["Systemic Lupus Erythematosus"], papers: 3 },
      { field: "type1_islets", themes: ["Type 1 Diabetes Mellitus", "Insulin-Secreting Cells"], papers: 3 },
    ]);
  });

  it("does not count a retracted paper or a correction notice", () => {
    const years = [[2024, 2025, 2026]];
    expect(fieldsOfPerson(person([t1], years, { retracted: true }), TODAY, INDEX).why).toBe("few_recent");
    expect(fieldsOfPerson(person([t1], years, { is_correction_notice: true }), TODAY, INDEX).why).toBe("few_recent");
  });

  it("says why it could not be placed, and leaves other people's rows and other sets of themes out", () => {
    const years = [[2024, 2025, 2026]];
    expect(fieldsOfPerson(person([], []), TODAY, INDEX).why).toBe("no_themes");
    expect(fieldsOfPerson(person([theme("Other topics", [], 0, { is_other: true })], years), TODAY, INDEX).why).toBe("no_themes");
    expect(fieldsOfPerson(person([theme("Qualitative Research", [])], years), TODAY, INDEX).why).toBe("no_field");
    expect(fieldsOfPerson(person([{ ...t1, is_primary: false }], years), TODAY, INDEX).why).toBe("no_themes");
    expect(fieldsOfPerson(person([{ ...t1, person_id: "q" }], years), TODAY, INDEX).why).toBe("no_themes");
  });
});

describe("the count", () => {
  it("counts people once in each field and community, and sizes each field", () => {
    const inField = (...keys: string[]): PersonFields => ({ placed: keys.map((field) => ({ field, themes: [], papers: 3 }) as PersonFields["placed"][number]), why: null });
    const people = [
      ...Array.from({ length: 12 }, () => ({ communities: ["one"], fields: inField("cancer") })),
      { communities: ["one", "two"], fields: inField("cancer", "aging") },
      { communities: [], fields: inField("aging") },
      { communities: ["two"], fields: { placed: [], why: "no_field" as const } },
    ];
    const t = tallyFields(people, ["one", "two"]);
    expect([t.people, t.placed, t.why.no_field, t.spread.get(1), t.spread.get(2)]).toEqual([15, 14, 1, 13, 1]);
    const row = (key: string) => t.rows.find((r) => r.field === key);
    expect(row("cancer")).toMatchObject({ people: 13, by: [13, 1], size: "full" });
    expect(row("aging")).toMatchObject({ people: 2, by: [1, 1], size: "thin" });
    expect(row("allergy")).toMatchObject({ people: 0, size: "nobody" });
  });
});

describe("headings that name no science", () => {
  it("are populations, methods and places, and never one with a place anywhere else", () => {
    const rows = [
      { name: "Ethnicity", tree_numbers: ["I01.076.201.450.654", "N01.224.317"] },
      { name: "Qualitative Research", tree_numbers: ["H01.770.644.241.850"] },
      { name: "Health Services Accessibility", tree_numbers: ["N04.590.374.350", "N05.300.430"] },
      { name: "Depression", tree_numbers: ["F01.145.126.350"] },
      { name: "Attitude to Health", tree_numbers: ["F01.100.150", "N05.300.150"] },
      { name: "Nowhere", tree_numbers: [] },
    ];
    expect(labelsOf(headingIndex(rows))).toEqual(["ethnicity", "qualitative research"]);
  });
});
