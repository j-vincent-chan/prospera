/**
 * @vitest-environment jsdom
 *
 * "What to raise" on the redesigned profile: the groups, the one list by
 * date, a row and its evidence, the decisions and their Undo, and how the
 * list was made. Every person and notice here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

const calls = vi.hoisted(() => ({ shortlist: [] as unknown[], aside: [] as unknown[], back: [] as unknown[], unshortlist: [] as unknown[], evidence: [] as unknown[], snooze: [] as unknown[], composer: [] as unknown[] }));
vi.mock("@/app/actions/orbit-match-actions", () => ({
  shortlistMatchAction: async (input: unknown) => (calls.shortlist.push(input), { ok: true }),
  setAsideMatchAction: async (input: unknown) => (calls.aside.push(input), { ok: true }),
  bringBackMatchAction: async (input: unknown) => (calls.back.push(input), { ok: true }),
  undoShortlistMatchAction: async (input: unknown) => (calls.unshortlist.push(input), { ok: true }),
  snoozeMatchAction: async (input: unknown) => (calls.snooze.push(input), { ok: true, resurfaceOn: null }),
}));
/** What the evidence read answers. By default it is the invented notice's own page, as the server builds it; a test can change a person's facts, hold the answer back, or refuse. */
const evidence = vi.hoisted(() => ({ facts: {} as Record<string, unknown>, refuse: null as string | null, hold: null as Promise<void> | null }));
vi.mock("@/app/actions/orbit-raise-actions", async () => {
  const { fixturePageFacts } = await import("@/lib/orbit/fixtures/opportunity");
  const { buildOpportunityPage } = await import("@/lib/orbit/opportunity/model");
  const { matchEvidenceOf, generalPerson } = await import("@/lib/orbit/people/raise-facts");
  const { GENERAL_READ_ONLY, readOnlyRow } = await import("@/lib/orbit/opportunity/read-only");
  const { fixtureGeneralAnswer } = await import("@/lib/orbit/fixtures/raise");
  return {
    loadRaiseDetailAction: async () => ({ ok: false, error: "Not read by this list." }),
    loadMatchEvidenceAction: async (input: { investigatorId: string; opportunityId: string }) => {
      calls.evidence.push(input);
      if (evidence.hold) await evidence.hold;
      if (evidence.refuse) return { ok: false, error: evidence.refuse };
      const facts = fixturePageFacts(input.opportunityId, { community: null, includeLeads: false })!;
      // A general NIH notice's page lists nobody: the person's own answer is put in, to be read only (`loadMatchEvidence`).
      const general = fixtureGeneralAnswer(input.investigatorId, input.opportunityId, null);
      if (general) {
        const match = matchEvidenceOf(buildOpportunityPage({ ...facts, people: [generalPerson(general)] }), input.investigatorId)!;
        return { ok: true, match: { ...match, row: readOnlyRow(match.row, GENERAL_READ_ONLY) } };
      }
      const people = facts.people.map((p) => (p.id === input.investigatorId ? { ...p, ...evidence.facts } : p));
      return { ok: true, match: matchEvidenceOf(buildOpportunityPage({ ...facts, people }), input.investigatorId)! };
    },
  };
});
vi.mock("@/app/actions/orbit-write-actions", () => ({
  openComposerAction: async (input: unknown) => (calls.composer.push(input), { ok: false, error: "Fixtures mode: nothing is prepared here." }),
  sendMessageAction: async () => ({ ok: true }),
  sendFollowUpAction: async () => ({ ok: true }),
  recordAnswerAction: async () => ({ ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));

import type { ReactElement } from "react";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { PersonRaise } from "@/components/orbit/people/person-raise";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { SET_ASIDE_REASONS } from "@/lib/orbit/opportunity/model";
import { buildPerson, type OpenRow } from "@/lib/orbit/people/model";
import { ownFunding } from "@/lib/orbit/people/profile";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch } from "@/lib/orbit/people/research";

const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const noticeId = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;

/** The section as the server hands it over. `more` adds invented open rows; `made: false` is a database with no stored results to count. */
function one(key: string, opts: { more?: OpenRow[]; made?: boolean } = {}) {
  const who = person(key);
  const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
  const record = fixtureResearch(who.id);
  const grants = record ? buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record }).grants.rows : null;
  const facts = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
  const general = opts.made === false ? [] : facts.general;
  const raise = groupToRaise({ firstName: page.firstName, today: FIXTURE_TODAY, rows: [...page.open.rows, ...(opts.more ?? [])], general, funding: ownFunding(grants, FIXTURE_TODAY), grants });
  return <PersonRaise page={page} raise={raise} made={opts.made === false ? null : facts.made} leftOut={facts.leftOut} leftOutMore={facts.leftOutMore} />;
}

const extra = (n: number): OpenRow => ({ opportunityId: `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`, title: `Invented small notice ${n}`, href: `/orbit/opportunities/x${n}`, why: null, tier: "worth_checking", date: "Sponsor date Mar 1 · 70 days · 46 working", short: false, state: "new", stateWord: "New", evidenceHref: `/orbit/opportunities/x${n}?evidence=y`, write: null, recipientId: null, due: `2027-03-${String(n).padStart(2, "0")}`, working: 46, repliedOn: null, canWrite: true, code: null, ceiling: 100_000, label: "moderate", undecided: true });

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    for (const list of Object.values(calls)) list.length = 0;
    Object.assign(evidence, { facts: {}, refuse: null, hold: null });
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
const buttons = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
const button = (root: ParentNode, starts: string) => buttons(root).find((b) => text(b).startsWith(starts));
/** The Undo in the message at the top of the screen, and not a row's own "Undo shortlist". */
const toastUndo = () => buttons(document.body).find((b) => text(b) === "Undo");
const groups = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("[data-group]"));
const rowOf = (host: ParentNode, id: string) => host.querySelector<HTMLElement>(`li[data-notice="${id}"]`)!;
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("what to raise", () => {
  it("draws the groups in order, with the renewal row first and the general NIH notices last", async () => {
    const host = await mount(one("maya"));
    expect(text(host.querySelector("h2"))).toBe("What to raise with Maya");
    expect(groups(host).map((g) => g.dataset.group)).toEqual(["keep", "new", "general"]);
    const keep = groups(host)[0]!;
    expect(text(keep.querySelector("h3"))).toContain("Keep Maya’s research funded");
    const first = keep.querySelector("ul > li")!;
    expect(first.hasAttribute("data-renewal")).toBe(true);
    expect(text(first)).toContain("Renew or replace the R01 on");
    expect(button(first, "Shortlist")).toBeUndefined();
  });

  it("offers no Shortlist, no message and no set aside on a general NIH notice", async () => {
    const host = await mount(one("maya"));
    const general = groups(host).at(-1)!;
    expect(general.dataset.group).toBe("general");
    expect(general.querySelectorAll("li[data-notice]").length).toBe(2);
    expect(button(general, "Shortlist")).toBeUndefined();
    // The same panel as any other row's, to be read and nothing more.
    for (const row of Array.from(general.querySelectorAll<HTMLElement>("li[data-notice]"))) {
      await click(button(row, "Read evidence"));
      await settle();
      const panel = dialog()!;
      expect(calls.evidence.at(-1)).toEqual({ investigatorId: person("maya").id, opportunityId: row.dataset.notice });
      for (const part of ["Shortlist", "Snooze", "Not a fit", "Write to Maya"]) expect(button(panel, part)).toBeUndefined();
      expect(text(panel)).toContain("Nothing is decided on a general NIH notice.");
      expect(text(panel)).toContain("nobody to write to from here");
      await click(panel.querySelector('[aria-label="Close"]'));
      expect(dialog()).toBeNull();
    }
  });

  it("shows three in a group, then the rest on “Show the other”", async () => {
    const host = await mount(one("maya", { more: [extra(1), extra(2), extra(3)] }));
    const fresh = groups(host).find((g) => g.dataset.group === "new")!;
    expect(fresh.querySelectorAll("li[data-notice]").length).toBe(3);
    const more = button(fresh, "Show the other 2")!;
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await click(more);
    expect(fresh.querySelectorAll("li[data-notice]").length).toBe(5);
    expect(button(fresh, "Show fewer")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("changes the whole list to one list by date, with no groups and nothing lost", async () => {
    const host = await mount(one("maya"));
    const before = Array.from(host.querySelectorAll<HTMLElement>("li[data-notice]")).map((li) => li.dataset.notice).sort();
    await click(button(host, "Soonest first"));
    expect(groups(host)).toEqual([]);
    const list = host.querySelector('[data-order="soonest"]')!;
    expect(Array.from(list.querySelectorAll<HTMLElement>(":scope > li")).map((li) => li.dataset.notice).sort()).toEqual(before);
    expect(text(list)).toContain("General NIH notice");
    expect(host.querySelector("[data-renewal]")).toBeNull();
    expect(button(host, "Soonest first")!.getAttribute("aria-pressed")).toBe("true");
    await click(button(host, "By need"));
    expect(groups(host).length).toBe(3);
  });

  it("shortlists through the existing action, and Undo takes the shortlist back", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("repair"));
    await click(button(row, "Shortlist"));
    await settle();
    expect(calls.shortlist).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id, label: "moderate" }]);
    expect(text(document.body)).toContain("Nothing has been sent.");
    await click(toastUndo());
    await settle();
    expect(calls.unshortlist).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id }]);
    expect(calls.back).toEqual([]);
  });

  it("keeps Undo shortlist on the row of a notice the person is shortlisted for, and on no other row", async () => {
    const host = await mount(one("maya"));
    // Maya is shortlisted for the memory notice with nothing sent, has been asked about tolerance, and is new on repair.
    expect(buttons(host).filter((b) => text(b).startsWith("Undo shortlist")).map((b) => b.closest("li")?.getAttribute("data-notice"))).toEqual([noticeId("memory")]);
    await click(button(rowOf(host, noticeId("memory")), "Undo shortlist"));
    await settle();
    expect(calls.unshortlist).toEqual([{ opportunityId: noticeId("memory"), investigatorId: person("maya").id }]);
    expect(text(document.body)).toContain("is no longer shortlisted for");
  });

  it("keeps the message a row already offered, and shows no Shortlist once someone has decided", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("memory"));
    expect(button(row, "Shortlist")).toBeUndefined();
    await click(button(row, "Write to Maya"));
    await settle();
    expect(calls.composer).toEqual([{ opportunityId: noticeId("memory"), people: [person("maya").id] }]);
  });

  it("opens the notice page's own evidence panel over the person's page", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("repair"));
    const read = button(row, "Read evidence")!;
    expect(read.className).not.toContain("bg-orbit-act");
    expect(read.hasAttribute("aria-expanded")).toBe(false);
    await click(read);
    await settle();
    expect(calls.evidence).toEqual([{ investigatorId: person("maya").id, opportunityId: noticeId("repair") }]);
    const panel = dialog()!;
    expect(panel.getAttribute("aria-label")).toBe(`Evidence for ${person("maya").name}`);
    for (const part of ["Shortlist", "Snooze", "Not a fit"]) expect(button(panel, part)).toBeDefined();
    expect(text(panel)).toContain("The conversation so far");
    expect(text(row)).not.toContain("What is missing");
    await click(panel.querySelector('[aria-label="Close"]'));
    expect(dialog()).toBeNull();
    // Opened again, it is read again: a decision can have been made elsewhere in between.
    await click(button(row, "Read evidence"));
    await settle();
    expect(calls.evidence).toHaveLength(2);
  });

  it("opens at once and says it is reading, and the keyboard stays on Close when the evidence arrives", async () => {
    let release = () => {};
    evidence.hold = new Promise<void>((r) => (release = r));
    const host = await mount(one("maya"));
    await click(button(rowOf(host, noticeId("repair")), "Read evidence"));
    expect(text(dialog())).toContain("Reading the evidence…");
    const close = dialog()!.querySelector<HTMLElement>('[aria-label="Close"]')!;
    close.focus();
    await act(async () => release());
    await settle();
    expect(text(dialog())).not.toContain("Reading the evidence…");
    expect(document.activeElement).toBe(close);
  });

  it("says why when the evidence cannot be shown, with the way to the notice", async () => {
    evidence.refuse = "That notice is no longer in the catalog.";
    const host = await mount(one("maya"));
    await click(button(rowOf(host, noticeId("repair")), "Read evidence"));
    await settle();
    expect(text(dialog())).toContain("That notice is no longer in the catalog.");
    expect(dialog()!.querySelector("a")!.getAttribute("href")).toBe(`/orbit/opportunities/${noticeId("repair")}`);
  });

  it("drops an answer that arrives after another notice was opened", async () => {
    let release = () => {};
    evidence.hold = new Promise<void>((r) => (release = r));
    const host = await mount(one("maya"));
    await click(button(rowOf(host, noticeId("repair")), "Read evidence"));
    await click(dialog()!.querySelector('[aria-label="Close"]'));
    evidence.hold = null;
    await click(button(rowOf(host, noticeId("memory")), "Read evidence"));
    await settle();
    const shown = text(dialog());
    await act(async () => release());
    await settle();
    expect(text(dialog())).toBe(shown);
  });

  it("sets aside from the panel, reads the panel again, and Undo brings the match back", async () => {
    const host = await mount(one("maya"));
    await click(button(rowOf(host, noticeId("repair")), "Read evidence"));
    await settle();
    await click(button(dialog()!, "Not a fit"));
    const wanted = SET_ASIDE_REASONS.find((r) => r.id === "already_aware")!;
    await act(async () => void Array.from(dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find((r) => r.value === wanted.id)!.click());
    await click(button(dialog()!, "Set aside"));
    await settle();
    expect(calls.aside).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id, reason: "already_aware", label: "moderate" }]);
    expect(calls.evidence).toHaveLength(2);
    expect(text(document.body)).toContain(`Set aside ${person("maya").name}: already aware.`);
    await click(toastUndo());
    await settle();
    expect(calls.back).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id }]);
    expect(calls.evidence).toHaveLength(3);
  });

  it("reads nothing again when Undo is pressed after the panel was closed", async () => {
    const host = await mount(one("maya"));
    await click(button(rowOf(host, noticeId("repair")), "Read evidence"));
    await settle();
    await click(button(dialog()!, "Snooze"));
    await settle();
    expect(calls.snooze).toHaveLength(1);
    await click(dialog()!.querySelector('[aria-label="Close"]'));
    const before = calls.evidence.length;
    await click(toastUndo());
    await settle();
    expect(calls.back).toHaveLength(1);
    expect(calls.evidence).toHaveLength(before);
    expect(dialog()).toBeNull();
  });

  it("opens the composer in the panel's place", async () => {
    const host = await mount(one("maya"));
    await click(button(rowOf(host, noticeId("repair")), "Read evidence"));
    await settle();
    await click(button(dialog()!, "Write to Maya"));
    await settle();
    expect(calls.composer).toEqual([{ opportunityId: noticeId("repair"), people: [person("maya").id] }]);
    expect(document.body.querySelectorAll('[role="dialog"]').length).toBeLessThanOrEqual(1);
  });

  it("says how the list was made, with counts that add up to the number read", async () => {
    const host = await mount(one("maya"));
    const made = host.querySelector<HTMLElement>("[data-made]")!;
    const read = Number(text(made).match(/has read (\d+) notices/)![1]);
    const counts = Array.from(made.querySelectorAll<HTMLElement>("[data-part] b")).map((b) => Number(text(b)));
    expect(counts).toHaveLength(7);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(read);
    expect(read).toBe(fixtureReadResults(person("maya").id).length);
    const held = made.querySelector("details")!;
    expect(text(held.querySelector("summary"))).toBe("In range and held back · 3");
    expect(held.querySelectorAll("li").length).toBe(3);
  });

  it("still shows the list, without that part, where there are no stored results to count", async () => {
    const host = await mount(one("maya", { made: false }));
    expect(host.querySelector("[data-made]")).toBeNull();
    expect(groups(host).map((g) => g.dataset.group)).toEqual(["keep", "new"]);
    expect(host.querySelectorAll("li[data-notice]").length).toBe(3);
  });

  it("never shows a score, a percentage or a probability, and uses no pronoun of its own", async () => {
    const host = await mount(one("sana"));
    const said = text(host);
    expect(said).not.toMatch(/\d\s?%|percent|probab|\bscore\b/i);
    // The invented stored reasons are shown as they are; every word this screen adds is about "Sana" or "their".
    const own = Array.from(host.querySelectorAll("h2, h3, h4, [data-made], button")).map((el) => text(el)).join(" ");
    expect(own).not.toMatch(/\b(she|her|hers|he|his|him)\b/i);
  });
});
