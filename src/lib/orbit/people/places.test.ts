import { describe, expect, it } from "vitest";

import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { isPlace, PLACE_HEADINGS, placeLine, placesByTheme, placesOfPaper } from "@/lib/orbit/people/places";
import { buildResearch } from "@/lib/orbit/people/research";

describe("which subject headings are places", () => {
  it("holds the National Library of Medicine's 415 geographical headings, written as Atlas writes a subject", () => {
    expect(PLACE_HEADINGS.size).toBe(415);
    for (const place of ["Uganda", "Tanzania", "Zambia", "Africa South of the Sahara", "Eastern Africa", "Europe", "New York City"]) expect(isPlace(place)).toBe(true);
    // Atlas turns "Africa, Eastern" round before it stores a subject, so the stored form is the one listed.
    expect(isPlace("Africa, Eastern")).toBe(false);
  });

  it("does not take a topic for a place", () => {
    for (const topic of ["HIV Infections", "Rural Population", "Developing Countries", "Asian", "Guinea Pigs", "Turkeys", "Community Health Workers"]) expect(isPlace(topic)).toBe(false);
  });
});

describe("the places one paper is about", () => {
  it("takes them from the paper's subject headings", () => {
    expect(placesOfPaper(["HIV Infections", "Tanzania", "Self-Testing", "Zambia"], "A title that names Kenya")).toEqual(["Tanzania", "Zambia"]);
    expect(placesOfPaper(["HIV Infections"], "A trial in Kenya")).toEqual([]);
  });

  it("reads a title only where PubMed has given the paper no headings yet", () => {
    expect(placesOfPaper(undefined, "An invented study of clinic visits in Kenya.")).toEqual(["Kenya"]);
    expect(placesOfPaper([], "An invented survey of markets in Thailand and Viet Nam")).toEqual(["Thailand"]);
    expect(placesOfPaper(undefined, null)).toEqual([]);
  });

  it("finds a whole name and the longest one: South Africa is not also Africa, and Nigerian is not Niger", () => {
    expect(placesOfPaper(undefined, "An invented cohort of adults in South Africa")).toEqual(["South Africa"]);
    expect(placesOfPaper(undefined, "Nigerian clinics and an invented screening programme")).toEqual([]);
    expect(placesOfPaper(undefined, "Results from Uganda, Kenya and Uganda again")).toEqual(["Uganda", "Kenya"]);
  });

  it("does not take the animal for the country", () => {
    expect(placesOfPaper(undefined, "Guinea pig models of airway inflammation")).toEqual([]);
    expect(placesOfPaper(undefined, "An invented programme in Guinea and Papua New Guinea")).toEqual(["Guinea", "Papua New Guinea"]);
  });

  it("leaves out the places that say nothing at UCSF", () => {
    expect(placesOfPaper(undefined, "A cohort of adults in San Francisco, California, United States")).toEqual([]);
  });
});

describe("the places of each theme", () => {
  const papers = [
    { k: 0, places: ["Nigeria", "Uganda"] },
    { k: 0, places: ["Nigeria"] },
    { k: 0, places: ["Kenya", "Uganda"] },
    { k: 0, places: ["Nigeria"] },
    { k: 1, places: ["Tanzania"] },
    { k: 1, places: ["Tanzania", "Zambia"] },
    { k: 1, places: ["Zambia"] },
    { k: -1, places: ["Mali"] },
    { k: 2, places: [] },
  ];

  it("counts papers, the most first and equal counts by name, and drops a place only one paper is about", () => {
    expect(placesByTheme(3, papers)).toEqual([
      [{ name: "Nigeria", papers: 3 }, { name: "Uganda", papers: 2 }],
      [{ name: "Tanzania", papers: 2 }, { name: "Zambia", papers: 2 }],
      [],
    ]);
  });

  it("writes them as one line, with the word 'papers' once", () => {
    expect(placeLine("Contraception Behavior", [{ name: "Nigeria", papers: 9 }, { name: "Kenya", papers: 5 }, { name: "Uganda", papers: 4 }])).toBe("Places: Nigeria (9 papers), Kenya (5), Uganda (4)");
    expect(placeLine("HIV Infections", [{ name: "Tanzania", papers: 7 }, { name: "Zambia", papers: 2 }])).toBe("Places: Tanzania (7 papers), Zambia (2)");
  });

  it("lists four at most and counts the rest", () => {
    const six = ["Uganda", "Kenya", "Malawi", "Ghana", "Mali", "Niger"].map((name, i) => ({ name, papers: 9 - i }));
    expect(placeLine("Qualitative Research", six)).toBe("Places: Uganda (9 papers), Kenya (8), Malawi (7), Ghana (6), and 2 more");
  });

  it("says nothing where there is no place, or only the place the theme is named for", () => {
    expect(placeLine("Islet biology", [])).toBeNull();
    expect(placeLine("Islet biology", undefined)).toBeNull();
    expect(placeLine("Uganda", [{ name: "Uganda", papers: 76 }])).toBeNull();
    expect(placeLine("Uganda", [{ name: "Uganda", papers: 76 }, { name: "Kenya", papers: 3 }])).toBe("Places: Kenya (3 papers)");
  });
});

describe("on a person's Research page", () => {
  const view = (key: string) => {
    const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
    return buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record: fixtureResearch(who.id)! });
  };

  it("puts the line under the themes that have places and under no other", () => {
    const rows = view("omar").research.rows;
    expect(rows.find((r) => r.name === "Longitudinal cohorts")!.places).toBe("Places: Finland (4 papers), Sweden (3), Colorado (2)");
    expect(rows.find((r) => r.name === "Risk prediction")!.places).toBe("Places: Finland (3 papers), Germany (2)");
    expect(rows.filter((r) => r.places).map((r) => r.name).sort()).toEqual(["Longitudinal cohorts", "Risk prediction"]);
    // A person whose papers are about no place has no such line anywhere.
    expect(view("maya").research.rows.every((r) => r.places === null)).toBe(true);
  });

  it("keeps a place's capital letter where a theme is named for one", () => {
    const who = FIXTURE_PEOPLE.find((p) => p.key === "omar")!;
    const record = fixtureResearch(who.id)!;
    const renamed = { ...record, themes: record.themes.map((t) => (t.name === "Prevention" ? { ...t, name: "Uganda" } : t)) };
    const sentence = buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record: renamed }).research.sentence;
    expect(sentence).toBe("The work falls into four themes: pediatric diabetes, risk prediction, longitudinal cohorts and Uganda.");
  });
});
