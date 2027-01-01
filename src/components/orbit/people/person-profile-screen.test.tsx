/**
 * @vitest-environment jsdom
 *
 * The redesigned profile's frame: the header, the five sections and their
 * addresses, the tabs by keyboard, and the page of someone with no research
 * record. Every person here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const stand = vi.hoisted(() => () => async () => ({ ok: true }));
const asks = vi.hoisted(() => ({ composer: [] as Array<{ opportunityId: string; people: string[] }>, maps: [] as unknown[], also: [] as Array<{ investigatorId: string; notices: string[] }> }));
vi.mock("@/app/actions/orbit-people-actions", () => ({ addPersonNoteAction: stand(), removePersonNoteAction: stand(), restorePersonNoteAction: stand(), logPersonCallAction: stand() }));
vi.mock("@/app/actions/orbit-photo-actions", () => ({ uploadPersonPhotoAction: stand(), removePersonPhotoAction: stand() }));
vi.mock("@/app/actions/orbit-write-actions", () => ({
  openComposerAction: async (input: { opportunityId: string; people: string[] }) => {
    asks.composer.push(input);
    return { ok: false, error: "Fixtures mode: nothing is prepared here." };
  },
  sendMessageAction: stand(),
  sendFollowUpAction: stand(),
  recordAnswerAction: stand(),
}));
vi.mock("@/app/actions/orbit-connections-actions", () => ({
  loadPersonConnectionsAction: async (input: unknown) => {
    asks.maps.push(input);
    return { ok: true, data: null };
  },
  loadPairEvidenceAction: stand(),
}));
vi.mock("@/app/actions/orbit-match-actions", () => ({ shortlistMatchAction: stand(), snoozeMatchAction: stand(), setAsideMatchAction: stand(), bringBackMatchAction: stand() }));
vi.mock("@/app/actions/orbit-raise-actions", () => ({
  loadRaiseDetailAction: async () => ({ ok: false, error: "Not read in this test." }),
  loadMatchEvidenceAction: async () => ({ ok: false, error: "Not read in this test." }),
  loadAlsoInRangeAction: async (input: { investigatorId: string; notices: string[] }) => {
    asks.also.push(input);
    return { ok: true, facts: { notices: input.notices.slice(0, 1).map((opportunityId) => ({ opportunityId, people: [{ id: "00000000-0000-4000-8000-000000000002", name: "Eli Navarro", tier: "worth_checking" }] })), together: null } };
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));

import type { ReactElement } from "react";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { MAP_UNREAD } from "@/components/orbit/people/person-atlas-screen";
import { PersonProfileScreen, type ProfileAnchor } from "@/components/orbit/people/person-profile-screen";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildCareer, offeredNotices } from "@/lib/orbit/people/career";
import { buildDirection } from "@/lib/orbit/people/direction";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildPerson } from "@/lib/orbit/people/model";
import { buildProfile, NO_RECORD, ownFunding, profileTabOf } from "@/lib/orbit/people/profile";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { buildPapers, listedNotices } from "@/lib/orbit/people/papers";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { PROFILE_THEME_RGB, withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch } from "@/lib/orbit/people/research";
import { said } from "@/components/orbit/__support__/said";

const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;

/** The page as the server hands it over, for the address `?tab=<address>`. */
function one(key: string, address?: string, notice: string | null = null) {
  const who = person(key);
  const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
  const record = fixtureResearch(who.id);
  const research = record ? buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record: withProfileColors(record) }) : null;
  const profile = buildProfile({ page, research, missing: research ? undefined : "not_in_atlas", today: FIXTURE_TODAY, calendar: "ucsf", readings: new Map(), read: 4 });
  const facts = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
  const grants = research ? research.grants.rows : null;
  const raise = groupToRaise({ firstName: page.firstName, today: FIXTURE_TODAY, rows: page.open.rows, general: facts.general, funding: ownFunding(grants, FIXTURE_TODAY), grants });
  const listed = listedNotices(raise, facts.cites, facts.citedRecords);
  const papers = research ? buildPapers({ research, listed, firstName: page.firstName }) : null;
  const funding = research ? buildFunding({ research, listed, firstName: page.firstName, today: FIXTURE_TODAY }) : null;
  const career = research ? buildCareer({ research, listed, offered: offeredNotices(raise), chosen: notice, firstName: page.firstName, today: FIXTURE_TODAY }) : null;
  const direction = research ? buildDirection({ research, firstName: page.firstName, today: FIXTURE_TODAY }) : null;
  const anchor: ProfileAnchor | null = address === "papers" || address === "trials" ? address : null;
  return (
    <PersonProfileScreen page={page} research={research} profile={profile} tab={profileTabOf(address)} anchor={anchor} community={null} raise={raise} made={facts.made} leftOut={facts.leftOut} leftOutMore={facts.leftOutMore} papers={papers} funding={funding} career={career} direction={direction} notice={notice}>
      <p data-testid="own-link">Their own link</p>
    </PersonProfileScreen>
  );
}

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom has no canvas. It says so loudly each time one is asked for.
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
    asks.composer.length = 0;
    asks.maps.length = 0;
    asks.also.length = 0;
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
const press = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const tabs = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]'));
const chosen = (host: ParentNode) => text(tabs(host).find((t) => t.getAttribute("aria-selected") === "true"));
const panel = (host: ParentNode) => host.querySelector<HTMLElement>('[role="tabpanel"]')!;
const headings = (host: ParentNode) => Array.from(panel(host).querySelectorAll("h2")).map(text);
const button = (host: ParentNode, word: string) => Array.from(host.querySelectorAll<HTMLElement>("button")).find((b) => text(b) === word);

describe("the redesigned profile", () => {
  it("opens on Overview with the header, the reading, the key facts, the career line, where the work is heading and the background", async () => {
    const host = await mount(one("maya"));
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(text(host.querySelector("h1"))).toBe("Maya ChenPhD");
    expect(host.querySelector('[data-header="full"]')).not.toBeNull();
    expect(text(host.querySelector("[data-brief]"))).toMatch(/From their UCSF profile$/);
    expect(tabs(host).map(text)).toEqual(["Overview", "Opportunities", "Research", "Funding and trials", "Connections"]);
    expect(chosen(host)).toBe("Overview");

    const reading = host.querySelector("[data-reading]")!;
    expect(reading.getAttribute("data-reading")).toBe("2");
    expect(text(reading.querySelector("h2"))).toBe("A good time to talk about renewals");
    expect(Array.from(reading.querySelectorAll("dt")).map(text)).toEqual(["Why now", "What Maya brings", "Ask first"]);
    expect(text(reading)).toContain("ends within 9 months, on August 31, 2027.");
    // The panel behind the reading is the raised surface, with 12px corners.
    expect(reading.className).toMatch(/bg-orbit-raised/);
    expect(reading.className).toMatch(/rounded-\[12px\]/);

    expect(Array.from(host.querySelectorAll("[data-fact]")).map((f) => f.getAttribute("data-fact"))).toEqual(["ends", "renewal", "papers", "studies", "notices"]);
    expect(text(host.querySelector('[data-fact="ends"]'))).toBe("Maya’s own grants endAugOne R01. A program Maya helps run lasts to 2030.Opens Funding and trials.");
    expect(host.querySelector('[data-fact="ends"] [data-gold]')).not.toBeNull();
    expect(text(host.querySelector('[data-fact="renewal"]'))).toMatch(/^Next renewal dateMar 5/);

    // The career line follows, then where the work is heading, then the background. Nothing else.
    expect(headings(host)).toEqual(["A good time to talk about renewals", "Maya’s career on one line", "Where Maya’s work is heading", "Background"]);
    expect(host.querySelector("[data-career]")!.getAttribute("data-career")).toBe("drawing");
    expect(text(host.querySelector("[data-background]"))).toContain("Works on");
  });

  it("opens the right section for every old address", async () => {
    const leads: Array<[string, string, string[]]> = [
      ["summary", "Overview", []],
      ["recommendations", "Opportunities", []],
      ["research", "Research", ["Research overview", "Research themes", "Papers"]],
      ["papers", "Research", ["Research overview", "Research themes", "Papers"]],
      ["grants", "Funding and trials", ["When the grants end", "NIH awards", "Clinical trials"]],
      ["trials", "Funding and trials", ["When the grants end", "NIH awards", "Clinical trials"]],
    ];
    for (const [address, word, has] of leads) {
      const host = await mount(one("maya", address));
      expect([address, chosen(host)]).toEqual([address, word]);
      for (const h of has) expect(headings(host)).toContain(h);
    }
    const host = await mount(one("maya", "connections"));
    expect(chosen(host)).toBe("Connections");
    await act(async () => undefined);
    // The map was not read by the server here, so the screen asks once, and says so when it cannot be read.
    expect(asks.maps).toHaveLength(1);
    expect(text(panel(host).querySelector("[data-map]"))).toBe(MAP_UNREAD);
  });

  it("lists who else is in range under the Connections map, asked for once when the section is opened", async () => {
    const host = await mount(one("maya"));
    expect(asks.also).toHaveLength(0);
    await click(tabs(host)[4]);
    await act(async () => undefined);
    expect(asks.also).toHaveLength(1);
    expect(asks.also[0]!.investigatorId).toBe(person("maya").id);
    // The map comes first and the list after it.
    const also = panel(host).querySelector("[data-also]")!;
    expect(also.getAttribute("data-also")).toBe("ready");
    expect(panel(host).querySelector("[data-map]")!.compareDocumentPosition(also) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text(also.querySelector("h2"))).toBe("Also in range for what you might raise");
    expect(Array.from(also.querySelectorAll("[data-also-person]")).map((p) => text(p.querySelector("a")))).toEqual(["Eli Navarro"]);
  });

  it("shows a smaller header with one line of the most important fact on every section but Overview", async () => {
    const host = await mount(one("maya", "funding"));
    expect(host.querySelector('[data-header="full"]')).toBeNull();
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(text(host.querySelector('[data-header="compact"] h1'))).toBe("Maya ChenPhD");
    expect(text(host.querySelector("[data-compact]"))).toBe("Maya’s own grants end in August.");
    expect(host.querySelector<HTMLElement>('[data-header="compact"] [data-glyph]')!.style.background).toContain("conic-gradient");
    await click(tabs(host)[0]);
    expect(host.querySelector('[data-header="full"]')).not.toBeNull();
    expect(host.querySelector('[data-header="compact"]')).toBeNull();
  });

  it("moves between sections with the arrow keys, Home and End, with one tab stop", async () => {
    const host = await mount(one("maya"));
    expect(tabs(host).map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    await press(tabs(host)[0]!, "ArrowRight");
    expect(chosen(host)).toBe("Opportunities");
    expect(document.activeElement).toBe(tabs(host)[1]);
    expect(tabs(host).map((t) => t.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
    expect(window.location.search).toBe("?tab=opportunities");
    await press(tabs(host)[1]!, "End");
    expect(chosen(host)).toBe("Connections");
    await press(tabs(host)[4]!, "ArrowRight");
    expect(chosen(host)).toBe("Overview");
    // Overview has no address of its own.
    expect(window.location.search).toBe("");
    await press(tabs(host)[0]!, "ArrowLeft");
    expect(chosen(host)).toBe("Connections");
    await press(tabs(host)[4]!, "Home");
    expect(chosen(host)).toBe("Overview");
    expect(panel(host).getAttribute("aria-labelledby")).toBe("profile-tab-overview");
  });

  it("never hides a tab: the list wraps and does not scroll sideways", async () => {
    const host = await mount(one("maya"));
    const list = host.querySelector('[role="tablist"]')!;
    expect(list.className).toMatch(/flex-wrap/);
    expect(list.className).not.toMatch(/overflow-x|hidden/);
    for (const t of tabs(host)) expect(t.className).toMatch(/min-h-\[44px\]/);
  });

  it("opens the section a key fact was counted from", async () => {
    const host = await mount(one("maya"));
    await click(host.querySelector('[data-fact="papers"]'));
    expect(chosen(host)).toBe("Research");
    await click(tabs(host)[0]);
    await click(host.querySelector('[data-fact="notices"]'));
    expect(chosen(host)).toBe("Opportunities");
    expect(host.querySelector('[data-testid="own-link"]')).not.toBeNull();
  });

  it("reads the record against a notice, keeps the choice in the address, and goes to Opportunities to compare", async () => {
    const host = await mount(one("maya"));
    const select = host.querySelector<HTMLSelectElement>("[data-career-notice]")!;
    const offered = Array.from(select.options).map((o) => o.value);
    expect(offered[0]).toBe("");
    expect(host.querySelector("[data-career-panel]")).toBeNull();
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);

    await act(async () => {
      select.value = offered[1]!;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(window.location.search).toBe(`?notice=${offered[1]}`);
    expect(host.querySelector("[data-career-panel]")!.getAttribute("data-career-panel")).toBe(offered[1]);
    expect(host.querySelector("[data-career]")!.getAttribute("data-lit")).toBe(offered[1]);

    // The choice stays while the sections change, and is still there on the way back.
    await click(button(host, "Compare with other notices"));
    expect(chosen(host)).toBe("Opportunities");
    expect(window.location.search).toBe(`?notice=${offered[1]}&tab=opportunities`);
    await click(tabs(host)[0]);
    expect(host.querySelector("[data-career-panel]")!.getAttribute("data-career-panel")).toBe(offered[1]);

    await act(async () => {
      const again = host.querySelector<HTMLSelectElement>("[data-career-notice]")!;
      again.value = "";
      again.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(window.location.search).toBe("");
    expect(host.querySelector("[data-career-panel]")).toBeNull();
  });

  it("opens with the notice the address names already chosen", async () => {
    const parent = FIXTURE_NOTICES.find((n) => /Parent R01/.test(n.title));
    const id = parent?.id ?? "00000000-0000-4000-8000-000000000193";
    const host = await mount(one("maya", undefined, id));
    expect(host.querySelector<HTMLSelectElement>("[data-career-notice]")!.value).toBe(id);
    expect(host.querySelector("[data-career-panel]")!.getAttribute("data-career-panel")).toBe(id);
    expect(host.querySelectorAll("[data-cited]").length).toBeGreaterThan(0);
  });

  it("opens the existing composer for one notice from “Write to …”, and goes to Opportunities from “See what to raise”", async () => {
    const host = await mount(one("sana"));
    // Sana answered about a notice, so that is the one the message is about.
    const early = FIXTURE_NOTICES.find((n) => n.key === "early")!;
    const write = button(host, "Write to Sana")!;
    expect(write.getAttribute("data-write")).toBe(early.id);
    const header = host.querySelector('[data-header="full"]')!;
    expect(said(header)).toContain(`Write to Sana opens a message about “${early.title}”.`);
    expect(Array.from(header.querySelectorAll('[role="tooltip"]')).map(text)).toContain("Nothing is sent until you press Send.");
    await click(write);
    expect(asks.composer).toEqual([{ opportunityId: early.id, people: [person("sana").id] }]);
    await click(button(host, "See what to raise with Sana"));
    expect(chosen(host)).toBe("Opportunities");
  });

  it("gives someone who is not in Atlas the same frame, with their opportunities and history intact", async () => {
    const host = await mount(one("theo"));
    expect(host.querySelector("[data-person]")!.getAttribute("data-record")).toBe("none");
    expect(text(host.querySelector("[data-no-record]"))).toBe(NO_RECORD.not_in_atlas("Theo Shah"));
    expect(tabs(host)).toHaveLength(5);
    expect(text(host.querySelector("[data-reading] h2"))).toBe("Theo is waiting to hear from you");
    expect(text(host.querySelector('[data-fact="ends"]'))).toMatch(/Not in Atlas yet/);
    // Nothing is said about funding, papers or studies beyond that there is no record.
    expect(text(host.querySelector("[data-reading]"))).not.toMatch(/grant|paper/i);
    await click(tabs(host)[1]);
    expect(text(panel(host))).toContain("What to raise with Theo");
    expect(host.querySelector('[data-testid="own-link"]')).not.toBeNull();
    for (const i of [2, 3]) {
      await click(tabs(host)[i]);
      expect(text(panel(host))).toBe(NO_RECORD.not_in_atlas("Theo Shah"));
    }
    // Connections has no map to draw, and still says who else Theo's notices were matched to.
    await click(tabs(host)[4]);
    await act(async () => undefined);
    expect(text(panel(host).querySelector("[data-no-record]"))).toBe(NO_RECORD.not_in_atlas("Theo Shah"));
    expect(panel(host).querySelector("[data-also]")!.getAttribute("data-also")).toBe("ready");
    expect(asks.maps).toHaveLength(0);
  });

  it("shows someone with only shared programs that no grant of their own is running", async () => {
    const host = await mount(one("omar"));
    expect(text(host.querySelector("[data-reading] h2"))).toBe("No grant of their own is running");
    expect(text(host.querySelector('[data-fact="ends"]'))).toBe("Omar’s own grants endNone runningNone on record. Programs Omar helps run last to 2029 and 2031.Opens Funding and trials.");
    expect(host.querySelector('[data-fact="ends"] [data-gold]')).toBeNull();
  });

  it("draws one person's themes in the four profile colours", async () => {
    const who = person("maya");
    const record = withProfileColors(fixtureResearch(who.id)!);
    expect(record.themes.filter((t) => !t.other).slice(0, 4).map((t) => t.rgb)).toEqual(PROFILE_THEME_RGB.slice(0, record.themes.filter((t) => !t.other).slice(0, 4).length));
    const host = await mount(one("maya", "research"));
    // jsdom draws nothing, and the section still names every theme.
    for (const t of record.themes) expect(text(panel(host))).toContain(t.name);
  });
});
