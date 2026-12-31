/**
 * Overview's own rules: what it leads with, which records stand behind an
 * opportunity, funding in a sentence, and none told apart from missing.
 * Everyone here is invented.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureMeRecord, fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { awardAnchor, awardRecord, opportunityFromOverview, overviewPath, paperRecord, trialRecord } from "@/lib/orbit/investigator/me-overview";
import { buildMeResearch } from "@/lib/orbit/investigator/me-research";
import type { ResearchFacts } from "@/lib/orbit/investigator/research";
import type { ResearchRecord } from "@/lib/orbit/people/research";

const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!.id;
const record = (): ResearchRecord => fixtureResearch(MAYA)!;
const quietFacts = (over: Partial<ResearchFacts> = {}): ResearchFacts => ({ ...fixtureResearchFacts(), waiting: [], ...over });
const page = (facts: ResearchFacts = fixtureResearchFacts(), rec: ResearchRecord = record(), fix = false) => buildMeResearch({ facts, answer: { state: "ready", record: rec }, token: "me", fix });
const overview = (...a: Parameters<typeof page>) => page(...a).record!.overview;
const answeredAll = (facts: ResearchFacts): ResearchFacts => ({ ...facts, facts: { ...facts.facts, cards: facts.facts.cards.map((c) => (c.invitation ? { ...c, invitation: { ...c.invitation, answer: "interested" as const } } : { ...c, own: { answer: "not_now" as const, reason: null, answeredAt: `${FIXTURE_TODAY}T12:00:00Z` } })) } });

describe("what Overview leads with", () => {
  it("an unanswered opportunity that rests on their records comes first, with how many and one action", () => {
    const o = overview();
    const first = o.opps[0]!;
    expect(o.lead.rule).toBe("opportunity");
    expect(o.lead.text).toMatch(/^An open opportunity draws on (one|two|three|four|five|\d+) of your records/);
    expect(o.lead.sub).toContain(`“${first.title}”`);
    expect(o.lead.action).toEqual({ do: "show", id: first.id, label: `Show the ${first.keys.length} records behind this opportunity` });
    expect(o.lead.second).toEqual({ href: opportunityFromOverview("me", first.id), label: "Open the opportunity" });
  });

  it("sets the due date against their own grant only where there is one such grant ending after it", () => {
    // The invented R01 ends August 31, 2027, and the notice is due in February.
    expect(overview().lead.text).toBe("An open opportunity draws on three of your records, and it is due six months before your own R01 ends.");
    const noGrants = overview(fixtureResearchFacts(), { ...record(), grants: [] });
    expect(noGrants.lead.text).toMatch(/of your records, and it is due [A-Z][a-z]{2} \d+\.$/);
  });

  it("then a paper only they can settle, then a grant of their own ending within a year, then nothing", () => {
    const answered = answeredAll(fixtureResearchFacts());
    const waiting = overview(answered);
    expect([waiting.lead.rule, waiting.lead.text, waiting.lead.action]).toEqual(["waiting", "Two papers carry your name, and only you can say whether they are yours.", { do: "ask", label: "Answer about these papers" }]);

    const ending = overview({ ...answered, waiting: [] });
    expect(ending.lead.rule).toBe("ending");
    expect(ending.lead.text).toBe(ending.funding.own);
    expect(ending.lead.action).toEqual({ do: "open", href: `/orbit/me/grants#${awardAnchor("fixture-award-maya")}`, label: "Open this R01 in Grants" });

    const far = record();
    const quiet = overview({ ...answered, waiting: [] }, { ...far, grants: far.grants!.map((g) => ({ ...g, end: g.end ? `2031${g.end.slice(4)}` : g.end })) });
    expect([quiet.lead.rule, quiet.lead.text]).toEqual(["quiet", "Nothing needs your attention today."]);
    expect(quiet.lead.action).toEqual({ do: "open", href: "/orbit/me/opportunities?view=all", label: "Browse open opportunities" });
  });

  it("with no opportunity at all it says where one would show, and names nobody but the office", () => {
    const base = quietFacts();
    const far = record();
    const o = overview({ ...base, facts: { ...base.facts, cards: [] } }, { ...far, grants: [] });
    expect(o.opps).toEqual([]);
    expect(o.lead.rule).toBe("quiet");
    expect(o.lead.sub).toContain(base.facts.office);
  });

  it("a record that is still filling in says what is missing, and never calls it none", () => {
    const base = quietFacts();
    const few = buildMeResearch({ facts: { ...base, facts: { ...base.facts, cards: [] } }, answer: fixtureMeRecord("few"), token: "me", fix: true }).record!;
    expect(few.career.mode).toBe("list");
    expect(few.overview.lead.rule).toBe("missing");
    expect(few.overview.lead.text).toBe("Prospera has two of your papers so far, and your grants have not been loaded yet.");
    expect(few.overview.lead.action).toEqual({ do: "open", href: "/orbit/me/grants", label: "Add a missing grant in Grants" });
    expect(few.overview.funding.state).toBe("missing");
    expect(few.overview.funding.own).toMatch(/not loaded yet.*That is missing, not zero\.$/);
    // Studies were read and there are none: said as none.
    expect(few.overview.gaps).toEqual(["No study is on record for you in ClinicalTrials.gov. It was read, so this is none, not missing."]);
  });
});

describe("the records behind an opportunity", () => {
  it("are the marks its stored answer cites, papers first, each with its date, their part and its source", () => {
    const r = page().record!;
    const o = r.overview.opps[0]!;
    expect(o.hint).toBe(`${o.keys.length} of your records`);
    expect([...o.keys].sort()).toEqual([...r.career.lit[o.id]!].sort());
    const kinds = o.keys.map((k) => k[0]);
    expect(kinds).toEqual([...kinds].sort((a, b) => "pgt".indexOf(a!) - "pgt".indexOf(b!)));
    const grant = r.overview.bars[o.keys.find((k) => k.startsWith("g:"))!]!;
    expect(grant).toMatchObject({ kind: "Grant", tab: "grants", where: "Open this R01 in Grants", anchor: awardAnchor("fixture-award-maya") });
    expect(grant.date).toMatch(/to August 2027$/);
    expect(grant.source).toMatch(/^NIH RePORTER R01/);
  });

  it("every grant and study in the drawing can be read, and a paper is read from its own row", () => {
    const r = page().record!;
    for (const lane of r.career.lanes) for (const bar of lane.bars) expect(r.overview.bars[bar.key], bar.key).toBeTruthy();
    const paper = r.papers.rows[0]!;
    expect(paperRecord(paper)).toMatchObject({ key: `p:${paper.pmid}`, kind: "Paper", title: paper.title, role: paper.part, source: `PubMed ${paper.pmid}`, tab: "research" });
    const rec = record();
    expect(awardRecord(rec.grants!.find((g) => /^P30/.test(g.number ?? ""))!).kind).toBe("Shared program");
    expect(trialRecord(rec.trials![0]!, FIXTURE_TODAY)).toMatchObject({ kind: "Study", tab: "trials" });
  });

  it("before anything is chosen the list holds what is running now, then the newest papers they led", () => {
    const r = page().record!;
    const current = r.overview.current;
    expect(current.length).toBeLessThanOrEqual(5);
    expect(current[0]).toBe("g:fixture-award-maya");
    const papers = current.filter((k) => k.startsWith("p:")).map((k) => r.papers.rows.find((p) => `p:${p.pmid}` === k)!);
    expect(papers.every((p) => p.led)).toBe(true);
  });

  it("carries no reason, tier or score, and nobody else's name", () => {
    const text = JSON.stringify(overview());
    expect(text).not.toMatch(/"tier"|"score"|"gap"|close fit|worth checking|possible lead|stored answer|"why"|recommended/i);
  });
});

describe("funding in a sentence", () => {
  it("says their own grant apart from a shared program that outlasts it, by the Grants page's own rule", () => {
    const r = page().record!;
    const f = r.overview.funding;
    expect(f.state).toBe("ready");
    expect(f.own).toBe(r.funding.sentence);
    expect(f.shared).toBe(r.funding.shared);
    expect(f.bars.map((b) => [b.kind, b.label, b.ends])).toEqual([["own", "Yours: R01", "ends Aug 2027"], ["shared", "Shared: P30", "runs to May 2030"]]);
    // On one scale: the shared program is the longest, and their own grant is shorter.
    expect(f.bars[1]!.width).toBe(1);
    expect(f.bars[0]!.width).toBeLessThan(0.5);
    expect(f.open).toEqual({ href: `/orbit/me/grants#${awardAnchor("fixture-award-maya")}`, label: "Open this R01 in Grants" });
  });

  it("with no grant on record it says none, and that the source was read", () => {
    const o = overview(fixtureResearchFacts(), { ...record(), grants: [] });
    expect(o.funding.state).toBe("none");
    expect(o.funding.bars).toEqual([]);
    expect(o.gaps[0]).toBe("No grant is on record for you in NIH RePORTER. It was read, so this is none, not missing.");
  });
});

describe("the addresses", () => {
  it("Overview's address names what is chosen, and the opportunity's way back keeps it", () => {
    expect(overviewPath("me", null)).toBe("/orbit/me/overview");
    expect(overviewPath("me", "n1", "p:123")).toBe("/orbit/me/overview?against=n1&rec=p%3A123");
    expect(opportunityFromOverview("me", "n1")).toBe("/orbit/me/opportunities/n1?from=overview");
    expect(opportunityFromOverview("me", "n1", "g:a b")).toBe("/orbit/me/opportunities/n1?from=overview&rec=g%3Aa+b");
    expect(awardAnchor("R01 DK/1")).toBe("award-R01-DK-1");
  });
});
