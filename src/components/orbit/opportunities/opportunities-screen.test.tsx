/**
 * @vitest-environment jsdom
 *
 * Orbit's Opportunities screen: what the server's first render says, and
 * what typing, the views and the watch controls do after it, with the search
 * endpoint and the actions stood in for.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const actions = vi.hoisted(() => ({
  watchSearch: [] as unknown[],
  stopSearch: [] as unknown[],
  watchNotice: [] as unknown[],
  answer: { ok: true } as Record<string, unknown>,
  /** When set, an action waits for this before answering. */
  hold: null as Promise<void> | null,
}));
const answer = async () => {
  if (actions.hold) await actions.hold;
  return actions.answer;
};
vi.mock("@/app/actions/orbit-opportunity-actions", () => ({
  watchSearchAction: async (input: unknown) => (actions.watchSearch.push(input), answer()),
  stopWatchingSearchAction: async (input: unknown) => (actions.stopSearch.push(input), answer()),
  watchOpportunityAction: async (input: unknown) => (actions.watchNotice.push(input), answer()),
}));
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => { throw new Error("fixtures mode reads no database"); } }));

import { OpportunitiesScreen } from "@/components/orbit/opportunities/opportunities-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { loadOpportunities, type OpportunitiesPayload } from "@/lib/orbit/opportunities/load";
import { readOppRequest } from "@/lib/orbit/opportunities/address";
import { DEFAULT_REQUEST, type OppRequest } from "@/lib/orbit/opportunities/request";

const context: OrbitContext = { fixtures: true, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: null, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: false, isDefault: false };
const payloadFor = (over: Partial<OppRequest> = {}, community: string | null = null) => loadOpportunities(context, { ...DEFAULT_REQUEST, ...over }, community);

const screen = (initial: OpportunitiesPayload, opts: { community?: { slug: string; label: string } | null; noticeLinks?: boolean } = {}) => (
  <OrbitSurfaceProvider fontVariables="font-a">
    <OrbitToastProvider>
      <OpportunitiesScreen initial={initial} community={opts.community ?? null} noticeLinks={opts.noticeLinks ?? false} />
    </OrbitToastProvider>
  </OrbitSurfaceProvider>
);
const html = async (over: Partial<OppRequest> = {}, opts: Parameters<typeof screen>[1] = {}) => renderToString(screen(await payloadFor(over, opts.community?.slug ?? null), opts)).replace(/<!-- -->/g, "");
/** The text a person reads, tags removed. */
const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("the first render", () => {
  it("opens on Matched, with the catalog's size in the search bar and searches to try", async () => {
    const page = await html();
    expect(page).toContain("What is out there, and for whom.");
    expect(page).toContain('placeholder="Search 1,304 opportunities by topic, person, funder, amount or date"');
    expect(words(page)).toContain("Try T cell memory R01 due before March");
    expect(page).toMatch(/<a href="\/orbit\/opportunities" aria-current="page"[^>]*>Matched <span[^>]*>7<\/span><\/a>/);
  });

  it("offers each view as a real link, with its count", async () => {
    const page = await html();
    for (const [view, word, n] of [["unmatched", "Unmatched", "1,297"], ["all", "All", "1,304"], ["forecast", "Forecast", "1"], ["watching", "Watching", "5"]] as const) {
      expect(page).toMatch(new RegExp(`<a href="/orbit/opportunities\\?view=${view}"[^>]*>${word} <span[^>]*>${n}</span></a>`));
    }
  });

  it("carries the community and the order on every link", async () => {
    const page = await html({ sort: "date" }, { community: { slug: "immunox", label: "ImmunoX" } });
    expect(page).toContain("Opportunities · ImmunoX");
    expect(page).toContain('href="/orbit/opportunities?view=all&amp;sort=date&amp;community=immunox"');
  });

  it("has the six columns, and a tier as a shape and a word", async () => {
    const page = await html();
    const heads = Array.from(page.matchAll(/<th role="columnheader" scope="col"[^>]*>([^<]+)<\/th>/g)).map((m) => m[1]);
    expect(heads).toEqual(["Opportunity", "Date the office works to", "Amount", "In range", "Where it stands", "Why here"]);
    expect(words(page)).toContain("2 Close fit");
    expect(words(page)).toContain("Worth checking");
    expect(page).toContain("rounded-full bg-orbit-mint");
    expect(page).toContain("rotate-45 bg-orbit-amber");
  });

  it("never shows a score", async () => {
    for (const view of ["matched", "all", "unmatched"] as const) {
      const text = words(await html({ view }));
      expect(text).not.toMatch(/\bscore\b/i);
      expect(text).not.toMatch(/\d\s?%/);
      expect(text).not.toMatch(/\b0\.\d+\b/);
    }
  });

  it("says whose each date is, with days and working days, and says usual of the run-up", async () => {
    const text = words(await html());
    expect(text).toContain("Sponsor date Jan 27 · 37 days · 22 working");
    expect(text).toContain("Internal deadline Dec 29");
    expect(text).toContain("8 working days short of the usual 30");
    expect(text).toContain("is a working assumption, not a measurement");
  });

  it("links a title to Orbit's own page for the notice, and keeps the chosen community", async () => {
    const id = FIXTURE_NOTICES.find((n) => n.key === "cohort")!.id;
    expect(await html()).toContain(`href="/orbit/opportunities/${id}"`);
    expect(await html()).not.toContain(`href="/opportunities/${id}"`);
    expect(await html({}, { community: { slug: "immunox", label: "ImmunoX" } })).toMatch(new RegExp(`href="/orbit/opportunities/[0-9a-f-]+\\?community=immunox"`));
  });

  it("groups All under two headings, matched first", async () => {
    const text = words(await html({ view: "all" }));
    const matched = text.indexOf("Matched to people here · 7");
    const rest = text.indexOf("Not matched · 1,297");
    expect(matched).toBeGreaterThan(-1);
    // The first 25 are the seven matched and eighteen more, so both headings are on screen, each with its group's whole count.
    expect(rest).toBeGreaterThan(matched);
    expect(text).toContain("Showing 25 of 1,304");
    expect(text).toContain("Show 25 more");
  });

  it("keeps the two kinds of unmatched apart", async () => {
    const text = words(await html({ view: "unmatched" }));
    expect(text).toContain("Nobody");
    expect(text).toContain("Not assessed yet");
  });

  it("shows a forecast apart, and suggests nobody for it", async () => {
    const text = words(await html({ view: "forecast" }));
    expect(text).toContain("Imaging methods for islet immunity");
    expect(text).toContain("The notice is not out yet, so nobody has been read against it.");
    expect(text).not.toMatch(/would suit/i);
  });

  it("lists watched searches on Watching, and says email is off for them", async () => {
    const text = words(await html({ view: "watching" }));
    expect(text).toContain("“T cell memory”");
    expect(text).toContain("1 open now. Email alerts are off for searches saved here.");
    expect(text).toContain("Stop watching");
  });
});

describe("a search, as first rendered", () => {
  it("shows what it understood, each part removable, and announces the count", async () => {
    const page = await html({ q: "R01 due before March", view: "all" });
    expect(words(page)).toContain("Understood as");
    expect(page).toContain('aria-label="Remove R01"');
    expect(page).toContain('aria-label="Remove Due before March"');
    expect(page).toMatch(/<p role="status"[^>]*>30 opportunities, 2 matched to people here\.<\/p>/);
    expect(page).toContain('value="R01 due before March"');
    expect(words(page)).toContain("Watch this search");
  });

  it("says when a word was corrected, and when nothing has every word", async () => {
    expect(words(await html({ q: "hart failure" }))).toContain("Nothing contains “hart”, so this shows “heart”.");
    expect(words(await html({ q: "islet telescope", view: "all" }))).toContain("Nothing matches every word. These come closest.");
  });

  it("says a person's results are assessed matches only", async () => {
    const text = words(await html({ q: "for Theo" }));
    expect(text).toContain("In range for Theo Shah");
    expect(text).toContain("lists assessed matches only");
  });

  it("says a search is already watched, and that email is off for it", async () => {
    const text = words(await html({ q: "T cell memory" }));
    expect(text).toContain("You are watching this search. Email alerts are off for it.");
    expect(text).not.toContain("Watch this search");
  });

  it("points at a forecast that fits too", async () => {
    const page = await html({ q: "islet" });
    expect(words(page)).toContain("1 forecast fits too");
    expect(page).toContain('href="/orbit/opportunities?q=islet&amp;view=forecast"');
  });
});

describe("matching that cannot be read", () => {
  it("says matching is not set up, in words", async () => {
    const payload = await payloadFor();
    const off = { ...payload, result: { ...payload.result, matching: "not_set_up" as const } };
    expect(words(renderToString(screen(off)))).toContain("Matching is not set up for this team");
  });
});

/** Mounts `ui` in a real DOM for one test. */
async function mount(ui: React.ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  await act(async () => root.render(ui));
  return host;
}

describe("after the first render", () => {
  /** Requests the screen made of the search endpoint, in order. */
  let asked: string[] = [];
  /** How long each answer takes, by the search it is for. */
  let delay: Record<string, number> = {};
  let fail = false;

  beforeEach(() => {
    asked = [];
    delay = {};
    fail = false;
    actions.watchSearch = [];
    actions.stopSearch = [];
    actions.watchNotice = [];
    actions.answer = { ok: true };
    actions.hold = null;
    vi.useFakeTimers();
    window.history.replaceState(null, "", "/orbit/opportunities");
    vi.stubGlobal("fetch", async (url: string, init?: { signal?: AbortSignal }) => {
      asked.push(url);
      const params = new URL(url, "http://localhost").searchParams;
      const request = readOppRequest(params);
      const wait = delay[request.q] ?? 0;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if (fail) return { ok: false, status: 500, headers: new Headers({ "content-type": "text/html" }), json: async () => ({}) };
      const payload = await loadOpportunities(context, request, params.get("community"));
      return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => payload };
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const bar = (host: HTMLElement) => host.querySelector('input[type="text"]') as HTMLInputElement;
  const status = (host: HTMLElement) => host.querySelector('[role="status"]')?.textContent ?? "";
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  /** Types into a controlled field the way a browser does. */
  const type = async (host: HTMLElement, value: string) => {
    const input = bar(host);
    input.focus();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const button = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll("button, a")).find((el) => (typeof name === "string" ? el.textContent?.trim() === name || el.getAttribute("aria-label") === name : name.test(el.textContent ?? ""))) as HTMLElement | undefined;
  const click = (el: HTMLElement | undefined, init: MouseEventInit = {}) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init })));

  it("asks once after a pause in typing, not once for each letter", async () => {
    const host = await mount(screen(await payloadFor()));
    for (const partial of ["h", "he", "hea", "heart", "heart f", "heart failure"]) await type(host, partial);
    expect(asked).toEqual([]);
    await pass(300);
    expect(asked).toEqual(["/orbit/opportunities/search?q=heart+failure"]);
    expect(status(host)).toBe("13 opportunities, none matched to people here.");
  });

  it("keeps the address in step, so a reload or a shared link opens the same search", async () => {
    const host = await mount(screen(await payloadFor({ view: "all" })));
    await type(host, "R01 due before March");
    await pass(300);
    expect(window.location.pathname + window.location.search).toBe("/orbit/opportunities?q=R01+due+before+March&view=all");
  });

  it("leaves the cursor in the bar while results change under it", async () => {
    const host = await mount(screen(await payloadFor()));
    await type(host, "heart failure");
    await pass(300);
    expect(document.activeElement).toBe(bar(host));
    expect(bar(host).value).toBe("heart failure");
  });

  it("shows only the latest answer when an earlier one comes back late", async () => {
    delay = { heart: 2000 };
    const host = await mount(screen(await payloadFor()));
    await type(host, "heart");
    await pass(200);
    await type(host, "heart failure");
    await pass(300);
    expect(status(host)).toBe("13 opportunities, none matched to people here.");
    await pass(3000);
    expect(status(host)).toBe("13 opportunities, none matched to people here.");
    expect(window.location.search).toBe("?q=heart+failure");
  });

  it("removes a filter's words when its chip is removed, and returns to the bar", async () => {
    const host = await mount(screen(await payloadFor({ q: "R01 due before March", view: "all" })));
    await click(button(host, "Remove R01"));
    await pass(50);
    expect(bar(host).value).toBe("due before March");
    expect(asked).toEqual(["/orbit/opportunities/search?q=due+before+March&view=all"]);
    expect(status(host)).toBe("207 opportunities, 4 matched to people here.");
    expect(document.activeElement).toBe(bar(host));
  });

  it("fills the bar from a suggestion, and clears it", async () => {
    const host = await mount(screen(await payloadFor()));
    await click(button(host, "one per institution"));
    await pass(50);
    expect(bar(host).value).toBe("one per institution");
    expect(status(host)).toBe("44 opportunities, 1 matched to people here.");
    await click(button(host, "Clear"));
    await pass(50);
    expect(bar(host).value).toBe("");
    expect(status(host)).toBe("");
    expect(window.location.search).toBe("");
  });

  it("changes view in place on a plain click, and leaves a modified click to the browser", async () => {
    const host = await mount(screen(await payloadFor()));
    const all = Array.from(host.querySelectorAll('nav[aria-label="Views"] a')).find((a) => a.textContent?.startsWith("All")) as HTMLElement;
    await click(all, { metaKey: true });
    expect(asked).toEqual([]);
    await click(all);
    await pass(50);
    expect(asked).toEqual(["/orbit/opportunities/search?view=all"]);
    expect(host.querySelector('nav[aria-label="Views"] a[aria-current="page"]')?.textContent).toContain("All");
    expect(window.location.search).toBe("?view=all");
  });

  it("shows 25 more in place", async () => {
    const host = await mount(screen(await payloadFor({ view: "unmatched" })));
    expect(host.querySelectorAll("tbody tr").length).toBe(25);
    await click(button(host, /Show 25 more/));
    await pass(50);
    expect(host.querySelectorAll("tbody tr").length).toBe(50);
    expect(host.textContent).toContain("Showing 50 of 1,297");
    expect(window.location.search).toBe("?view=unmatched&n=50");
  });

  it("goes back to the first 25 when the search changes", async () => {
    const host = await mount(screen(await payloadFor({ view: "unmatched", shown: 75 })));
    await type(host, "cancer");
    await pass(300);
    expect(asked).toEqual(["/orbit/opportunities/search?q=cancer&view=unmatched"]);
  });

  it("says so when the search cannot be reached, and keeps what was on screen", async () => {
    fail = true;
    const host = await mount(screen(await payloadFor()));
    await type(host, "heart failure");
    await pass(300);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("The search could not be reached");
    expect(host.querySelectorAll("tbody tr").length).toBe(7);
  });

  it("watches a search once, however fast it is pressed", async () => {
    let release = () => {};
    actions.hold = new Promise<void>((resolve) => (release = resolve));
    const host = await mount(screen(await payloadFor({ q: "heart failure" })));
    const watch = button(host, "Watch this search");
    await click(watch);
    await click(watch);
    await click(watch);
    expect(actions.watchSearch).toEqual([{ query: "heart failure" }]);
    await act(async () => release());
    await pass(50);
    expect(document.body.textContent).toContain("Watching “heart failure”. It is saved for the team, with email alerts off.");
  });

  it("says nothing was saved in fixtures mode, without calling it a failure", async () => {
    actions.answer = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };
    const host = await mount(screen(await payloadFor({ q: "heart failure" })));
    await click(button(host, "Watch this search"));
    await pass(50);
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(document.body.textContent).toContain("Fixtures mode. Nothing was saved or sent.");
  });

  it("raises a failure as an alert", async () => {
    actions.answer = { ok: false, error: "Orbit is not turned on for this team." };
    const host = await mount(screen(await payloadFor({ q: "heart failure" })));
    await click(button(host, "Watch this search"));
    await pass(50);
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain("Orbit is not turned on for this team.");
  });

  it("stops watching a search, with a way back", async () => {
    const host = await mount(screen(await payloadFor({ view: "watching" })));
    await click(button(host, "Stop watching"));
    await pass(50);
    expect(actions.stopSearch).toEqual([{ id: expect.any(String) }]);
    expect(document.body.textContent).toContain("Stopped watching “T cell memory”.");
    await click(button(document.body, "Undo"));
    await pass(50);
    expect(actions.watchSearch).toEqual([{ query: "T cell memory" }]);
  });

  it("watches and stops watching a forecast", async () => {
    const host = await mount(screen(await payloadFor({ view: "forecast" })));
    const card = Array.from(host.querySelectorAll("button")).find((b) => b.getAttribute("aria-pressed") != null)!;
    expect(card.getAttribute("aria-pressed")).toBe("true");
    await click(card);
    await pass(50);
    expect(actions.watchNotice).toEqual([{ opportunityId: expect.any(String), watching: false }]);
  });
});
