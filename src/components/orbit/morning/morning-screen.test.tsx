/**
 * @vitest-environment jsdom
 *
 * The morning brief on screen: the design's acceptance checks 1 to 5, with
 * the actions stood in for. Every person and notice here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const { world, stand } = vi.hoisted(() => {
  const world = { calls: [] as Array<[string, unknown]>, answers: {} as Record<string, unknown>, refreshed: 0 };
  const stand = (name: string) => async (input: unknown) => (world.calls.push([name, input]), world.answers[name] ?? { ok: true });
  return { world, stand };
});
const change = { id: "00000000-0000-4000-8000-00000000c001", stamp: "2026-12-21T18:00:00Z", previous: null };

vi.mock("@/app/actions/orbit-morning-actions", () => ({
  saveMorningRecordAction: stand("record"),
  remindMorningAction: stand("remind"),
  undoMorningRecordAction: stand("undoRecord"),
  addMorningAction: stand("add"),
  changeMorningAction: stand("change"),
  saveMorningQuestionAction: stand("question"),
  undoMorningAction: stand("undoAction"),
}));
vi.mock("@/app/actions/orbit-campus-actions", () => ({ recordCampusAction: stand("reply"), clearCampusAction: stand("clearReply"), undoCampusAction: stand("undoReply") }));
vi.mock("@/app/actions/orbit-settled-actions", () => ({ recordSettledAction: stand("settled"), closeSettledAction: stand("closeSettled") }));
vi.mock("@/app/actions/orbit-today-actions", () => ({
  markTodayVisitAction: stand("visit"),
  comparePeopleAction: stand("compare"),
  setTodayStageAction: stand("stage"),
  shortlistNoticeAction: stand("shortlist"),
  setAsideNoticeAction: stand("setAside"),
  undoSetAsideNoticeAction: stand("undoSetAside"),
  undoShortlistNoticeAction: stand("undoShortlist"),
  undoTodayStageAction: stand("undoStage"),
}));
vi.mock("@/app/actions/orbit-write-actions", () => ({ openComposerAction: stand("open"), sendMessageAction: stand("send"), sendFollowUpAction: stand("sendReply"), recordAnswerAction: stand("answer") }));
vi.mock("@/app/actions/orbit-match-actions", () => ({ shortlistMatchAction: stand("matchShortlist"), snoozeMatchAction: stand("matchSnooze"), setAsideMatchAction: stand("matchAside"), bringBackMatchAction: stand("matchBack") }));
/** The panel's own read, from the invented notice's page. */
vi.mock("@/app/actions/orbit-raise-actions", async () => {
  const { fixturePageFacts } = await import("@/lib/orbit/fixtures/opportunity");
  const { buildOpportunityPage } = await import("@/lib/orbit/opportunity/model");
  const { matchEvidenceOf } = await import("@/lib/orbit/people/raise-facts");
  return {
    loadMatchEvidenceAction: async (input: { investigatorId: string; opportunityId: string }) => {
      world.calls.push(["evidence", input]);
      const facts = fixturePageFacts(input.opportunityId, { community: null, includeLeads: false })!;
      const [first] = facts.people;
      const people = [{ ...first!, id: input.investigatorId, name: "Theo Shah", tier: "strong" as const, decision: null, recipient: null, thread: [], doNotContact: false, flag: null }];
      return { ok: true, match: matchEvidenceOf(buildOpportunityPage({ ...facts, matching: "ready", canDecide: true, people }), input.investigatorId) };
    },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import { MorningScreen } from "@/components/orbit/morning/morning-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureMorning, type FixtureDay } from "@/lib/orbit/fixtures/morning";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildMorning, type MorningFacts, type MorningPage } from "@/lib/orbit/morning/model";
import type { CampusCheck, CheckState } from "@/lib/orbit/opportunity/campus";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const facts = (day: FixtureDay = "start"): MorningFacts => ({ ...fixtureMorning(fixtureTodayFacts({ community: null, includeLeads: false }), day), routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" } });
/** The page with one call's reply changed, as the server would read it back. */
const replied = (key: string, state: CheckState, reportedDue: string | null = null): MorningPage => {
  const f = facts();
  const notices = new Map(f.today.notices);
  const check: CampusCheck = { state, reportedDue, note: null, updatedBy: f.today.viewer.id, updatedByName: null, updatedAt: `${FIXTURE_TODAY}T18:00:00Z` };
  notices.set(id(key), { ...notices.get(id(key))!, check });
  return buildMorning({ ...f, today: { ...f.today, notices } });
};
const person = (key: string, tier = "close_fit") => {
  const p = FIXTURE_PEOPLE.find((x) => x.key === key)!;
  return { id: p.id, name: p.name, firstName: p.name.split(" ")[0]!, role: null, tier, tierNote: null, why: "The record matches the methods.", check: ["No imaging on file."], eligibility: { text: "Eligible", settled: true }, lastFunded: "2027", stateWord: "New", canAsk: true, photo: null };
};

async function mount(first: MorningPage) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const draw = (page: MorningPage) =>
    act(async () =>
      root.render(
        <OrbitSurfaceProvider fontVariables="font-a">
          <OrbitToastProvider>
            <MorningScreen page={page} today={FIXTURE_TODAY} calendar="ucsf" community={null} allHref="/orbit/all" />
          </OrbitToastProvider>
        </OrbitSurfaceProvider>,
      ),
    );
  await draw(first);
  return { host, again: draw };
}

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: string | RegExp) => {
  const el = Array.from(root.querySelectorAll<HTMLElement>("button, a")).find((x) => (typeof name === "string" ? text(x) === name : name.test(text(x))));
  if (!el) throw new Error(`No control called ${name}`);
  return el;
};
const has = (root: ParentNode, name: RegExp) => Array.from(root.querySelectorAll("button, a")).some((x) => name.test(text(x)));
/** A press as a browser gives it: focus first, then the click. */
const press = (el: HTMLElement) => act(async () => (el.focus(), el.click()));
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const escape = () => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const row = (host: ParentNode, key: string) => host.querySelector<HTMLElement>(`[data-n="${id(key)}"]`)!;
const editor = (host: ParentNode, key: string) => host.querySelector<HTMLElement>(`[data-ed="${id(key)}"]`);
const note = (host: ParentNode, key: string) => editor(host, key)!.querySelector("textarea")!;
const choose = (host: ParentNode, key: string, word: string) => press(Array.from(editor(host, key)!.querySelectorAll("label")).find((l) => text(l) === word)!.querySelector("input")!);
const open = (host: ParentNode, key: string) => press(named(row(host, key), /note and actions$/i));
const called = (name: string) => world.calls.filter(([n]) => n === name).map(([, input]) => input);
const writes = () => world.calls.filter(([n]) => n !== "compare" && n !== "evidence").map(([n]) => n);
const toasts = () => Array.from(document.body.querySelectorAll('[role="status"], [role="alert"]')).map(text).join(" | ");
const primaries = (host: ParentNode) => Array.from(host.querySelectorAll("button, a")).filter((b) => b.className.split(" ").includes("bg-orbit-act")).map(text);
const order = (host: ParentNode) => Array.from(host.querySelectorAll("[data-n]")).map((n) => n.getAttribute("data-n"));

beforeEach(() => {
  world.calls = [];
  world.refreshed = 0;
  world.answers = {
    record: { ok: true, change: { opportunityId: id("early"), stamp: change.stamp, previous: null } },
    remind: { ok: true, changes: [{ opportunityId: id("spatial"), stamp: change.stamp, previous: null }] },
    add: { ok: true, change },
    change: { ok: true, change },
    question: { ok: true, change },
    reply: { ok: true, stamp: change.stamp, previous: null },
    settled: { ok: true, id: "00000000-0000-4000-8000-00000000c002" },
    compare: { ok: true, people: [person("theo"), person("sana", "worth_checking")] },
  };
});

describe("check 1: a note, actions, or both, with nothing else required", () => {
  it.each([
    ["a note alone", "Called.", "", ["record"]],
    ["an action alone, typed and never added", "", "Read the budget rules", ["add"]],
    ["both", "Called.", "Read the budget rules", ["record", "add"]],
  ])("%s", async (_n, words, line, expected) => {
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    if (words) await type(note(host, "early"), words);
    if (line) await type(editor(host, "early")!.querySelector<HTMLInputElement>('[aria-label="New action"]')!, line);
    await press(named(editor(host, "early")!, "Save"));
    expect(writes()).toEqual(expected);
    if (words) expect(called("record")).toEqual([{ opportunityId: id("early"), note: "Called." }]);
    if (line) expect(called("add")).toEqual([{ opportunityId: id("early"), label: "Read the budget rules" }]);
    expect(editor(host, "early")).toBeNull();
    expect(world.refreshed).toBe(1);
    expect(toasts()).not.toMatch(/\bsent\b|notified/);
  });

  it("closes without writing when nothing was touched", async () => {
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    await press(named(editor(host, "early")!, "Save"));
    expect([writes(), editor(host, "early")]).toEqual([[], null]);
  });

  it("takes back every part of one save with one Undo, the last part first", async () => {
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    await type(note(host, "early"), "Called.");
    await type(editor(host, "early")!.querySelector<HTMLInputElement>('[aria-label="New action"]')!, "Read it");
    await press(named(editor(host, "early")!, "Save"));
    await press(named(host, "Undo last change"));
    expect(writes().slice(2)).toEqual(["undoAction", "undoRecord"]);
    expect(has(host, /Undo last change/)).toBe(false);
  });

  it("says which part was not saved, and keeps only that part open", async () => {
    world.answers.add = { ok: false, error: "The list is full." };
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    await type(note(host, "early"), "Called.");
    await type(editor(host, "early")!.querySelector<HTMLInputElement>('[aria-label="New action"]')!, "Read it");
    await press(named(editor(host, "early")!, "Save"));
    expect(text(editor(host, "early")!.querySelector('[role="alert"]'))).toBe("Part of this was saved. The rest was not: The list is full.");
    expect(editor(host, "early")!.querySelector<HTMLInputElement>('[aria-label="New action"]')!.value).toBe("Read it");
    expect(has(host, /Undo last change/)).toBe(true);
  });
});

describe("check 2: one call's date", () => {
  it("records the date with a plain reading of it, and leaves the other calls alone", async () => {
    const { host, again } = await mount(buildMorning(facts()));
    const before = text(row(host, "therapy"));
    await press(named(row(host, "spatial"), "Record the reply"));
    await choose(host, "spatial", "Open to UCSF teams");
    await type(editor(host, "spatial")!.querySelector("[data-due]")!, "2027-01-08");
    expect(text(editor(host, "spatial"))).toContain("Jan 8 is in 18 days. That is 81 days before the sponsor’s date (Mar 30)");
    await press(named(editor(host, "spatial")!, "Save"));
    expect(called("reply")).toEqual([{ opportunityId: id("spatial"), state: "known", reportedDue: "2027-01-08", note: null }]);
    expect(called("settled")).toMatchObject([{ rowId: `campus:${id("spatial")}`, undo: { do: "campus" } }]);
    await again(replied("spatial", "known", "2027-01-08"));
    expect(text(row(host, "spatial"))).toContain("Internal deadlineJan 8");
    expect(text(row(host, "spatial"))).not.toContain("nothing about the campus process is on file");
    expect(text(row(host, "therapy"))).toBe(before);
  });

  it("asks only for what the chosen answer needs", async () => {
    const { host } = await mount(buildMorning(facts()));
    await press(named(row(host, "spatial"), "Record the reply"));
    const fields = () => [editor(host, "spatial")!.querySelector("[data-due]") != null, editor(host, "spatial")!.querySelector("[data-remind]") != null];
    expect(fields()).toEqual([false, true]);
    await choose(host, "spatial", "Open to UCSF teams");
    expect(fields()).toEqual([true, true]);
    await choose(host, "spatial", "Team already selected");
    expect(fields()).toEqual([false, false]);
  });

  it("keeps the place, the open editor, the typed words and the order when the page is read again", async () => {
    const { host, again } = await mount(buildMorning(facts()));
    const was = order(host);
    await open(host, "therapy");
    await type(note(host, "therapy"), "Half a thought");
    expect(host.querySelector("[data-current]")!.getAttribute("data-n")).toBe(id("therapy"));
    await again(replied("spatial", "asked"));
    expect(note(host, "therapy").value).toBe("Half a thought");
    expect(order(host)).toEqual(was);
    expect(has(host, /1 unsaved draft: go to Cell therapy/)).toBe(true);
  });

  it("sets one reminder on the calls chosen, having said which it leaves alone", async () => {
    const { host } = await mount(buildMorning(facts()));
    await press(named(host, "Set one reminder for several calls"));
    const panel = host.querySelector<HTMLElement>("[data-together]")!;
    await press(Array.from(panel.querySelectorAll("label")).find((l) => text(l).startsWith("Cell therapy"))!.querySelector("input")!);
    await type(panel.querySelector<HTMLInputElement>("input[type=date]")!, "2027-03-01");
    await press(named(panel, "Set reminder for 2 calls"));
    expect(text(panel.querySelector('[role="alert"]'))).toMatch(/after the earliest cutoff among the selected calls: Immune tolerance/);
    expect(called("remind")).toEqual([]);
    await type(panel.querySelector<HTMLInputElement>("input[type=date]")!, "2026-12-29");
    expect(text(panel.querySelector("[data-scope]"))).toMatch(/^2 calls: sets Dec 29 as your reminder on Immune tolerance[^.]* and Spatial maps[^.]*\. [^.]*Cell therapy[^.]* will not change\. Each call keeps its own note/);
    await press(named(panel, "Set reminder for 2 calls"));
    expect(called("remind")).toEqual([{ opportunityIds: [id("tolerance"), id("spatial")], remindOn: "2026-12-29" }]);
    expect(host.querySelector("[data-together]")).toBeNull();
    expect(text(document.activeElement)).toBe("Set one reminder for several calls");
  });
});

describe("check 3: outreach waits for the program", () => {
  const matches = async (page: MorningPage) => {
    const { host } = await mount(page);
    await press(named(row(host, "spatial"), /^See the|^Review potential/));
    return { host, panel: host.querySelector<HTMLElement>("[data-review]")! };
  };
  it.each([
    ["not checked", () => buildMorning(facts()), /has not been asked/],
    ["waiting", () => replied("spatial", "asked"), /Still waiting/],
    ["past the deadline", () => replied("spatial", "known", "2026-12-18"), /passed on Dec 18/],
  ])("is held while %s", async (_n, page, why) => {
    const { panel } = await matches(page());
    expect(text(panel)).toMatch(/Outreach on hold\./);
    expect(text(panel)).toMatch(why);
    expect(has(panel, /question|message/i)).toBe(false);
    // The evidence can be read, and nothing decided or sent from it.
    await press(named(panel, /^Read evidence for Theo/));
    expect(has(dialog()!, /Shortlist|Snooze|Not a fit|Write/)).toBe(false);
    expect(text(dialog())).toMatch(/Outreach on hold\./);
    expect(text(dialog())).toMatch(why);
  });
  it("offers no matches at all once a team is selected, and a way to correct that", async () => {
    const { host } = await mount(replied("spatial", "selected"));
    expect(has(row(host, "spatial"), /match|teams|note/i)).toBe(false);
    expect(has(row(host, "spatial"), /Correct this reply/)).toBe(true);
  });
  it("flags a deadline that is today, and does not hold it", async () => {
    const { panel } = await matches(replied("spatial", "known", FIXTURE_TODAY));
    expect(text(panel)).toContain("The internal deadline is today. Check the cutoff time before any outreach.");
    expect(has(panel, /Draft a private question/)).toBe(true);
  });
  it("answers in plain words, and saves a question as an action that goes to no one", async () => {
    const { host, panel } = await matches(replied("spatial", "open"));
    await press(named(panel, /^Draft a private question for Theo/));
    expect(primaries(host)).toEqual(["Save private question"]);
    expect(has(panel, /Write a message/)).toBe(false);
    await type(panel.querySelector("textarea")!, "Are you free in January?");
    await press(named(panel, "Save private question"));
    expect(called("question")).toEqual([{ opportunityId: id("spatial"), investigatorId: person("theo").id, question: "Are you free in January?" }]);
    expect(writes()).toEqual(["question"]);
    expect(panel.querySelector("textarea")).toBeNull();
  });
});

describe("the evidence behind a match", () => {
  const evidence = async () => {
    const { host } = await mount(replied("spatial", "open"));
    await press(named(row(host, "spatial"), /^See the|^Review potential/));
    await press(named(host.querySelector<HTMLElement>("[data-review]")!, /^Read evidence for Theo/));
    return host;
  };
  it("opens the notice page's own panel over the brief, and closes back to where it was", async () => {
    const host = await evidence();
    expect(called("evidence")).toEqual([{ investigatorId: person("theo").id, opportunityId: id("spatial") }]);
    expect(dialog()!.getAttribute("aria-label")).toBe("Evidence for Theo Shah");
    expect(text(dialog())).toContain("The conversation so far");
    await escape();
    expect(dialog()).toBeNull();
    expect(host.querySelector("[data-review]")).not.toBeNull();
    expect(writes()).toEqual([]);
  });
  it("reads the panel and the list again after a decision", async () => {
    await evidence();
    await press(named(dialog()!, "Shortlist"));
    expect(called("matchShortlist")).toMatchObject([{ opportunityId: id("spatial"), investigatorId: person("theo").id }]);
    expect([called("evidence").length, called("compare").length]).toEqual([2, 2]);
    expect(toasts()).toContain("Shortlisted Theo Shah. Nothing has been sent.");
  });
  it("opens the brief's own composer in the panel's place, and sends nothing", async () => {
    await evidence();
    await press(named(dialog()!, /^Write to Theo/));
    expect(called("open")).toEqual([{ opportunityId: id("spatial"), people: [person("theo").id] }]);
    expect(document.body.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(called("send")).toEqual([]);
  });
});

describe("check 4: refused, asked first, and undone", () => {
  it("refuses a reminder after the cutoff with the reason, and writes nothing", async () => {
    const { host } = await mount(buildMorning(facts()));
    await press(named(row(host, "spatial"), "Record the reply"));
    await type(editor(host, "spatial")!.querySelector("[data-remind]")!, "2027-03-29");
    await press(named(editor(host, "spatial")!, "Save"));
    expect(text(editor(host, "spatial")!.querySelector('[role="alert"]'))).toBe("A reminder on Mar 29 would arrive after the OSR routing date (Mar 22). Choose Mar 22 or earlier.");
    expect(writes()).toEqual([]);
  });

  it("asks once before typed words go, and keeps them on Keep editing", async () => {
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    await type(note(host, "early"), "Half a thought");
    await press(named(editor(host, "early")!, "Cancel"));
    expect(text(document.activeElement)).toBe("Keep editing");
    expect(primaries(host)).toEqual(["Keep editing"]);
    await press(named(host, "Keep editing"));
    expect(note(host, "early").value).toBe("Half a thought");
    await press(named(editor(host, "early")!, "Cancel"));
    await press(named(host, "Discard changes"));
    expect(editor(host, "early")).toBeNull();
    await open(host, "early");
    expect(note(host, "early").value).toBe("");
  });

  it("checks an action off, and takes that back", async () => {
    const page = buildMorning(facts("worked"));
    const { host } = await mount(page);
    const first = page.decisions.flatMap((d) => d.notices).find((n) => n.id === id("early"))!.actions[0]!;
    await press(row(host, "early").querySelector<HTMLInputElement>("input[type=checkbox]")!);
    expect(called("change")).toEqual([{ do: "check", id: first.id }]);
    await press(named(host, "Undo last change"));
    expect(called("undoAction")).toEqual([change]);
  });

  it("drops an Undo the record has moved past, and says why", async () => {
    world.answers.undoAction = { ok: false, error: "This has changed since. Nothing was undone." };
    const { host } = await mount(buildMorning(facts("worked")));
    await press(row(host, "early").querySelector<HTMLInputElement>("input[type=checkbox]")!);
    await press(named(host, "Undo last change"));
    expect(toasts()).toContain("This has changed since.");
    expect(has(host, /Undo last change/)).toBe(false);
  });

  it("leaves a settled decision in its place, with its Undo", async () => {
    world.answers.setAside = { ok: true, cleared: [person("maya").id] };
    const { host } = await mount(buildMorning(facts()));
    await press(named(row(host, "repair"), "Not pursuing"));
    expect(called("settled")).toMatchObject([{ rowId: `morning:1:whom:${id("repair")}`, undo: { do: "set_aside" } }]);
    expect(row(host, "repair")).toBeNull();
    expect(host.querySelectorAll("[data-decision], [data-settled]")[1]!.hasAttribute("data-settled")).toBe(true);
    await press(named(host.querySelector("[data-settled]")!, "Undo"));
    expect(called("undoSetAside")).toHaveLength(1);
    expect(called("closeSettled")).toMatchObject([{ outcome: "undone" }]);
    expect(row(host, "repair")).not.toBeNull();
  });
});

describe("check 5: a phone and a keyboard", () => {
  it("opens on the reply, cancels on Escape, and gives focus back to what opened it", async () => {
    const { host } = await mount(buildMorning(facts()));
    const opener = named(row(host, "spatial"), "Record the reply");
    await press(opener);
    expect((document.activeElement as HTMLInputElement).type).toBe("radio");
    await escape();
    expect(editor(host, "spatial")).toBeNull();
    expect(text(document.activeElement)).toBe("Record the reply");
    await open(host, "spatial");
    await type(note(host, "spatial"), "Words");
    await escape();
    expect(text(document.activeElement)).toBe("Keep editing");
    await escape();
    expect(note(host, "spatial").value).toBe("Words");
    expect(document.activeElement).toBe(note(host, "spatial"));
  });

  it("moves focus to the notice's next step when a save takes away the control that opened it", async () => {
    const { host, again } = await mount(buildMorning(facts()));
    await press(named(row(host, "spatial"), "Record the reply"));
    await choose(host, "spatial", "Team already selected");
    await press(named(editor(host, "spatial")!, "Save"));
    await again(replied("spatial", "selected"));
    expect(text(document.activeElement)).toBe("Correct this reply");
  });

  it("pins the notice's name above the fields and Save below them", async () => {
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    const [top, bottom] = ["top", "bottom"].map((p) => editor(host, "early")!.querySelector(`[data-pinned="${p}"]`)!);
    expect([top!.className, bottom!.className].every((c) => /\bsticky\b/.test(c))).toBe(true);
    expect(text(top)).toContain("New investigators in autoimmunity");
    expect(has(bottom!, /^Save$/)).toBe(true);
  });
});

describe("the page as a whole", () => {
  it.each(["start", "worked", "returned"] as const)("has exactly one primary button: %s", async (day) => {
    const { host } = await mount(buildMorning(facts(day)));
    expect(primaries(host)).toHaveLength(1);
    await open(host, "early");
    expect(primaries(host)).toEqual(["Save"]);
  });

  it("offers no control twice on a notice, also once the page has crossed from the server", async () => {
    const { host } = await mount(JSON.parse(JSON.stringify(buildMorning(facts()))));
    for (const n of Array.from(host.querySelectorAll("[data-n]"))) {
      const all = Array.from(n.querySelectorAll("button, a")).map(text);
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it("says why a notice is back, and what stayed out", async () => {
    const { host } = await mount(buildMorning(facts("returned")));
    expect(Array.from(host.querySelectorAll("[data-return]")).map((r) => r.getAttribute("data-return"))).toEqual(["returned", "not_returned", "not_yet"]);
    expect(text(row(host, "spatial"))).toContain("Nothing here means the program has replied. 2 actions still open.");
  });

  it("does not mark anything as seen: only the entire list may do that", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    await mount(buildMorning(facts()));
    await act(async () => void vi.advanceTimersByTime(60_000));
    expect(called("visit")).toEqual([]);
  });

  it("has an empty morning that points to the entire list", async () => {
    const { host } = await mount(buildMorning(facts("clear")));
    expect(text(host.querySelector("h1"))).toBe("Nothing left for this morning.");
    expect(named(host, "Open the entire list").getAttribute("href")).toBe("/orbit/all");
  });

  it("changes nothing in fixtures mode, says so, and keeps what was typed", async () => {
    world.answers.record = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };
    const { host } = await mount(buildMorning(facts()));
    await open(host, "early");
    await type(note(host, "early"), "Called.");
    await press(named(editor(host, "early")!, "Save"));
    expect(toasts()).toContain("Fixtures mode.");
    expect(note(host, "early").value).toBe("Called.");
  });
});
