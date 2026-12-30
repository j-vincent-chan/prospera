/**
 * @vitest-environment jsdom
 *
 * The career line on Overview, "Where the work is heading" and Background:
 * what is drawn, how the marks are read and walked, and what a chosen notice
 * lights. Every person, paper, award, trial and notice here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const asks = vi.hoisted(() => ({ detail: [] as string[], evidence: [] as unknown[] }));
vi.mock("@/app/actions/orbit-raise-actions", () => ({
  loadRaiseDetailAction: async (input: { opportunityId: string }) => {
    asks.detail.push(input.opportunityId);
    return { ok: true, detail: { missing: [{ head: "An invented gap.", text: null }], helpers: [], noHelpers: "No one else in Atlas is in range for this notice.", insists: [], insistsMore: false, records: [{ title: "An invented cited paper", meta: "2024", kindWord: "Paper", href: null }], nextDate: null } };
  },
  loadMatchEvidenceAction: async (input: unknown) => (asks.evidence.push(input), { ok: false, error: "Not read in this test." }),
}));
vi.mock("@/app/actions/orbit-match-actions", () => ({ shortlistMatchAction: async () => ({ ok: true }), setAsideMatchAction: async () => ({ ok: true }), bringBackMatchAction: async () => ({ ok: true }) }));
vi.mock("@/app/actions/orbit-write-actions", () => ({
  openComposerAction: async () => ({ ok: false, error: "Fixtures mode: nothing is prepared here." }),
  sendMessageAction: async () => ({ ok: true }),
  sendFollowUpAction: async () => ({ ok: true }),
  recordAnswerAction: async () => ({ ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));

import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { PersonCareer } from "@/components/orbit/people/person-career";
import { PersonBackground, PersonDirection } from "@/components/orbit/people/profile-sections";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildCareer, dashSize, offeredNotices } from "@/lib/orbit/people/career";
import { buildDirection } from "@/lib/orbit/people/direction";
import { buildPerson } from "@/lib/orbit/people/model";
import { buildPapers, listedNotices } from "@/lib/orbit/people/papers";
import { ownFunding } from "@/lib/orbit/people/profile";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch, type GrantRow } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY; // 2026-12-21

/** One invented person's Overview, as the server hands it over. `papers` sizes the invented record; `grants` replaces the awards. */
function invented(key: string, opts: { papers?: number; grants?: GrantRow[]; notice?: string | null } = {}) {
  const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
  const record = withProfileColors(fixtureResearch(who.id, { papers: opts.papers ?? null })!);
  const research = buildResearch({ id: who.id, name: who.name, today: TODAY, record: opts.grants ? { ...record, grants: opts.grants } : record });
  const stored = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: TODAY, calendar: "ucsf", slug: null });
  const raise = groupToRaise({ firstName: page.firstName, today: TODAY, rows: page.open.rows, general: stored.general, funding: ownFunding(research.grants.rows, TODAY), grants: research.grants.rows });
  const listed = listedNotices(raise, stored.cites, stored.citedRecords);
  const papers = buildPapers({ research, listed, firstName: page.firstName });
  const career = buildCareer({ research, listed, offered: offeredNotices(raise), chosen: opts.notice ?? null, firstName: page.firstName, today: TODAY });
  return { page, research, raise, listed, papers, career, direction: buildDirection({ research, firstName: page.firstName, today: TODAY }) };
}

function Career({ made, notice = null, onNotice = () => undefined, onCompare = () => undefined }: { made: ReturnType<typeof invented>; notice?: string | null; onNotice?: (id: string | null) => void; onCompare?: () => void }) {
  return <PersonCareer career={made.career} papers={made.papers} raise={made.raise} personId={made.page.id} personName={made.page.name} firstName={made.page.firstName} community={null} notice={notice} onNotice={onNotice} onCompare={onCompare} />;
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
    asks.detail.length = 0;
    asks.evidence.length = 0;
  });
  // The panel "Read evidence" opens needs what Orbit's layout gives every page.
  await act(async () =>
    root.render(
      <OrbitSurfaceProvider fontVariables="font-a">
        <OrbitToastProvider>{child}</OrbitToastProvider>
      </OrbitSurfaceProvider>,
    ),
  );
  return host;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const all = <E extends Element = HTMLElement>(host: ParentNode, selector: string) => Array.from(host.querySelectorAll<E>(selector));
const press = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const focus = (el: HTMLElement) => act(async () => el.focus());
const marks = (host: ParentNode) => all(host, "[data-mark]");
const stops = (host: ParentNode) => marks(host).filter((m) => m.tabIndex === 0);
const readout = (host: ParentNode) => text(host.querySelector("[data-career-readout]"));

const PARENT_R01 = "00000000-0000-4000-8000-000000000193";

describe("the career line", () => {
  it("draws one mark for each dated paper, award and study, in lanes", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    expect(text(host.querySelector("h2"))).toBe("Maya’s career on one line");
    expect(host.querySelector("[data-career]")!.getAttribute("data-career")).toBe("drawing");
    expect(all(host, "[data-lane]").map((l) => [l.getAttribute("data-lane"), l.querySelectorAll("[data-mark]").length])).toEqual([
      ["papers", made.career.papers.dashes.length],
      ["own", 1],
      ["programs", 1],
      ["studies", 1],
    ]);
    expect(all(host, "[data-lane] p > span:first-child").map(text)).toEqual(["Papers", "Maya’s own grants", "Programs", "Studies"]);
    expect(text(host.querySelector("[data-career-today]"))).toBe("Today, Dec 21, 2026");
  });

  it("sets brighter the papers they led, and in gold a grant of their own that ends within a year", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    const dashes = all(host, '[data-lane="papers"] [data-mark]');
    const led = dashes.filter((d) => d.hasAttribute("data-led"));
    expect(led).toHaveLength(made.career.papers.dashes.filter((d) => d.led).length);
    expect(new Set(led.map((d) => d.style.opacity))).toEqual(new Set(["1"]));
    expect(new Set(dashes.filter((d) => !d.hasAttribute("data-led")).map((d) => d.style.opacity))).toEqual(new Set(["0.42"]));
    expect(all(host, "[data-gold]").map((b) => b.getAttribute("data-mark"))).toEqual(["g:fixture-award-maya"]);
    expect(text(host.querySelector("[data-career-legend]"))).toContain("A grant of Maya’s own that ends within a year");
    // Being led is said in words too, for someone who cannot see how bright a dash is.
    expect(led[0]!.getAttribute("aria-label")).toMatch(/ Maya led it\. Opens in a new tab\.$/);
  });

  it("names each theme's colour with how many dashes it has", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    const legend = all(host, "[data-career-legend] li").map(text);
    expect(legend.slice(0, made.career.legend.length)).toEqual(made.career.legend.map((t) => `${t.name}${t.count}`));
  });

  it("is one stop for the Tab key, and the arrow keys walk the marks", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    const every = marks(host);
    expect(stops(host)).toHaveLength(1);
    expect(stops(host)[0]).toBe(every[0]);

    await focus(every[0]!);
    const firstPaper = made.papers.rows.find((p) => `p:${p.pmid}` === every[0]!.getAttribute("data-mark"))!;
    expect(readout(host)).toContain(firstPaper.title);
    await press(document.activeElement!, "ArrowRight");
    expect(document.activeElement!.getAttribute("data-mark")).toBe(made.career.papers.dashes[1]!.key);
    expect(stops(host)).toHaveLength(1);
    expect(stops(host)[0]).toBe(document.activeElement);

    // Down goes to the first mark of the next lane, and up comes back to the first of the one above.
    await press(document.activeElement!, "ArrowDown");
    expect(document.activeElement!.getAttribute("data-mark")).toBe("g:fixture-award-maya");
    expect(readout(host)).toContain("Regulatory T cells and beta cell survival");
    expect(readout(host)).toContain("Lead investigator");
    await press(document.activeElement!, "ArrowDown");
    expect(document.activeElement!.closest("[data-lane]")!.getAttribute("data-lane")).toBe("programs");
    await press(document.activeElement!, "ArrowUp");
    expect(document.activeElement!.getAttribute("data-mark")).toBe("g:fixture-award-maya");
    await press(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(marks(host)[0]);

    await press(document.activeElement!, "End");
    expect(document.activeElement!.closest("[data-lane]")!.getAttribute("data-lane")).toBe("studies");
    await press(document.activeElement!, "Home");
    expect(document.activeElement).toBe(marks(host)[0]);
  });

  it("moves a year at a time among the papers with Page Up and Page Down", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    const first = made.career.papers.dashes[0]!;
    await focus(marks(host)[0]!);
    await press(document.activeElement!, "PageDown");
    const next = made.career.papers.dashes.find((d) => d.year !== first.year)!;
    expect(document.activeElement!.getAttribute("data-mark")).toBe(next.key);
    await press(document.activeElement!, "PageUp");
    expect(made.career.papers.dashes.find((d) => d.key === document.activeElement!.getAttribute("data-mark"))!.year).toBe(first.year);
  });

  it("shows the title of the mark that is pointed at, with a way to open it", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    expect(readout(host)).toBe("Point at a dash or a bar to read it. Select it to open its source.");
    const study = host.querySelector<HTMLElement>('[data-lane="studies"] [data-mark]')!;
    await act(async () => void study.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    expect(readout(host)).toContain("Immune monitoring after islet transplantation");
    expect(study.getAttribute("href")).toBe("https://clinicaltrials.gov/study/NCT00000001");
    expect(host.querySelector<HTMLAnchorElement>("[data-career-readout] a")!.href).toBe("https://clinicaltrials.gov/study/NCT00000001");
  });

  it("by touch, shows a mark's title on the first tap and opens it on the second", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    const box = host.querySelector<HTMLElement>("[data-career-box]")!;
    const dash = marks(host)[3]!;
    const tap = async () => {
      // jsdom has no PointerEvent: a plain event with the one field the screen reads stands in for it.
      const down = new Event("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: "touch" });
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      await act(async () => {
        dash.dispatchEvent(down);
        dash.dispatchEvent(click);
      });
      return click.defaultPrevented;
    };
    expect(box).not.toBeNull();
    expect(await tap()).toBe(true);
    expect(readout(host)).not.toMatch(/^Point at/);
    expect(await tap()).toBe(false);
  });

  it("offers the notices of the person's list beside Everything, and says which was chosen", async () => {
    const made = invented("maya");
    const chosen: Array<string | null> = [];
    const host = await mount(<Career made={made} onNotice={(id) => chosen.push(id)} />);
    const select = host.querySelector<HTMLSelectElement>("[data-career-notice]")!;
    expect(text(select.closest("label")!.querySelector("span"))).toBe("Read Maya’s record against");
    expect(all<HTMLOptionElement>(select, "option").map((o) => o.textContent)).toEqual(["Everything", ...made.career.offered.map((o) => o.title)]);
    await act(async () => {
      select.value = PARENT_R01;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(chosen).toEqual([PARENT_R01]);
  });

  it("lights exactly the records the stored answer for the chosen notice cites, and dims the rest", async () => {
    const made = invented("maya");
    for (const offered of made.career.offered) {
      const host = await mount(<Career made={made} notice={offered.opportunityId} />);
      const cited = all(host, "[data-cited]").map((m) => m.getAttribute("data-mark")!);
      expect(cited.sort(), offered.title).toEqual([...made.career.lit[offered.opportunityId]!].sort());
      for (const m of marks(host)) expect(Number(m.style.opacity), m.getAttribute("data-mark")!).toBe(m.hasAttribute("data-cited") ? 1 : m.closest('[data-lane="papers"]') ? 0.14 : 0.22);
      for (const m of all(host, "[data-cited]")) expect(m.getAttribute("aria-label")).toContain("Cited for the chosen notice.");
    }
  });

  it("says how many marks are lit, and shows what the stored answer says for a general notice", async () => {
    const made = invented("maya");
    const compared: number[] = [];
    const host = await mount(<Career made={made} notice={PARENT_R01} onCompare={() => compared.push(1)} />);
    expect(text(host.querySelector("[data-career-lit]"))).toBe("The stored answer for this notice cites 3 records in the drawing. They are outlined above, and what the answer rests on is listed below.");
    const panel = host.querySelector("[data-career-panel]")!;
    const row = made.raise.groups.flatMap((g) => g.rows).find((r) => r.opportunityId === PARENT_R01)!;
    expect(text(panel.querySelector("h3"))).toBe(row.title);
    expect(text(panel)).toContain(`Why it could work${row.why}`);
    // A general NIH notice carries its own evidence: the stored gap and the stored records, word for word.
    expect(text(panel)).toContain(row.gap!);
    for (const record of row.records!) expect(text(panel)).toContain(record.title);
    expect(asks.detail).toEqual([]);
    // Nothing is decided from here. The evidence opens in the same panel as for any other notice.
    expect(all(panel, "button").map(text)).toEqual(["Compare with other notices", `Read evidence for ${row.title}`]);
    await act(async () => void panel.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(compared).toEqual([1]);
  });

  it("reads the evidence for any other notice once, from the server", async () => {
    const made = invented("maya");
    const other = made.career.offered.find((o) => !made.raise.groups.flatMap((g) => g.rows).find((r) => r.opportunityId === o.opportunityId)!.general)!;
    const host = await mount(<Career made={made} notice={other.opportunityId} />);
    await act(async () => undefined);
    expect(asks.detail).toEqual([other.opportunityId]);
    expect(text(host.querySelector("[data-career-panel]"))).toContain("An invented gap.");
    expect(text(host.querySelector("[data-career-panel]"))).toContain("An invented cited paper");
    // The whole of it opens in the notice page's own panel, over this page.
    expect(asks.evidence).toEqual([]);
    const read = all(host, "[data-career-panel] button").find((b) => text(b).startsWith("Read evidence"))!;
    await act(async () => void read.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => undefined);
    expect(asks.evidence).toEqual([{ investigatorId: made.page.id, opportunityId: other.opportunityId }]);
    expect(document.body.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe(`Evidence for ${made.page.name}`);
  });

  it("lights nothing for a notice that is not in the list", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} notice="00000000-0000-4000-8000-00000000dead" />);
    expect(host.querySelector<HTMLSelectElement>("[data-career-notice]")!.value).toBe("");
    expect(host.querySelector("[data-career-panel]")).toBeNull();
    expect(all(host, "[data-cited]")).toHaveLength(0);
  });

  it("holds up for someone with six hundred papers: every dash is drawn, smaller, in the same lane", async () => {
    const made = invented("maya", { papers: 600 });
    const host = await mount(<Career made={made} />);
    const dashes = all(host, '[data-lane="papers"] [data-mark]');
    expect(dashes).toHaveLength(600);
    const size = dashSize(made.career.papers.max);
    expect(made.career.papers.max).toBeGreaterThan(25);
    expect(new Set(dashes.map((d) => d.style.height))).toEqual(new Set([`${size.height}px`]));
    // The tallest stack ends inside the lane.
    const top = Math.max(...dashes.map((d) => parseFloat(d.style.bottom) + parseFloat(d.style.height)));
    expect(top).toBeLessThanOrEqual(size.lane);
    expect(stops(host)).toHaveLength(1);
  });

  it("holds up for someone with three papers", async () => {
    const made = invented("maya", { papers: 3 });
    const host = await mount(<Career made={made} />);
    expect(host.querySelector("[data-career]")!.getAttribute("data-career")).toBe("drawing");
    expect(all(host, '[data-lane="papers"] [data-mark]')).toHaveLength(3);
  });

  it("is a list and not a drawing with fewer than five dated records", async () => {
    const made = invented("maya", { papers: 1 });
    const host = await mount(<Career made={made} />);
    expect(host.querySelector("[data-career]")!.getAttribute("data-career")).toBe("list");
    expect(host.querySelector("[data-career-box]")).toBeNull();
    expect(host.querySelector("[data-career-notice]")).toBeNull();
    expect(text(host.querySelector("[data-career] > div p"))).toBe("Maya has 4 dated records in Atlas, which is too few to draw. They are listed here.");
    expect(all(host, "[data-career-item]").map((i) => text(i.querySelector("span")))).toEqual(["Paper", "Grant", "Shared program", "Study"]);
    expect(host.querySelector("details")).toBeNull();
  });

  it("gives the same record as a list under the drawing: papers by year, then every award and study", async () => {
    const made = invented("maya");
    const host = await mount(<Career made={made} />);
    const list = host.querySelector("details[data-career-list]")!;
    expect(text(list.querySelector("summary"))).toBe("Read the same record as a list");
    expect(all(list, "tbody tr")).toHaveLength(made.career.list.years.length);
    const newest = made.career.list.years[0]!;
    expect(all(list, "tbody tr:first-child > *").map(text)).toEqual([String(newest.year), String(newest.papers), String(newest.led)]);
    expect(all(list, "[data-career-item]").map((i) => i.getAttribute("data-career-item"))).toEqual(["g:fixture-award-maya", "g:fixture-award-maya-2022", "t:NCT00000001"]);
  });

  it("shows three rows of bars in a lane, says how many more there are, and draws a fourth when a chosen notice cites it", async () => {
    const five: GrantRow[] = [1, 2, 3, 4, 5].map((n) => ({ key: `invented-${n}`, title: `Invented grant ${n}`, number: `R01XX90000${n}`, years: "2020–2026", status: "active", end: `20${27 + n}-03-31`, lastYear: 2026, roles: ["Contact PI"], organization: null, href: null }));
    const made = invented("maya", { grants: five });
    const host = await mount(<Career made={made} />);
    expect(all(host, '[data-lane="own"] [data-mark]')).toHaveLength(3);
    expect(text(host.querySelector("[data-lane-more]"))).toBe("and 2 more, in the list below");
    // All five are in the list.
    expect(all(host, "[data-career-item]").filter((i) => i.getAttribute("data-career-item")!.startsWith("g:"))).toHaveLength(5);

    // A notice whose stored answer cites the fifth: it is drawn, in a row of its own.
    const cited = { ...made, career: { ...made.career, lit: { ...made.career.lit, [PARENT_R01]: ["g:invented-5"] } } };
    const lit = await mount(<Career made={cited} notice={PARENT_R01} />);
    expect(all(lit, '[data-lane="own"] [data-mark]').map((m) => m.getAttribute("data-mark"))).toContain("g:invented-5");
    expect(all(lit, "[data-cited]").map((m) => m.getAttribute("data-mark"))).toEqual(["g:invented-5"]);
  });

  it("never says she, he, her or his", async () => {
    for (const key of ["maya", "eli", "sana", "omar", "ines"]) {
      const made = invented(key);
      const host = await mount(
        <>
          <Career made={made} notice={made.career.offered[0]?.opportunityId ?? null} />
          {made.direction ? <PersonDirection direction={made.direction} /> : null}
          <PersonBackground research={made.research} />
        </>,
      );
      const said = [text(host), ...all(host, "[aria-label]").map((e) => e.getAttribute("aria-label")!)].join(" ");
      expect(said, key).not.toMatch(/\b(she|he|her|hers|his|him)\b/i);
    }
  });
});

describe("where the work is heading", () => {
  it("shows up to three themes and the papers they led, each with its counts and a bar for each year", async () => {
    const made = invented("maya");
    const host = await mount(<PersonDirection direction={made.direction!} />);
    expect(text(host.querySelector("h2"))).toBe("Where Maya’s work is heading");
    const cards = all(host, "[data-direction-card]");
    expect(cards.map((c) => c.getAttribute("data-direction-card"))).toEqual([...made.direction!.themes.map((t) => t.key), "led"]);
    expect(cards.map((c) => text(c.querySelector("h3")))).toEqual([...made.direction!.themes.map((t) => t.head), "Papers Maya led"]);
    for (const card of cards) {
      expect(text(card.querySelector("p"))).toMatch(/\d+ of \d+ papers since 2021/);
      expect(card.querySelectorAll('[role="img"] > span')).toHaveLength(made.direction!.to - made.direction!.from + 1);
      expect(card.querySelector('[role="img"]')!.getAttribute("aria-label")).toMatch(/^Papers each year from \d{4} to \d{4}: \d+ in all, at most \d+ in a year\.$/);
    }
    // The word is in the heading, so the colour of the bars is never the only sign.
    expect(cards[0]!.getAttribute("data-word")).toBe(made.direction!.themes[0]!.word);
  });

  it("is left out for someone with too few papers to compare", () => {
    expect(invented("maya", { papers: 12 }).direction).toBeNull();
  });
});

describe("the background", () => {
  it("is the education and training on record and what the person works on", async () => {
    const made = invented("maya");
    const host = await mount(<PersonBackground research={made.research} />);
    expect(text(host.querySelector("h2"))).toBe("Background");
    expect(all(host, "tbody tr")).toHaveLength(made.research.summary.education!.length);
    expect(all(host, "ul li").map(text)).toEqual(made.research.summary.worksOn);
  });
});
