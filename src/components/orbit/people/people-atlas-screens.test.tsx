/**
 * @vitest-environment jsdom
 *
 * The Atlas-style People list and person page: what they say with no canvas
 * at all (jsdom has none, as a browser with drawing switched off has none),
 * and what the order, the search box and the tabs do. Every person here is
 * invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const stand = vi.hoisted(() => () => async () => ({ ok: true }));
vi.mock("@/app/actions/orbit-people-actions", () => ({ addPersonNoteAction: stand(), removePersonNoteAction: stand(), restorePersonNoteAction: stand(), logPersonCallAction: stand() }));
vi.mock("@/app/actions/orbit-photo-actions", () => ({ uploadPersonPhotoAction: stand(), removePersonPhotoAction: stand() }));
vi.mock("@/app/actions/orbit-write-actions", () => ({ openComposerAction: stand(), sendMessageAction: stand(), sendFollowUpAction: stand(), recordAnswerAction: stand() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import type { ReactElement } from "react";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { PeopleAtlasScreen } from "@/components/orbit/people/people-atlas-screen";
import { PersonAtlasScreen } from "@/components/orbit/people/person-atlas-screen";
import { FIXTURE_COMMUNITIES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePeopleFacts, fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildPeople, buildPerson } from "@/lib/orbit/people/model";
import { buildResearch, listResearch, withResearch, type PersonTab } from "@/lib/orbit/people/research";

const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;

function list(atlasRead = true) {
  const page = buildPeople(fixturePeopleFacts({ community: null }));
  // The one person who is not in Atlas has no research record, and so no entry here.
  const research = new Map(FIXTURE_PEOPLE.flatMap((p) => {
    const record = fixtureResearch(p.id);
    return record ? [[p.id, listResearch(p.id, record, FIXTURE_COMMUNITIES.filter((c) => p.communities.includes(c.slug)).map((c) => c.label), FIXTURE_TODAY)] as const] : [];
  }));
  return <PeopleAtlasScreen page={page} rows={withResearch(page.rows, research)} atlasRead={atlasRead} />;
}
function one(key: string, tab: PersonTab = "summary", missing: "not_in_atlas" | "unavailable" = "not_in_atlas") {
  const who = person(key);
  const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
  const record = fixtureResearch(who.id, (other) => `/orbit/people/${other}?tab=connections`);
  const research = record ? buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record }) : null;
  return (
    <PersonAtlasScreen page={page} research={research} missing={research ? undefined : missing} tab={tab} community={null}>
      <p data-testid="own-link">Their own link</p>
    </PersonAtlasScreen>
  );
}

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom has no canvas. It says so loudly each time one is asked for, which is the case under test.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });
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
const click = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const set = (el: HTMLInputElement | HTMLSelectElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
const rows = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("tbody tr"));
const tab = (host: ParentNode, word: string) => Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => text(t) === word)!;
const headings = (host: ParentNode) => Array.from(host.querySelectorAll('[role="tabpanel"] h2, [role="tabpanel"] dt')).map(text);

describe("the Atlas-style People list", () => {
  it("shows each person with their ring, title, department, communities, themes, counts and runway, and keeps what the office needs", async () => {
    const host = await mount(list());
    expect(Array.from(host.querySelectorAll("thead th")).map(text)).toEqual(["Investigator", "Themes", "Papers, awards, trials", "Funding runway", "Open for them", "Last funded", "With this office"]);
    expect(rows(host)).toHaveLength(6);
    const maya = rows(host).find((r) => text(r).startsWith("Maya Chen"))!;
    expect(maya.querySelector<HTMLElement>("[data-glyph]")!.style.background).toContain("conic-gradient");
    const cells = Array.from(maya.querySelectorAll("td")).map(text);
    expect(cells[0]).toBe("Maya ChenAssociate Professor · ImmunologyImmunoX · Diabetes Center");
    expect(cells[1]).toBe("T cell regulationType 1 diabetesIslet biology");
    expect(cells[2]).toBe("86 papers 2010–20261 NIH award1 trial");
    expect(cells[3]).toBe("~8 moEnds Aug 2027Outreach recommended");
    expect(maya.querySelector("[data-runway]")!.getAttribute("data-runway")).toBe("critical");
    expect(cells[4]).toMatch(/opportunit/);
    // The last funded year is the research record's own, as Atlas gives it.
    expect(cells[5]).toBe("2026");
    expect(cells[6].length).toBeGreaterThan(0);
    expect(maya.querySelector("a")!.getAttribute("href")).toBe(`/orbit/people/${person("maya").id}`);
  });

  it("marks a person who is not in Atlas, and says once what that means", async () => {
    const host = await mount(list());
    expect(rows(host).filter((r) => text(r).includes("Not in Atlas yet")).map((r) => text(r.querySelector("a")))).toEqual(["Theo Shah"]);
    expect(text(host)).toContain("Research records come from Atlas. A person marked “not in Atlas yet” has none to show.");
    const theo = rows(host).find((r) => text(r).includes("Theo Shah"))!;
    const cells = Array.from(theo.querySelectorAll("td")).map(text);
    // No papers, themes, awards or runway are claimed for them. What the office holds stays.
    expect(cells.slice(1, 4)).toEqual(["No research record", "No record", "Unknown"]);
    expect(cells[5]).toBe("No record");
    expect(cells[4]!.length).toBeGreaterThan(0);
    expect(text(host)).toContain("From NIH project end dates.");
  });

  it("can be put shortest runway first, and searched by theme", async () => {
    const host = await mount(list());
    await set(host.querySelector("select")!, "runway");
    expect(text(rows(host)[0]!.querySelector("a"))).toBe("Omar Bell");
    expect(text(rows(host)[0]!.querySelector("[data-runway]"))).toBe("None activeEnded Jun 2026Outreach recommended");
    await set(host.querySelector<HTMLInputElement>('input[type="text"]')!, "memory");
    expect(rows(host).map((r) => text(r.querySelector("a")))).toEqual(["Sana Ellis"]);
    expect(text(host.querySelector('p[role="status"]'))).toBe("1 of 6 people");
  });
});

describe("the Atlas-style person page", () => {
  it("has the tabs in order and opens on Summary, with its eight parts in the order asked for", async () => {
    const host = await mount(one("maya"));
    expect(Array.from(host.querySelectorAll('[role="tab"]')).map(text)).toEqual(["Summary", "Research", "Connections", "Papers", "Grants", "Trials", "Recommendations"]);
    expect(tab(host, "Summary").getAttribute("aria-selected")).toBe("true");
    expect(headings(host)).toEqual(["Title", "Department", "Education and training", "At a glance", "Research overview", "Works on", "Methods and models", "Recent focus"]);
    expect(text(host.querySelector("h1"))).toBe("Maya ChenPhD");
    expect(text(host.querySelector("header"))).toContain("Research record from Atlas, results of Dec 18, 2026.");
    // With no photo the round picture is the person's Atlas ring.
    expect(host.querySelector("header [data-glyph]")).not.toBeNull();
    expect(text(host.querySelector("[data-runway]"))).toBe("Funding runway~8 moLatest NIH award ends Aug 2027 · Outreach recommended");
    expect(host.querySelector('[data-testid="own-link"]')).toBeNull();
  });

  it("opens a tab without a wait and keeps it in the address", async () => {
    const host = await mount(one("maya"));
    await click(tab(host, "Research"));
    expect(window.location.search).toBe("?tab=research");
    expect(headings(host)).toEqual(["Themes over time"]);
    // The drawing's place says in words what it shows, and the themes beside it say the same as a list.
    expect(host.querySelector('[data-atlas-canvas="print"]')!.getAttribute("aria-label")).toMatch(/^Fingerprint of Maya Chen\./);
    expect(text(host.querySelector('[role="tabpanel"]'))).toContain("T cell regulation35 papers15 led");
    expect(text(host.querySelector('[role="group"]'))).toBe("All papers86Led40Other contributions46");
    await click(tab(host, "Summary"));
    expect(window.location.search).toBe("");
  });

  it("highlights a theme from the list or its name on the ring, and lets go on a second press", async () => {
    const host = await mount(one("maya", "research"));
    const pressed = () => Array.from(host.querySelectorAll('[role="tabpanel"] button[aria-pressed="true"]')).map(text);
    expect(pressed()).toEqual(["All papers86"]);
    const row = Array.from(host.querySelectorAll<HTMLElement>('[role="tabpanel"] li button')).find((b) => text(b) === "Islet biology")!;
    await click(row);
    // The row, and the same theme's name beside the ring.
    expect(pressed()).toEqual(["Islet biology", "Islet biology", "All papers86"]);
    expect(text(host.querySelector('[aria-live="polite"]'))).toBe("Islet biology is highlighted. Select it again to show every theme.");
    await click(row);
    expect(pressed()).toEqual(["All papers86"]);
  });

  it("shows connections as two lists beside the map", async () => {
    const host = await mount(one("maya", "connections"));
    expect(headings(host)).toEqual(["Has published with", "Shared subjects, no joint paper"]);
    expect(host.querySelector('[data-atlas-canvas="net"]')).not.toBeNull();
    const first = host.querySelector('[role="tabpanel"] li')!;
    expect(text(first)).toBe("Inés Duarte9 papers together · both publish on type 1 diabetes and regulatory T cells");
    expect(first.querySelector("a")!.getAttribute("href")).toBe(`/orbit/people/${person("ines").id}?tab=connections`);
    expect(text(host.querySelector('[role="tabpanel"]'))).toContain("Ada Lindqvist · not in this directory");
  });

  it("lists papers, and narrows them by theme, role and words", async () => {
    const host = await mount(one("maya", "papers"));
    expect(rows(host)).toHaveLength(50);
    const [theme, role] = Array.from(host.querySelectorAll("select"));
    await set(theme!, "2");
    expect(text(host.querySelector('p[role="status"]'))).toBe("Showing 15 of 15 papers.");
    await set(role!, "led");
    expect(text(host.querySelector('p[role="status"]'))).toBe("Showing 7 of 7 papers.");
    await set(host.querySelector<HTMLInputElement>('input[type="text"]')!, "no such words");
    expect(text(host.querySelector('[role="tabpanel"]'))).toContain("No paper matches these filters.");
  });

  it("shows awards with the runway, and trials", async () => {
    const host = await mount(one("ines", "grants"));
    expect(Array.from(host.querySelectorAll("thead th")).map(text)).toEqual(["Award family", "Years", "Status", "Their role", "Funded organization"]);
    expect(rows(host).map((r) => text(r.querySelectorAll("td")[2]))).toEqual(["Active to Jun 2028", "Ended Aug 2025"]);
    expect(text(host.querySelector("[data-runway]"))).toContain("~18 mo");
    // The runway as a chart: a bar for the award still running, with its number, the person's part and the day it ends.
    const chart = host.querySelector<HTMLElement>("[data-runway-chart]")!;
    expect(text(chart.querySelector("h3"))).toBe("Funding runway");
    expect(Array.from(chart.querySelectorAll("[data-bar]")).map((b) => [b.getAttribute("data-bar"), text(b)])).toEqual([["later", "Engineered cells for immune toleranceR01XX923005 · Contact PIEnds Jun 30, 2028"]]);
    expect(text(chart.querySelector("[data-legend]"))).toBe("Today, Dec 21, 2026Next R01 date, Feb 5, 2027");
    expect(text(chart)).toContain("End dates are the ones NIH RePORTER lists.");
    await click(tab(host, "Trials"));
    expect(rows(host)).toHaveLength(1);
    expect(text(rows(host)[0])).toContain("Recruiting");
  });

  it("keeps what this office does with the person under Recommendations", async () => {
    const host = await mount(one("maya", "recommendations"));
    const panel = text(host.querySelector('[role="tabpanel"]'));
    expect(headings(host).slice(0, 2)).toEqual(["Open for Maya", "History with this office"]);
    expect(panel).not.toContain("Awards on record");
    expect(host.querySelector('[data-testid="own-link"]')).not.toBeNull();
    // The older page's header and ring are not repeated inside the tab.
    expect(host.querySelectorAll("h1")).toHaveLength(1);
  });

  it("jumps from a number in At a glance to its tab", async () => {
    const host = await mount(one("maya"));
    await click(Array.from(host.querySelectorAll<HTMLElement>('[role="tabpanel"] button')).find((b) => text(b) === "1NIH award families"));
    expect(tab(host, "Grants").getAttribute("aria-selected")).toBe("true");
  });

  it("shows a person who is not in Atlas with no research record, and keeps what the office does for them", async () => {
    const host = await mount(one("theo"));
    expect(host.querySelector('[data-person="atlas"]')!.getAttribute("data-record")).toBe("not_in_atlas");
    expect(text(host.querySelector("[data-no-record]"))).toBe("Theo Shah is not in Atlas yet, so there is no research record to show. Prospera shows the papers, themes, awards and trials that Atlas holds, and keeps none of its own.");
    // No tabs: there is nothing of Atlas's to open.
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(host.querySelector("[data-atlas-canvas]")).toBeNull();
    expect(text(host)).not.toMatch(/Verified papers|Accepted papers|Funding runway/);
    expect(text(host)).toContain("Open for Theo");
    expect(text(host)).toContain("History with this office");
    expect(host.querySelector('[data-testid="own-link"]')).not.toBeNull();
  });

  it("says so when the copy of Atlas could not be read, which is not the same as not being in Atlas", async () => {
    const host = await mount(one("theo", "summary", "unavailable"));
    expect(text(host.querySelector("[data-no-record]"))).toBe("Prospera’s copy of Atlas could not be read just now, so the research record is not shown. Try again shortly.");
    expect(text(host)).not.toContain("not in Atlas yet");
    const all = await mount(list(false));
    expect(text(all)).toContain("Prospera’s copy of Atlas could not be read just now, so no research record is shown. Try again shortly.");
  });
});
