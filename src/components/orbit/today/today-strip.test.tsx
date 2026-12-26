/**
 * @vitest-environment jsdom
 *
 * The approach on Today: the two pictures of the same dates, the switch
 * between them, and what hovering and clicking do. Every person and notice
 * here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { TodayStrip } from "@/components/orbit/today/today-strip";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureStripDates, fixtureStripParents, fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildToday } from "@/lib/orbit/today";
import { readStrip, STRIP_VIEW_COOKIE, type StripView } from "@/lib/orbit/today-strip";

const today = FIXTURE_TODAY;
/** The invented day, with the notices that show the rules about dates and the parent announcements. */
const day = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }));
/** A crowded strip: 160 invented dates, and parent announcements on five days. */
const crowd = { dates: fixtureStripDates(160), parents: buildToday({ ...fixtureTodayFacts({ community: null, includeLeads: false, extras: true }), parents: fixtureStripParents() }).parents };

const strip = (data: { dates: typeof day.dates; parents: typeof day.parents }, view?: StripView) => <TodayStrip dates={data.dates} parents={data.parents} today={today} view={view} />;
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLButtonElement>("button, a, summary")).find((el) => (typeof name === "string" ? text(el) === name : name.test(text(el))));
const click = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const hover = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
const leave = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
const FADED = "opacity-[0.14]";

async function mount(data: { dates: typeof day.dates; parents: typeof day.parents }, view?: StripView) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(strip(data, view)));
  return host;
}

beforeEach(() => {
  document.cookie = `${STRIP_VIEW_COOKIE}=; path=/; max-age=0`;
});

describe("the two pictures", () => {
  it("opens on the line, with the rings one click away", async () => {
    const host = await mount(day);
    expect(host.querySelector("section")!.dataset.view).toBe("line");
    expect(host.querySelectorAll('[data-strip="line"]')).toHaveLength(3);
    expect(host.querySelector('[data-strip="rings"]')).toBeNull();
    expect(Array.from(host.querySelectorAll<HTMLElement>("[data-picture]")).map((b) => [b.dataset.picture, text(b), b.getAttribute("aria-pressed")])).toEqual([["line", "Line", "true"], ["rings", "Rings", "false"]]);

    await click(host.querySelector('[data-picture="rings"]'));
    expect(host.querySelector("section")!.dataset.view).toBe("rings");
    expect(host.querySelectorAll('[data-strip="rings"]')).toHaveLength(1);
    expect(host.querySelector('[data-strip="line"]')).toBeNull();
    expect(host.querySelector('[data-picture="rings"]')!.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the choice for this browser, so the server draws the same picture next time", async () => {
    const host = await mount(day);
    expect(document.cookie).not.toContain(STRIP_VIEW_COOKIE);
    await click(host.querySelector('[data-picture="rings"]'));
    expect(document.cookie).toContain(`${STRIP_VIEW_COOKIE}=rings`);
    await click(host.querySelector('[data-picture="line"]'));
    expect(document.cookie).toContain(`${STRIP_VIEW_COOKIE}=line`);
  });

  it("draws the rings from the first render where they were chosen, with nothing to switch on the way", () => {
    const markup = renderToString(strip(day, "rings"));
    expect(markup).toContain('data-view="rings"');
    expect(markup).toContain('data-strip="rings"');
    expect(markup).not.toContain('data-strip="line"');
    expect(renderToString(strip(day))).toContain('data-view="line"');
  });

  it("counts the same on both", async () => {
    const host = await mount(crowd);
    const counts = () => Array.from(host.querySelectorAll<HTMLElement>("[data-legend]")).map(text);
    const onLine = counts();
    const { totals } = readStrip(crowd.dates, crowd.parents, today);
    expect(onLine).toEqual([`All dates ${totals.dates}`, `Nobody asked ${totals.unasked}`, `Asked ${totals.asked}`, `Developing ${totals.developing}`, `Internal deadline ${totals.internal}`, `Inside 30 days, nobody asked ${totals.tight}`, `NIH parent announcement ${totals.parents}`]);
    await click(host.querySelector('[data-picture="rings"]'));
    expect(counts()).toEqual(onLine);
    // Every date on the line is a brick or a diamond on one picture, and a dot or part of a "+N" on the other.
    const more = Array.from(host.querySelectorAll("[data-more]")).reduce((sum, m) => sum + Number(text(m).slice(1)), 0);
    expect(host.querySelectorAll("[data-dot]").length + more).toBe(totals.dates);
    expect(text(host.querySelector('[data-side="unasked"]'))).toContain(`Nobody asked${totals.unasked}`);
    expect(text(host.querySelector('[data-side="inHand"]'))).toContain(`Asked${totals.asked + totals.developing}`);
  });

  it("puts away what was open when the picture changes", async () => {
    const host = await mount(day);
    await click(host.querySelector('[data-strip] [data-parent-day="2027-02-16"]'));
    expect(host.querySelector("[data-detail]")).not.toBeNull();
    await click(host.querySelector('[data-picture="rings"]'));
    expect(host.querySelector("[data-detail]")).toBeNull();
    expect(host.querySelector("[data-brief]")).not.toBeNull();
  });
});

describe("a picture is a picture of the list", () => {
  it("is hidden from a screen reader and skipped by the keyboard, on both pictures", async () => {
    for (const view of ["line", "rings"] as const) {
      const host = await mount(crowd, view);
      const picture = host.querySelector<HTMLElement>('div[aria-hidden="true"]')!;
      expect(picture.querySelector("[data-strip], [data-dot]")).not.toBeNull();
      const controls = Array.from(picture.querySelectorAll("button, a"));
      expect(controls.length).toBeGreaterThan(20);
      expect(controls.every((c) => c.getAttribute("tabindex") === "-1")).toBe(true);
      // The list has every date, and is reached without the picture.
      expect(text(host.querySelector("details summary"))).toBe("›All 160 dates, in a list");
      expect(host.querySelectorAll("details ol > li")).toHaveLength(160);
    }
  });

  it("says where each date stands in the list, not only by its mark", async () => {
    const host = await mount(day);
    const lines = Array.from(host.querySelectorAll("details ol > li")).map(text);
    expect(lines[0]).toBe("Dec 29 · Internal deadlineIslet repair after autoimmune injury3 in range · nobody askedin 8 days");
    expect(lines).toContain("Feb 9 · ApplicationNew investigators in autoimmunitySana Ellis is interestedin 50 days");
    expect(Array.from(host.querySelectorAll<HTMLElement>("details ol > li [data-mark]")).map((m) => m.dataset.mark).slice(0, 4)).toEqual(["decide", "tight", "open", "asked"]);
  });
});

describe("the legend", () => {
  it("singles out one kind of date by fading the rest, and brings them back when pressed again", async () => {
    const host = await mount(crowd);
    const line = host.querySelector<HTMLElement>("[data-strip]")!;
    const faded = (selector: string) => Array.from(line.querySelectorAll<HTMLElement>(selector)).filter((b) => b.className.includes(FADED)).length;
    expect(faded("[data-brick]")).toBe(0);
    await click(host.querySelector('[data-legend="developing"]'));
    expect(host.querySelector('[data-legend="developing"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(faded('[data-brick="developing"]')).toBe(0);
    expect(faded("[data-brick]")).toBe(line.querySelectorAll('[data-brick]:not([data-brick="developing"])').length);
    // An internal deadline someone is developing an application for is one of them too.
    expect(faded("[data-diamond]")).toBe(line.querySelectorAll('[data-diamond]:not([data-diamond="developing"])').length);
    expect(line.querySelector<HTMLElement>("[data-lane]")!.className).toContain(FADED);
    await click(host.querySelector('[data-legend="developing"]'));
    expect(faded("[data-brick]")).toBe(0);
    // Parent announcements are not dates: singling them out fades every date and leaves the lane.
    await click(host.querySelector('[data-legend="parent"]'));
    expect(faded("[data-brick]")).toBe(line.querySelectorAll("[data-brick]").length);
    expect(line.querySelector<HTMLElement>("[data-lane]")!.className).not.toContain(FADED);
  });

  it("leaves out a kind the page has none of", async () => {
    const host = await mount({ dates: day.dates.filter((d) => d.stage === "asked"), parents: [] });
    expect(Array.from(host.querySelectorAll<HTMLElement>("[data-legend]")).map((b) => b.dataset.legend)).toEqual(["all", "asked"]);
  });
});

describe("the line", () => {
  it("raises a card for the day under the pointer, and takes it away when the pointer leaves the picture", async () => {
    const host = await mount(crowd);
    const line = host.querySelector<HTMLElement>("[data-strip]")!;
    expect(host.querySelector("[data-card]")).toBeNull();
    await hover(line.querySelector('[data-column="2027-02-05"]'));
    const card = host.querySelector<HTMLElement>('[data-card="2027-02-05"]')!;
    expect(text(card)).toContain("Fri, Feb 5in 46 days · 29 working");
    // The day's parent announcements, then its dates.
    expect(text(card).indexOf("2 NIH parent announcements")).toBeLessThan(text(card).indexOf("42 matched notices"));
    expect(text(card)).toContain("22 nobody asked15 asked5 developing");
    expect(text(card)).toContain("+38 more");
    await leave(line.firstElementChild);
    expect(host.querySelector("[data-card]")).toBeNull();
  });

  it("gives a parent date's card to its announcements", async () => {
    const host = await mount(crowd);
    await hover(host.querySelector('[data-strip] [data-parent-label="2027-01-25"]'));
    const card = host.querySelector<HTMLElement>('[data-card="2027-01-25"]')!;
    expect(card.querySelectorAll("ul")[0]!.querySelectorAll("li")).toHaveLength(4);
    expect(text(card)).toContain("4 NIH parent announcements");
    expect(text(card)).toContain("NIH Institutional Research Training Grant (Parent T32 Clinical Trial Not Allowed)");
    expect(text(card)).toContain("The last day to ask is Dec 26.");
  });

  it("lists a stretch from the words over it, and the dates past the ten weeks from their own stretch", async () => {
    const host = await mount(crowd);
    const line = host.querySelector<HTMLElement>("[data-strip]")!;
    expect(Array.from(line.querySelectorAll("[data-stretch-words]")).map(text)).toEqual(["Inside 30 days·no new asks · 16 not asked", "Ask now·10 to ask", "Time to plan·36 to ask"]);
    await click(line.querySelector('[data-stretch-words="closing"]'));
    let list = host.querySelector<HTMLElement>("[data-detail]")!;
    expect(text(list)).toContain("Ask now10 asks close within two weeks");
    expect(list.querySelectorAll('[data-part="dates"] > li')).toHaveLength(8);
    expect(text(named(list, /^Show 2 more/))).toBe("Show 2 more2 left");
    await click(named(list, /^Show 2 more/));
    expect(list.querySelectorAll('[data-part="dates"] > li')).toHaveLength(10);

    // The first layout is the narrow one, where the later stretches are a row under the picture.
    expect(Array.from(host.querySelectorAll('[data-strip]:first-of-type [data-later]')).map(text)).toEqual(["Mar 2–31 7", "April 3", "May 3", "June 2", "Jul onward 2", "3+ years out 2"]);
    await click(host.querySelector('[data-later="far"]'));
    list = host.querySelector<HTMLElement>("[data-detail]")!;
    expect(text(list)).toContain("After Mar 13+ years out2 dates");
    expect(text(list)).toContain("Each lists a closing date more than three years away");
    await click(named(list, "Close"));
    expect(host.querySelector("[data-detail]")).toBeNull();
  });

  it("divides a long day's list into what nobody has been asked about, what is asked and what is developing", async () => {
    const host = await mount(crowd);
    await click(host.querySelector('[data-strip] [data-column="2027-02-05"]'));
    const list = host.querySelector<HTMLElement>('[data-day="2027-02-05"]')!;
    const parts = Array.from(list.querySelectorAll('[role="group"][aria-label="Show"] button')).map(text);
    expect(parts).toEqual(["All 42", "Nobody asked 22", "Asked 15", "Developing 5"]);
    await click(named(list, "Developing 5"));
    expect(list.querySelectorAll('[data-part="dates"] > li')).toHaveLength(5);
    expect(Array.from(list.querySelectorAll<HTMLElement>('[data-part="dates"] [data-mark]')).every((m) => m.dataset.mark === "developing")).toBe(true);
    // Each date leads to its notice, where a person is compared, asked or set aside.
    expect(Array.from(list.querySelectorAll<HTMLAnchorElement>('[data-part="dates"] a')).every((a) => a.getAttribute("href") === "/orbit/opportunities")).toBe(true);
  });
});

describe("the rings", () => {
  it("reads the ten weeks out beside the picture, parent dates before what needs someone", async () => {
    const host = await mount(crowd, "rings");
    const brief = host.querySelector<HTMLElement>("[data-brief]")!;
    expect(text(brief)).toContain("As things stand today");
    expect(text(brief.querySelector("h3"))).toBe("Ten asks close within two weeks.");
    expect(text(brief)).toContain("Nine of them close within seven days.");
    expect(Array.from(brief.querySelectorAll<HTMLElement>("[data-part]")).map((p) => p.dataset.part)).toEqual(["parents", "dates"]);
    expect(Array.from(brief.querySelectorAll('[data-part="parents"] button')).map(text)).toEqual(["Jan 5R43 · R44 · R41 +14", "Jan 25T32 · R25 · P01 +14", "Feb 5R012", "Feb 12P011", "Feb 16R21 · R032"]);
    expect(Array.from(brief.querySelectorAll<HTMLElement>("[data-next]")).map((n) => n.dataset.next)).toEqual(["decide", "waiting", "week", "next", "heaviest"]);
    // The reading's own controls are real ones: the keyboard reaches them.
    expect(Array.from(brief.querySelectorAll("button")).every((b) => b.getAttribute("tabindex") == null)).toBe(true);
  });

  it("looks ahead, and says what will have closed by then if nothing changes", async () => {
    const host = await mount(crowd, "rings");
    const brief = () => host.querySelector<HTMLElement>("[data-brief]")!;
    expect(Array.from(brief().querySelectorAll('[aria-label="Look ahead to"] button')).map(text)).toEqual(["Today", "Dec 28", "Jan 4", "Jan 11"]);
    expect(Array.from(host.querySelectorAll("[data-stretch-words]")).map(text)).toEqual(["No new asks16", "Ask now10", "Time to plan36"]);
    await click(named(brief(), "Jan 4"));
    expect(text(brief())).toContain("If nothing changes by Jan 4");
    expect(text(brief().querySelector("h3"))).toBe("Ten asks close with nobody asked.");
    expect(Array.from(host.querySelectorAll("[data-stretch-words]")).map(text)).toEqual(["No new asks16", "Closes first10", "Ask now34", "Time to plan2"]);
    expect(host.querySelectorAll('[data-dot][data-mark="lost"]')).toHaveLength(10);
    await click(brief().querySelector('[data-next="lost"]'));
    expect(text(host.querySelector("[data-detail]"))).toContain("Would close unasked10 asks close before then");
    // Looking ahead belongs to the rings: the line always shows today.
    await click(host.querySelector('[data-picture="line"]'));
    expect(host.querySelectorAll('[data-brick="lost"]')).toHaveLength(0);
  });

  it("raises a date's card from its dot, with the parent date it falls on said first", async () => {
    const host = await mount(crowd, "rings");
    const dot = host.querySelector<HTMLElement>('[data-dot="strip:60"]')!;
    await hover(dot);
    const card = host.querySelector<HTMLElement>('[data-card="strip:60"]')!;
    const said = text(card);
    expect(said).toContain("On the R01 parent date · 2 parent announcements");
    expect(said).toContain("Islet imaging methods, call 5");
    expect(said).toContain("Click for everything due Feb 5");
    expect(said.indexOf("On the R01 parent date")).toBeLessThan(said.indexOf("Islet imaging methods, call 5"));
  });

  it("lists a parent date's announcements from its label on the arc, from its square, and from the reading", async () => {
    const host = await mount(crowd, "rings");
    await hover(host.querySelector('[data-strip] [data-parent-label="2027-01-25"]'));
    expect(text(host.querySelector('[data-card="2027-01-25"]'))).toContain("4 NIH parent announcements");
    await hover(host.querySelector('[data-brief] [data-part="parents"] button'));
    expect(text(host.querySelector('[data-card="2027-01-05"]'))).toContain("NIH Small Business Innovation Research Grant, Phase I");

    await click(host.querySelector('[data-strip] [data-parent-day="2027-02-12"]'));
    const list = host.querySelector<HTMLElement>('[data-day="2027-02-12"]')!;
    expect(Array.from(list.querySelectorAll<HTMLElement>("[data-part]")).map((p) => p.dataset.part)).toEqual(["parents", "dates"]);
    expect(host.querySelector("[data-brief]")).toBeNull();
    await click(named(list, "Back to the reading"));
    expect(host.querySelector("[data-detail]")).toBeNull();
    expect(host.querySelector("[data-brief]")).not.toBeNull();
  });

  it("lists each side from its count, and a stretch from its words", async () => {
    const host = await mount(crowd, "rings");
    await click(host.querySelector('[data-side="unasked"]'));
    expect(text(host.querySelector("[data-detail]"))).toContain("Nobody asked55 dates still to ask about");
    await click(host.querySelector('[data-side="inHand"]'));
    expect(text(host.querySelector("[data-detail]"))).toContain("Asked70 dates with someone asked, answering or developing");
    await click(host.querySelector('[data-stretch-words="tight"]'));
    expect(text(host.querySelector("[data-detail]"))).toContain("Inside 30 days16 dates with nobody asked");
    await click(host.querySelector('[data-later="far"]'));
    expect(text(host.querySelector("[data-detail]"))).toContain("3+ years out2 dates");
  });

  it("says so in words when nothing needs anyone", async () => {
    const host = await mount({ dates: [], parents: [] }, "rings");
    expect(text(host.querySelector("[data-brief] h3"))).toBe("No ask closes in the next two weeks.");
    expect(text(host.querySelector("[data-brief]"))).toContain("No date in the ten weeks needs anyone right now.");
    expect(host.querySelectorAll("[data-dot]")).toHaveLength(0);
  });
});
