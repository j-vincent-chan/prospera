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
// The grants each paper acknowledges are the invented ones, read without the server-only file.
vi.mock("@/lib/orbit/investigator/evidence-load", () => ({ loadOwnEvidenceFor: async () => null }));
vi.mock("@/lib/orbit/investigator/grant-themes-load", async () => {
  const { fixturePaperGrants } = await import("@/lib/orbit/fixtures/paper-grants");
  return { loadOwnPaperGrants: async (_admin: unknown, pmids: readonly string[]) => fixturePaperGrants(pmids) };
});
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
import { said } from "@/components/orbit/__support__/said";

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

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
const press = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));

describe("My research", () => {
  it("Overview lights up the records behind an opportunity, says how many, and leads to it", async () => {
    const host = await mount(await open());
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);
    expect(host.querySelector("[data-selection]")).toBeNull();
    const first = host.querySelector<HTMLButtonElement>("[data-opp]")!;
    const id = first.getAttribute("data-opp")!;
    await press(first);
    expect(first.getAttribute("aria-pressed")).toBe("true");
    const cited = Array.from(host.querySelectorAll("[data-cited]"), (m) => m.getAttribute("data-mark"));
    expect(cited.length).toBeGreaterThan(0);
    // The list beside the drawing holds the same records, and no others.
    expect(Array.from(host.querySelectorAll("[data-row]"), (r) => r.getAttribute("data-row")).sort()).toEqual([...cited].sort());
    expect(host.querySelector("[data-selection]")!.textContent).toMatch(new RegExp(`Showing only the ${cited.length} records Prospera cited for`));
    expect(host.querySelector("#me-records")!.textContent).toBe(`The ${cited.length} records behind this opportunity`);
    // Each cited mark carries its number, so it is told apart without colour.
    expect(Array.from(host.querySelectorAll("[data-cited] span"), (b) => b.textContent).sort()).toEqual(cited.map((_, i) => String(i + 1)));
    expect(host.querySelector("[data-said]")!.textContent).toMatch(/Everything else is dimmed/);
    expect(host.querySelector('[data-fk="open-opp"]')!.getAttribute("href")).toBe(`/orbit/me/opportunities/${id}?from=overview`);
    // The reasons behind those records are one press away, on the opportunity's own page, opened there.
    for (const fk of ["read-evidence", "read-evidence-list"]) expect(host.querySelector(`[data-fk="${fk}"]`)!.getAttribute("href"), fk).toBe(`/orbit/me/opportunities/${id}?from=overview&evidence=1#me-evidence`);
    // What is chosen is kept in the address, and nowhere else.
    expect(window.location.search).toBe(`?against=${id}`);
    await press(host.querySelector('[data-fk="clear"]')!);
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);
    expect(window.location.search).toBe("");
    expect(host.querySelector("[data-records]")!.getAttribute("data-records")).toBe("current");
  });

  it("Overview draws the work first: the opportunities to read it against, and what is showing, come under the drawing", async () => {
    const host = await mount(await open());
    const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const mark = host.querySelector("[data-mark]")!;
    const first = host.querySelector("[data-opp]")!;
    expect(after(mark, first)).toBe(true);
    // The list of records stays beside the drawing, after both.
    expect(after(first, host.querySelector("[data-records]")!)).toBe(true);
    await press(first);
    // What is showing is said under the opportunity just pressed, so nothing above it moves.
    expect(after(first, host.querySelector("[data-selection]")!)).toBe(true);
    expect(after(Array.from(host.querySelectorAll("[data-mark]")).pop()!, host.querySelector("[data-selection]")!)).toBe(true);
    await press(host.querySelector('[data-fk="clear"]')!);
  });

  it("a mark and its row are one choice: selecting either shows the record's date, their part and its source", async () => {
    const host = await mount(await open());
    await press(host.querySelector("[data-opp]")!);
    const id = host.querySelector("[data-opp]")!.getAttribute("data-opp")!;
    const key = host.querySelector("[data-cited]")!.getAttribute("data-mark")!;
    // A mark is a button here: selecting it chooses it, and does not leave the page for its source.
    const mark = host.querySelector<HTMLElement>(`[data-mark="${key}"]`)!;
    expect(mark.tagName).toBe("BUTTON");
    await press(mark);
    expect(host.querySelector(`[data-mark="${key}"]`)!.getAttribute("aria-pressed")).toBe("true");
    const row = host.querySelector(`[data-row="${key}"]`)!;
    expect(row.querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
    expect(Array.from(row.querySelectorAll("dt"), (d) => d.textContent)).toEqual(["Date", "Your role", "Source"]);
    expect(row.querySelector("[data-row-detail] a[target=_blank]")!.textContent).toMatch(/PubMed|NIH RePORTER|ClinicalTrials\.gov/);
    expect(new URLSearchParams(window.location.search).get("rec")).toBe(key);
    expect(host.querySelector('[data-fk="open-opp"]')!.getAttribute("href")).toBe(`/orbit/me/opportunities/${id}?from=overview&rec=${encodeURIComponent(key)}`);
    // From the list: the next record, and the mark follows.
    await press(row.querySelector('[aria-label="Next record"]')!);
    const next = host.querySelector("[data-picked]")!.getAttribute("data-mark")!;
    expect(next).not.toBe(key);
    expect(host.querySelector(`[data-row="${next}"] button`)!.getAttribute("aria-expanded")).toBe("true");
    // A record that is not behind the opportunity can still be read: it is listed first, and nothing else changes.
    const other = Array.from(host.querySelectorAll<HTMLElement>("[data-mark]")).find((m) => !m.hasAttribute("data-cited"))!;
    await press(other);
    expect(host.querySelector("[data-row]")!.getAttribute("data-row")).toBe(other.getAttribute("data-mark"));
    expect(host.querySelector("[data-row]")!.textContent).toContain("Selected on the timeline, not cited here");
    expect(host.querySelectorAll("[data-cited]").length).toBeGreaterThan(0);
  });

  it("an address that names an opportunity and a record opens with both chosen, and the opportunity's way back is that address", async () => {
    const plain = await mount(await open());
    await press(plain.querySelector("[data-opp]")!);
    const id = plain.querySelector("[data-opp]")!.getAttribute("data-opp")!;
    const key = plain.querySelector("[data-cited]")!.getAttribute("data-mark")!;
    window.history.replaceState(null, "", `/orbit/me/overview?against=${id}&rec=${encodeURIComponent(key)}`);
    const host = await mount(await open({ against: id, rec: key }));
    expect(host.querySelector("[data-opp]")!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("[data-picked]")!.getAttribute("data-mark")).toBe(key);
    // What the address names and the page does not hold is ignored.
    window.history.replaceState(null, "", "/orbit/me/overview?against=nothing&rec=p:nothing");
    const stray = await mount(await open({ against: "nothing", rec: "p:nothing" }));
    expect([stray.querySelector("[data-selection]"), stray.querySelector("[data-picked]")]).toEqual([null, null]);
    const opportunity = await mount((await OwnPages({ params: { page: ["opportunities", id] }, searchParams: { from: "overview", rec: key } })) as ReactElement);
    expect(Array.from(opportunity.querySelectorAll("a")).find((a) => a.textContent!.includes("Overview"))!.getAttribute("href")).toBe(`/orbit/me/overview?against=${id}&rec=${encodeURIComponent(key)}`);
  });

  it("Overview leads with one thing and one action, then their work over time, funding, their question and their own words", async () => {
    const host = await mount(await open());
    expect(host.querySelector('[role="tab"]')).toBeNull();
    // The name is as large as the office sees it on the person's page, with the degrees small beside it.
    const name = host.querySelector('[data-header="overview"] h1')!;
    expect(name.textContent).toContain("Maya Chen");
    expect(name.className).toContain("text-orbit-h1");
    expect(name.querySelector("small")!.textContent).toBe("PhD");
    // Where the record is from is no longer said beside the name; it waits in the panel the button opens.
    expect(host.querySelector("[data-source]")).toBeNull();
    expect(host.querySelector('[data-header="overview"]')!.nextElementSibling!.getAttribute("data-fk")).toBe("settings");
    expect(host.querySelector("[data-lead]")!.getAttribute("data-lead")).toBe("opportunity");
    const act = host.querySelector<HTMLButtonElement>('[data-fk="lead-act"]')!;
    expect(act.textContent).toMatch(/^Show the \d+ records behind this opportunity$/);
    await press(act);
    expect(act.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll("[data-cited]").length).toBeGreaterThan(0);
    // An interest's count opens the list it counts, named by the interest's id and never by its words.
    const counted = Array.from(host.querySelectorAll("[data-interests] [data-interest]"), (li) => [li.querySelector("[data-interest-open]")?.getAttribute("href") ?? null, li.textContent!.match(/\d+ open opportunit(?:y|ies) uses? these words today|Nothing open uses these words today/)?.[0] ?? null]);
    expect(counted.length).toBeGreaterThan(0);
    for (const [href, said] of counted) expect(href, String(said)).toEqual(said?.startsWith("Nothing") ? null : expect.stringMatching(/^\/orbit\/me\/opportunities\?view=all&interest=[0-9a-f-]{36}$/));
    const order = ["Your work over time", "From the Grants lane", "Is this paper yours?", "How my work has changed", "What I want to explore next"].map((h) => host.textContent!.indexOf(h));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Their own grant apart from the shared program, and the way to that grant on Funding.
    expect(Array.from(host.querySelectorAll("[data-funding-bar]"), (b) => b.getAttribute("data-funding-bar"))).toEqual(["own", "shared"]);
    expect(host.querySelector('[data-fk="open-grant"]')!.getAttribute("href")).toMatch(/^\/orbit\/me\/grants#award-/);
    // A paper is one mark, shaped by its theme, and a paper that waits for their answer is drawn apart.
    expect(host.querySelectorAll('[data-lane="papers"] [data-mark^="p:"]').length).toBeGreaterThan(20);
    expect(new Set(Array.from(host.querySelectorAll('[data-lane="papers"] [data-mark^="p:"] i'), (i) => i.className)).size).toBeGreaterThan(1);
    expect(host.querySelectorAll("[data-unsure]").length).toBeGreaterThan(0);
    expect(Array.from(host.querySelectorAll("[data-bar]"), (b) => b.getAttribute("data-bar")).sort()).toEqual(expect.arrayContaining(["own", "shared", "study"]));
    expect(Array.from(host.querySelectorAll("[data-bar-label]"), (l) => l.textContent)).toEqual(["Your R01 ends Aug 2027", "Shared P30 runs to May 2030"]);
    // A grant of their own is drawn in the theme of the papers that acknowledge it, and says so in words; a shared program is not.
    const ownBar = host.querySelector('[data-bar="own"]')!;
    expect(ownBar.getAttribute("data-theme")).toBe("T cell regulation");
    expect(ownBar.getAttribute("aria-label")).toContain("Your grant, mostly on T cell regulation.");
    expect((ownBar as HTMLElement).style.background).not.toBe("");
    expect(host.querySelector('[data-bar="shared"]')!.hasAttribute("data-theme")).toBe(false);
    expect(host.querySelector("[data-grant-tint-note]")!.textContent).toMatch(/leading theme among the papers that acknowledge it/);
    expect(host.querySelector('[data-funding-bar="own"] [data-funding-theme]')!.textContent).toContain("T cell regulation");
    expect(host.querySelector('[data-funding-bar="shared"] [data-funding-theme]')).toBeNull();
    // How the work has changed is counted from the dated papers, in three spans of years.
    expect(host.querySelectorAll("[data-period]")).toHaveLength(3);
    expect(host.querySelector("[data-change]")!.textContent).toMatch(/Leading theme: .+ \(\d+ of \d+ papers\)/);
    // No totals, and nothing written for the office.
    expect(host.querySelector("[data-fact]")).toBeNull();
    expect(host.textContent).not.toMatch(/Prospera’s reading|Why now|Ask first|What to raise/);
  });

  it("background, photo, the brief and what was learned are one press away, and closed until asked for", async () => {
    const host = await mount(await open());
    const button = host.querySelector<HTMLButtonElement>('[data-fk="settings"]')!;
    expect([button.textContent, button.getAttribute("aria-expanded"), host.querySelector("[data-settings]")]).toEqual(["Background and settings", "false", null]);
    // It sits at the right edge, and its arrow points down until the panel is open.
    expect(button.className).toContain("ml-auto");
    expect(button.querySelector("[data-arrow]")!.getAttribute("data-arrow")).toBe("down");
    await press(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.querySelector("[data-arrow]")!.getAttribute("data-arrow")).toBe("up");
    const panel = host.querySelector("[data-settings]")!;
    for (const h of ["About your work", "Background", "Photo", "How often the brief comes", "What Prospera learned from your answers"]) expect(panel.textContent, h).toContain(h);
    const source = panel.querySelector("[data-source]")!;
    expect(said(source)).toMatch(/^Your record is gathered by Atlas\. Updated/);
    expect(text(source.querySelector('[role="tooltip"]'))).toBe("From PubMed, NIH RePORTER and ClinicalTrials.gov.");
    // The photo itself is changed where it is, beside their name.
    expect(host.querySelector('[data-header="overview"] button[aria-label="Change your photo"], [data-header="overview"] button[aria-label="Add a photo of yourself"]')).not.toBeNull();
  });

  it("with too few records to draw, Overview lists them and says what is missing", async () => {
    const host = await mount(await open({ record: "few" }));
    // The few dated records are still drawn, and each empty lane says whether it is missing or none.
    expect(host.querySelector("[data-career]")!.getAttribute("data-career")).toBe("drawing");
    expect(host.querySelectorAll('[data-mark^="p:"]')).toHaveLength(2);
    expect(host.querySelector('[data-lane="grants"]')!.textContent).toContain("Not loaded yet. NIH RePORTER has not been checked for you, so this is missing, not zero.");
    expect(host.querySelector('[data-lane="studies"]')!.textContent).toMatch(/None on record\. ClinicalTrials\.gov was checked/);
    expect(host.querySelector("[data-funding-note]")!.getAttribute("data-funding-note")).toBe("missing");
    expect(host.querySelector("[data-change]")!.getAttribute("data-change")).toBe("none");
  });

  it("Funding is a page of its own, and the clinical trials are on Research under the papers", async () => {
    const grants = await mount(await open({}, "grants"));
    expect(grants.querySelector("#me-panel")!.getAttribute("data-tab")).toBe("grants");
    expect(grants.querySelector('[data-header="compact"]')).not.toBeNull();
    for (const h of ["When the grants end", "Your own grants", "Programs you help run", "NIH awards", "Your part"]) expect(grants.textContent, h).toContain(h);
    expect(grants.querySelector("#profile-trials")).toBeNull();
    expect(grants.querySelector('[data-note="bridge"]')).toBeNull();
    const research = await mount(await open({}, "research"));
    const studies = research.querySelector("#profile-trials")!;
    expect(studies.querySelectorAll("[data-trial]").length).toBeGreaterThan(0);
    expect(research.querySelector("[data-jump] a")!.getAttribute("href")).toBe("#profile-trials");
    expect(Array.from(research.querySelectorAll("#me-panel h2"), (h) => h.textContent).pop()).toBe("Clinical trials");
    expect(research.textContent).not.toContain("When the grants end");
  });

  it("the old address of Trials leads to the studies on Research", async () => {
    await expect(open({}, "trials")).rejects.toThrow("REDIRECT /orbit/me/research#profile-trials");
  });

  it("Research is Research, whatever an old address adds to it", async () => {
    const host = await mount(await open({ tab: "funding" }, "research"));
    expect(host.querySelector("#me-panel")!.getAttribute("data-tab")).toBe("research");
  });

  it("the map is read only for Collaborators, and only for someone with a record", async () => {
    for (const section of ["overview", "grants", "research"]) await open({}, section);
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
    const rows = () => Array.from(list.querySelectorAll("[data-coauthor]"));
    expect(list.textContent).toContain("two people who share those are counted as one");
    // A first name where the papers give one, and the initials PubMed prints where they give none.
    expect(rows().slice(0, 4).map((r) => r.querySelector("button span")!.textContent)).toEqual(["Inês Duarte", "Simone Ellis", "Chidi Okafor", "Solberg K"]);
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
    // By the name as it is written, or as PubMed prints it.
    for (const typed of ["pilar", "rios p"]) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(find, typed);
        find.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(rows().map((r) => r.querySelector("button span")!.textContent), typed).toEqual(["Pilar Ríos"]);
    }
    // Nothing is read for the list on any other section.
    world.lists = [];
    await open({}, "research");
    expect(world.lists).toEqual([]);
  });

  it("speaks to the person, and never as the office does", async () => {
    for (const [tab, said] of [["overview", "Your grant"], ["grants", "Your own grants"]] as const) {
      const host = await mount(await open({}, tab));
      expect(host.textContent, tab).toContain(said);
      expect(host.textContent!.replace("Maya Chen", ""), tab).not.toMatch(/Maya|Their part|Read these first|Supports:|close fit|stored answer|helps run|Ask about/);
    }
  });

  it.each([["none", "no research record for you yet"], ["unread", "could not be read just now"]])("?record=%s still shows where they are headed and the brief", async (record, said) => {
    const host = await mount(await open({ record }));
    expect(host.textContent).toContain(said);
    expect(host.querySelector("[data-career]")).toBeNull();
    for (const h of ["What I want to explore next", "What Prospera learned from your answers", "How often the brief comes"]) expect(host.textContent).toContain(h);
  });
});
