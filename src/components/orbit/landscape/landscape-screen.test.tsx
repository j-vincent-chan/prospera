/**
 * @vitest-environment jsdom
 *
 * Landscape in Orbit: what the server's render says for each of its four
 * views with no canvas at all, and that each picture has a table or a list
 * holding the same facts. Every person and notice here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { ReactElement } from "react";
import { GAP_STEP, LandscapeScreen, THEME_STEP } from "@/components/orbit/landscape/landscape-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { drawRing } from "@/components/orbit/people/ring-canvas";
import { FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureLandscapeFacts } from "@/lib/orbit/fixtures/landscape";
import { fixturePublications } from "@/lib/orbit/fixtures/people";
import { buildLandscape, type AwardsView, type CommunityFacts, type CommunityView, type GapsFacts, type GapsView, type LandscapeFacts, type LandscapePage, type LandscapeView, type ThemesFacts, type ThemesView } from "@/lib/orbit/landscape/model";
import { buildRing, compactRing, expandRing } from "@/lib/orbit/ring";

const WATCHED: NonNullable<GapsFacts["watched"]> = { total: 3, nobody: [{ id: "n-1", title: "Beta cell stress and resilience", date: "Sponsor date Apr 26" }], unassessed: 1, unknown: 0 };
const facts = <F extends LandscapeFacts>(view: LandscapeView, over: Partial<F> = {}, community: string | null = null): F => ({ ...(fixtureLandscapeFacts({ community, view, watched: WATCHED }) as F), ...over });
const pageOf = <F extends LandscapeFacts>(view: LandscapeView, over: Partial<F> = {}, community: string | null = null): LandscapePage => buildLandscape(facts<F>(view, over, community));

const wrap = (child: ReactElement) => (
  <OrbitSurfaceProvider fontVariables="font-a">
    <OrbitToastProvider>{child}</OrbitToastProvider>
  </OrbitSurfaceProvider>
);
const html = (child: ReactElement) => renderToString(wrap(child)).replace(/<!-- -->/g, "");
const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(wrap(child)));
  return { host };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLElement>("button, a, summary")).find((el) => (typeof name === "string" ? text(el) === name : name.test(text(el))));
const click = (el: HTMLElement | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));

describe("the frame", () => {
  it("offers the four views as real links, and marks the one that is open", () => {
    const markup = html(<LandscapeScreen page={pageOf("awards", {}, "immunox")} />);
    const said = words(markup);
    expect(said).toContain("Where the gaps are.");
    expect(said).toContain("Landscape · ImmunoX");
    for (const [word, href] of [["The community", "/orbit/landscape?community=immunox"], ["Themes in sight", "/orbit/landscape?view=themes&amp;community=immunox"], ["Gaps", "/orbit/landscape?view=gaps&amp;community=immunox"]] as const) {
      expect(markup).toContain(`href="${href}"`);
      expect(said).toContain(word);
    }
    expect((markup.match(/aria-current="page"/g) ?? []).length).toBe(1);
    expect(markup).toMatch(/aria-current="page"[^>]*>Award years<|>Award years</);
  });

  it("never shows a score, a percentage or a probability, in any view", () => {
    for (const view of ["community", "themes", "awards", "gaps"] as const) {
      expect(words(html(<LandscapeScreen page={pageOf(view)} />)), view).not.toMatch(/\d\s?%|\bscore\b|probab/i);
    }
  });
});

describe("the community", () => {
  it("links every ring to its person, and says each picture in words", () => {
    const page = pageOf("community");
    const body = page.body as CommunityView;
    const markup = html(<LandscapeScreen page={page} />);
    expect((markup.match(/<canvas/g) ?? []).length).toBe(body.placed.length);
    for (const p of body.placed) {
      expect(markup).toContain(`href="${p.href}"`);
      expect(markup).toContain(`aria-label="${p.label.replace(/’/g, "’")}"`);
      expect(words(markup)).toContain(`${p.name} ${p.line}`);
    }
  });

  it("has a table with the same facts as the picture: everyone's first year, papers and themes", () => {
    const page = pageOf("community");
    const body = page.body as CommunityView;
    const markup = html(<LandscapeScreen page={page} />);
    const table = markup.slice(markup.indexOf("<table"));
    const said = words(table);
    for (const heading of ["Person", "First paper on record", "Verified papers", "Themes, with papers in each"]) expect(said).toContain(heading);
    expect((table.match(/<tr role="row"/g) ?? []).length).toBe(body.table.length + 1);
    for (const p of body.placed) {
      const row = body.table.find((r) => r.id === p.id)!;
      expect(said).toContain(`${p.name} ${p.firstYear} ${row.papers} ${row.themes}`);
    }
    expect(words(markup)).toContain("The same facts as a table, 6 people");
  });

  it("works with no canvas: the page does not depend on one", async () => {
    // jsdom has no canvas: `getContext` answers nothing.
    const { host } = await mount(<LandscapeScreen page={pageOf("community")} />);
    expect(host.querySelectorAll("canvas").length).toBe(6);
    expect(host.querySelectorAll("canvas[data-drawn]").length).toBe(0);
    expect(host.querySelectorAll("tbody tr").length).toBe(6);
  });

  it("shows a person with too few papers on the line without a canvas", () => {
    const few = compactRing(buildRing(fixturePublications("theo").slice(0, 4), "x"));
    const page = pageOf<CommunityFacts>("community", { people: [{ id: "x", name: "Theo Shah" }], rings: new Map([["x", few]]) });
    const markup = html(<LandscapeScreen page={page} />);
    expect(markup).not.toContain("<canvas");
    expect(markup).toContain("Too few papers are indexed to draw a ring.");
    expect(words(markup)).toContain("so no themes are drawn");
  });

  it("says why there is no picture, and draws no table of nothing", () => {
    const markup = html(<LandscapeScreen page={pageOf<CommunityFacts>("community", { people: null })} />);
    expect(words(markup)).toContain("The directory could not be read, so there is nobody to place.");
    expect(markup).not.toContain("<table");
    expect(markup).not.toContain("<canvas");
  });

  it("draws a small ring without year labels, one stroke for each paper", () => {
    const ring = expandRing(compactRing(buildRing(fixturePublications("maya"), FIXTURE_PEOPLE[0]!.id)));
    const draw = (small: boolean) => {
      let strokes = 0;
      let labels = 0;
      let arc = false;
      const c = {
        setTransform: () => undefined,
        clearRect: () => undefined,
        setLineDash: () => undefined,
        beginPath: () => void (arc = false),
        arc: () => void (arc = true),
        moveTo: () => undefined,
        lineTo: () => undefined,
        stroke() {
          if (arc && (this as { lineWidth: number }).lineWidth >= 1.1) strokes += 1;
        },
        fillRect: () => undefined,
        fillText: () => void (labels += 1),
        lineWidth: 1,
        strokeStyle: "",
        fillStyle: "",
        font: "",
        textAlign: "",
        lineCap: "",
      };
      const canvas = document.createElement("canvas");
      Object.defineProperty(canvas, "clientWidth", { value: 76 });
      Object.defineProperty(canvas, "clientHeight", { value: 76 });
      canvas.getContext = (() => c) as unknown as typeof canvas.getContext;
      expect(drawRing(canvas, ring, { small })).toBe(true);
      return { strokes, labels };
    };
    const small = draw(true);
    expect(small.labels).toBe(0);
    expect(small.strokes).toBeGreaterThanOrEqual(ring.dashes.length);
    expect(draw(false).labels).toBeGreaterThan(0);
  });
});

describe("themes in sight", () => {
  it("is a table: a row for each theme, a column for each month, the opportunities in the cells", () => {
    const page = pageOf("themes");
    const body = page.body as ThemesView;
    const markup = html(<LandscapeScreen page={page} />);
    const said = words(markup);
    for (const m of body.months) expect(markup).toContain(`>${m.word}</th>`);
    const shown = body.rows.slice(0, THEME_STEP);
    expect((markup.match(/<th role="rowheader"/g) ?? []).length).toBe(shown.length);
    for (const row of shown) {
      expect(said).toContain(row.theme);
      for (const n of row.cells.flat()) expect(markup).toContain(`href="${n.href}"`);
    }
    expect(said).toContain("Prospera does not record which theme a match rests on");
    // An empty cell says so to a screen reader, and is not a bare dot.
    expect(markup).toContain('<span class="sr-only">None</span>');
  });

  it("shows the first themes, and the rest on request", async () => {
    const page = pageOf("themes");
    const body = page.body as ThemesView;
    expect(body.rows.length).toBeGreaterThan(THEME_STEP);
    const { host } = await mount(<LandscapeScreen page={page} />);
    expect(host.querySelectorAll("tbody tr").length).toBe(THEME_STEP);
    await click(named(host, `Show all ${body.rows.length} themes`));
    expect(host.querySelectorAll("tbody tr").length).toBe(body.rows.length);
    expect(named(host, /^Show all/)).toBeUndefined();
  });

  it("says why there is nothing, with the caption still there", () => {
    const said = words(html(<LandscapeScreen page={pageOf<ThemesFacts>("themes", { matching: "not_set_up" })} />));
    expect(said).toContain("Matching is not set up for this team, so nobody is in range for anything.");
    expect(said).toContain("Each row is a theme");
  });
});

describe("award years", () => {
  it("is a table of people and years, with the year in words beside the mark", () => {
    const page = pageOf("awards");
    const body = page.body as AwardsView;
    const markup = html(<LandscapeScreen page={page} />);
    const said = words(markup);
    expect(said).toContain("The last year each person’s most recent award shows on record. It does not say when funding ends.");
    for (const r of body.rows) expect(said).toContain(`${r.name} ${r.word}`);
    // The strip repeats the year as a picture, so it is hidden from a screen reader: the year cell says it.
    expect((markup.match(/<td aria-hidden="true"/g) ?? []).length).toBe(body.rows.length * body.years.length);
    expect((markup.match(/bg-orbit-mint/g) ?? []).length).toBe(body.rows.length);
  });

  it("says none on record in words, and marks an earlier year as earlier", () => {
    const page = pageOf("awards", { people: [{ id: "a", name: "Maya Chen", lastFundedYear: null }, { id: "b", name: "Eli Navarro", lastFundedYear: 2019 }] });
    const markup = html(<LandscapeScreen page={page} />);
    expect(words(markup)).toContain("Maya Chen None on record");
    expect(words(markup)).toContain("Eli Navarro 2019 earlier");
    expect(markup).not.toContain("bg-orbit-mint");
  });
});

describe("gaps", () => {
  it("lists the people nobody has written to and the opportunities with nobody in range, as two lists", () => {
    const page = pageOf("gaps");
    const body = page.body as GapsView;
    const markup = html(<LandscapeScreen page={page} />);
    const said = words(markup);
    expect(said).toContain("Nobody has written to them yet");
    expect(said).toContain("Opportunities with nobody in range");
    for (const r of body.people.rows) {
      expect(said).toContain(`${r.name} ${r.open}`);
      expect(markup).toContain(`href="${r.href}"`);
    }
    expect(said).toContain("Beta cell stress and resilience Assessed. Nobody came out in range. Sponsor date Apr 26");
    expect(said).toContain("1 watched opportunity has not been assessed yet. That is not the same as nobody in range.");
    expect(markup).toContain('href="/orbit/opportunities?view=unmatched"');
    expect(markup).not.toContain("<canvas");
  });

  it("shows the first people of a long list, and the rest on request", async () => {
    const many = Array.from({ length: GAP_STEP + 5 }, (_, i) => ({ id: `p-${i}`, name: `Person ${String(i).padStart(2, "0")}` }));
    const { host } = await mount(<LandscapeScreen page={pageOf<GapsFacts>("gaps", { people: many, written: new Set() })} />);
    const list = host.querySelector("section ul")!;
    expect(list.querySelectorAll("li").length).toBe(GAP_STEP);
    expect(text(host)).toContain(`${GAP_STEP + 5} people`);
    await click(named(host, `Show all ${GAP_STEP + 5}`));
    expect(list.querySelectorAll("li").length).toBe(GAP_STEP + 5);
  });

  it("says what could not be read, in each list on its own", () => {
    const said = words(html(<LandscapeScreen page={pageOf<GapsFacts>("gaps", { written: null, watched: null })} />));
    expect(said).toContain("The messages on record could not be read, so nobody is listed.");
    expect(said).toContain("The watched opportunities could not be read.");
  });
});
