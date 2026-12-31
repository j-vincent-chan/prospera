/**
 * The Research overview at the top of a person's Research section: what is
 * asked for, what is turned away, and when a stored one is still shown.
 * Every theme, paper and sentence here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch, type ResearchRecord } from "@/lib/orbit/people/research";
import { OVERVIEW, sentencesOf, shownOverview } from "@/lib/orbit/people/research-overview";
import { acceptOverview, acceptWriteups, INSTRUCTIONS, OVERVIEW_INSTRUCTIONS, OVERVIEW_PROTOCOL, WRITEUP_PROTOCOL, writeupPrompt, writeupRequest, type ThemeInput } from "@/lib/orbit/people/theme-writeup-request";

const ABSTRACT = "In an invented cohort of 120 children, islet repair was measured at 6 and 12 months. Repair was faster in the treated group.".padEnd(260, " More invented detail.");
const input = (theme: string): ThemeInput => ({
  theme,
  subjects: ["Repair", "Stress"],
  methods: ["Mouse models"],
  typical: [],
  papers: [
    { pmid: "101", year: 2025, journal: "Journal of Invented Immunology", led: true, title: `Markers of ${theme} in 3 invented cohorts`, abstract: ABSTRACT },
    { pmid: "102", year: 2023, journal: "Annals of Sample Medicine", led: false, title: `A closer look at ${theme}`, abstract: null },
  ],
});
const req = writeupRequest([input("Islet repair"), input("Tissue immunity")])!;
const GOOD = "The work asks how injured islets recover and what stops them. These studies follow repair and stress in the same invented cohorts. The two themes meet where immune cells in the tissue decide whether repair goes ahead.";
const reply = (overview: unknown, request = req.request) => JSON.stringify({ request, ...(overview === undefined ? {} : { overview }), themes: [] });
const verdict = (overview: unknown, avoid: string[] = []) => acceptOverview(req, reply(overview), avoid);

describe("a paragraph as its sentences", () => {
  it("splits at a full stop before a capital, and not inside a name", () => {
    expect(sentencesOf("  The work asks one thing.   These studies ask another. ")).toEqual(["The work asks one thing.", "These studies ask another."]);
    expect(sentencesOf("The work follows P. aeruginosa in the airway. It asks why.")).toHaveLength(2);
    expect(sentencesOf("")).toEqual([]);
  });
});

describe("asking for the overview", () => {
  it("is a third section in the same request, and leaves the themes' instructions word for word as they were", () => {
    const plain = writeupPrompt(req);
    const asked = writeupPrompt(req, { overview: true });
    expect(plain.startsWith(INSTRUCTIONS)).toBe(true);
    expect(plain).not.toContain('"overview"');
    for (const line of OVERVIEW_INSTRUCTIONS) expect(asked).toContain(line);
    expect(asked).toContain('"overview": "..."');
    // Everything the themes are asked is still there, in order, and the data is the same.
    const themeLines = INSTRUCTIONS.split("\n").slice(0, -1);
    let at = 0;
    for (const line of themeLines) {
      const found = asked.indexOf(line, at);
      expect(found).toBeGreaterThanOrEqual(0);
      at = found + line.length;
    }
    expect(asked.slice(asked.indexOf("\nData\n"))).toBe(plain.slice(plain.indexOf("\nData\n")));
    // Asking for it does not change the request's code, so an answer to either still answers the request.
    expect(writeupRequest([input("Islet repair"), input("Tissue immunity")])!.request).toBe(req.request);
    expect(OVERVIEW_PROTOCOL).not.toBe(WRITEUP_PROTOCOL);
  });

  it("can be asked for alone: the same data and the same rules for the overview, and nothing asked about each theme", () => {
    const alone = writeupPrompt(req, { overview: "only" });
    const both = writeupPrompt(req, { overview: true });
    for (const line of OVERVIEW_INSTRUCTIONS.slice(1)) expect(alone).toContain(line);
    expect(alone).toMatch(new RegExp(`For the whole body of work, write "overview": ${OVERVIEW.least} or ${OVERVIEW.most} sentences`));
    expect(alone).not.toContain('"questions"');
    expect(alone).not.toContain('"findings"');
    expect(alone).toContain(`{"request": "<the request code from the data>", "overview": "..."}`);
    expect(alone).toMatch(/Use no external sources or tools/);
    expect(alone.slice(alone.indexOf("\nData\n"))).toBe(both.slice(both.indexOf("\nData\n")));
    // Its reply carries no themes, and its overview is checked the same way.
    expect(acceptOverview(req, JSON.stringify({ request: req.request, overview: GOOD }))).toEqual({ ok: true, overview: { text: GOOD, themes: ["islet repair", "tissue immunity"] } });
  });

  it("asks for the work as the subject, for no person and for no number", () => {
    const text = OVERVIEW_INSTRUCTIONS.join("\n");
    expect(text).toMatch(new RegExp(`${OVERVIEW.least} or ${OVERVIEW.most} sentences`));
    expect(text).toMatch(/Do not mention any person, lab, group or team/);
    expect(text).toMatch(/Use no number/);
    expect(text).toMatch(/how the themes connect/);
  });
});

describe("checking an overview that came back", () => {
  it("passes one that keeps every rule, and records the themes it was written from", () => {
    expect(verdict(GOOD)).toEqual({ ok: true, overview: { text: GOOD, themes: ["islet repair", "tissue immunity"] } });
    expect(acceptOverview(req, "```json\n" + reply(GOOD) + "\n```").ok).toBe(true);
  });

  it("is checked apart from the themes: a reply with no themes can still carry a good overview, and one without an overview still answers for its themes", () => {
    expect(verdict(GOOD).ok).toBe(true);
    expect(acceptWriteups(req, reply(undefined)).every((v) => !v.ok)).toBe(true);
    expect(verdict(undefined)).toEqual({ ok: false, why: "the reply has no overview" });
  });

  it("refuses an answer to a different request", () => {
    expect(() => acceptOverview(req, reply(GOOD, "0".repeat(24)))).toThrow(/different request/);
    expect(() => acceptOverview(req, "Here is the overview.")).toThrow();
  });

  it.each([
    ["one sentence", "The work asks how injured islets recover and what stops them.", /1 sentence/],
    ["four sentences", "The work asks how islets recover. These studies follow repair over time. The themes meet in the tissue. The same methods are used in both.", /4 sentences/],
    ["too long", "The work asks how injured islets recover and what stops them in each invented group that was followed for many years in many places with many methods and in many different ways as well. The work asks how injured islets recover and what stops them in each invented group that was followed for many years in many places with many methods and in many different ways as well. The work asks how injured islets recover and what stops them in each invented group that was followed for many years in many places with many methods and in many different ways as well.", /over 90 words/],
    ["a question", "The work asks how injured islets recover and what stops them. Why do some islets never recover at all?", /a question/],
    ["praise", "The work is a groundbreaking account of how injured islets recover. These studies follow repair and stress in the same cohorts.", /praise/],
    ["a person", "The investigators ask how injured islets recover and what stops them. These studies follow repair and stress in the same cohorts.", /sentence 1/],
    ["a number from nowhere", "The work asks how injured islets recover in 250 children. These studies follow repair and stress in the same cohorts.", /the number 250/],
  ])("turns away %s", (_, text, why) => {
    const got = verdict(text);
    expect(got.ok).toBe(false);
    if (!got.ok) expect(got.why).toMatch(why);
  });

  it("turns away a name it was told to avoid, and lets through a number the titles carry", () => {
    const named = verdict("The work by Okafor asks how injured islets recover. These studies follow repair and stress in the same cohorts.", ["Okafor"]);
    expect(named.ok).toBe(false);
    expect(verdict("The work asks how injured islets recover across 3 invented cohorts. These studies follow repair and stress in the same cohorts.").ok).toBe(true);
  });
});

describe("a name that carries a figure", () => {
  it("is not a number: an overview may say COVID-19 where the titles say SARS-CoV-2, and a real number is still turned away", () => {
    const named = "The work asks how injured islets recover after infection with the virus that causes COVID-19. These studies follow repair and stress in the same invented cohorts.";
    expect(verdict(named).ok).toBe(true);
    expect(verdict(named.replace("COVID-19", "COVID-19 in 19 people"))).toEqual({ ok: false, why: "the number 19 is in no theme name, subject or title" });
  });
});

describe("showing a stored overview", () => {
  const stored = { text: ` ${GOOD} `, themes: ["islet repair", "tissue immunity"], model: " Example model ", at: "2026-12-18T12:00:00Z" };

  it("shows it while the person's named themes are the ones it was written from, however they are written", () => {
    expect(shownOverview(stored, ["Tissue  Immunity", "Islet repair"])).toEqual({ text: GOOD, model: "Example model", on: "2026-12-18" });
  });

  it("shows nothing once a theme was renamed, added or dropped", () => {
    expect(shownOverview(stored, ["Islet repair", "Tissue defence"])).toBeNull();
    expect(shownOverview(stored, ["Islet repair", "Tissue immunity", "Disease onset"])).toBeNull();
    expect(shownOverview(stored, ["Islet repair"])).toBeNull();
    expect(shownOverview(stored, [])).toBeNull();
  });

  it("shows nothing that does not read as an overview, and never guesses who wrote it or when", () => {
    expect(shownOverview(null, ["Islet repair"])).toBeNull();
    expect(shownOverview("text", ["Islet repair"])).toBeNull();
    expect(shownOverview({ ...stored, text: "" }, ["Islet repair", "Tissue immunity"])).toBeNull();
    expect(shownOverview({ ...stored, themes: undefined }, ["Islet repair", "Tissue immunity"])).toBeNull();
    expect(shownOverview({ ...stored, text: "word ".repeat(200) }, ["Islet repair", "Tissue immunity"])).toBeNull();
    expect(shownOverview({ ...stored, model: 7, at: "last week" }, ["Islet repair", "Tissue immunity"])).toEqual({ text: GOOD, model: "a model", on: "" });
  });
});

describe("the overview on a person's Research section", () => {
  const who = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const view = (key: string, over: (r: ResearchRecord) => ResearchRecord = (r) => r) => buildResearch({ id: who(key).id, name: who(key).name, today: FIXTURE_TODAY, record: over(withProfileColors(fixtureResearch(who(key).id)!)) }).research;

  it("is the model's while it still fits the themes, and says so", () => {
    const record = fixtureResearch(who("maya").id)! as ResearchRecord & { overview: { text: string; model: string } };
    expect(view("maya").overview).toEqual({ text: record.overview.text, source: "ai", model: record.overview.model, on: "2026-12-18" });
  });

  it("falls back to the paragraph the record holds, with where that came from", () => {
    const eli = view("eli").overview!;
    expect(eli.source).toBe("publications");
    expect(eli.text).toBe(fixtureResearch(who("eli").id)!.profile.brief);
    // A stale overview is dropped the same way.
    const stale = view("maya", (r) => ({ ...r, overview: { ...(r.overview as object), themes: ["a theme that is gone"] } })).overview!;
    expect(stale).toEqual({ text: fixtureResearch(who("maya").id)!.profile.brief, source: "profile" });
    expect(view("maya", (r) => ({ ...r, overview: undefined, profile: { ...r.profile, briefSource: null } })).overview!.source).toBe("atlas");
  });

  it("is nothing where there is neither", () => {
    expect(view("maya", (r) => ({ ...r, overview: undefined, profile: { ...r.profile, brief: null } })).overview).toBeNull();
  });

  it("counts the papers, themes and years beside the Research themes heading", () => {
    const r = view("maya");
    const papers = r.rows.reduce((n, row) => n + row.papers, 0);
    expect(r.count).toBe(`${papers} papers in four themes, ${r.years[0]} to ${r.years[r.years.length - 1]}`);
    expect(view("maya", (rec) => ({ ...rec, themes: [], papers: [] })).count).toBe("");
  });
});
