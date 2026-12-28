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

const calls = vi.hoisted(() => ({ shortlist: [] as unknown[], aside: [] as unknown[], back: [] as unknown[], detail: [] as unknown[], composer: [] as unknown[] }));
vi.mock("@/app/actions/orbit-match-actions", () => ({
  shortlistMatchAction: async (input: unknown) => (calls.shortlist.push(input), { ok: true }),
  setAsideMatchAction: async (input: unknown) => (calls.aside.push(input), { ok: true }),
  bringBackMatchAction: async (input: unknown) => (calls.back.push(input), { ok: true }),
  snoozeMatchAction: async () => ({ ok: true }),
}));
vi.mock("@/app/actions/orbit-raise-actions", () => ({
  loadRaiseDetailAction: async (input: unknown) => {
    calls.detail.push(input);
    return {
      ok: true,
      detail: {
        missing: [{ head: "No recent work on repair itself.", text: "The cited papers are about methods." }],
        helpers: [{ id: "00000000-0000-4000-8000-000000000002", name: "Eli Navarro", href: "/orbit/people/00000000-0000-4000-8000-000000000002", tier: "worth_checking", papers: "6 papers with Maya in Atlas." }],
        noHelpers: null,
        insists: ["Clinical trials are not allowed."],
        insistsMore: false,
        records: [{ title: "An invented paper", meta: "Last author · 2024", kindWord: "Paper", href: null }],
        nextDate: "The date after that is Jun 16.",
      },
    };
  },
}));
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
import { buildPerson, type OpenRow } from "@/lib/orbit/people/model";
import { ownFunding } from "@/lib/orbit/people/profile";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch } from "@/lib/orbit/people/research";
import { REVIEW_REASONS } from "@/lib/review/reasons";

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
  return <PersonRaise page={page} raise={raise} made={opts.made === false ? null : facts.made} leftOut={facts.leftOut} leftOutMore={facts.leftOutMore} community={null} />;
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
const groups = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("[data-group]"));
const rowOf = (host: ParentNode, id: string) => host.querySelector<HTMLElement>(`li[data-notice="${id}"]`)!;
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
    await click(button(general, "Evidence"));
    expect(calls.detail).toEqual([]);
    expect(text(general)).toContain("What is missing");
    expect(text(general)).toContain("Open the notice");
    expect(text(general)).not.toContain("Not for Maya?");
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

  it("shortlists through the existing action, and Undo brings the match back", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("repair"));
    await click(button(row, "Shortlist"));
    await settle();
    expect(calls.shortlist).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id, label: "moderate" }]);
    expect(text(document.body)).toContain("Nothing has been sent.");
    await click(button(document.body, "Undo"));
    await settle();
    expect(calls.back).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id }]);
  });

  it("keeps the message a row already offered, and shows no Shortlist once someone has decided", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("memory"));
    expect(button(row, "Shortlist")).toBeUndefined();
    await click(button(row, "Write to Maya"));
    await settle();
    expect(calls.composer).toEqual([{ opportunityId: noticeId("memory"), people: [person("maya").id] }]);
  });

  it("reads a row's evidence once, when it is first opened", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("repair"));
    const toggle = button(row, "Evidence")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await click(toggle);
    await settle();
    expect(calls.detail).toEqual([{ investigatorId: person("maya").id, opportunityId: noticeId("repair"), firstName: "Maya", community: null }]);
    const said = text(row);
    for (const part of ["What is missing", "No recent work on repair itself.", "Who could help", "Eli Navarro", "6 papers with Maya in Atlas.", "What the notice insists on", "Clinical trials are not allowed.", "The records this rests on", "An invented paper", "Full evidence", "Not for Maya?"]) expect(said).toContain(part);
    await click(button(row, "Hide evidence"));
    await click(button(row, "Evidence"));
    await settle();
    expect(calls.detail).toHaveLength(1);
  });

  it("sets aside with a reason about the pair only, says what was recorded, and Undo brings it back", async () => {
    const host = await mount(one("maya"));
    const row = rowOf(host, noticeId("repair"));
    await click(button(row, "Evidence"));
    await settle();
    const offered = buttons(row).map((b) => text(b));
    for (const r of REVIEW_REASONS.filter((x) => x.scope === "pair")) expect(offered.some((t) => t.startsWith(r.label))).toBe(true);
    for (const r of REVIEW_REASONS.filter((x) => x.scope !== "pair")) expect(offered.some((t) => t.startsWith(r.label))).toBe(false);

    await click(button(row, "Already aware"));
    await settle();
    expect(calls.aside).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id, reason: "already_aware", label: "moderate" }]);
    expect(text(document.body)).toContain("Set aside for Maya: already aware.");
    expect(text(document.body)).not.toMatch(/hold back notices like it/i);
    await click(button(document.body, "Undo"));
    await settle();
    expect(calls.back).toEqual([{ opportunityId: noticeId("repair"), investigatorId: person("maya").id }]);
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
