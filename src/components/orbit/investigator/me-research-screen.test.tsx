/**
 * @vitest-environment jsdom
 *
 * My research as it is used: its four sections, read against an opportunity,
 * by theme, and as the plain page for someone with no record. Everyone here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({ addDirectionAction: async () => ({ ok: true }), clearLearnedAction: async () => ({ ok: true }), removeDirectionAction: async () => ({ ok: true }), shareDirectionAction: async () => ({ ok: true }), setBriefCadenceAction: async () => ({ ok: true }) }));
const world = vi.hoisted(() => ({ replaced: [] as string[], maps: [] as unknown[][], lists: [] as unknown[][] }));
// The map is read on the server, by code a browser test cannot load. What it answers is tested with it (`connections/load.test.ts`).
vi.mock("@/lib/orbit/connections/load", () => ({ loadOwnConnections: async (...asked: unknown[]) => (world.maps.push(asked), null) }));
// The reader is the server's. The counting and the invented author lists are the real ones.
vi.mock("@/lib/orbit/coauthors/load", async () => {
  const { buildCoAuthors } = await vi.importActual<typeof import("@/lib/orbit/coauthors/model")>("@/lib/orbit/coauthors/model");
  const { fixturePaperAuthors } = await vi.importActual<typeof import("@/lib/orbit/fixtures/coauthors")>("@/lib/orbit/fixtures/coauthors");
  return { loadOwnCoAuthors: async (admin: unknown, input: Parameters<typeof buildCoAuthors>[0]) => (world.lists.push([admin, input.name, input.papers.length]), buildCoAuthors({ ...input, authors: fixturePaperAuthors(input.name, input.papers.map((p) => p.pmid)) })) };
});
vi.mock("@/app/actions/orbit-own-connections-actions", () => ({ loadOwnPairEvidenceAction: async () => ({ ok: false, error: "not asked here" }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, replace: (to: string) => void world.replaced.push(to) }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";

/** One section of the person's record, each a page of its own. */
const open = (searchParams: Record<string, string> = {}, section = "overview") => OwnPages({ params: { page: [section] }, searchParams }) as Promise<ReactElement>;
beforeEach(() => {
  vi.stubEnv("ORBIT_FIXTURES", "1");
  vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
  world.replaced = [];
  world.maps = [];
  world.lists = [];
  window.history.replaceState(null, "", "/");
});
afterEach(() => vi.unstubAllEnvs());

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  await act(async () => root.render(
    <OrbitSurfaceProvider fontVariables="font-a">
      <OrbitToastProvider>{child}</OrbitToastProvider>
    </OrbitSurfaceProvider>,
  ));
  return host;
}
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const press = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));

describe("My research", () => {
  it("lights up the records behind an opportunity, says how many, and leads to it", async () => {
    const host = await mount(await open());
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);
    const select = host.querySelector<HTMLSelectElement>("[data-against]")!;
    await choose(select, select.options[1]!.value);
    expect(host.querySelectorAll("[data-cited]").length).toBeGreaterThan(0);
    expect(host.querySelector("[data-against-said]")!.textContent).toMatch(/what connected you with this/);
    expect(host.querySelector(`a[href="/orbit/me/opportunities/${select.value}"]`)).not.toBeNull();
    await choose(select, "");
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);
  });

  it("Overview is the person, their career and their own words, and the sections are pages in the menu", async () => {
    const host = await mount(await open());
    expect(host.querySelector('[role="tab"]')).toBeNull();
    expect(host.querySelector("#me-panel")!.getAttribute("data-tab")).toBe("overview");
    expect(host.querySelector('[data-header="full"] h1')!.textContent).toContain("Maya Chen");
    for (const h of ["Is this yours?", "Your career so far", "Where your work is heading", "Background", "Where I’m headed", "How often the brief comes"]) expect(host.textContent, h).toContain(h);
    expect(host.textContent).not.toMatch(/Prospera’s reading|Why now|Ask first|What to raise/);
  });

  it("a key fact leads to the page it was counted from", async () => {
    const host = await mount(await open());
    expect(Array.from(host.querySelectorAll("[data-fact]"), (a) => [a.getAttribute("data-fact"), a.getAttribute("href")])).toEqual([["papers", "/orbit/me/research"], ["led", "/orbit/me/research"], ["awards", "/orbit/me/grants"], ["runs", "/orbit/me/grants"], ["studies", "/orbit/me/trials"]]);
  });

  it("Grants and Trials are pages of their own, each with its half of the record", async () => {
    const grants = await mount(await open({}, "grants"));
    expect(grants.querySelector("#me-panel")!.getAttribute("data-tab")).toBe("grants");
    expect(grants.querySelector('[data-header="compact"]')).not.toBeNull();
    for (const h of ["When the grants end", "Your own grants", "Programs you help run", "NIH awards", "Your part"]) expect(grants.textContent, h).toContain(h);
    expect(grants.querySelector("#profile-trials")).toBeNull();
    expect(grants.querySelector('[data-note="bridge"]')).toBeNull();
    const trials = await mount(await open({}, "trials"));
    expect(Array.from(trials.querySelectorAll("#me-panel h2"), (h) => h.textContent)).toEqual(["Clinical trials"]);
    expect(trials.textContent).not.toContain("When the grants end");
  });

  it("Research is Research, whatever an old address adds to it", async () => {
    const host = await mount(await open({ tab: "funding" }, "research"));
    expect(host.querySelector("#me-panel")!.getAttribute("data-tab")).toBe("research");
  });

  it("the map is read only for Collaborators, and only for someone with a record", async () => {
    for (const section of ["overview", "grants", "trials"]) await open({}, section);
    expect(world.maps).toEqual([]);
    expect(world.lists).toEqual([]);
    // Here the map could not be read, and its view, the one the section opens on, says so. The co-authors are still listed.
    const host = await mount(await open({}, "collaborators"));
    expect(world.maps).toHaveLength(1);
    expect(host.querySelector("[data-coauthors]")).toBeNull();
    expect(host.querySelector('[data-map="unread"]')!.textContent).toContain("could not be read just now");
    await press(host.querySelector('[data-connections-view="all"]')!);
    expect(host.querySelector('[data-coauthors="ready"]')).not.toBeNull();
    expect(host.querySelector('[data-map="unread"]')).toBeNull();
    // Someone with no record has nothing to stand at the centre of, so nothing is read for them.
    await open({ record: "none" }, "collaborators");
    expect(world.maps).toHaveLength(1);
  });

  it("the people they write with most are drawn as the Connections map is, with the same people as a list beside it", async () => {
    const host = await mount(await open({}, "collaborators"));
    await press(host.querySelector('[data-connections-view="all"]')!);
    // The map's code is fetched by the browser, and one line stands in its place until then.
    await act(async () => void (await import("@/components/orbit/investigator/me-coauthor-map")));
    const map = host.querySelector("[data-coauthor-map]")!;
    expect(map.textContent).toMatch(/The \d+ people you have written with/);
    expect(map.textContent).toContain("What they have written without you is not known here.");
    // The drawing is the Connections engine's, a picture with words in its place for a screen reader.
    const drawing = map.querySelector('[data-connections-map="ego"]')!;
    expect(drawing.getAttribute("role")).toBe("img");
    expect(drawing.getAttribute("aria-label")).toMatch(/^Map of the \d+ people you have written with most, with you at the centre\. The list beside the map gives the same people in text\.$/);
    expect(map.querySelector('[aria-label="Zoom the map"]')).not.toBeNull();
    // The same people as a list, on the map's rings, closest first. Each row is a button that says who and how many papers.
    const nodes = () => Array.from(map.querySelectorAll("[data-node]"));
    expect(nodes().length).toBeGreaterThanOrEqual(3);
    expect(nodes().length).toBeLessThanOrEqual(16);
    const rings = Array.from(map.querySelectorAll("[data-map-ring]"));
    expect(rings.map((r) => r.querySelector("h4")!.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^Closest \d+/)]));
    expect(rings.reduce((sum, r) => sum + r.querySelectorAll("[data-node]").length, 0)).toBe(nodes().length);
    expect(nodes()[0]!.tagName).toBe("BUTTON");
    expect(nodes()[0]!.textContent).toMatch(/^.+\d+ papers? together.*, mostly in .+$/);
    expect(map.querySelector("[data-map-key]")!.querySelectorAll("li").length).toBeGreaterThan(0);
    // Never the person themself, and nothing about fit.
    expect(nodes().map((n) => n.getAttribute("data-node"))).not.toContain("chen m");
    expect(map.textContent).not.toMatch(/\bfit\b|score|tier/i);
    // A row with the keyboard on it is what the line over the map says.
    const first = nodes()[0]!.getAttribute("data-node")!;
    const name = nodes()[0]!.querySelector("span span:last-child")!.textContent!;
    await act(async () => (nodes()[0] as HTMLElement).focus());
    expect(map.querySelector("[data-map-readout]")!.textContent).toContain(`You and ${name}`);

    // Selecting someone puts the papers the two share in the list's place, and the keyboard on the way back.
    expect(host.querySelector("[data-map-picked]")).toBeNull();
    await press(nodes()[0]!);
    const picked = () => host.querySelector("[data-map-picked]")!;
    expect(picked().getAttribute("data-map-picked")).toBe(first);
    expect(map.contains(picked())).toBe(true);
    expect(nodes()).toHaveLength(0);
    expect(picked().querySelector("h4")!.textContent).toBe(`You and ${name}`);
    expect(picked().textContent).toMatch(/\d+ papers together/);
    expect(document.activeElement).toBe(picked().querySelector("[data-focus]"));
    const links = Array.from(picked().querySelectorAll("a"), (a) => a.getAttribute("href")!);
    expect(links.length).toBeGreaterThan(0);
    expect(links.length).toBeLessThanOrEqual(8);
    for (const href of links) expect(href).toMatch(/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/[^/]+\/$/);
    // The rest of a long list of papers is one press away.
    const all = picked().querySelector("[data-shared-all]");
    if (all) {
      await press(all);
      expect(picked().querySelectorAll("a").length).toBeGreaterThan(8);
    }
    // A companion's name selects them in turn.
    const other = picked().querySelector("[data-map-with]")!;
    const next = other.getAttribute("data-map-with");
    await press(other);
    expect(picked().getAttribute("data-map-picked")).toBe(next);
    // The way back brings the list again, with the keyboard on the row left.
    await press(picked().querySelector("[data-focus]")!);
    expect(host.querySelector("[data-map-picked]")).toBeNull();
    expect(nodes().length).toBeGreaterThanOrEqual(3);
    expect(document.activeElement!.getAttribute("data-node")).toBe(next);
    // The whole list is still under it.
    expect(host.querySelectorAll("[data-coauthor]")).toHaveLength(25);
  });

  it("Collaborators opens on Within Prospera, and All co-authors is everyone they have written with, counted from their own papers", async () => {
    const host = await mount(await open({}, "collaborators"));
    // Read once, in fixtures mode with no database, for the person the page is of.
    expect(world.lists).toHaveLength(1);
    expect(world.lists[0]!.slice(0, 2)).toEqual([null, "Maya Chen"]);
    const views = () => Array.from(host.querySelectorAll("[data-connections-view]"), (b) => [b.textContent, b.getAttribute("aria-pressed")]);
    expect(views()).toEqual([["Within Prospera", "true"], ["All co-authors", "false"]]);
    await press(host.querySelector('[data-connections-view="all"]')!);
    expect(views()).toEqual([["Within Prospera", "false"], ["All co-authors", "true"]]);
    const list = host.querySelector('[data-coauthors="ready"]')!;
    expect(list.textContent).toMatch(/\d+ people have written with you, across \d+ of your \d+ papers\./);
    expect(list.textContent).toContain("not been read yet");
    expect(list.textContent).toContain("Two people who share a name are counted as one");
    const rows = () => Array.from(list.querySelectorAll("[data-coauthor]"));
    expect(rows()).toHaveLength(25);
    expect(rows()[0]!.textContent).toMatch(/papers together, \d{4} to \d{4}/);
    expect(list.textContent).not.toContain("Chen M");
    // Opening a name lists the papers, each a link to PubMed and to nowhere in Prospera.
    await press(rows()[0]!.querySelector("button")!);
    const links = Array.from(rows()[0]!.querySelectorAll("a"), (a) => a.getAttribute("href")!);
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href).toMatch(/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/[^/]+\/$/);
    expect(Array.from(list.querySelectorAll("a"), (a) => a.getAttribute("href")!).filter((h) => h.startsWith("/"))).toEqual([]);
    // Finding a name.
    const find = list.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(find, "rios");
      find.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(rows().map((r) => r.querySelector("button span")!.textContent)).toEqual(["Ríos P"]);
    // Nothing is read for the list on any other section.
    world.lists = [];
    await open({}, "research");
    expect(world.lists).toEqual([]);
  });

  it("speaks to the person, and never as the office does", async () => {
    for (const tab of ["overview", "grants"]) {
      const host = await mount(await open({}, tab));
      expect(host.textContent, tab).toContain("Your own grants");
      expect(host.textContent!.replace("Maya Chen", ""), tab).not.toMatch(/Maya|Their part|Read these first|Supports:|close fit|stored answer|helps run|Ask about/);
    }
  });

  it.each([["none", "no research record for you yet"], ["unread", "could not be read just now"]])("?record=%s still shows where they are headed and the brief", async (record, said) => {
    const host = await mount(await open({ record }));
    expect(host.textContent).toContain(said);
    expect(host.querySelector("[data-career]")).toBeNull();
    for (const h of ["Where I’m headed", "What Prospera learned from your answers", "How often the brief comes"]) expect(host.textContent).toContain(h);
  });
});
