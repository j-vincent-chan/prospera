/**
 * @vitest-environment jsdom
 *
 * The Research section of the redesigned profile: the overview, the
 * fingerprint beside the theme list, one opened theme for both and for the
 * papers, the three sets of papers, and the "Supports" lines. Every person,
 * paper and notice here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

// The fingerprint draws on a canvas, which jsdom has not got. What it is asked to draw, and what it would report, are kept here.
const canvas = vi.hoisted(() => ({ input: null as null | { theme: number | null; who: number }, pick: null as null | ((at: { kind: "theme"; k: number }) => void) }));
vi.mock("@/components/orbit/people/atlas-canvas", () => ({
  AtlasCanvas: (props: { input: { theme: number | null; who: number }; label: string; onPick?: (at: { kind: "theme"; k: number }) => void }) => {
    canvas.input = props.input;
    canvas.pick = props.onPick ?? null;
    return <div role="img" aria-label={props.label} data-atlas-canvas="print" />;
  },
}));

import type { ReactElement } from "react";
import type { PaperWords } from "@/components/orbit/people/paper-list";
import { PersonResearch } from "@/components/orbit/people/person-research";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildPerson } from "@/lib/orbit/people/model";
import { buildPapers, listedNotices, type PapersView } from "@/lib/orbit/people/papers";
import { ownFunding } from "@/lib/orbit/people/profile";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { chapterPapers, type ChapterPapers } from "@/lib/orbit/people/chapters";
import { buildResearch } from "@/lib/orbit/people/research";
import { said } from "@/components/orbit/__support__/said";

function facts(key: string) {
  const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
  const research = buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record: withProfileColors(fixtureResearch(who.id)!) });
  const stored = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
  const raise = groupToRaise({ firstName: page.firstName, today: FIXTURE_TODAY, rows: page.open.rows, general: stored.general, funding: ownFunding(research.grants.rows, FIXTURE_TODAY), grants: research.grants.rows });
  const listed = listedNotices(raise, stored.cites);
  return { page, research, listed, papers: buildPapers({ research, listed, firstName: page.firstName }) };
}

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    canvas.input = null;
    canvas.pick = null;
  });
  await act(async () => root.render(child));
  return host;
}
const show = (key: string, over?: (p: PapersView) => PapersView) => {
  const f = facts(key);
  return mount(<PersonResearch research={f.research} papers={over ? over(f.papers) : f.papers} firstName={f.page.firstName} />).then((host) => ({ host, ...f }));
};

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const click = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const type = (el: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const paperIds = (host: ParentNode) => Array.from(host.querySelectorAll("[data-paper]")).map((r) => r.getAttribute("data-paper")!);
const setButton = (host: ParentNode, id: string) => host.querySelector<HTMLElement>(`[data-set="${id}"]`);
const papersHead = (host: ParentNode) => text(host.querySelector("#profile-papers-head"));
const papersLine = (host: ParentNode) => text(host.querySelector("[data-papers-line]"));
const listButton = (host: ParentNode, k: number) => host.querySelector<HTMLElement>(`[data-theme-row="${k}"] button`)!;
/** The themes whose row in the list is marked as open. */
const pressed = (host: ParentNode) => Array.from(host.querySelectorAll('[data-theme-row]:has(button[aria-pressed="true"])')).map((li) => Number(li.getAttribute("data-theme-row")));
/** Everything an opened theme changes, to compare one way of opening with another. */
const state = (host: ParentNode) => ({ list: pressed(host), label: Array.from(host.querySelectorAll('[data-fingerprint-theme][aria-pressed="true"]')).map(text), drawn: canvas.input?.theme ?? null, chapter: host.querySelector("[data-chapter]")?.getAttribute("data-chapter") ?? null, head: papersHead(host), papers: paperIds(host) });
const OWN: PaperWords = { first: "Behind your opportunities", led: "Papers you led", part: "Your part", supports: "Supports your case for" };

describe("the Research section", () => {
  it("opens with the overview, then the themes with the fingerprint beside the list, then the papers", async () => {
    const { host, research } = await show("maya");
    expect(Array.from(host.querySelectorAll("h2")).map(text)).toEqual(["Research overview", "Research themes", "Papers"]);
    expect(text(host.querySelector("[data-themes-count]"))).toBe(research.research.count);
    // The fingerprint comes first, which is the left where there is room for two columns, and the list follows it.
    const drawing = host.querySelector("[data-atlas-canvas]")!;
    const list = host.querySelector('ul[aria-label="Themes"]')!;
    expect(drawing.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(canvas.input).toMatchObject({ theme: null, who: 0 });
    expect(text(host.querySelector("[data-readout]"))).toBe("Rings are years, the oldest at the centre. Brighter dashes are papers Maya led.");
    // Each theme is one row, and the whole row opens it.
    const rows = Array.from(list.querySelectorAll("li"));
    expect(rows.map((li) => li.querySelectorAll("button").length)).toEqual(rows.map(() => 1));
    for (const [i, row] of research.research.rows.entries()) {
      const words = text(rows[i]);
      expect(words.startsWith(row.name)).toBe(true);
      expect(words).toContain(row.line);
      expect(words).toMatch(new RegExp(`${row.papers} papers,\\s*${row.led ? `${row.led} led` : "none led"}$`));
      expect(rows[i]!.querySelector("button")!.getAttribute("aria-expanded")).toBe("false");
    }
    // The papers keep the place an older address leads to.
    expect(host.querySelector("#profile-papers")).not.toBeNull();
  });

  it("says a model wrote the overview, quietly, under it", async () => {
    const { host, research } = await show("maya");
    const overview = research.research.overview!;
    const section = host.querySelector('[data-research-overview="ai"]')!;
    expect(text(section.querySelector("h2 + p"))).toBe(overview.text);
    const from = section.querySelector("[data-overview-from]")!;
    expect(said(from)).toBe("AI-generated summary, based on Maya’s publications.");
    expect(text(from.querySelector('[role="tooltip"]'))).toBe(`Written by ${overview.model} on Dec 18, 2026. Maya has not reviewed it.`);
    expect(text(host)).not.toMatch(/unreviewed draft/i);
  });

  it("shows the record's own paragraph, with where it came from, where no overview was written, and no section where there is neither", async () => {
    const { host, research } = await show("eli");
    expect(research.research.overview!.source).toBe("publications");
    const section = host.querySelector('[data-research-overview="publications"]')!;
    expect(text(section.querySelector("h2 + p"))).toBe(research.research.overview!.text);
    expect(said(section.querySelector("[data-overview-from]"))).toBe("Written by Atlas from their accepted papers.");
    expect(text(section)).not.toMatch(/AI-generated/);

    const f = facts("maya");
    const none = await mount(<PersonResearch research={{ ...f.research, research: { ...f.research.research, overview: null } }} papers={f.papers} firstName={f.page.firstName} />);
    expect(none.querySelector("[data-research-overview]")).toBeNull();
    expect(Array.from(none.querySelectorAll("h2")).map(text)).toEqual(["Research themes", "Papers"]);
  });

  it("opens a theme from the list: its row is marked, the fingerprint draws it alone and the papers are that theme's, until it is closed", async () => {
    const { host, research, papers } = await show("maya");
    const theme = research.research.rows[1]!;
    await click(listButton(host, theme.k));
    expect(pressed(host)).toEqual([theme.k]);
    expect(listButton(host, theme.k).getAttribute("aria-expanded")).toBe("true");
    expect(canvas.input?.theme).toBe(theme.k);
    expect(papersHead(host)).toBe(`Papers in ${theme.name}`);
    expect(host.querySelector("[data-papers-scope]")!.getAttribute("data-papers-scope")).toBe("theme");
    await click(setButton(host, "all"));
    const inTheme = papers.rows.filter((r) => r.themeK === theme.k);
    expect(text(setButton(host, "all"))).toBe(`All${inTheme.length}`);
    expect(paperIds(host)).toEqual(inTheme.slice(0, 50).map((r) => r.pmid));
    expect(papersLine(host)).toBe(`${inTheme.length} papers, the newest first.`);
    // A theme's papers do not each repeat the theme's name.
    expect(host.querySelector("[data-paper-theme]")).toBeNull();

    await click(listButton(host, theme.k));
    expect(pressed(host)).toEqual([]);
    expect(canvas.input?.theme).toBeNull();
    expect(papersHead(host)).toBe("Papers");
    expect(host.querySelector("[data-papers-scope]")!.getAttribute("data-papers-scope")).toBe("all");
  });

  it("does the same thing whether a theme is opened in the list, in the fingerprint or on its label", async () => {
    const { host, research } = await show("maya");
    const k = research.research.rows[2]!.k;

    await click(listButton(host, k));
    const fromList = state(host);
    expect(fromList).toMatchObject({ list: [k], drawn: k, chapter: String(k) });
    await click(listButton(host, k));
    const cleared = state(host);
    expect(cleared).toMatchObject({ list: [], drawn: null, chapter: null });

    await act(async () => canvas.pick!({ kind: "theme", k }));
    expect(state(host)).toEqual(fromList);
    await act(async () => canvas.pick!({ kind: "theme", k }));
    expect(state(host)).toEqual(cleared);

    await click(host.querySelector(`[data-fingerprint-theme="${k}"]`));
    expect(state(host)).toEqual(fromList);
    await click(host.querySelector(`[data-fingerprint-theme="${k}"]`));
    expect(state(host)).toEqual(cleared);
  });

  it("opens on the papers to read first, the cited ones before the recent ones, each saying its theme", async () => {
    const { host, papers } = await show("maya");
    expect(setButton(host, "first")!.getAttribute("aria-pressed")).toBe("true");
    expect(text(setButton(host, "first"))).toBe(`Read these first${papers.first.length}`);
    expect(text(setButton(host, "led"))).toBe(`Led${papers.counts.led}`);
    expect(text(setButton(host, "all"))).toBe(`All${papers.counts.all}`);
    expect(paperIds(host)).toEqual(papers.first.map((r) => r.pmid));
    expect(papersLine(host)).toBe(papers.firstLine);
    const rows = Array.from(host.querySelectorAll("[data-paper]"));
    const recentFrom = papers.first.findIndex((r) => r.recent);
    expect(recentFrom).toBeGreaterThan(0);
    rows.forEach((row, i) => {
      expect(row.querySelector("[data-supports]") != null).toBe(i < recentFrom);
      expect(text(row.querySelector("[data-paper-theme]"))).toContain(papers.first[i]!.theme);
    });
    // Three columns: the theme is said under the title, and nothing is filtered by dropdown.
    expect(Array.from(host.querySelectorAll("th")).map(text)).toEqual(["Year", "Paper", "Maya’s part"]);
    expect(host.querySelector("select")).toBeNull();
    // A handful of papers needs no search.
    expect(host.querySelector("[data-papers-find]")).toBeNull();
  });

  it("says Supports only on a paper a listed notice’s answer cites, and links each notice", async () => {
    const { host, papers, listed } = await show("maya");
    await click(setButton(host, "all"));
    const cited = new Set(listed.flatMap((n) => n.pmids));
    for (const row of Array.from(host.querySelectorAll("[data-paper]"))) expect(row.querySelector("[data-supports]") != null).toBe(cited.has(row.getAttribute("data-paper")!));

    const top = papers.first[0]!;
    const line = host.querySelector(`[data-paper="${top.pmid}"] [data-supports]`)!;
    expect(text(line)).toBe(`Supports: ${top.supports.map((s) => s.short).join(", ")}`);
    const links = Array.from(line.querySelectorAll("a"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(top.supports.map((s) => s.href));
    for (const [i, a] of links.entries()) {
      const notice = listed.find((n) => n.opportunityId === top.supports[i]!.opportunityId)!;
      expect(notice.pmids).toContain(top.pmid);
      expect(a.getAttribute("title")).toBe(notice.title);
    }
  });

  it("names three notices and counts the rest", async () => {
    const more = (p: PapersView): PapersView => ({ ...p, first: p.first.map((r, i) => (i === 0 ? { ...r, supportsMore: 2 } : r)) });
    const { host, papers } = await show("maya", more);
    const line = host.querySelector(`[data-paper="${papers.first[0]!.pmid}"] [data-supports]`)!;
    expect(line.querySelectorAll("a")).toHaveLength(3);
    expect(text(line)).toMatch(/ and 2 more$/);
  });

  it("shows the papers they led, and all of them fifty at a time", async () => {
    const { host, papers } = await show("maya");
    await click(setButton(host, "led"));
    const led = papers.rows.filter((r) => r.led);
    expect(setButton(host, "led")!.getAttribute("aria-pressed")).toBe("true");
    expect(paperIds(host)).toEqual(led.slice(0, 50).map((r) => r.pmid));

    await click(setButton(host, "all"));
    expect(papersHead(host)).toBe("Papers");
    expect(papersLine(host)).toBe(papers.line);
    expect(paperIds(host)).toHaveLength(50);
    const moreButton = Array.from(host.querySelectorAll("button")).find((b) => /^Show \d+ more$/.test(text(b)))!;
    expect(text(moreButton)).toBe(`Show ${Math.min(50, papers.rows.length - 50)} more`);
    expect(text(moreButton.parentElement)).toContain(`Showing 50 of ${papers.rows.length}.`);
    await click(moreButton);
    expect(paperIds(host)).toHaveLength(Math.min(100, papers.rows.length));
  });

  it("finds a paper by a word in a long list, and says the person's part in plain words", async () => {
    const { host, papers } = await show("maya");
    await click(setButton(host, "all"));
    expect(papers.parts).toContain("Senior author");
    expect(text(host)).not.toMatch(/Last author|Sole author|\bRole\b/);
    const search = host.querySelector<HTMLInputElement>("[data-papers-find]")!;
    expect(text(search.closest("label"))).toBe("Find a title, journal, year or PubMed number");
    expect(host.querySelector("[data-papers-status]")).toBeNull();
    await type(search, "2026 annals");
    const want = papers.rows.filter((r) => `${r.title} ${r.journal} ${r.year}`.toLowerCase().includes("2026") && `${r.journal}`.toLowerCase().includes("annals"));
    expect(want.length).toBeGreaterThan(0);
    expect(paperIds(host)).toEqual(want.map((r) => r.pmid));
    expect(text(host.querySelector("[data-papers-status]"))).toBe(`${want.length} ${want.length === 1 ? "paper" : "papers"} found.`);
    await type(search, "no such paper anywhere");
    expect(text(host.querySelector("[data-papers-none]"))).toBe("No paper matches what you typed.");
    // What was typed does not follow into the next theme.
    await click(listButton(host, papers.rows[0]!.themeK));
    await click(setButton(host, "all"));
    expect(host.querySelector<HTMLInputElement>("[data-papers-find]")?.value ?? "").toBe("");
    expect(paperIds(host).length).toBeGreaterThan(0);
  });

  it("starts on all the papers where there is nothing to read first", async () => {
    const none = (p: PapersView): PapersView => ({ ...p, first: [], counts: { ...p.counts, first: 0 }, firstLine: "" });
    const { host, papers } = await show("eli", none);
    expect(setButton(host, "first")).toBeNull();
    expect(setButton(host, "all")!.getAttribute("aria-pressed")).toBe("true");
    expect(papersHead(host)).toBe("Papers");
    expect(paperIds(host)).toHaveLength(Math.min(50, papers.rows.length));
  });

  it.each(["maya", "eli", "sana", "omar", "ines"])("%s: shows no score, no percentage and no guessed pronoun", async (key) => {
    const { host, research } = await show(key);
    await click(setButton(host, "all"));
    if (research.research.rows[0]) await click(listButton(host, research.research.rows[0].k));
    const words = text(host);
    expect(words).not.toMatch(/\d\s?%|\bscore\b|probab/i);
    expect(words).not.toMatch(/\b(she|he|her|his|hers|him)\b/i);
  });
});

describe("a theme opened as a chapter", () => {
  const chapterOf = (host: ParentNode) => host.querySelector<HTMLElement>("[data-chapter]");
  const lit = (host: ParentNode) => Array.from(host.querySelectorAll('[data-dot][data-lit="true"]')).map((d) => d.getAttribute("data-dot")!);
  const WHY: Record<ChapterPapers["why"][number], string> = { behind: "the papers behind the notices in Maya’s list", typical: "the papers Atlas marks as typical of this theme", led: "the newest Maya led" };
  /** Stands in for the browser saying whether the chapter's headline is in view. */
  const watchHeadline = () => {
    const seen: { tell: null | ((away: boolean) => Promise<void>) } = { tell: null };
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (entries: Array<{ isIntersecting: boolean; boundingClientRect: { top: number } }>) => void) {
          seen.tell = (away) => act(async () => cb([{ isIntersecting: !away, boundingClientRect: { top: away ? -80 : 120 } }]));
        }
        observe() {}
        disconnect() {}
      },
    );
    return seen;
  };

  it("is not there until a theme is opened, then opens under the theme list with the theme's papers inside it", async () => {
    const { host, research, papers } = await show("maya");
    expect(chapterOf(host)).toBeNull();
    const row = research.research.rows[0]!;
    const chapter = research.research.chapters.find((c) => c.k === row.k)!;
    await click(listButton(host, row.k));
    const section = chapterOf(host)!;
    expect(section.getAttribute("data-chapter")).toBe(String(row.k));
    expect(host.querySelector('ul[aria-label="Themes"]')!.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.contains(host.querySelector("#profile-papers"))).toBe(true);
    expect(host.querySelectorAll("#profile-papers")).toHaveLength(1);
    // The theme is named once, as the chapter's headline.
    expect(Array.from(section.querySelectorAll("h3")).map(text)).toEqual([row.name]);
    expect(text(section.querySelector("[data-chapter-facts]"))).toBe(`${row.papers} papers, ${chapter.span}. Maya led ${row.led}.`);
    // The paragraph is the record's own, and says where it came from.
    expect(text(section.querySelector("[data-chapter-overview]"))).toBe(chapter.overview);
    expect(text(section)).toContain("Atlas wrote this from the subjects of these papers.");
    // One dot for each dated, counted paper of the theme, all lit while no sub-theme is chosen.
    const mine = papers.rows.filter((r) => r.themeK === row.k && !r.note && r.year != null);
    expect(section.querySelectorAll("[data-dot]").length).toBe(mine.length);
    expect(lit(section).length).toBe(mine.length);
    expect(text(section.querySelector("figcaption"))).toContain("Each dot is one paper, stacked by year.");
    // The list starts with the few the rule picks, in the rule's order, and says why those.
    const shown = chapterPapers(chapter, papers.rows, null);
    expect(papersHead(section)).toBe(`Papers in ${row.name}`);
    expect(text(setButton(section, "first"))).toBe(`Start here${shown.first.length}`);
    expect(setButton(section, "first")!.getAttribute("aria-pressed")).toBe("true");
    expect(paperIds(section)).toEqual(shown.first.map((r) => r.pmid));
    const why = shown.why.map((w) => WHY[w]).join(", then ");
    expect(papersLine(section)).toBe(`${why[0]!.toUpperCase()}${why.slice(1)}.`);
    expect(text(setButton(section, "led"))).toBe(`Led${papers.rows.filter((r) => r.themeK === row.k && r.led).length}`);
  });

  it("pins the row of themes only once the headline has scrolled away, keeps every theme one press away, and closes", async () => {
    const seen = watchHeadline();
    const { host, research } = await show("maya");
    const [first, second] = research.research.rows;
    await click(listButton(host, first!.k));
    expect(host.querySelector("[data-chapter-bar]")).toBeNull();
    expect(host.querySelector("[data-chapter-tab]")).toBeNull();

    await seen.tell!(true);
    const bar = host.querySelector("[data-chapter-bar]")!;
    const tabs = Array.from(bar.querySelectorAll<HTMLElement>("[data-chapter-tab]"));
    expect(tabs.map((t) => text(t))).toEqual(research.research.rows.map((r) => `${r.name}${r.papers}`));
    expect(tabs.filter((t) => t.getAttribute("aria-pressed") === "true").map((t) => t.getAttribute("data-chapter-tab"))).toEqual([String(first!.k)]);
    expect(bar.parentElement!.className).toMatch(/\bsticky\b/);

    await click(host.querySelector(`[data-chapter-tab="${second!.k}"]`));
    expect(chapterOf(host)!.getAttribute("data-chapter")).toBe(String(second!.k));
    // It is the one choice the list, the fingerprint and the papers share.
    expect(pressed(host)).toEqual([second!.k]);
    expect(canvas.input?.theme).toBe(second!.k);
    expect(papersHead(host)).toBe(`Papers in ${second!.name}`);

    await seen.tell!(false);
    expect(host.querySelector("[data-chapter-bar]")).toBeNull();

    await click(host.querySelector("[data-chapter-close]"));
    expect(chapterOf(host)).toBeNull();
    expect(pressed(host)).toEqual([]);
    expect(papersHead(host)).toBe("Papers");
  });

  it("lights a sub-theme's papers in the picture and narrows the list to them, until the whole theme is asked for again", async () => {
    const { host, research, papers } = await show("maya");
    const chapter = research.research.chapters.find((c) => c.subjects.length > 0)!;
    const row = research.research.rows.find((r) => r.k === chapter.k)!;
    await click(listButton(host, row.k));
    const section = chapterOf(host)!;
    const pills = Array.from(section.querySelectorAll<HTMLElement>("[data-subtheme]"));
    expect(pills.map((p) => text(p))).toEqual(chapter.subjects.map((s) => `${s.name}${s.papers}`));
    expect(text(section.querySelector("[data-subtheme-readout]"))).toBe("");

    await click(pills[0]);
    const sub = chapter.subjects[0]!;
    const tagged = papers.rows.filter((r) => r.themeK === row.k && !r.note && (chapter.tags[r.pmid] ?? []).includes(0));
    expect(pills[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(text(section.querySelector("[data-subtheme-readout]"))).toBe(`${sub.note ? `${sub.note} ` : ""}${sub.papers} of the ${row.papers} papers in this theme, lit below and listed under the chapter.`);
    expect(lit(section).sort()).toEqual(tagged.filter((r) => r.year != null).map((r) => r.pmid).sort());
    expect(section.querySelectorAll("[data-dot]").length).toBeGreaterThan(lit(section).length);
    expect(papersHead(section)).toBe(`Papers on ${sub.name}`);
    expect(section.querySelector("[data-papers-scope]")!.getAttribute("data-papers-scope")).toBe("subject");
    expect(papersLine(section)).toBe(`${tagged.length} papers of the ${row.papers} in ${row.name}. Show the whole theme`);
    // A sub-theme has no few to start with: it lists all of its papers.
    expect(setButton(section, "first")).toBeNull();
    expect(setButton(section, "all")!.getAttribute("aria-pressed")).toBe("true");
    expect(paperIds(section)).toEqual(tagged.slice(0, 50).map((r) => r.pmid));

    await click(section.querySelector("[data-subtheme-clear]"));
    expect(pills[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(papersHead(section)).toBe(`Papers in ${row.name}`);
    expect(setButton(section, "first")!.getAttribute("aria-pressed")).toBe("true");
    expect(paperIds(section)).toEqual(chapterPapers(chapter, papers.rows, null).first.map((r) => r.pmid));
    // Pressing a chosen sub-theme again lets go of it too.
    await click(pills[1]);
    await click(pills[1]);
    expect(section.querySelectorAll('[data-subtheme][aria-pressed="true"]').length).toBe(0);
  });

  it("starts another theme with no sub-theme chosen", async () => {
    const { host, research } = await show("maya");
    const withSubs = research.research.chapters.filter((c) => c.subjects.length > 0);
    await click(listButton(host, withSubs[0]!.k));
    await click(chapterOf(host)!.querySelector("[data-subtheme]"));
    await click(listButton(host, withSubs[1]!.k));
    expect(chapterOf(host)!.getAttribute("data-chapter")).toBe(String(withSubs[1]!.k));
    expect(chapterOf(host)!.querySelectorAll('[data-subtheme][aria-pressed="true"]').length).toBe(0);
    expect(papersHead(host)).toBe(`Papers in ${research.research.rows.find((r) => r.k === withSubs[1]!.k)!.name}`);
  });

  it("opens a theme it overlaps with, and names what the two have in common", async () => {
    const { host, research } = await show("maya");
    const chapter = research.research.chapters.find((c) => c.related.length > 0)!;
    await click(listButton(host, chapter.k));
    const rel = chapter.related[0]!;
    const link = chapterOf(host)!.querySelector<HTMLElement>(`[data-related="${rel.k}"]`)!;
    const name = research.research.rows.find((r) => r.k === rel.k)!.name;
    expect(text(link)).toBe(name);
    expect(text(link.closest("li"))).toBe(`${name}${rel.shared}`);
    await click(link);
    expect(chapterOf(host)!.getAttribute("data-chapter")).toBe(String(rel.k));
    expect(pressed(host)).toEqual([rel.k]);
  });

  it("shows the written questions and findings side by side, each naming its papers, and says once that a model wrote them", async () => {
    const { host, research, papers } = await show("maya");
    const chapter = research.research.chapters.find((c) => c.written && c.written.findings.length > 0)!;
    const written = chapter.written!;
    await click(listButton(host, chapter.k));
    const section = chapterOf(host)!;
    const questions = section.querySelector("[data-chapter-questions]")!;
    expect(text(questions.querySelector("h4"))).toBe("Questions the work asks");
    expect(Array.from(questions.querySelectorAll("ol > li")).map((li) => text(li.querySelector("p")))).toEqual(written.questions.map((q) => q.text));
    // Each question names the papers it rests on: the year is shown, the journal and title are a hover away.
    const paper = (pmid: string) => papers.rows.find((r) => r.pmid === pmid)!;
    const named = (pmid: string) => `${[paper(pmid).journal, paper(pmid).year].filter(Boolean).join(", ")}: ${paper(pmid).title}`;
    const sources = Array.from(questions.querySelectorAll("ol > li")).map((li) => Array.from(li.querySelectorAll("[title]")));
    expect(sources.map((list) => list.map((a) => a.getAttribute("title")))).toEqual(written.questions.map((q) => q.pmids.map(named)));
    expect(sources.map((list) => list.map(text))).toEqual(written.questions.map((q) => q.pmids.map((id) => String(paper(id).year))));

    const findings = section.querySelector("[data-chapter-findings]")!;
    expect(text(findings.querySelector("h4"))).toBe("What it has found");
    expect(Array.from(findings.querySelectorAll("[data-chapter-finding]")).map((li) => li.getAttribute("data-chapter-finding"))).toEqual(written.findings.map((f) => f.pmid));
    const first = findings.querySelector("[data-chapter-finding]")!;
    expect(text(first)).toContain(written.findings[0]!.text);
    expect(text(first)).toContain(`Why it matters: ${written.findings[0]!.matters}`);
    expect(text(first)).toContain(`${paper(written.findings[0]!.pmid).journal}, ${paper(written.findings[0]!.pmid).year}`);
    // One quiet line for both, with who wrote them and when behind its "?".
    const line = section.querySelector("[data-chapter-written]")!;
    expect(said(line)).toBe("AI-generated questions and findings, based on the papers named.");
    expect(text(line.querySelector('[role="tooltip"]'))).toBe(`Written by ${written.model} on Dec 18, 2026, from the titles and abstracts of this theme’s papers. Maya has not reviewed them.`);
    expect(text(section)).not.toMatch(/unreviewed draft/i);
    // Questions, then findings, then the theme's papers.
    expect(questions.compareDocumentPosition(findings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(findings.compareDocumentPosition(section.querySelector("#profile-papers")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows neither section for a theme nothing was written for, and questions alone where the person led nothing", async () => {
    const { host, research } = await show("maya");
    const none = research.research.chapters.find((c) => !c.written)!;
    await click(listButton(host, none.k));
    expect(chapterOf(host)!.querySelector("[data-chapter-questions]")).toBeNull();
    expect(chapterOf(host)!.querySelector("[data-chapter-findings]")).toBeNull();
    expect(chapterOf(host)!.querySelector("[data-chapter-written]")).toBeNull();
    const only = research.research.chapters.find((c) => c.written && !c.written.findings.length)!;
    await click(listButton(host, only.k));
    expect(chapterOf(host)!.querySelector("[data-chapter-questions]")).not.toBeNull();
    expect(chapterOf(host)!.querySelector("[data-chapter-findings]")).toBeNull();
    expect(said(chapterOf(host)!.querySelector("[data-chapter-written]"))).toBe("AI-generated questions, based on the papers named.");
  });

  it("speaks to the person on their own page", async () => {
    const f = facts("maya");
    const host = await mount(<PersonResearch research={f.research} papers={f.papers} firstName="You" own={OWN} />);
    expect(said(host.querySelector("[data-overview-from]"))).toBe("AI-generated summary, based on your publications.");
    expect(text(host.querySelector('[data-overview-from] [role="tooltip"]'))).toMatch(/You have not reviewed it\.$/);
    expect(text(host.querySelector("[data-readout]"))).toMatch(/papers you led\.$/);
    expect(text(setButton(host, "first"))).toBe(`Behind your opportunities${f.papers.first.length}`);
    const row = f.research.research.rows[0]!;
    await click(listButton(host, row.k));
    const section = chapterOf(host)!;
    expect(text(section.querySelector("[data-chapter-facts]"))).toContain(`You led ${row.led}.`);
    expect(text(section.querySelector('[data-chapter-written] [role="tooltip"]'))).toMatch(/You have not reviewed them\.$/);
    expect(papersLine(section)).toMatch(/your list|you led/);
    expect(Array.from(section.querySelectorAll("th")).map(text)).toEqual(["Year", "Paper", "Your part"]);
    expect(text(host)).not.toMatch(/You’s|\bYou has\b/);
  });
});
