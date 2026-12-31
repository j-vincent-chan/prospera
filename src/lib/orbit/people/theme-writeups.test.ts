/**
 * What is written for a theme: how it is asked for, how a reply is checked,
 * and what of a stored write-up the page still shows. Every theme, paper and
 * sentence here is invented.
 */
import { describe, expect, it } from "vitest";
import { buildChapters } from "@/lib/orbit/people/chapters";
import type { ResearchPaper, ResearchTheme } from "@/lib/orbit/people/research";
import { acceptWriteups, INSTRUCTIONS, WRITEUP_ABSTRACTS, writeupPrompt, writeupRequest, type ThemeInput } from "@/lib/orbit/people/theme-writeup-request";
import { shownWriteup, writeupKey } from "@/lib/orbit/people/theme-writeups";

const ABSTRACT = "In an invented cohort of 120 children, islet repair was measured at 6 and 12 months. Repair was faster in the treated group. This suggests an earlier window for treatment than was assumed, and the effect held in a second invented cohort.".padEnd(260, " More invented detail.");
const input = (over: Partial<ThemeInput> = {}): ThemeInput => ({
  theme: "Islet repair",
  subjects: ["Regeneration"],
  methods: ["Mouse models"],
  papers: [
    { pmid: "101", year: 2024, journal: "Journal of Invented Immunology", led: true, title: "Repair of islets after injury", abstract: ABSTRACT },
    { pmid: "102", year: 2022, journal: "Example Diabetes Letters", led: true, title: "A second look at islet repair", abstract: null },
    { pmid: "103", year: 2025, journal: "Annals of Sample Medicine", led: false, title: "A consortium paper on islets", abstract: ABSTRACT },
    { pmid: "fixture-1", year: 2020, journal: null, led: true, title: "A paper with no PubMed number", abstract: ABSTRACT },
  ],
  ...over,
});
const reply = (req: { request: string }, themes: unknown[]) => JSON.stringify({ request: req.request, themes });
const good = { theme: "Islet repair", questions: [{ text: "How do islets repair themselves after an injury?", papers: ["101"] }, { text: "Does islet repair differ between treated and untreated groups?", papers: ["101", "102"] }, { text: "When is the window for treating islet injury?", papers: ["103"] }], findings: [{ text: "In a cohort of 120 children, islet repair was faster in the treated group at 6 and 12 months.", matters: "It suggests an earlier window for treatment than was assumed.", paper: "101" }] };

describe("a request for a theme's write-up", () => {
  it("carries titles for the numbered papers and an abstract only for a paper the person led", () => {
    const req = writeupRequest([input()])!;
    expect(req.request).toMatch(/^[0-9a-f]{24}$/);
    const [t] = req.themes;
    // The person's own come first, then the newest. The paper without a PubMed number is left out.
    expect(t!.papers.map((p) => p.id)).toEqual(["101", "102", "103"]);
    expect(t!.papers.map((p) => Boolean(p.abstract))).toEqual([true, false, false]);
    expect(writeupRequest([input()])!.request).toBe(req.request);
    expect(writeupRequest([input({ theme: "Islet repairs" })])!.request).not.toBe(req.request);
  });

  it("gives Atlas's typical papers their abstracts first, and no more than the limit", () => {
    const many = Array.from({ length: WRITEUP_ABSTRACTS + 4 }, (_, i) => ({ pmid: String(200 + i), year: 2010 + i, journal: null, led: true, title: `An invented paper ${i}`, abstract: ABSTRACT }));
    const [t] = writeupRequest([input({ papers: many, typical: ["200"] })])!.themes;
    const carried = t!.papers.filter((p) => p.abstract).map((p) => p.id);
    expect(carried).toHaveLength(WRITEUP_ABSTRACTS);
    // The oldest paper would not make the newest ten, but Atlas marks it as typical.
    expect(carried).toContain("200");
    expect(carried).not.toContain("201");
  });

  it("leaves out a theme with no numbered paper, and is nothing when no theme is left", () => {
    expect(writeupRequest([input({ papers: [] })])).toBeNull();
    expect(writeupRequest([input(), input({ theme: "Empty", papers: [] })])!.themes.map((t) => t.theme)).toEqual(["Islet repair"]);
  });

  it("is the instructions and the data, with no room for a person's name", () => {
    const req = writeupRequest([input()])!;
    const text = writeupPrompt(req);
    expect(text.startsWith(INSTRUCTIONS)).toBe(true);
    expect(text).toContain(req.request);
    expect(Object.keys(req)).toEqual(["request", "themes"]);
    expect(Object.keys(req.themes[0]!)).toEqual(["theme", "subjects", "methods", "papers"]);
  });
});

describe("a reply, checked", () => {
  const req = writeupRequest([input()])!;
  const verdict = (theme: unknown, avoid: string[] = []) => acceptWriteups(req, reply(req, [theme]), avoid)[0]!;

  it("passes a reply that keeps every rule, fenced or not", () => {
    const want = { theme: "Islet repair", ok: true, writeup: { questions: good.questions.map((q) => ({ text: q.text, pmids: q.papers })), findings: [{ text: good.findings[0]!.text, matters: good.findings[0]!.matters, pmid: "101" }] } };
    expect(verdict(good)).toEqual(want);
    expect(acceptWriteups(req, "```json\n" + reply(req, [good]) + "\n```")[0]).toEqual(want);
    // No findings is a fair answer.
    expect(verdict({ ...good, findings: [] })).toMatchObject({ ok: true, writeup: { findings: [] } });
  });

  it("turns away a reply to another request, and one that is not JSON", () => {
    expect(() => acceptWriteups(req, reply({ request: "0".repeat(24) }, [good]))).toThrow(/different request/);
    expect(() => acceptWriteups(req, "Here are the questions.")).toThrow();
  });

  it.each([
    ["a theme that is missing", { ...good, theme: "Another theme" }, /no such theme/],
    ["too few questions", { ...good, questions: good.questions.slice(0, 1) }, /1 questions/],
    ["a question that is not one", { ...good, questions: [{ text: "Islets repair themselves after an injury.", papers: ["101"] }, ...good.questions.slice(1)] }, /not a question/],
    ["a question resting on no paper", { ...good, questions: [{ text: good.questions[0]!.text, papers: [] }, ...good.questions.slice(1)] }, /names 0 papers/],
    ["a question naming a paper it was not given", { ...good, questions: [{ text: good.questions[0]!.text, papers: ["999"] }, ...good.questions.slice(1)] }, /not given/],
    ["a finding from a co-author's paper", { ...good, findings: [{ ...good.findings[0]!, paper: "103" }] }, /not one the person led/],
    ["a finding from a paper with no abstract given", { ...good, findings: [{ ...good.findings[0]!, paper: "102" }] }, /not one the person led/],
    ["two findings from one paper", { ...good, findings: [good.findings[0]!, { ...good.findings[0]!, text: "Islet repair was faster in the treated group." }] }, /same paper twice/],
    ["a number the abstract does not hold", { ...good, findings: [{ ...good.findings[0]!, text: "Islet repair was 40 percent faster in the treated group of children." }] }, /number 40/],
    ["a word of praise", { ...good, findings: [{ ...good.findings[0]!, text: "A groundbreaking study showed faster islet repair in the treated group." }] }, /praise/],
    ["a sentence about a person", { ...good, findings: [{ ...good.findings[0]!, text: "The lab showed that islet repair was faster in the treated group." }] }, /speaks of a person/],
    ["a sentence that runs on", { ...good, findings: [{ ...good.findings[0]!, text: Array.from({ length: 60 }, () => "repair").join(" ") + "." }] }, /over 45 words/],
    ["why-it-matters with a stray number", { ...good, findings: [{ ...good.findings[0]!, matters: "It could help 3000 children each year." }] }, /number 3000/],
  ])("turns away %s", (_what, theme, why) => {
    const v = verdict(theme);
    expect(v.ok).toBe(false);
    expect(v).toMatchObject({ why: expect.stringMatching(why) });
  });

  it("lets a study's own groups be named", () => {
    expect(verdict({ ...good, findings: [{ ...good.findings[0]!, text: "Islet repair was faster in the group that was treated than in the control group." }] })).toMatchObject({ ok: true });
  });

  it("lets the laboratory be a place, and still turns it away as an actor", () => {
    const withText = (text: string) => verdict({ ...good, findings: [{ ...good.findings[0]!, text }] });
    expect(withText("Islet repair was faster in treated cells grown in the laboratory than in the control group.")).toMatchObject({ ok: true });
    expect(withText("Islet repair matched the laboratory reference test in the treated group at 6 months.")).toMatchObject({ ok: true });
    expect(withText("Experiments in mice and in the laboratory found that islet repair was faster in the treated group.")).toMatchObject({ ok: true });
    expect(withText("The lab showed that islet repair was faster in the treated group.")).toMatchObject({ ok: false, why: expect.stringMatching(/speaks of a person/) });
    expect(withText("Islet repair was faster in the treated group, according to the lab's earlier work.")).toMatchObject({ ok: false, why: expect.stringMatching(/speaks of a person/) });
  });

  it("lets breakthrough infections be named, and no other breakthrough", () => {
    const withText = (text: string) => verdict({ ...good, findings: [{ ...good.findings[0]!, text }] });
    expect(withText("Islet repair was linked to fewer breakthrough and repeat infections in the treated group.")).toMatchObject({ ok: true });
    expect(withText("Islet repair in the treated group was a breakthrough for children with injury.")).toMatchObject({ ok: false, why: expect.stringMatching(/praise/) });
  });

  it("takes a number the abstract spells out or sets apart with spaces", () => {
    const abstract = "Twenty-eight patients and five caregivers were interviewed. Four of the 33 carried a change. In all, 12 096 samples and 3 252 156 infants were screened, and one hundred and forty were followed. One-hundred twenty-seven pregnancies and one thousand thirty-nine patients were analyzed.".padEnd(260, " More invented detail.");
    const req = writeupRequest([input({ papers: input().papers.map((p) => (p.pmid === "101" ? { ...p, abstract } : p)) })])!;
    const withText = (text: string) => acceptWriteups(req, reply(req, [{ ...good, findings: [{ text, matters: null, paper: "101" }] }]))[0]!;
    expect(withText("Interviews with 28 patients and 5 caregivers found that 4 of 33 carried a change.")).toMatchObject({ ok: true });
    expect(withText("Screening of 12,096 samples and 3,252,156 infants found the change, and 140 were followed.")).toMatchObject({ ok: true });
    expect(withText("In 127 pregnancies and 1,039 patients, repair was faster in the treated group.")).toMatchObject({ ok: true });
    expect(withText("In 27 pregnancies, repair was faster in the treated group than in the control group.")).toMatchObject({ ok: false, why: expect.stringMatching(/number 27/) });
    expect(withText("Interviews with 29 patients found that repair was faster in the treated group.")).toMatchObject({ ok: false, why: expect.stringMatching(/number 29/) });
    expect(withText("In rats, 600 islets reversed the injury in the treated group at follow up.")).toMatchObject({ ok: false, why: expect.stringMatching(/number 600/) });
  });

  it("does not count the figure in an everyday name as a number", () => {
    const withText = (text: string) => verdict({ ...good, findings: [{ ...good.findings[0]!, text }] });
    expect(withText("Islet repair was faster in the treated group on food rich in vitamin B6.")).toMatchObject({ ok: true });
    expect(withText("Islet repair in the treated group was not linked to the COVID-19 virus.")).toMatchObject({ ok: true });
    expect(withText("Islet repair in the treated group was faster in 19 children with the virus.")).toMatchObject({ ok: false, why: expect.stringMatching(/number 19/) });
  });

  it("turns away a sentence that names the person", () => {
    expect(verdict({ ...good, questions: [{ text: "How does Okafor explain islet repair after an injury?", papers: ["101"] }, ...good.questions.slice(1)] }, ["Ada Okafor", "Okafor"])).toMatchObject({ ok: false, why: expect.stringMatching(/names the person/) });
  });

  it("does not hold one theme up for another's fault", () => {
    const two = writeupRequest([input(), input({ theme: "Islet stress" })])!;
    const got = acceptWriteups(two, reply(two, [good, { ...good, theme: "Islet stress", questions: [] }]));
    expect(got.map((v) => v.ok)).toEqual([true, false]);
  });
});

describe("what the page shows of a stored write-up", () => {
  const stored = { model: "Example model", at: "2026-12-30T18:00:00Z", questions: [{ text: "How do islets repair themselves?", pmids: ["101", "777"] }, { text: "A question whose papers have all gone?", pmids: ["777"] }], findings: [{ text: "Repair was faster in the treated group.", matters: null, pmid: "101" }, { text: "A finding from a paper that is now a co-author's.", matters: "It matters.", pmid: "103" }, { text: "A finding whose paper has gone.", matters: null, pmid: "888" }] };
  const papers = [{ pmid: "101", led: true }, { pmid: "103", led: false }];

  it("keeps a sentence only while its papers are still counted papers of the theme", () => {
    expect(shownWriteup(stored, papers)).toEqual({ model: "Example model", on: "2026-12-30", questions: [{ text: "How do islets repair themselves?", pmids: ["101"] }], findings: [{ text: "Repair was faster in the treated group.", matters: null, pmid: "101" }] });
  });

  it("is nothing when nothing still stands, or the stored value does not read as a write-up", () => {
    expect(shownWriteup(stored, [])).toBeNull();
    expect(shownWriteup(null, papers)).toBeNull();
    expect(shownWriteup("text", papers)).toBeNull();
    expect(shownWriteup({ questions: "no" }, papers)).toBeNull();
  });

  it("reaches a chapter by the theme's name, whatever its case, and never Other topics", () => {
    const theme = (name: string, over: Partial<ResearchTheme> = {}): ResearchTheme => ({ name, rgb: [1, 2, 3], subjects: [], methods: [], summary: null, ...over });
    const paper = (pmid: string, k: number, led: boolean): ResearchPaper => ({ pmid, title: "An invented paper", journal: null, year: 2020, k, led, decision: "accept", role: "Co-author", tags: [] });
    const record = { themes: [theme("Islet  Repair"), theme("Other topics", { other: true }), theme("Unwritten")], papers: [paper("101", 0, true), paper("103", 0, false), paper("201", 1, true), paper("301", 2, true)], writeups: { [writeupKey("islet repair")]: stored, [writeupKey("Other topics")]: { ...stored, findings: [{ text: "A finding.", matters: null, pmid: "201" }] } } };
    const [written, other, none] = buildChapters(record, [0, 1, 2]);
    expect(written!.written).toMatchObject({ model: "Example model", questions: [{ pmids: ["101"] }], findings: [{ pmid: "101" }] });
    expect(other!.written).toBeNull();
    expect(none!.written).toBeNull();
  });
});
