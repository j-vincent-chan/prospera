/**
 * @vitest-environment jsdom
 *
 * The Opportunities page as it is used: what a search sends and does not
 * leave behind, filters that come off, comparing, and answering in a row.
 * Everyone here is invented.
 */
import { cloneElement, act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ searches: [] as Array<Record<string, unknown>>, peeks: [] as Array<Record<string, unknown>>, searchesAs: [] as Array<Record<string, unknown>>, sent: [] as unknown[], interested: [] as unknown[], hold: null as null | Promise<void>, pushed: [] as string[], kept: [] as unknown[], dropped: [] as unknown[], alerts: [] as unknown[], ways: [] as Array<Record<string, unknown>>, waysAs: [] as Array<Record<string, unknown>>, waysFail: false }));
// The map of My research is read on the server, by code a browser test cannot load.
vi.mock("@/lib/orbit/connections/load", () => ({ loadOwnConnections: async () => null }));
vi.mock("@/lib/orbit/coauthors/load", () => ({ loadOwnCoAuthors: async () => null }));
vi.mock("@/lib/orbit/investigator/grant-themes-load", () => ({ loadOwnPaperGrants: async () => null }));
vi.mock("@/lib/orbit/investigator/evidence-load", () => ({ loadOwnEvidenceFor: async () => null }));
vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
// The page is run outside a server here, where React has no per-request cache.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", async () => {
  const { fixtureListSearch, fixtureWaysIn } = await import("@/lib/orbit/fixtures/investigator");
  return {
    // The ways into everything open: a read that carries no words.
    waysInAction: async (input: { token: string; calendar: "ucsf" }) => (server.ways.push(input), server.waysFail ? { ok: false, error: "not read" } : { ok: true, ways: fixtureWaysIn({ calendar: input.calendar }) }),
    searchListAction: async (input: { query: string; quick: []; order: "first"; calendar: "ucsf"; peek?: boolean }) => {
      // What the field asks as the words are typed is kept apart from a search that is run.
      if (input.peek) return server.peeks.push(input), { ok: true, result: fixtureListSearch(input.query, { ...input, narrow: !input.peek }) };
      server.searches.push(input);
      const hold = server.hold;
      server.hold = null;
      if (hold) await hold;
      return { ok: true, result: fixtureListSearch(input.query, { ...input, narrow: !input.peek }) };
    },
    answerCardAction: async (input: unknown) => (server.sent.push(input), { ok: true }),
    interestedAction: async (input: unknown) => (server.interested.push(input), { ok: true }),
    addDirectionAction: async () => ({ ok: true }),
    notMyLinkAction: async () => ({ ok: true }),
    saveSearchAction: async (input: { query: string }) => (server.kept.push(input), { ok: true, search: { id: "00000000-0000-4000-8000-000000000979", query: input.query, email: true } }),
    removeSavedSearchAction: async (input: unknown) => (server.dropped.push(input), { ok: true }),
    setSearchAlertAction: async (input: unknown) => (server.alerts.push(input), { ok: true }),
  };
});
vi.mock("@/app/actions/orbit-search-as-actions", async () => {
  const { fixtureListSearch, fixtureWaysIn } = await import("@/lib/orbit/fixtures/investigator");
  // The search someone looking at a person's pages runs: a read, with nothing of the person's own kept.
  return {
    waysInAsAction: async (input: { person: string; calendar: "ucsf" }) => (server.waysAs.push(input), { ok: true, ways: fixtureWaysIn({ calendar: input.calendar, looking: true }) }),
    searchAsAction: async (input: { person: string; query: string; quick: []; order: "first"; calendar: "ucsf"; peek?: boolean }) => ((input.peek ? server.peeks : server.searchesAs).push(input), { ok: true, result: fixtureListSearch(input.query, { ...input, narrow: !input.peek }) }),
  };
});
vi.mock("@/app/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: (to: string) => void server.pushed.push(to) }),
  usePathname: () => "/orbit/me/opportunities",
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { MeShell } from "@/components/orbit/investigator/me-shell";
import { interestPath, viewAsToken } from "@/lib/orbit/links/paths";
import { said } from "@/components/orbit/__support__/said";

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const open = (page: string[], searchParams: Record<string, string> = {}) => OwnPages({ params: { page }, searchParams });
beforeEach(() => {
  vi.stubEnv("ORBIT_FIXTURES", "1");
  vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
});
afterEach(() => vi.unstubAllEnvs());

/** One of Opportunities' three lists. The chart above them is streamed in by the server, which a browser test cannot do. It has tests of its own. */
const listed = async (view: string, searchParams: Record<string, string> = {}) => cloneElement((await open(["opportunities"], view === "today" ? searchParams : { ...searchParams, view })) as ReactElement, { chart: null });
/** Moves to another list as a link does: the frame stays, and the page under it is the server's new one. */
let go: (view: string) => Promise<void> = async () => {};

/** The list named, or the second of the three with more in its address. */
/** The same page as someone looking at the person's pages is handed it: their key in place of the person's own, and no saved searches. */
const lookedAt = (page: ReactElement, as: string): ReactElement => {
  const own = page as ReactElement<{ token: string; children: ReactElement<{ token: string }> }>;
  return cloneElement(own, { token: as, searches: null, children: cloneElement(own.props.children, { token: as }) } as never);
};

async function mount(at: string | Record<string, string> = "all", more: Record<string, string> = {}, as: string | null = null) {
  const view = typeof at === "string" ? at : "all";
  const searchParams = typeof at === "string" ? more : at;
  const child = as ? lookedAt(await listed(view, searchParams), as) : await listed(view, searchParams);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    server.searches.length = server.peeks.length = server.searchesAs.length = server.sent.length = server.interested.length = server.pushed.length = server.kept.length = server.dropped.length = server.alerts.length = server.ways.length = server.waysAs.length = 0;
    server.hold = null;
    server.waysFail = false;
  });
  const draw = (page: ReactElement) =>
    act(async () =>
      root.render(
        <MeShell fontVariables="font-a" fixtures={false} record={false} {...(as ? { token: as } : {})}>
          {page}
        </MeShell>,
      ),
    );
  await draw(child);
  go = async (to) => {
    await draw(await listed(to, searchParams));
    await act(async () => {});
  };
  return host;
}
const press = async (el: Element | null | undefined) => {
  if (!el) throw new Error("nothing to press");
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const button = (host: Element, word: string | RegExp) => Array.from(host.querySelectorAll("button")).find((b) => (typeof word === "string" ? b.textContent!.replace(/[✓+]/g, "").trim() === word : word.test(b.getAttribute("aria-label") ?? b.textContent!)));
/** A box in the column that narrows a search's results. */
const box = (host: Element, group: string, word: string) => {
  const found = Array.from(host.querySelectorAll(`[data-narrow-group="${group}"] label`)).find((l) => l.querySelector("span")!.textContent === word);
  if (!found) throw new Error(`no box “${word}” under ${group}`);
  return found.querySelector("input")!;
};
const ids = (host: Element) => Array.from(host.querySelectorAll("[data-row]")).map((r) => r.getAttribute("data-row")!);
async function search(host: Element, words: string) {
  const field = host.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, words);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(host.querySelector('[data-fk="run-search"]'));
}

describe("the addresses", () => {
  it("Search has no address of its own, and the person's own address opens on Overview", async () => {
    await expect(open(["search"])).rejects.toThrow("NOT_FOUND");
    // The person's own address opens on Overview. One that names a list leads to it.
    await expect(open([])).rejects.toThrow("REDIRECT /orbit/me/overview");
    await expect(open([], { view: "all" })).rejects.toThrow("REDIRECT /orbit/me/opportunities?view=all");
  });
});

describe("opened from one of their own interests", () => {
  const MINE = "00000000-0000-4000-8000-000000000951";

  it("begins on what is open for its words, which the address never holds", async () => {
    expect(interestPath("me", MINE)).toBe(`/orbit/me/opportunities?view=all&interest=${MINE}`);
    const host = await mount({ interest: MINE });
    expect(server.searches).toEqual([expect.objectContaining({ query: "Spatial methods for mapping islets", quick: [], order: "first" })]);
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("Spatial methods for mapping islets");
    expect(host.querySelector('[aria-label="Results"]')).not.toBeNull();
    // It is a search like any other from here: other words can be looked for, and it is run once only.
    await search(host, "islet");
    expect(server.searches.map((s) => s.query)).toEqual(["Spatial methods for mapping islets", "islet"]);
  });

  it("is the plain list where the address names no interest of theirs", async () => {
    for (const interest of ["00000000-0000-4000-8000-000000000999", "Spatial methods for mapping islets", ""]) {
      const host = await mount({ interest });
      expect(server.searches, interest).toEqual([]);
      expect(host.querySelector<HTMLInputElement>('input[type="search"]')!.value, interest).toBe("");
      expect(host.querySelector('[aria-label="Opportunities"]'), interest).not.toBeNull();
    }
  });
});

describe("searching", () => {
  it("sends the words in the request, and leaves them out of the address", async () => {
    const host = await mount();
    const before = window.location.href;
    await search(host, "diabetes");
    expect(server.searches).toEqual([{ token: "me", query: "diabetes", quick: [], order: "first", calendar: "ucsf" }]);
    expect(window.location.href).toBe(before);
    expect(host.innerHTML).not.toMatch(/href="[^"]*diabetes/);
    expect(ids(host).length).toBeGreaterThan(0);
  });

  it("a filter that was understood comes off with its words, and clearing brings the matches back", async () => {
    const host = await mount();
    const mine = ids(host);
    await search(host, "R01 due before March");
    await press(button(host, /^Remove R01$/));
    expect(server.searches.at(-1)!.query).toBe("due before March");
    await press(button(host, "Clear, and show what fits you"));
    expect(ids(host)).toEqual(mine);
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("");
  });

  it("a filter or an order asks the server again, over everything that matched", async () => {
    const host = await mount();
    await search(host, "diabetes");
    // Beside a search's results the list's filters are boxes in the column, not chips above the list.
    expect(button(host, "$250,000 or more")).toBeUndefined();
    await press(box(host, "Your time and terms", "$250,000 or more"));
    expect(server.searches.at(-1)).toMatchObject({ query: "diabetes", quick: ["amount"] });
    expect(box(host, "Your time and terms", "$250,000 or more").checked).toBe(true);
  });

  /** The number beside a box, and the number in a search's headline. */
  const beside = (host: Element, group: string, word: string) => Number(box(host, group, word).closest("label")!.textContent!.replace(/,/g, "").match(/(\d+)$/)![1]);
  const headline = (host: Element) => Number(host.querySelector("h2[role=status]")!.textContent!.replace(/,/g, "").match(/\d+/)![0]);
  const words = (host: Element) => host.querySelector<HTMLInputElement>('input[type="search"]')!.value;

  it("a column beside the results narrows them: a box changes the words in the field, and finds the number it showed", async () => {
    const host = await mount();
    // Their own matches have no column: it belongs to a search.
    expect(host.querySelector("[data-narrow]")).toBeNull();
    await search(host, "R01 due before March");
    expect(Array.from(host.querySelectorAll("[data-narrow-group]")).map((g) => g.getAttribute("data-narrow-group"))).toEqual(["Due", "Kind of award", "Your time and terms"]);
    // What was typed is ticked here too.
    expect(box(host, "Kind of award", "R01").checked).toBe(true);

    // When it is due is one choice at a time: a month takes the place of what was typed.
    const february = beside(host, "Due", "In February");
    await press(box(host, "Due", "In February"));
    expect(words(host)).toBe("R01 due in February");
    expect(server.searches.at(-1)).toMatchObject({ query: "R01 due in February", quick: [] });
    expect(headline(host)).toBe(february);
    expect(box(host, "Due", "In February").checked).toBe(true);
    await press(box(host, "Due", "In March"));
    expect(words(host)).toBe("R01 due in March");
    expect(box(host, "Due", "In February").checked).toBe(false);

    // Kinds of award add up: a second one widens the search, and unticking takes its word out again.
    await press(box(host, "Kind of award", "R21"));
    expect(words(host)).toBe("R01 due in March R21");
    expect(box(host, "Kind of award", "R01").checked && box(host, "Kind of award", "R21").checked).toBe(true);
    await press(box(host, "Kind of award", "R01"));
    expect(words(host)).toBe("due in March R21");
    // The chips over the results say the same thing, and take the same words away.
    await press(host.querySelector('[aria-label="Remove R21"]'));
    expect(words(host)).toBe("due in March");
    expect(box(host, "Kind of award", "R21").checked).toBe(false);
  });

  it("a search that finds nothing says what each part taken away would find, and a press finds that many", async () => {
    const host = await mount();
    await search(host, "R01 islet due in January");
    expect(host.querySelector("h2[role=status]")!.textContent).toBe("No open or forecast notice has all three parts.");
    // Nothing to narrow, and nothing to order: the column and the list's controls are left out.
    expect(host.querySelector("[data-narrow]")).toBeNull();
    expect(button(host, "Time enough to write")).toBeUndefined();
    const drops = () => Array.from(host.querySelectorAll<HTMLButtonElement>("[data-drop]"));
    // A part whose leaving would still find nothing is not offered.
    expect(drops().map((b) => b.querySelector("span")!.textContent)).toEqual(["Any kind of award", "Without “islet”"]);
    // The closest are listed below, each with the one part it does not have.
    expect(host.querySelector('ul[aria-label="Closest notices"]')).not.toBeNull();
    expect(Array.from(host.querySelectorAll("[data-miss]")).map((m) => m.textContent)).toEqual(["Misses “R01”", "Does not say “islet”", "Does not say “islet”"]);
    // Saving it is still offered: that is how to hear when something arrives.
    expect(host.querySelector('[data-fk="save-search"]')).not.toBeNull();

    const said = Number(drops()[1]!.textContent!.match(/(\d+) opportunit/)![1]);
    await press(drops()[1]);
    expect(words(host)).toBe("R01 due in January");
    expect(headline(host)).toBe(said);
    expect(host.querySelector("[data-none]")).toBeNull();
    expect(host.querySelector("[data-narrow]")).not.toBeNull();
  });

  it("one of the list's filters is a part like any other, and taking it away keeps the words", async () => {
    const host = await mount();
    // Put on over their own list, it is still on when the search is run. (Beside results, a box that would find nothing cannot be ticked.)
    await press(button(host, "No trial needed"));
    await search(host, "islet");
    expect(host.querySelector("h2[role=status]")!.textContent).toBe("No open or forecast notice has both parts.");
    const drop = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-drop]")).find((b) => b.textContent!.startsWith("Without “No trial needed”"))!;
    await press(drop);
    expect(server.searches.at(-1)).toMatchObject({ query: "islet", quick: [] });
    expect(words(host)).toBe("islet");
    expect(host.querySelector("[data-none]")).toBeNull();
  });

  it("a word nothing open uses has nothing to take away: everything open is offered", async () => {
    const host = await mount();
    await search(host, "zzzq");
    expect(host.querySelector("h2[role=status]")!.textContent).toBe("Nothing open or forecast matches that.");
    expect(host.querySelector("[data-drop]")).toBeNull();
    expect(host.querySelector('ul[aria-label="Closest notices"]')).toBeNull();
    await press(host.querySelector('[data-none] [data-fk="browse-all"]'));
    expect(server.searches.at(-1)).toMatchObject({ query: "", browse: true });
    // With other parts beside it, the page says which part is the trouble.
    await search(host, "R01 zzzq due in January");
    expect(host.querySelector("[data-none-gone]")!.textContent).toBe("No open or forecast notice has “zzzq” at all.");
  });

  it("the last box unticked leaves everything open, and not the person's own list", async () => {
    const host = await mount({ matches: "0" });
    await press(host.querySelector('[data-fk="browse-all"]'));
    const nih = beside(host, "Sponsor", "NIH");
    await press(box(host, "Sponsor", "NIH"));
    expect(words(host)).toBe("NIH");
    expect(headline(host)).toBe(nih);
    await press(box(host, "Sponsor", "NIH"));
    expect(server.searches.at(-1)).toEqual({ token: "me", query: "", quick: [], order: "first", calendar: "ucsf", browse: true });
    expect(words(host)).toBe("");
    expect(host.querySelector("[data-narrow]")).not.toBeNull();
  });

  it("shows the latest search, even when an earlier one answers after it", async () => {
    const host = await mount();
    let release = () => {};
    server.hold = new Promise((done) => (release = done));
    // Two searches, one after the other, with the first held back. The second is sent with Enter: the button waits for the first.
    await search(host, "R01 due before March");
    const field = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "foundations");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void field.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await act(async () => {});
    const shown = ids(host);
    await act(async () => release());
    expect(ids(host)).toEqual(shown);
    expect(button(host, /^Remove Foundations/)).toBeTruthy();
  });

  it("“I'm interested” is sent only when pressed, and only offered where nothing connects it", async () => {
    const host = await mount();
    const mine = new Set(ids(host));
    await search(host, "rural");
    const row = Array.from(host.querySelectorAll("[data-row]")).find((r) => !mine.has(r.getAttribute("data-row")!) && !r.textContent!.includes("not open yet") && !r.textContent!.includes("The sponsor lists"))!;
    await press(button(row, /^Open /));
    expect(server.interested).toEqual([]);
    await press(button(row, /^I’m interested/));
    expect(server.interested).toEqual([{ token: "me", opportunityId: row.getAttribute("data-row") }]);
    expect(row.textContent).toContain("was told");
  });

  it("someone looking at their pages can search, and is not offered “I'm interested”", async () => {
    // Saying so is the person's alone. The button was drawn here once, and pressing it was refused as a link "not valid any more".
    const AS = viewAsToken("00000000-0000-4000-8000-000000000001");
    const host = await mount("all", {}, AS);
    const mine = new Set(ids(host));
    await search(host, "rural");
    expect(server.searchesAs).toEqual([expect.objectContaining({ person: "00000000-0000-4000-8000-000000000001", query: "rural" })]);
    expect(server.searches).toEqual([]);
    const rows = Array.from(host.querySelectorAll("[data-row]")).filter((r) => !mine.has(r.getAttribute("data-row")!) && !r.textContent!.includes("not open yet") && !r.textContent!.includes("The sponsor lists"));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      await press(button(row, /^Open /));
      expect(button(row, /^I’m interested/), row.textContent!.slice(0, 60)).toBeUndefined();
      expect(button(row, /Bookmark/), row.textContent!.slice(0, 60)).toBeUndefined();
    }
    expect(host.querySelector('[data-interest-note="theirs"]')!.textContent).toBe("Only they can say they are interested. On their own page a button here tells Fixtures team.");
    expect(host.querySelector('[data-interest-note="own"]')).toBeNull();
    expect(server.interested).toEqual([]);
  });
});

describe("the search field", () => {
  const field = (host: Element) => host.querySelector<HTMLInputElement>('[data-search-bar] input[type="search"]')!;
  const typed = async (host: Element, words: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(host), words);
      field(host).dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  /** The field is put to use, as a press or a tab into it does. */
  const used = async (host: Element) => {
    await act(async () => field(host).focus());
    return host.querySelector("[data-search-panel]");
  };
  const key = async (on: Element, name: string) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));

  it("is one slim field on the line of the three lists, and nothing else until it is used, also for someone who has saved nothing", async () => {
    for (const view of ["today", "all", "pursuing"]) {
      const host = await mount(view, { searches: "0" });
      const bar = host.querySelector("[data-search-bar]")!;
      expect(bar.querySelectorAll('form[role="search"] input[type="search"]'), view).toHaveLength(1);
      expect(host.querySelectorAll('input[type="search"]'), view).toHaveLength(1);
      // On the lists' line, after the lists: not a block of its own above them.
      expect(bar.parentElement, view).toBe(host.querySelector("[data-lists-line]"));
      expect(bar.previousElementSibling, view).toBe(host.querySelector("[data-views]"));
      // At rest: no button, no examples, no saved searches, no line about what is kept.
      expect(bar.querySelectorAll("button"), view).toHaveLength(0);
      expect(bar.querySelector("[data-search-panel]"), view).toBeNull();
      expect(bar.textContent, view).toBe("Search everything open or forecast, by topic, sponsor, kind of award, amount or month/");
      const panel = (await used(host))!;
      expect(panel.querySelector("[data-saved-searches]"), view).toBeNull();
      expect(panel.querySelector("[data-search-kept]")!.textContent, view).toMatch(/^What you search for is not kept, and .+ does not see it, unless you save a search: a saved search is kept for you alone\.$/);
      // Their own ways in come first, then the examples; nothing of anyone's is saved here.
      expect(Array.from(panel.querySelectorAll("button:not([data-way]):not([data-way-theme])")).map((b) => b.textContent), view).toEqual(["R01 due before March", "over $300k", "early career", "foundations", expect.stringMatching(/^Browse all [\d,]+$/), "Search"]);
      expect(panel.querySelectorAll("[data-way], [data-way-theme]").length, view).toBeGreaterThan(2);
    }
  });

  it("the header's Search button puts the cursor in the field, which opens its panel", async () => {
    // The lists' line is under the chart, so the header keeps its way to the field.
    const host = await mount("today");
    await act(async () => Array.from(host.querySelectorAll<HTMLAnchorElement>("header a")).find((a) => a.textContent === "Search\u00a0everything")!.click());
    expect(document.activeElement).toBe(field(host));
    expect(host.querySelector("[data-search-panel]")).not.toBeNull();
  });

  it("the panel closes on Escape, on a press elsewhere, and when a search is run: the words stay", async () => {
    const host = await mount("all");
    await typed(host, "kidney");
    expect(host.querySelector("[data-search-panel]")).not.toBeNull();
    await key(field(host), "Escape");
    expect(host.querySelector("[data-search-panel]")).toBeNull();
    expect(field(host).value).toBe("kidney");
    // A press inside the panel is still the search. One anywhere else is not.
    const panel = (await act(async () => field(host).click()), host.querySelector("[data-search-panel]")!);
    await act(async () => void panel.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(host.querySelector("[data-search-panel]")).not.toBeNull();
    await act(async () => void host.querySelector("h1")!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(host.querySelector("[data-search-panel]")).toBeNull();
    await act(async () => field(host).click());
    await press(host.querySelector('[data-fk="run-search"]'));
    expect(host.querySelector("[data-search-panel]")).toBeNull();
    expect(server.searches.map((s) => s.query)).toEqual(["kidney"]);
    expect(field(host).value).toBe("kidney");
  });

  it("“/” puts the cursor in the field, and is left alone where something is being typed", async () => {
    const host = await mount("all");
    await act(async () => (document.activeElement as HTMLElement | null)?.blur());
    await key(document.body, "/");
    expect(document.activeElement).toBe(field(host));
    expect(host.querySelector("[data-search-panel]")).not.toBeNull();
    // In the field itself it is a character like any other.
    const slash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    await act(async () => void field(host).dispatchEvent(slash));
    expect(slash.defaultPrevented).toBe(false);
  });

  it("a list with nothing matched to them still leads to everything open, in one press", async () => {
    const host = await mount({ matches: "0" });
    expect(ids(host)).toEqual([]);
    await press(host.querySelector('[data-fk="browse-all"]'));
    expect(server.searches).toEqual([{ token: "me", query: "", quick: [], order: "first", calendar: "ucsf", browse: true }]);
    expect(ids(host).length).toBeGreaterThan(5);
  });

  /** The number a way in shows, and the number in a search's headline. */
  const shown = (el: Element | null | undefined) => Number(el!.textContent!.replace(/,/g, "").match(/\d+/g)!.pop());
  const found = (host: Element) => Number(host.querySelector("h2[role=status]")!.textContent!.replace(/,/g, "").match(/\d+/)![0]);

  it("with nothing matched, the page is filled with the ways into everything open, and each one finds the number it shows", async () => {
    const host = await mount({ matches: "0" });
    // Asked for once, with no words in the request.
    expect(server.ways).toEqual([{ token: "me", calendar: "ucsf" }]);
    const ways = host.querySelector('[data-ways="full"]')!;
    expect(ways.querySelector("h2")!.textContent).toBe("Look through everything that is open.");
    expect(ways.querySelector("[data-ways-total]")!.textContent).toMatch(/^[\d,]+ open/);
    // The list's own controls are for a list, and there is none.
    expect(host.textContent).not.toContain("What fits your work, and your time.");
    expect(button(host, "Time enough to write")).toBeUndefined();
    // The field says how much there is to search.
    expect(field(host).placeholder).toMatch(/^Search all [\d,]+ open notices$/);

    // One of their own themes: its name goes in the field as words, and the search finds what the card said.
    const theme = ways.querySelector("[data-way-theme]")!;
    expect(theme.textContent).toContain("Type 1 diabetes");
    expect(theme.textContent).toMatch(/of your papers/);
    const themed = Number(theme.textContent!.match(/(\d+) open notice/)![1]);
    await press(theme);
    expect(server.searches.at(-1)).toMatchObject({ query: "type 1 diabetes" });
    expect(field(host).value).toBe("type 1 diabetes");
    expect(found(host)).toBe(themed);
    expect(host.querySelector("[data-ways]")).toBeNull();

    // Cleared, the ways in are back, and were not asked for again.
    await press(button(host, "Clear, and show what fits you"));
    expect(server.ways).toHaveLength(1);
    for (const at of ['[data-way="due in February"]', '[data-way="NIH"]', '[data-way="R01"]', '[data-way="early career"]', "[data-way-saved]"]) {
      const way = host.querySelector(`[data-ways="full"] ${at}`)!;
      const said = shown(way);
      await press(way);
      expect([at, found(host)]).toEqual([at, said]);
      await press(button(host, "Clear, and show what fits you"));
    }
    // A month's bar says its number to someone who cannot see its height.
    expect(host.querySelector('[data-way="due in February"]')!.getAttribute("aria-label")).toMatch(/^Due in February: [\d,]+ notices$/);
  });

  it("with nothing matched, NIH's general announcements are still one press away, and the ways in come back after", async () => {
    const host = await mount({ matches: "0" });
    const general = Array.from(host.querySelectorAll('[aria-label="Show"] button')).find((b) => b.textContent!.startsWith("General NIH"));
    await press(general);
    expect(host.querySelector("[data-ways]")).toBeNull();
    expect(ids(host).length).toBeGreaterThan(0);
    await press(Array.from(host.querySelectorAll('[aria-label="Show"] button')).find((b) => b.textContent!.startsWith("For you")));
    expect(host.querySelector('[data-ways="full"]')).not.toBeNull();
    expect(server.ways).toHaveLength(1);
  });

  it("where the ways in cannot be read, the page says so plainly and still leads to everything open", async () => {
    server.waysFail = true;
    const host = await mount({ matches: "0" });
    expect(host.querySelector("[data-ways]")).toBeNull();
    expect(host.textContent).toContain("Nothing here yet.");
    await press(host.querySelector('[data-fk="browse-all"]'));
    expect(ids(host).length).toBeGreaterThan(5);
  });

  it("before a word is typed the field offers their own ways in, asked for when it is first used", async () => {
    const host = await mount("all");
    // A page that is only read does not ask.
    expect(server.ways).toEqual([]);
    await act(async () => field(host).focus());
    await act(async () => {});
    expect(server.ways).toEqual([{ token: "me", calendar: "ucsf" }]);
    const panel = host.querySelector("[data-search-panel]")!;
    const short = panel.querySelector('[data-ways="short"]')!;
    expect(short.querySelector("[data-way-theme]")!.textContent).toMatch(/Type 1 diabetes.*\d+ open/);
    expect(Array.from(short.querySelectorAll("[data-way]")).map((b) => b.getAttribute("data-way"))).toEqual(["due in January", "due in February", "due in March"]);
    expect(host.querySelector("[data-open-count]")!.textContent).toMatch(/^[\d,]+ open$/);
    // Their saved searches say how many each finds today.
    expect(panel.querySelector("[data-saved-search]")!.textContent).toMatch(/islet\d+/);
    expect(button(panel, /^Browse all [\d,]+$/)).toBeDefined();

    const month = short.querySelector('[data-way="due in January"]')!;
    const said = shown(month);
    await press(month);
    expect(host.querySelector("[data-search-panel]")).toBeNull();
    expect(field(host).value).toBe("due in January");
    expect(found(host)).toBe(said);
    // Used again: what came the first time is still there, and is not asked for twice.
    await act(async () => field(host).click());
    expect(server.ways).toHaveLength(1);
  });

  it("someone looking at their pages is given the ways in without the person's saved searches", async () => {
    const as = viewAsToken("00000000-0000-4000-8000-000000000001");
    const host = await mount({ matches: "0" }, {}, as);
    expect(server.ways).toEqual([]);
    expect(server.waysAs).toEqual([{ person: "00000000-0000-4000-8000-000000000001", calendar: "ucsf" }]);
    const ways = host.querySelector('[data-ways="full"]')!;
    expect(ways.querySelector("[data-way-theme]")).not.toBeNull();
    expect(ways.querySelector("[data-way-saved]")).toBeNull();
    expect(ways.textContent).not.toContain("Your saved searches");
  });

  /** The typing pauses, and the server's answer is drawn. */
  const paused = () => act(async () => void (await new Promise((done) => setTimeout(done, 320))));
  const chips = (host: Element, at: string) => Array.from(host.querySelectorAll(`${at} button`)).map((b) => b.textContent!.replace(/\s+/g, " ").trim());

  it("as the words are typed it says what they are understood as, how many answer, the first few, and what one press would change", async () => {
    const host = await mount("today");
    // Letter by letter: only the words the typing stopped on are asked about.
    for (const words of ["R0", "R01 due", "R01 due before March"]) await typed(host, words);
    const panel = host.querySelector("[data-search-panel]")!;
    // The examples and saved searches make way, and nothing is said before the server answers.
    expect([panel.querySelector("[data-saved-searches]"), panel.querySelector('[data-fk="browse"]')]).toEqual([null, null]);
    expect(panel.querySelector("[data-search-peek]")!.textContent).toBe("Looking…");
    await paused();
    expect(server.peeks).toEqual([{ token: "me", query: "R01 due before March", quick: [], order: "first", calendar: "ucsf", peek: true }]);
    // A search was not run: the page is still the list it was, and its address has not changed.
    expect([server.searches, server.pushed]).toEqual([[], []]);
    expect(Array.from(panel.querySelectorAll('[aria-label^="Remove "]')).map((b) => b.getAttribute("aria-label"))).toEqual(["Remove Due before March", "Remove R01"]);
    const count = panel.querySelector("[data-peek-count]")!.textContent!;
    expect(count).toMatch(/^(\d+) opportunities, /);
    const total = count.match(/^\d+/)![0];
    expect(panel.querySelectorAll("[data-peek-row]")).toHaveLength(3);
    expect(chips(panel, "[data-peek-changes]").map((c) => c.replace(/[\d,]+$/, ""))).toEqual(["−Any date", "−Any kind of award", "+Time enough to write", "+No trial needed"]);
    expect(panel.querySelector('[data-fk="run-search"]')!.textContent).toBe(`See all ${total}`);
    expect(panel.querySelector("[data-search-kept]")).not.toBeNull();
    expect(host.innerHTML).not.toMatch(/href="[^"]*(R01|March)/);
  });

  it("one press changes the words or puts a filter on, the count follows, and See all shows that search with the filter on", async () => {
    const host = await mount("all");
    await typed(host, "R01 due before March");
    await paused();
    const panel = host.querySelector("[data-search-panel]")!;
    const number = (chip: Element | undefined) => chip!.textContent!.match(/([\d,]+)$/)![1]!;
    const change = (word: string) => Array.from(panel.querySelectorAll("[data-peek-changes] button")).find((b) => b.textContent!.includes(word));
    const shown = () => panel.querySelector("[data-peek-count]")!.textContent!.match(/^[\d,]+/)![0];
    // Taking the date away: the field holds what is left, and the number is the one the chip promised.
    const anyDate = number(change("Any date"));
    await press(change("Any date"));
    expect(field(host).value).toBe("R01");
    expect(document.activeElement).toBe(field(host));
    await paused();
    expect(shown()).toBe(anyDate);
    // One of the list's own filters: on in one press, and shown with what was understood, where it can be taken off again.
    const enough = number(change("Time enough to write"));
    await press(change("Time enough to write"));
    await paused();
    expect(server.peeks.at(-1)).toMatchObject({ query: "R01", quick: ["time"] });
    expect(shown()).toBe(enough);
    expect(change("Time enough to write")).toBeUndefined();
    expect(panel.querySelector('[aria-label="Remove Time enough to write"]')).not.toBeNull();
    // Taking an understood part away by its own chip.
    await press(panel.querySelector('[aria-label="Remove R01"]'));
    expect(field(host).value).toBe("");
    await typed(host, "R01");
    await paused();
    await press(host.querySelector('[data-fk="run-search"]'));
    expect(server.searches).toEqual([{ token: "me", query: "R01", quick: ["time"], order: "first", calendar: "ucsf" }]);
    expect(host.querySelector('h2[role="status"]')!.textContent).toMatch(new RegExp(`^${enough} opportunit`));
    // The filter put on in the field's panel is on in the column beside the results.
    expect(box(host, "Your time and terms", "Time enough to write").checked).toBe(true);
  });

  it("a search can be saved from the panel, and one that finds nothing says which part to take away", async () => {
    const host = await mount("all");
    await typed(host, "kidney");
    await paused();
    await press(host.querySelector('[data-fk="save-search-peek"]'));
    expect(server.kept).toEqual([{ token: "me", query: "kidney" }]);
    expect([host.querySelector('[data-fk="save-search-peek"]'), host.querySelector("[data-peek-saved]")!.textContent]).toEqual([null, "✓Saved"]);
    await typed(host, "foundations early career");
    await paused();
    const panel = host.querySelector("[data-search-panel]")!;
    expect(panel.querySelector("[data-peek-count]")!.textContent).toBe("Nothing open or forecast matches that.");
    expect(panel.querySelectorAll("[data-peek-row]")).toHaveLength(0);
    expect(panel.querySelector("[data-peek-changes]")!.textContent).toMatch(/^One press finds more−Without “Early-career”\d+−Any sponsor\d+$/);
    expect(panel.querySelector('[data-fk="run-search"]')!.textContent).toBe("Search");
  });

  it("someone looking at their pages is answered as they type too, as themselves, and is not offered to save", async () => {
    const as = viewAsToken("00000000-0000-4000-8000-000000000001");
    const host = await mount("all", {}, as);
    await typed(host, "rural");
    await paused();
    expect([server.peeks.length, server.peeks[0]]).toEqual([1, expect.objectContaining({ person: "00000000-0000-4000-8000-000000000001", query: "rural", peek: true })]);
    expect(host.querySelector("[data-peek-count]")!.textContent).toMatch(/opportunit/);
    expect(host.querySelector('[data-fk="save-search-peek"]')).toBeNull();
    expect(host.querySelector("[data-search-kept]")!.textContent).toBe("A search you run here is not kept, and it is not shown to them.");
  });

  it("from another list it moves to All opportunities, whose address holds nothing typed, and the search is run there", async () => {
    const host = await mount("today");
    await typed(host, "diabetes");
    await press(host.querySelector('[data-fk="run-search"]'));
    expect(server.pushed).toEqual(["/orbit/me/opportunities?view=all"]);
    // Nothing is asked of the server until the list that shows results is there.
    expect(server.searches).toEqual([]);
    await go("all");
    expect(server.searches).toEqual([{ token: "me", query: "diabetes", quick: [], order: "first", calendar: "ucsf" }]);
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("diabetes");
    expect(host.querySelector('h2[role="status"]')!.textContent).toMatch(/opportunit/);
    expect(ids(host).length).toBeGreaterThan(0);
    expect(host.innerHTML).not.toMatch(/href="[^"]*diabetes/);
  });

  it("looks through everything open with no words, also where nothing was matched to them", async () => {
    const host = await mount("all");
    await used(host);
    await press(host.querySelector('[data-fk="browse"]'));
    expect(server.pushed).toEqual([]);
    expect(server.searches).toEqual([{ token: "me", query: "", quick: [], order: "first", calendar: "ucsf", browse: true }]);
    expect(host.querySelector('h2[role="status"]')!.textContent).toMatch(/^[\d,]+ opportunities open or forecast, /);
    expect(ids(host).length).toBeGreaterThan(5);
    // There are no words to save, and an order keeps looking through everything.
    expect(host.querySelector('[data-fk="save-search"]')).toBeNull();
    await act(async () => {
      const order = host.querySelector("select")!;
      order.value = "amount";
      order.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {});
    expect(server.searches[1]).toEqual({ token: "me", query: "", quick: [], order: "amount", calendar: "ucsf", browse: true });
    await press(button(host, "Clear, and show what fits you"));
    expect(host.querySelector('h2[role="status"]')).toBeNull();
  });

  it("a search is kept only when the person presses to save it, and a saved one runs again in one press", async () => {
    const host = await mount("all");
    // Their saved searches are in the field's panel, not on the page at rest.
    expect(host.querySelector("[data-saved-search]")).toBeNull();
    await used(host);
    expect(Array.from(host.querySelectorAll("[data-saved-search]")).map((b) => b.textContent!.replace(/: run this saved search$/, ""))).toEqual([expect.stringMatching(/^islet\d+$/), expect.stringMatching(/^R01 due before March\d+$/)]);
    await typed(host, "kidney");
    await press(host.querySelector('[data-fk="run-search"]'));
    expect(server.kept).toEqual([]);
    await press(host.querySelector('[data-fk="save-search"]'));
    expect(server.kept).toEqual([{ token: "me", query: "kidney" }]);
    expect(host.querySelector("[data-search-saved]")!.textContent).toBe("✓Saved");
    expect(host.querySelector('[data-fk="save-search"]')).toBeNull();
    // With the field empty again, the panel lists what is saved, the newest first.
    await typed(host, "");
    expect(Array.from(host.querySelectorAll("[data-saved-search]"))[0]!.textContent).toContain("kidney");
    // One already saved says so, and is not offered again.
    await press(Array.from(host.querySelectorAll("[data-saved-search]")).find((b) => b.textContent!.startsWith("islet")));
    expect(server.searches.at(-1)).toMatchObject({ query: "islet" });
    expect(host.querySelector("[data-search-saved]")).not.toBeNull();
  });

  it("email is a choice for each saved search, a search can be removed, and the page says whether emails are sent", async () => {
    const host = await mount("today");
    await used(host);
    expect(host.querySelector("#me-saved-manage")).toBeNull();
    await press(button(host, "Manage"));
    const boxes = () => Array.from(host.querySelectorAll<HTMLInputElement>('#me-saved-manage input[type="checkbox"]'));
    expect(boxes().map((b) => b.checked)).toEqual([true, false]);
    const alertLine = host.querySelector("[data-alert-line]")!;
    expect(said(alertLine)).toBe("Email alerts are not switched on yet. Your saved searches are kept until they are.");
    // Who sees them is behind the "?", and still in the page.
    expect(text(alertLine.querySelector('[role="tooltip"]'))).toBe("Only you can see your saved searches.");
    await press(boxes()[0]);
    expect(server.alerts).toEqual([{ token: "me", id: "00000000-0000-4000-8000-000000000971", email: false }]);
    await press(Array.from(host.querySelectorAll("#me-saved-manage button")).find((b) => b.textContent!.startsWith("Remove") && b.textContent!.includes("R01")));
    expect(server.dropped).toEqual([{ token: "me", id: "00000000-0000-4000-8000-000000000972" }]);
  });
});

describe("NIH's general announcements", () => {
  it("are a list of their own under All opportunities, by next date, and say what they are", async () => {
    const host = await mount();
    const mine = ids(host);
    await press(button(host, /^General NIH/));
    expect(host.querySelector("[data-general-note]")!.textContent).toContain("Parent R01");
    const rows = Array.from(host.querySelectorAll("[data-row]"));
    expect(rows.length).toBe(6);
    expect(rows.map((r) => r.getAttribute("data-row")).some((id) => mine.includes(id!))).toBe(false);
    expect(rows[0].textContent).toContain("NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)");
    expect(rows[0].textContent).toContain("Due Feb 5");
    expect(rows.every((r) => r.textContent!.includes("Open to any field"))).toBe(true);
    // Small business awards are a company's to apply for, and are not listed.
    expect(host.textContent).not.toContain("Small Business");
    // The order is by date until another is asked for.
    expect(Array.from(host.querySelectorAll("option")).map((o) => o.textContent)).toContain("Next date first");
  });

  it("their next dates are a block on the first list, by day, and it leads to the list of them", async () => {
    const host = await mount("today");
    const block = host.querySelector("[data-general-dates]")!;
    expect(block.querySelector("h2")!.textContent).toBe("NIH general announcements");
    expect(block.textContent).toContain("Open to any field");
    const days = Array.from(block.querySelectorAll("[data-general-day]"));
    expect(days.map((d) => d.getAttribute("data-general-day"))).toEqual(["2027-02-05", "2027-02-12", "2027-02-16"]);
    expect(days.map((d) => Array.from(d.querySelectorAll("[data-general-award]")).map((x) => x.textContent))).toEqual([["R01Research Project Grant"], ["P01Research Program Projects"], ["R21Exploratory/Developmental Research Grant Program", "R03Small Research Grant Program"]]);
    expect(days[2].querySelector("[data-general-when]")!.textContent).toContain("two due");
    const link = block.querySelector("a")!;
    expect(link.textContent).toContain("See all 6");
    expect(link.getAttribute("href")).toBe("/orbit/me/opportunities?view=all&list=general");
    // The block is the first list's alone: the list of them is one press away on the second.
    expect((await mount()).querySelector("[data-general-dates]")).toBeNull();
  });

  it("opened from that block, the page begins on them", async () => {
    const host = await mount({ list: "general" });
    expect(button(host, /^General NIH/)!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("[data-general-note]")).not.toBeNull();
    expect(host.querySelectorAll("[data-row]").length).toBe(6);
  });

  it("an opened one says it is matched to nobody, and “I'm interested” tells the office only when pressed", async () => {
    const host = await mount();
    await press(button(host, /^General NIH/));
    const first = host.querySelector("[data-row]")!;
    await press(first.querySelector("button[aria-expanded]"));
    expect(first.textContent).toContain("Prospera matches it to nobody’s record");
    expect(server.interested).toEqual([]);
    await press(Array.from(first.querySelectorAll("button")).find((b) => b.textContent!.startsWith("I’m interested")));
    expect(server.interested).toEqual([{ token: "me", opportunityId: first.getAttribute("data-row") }]);
  });

  it("the filters narrow them as they narrow any list", async () => {
    const host = await mount();
    await press(button(host, /^General NIH/));
    await press(button(host, "Time enough to write"));
    // The two Parent R01s are a day short of the thirty an R01 usually takes, and the one with no date cannot be counted to.
    expect(ids(host).length).toBe(3);
  });
});

describe("the list", () => {
  it("opens a row in place, and answers there in two presses", async () => {
    const host = await mount();
    const row = host.querySelector("[data-row]")!;
    await press(button(row, /^Open /));
    expect(row.textContent).toContain("What it would take");
    await press(button(row, "Interested"));
    expect(server.sent).toEqual([]);
    await press(button(row, "Send my answer"));
    expect(server.sent).toEqual([expect.objectContaining({ opportunityId: row.getAttribute("data-row"), answer: "interested" })]);
  });

  it("leads to the opportunity's own page, and marks Opportunities", async () => {
    const host = await mount();
    const row = host.querySelector("[data-row]")!;
    expect(row.querySelector("h3 a")!.getAttribute("href")).toBe(`/orbit/me/opportunities/${row.getAttribute("data-row")}?from=list`);
    expect(host.querySelector('nav[aria-label="Primary"] a[aria-current="page"]')!.textContent).toBe("Opportunities");
  });

  it("compares two or three, and no more", async () => {
    const host = await mount();
    await search(host, "NIH");
    const boxes = () => Array.from(host.querySelectorAll<HTMLInputElement>('input[aria-label^="Compare"]'));
    expect(boxes().length).toBeGreaterThan(3);
    await press(boxes()[0]);
    expect(button(host, "Compare them")!.disabled).toBe(true);
    await press(boxes()[1]);
    await press(boxes()[2]);
    expect(boxes()[3]!.disabled).toBe(true);
    await press(button(host, "Compare them"));
    const panel = document.querySelector('[role="dialog"]')!;
    expect(panel.querySelectorAll("thead th")).toHaveLength(3);
    expect(panel.textContent).toContain("Prospera does not rank them for you.");
  });
});

describe("forecasts an early look flags", () => {
  it("are a block on the first list, under the person's own list, saying what an early look is and is not", async () => {
    const host = await mount("today");
    const block = host.querySelector("[data-coming]")!;
    expect(block.querySelector("h2")!.textContent).toBe("Forecasts that may fit your work");
    expect(block.textContent).toContain("Coming soon");
    expect(block.textContent).toContain("That is an early look, not a full assessment, and it says nothing about eligibility.");
    const rows = Array.from(block.querySelectorAll("[data-coming-row]"));
    expect(rows.map((r) => r.querySelector("h3")!.textContent)).toEqual(["A shared atlas of human islet tissue", "Imaging methods for islet immunity"]);
    expect(rows.map((r) => r.querySelector("[data-coming-when]")!.textContent)).toEqual(["Expected to open about Jan 15", "Expected to open about Mar 15"]);
    expect(rows[0]!.textContent).toContain("NIH · NIDDK · U24");
    // No grade, no reason and nothing to answer: it is not a match yet.
    expect(block.textContent).not.toMatch(/Strong|Moderate|close fit|Likely|worth checking/i);
    expect(block.querySelector("button")).toBeNull();
    // What needs them comes first: the block is under their own rows.
    expect(block.compareDocumentPosition(host.querySelector("[data-row]")!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
  it("is the first list's alone", async () => {
    expect((await mount()).querySelector("[data-coming]")).toBeNull();
  });
});
