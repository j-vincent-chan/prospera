/**
 * The reasons behind a match, as the person it is about may read them. These
 * tests hold the rule to "the reasons, and nothing else". Everyone here is
 * invented.
 */
import { describe, expect, it } from "vitest";
import { fixtureOwnEvidence } from "@/lib/orbit/fixtures/own-evidence";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { FIXTURE_ME } from "@/lib/orbit/fixtures/talk";
import { MAX_POINTS, ownEvidence, recordOf, type ReasonInput } from "@/lib/orbit/investigator/evidence";

const who = { name: "Omar Bell", first: "Omar" };
const records = { P1: { title: "A study of islets", meta: "2024 · First author", kindWord: "Paper" }, G1: { title: "An award", meta: null, kindWord: "Award" } };
const reason = (over: Partial<ReasonInput> = {}): ReasonInput => ({ head: "Studies the right tissue", text: "The notice asks for islet work. {first} studies islets.", record_ids: ["P1"], notice_quote: "“studies of pancreatic islets”", ...over });

describe("a cited record's line", () => {
  it("a paper gives its title, year and the person's part, and not its number", () => {
    expect(recordOf("P12", "2015 | Fabrication and characterization of optogenetic, multi-strip cardiac muscles. | first | PMID 25857537")).toEqual({ title: "Fabrication and characterization of optogenetic, multi-strip cardiac muscles.", meta: "2015 · First author", kindWord: "Paper" });
    expect(recordOf("P3", "2021 | A shared paper | middle | PMID 1").meta).toBe("2021 · Co-author");
    expect(recordOf("P4", "2020 | A senior paper | last | PMID 2").meta).toBe("2020 · Senior author");
    expect(recordOf("P5", "2019 | A consortium paper | consortium member | PMID 3").meta).toBe("2019 · Consortium member");
  });

  it("an award keeps its years, its number and the person's part", () => {
    expect(recordOf("G2", "2021–2025 | Regulatory T cells and beta cell survival | R01AI016071 | contact PI")).toEqual({ title: "Regulatory T cells and beta cell survival", meta: "2021–2025 · Lead investigator · R01AI016071", kindWord: "Award" });
  });

  it("a study keeps its registry number", () => {
    expect(recordOf("T1", "NCT07195591 | A trial of an islet therapy | principal_investigator")).toEqual({ title: "A trial of an islet therapy", meta: "Principal investigator · NCT07195591", kindWord: "Trial" });
  });

  it("reads a whole date as its year, and leaves out a part that is not known", () => {
    expect(recordOf("P6", "2023-05-14 | A dated paper. | last | PMID 4").meta).toBe("2023 · Senior author");
    expect(recordOf("P7", "2022 | A paper with no part on file | unknown | PMID 5").meta).toBe("2022");
    expect(recordOf("P8", "2024 | A corresponding paper | corresponding | PMID 6").meta).toBe("2024 · Corresponding author");
    expect(recordOf("P9", "2026 | A paper on islets | Last author | PMID 90000001")).toEqual({ title: "A paper on islets", meta: "2026 · Senior author", kindWord: "Paper" });
  });

  it("goes by where each part stands, so a short title or one with a bar of its own is still the title", () => {
    expect(recordOf("P10", "2020 | Islets | first | PMID 7")).toEqual({ title: "Islets", meta: "2020 · First author", kindWord: "Paper" });
    expect(recordOf("P11", "2021 | Tolerance | escape in islets | middle | PMID 8").title).toBe("Tolerance | escape in islets");
    expect(recordOf("G3", "2019–2024 | core | P30XX900001 | Component Contact PI")).toEqual({ title: "core", meta: "2019–2024 · Leads a project within the award · P30XX900001", kindWord: "Award" });
  });

  it("says each part a person has in an award or a study in plain words", () => {
    const award = (role: string, number = "R01XX900001") => recordOf("G4", `2021–2025 | An award on islets | ${number} | ${role}`).meta;
    expect(award("Contact PI")).toBe("2021–2025 · Lead investigator · R01XX900001");
    expect(award("PI (not contact)")).toBe("2021–2025 · One of the principal investigators · R01XX900001");
    expect(award("not contact PI")).toBe("2021–2025 · One of the principal investigators · R01XX900001");
    expect(award("Component Contact PI, Contact PI")).toBe("2021–2025 · Leads a project within the award, Lead investigator · R01XX900001");
    // An award that was renewed keeps both of its numbers, and one in a longer form is still its number.
    expect(award("contact PI", "R01XX900001 → R01XX900002")).toBe("2021–2025 · Lead investigator · R01XX900001 → R01XX900002");
    expect(award("contact PI", "5UM1XX900001-03")).toBe("2021–2025 · Lead investigator · 5UM1XX900001-03");
    expect(recordOf("T2", "NCT00000001 | A study of islets | STUDY_CHAIR").meta).toBe("Study chair · NCT00000001");
    expect(recordOf("T3", "NCT00000002 | Another study | PRINCIPAL_INVESTIGATOR").meta).toBe("Principal investigator · NCT00000002");
  });

  it("reads a shorter line by what each part looks like, and never takes a number for the title", () => {
    expect(recordOf("G5", "R01XX900001 → R01XX900002 | An award on islets")).toEqual({ title: "An award on islets", meta: "R01XX900001 → R01XX900002", kindWord: "Award" });
    expect(recordOf("T4", "NCT00000001 | A study of islets")).toEqual({ title: "A study of islets", meta: "NCT00000001", kindWord: "Trial" });
  });

  it("a line in no known form is shown whole", () => {
    expect(recordOf("X", "Something on file")).toEqual({ title: "Something on file", meta: null, kindWord: "Record" });
  });
});

describe("the reasons for one match", () => {
  it("puts the person's name where the reading left it out, and sets the notice's words and their records beside each reason", () => {
    expect(ownEvidence([reason(), reason({ head: "Funded for it", text: "{name} holds an award on it.", record_ids: ["G1", "missing"], notice_quote: "" })], who, records)).toEqual({
      points: [
        { head: "Studies the right tissue", text: "The notice asks for islet work. Omar studies islets.", quote: "studies of pancreatic islets", records: [records.P1] },
        { head: "Funded for it", text: "Omar Bell holds an award on it.", quote: null, records: [records.G1] },
      ],
    });
  });

  it("leaves out a reason that names a grade in the office's words, or still carries a placeholder", () => {
    const out = ownEvidence([reason({ text: "{first} is a close fit on method." }), reason({ head: "Worth checking on tissue" }), reason({ text: "{other} studies islets." }), reason({ head: "Kept" })], who, records);
    expect(out!.points.map((p) => p.head)).toEqual(["Kept"]);
  });

  it("is nothing where no reason is left, and never more than a reading holds", () => {
    expect(ownEvidence([], who, records)).toBeNull();
    expect(ownEvidence([reason({ text: "A possible lead." })], who, records)).toBeNull();
    expect(ownEvidence(Array.from({ length: 9 }, (_, i) => reason({ head: `Reason ${i}` })), who, records)!.points).toHaveLength(MAX_POINTS);
  });

  it("from a whole reading, only the reasons come through", () => {
    const facts = fixturePageFacts("00000000-0000-4000-8000-000000000101", { community: null, includeLeads: false })!;
    const reading = facts.people.find((p) => p.id === FIXTURE_ME)!.reading!;
    const shown = JSON.stringify(fixtureOwnEvidence("00000000-0000-4000-8000-000000000101"));
    for (const r of reading.reasons) expect(shown).toContain(r.head);
    // What weighs the match, what holds it back, what would change it and what the office is advised to ask stay with the office.
    const kept = [reading.answer, reading.summary, reading.stronger_if, reading.weaker_if, reading.ask_first, reading.next_steps, ...reading.caveats.flatMap((c) => [c.head, c.text])].filter(Boolean).map((s) => s.replace(/\{first\}/g, "Maya").replace(/\{name\}/g, "Maya Chen"));
    expect(kept.length).toBeGreaterThan(4);
    for (const s of kept) expect(shown, s).not.toContain(s);
    expect(shown).not.toMatch(/strong|moderate|exploratory|close fit|worth checking|caveat|grade/i);
  });
});
