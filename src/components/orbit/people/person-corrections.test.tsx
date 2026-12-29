/**
 * @vitest-environment jsdom
 *
 * How a person's own corrections are marked on the office's profile of
 * them. Everyone here is invented.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CorrectionsNote, FUNDING_KINDS, PAPER_KIND, PersonCorrections } from "@/components/orbit/people/person-corrections";
import { PersonFunding } from "@/components/orbit/people/person-funding";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureCorrections } from "@/lib/orbit/fixtures/record";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildResearch } from "@/lib/orbit/people/research";
import { applyCorrections } from "@/lib/orbit/record/rules";

const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
const laid = applyCorrections(fixtureResearch(MAYA.id)!, fixtureCorrections(MAYA.id), { who: "Maya", today: FIXTURE_TODAY });
const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("the block above a section", () => {
  it("names each change with what the source says, and says matching has not moved", () => {
    const d = doc(renderToStaticMarkup(<PersonCorrections applied={laid.applied} firstName="Maya" kinds={FUNDING_KINDS} />));
    expect(d.querySelector("h2")!.textContent).toBe("Corrected by Maya");
    expect(d.querySelector("p")!.textContent).toBe("Maya changed one thing on their own record page. This page shows the record with that change. Atlas has not taken it in yet, so matching still reads the record as the source has it.");
    const items = Array.from(d.querySelectorAll("[data-correction]")).map((li) => Array.from(li.querySelectorAll("p")).map((p) => p.textContent));
    expect(items).toEqual([["Regulatory T cells and beta cell survival", "The end date: August 31, 2028. NIH says: August 31, 2027.", "Corrected by Maya, Dec 21"]]);
  });

  it("shows a section only its own kinds, and nothing where there is none", () => {
    const papers = doc(renderToStaticMarkup(<PersonCorrections applied={laid.applied} firstName="Maya" kinds={PAPER_KIND} />));
    expect(Array.from(papers.querySelectorAll("[data-correction]")).map((li) => li.getAttribute("data-correction"))).toEqual(["not_mine"]);
    expect(papers.body.textContent).toContain("Paper marked as not theirs.");
    expect(renderToStaticMarkup(<PersonCorrections applied={[]} firstName="Maya" kinds={FUNDING_KINDS} />)).toBe("");
    expect(renderToStaticMarkup(<CorrectionsNote applied={[]} firstName="Maya" go={() => {}} />)).toBe("");
  });

  it("never guesses a pronoun", () => {
    const html = renderToStaticMarkup(
      <>
        <PersonCorrections applied={laid.applied} firstName="Maya" kinds={["paper", "grant", "trial"]} />
        <CorrectionsNote applied={laid.applied} firstName="Maya" go={() => {}} />
      </>,
    );
    expect(doc(html).body.textContent).not.toMatch(/\b(she|her|hers|he|him|his)\b/i);
  });

  it("the line on Overview points to the sections that hold a change", () => {
    const d = doc(renderToStaticMarkup(<CorrectionsNote applied={laid.applied} firstName="Maya" go={() => {}} />));
    expect(Array.from(d.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["See it under Research", "See it under Funding and trials"]);
    expect(d.body.textContent).toMatch(/^Corrected by Maya\. Maya changed 2 things on their own record page/);
  });
});

describe("the mark on a row", () => {
  it("sits on the corrected award in Funding and trials, and on no other", () => {
    const research = buildResearch({ id: MAYA.id, name: MAYA.name, today: FIXTURE_TODAY, record: laid.record });
    const d = doc(renderToStaticMarkup(<PersonFunding funding={buildFunding({ research, listed: [], firstName: "Maya", today: FIXTURE_TODAY })} firstName="Maya" />));
    const marks = Array.from(d.querySelectorAll("[data-corrected]"));
    expect(marks.map((m) => m.textContent)).toEqual(["Corrected by Maya, Dec 21"]);
    expect(marks[0]!.closest("[data-award]")!.getAttribute("data-award")).toBe("fixture-award-maya");
    expect(marks[0]!.closest("tr")!.textContent).toContain("Ends August 31, 2028");
  });
});
