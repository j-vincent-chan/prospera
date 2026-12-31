/**
 * @vitest-environment jsdom
 *
 * The Research section of the redesigned profile: the fingerprint beside
 * the theme list, one selected theme for both and for the papers, the three
 * sets of papers, and the "Supports" lines. Every person, paper and notice
 * here is invented.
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
import { chapterPapers } from "@/lib/orbit/people/chapters";
import { buildResearch } from "@/lib/orbit/people/research";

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
const change = (el: HTMLSelectElement | HTMLInputElement, value: string) =>
  act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
const paperIds = (host: ParentNode) => Array.from(host.querySelectorAll("[data-paper]")).map((r) => r.getAttribute("data-paper")!);
const status = (host: ParentNode) => text(host.querySelector("[data-papers-status]"));
const setButton = (host: ParentNode, id: string) => host.querySelector<HTMLElement>(`[data-set="${id}"]`);
const listButton = (host: ParentNode, k: number) => host.querySelector<HTMLElement>(`[data-theme-row="${k}"] button`)!;
const pressed = (host: ParentNode) => Array.from(host.querySelectorAll('[data-theme-row] button[aria-pressed="true"]')).map(text);
/** Everything a selected theme changes, to compare one way of selecting with another. */
const state = (host: ParentNode) => ({ list: pressed(host), label: Array.from(host.querySelectorAll('[data-fingerprint-theme][aria-pressed="true"]')).map(text), drawn: canvas.input?.theme ?? null, filter: host.querySelector<HTMLSelectElement>('[data-filter="theme"]')!.value, papers: paperIds(host), status: status(host), readout: text(host.querySelector("[data-readout]")) });

describe("the Research section", () => {
  it("puts the fingerprint beside the theme list, under one heading and today’s sentence", async () => {
    const { host, research } = await show("maya");
    expect(Array.from(host.querySelectorAll("h2")).map(text)).toEqual(["Themes over time", "Read these first"]);
    expect(text(host.querySelector("#profile-themes")!.nextElementSibling)).toBe(research.research.sentence);
    // The fingerprint comes first, which is the left where there is room for two columns, and the list follows it.
    const drawing = host.querySelector("[data-atlas-canvas]")!;
    const list = host.querySelector('ul[aria-label="Themes"]')!;
    expect(drawing.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(canvas.input).toMatchObject({ theme: null, who: 0 });
    const rows = Array.from(list.querySelectorAll("li"));
    expect(rows.map((li) => text(li.querySelector("button")))).toEqual(research.research.rows.map((r) => r.name));
    const top = research.research.rows[0]!;
    expect(text(rows[0])).toContain(`${top.papers} papers, ${top.led} led`);
    expect(text(rows[0])).toContain(top.line);
    // The papers keep the place an older address leads to.
    expect(host.querySelector("#profile-papers")).not.toBeNull();
  });

  it("filters the papers to a theme selected in the list, and shows every theme when it is selected again", async () => {
    const { host, research, papers } = await show("maya");
    const theme = research.research.rows[1]!;
    await click(setButton(host, "all"));
    await click(listButton(host, theme.k));
    expect(pressed(host)).toEqual([theme.name]);
    expect(canvas.input?.theme).toBe(theme.k);
    const inTheme = papers.rows.filter((r) => r.themeK === theme.k);
    expect(status(host)).toBe(`Showing ${Math.min(50, inTheme.length)} of ${inTheme.length} papers in ${theme.name}.`);
    expect(paperIds(host)).toEqual(inTheme.slice(0, 50).map((r) => r.pmid));
    expect(text(host.querySelector("[data-readout]"))).toBe(`${theme.name} is selected. Its chapter is open below, and the papers show only this theme. Select it again to show every theme.`);

    await click(listButton(host, theme.k));
    expect(pressed(host)).toEqual([]);
    expect(canvas.input?.theme).toBeNull();
    expect(status(host)).toBe(`Showing 50 of ${papers.rows.length} papers.`);
  });

  it("does the same thing whether a theme is selected in the list, in the fingerprint, on its label or in the filter", async () => {
    const { host, research } = await show("maya");
    const k = research.research.rows[2]!.k;

    await click(listButton(host, k));
    const fromList = state(host);
    expect(fromList.list).toEqual([research.research.rows[2]!.name]);
    expect(fromList.drawn).toBe(k);
    await click(listButton(host, k));
    const cleared = state(host);

    await act(async () => canvas.pick!({ kind: "theme", k }));
    expect(state(host)).toEqual(fromList);
    await act(async () => canvas.pick!({ kind: "theme", k }));
    expect(state(host)).toEqual(cleared);

    await click(host.querySelector(`[data-fingerprint-theme="${k}"]`));
    expect(state(host)).toEqual(fromList);
    await click(host.querySelector("[data-every-theme]"));
    expect(state(host)).toEqual(cleared);

    await change(host.querySelector<HTMLSelectElement>('[data-filter="theme"]')!, String(k));
    expect(state(host)).toEqual(fromList);
  });

  it("opens on the papers to read first, the cited ones before the recent ones", async () => {
    const { host, papers } = await show("maya");
    expect(setButton(host, "first")!.getAttribute("aria-pressed")).toBe("true");
    expect(text(setButton(host, "first"))).toBe(`Read these first${papers.first.length}`);
    expect(text(setButton(host, "led"))).toBe(`Led${papers.counts.led}`);
    expect(text(setButton(host, "all"))).toBe(`All${papers.counts.all}`);
    expect(paperIds(host)).toEqual(papers.first.map((r) => r.pmid));
    expect(text(host.querySelector("#profile-papers-head")!.nextElementSibling)).toBe("The papers behind the notices in Maya’s list, then the newest paper Maya led in each theme.");
    const rows = Array.from(host.querySelectorAll("[data-paper]"));
    const recentFrom = papers.first.findIndex((r) => r.recent);
    expect(recentFrom).toBeGreaterThan(0);
    rows.forEach((row, i) => {
      expect(row.querySelector("[data-supports]") != null).toBe(i < recentFrom);
      expect(text(row.querySelector("[data-recent]"))).toBe(i < recentFrom ? "" : "Recent work on this theme");
    });
    expect(Array.from(host.querySelectorAll("th")).map(text)).toEqual(["Year", "Paper", "Theme", "Their part"]);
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
    expect(text(host.querySelector("#profile-papers-head"))).toBe("Papers Maya led");
    const led = papers.rows.filter((r) => r.led);
    expect(status(host)).toBe(`Showing ${Math.min(50, led.length)} of ${led.length} papers.`);
    expect(paperIds(host)).toEqual(led.slice(0, 50).map((r) => r.pmid));
    expect(host.querySelector("[data-recent]")).toBeNull();

    await click(setButton(host, "all"));
    expect(text(host.querySelector("#profile-papers-head"))).toBe("All papers");
    expect(text(host.querySelector("#profile-papers-head")!.nextElementSibling)).toBe(papers.line);
    expect(paperIds(host)).toHaveLength(50);
    const moreButton = Array.from(host.querySelectorAll("button")).find((b) => /^Show \d+ more$/.test(text(b)))!;
    expect(text(moreButton)).toBe(`Show ${papers.rows.length - 50} more`);
    await click(moreButton);
    expect(paperIds(host)).toHaveLength(papers.rows.length);
  });

  it("finds a paper by a word, and filters by their part in plain words", async () => {
    const { host, papers } = await show("maya");
    await click(setButton(host, "all"));
    const part = host.querySelector<HTMLSelectElement>('[data-filter="part"]')!;
    expect(Array.from(part.options).map((o) => o.text)).toEqual(["Any part", ...papers.parts]);
    expect(papers.parts).toContain("Senior author");
    expect(text(host)).not.toMatch(/Last author|Sole author|\bRole\b/);
    await change(part, "Senior author");
    const senior = papers.rows.filter((r) => r.part === "Senior author");
    expect(status(host)).toBe(`Showing ${Math.min(50, senior.length)} of ${senior.length} papers.`);
    for (const row of Array.from(host.querySelectorAll("[data-paper]"))) expect(text(row.querySelector('[data-l="Their part"]'))).toBe("Senior author");

    await change(part, "all");
    const search = host.querySelector<HTMLInputElement>('input[type="text"]')!;
    expect(text(search.closest("label"))).toBe("Find a title, journal, year or PubMed number");
    await change(search, "2026 annals");
    const want = papers.rows.filter((r) => `${r.title} ${r.journal} ${r.year}`.toLowerCase().includes("2026") && `${r.journal}`.toLowerCase().includes("annals"));
    expect(paperIds(host)).toEqual(want.map((r) => r.pmid));
    await change(search, "no such paper anywhere");
    expect(text(host.querySelector("[data-papers-none]"))).toBe("No paper matches these choices.");
  });

  it("says so when none of the papers to read first is in the selected theme, and offers all of that theme", async () => {
    const onlyOne = (p: PapersView): PapersView => ({ ...p, first: p.first.slice(0, 1) });
    const { host, research, papers } = await show("maya", onlyOne);
    const other = research.research.rows.find((t) => t.k !== papers.first[0]!.themeK)!;
    await click(listButton(host, other.k));
    expect(text(host.querySelector("[data-papers-none]"))).toBe(`None of the papers to read first is in ${other.name}.`);
    const inTheme = papers.rows.filter((r) => r.themeK === other.k).length;
    const all = host.querySelector<HTMLElement>("[data-all-in-theme]")!;
    expect(text(all)).toBe(`See all ${inTheme} in this theme`);
    await click(all);
    expect(setButton(host, "all")!.getAttribute("aria-pressed")).toBe("true");
    expect(status(host)).toBe(`Showing ${Math.min(50, inTheme)} of ${inTheme} papers in ${other.name}.`);
    expect(host.querySelector("[data-all-in-theme]")).toBeNull();
  });

  it("starts on all the papers where there is nothing to read first", async () => {
    const none = (p: PapersView): PapersView => ({ ...p, first: [], counts: { ...p.counts, first: 0 }, firstLine: "" });
    const { host, papers } = await show("eli", none);
    expect(setButton(host, "first")).toBeNull();
    expect(setButton(host, "all")!.getAttribute("aria-pressed")).toBe("true");
    expect(text(host.querySelector("#profile-papers-head"))).toBe("All papers");
    expect(status(host)).toBe(`Showing ${Math.min(50, papers.rows.length)} of ${papers.rows.length} papers.`);
  });

  it.each(["maya", "eli", "sana", "omar", "ines"])("%s: shows no score, no percentage and no guessed pronoun", async (key) => {
    const { host } = await show(key);
    await click(setButton(host, "all"));
    const words = text(host);
    expect(words).not.toMatch(/\d\s?%|\bscore\b|probab/i);
    expect(words).not.toMatch(/\b(she|he|her|his|hers|him)\b/i);
  });
});

describe("a theme opened as a chapter", () => {
  const chapterOf = (host: ParentNode) => host.querySelector<HTMLElement>("[data-chapter]");
  const cards = (host: ParentNode) => Array.from(host.querySelectorAll("[data-chapter-paper]")).map((c) => c.getAttribute("data-chapter-paper")!);
  const lit = (host: ParentNode) => Array.from(host.querySelectorAll('[data-dot][data-lit="true"]')).map((d) => d.getAttribute("data-dot")!);

  it("is not there until a theme is selected, then opens under the theme list and above the papers", async () => {
    const { host, research, papers } = await show("maya");
    expect(chapterOf(host)).toBeNull();
    const row = research.research.rows[0]!;
    const chapter = research.research.chapters.find((c) => c.k === row.k)!;
    await click(listButton(host, row.k));
    const section = chapterOf(host)!;
    expect(section.getAttribute("data-chapter")).toBe(String(row.k));
    expect(host.querySelector('ul[aria-label="Themes"]')!.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.compareDocumentPosition(host.querySelector("#profile-papers")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text(section.querySelector("h3"))).toBe(row.name);
    expect(text(section)).toContain(`${row.papers} papers, ${chapter.span}. Maya led ${row.led}.`);
    // The paragraph is the record's own, and says where it came from.
    expect(text(section.querySelector("[data-chapter-overview]"))).toBe(chapter.overview);
    expect(text(section)).toContain("Atlas wrote this from the subjects of these papers.");
    // One dot for each dated, counted paper of the theme, all lit while no sub-theme is chosen.
    const mine = papers.rows.filter((r) => r.themeK === row.k && !r.note && r.year != null);
    expect(section.querySelectorAll("[data-dot]").length).toBe(mine.length);
    expect(lit(section).length).toBe(mine.length);
    // The few papers it starts with are the rule's, in the rule's order.
    expect(cards(section)).toEqual(chapterPapers(chapter, papers.rows, null).first.map((r) => r.pmid));
  });

  it("keeps every theme one press away, and closes", async () => {
    const { host, research } = await show("maya");
    const [first, second] = research.research.rows;
    await click(listButton(host, first!.k));
    const tabs = Array.from(host.querySelectorAll<HTMLElement>("[data-chapter-tab]"));
    expect(tabs.map((t) => text(t))).toEqual(research.research.rows.map((r) => `${r.name}${r.papers}`));
    expect(tabs.filter((t) => t.getAttribute("aria-pressed") === "true").map((t) => t.getAttribute("data-chapter-tab"))).toEqual([String(first!.k)]);
    // The row is pinned while the chapter is read.
    expect(tabs[0]!.parentElement!.className).toMatch(/\bsticky\b/);

    await click(host.querySelector(`[data-chapter-tab="${second!.k}"]`));
    expect(chapterOf(host)!.getAttribute("data-chapter")).toBe(String(second!.k));
    // It is the one choice the list, the fingerprint and the papers share.
    expect(pressed(host)).toEqual([second!.name]);
    expect(canvas.input?.theme).toBe(second!.k);
    expect(host.querySelector<HTMLSelectElement>('[data-filter="theme"]')!.value).toBe(String(second!.k));

    await click(host.querySelector("[data-chapter-close]"));
    expect(chapterOf(host)).toBeNull();
    expect(pressed(host)).toEqual([]);
  });

  it("lights a sub-theme's papers in the picture and lists them, until the whole theme is asked for again", async () => {
    const { host, research, papers } = await show("maya");
    const chapter = research.research.chapters.find((c) => c.subjects.length > 0)!;
    const row = research.research.rows.find((r) => r.k === chapter.k)!;
    await click(listButton(host, row.k));
    const section = chapterOf(host)!;
    const pills = Array.from(section.querySelectorAll<HTMLElement>("[data-subtheme]"));
    expect(pills.map((p) => text(p))).toEqual(chapter.subjects.map((s) => `${s.name}${s.papers}`));
    expect(text(section.querySelector("[data-subtheme-readout]"))).toBe("Select a sub-theme to light its papers in the picture and list them below.");

    await click(pills[0]);
    const sub = chapter.subjects[0]!;
    const tagged = papers.rows.filter((r) => r.themeK === row.k && !r.note && (chapter.tags[r.pmid] ?? []).includes(0));
    expect(pills[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(text(section.querySelector("[data-subtheme-readout]"))).toBe(`${sub.note ? `${sub.note} ` : ""}${sub.papers} of the ${row.papers} papers in this theme. They are lit in the picture and listed below.`);
    expect(lit(section).sort()).toEqual(tagged.filter((r) => r.year != null).map((r) => r.pmid).sort());
    expect(Array.from(section.querySelectorAll("h4")).map(text)).toContain(`Papers on ${sub.name}`);
    const shown = chapterPapers(chapter, papers.rows, 0);
    expect(cards(section)).toEqual(shown.first.map((r) => r.pmid));
    if (shown.all.length > shown.first.length) {
      await click(section.querySelector("[data-chapter-more]"));
      expect(cards(section)).toEqual(shown.all.map((r) => r.pmid));
    }

    await click(section.querySelector("[data-subtheme-clear]"));
    expect(pills[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(cards(section)).toEqual(chapterPapers(chapter, papers.rows, null).first.map((r) => r.pmid));
    // The sub-theme was the chapter's own: the list below showed the whole theme throughout.
    expect(host.querySelector<HTMLSelectElement>('[data-filter="theme"]')!.value).toBe(String(row.k));
  });

  it("starts another theme with no sub-theme chosen", async () => {
    const { host, research } = await show("maya");
    const withSubs = research.research.chapters.filter((c) => c.subjects.length > 0);
    await click(listButton(host, withSubs[0]!.k));
    await click(chapterOf(host)!.querySelector("[data-subtheme]"));
    await click(host.querySelector(`[data-chapter-tab="${withSubs[1]!.k}"]`));
    expect(chapterOf(host)!.querySelectorAll('[data-subtheme][aria-pressed="true"]').length).toBe(0);
    expect(Array.from(chapterOf(host)!.querySelectorAll("h4")).map(text)).toContain("Selected papers");
  });

  it("opens a related theme, and names what the two have in common", async () => {
    const { host, research } = await show("maya");
    const chapter = research.research.chapters.find((c) => c.related.length > 0)!;
    await click(listButton(host, chapter.k));
    const rel = chapter.related[0]!;
    const link = chapterOf(host)!.querySelector<HTMLElement>(`[data-related="${rel.k}"]`)!;
    expect(text(link)).toBe(`${research.research.rows.find((r) => r.k === rel.k)!.name}${rel.shared}`);
    await click(link);
    expect(chapterOf(host)!.getAttribute("data-chapter")).toBe(String(rel.k));
  });

  it("asks the list below for every paper of the theme", async () => {
    const { host, research, papers } = await show("maya");
    const row = research.research.rows[0]!;
    const inTheme = papers.rows.filter((r) => r.themeK === row.k);
    await click(listButton(host, row.k));
    expect(setButton(host, "first")!.getAttribute("aria-pressed")).toBe("true");
    const all = chapterOf(host)!.querySelector<HTMLElement>("[data-chapter-all]")!;
    expect(text(all)).toBe(`See all ${inTheme.filter((r) => !r.note).length} in the list`);
    await click(all);
    expect(setButton(host, "all")!.getAttribute("aria-pressed")).toBe("true");
    expect(status(host)).toBe(`Showing ${Math.min(50, inTheme.length)} of ${inTheme.length} papers in ${row.name}.`);
  });

  it("shows the written questions and findings, each naming its papers, and says who wrote them", async () => {
    const { host, research, papers } = await show("maya");
    const chapter = research.research.chapters.find((c) => c.written && c.written.findings.length > 0)!;
    const written = chapter.written!;
    await click(listButton(host, chapter.k));
    const section = chapterOf(host)!;
    const questions = section.querySelector("[data-chapter-questions]")!;
    expect(text(questions.querySelector("h4"))).toBe("Key research questions");
    expect(Array.from(questions.querySelectorAll("ol > li")).map((li) => text(li.querySelector("p")))).toEqual(written.questions.map((q) => q.text));
    // Who wrote them, from what, and that the person has not looked.
    expect(text(questions)).toContain(`Written by ${written.model}, Dec 18, 2026, from the titles and abstracts of this theme’s papers. Maya has not reviewed them.`);
    // Each question links the papers it rests on.
    const title = (pmid: string) => papers.rows.find((r) => r.pmid === pmid)!.title;
    expect(Array.from(questions.querySelectorAll("ol > li")).map((li) => Array.from(li.querySelectorAll("[title]")).map((a) => a.getAttribute("title")))).toEqual(written.questions.map((q) => q.pmids.map(title)));

    const findings = section.querySelector("[data-chapter-findings]")!;
    expect(text(findings)).toContain("Each is what one paper Maya led reported.");
    expect(Array.from(findings.querySelectorAll("[data-chapter-finding]")).map((li) => li.getAttribute("data-chapter-finding"))).toEqual(written.findings.map((f) => f.pmid));
    const first = findings.querySelector("[data-chapter-finding]")!;
    expect(text(first)).toContain(written.findings[0]!.text);
    expect(text(first)).toContain(`Why it matters: ${written.findings[0]!.matters}`);
    // They sit where the brief puts them: questions before the papers, findings after.
    const papersHead = Array.from(section.querySelectorAll("h4")).find((h) => text(h) === "Selected papers")!;
    expect(questions.compareDocumentPosition(papersHead) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(papersHead.compareDocumentPosition(findings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows neither section for a theme nothing was written for, and questions alone where the person led nothing", async () => {
    const { host, research } = await show("maya");
    const none = research.research.chapters.find((c) => !c.written)!;
    await click(listButton(host, none.k));
    expect(chapterOf(host)!.querySelector("[data-chapter-questions]")).toBeNull();
    expect(chapterOf(host)!.querySelector("[data-chapter-findings]")).toBeNull();
    const only = research.research.chapters.find((c) => c.written && !c.written.findings.length)!;
    await click(host.querySelector(`[data-chapter-tab="${only.k}"]`));
    expect(chapterOf(host)!.querySelector("[data-chapter-questions]")).not.toBeNull();
    expect(chapterOf(host)!.querySelector("[data-chapter-findings]")).toBeNull();
  });

  it("speaks to the person on their own page", async () => {
    const f = facts("maya");
    const own = { first: "Start here", led: "Papers you led", part: "Your part", supports: "Supports your case for", noneFirst: () => "" };
    const host = await mount(<PersonResearch research={f.research} papers={f.papers} firstName="You" own={own} />);
    const row = f.research.research.rows[0]!;
    await click(listButton(host, row.k));
    expect(text(chapterOf(host))).toContain(`You led ${row.led}.`);
    expect(text(chapterOf(host))).not.toContain("You’s");
    expect(text(chapterOf(host))).toContain("You have not reviewed them.");
    expect(text(chapterOf(host))).toContain("Each is what one paper you led reported.");
  });
});
