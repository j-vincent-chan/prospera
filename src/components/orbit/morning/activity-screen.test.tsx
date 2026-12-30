/**
 * @vitest-environment jsdom
 *
 * Activity on screen, with the actions stood in for. Everyone here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

const { world, stand } = vi.hoisted(() => {
  const world = { calls: [] as Array<[string, unknown]>, answers: {} as Record<string, unknown> };
  const stand = (name: string) => async (input: unknown) => (world.calls.push([name, input]), world.answers[name] ?? { ok: true });
  return { world, stand };
});
const change = { id: "00000000-0000-4000-8000-00000000c001", stamp: "2026-12-21T18:00:00Z", previous: null };
vi.mock("@/app/actions/orbit-morning-actions", () => ({ saveMorningRecordAction: stand("record"), undoMorningRecordAction: stand("undoRecord"), addMorningAction: stand("add"), changeMorningAction: stand("change"), undoMorningAction: stand("undoAction") }));
vi.mock("@/app/actions/orbit-campus-actions", () => ({ recordCampusAction: stand("reply"), clearCampusAction: stand("clearReply"), undoCampusAction: stand("undoReply") }));
vi.mock("@/app/actions/orbit-settled-actions", () => ({ recordSettledAction: stand("settled"), closeSettledAction: stand("closeSettled") }));
vi.mock("@/app/actions/orbit-today-actions", () => ({ undoSetAsideNoticeAction: stand("undoSetAside"), undoShortlistNoticeAction: stand("undoShortlist"), undoTodayStageAction: stand("undoStage") }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import { hasUnsaved } from "@/components/orbit/morning/unsaved";
import { ActivityScreen } from "@/components/orbit/morning/activity-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { FIXTURE_NOTICES, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureActivity, type FixtureDay } from "@/lib/orbit/fixtures/morning";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildActivity, type ActivityPage } from "@/lib/orbit/morning/activity";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
/** As it crosses from the server. */
const page = (day: FixtureDay = "worked"): ActivityPage => JSON.parse(JSON.stringify(buildActivity({ ...fixtureActivity(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }), day), routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" } }, null)));

async function mount(first: ActivityPage) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const draw = (p: ActivityPage) => act(async () => root.render(<OrbitSurfaceProvider fontVariables="font-a"><OrbitToastProvider><ActivityScreen page={p} today={FIXTURE_TODAY} calendar="ucsf" /></OrbitToastProvider></OrbitSurfaceProvider>));
  await draw(first);
  return { host, again: draw };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: RegExp) => {
  const el = Array.from(root.querySelectorAll<HTMLElement>("button, a")).find((x) => name.test(text(x)));
  if (!el) throw new Error(`No control called ${name}`);
  return el;
};
const press = (el: HTMLElement) => act(async () => (el.focus(), el.click()));
const type = (el: HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const group = (host: ParentNode, key: string) => host.querySelector<HTMLElement>(`[data-group="${id(key)}"]`)!;
const editors = (host: ParentNode, key: string) => Array.from(host.querySelectorAll<HTMLElement>(`[data-ed="${id(key)}"]`));
const called = (name: string) => world.calls.filter(([n]) => n === name).map(([, input]) => input);
const primaries = (host: ParentNode) => Array.from(host.querySelectorAll("[data-primary]")).map(text);

beforeEach(() => {
  world.calls = [];
  world.answers = { change: { ok: true, change }, record: { ok: true, change: { opportunityId: id("early"), stamp: change.stamp, previous: null } }, reply: { ok: true, stamp: change.stamp, previous: null }, settled: { ok: true, id: change.id } };
});

it("puts open actions first, then reminders, what left Today, and what was recorded", async () => {
  const { host } = await mount(page());
  expect(Array.from(host.querySelectorAll("h1, h2")).map(text)).toEqual(["Activity.", "3 open actions", "Personal reminders", "Left Today", "What you recorded"]);
  const kinds = new Set(Array.from(host.querySelectorAll("[data-line]")).map((l) => l.getAttribute("data-line")));
  expect(kinds).toEqual(new Set(["reply", "reminder", "mine", "question", "handled"]));
  expect(text(host.querySelector('[data-line="question"]'))).toContain("Private question · not sent");
});

it("checks an action off in place, and Undo last change takes it back", async () => {
  const { host } = await mount(page());
  expect(text(host)).not.toContain("Undo last change");
  await press(group(host, "therapy").querySelector<HTMLInputElement>("input[type=checkbox]")!);
  expect(called("change")).toMatchObject([{ do: "check" }]);
  await press(named(host, /^Undo last change$/));
  expect(called("undoAction")).toEqual([change]);
  expect(text(host)).not.toContain("Undo last change");
});

it("opens the notice's own editor under the line, saves there, and gives focus back", async () => {
  const { host } = await mount(page());
  await press(named(group(host, "early"), /^Reopen note and actions/));
  const [ed] = editors(group(host, "early"), "early");
  expect(document.activeElement).toBe(ed!.querySelector("textarea"));
  expect(ed!.querySelector("textarea")!.value).toMatch(/^Sana would like/);
  expect(primaries(host)).toEqual(["Save"]);
  await type(ed!.querySelector("textarea")!, "Met.");
  await press(named(ed!, /^Save$/));
  expect(called("record")).toEqual([{ opportunityId: id("early"), note: "Met." }]);
  expect(editors(host, "early")).toEqual([]);
  expect(text(document.activeElement)).toMatch(/^Reopen note and actions/);
});

it("corrects the reply on a call that left Today", async () => {
  const { host } = await mount(page());
  const left = host.querySelector<HTMLElement>(`[data-left="${id("tolerance")}"]`)!;
  await press(named(left, /^Correct this reply/));
  expect((document.activeElement as HTMLInputElement).type).toBe("radio");
  await press(Array.from(left.querySelectorAll("label")).find((l) => text(l) === "Waiting for the program")!.querySelector("input")!);
  await press(named(left, /^Save$/));
  expect(called("reply")).toEqual([{ opportunityId: id("tolerance"), state: "asked", reportedDue: null, note: null }]);
});

it("has one editor for a notice however many lines name it, and one primary button", async () => {
  const { host } = await mount(page());
  await press(named(group(host, "therapy"), /^Reopen note/));
  await type(editors(host, "therapy")[0]!.querySelector("textarea")!, "Half a thought");
  await press(named(host.querySelector("[data-reminder]")!, /^Change/));
  expect(editors(host, "therapy")).toHaveLength(1);
  expect(editors(host.querySelector("[data-reminder]")!, "therapy")[0]!.querySelector("textarea")!.value).toBe("Half a thought");
  await press(named(group(host, "early"), /^Reopen note/));
  expect([editors(host, "early").length, primaries(host).length]).toEqual([1, 1]);
});

it("keeps typed words when the line they were opened from goes", async () => {
  const p = page();
  const { host, again } = await mount(p);
  await press(named(host.querySelector("[data-reminder]")!, /^Change/));
  await type(editors(host, "therapy")[0]!.querySelector("textarea")!, "Half a thought");
  await again({ ...p, reminders: [] });
  expect(editors(host, "therapy")[0]!.querySelector("textarea")!.value).toBe("Half a thought");
  await again({ ...p, reminders: [], groups: [], left: [], history: [] });
  expect(editors(host, "therapy")[0]!.querySelector("textarea")!.value).toBe("Half a thought");
});

it("undoes a line kept from Today through its own Undo, and closes the line either way", async () => {
  const { host } = await mount(page());
  const line = Array.from(host.querySelectorAll<HTMLElement>('[data-line="reply"]')).find((l) => /Internal deadline recorded/.test(text(l)))!;
  await press(named(line, /^Undo/));
  expect(called("undoReply")).toMatchObject([{ opportunityId: id("spatial") }]);
  expect(called("closeSettled")).toMatchObject([{ outcome: "undone" }]);
  world.answers.undoSetAside = { ok: false, error: "Changed since." };
  await press(named(Array.from(host.querySelectorAll('[data-line="handled"]')).find((l) => /Set aside/.test(text(l)))!, /^Undo/));
  expect(called("closeSettled")[1]).toMatchObject({ outcome: "refused" });
});

it("claims privacy only for what is private: a sent message is listed as sent", async () => {
  const { host } = await mount(page());
  expect(text(host.querySelector("header"))).toContain("Your notes, actions, questions and reminders are private to you.");
  expect(text(host)).not.toMatch(/Nothing here was sent/);
  expect(text(host)).toContain("Message sent to Maya.");
});

it("says what each part is for when there is nothing in it", async () => {
  const { host } = await mount({ open: 0, groups: [], reminders: [], left: [], history: [], notices: {} });
  expect(text(host)).toContain("No open actions");
  expect(text(host)).toContain("None set.");
  expect(text(host)).toContain("Nothing recorded yet.");
  expect(text(host)).not.toContain("Left Today");
});

it("says something is unsaved while a draft differs from what is kept, so the tabs can ask", async () => {
  const { host } = await mount(page());
  expect(hasUnsaved()).toBe(false);
  await press(named(host.querySelector("[data-group]")!, /note and actions/i));
  expect(hasUnsaved()).toBe(false);
  await type(host.querySelector<HTMLTextAreaElement>("[data-ed] textarea")!, "Half a thought.");
  expect(hasUnsaved()).toBe(true);
});
