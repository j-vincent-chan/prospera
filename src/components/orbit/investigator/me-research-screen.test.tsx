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

const open = (searchParams: Record<string, string> = {}) => OwnPages({ params: { page: ["research"] }, searchParams }) as Promise<ReactElement>;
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

  it("opens on Overview, with the profile's sections as tabs and no Opportunities tab", async () => {
    const host = await mount(await open());
    expect(Array.from(host.querySelectorAll('[role="tab"]'), (t) => t.textContent)).toEqual(["Overview", "Research", "Funding and trials", "Connections"]);
    expect(host.querySelector('[role="tabpanel"]')!.getAttribute("data-tab")).toBe("overview");
    expect(host.querySelector('[data-header="full"] h1')!.textContent).toContain("Maya Chen");
    for (const h of ["Is this yours?", "Your career so far", "Where your work is heading", "Background", "Where I’m headed", "How often the brief comes"]) expect(host.textContent, h).toContain(h);
    expect(host.textContent).not.toMatch(/Prospera’s reading|Why now|Ask first|What to raise/);
  });

  it("a key fact opens its section, and the address then names it", async () => {
    const host = await mount(await open());
    await press(host.querySelector('[data-fact="runs"]')!);
    expect(host.querySelector('[role="tabpanel"]')!.getAttribute("data-tab")).toBe("funding");
    expect(window.location.search).toBe("?tab=funding");
    expect(host.querySelector('[data-header="compact"]')).not.toBeNull();
    for (const h of ["When the grants end", "Your own grants", "Programs you help run", "NIH awards", "Your part", "Clinical trials"]) expect(host.textContent, h).toContain(h);
    expect(host.querySelector('[data-note="bridge"]')).toBeNull();
    await press(host.querySelector("#me-tab-overview")!);
    expect(window.location.search).toBe("");
  });

  it("?tab= opens that section, and an unknown one opens Overview", async () => {
    expect((await mount(await open({ tab: "funding" }))).querySelector('[role="tabpanel"]')!.getAttribute("data-tab")).toBe("funding");
    expect((await mount(await open({ tab: "opportunities" }))).querySelector('[role="tabpanel"]')!.getAttribute("data-tab")).toBe("overview");
  });

  it("Research is the themes and the papers, in words that speak to the person", async () => {
    const host = await mount(await open({ tab: "research" }));
    await act(async () => void (await import("@/components/orbit/people/person-research")));
    await act(async () => {});
    for (const h of ["Themes over time", "Behind your opportunities", "papers you led", "Your part", "Helped find:"]) expect(host.textContent, h).toContain(h);
    const theme = host.querySelector("[data-theme-row] button")!;
    await press(theme);
    expect(theme.getAttribute("aria-pressed")).toBe("true");
    await press(host.querySelector('[data-set="all"]')!);
    expect(host.querySelector("[data-papers-status]")!.textContent).toMatch(/of \d+ papers in/);
  });

  it("Connections is read only once it is opened, by asking for the page with that section named", async () => {
    const host = await mount(await open());
    expect(world.replaced).toEqual([]);
    await press(host.querySelector("#me-tab-connections")!);
    expect(host.querySelector('[data-map="reading"]')).not.toBeNull();
    expect(world.replaced).toEqual(["/?tab=connections"]);
    expect(world.maps).toEqual([]);
    // Asked for with the section named, the map is read, for the person alone. Here it could not be, and the page says so.
    const again = await mount(await open({ tab: "connections" }));
    expect(world.maps).toHaveLength(1);
    expect(again.querySelector('[data-coauthors="ready"]')).not.toBeNull();
    await press(again.querySelector('[data-connections-view="map"]')!);
    expect(again.querySelector("[data-coauthors]")).toBeNull();
    expect(again.querySelector('[data-map="unread"]')!.textContent).toContain("could not be read just now");
    // Someone with no record has no section to open, so nothing is read for them.
    await open({ tab: "connections", record: "none" });
    expect(world.maps).toHaveLength(1);
  });

  it("Connections opens on everyone they have written with, counted from their own papers", async () => {
    const host = await mount(await open({ tab: "connections" }));
    // Read once, in fixtures mode with no database, for the person the page is of.
    expect(world.lists).toHaveLength(1);
    expect(world.lists[0]!.slice(0, 2)).toEqual([null, "Maya Chen"]);
    expect(Array.from(host.querySelectorAll("[data-connections-view]"), (b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["All co-authors", "true"], ["Within Prospera", "false"]]);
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
    await open({ tab: "research" });
    expect(world.lists).toEqual([]);
  });

  it("speaks to the person, and never as the office does", async () => {
    for (const tab of ["overview", "funding"]) {
      const host = await mount(await open({ tab }));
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
