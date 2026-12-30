/**
 * @vitest-environment jsdom
 *
 * Today in Orbit: what the server's render says, and what settling a row,
 * Undo, the composer and the comparison do, with the actions stood in for.
 * Every person and notice here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const { world, stand } = vi.hoisted(() => {
  const world = { calls: [] as Array<[string, unknown]>, answers: {} as Record<string, unknown>, refreshed: 0 };
  /** A stand-in for one action: it notes the call and gives the answer set for it. */
  const stand = (name: string) => async (input: unknown) => (world.calls.push([name, input]), world.answers[name] ?? { ok: true });
  return { world, stand };
});

vi.mock("@/app/actions/orbit-today-actions", () => ({
  markTodayVisitAction: stand("visit"),
  shortlistNoticeAction: stand("shortlist"),
  undoShortlistNoticeAction: stand("undoShortlist"),
  setAsideNoticeAction: stand("setAside"),
  undoSetAsideNoticeAction: stand("undoSetAside"),
  setTodayStageAction: stand("stage"),
  undoTodayStageAction: stand("undoStage"),
  comparePeopleAction: stand("compare"),
}));
vi.mock("@/app/actions/orbit-settled-actions", () => ({ recordSettledAction: stand("recordSettled"), closeSettledAction: stand("closeSettled") }));
vi.mock("@/app/actions/orbit-campus-actions", () => ({ recordCampusAction: stand("record"), clearCampusAction: stand("clear"), undoCampusAction: stand("undoCampus") }));
vi.mock("@/app/actions/orbit-write-actions", async () => {
  const { fixtureWriteFacts } = await import("@/lib/orbit/fixtures/write");
  const { buildComposer } = await import("@/lib/orbit/write/model");
  return {
    openComposerAction: async (input: { opportunityId: string; people: string[] }) => (world.calls.push(["open", input]), { ok: true, composer: buildComposer(fixtureWriteFacts(input.opportunityId, input.people)!) }),
    sendMessageAction: stand("send"),
    sendFollowUpAction: stand("reply"),
    recordAnswerAction: stand("answer"),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { TodayScreen } from "@/components/orbit/today/today-screen";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureStripDates, fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildToday, type TodayFacts, type TodayPage } from "@/lib/orbit/today";
import { TODAY_GROUPS, type TodayGroup } from "@/lib/orbit/today-words";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const facts = (over: Partial<TodayFacts> = {}): TodayFacts => ({ ...fixtureTodayFacts({ community: null, includeLeads: false }), ...over });
const pageOf = (over: Partial<TodayFacts> = {}): TodayPage => buildToday(facts(over));
const without = (page: TodayPage, ...ids: string[]): TodayPage => ({ ...page, rows: page.rows.filter((r) => !ids.includes(r.id)) });

const screen = (page: TodayPage, showSettled = false, open?: TodayGroup) => (
  <OrbitSurfaceProvider fontVariables="font-a">
    <OrbitToastProvider>
      <TodayScreen page={page} strip={{ today: FIXTURE_TODAY }} community={null} showSettled={showSettled} open={open} />
    </OrbitToastProvider>
  </OrbitSurfaceProvider>
);
/** The page as the server renders it. The screen shows one group at a time, so with no group named this is every group's render, in order. */
const html = (page: TodayPage, open?: TodayGroup): string => (open ? renderToString(screen(page, false, open)).replace(/<!-- -->/g, "") : TODAY_GROUPS.map((g) => html(page, g)).join(""));
const words = (markup: string) => markup.replace(/<a [^>]*data-title[^>]*>(.*?)<\/a>/g, "$1").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");

async function mount(page: TodayPage, showSettled = false, open?: TodayGroup) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(screen(page, showSettled, open)));
  /** The server answering again with the page as it now stands. */
  const again = (next: TodayPage) => act(async () => root.render(screen(next, showSettled, open)));
  return { host, again };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLButtonElement>("button, a, summary")).find((el) => (typeof name === "string" ? text(el) === name : name.test(text(el))));
const click = (el: HTMLElement | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const rows = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("main ol > li, ol[class] > li")).filter((li) => li.parentElement?.tagName === "OL" && !li.closest("details"));
const rowOf = (host: ParentNode, headline: RegExp) => rows(host).find((li) => headline.test(text(li.querySelector("h2"))))!;
const settledLines = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("[data-settled]"));
const toasts = () => Array.from(document.body.querySelectorAll('[role="status"]:not([data-settled]), [role="alert"]')).map((t) => t.textContent ?? "");
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const called = (name: string) => world.calls.filter(([n]) => n === name).map(([, input]) => input);
const headline = (host: ParentNode) => text(host.querySelector("h1"));
const chip = (host: ParentNode, word: string) => named(host.querySelector('[role="group"][aria-label="Show"]')!, new RegExp(`^${word} ?\\d+$`))!;

beforeEach(() => {
  world.calls = [];
  world.answers = {};
  world.refreshed = 0;
});

describe("the page as the server renders it", () => {
  it("says how much needs the person, and who and what", () => {
    const page = words(html(pageOf()));
    expect(page).toContain("Monday, December 21 · All communities");
    expect(page).toContain("Eight things need you today.");
    expect(page).toContain("Three people are waiting on you. Two dates need attention.");
  });

  it("lists the rows in order: waiting on you, dates, no answer yet, new, missing facts", () => {
    const markup = html(pageOf());
    const order = Array.from(markup.matchAll(/data-row="(\w+)"/g)).map((m) => m[1]);
    expect(order).toEqual(["write", "reply", "reply", "whom", "campus", "quiet", "new", "fact"]);
  });

  it("gives each row a figure, a headline, the facts line, a link to its notice and why it is here", () => {
    const page = words(html(pageOf()));
    expect(page).toContain("2 Days waiting Reply · Interested Sana Ellis is interested in New investigators in autoimmunity.");
    expect(page).toContain("NIH · NIAID · R21 Up to $275,000 Sponsor date Feb 9 · 50 days · 31 working Close fit");
    // The link into Prospera's own page for the notice is "Details": "View notice" read as the funder's page.
    expect(page).toContain("Details of New investigators in autoimmunity");
    expect(page).not.toContain("View notice");
    expect(page).toContain("Here because Sana answered and is waiting on you.");
    expect(page).toContain("Here because the team waits 10 days for an answer, and 11 have passed.");
    expect(page).toContain("Here because this kind of application usually takes 5 working days, and 4 remain.");
    const markup = html(pageOf());
    for (const key of ["memory", "early", "spatial", "repair", "cohort", "therapy"]) expect(markup).toContain(`href="/orbit/opportunities/${id(key)}"`);
  });

  it("shows a recorded note as a note, never as something the person said", () => {
    const markup = html(pageOf());
    expect(words(markup)).toContain("Yes, this is close to what the lab is doing. Can we talk in January? Recorded with Sana’s answer · Dec 19");
    expect(markup).not.toMatch(/“Yes, this is close|<blockquote[^>]*>[^<]*Yes, this is close/);
    expect(words(markup)).not.toMatch(/suggested reply/i);
  });

  it("never shows a score, and names tiers in Orbit's words", () => {
    const page = words(html(pageOf()));
    expect(page).not.toMatch(/\d\s?%|\bscore\b|probab|\bStrong\b|\bModerate\b|Exploratory/);
    expect(page).toContain("Close fit");
    expect(page).toContain("Worth checking");
  });

  it("has one main action in a row, and no control that sends from the list", () => {
    const markup = html(pageOf());
    const perRow = markup.split(/data-row="/).slice(1).map((part) => (part.match(/bg-orbit-act /g) ?? []).length);
    expect(Math.max(...perRow)).toBe(1);
    expect(words(markup)).not.toMatch(/\bSend\b/);
    expect(words(markup)).toContain("Fit never comes first.");
    expect(words(markup)).toContain("Prospera does not read anyone’s mailbox");
  });

  it("lists what is waiting on someone else, with how long", () => {
    const page = words(html(pageOf()));
    expect(page).toContain("In motion, not your move 2");
    expect(page).toContain("Maya Chen Immune tolerance in type 1 diabetes. Asked. Waiting on Maya, 4 days");
  });

  it("draws the approach as a picture hidden from a screen reader, with every date in a list", () => {
    const markup = html(pageOf());
    expect(markup).toContain("The approach · Next ten weeks");
    // The page opens on the line, drawn once for each range of screen widths.
    expect(markup).toMatch(/<div aria-hidden="true"><div data-strip="line" class="hidden min-\[901px\]:max-\[1099px\]:block">/);
    // The dates past the ten weeks are counted by stretch, and not as one line that names only the last of them.
    expect(words(markup)).toContain("After Mar 1 4 dates Mar 2–31 3 April 1");
    expect(words(markup)).toContain("All 9 dates, in a list");
    expect(words(markup)).toContain("Dec 29 · Internal deadline Islet repair after autoimmune injury 3 in range · nobody asked in 8 days");
    // The picture's controls are skipped by the keyboard: the list is the way in.
    const controls = markup.match(/<button [^>]*data-(column|label|parent-day|parent-label|later|stretch-words)=[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(10);
    for (const control of controls) expect(control).toContain('tabindex="-1"');
  });

  it("lists a day's notices under the line when the day is clicked, and puts them away again", async () => {
    // Two dates on one day stand as one stack of two.
    const base = fixtureStripDates(2, FIXTURE_TODAY);
    const dates = [base[0]!, { ...base[1]!, day: base[0]!.day, date: base[0]!.date, kind: "sponsor" as const, title: "A second notice that day" }];
    const { host } = await mount({ ...pageOf(), dates });
    const day = host.querySelector<HTMLButtonElement>(`[data-strip] button[data-column="${base[0]!.date}"]`)!;
    expect(text(day)).toBe("2");
    expect(host.querySelector("[data-day]")).toBeNull();
    await click(day);
    const list = host.querySelector<HTMLElement>("[data-day]")!;
    expect(list.dataset.day).toBe(base[0]!.date);
    expect(Array.from(list.querySelectorAll('[data-part="dates"] > li a')).map(text)).toEqual([base[0]!.title, "A second notice that day"]);
    expect(day.getAttribute("aria-pressed")).toBe("true");
    await click(named(list, "Close"));
    expect(host.querySelector("[data-day]")).toBeNull();
    // Clicking the day twice does the same.
    await click(day);
    await click(day);
    expect(host.querySelector("[data-day]")).toBeNull();
  });

  it("says so when there are no dates, and stacks every date on its day when there are many", () => {
    const none = words(html({ ...pageOf(), dates: [] }));
    expect(none).toContain("No dates on file for a notice with someone in range.");
    expect(none).not.toContain("in a list");
    const dates = fixtureStripDates(25, FIXTURE_TODAY);
    const markup = html({ ...pageOf(), dates }, "you");
    expect(words(markup)).toContain("All 25 dates, in a list");
    // No date is left without a mark: each of the three layouts has one for every date on the line.
    const onLine = dates.filter((d) => d.day <= 70).length;
    expect((markup.match(/data-(brick|diamond)=/g) ?? []).length).toBe(onLine * 3);
    expect(words(html({ ...pageOf(), dates: fixtureStripDates(1, FIXTURE_TODAY) }))).toContain("The one date, in a list");
  });

  it("says an empty day is empty", () => {
    const page = words(html({ ...pageOf(), rows: [], motion: [], counts: { you: 0, dates: 0, quiet: 0, new: 0, facts: 0 } }));
    expect(page).toContain("Nothing needs you right now.");
    expect(page).toContain("Nothing is in motion either.");
    expect(page).toContain("Nobody is waiting on you, no date you control is close, and nothing new has arrived since your last visit.");
    expect(page).toContain("Nothing is waiting on someone else.");
  });

  it("says what could not be read", () => {
    expect(words(html(pageOf({ matching: "not_set_up", pairs: [] })))).toContain("Matching is not set up for this team");
    expect(words(html(pageOf({ board: false, matches: [] })))).toContain("The Outreach records could not be read just now");
  });
});

describe("the groups", () => {
  it("counts each group, opens on Waiting on you, and shows one group at a time", async () => {
    const { host } = await mount(pageOf());
    const group = host.querySelector('[role="group"][aria-label="Show"]')!;
    // There is no "Everything": the page opens on the people waiting.
    expect(Array.from(group.querySelectorAll("button")).map(text)).toEqual(["Waiting on you 3", "Dates 2", "No answer yet 1", "New 1", "Missing facts 1", "Settled 0"]);
    expect(chip(host, "Waiting on you").getAttribute("aria-pressed")).toBe("true");
    expect(rows(host).map((r) => r.dataset.row)).toEqual(["write", "reply", "reply"]);
    await click(chip(host, "Dates"));
    expect(chip(host, "Dates").getAttribute("aria-pressed")).toBe("true");
    expect(rows(host).map((r) => r.dataset.row)).toEqual(["whom", "campus"]);
  });

  it("opens on the first group that holds anything when nobody is waiting", async () => {
    const page = pageOf();
    const quiet = without(page, ...page.rows.filter((r) => r.group === "you").map((r) => r.id));
    const { host } = await mount({ ...quiet, counts: { ...quiet.counts, you: 0 } });
    expect(chip(host, "Dates").getAttribute("aria-pressed")).toBe("true");
    expect(rows(host).map((r) => r.dataset.row)).toEqual(["whom", "campus"]);
  });

  it("shows ten rows of a group, and ten more each time it is asked", async () => {
    const page = pageOf();
    const one = page.rows.find((r) => r.group === "quiet")!;
    const many = Array.from({ length: 23 }, (_, i) => ({ ...one, id: `${one.id}:${i}` }));
    const { host } = await mount({ ...page, rows: many, counts: { ...page.counts, quiet: 23 } }, false, "quiet");
    expect(rows(host)).toHaveLength(10);
    expect(text(named(host, /^Show 10 more/))).toBe("Show 10 more13 left");
    await click(named(host, /^Show 10 more/));
    expect(rows(host)).toHaveLength(20);
    await click(named(host, /^Show 3 more/));
    expect(rows(host)).toHaveLength(23);
    expect(named(host, /^Show \d+ more/)).toBeUndefined();
    // Another group starts again at ten.
    await click(chip(host, "Waiting on you"));
    await click(chip(host, "No answer yet"));
    expect(rows(host)).toHaveLength(10);
  });

  it("says so when a group has nothing in it", async () => {
    const page = pageOf();
    const { host } = await mount(without(page, ...page.rows.filter((r) => r.group === "quiet").map((r) => r.id)));
    await click(chip(host, "No answer yet"));
    expect(text(host)).toContain("Nothing under No answer yet right now.");
  });
});

describe("settling a row", () => {
  const stageAnswer = { ok: true, previous: { stage: null, itemStage: "contacting" }, stamp: "2026-12-21T18:00:00.000Z" };

  it("turns the row into one line in the same place, with Undo, and recounts", async () => {
    world.answers.stage = stageAnswer;
    const page = pageOf();
    const { host, again } = await mount(page);
    const sana = rowOf(host, /^Sana Ellis is interested/);
    const place = rows(host).indexOf(sana);
    await click(named(sana, "Mark developing"));
    expect(called("stage")).toHaveLength(1);
    expect(called("stage")[0]).toMatchObject({ opportunityId: id("early"), stage: "pursuing" });
    expect(world.refreshed).toBe(1);

    // The server answers without the row. It stays where it was, as one line.
    const settledId = page.rows.find((r) => /^Sana Ellis/.test(r.headline))!.id;
    await again(without(page, settledId));
    const after = rows(host);
    expect(after).toHaveLength(3);
    expect(text(after[place])).toBe("✓ SettledMarked Sana Ellis as developing.Undo");
    expect(after.filter((r) => r.dataset.row).map((r) => r.dataset.row)).toEqual(["write", "reply"]);
    expect(headline(host)).toBe("Seven things need you today.");
    expect(text(chip(host, "Waiting on you"))).toBe("Waiting on you 2");
    // The line says it. No toast repeats it.
    expect(toasts()).toEqual([]);
  });

  it("undoes that change only, with the stamp the change carried", async () => {
    world.answers.stage = stageAnswer;
    const page = pageOf();
    const { host, again } = await mount(page);
    const settledId = page.rows.find((r) => /^Sana Ellis/.test(r.headline))!.id;
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Mark developing"));
    await again(without(page, settledId));
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(called("undoStage")).toEqual([{ recipientId: settledId.replace("reply:", ""), opportunityId: id("early"), stage: "pursuing", stamp: stageAnswer.stamp, previous: stageAnswer.previous }]);
    expect(settledLines(host)).toHaveLength(0);
    expect(toasts().join(" ")).toContain("Undone. It is back on your list.");
    // The server lists it again, and it is in its old place.
    await again(page);
    expect(rows(host).map((r) => r.dataset.row)).toEqual(["write", "reply", "reply"]);
    expect(headline(host)).toBe("Eight things need you today.");
  });

  it("keeps the line and drops Undo when the server refuses because the record has moved on", async () => {
    world.answers.stage = stageAnswer;
    world.answers.undoStage = { ok: false, error: "Someone has changed this since. Nothing was undone." };
    const { host } = await mount(pageOf());
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Mark developing"));
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(toasts().join(" ")).toContain("Someone has changed this since. Nothing was undone.");
    expect(settledLines(host)).toHaveLength(1);
    expect(named(settledLines(host)[0]!, "Undo")).toBeUndefined();
    expect(text(settledLines(host)[0])).toContain("Marked Sana Ellis as developing.");
  });

  it("settles nothing when the write is refused", async () => {
    world.answers.stage = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };
    const { host } = await mount(pageOf());
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Mark developing"));
    expect(settledLines(host)).toHaveLength(0);
    expect(rows(host)).toHaveLength(3);
    expect(toasts().join(" ")).toContain("Fixtures mode. Nothing was saved or sent.");
    expect(world.refreshed).toBe(0);
  });

  it("lets a message with no answer go, as a closed match in Outreach", async () => {
    world.answers.stage = { ok: true, previous: { stage: null, itemStage: "contacting" }, stamp: "2026-12-21T18:00:00.000Z" };
    const { host } = await mount(pageOf(), false, "quiet");
    await click(named(rowOf(host, /^Omar Bell has not answered/), "Let it go"));
    expect(called("stage")[0]).toMatchObject({ opportunityId: id("cohort"), stage: "closed" });
    expect(text(settledLines(host)[0])).toContain("Let it go with Omar Bell.");
  });

  it("offers no Undo when the write gave nothing to undo with", async () => {
    world.answers.stage = { ok: true, previous: null, stamp: null };
    const { host } = await mount(pageOf());
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Mark developing"));
    expect(settledLines(host)).toHaveLength(1);
    expect(named(settledLines(host)[0]!, "Undo")).toBeUndefined();
  });
});

describe("new notices", () => {
  const ines = person("ines").id;

  it("shortlists from the row, says nothing was sent, and undoes with the stamps", async () => {
    world.answers.shortlist = { ok: true, done: [{ investigatorId: ines, decidedAt: "2026-12-21T18:00:00.000Z" }], failed: 0 };
    world.answers.undoShortlist = { ok: true, undone: 1, changed: 0 };
    const { host } = await mount(pageOf(), false, "new");
    const row = rowOf(host, /^One new opportunity/);
    await click(named(row, "Shortlist Inés"));
    expect(called("shortlist")).toEqual([{ opportunityId: id("therapy"), people: [ines] }]);
    expect(text(settledLines(host)[0])).toBe("✓ SettledShortlisted Inés Duarte for Cell therapy for refractory autoimmunity. Nothing has been sent.Undo");
    // The row stays, with its one notice as a line, and no longer counts.
    expect(rowOf(host, /^One new opportunity/)).toBeDefined();
    expect(text(chip(host, "New"))).toBe("New 0");
    expect(headline(host)).toBe("Seven things need you today.");
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(called("undoShortlist")).toEqual([{ opportunityId: id("therapy"), people: [{ investigatorId: ines, decidedAt: "2026-12-21T18:00:00.000Z" }] }]);
    expect(settledLines(host)).toHaveLength(0);
  });

  it("sets a notice aside for the team, and undoes only what it cleared", async () => {
    world.answers.setAside = { ok: true, cleared: [ines] };
    world.answers.undoSetAside = { ok: true, undone: 1, changed: 0 };
    const { host } = await mount(pageOf(), false, "new");
    await click(named(rowOf(host, /^One new opportunity/), "Not for us"));
    expect(called("setAside")).toEqual([{ opportunityId: id("therapy"), people: [ines] }]);
    expect(text(settledLines(host)[0])).toContain("Set aside Cell therapy for refractory autoimmunity for the team.");
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(called("undoSetAside")).toEqual([{ opportunityId: id("therapy"), people: [ines] }]);
  });

  it("says how many were left alone when part of an Undo was refused", async () => {
    world.answers.setAside = { ok: true, cleared: [ines, person("omar").id] };
    world.answers.undoSetAside = { ok: true, undone: 1, changed: 1 };
    const { host } = await mount(pageOf(), false, "new");
    await click(named(rowOf(host, /^One new opportunity/), "Not for us"));
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(toasts().join(" ")).toContain("Undone for 1 person. One had been changed since and stayed as it was.");
  });
});

describe("whom to ask", () => {
  const people = [
    { id: person("maya").id, name: "Maya Chen", firstName: "Maya", role: "Associate Professor of Immunology", tier: "worth_checking", tierNote: null, why: "Her work on stress signals in beta cells suggests a mechanism.", check: ["The record shows the methods, and less work on repair itself."], lastFunded: "2026", stateWord: "New", canAsk: true, photo: "https://profiles.example/maya" },
    { id: person("eli").id, name: "Eli Navarro", firstName: "Eli", role: null, tier: "worth_checking", tierNote: null, why: "His perturbation experiments test how damaged islets recover.", check: [], lastFunded: "None on record", stateWord: "Asked", canAsk: false, photo: null },
  ];

  it("shows the people side by side in the row, each with the reason and what to check", async () => {
    world.answers.compare = { ok: true, people };
    const { host } = await mount(pageOf(), false, "dates");
    const row = rowOf(host, /^Decide whom to ask/);
    // No photos stand beside the button (owner, 2026-12-24). The people are pictured in the panel it opens.
    expect(row.querySelector("[data-faces]")).toBeNull();
    expect(row.querySelector("[data-avatar]")).toBeNull();
    await click(named(row, "Compare the three"));
    expect(called("compare")).toEqual([{ opportunityId: id("repair"), community: null }]);
    const panel = row.querySelector('[role="region"]')!;
    expect(panel.getAttribute("aria-label")).toBe("People in range for Islet repair after autoimmune injury");
    expect(text(panel)).toContain("Maya ChenAssociate Professor of Immunology");
    // Each person in the panel has their round picture: the photo where there is one, the ring where there is not.
    expect(Array.from(panel.querySelectorAll("[data-avatar]"), (a) => a.getAttribute("data-avatar"))).toEqual(["photo", "ring"]);
    expect(text(panel)).toContain("Her work on stress signals in beta cells suggests a mechanism.");
    expect(text(panel)).toContain("To check. The record shows the methods, and less work on repair itself.");
    expect(text(panel)).toContain("Last funded: None on record · Asked");
    expect(panel.querySelector(`a[href="/orbit/opportunities/${id("repair")}?evidence=${person("maya").id}"]`)).not.toBeNull();
    expect(text(panel)).not.toMatch(/\d\s?%|score/i);
    // Only someone nobody has written to can be asked from here.
    expect(named(panel, "Ask Maya")).toBeDefined();
    expect(named(panel, "Ask Eli")).toBeUndefined();
    expect(named(row, "Compare the three")!.getAttribute("aria-expanded")).toBe("true");
    await click(named(row, "Compare the three"));
    expect(row.querySelector('[role="region"]')).toBeNull();
  });

  it("says so when the people cannot be read", async () => {
    world.answers.compare = { ok: false, error: "The people could not be read. Try again." };
    const { host } = await mount(pageOf(), false, "dates");
    const row = rowOf(host, /^Decide whom to ask/);
    await click(named(row, "Compare the three"));
    expect(text(row.querySelector('[role="alert"]'))).toBe("The people could not be read. Try again.");
  });

  it("asking opens the message to read, and sends nothing by itself", async () => {
    world.answers.compare = { ok: true, people };
    const { host } = await mount(pageOf(), false, "dates");
    const row = rowOf(host, /^Decide whom to ask/);
    await click(named(row, "Compare the three"));
    await click(named(row, "Ask Maya"));
    expect(called("open")).toEqual([{ opportunityId: id("repair"), people: [person("maya").id] }]);
    expect(dialog()).not.toBeNull();
    expect(called("send")).toEqual([]);
  });

  it("sets the notice aside for the team from Not pursuing", async () => {
    world.answers.setAside = { ok: true, cleared: [person("maya").id, person("eli").id, person("theo").id] };
    const { host } = await mount(pageOf(), false, "dates");
    await click(named(rowOf(host, /^Decide whom to ask/), "Not pursuing"));
    expect(called("setAside")).toHaveLength(1);
    expect(text(settledLines(host)[0])).toContain("Set aside Islet repair after autoimmune injury for the team.");
  });
});

describe("writing from a row", () => {
  it("opens the composer, and settles the row only once a message has gone from there", async () => {
    world.answers.send = { ok: true, sent: 1, failed: [] };
    const { host } = await mount(pageOf());
    await click(named(rowOf(host, /^Maya Chen is shortlisted/), "Write to Maya"));
    expect(called("open")).toEqual([{ opportunityId: id("memory"), people: [person("maya").id] }]);
    expect(settledLines(host)).toHaveLength(0);
    const panel = dialog()!;
    await click(named(panel, "Send to Maya"));
    expect(called("send")).toEqual([]);
    await click(named(panel, "Send now"));
    expect(called("send")).toHaveLength(1);
    expect(text(settledLines(host)[0])).toBe("✓ SettledMessage sent to Maya. Now waiting on them.");
    expect(named(settledLines(host)[0]!, "Undo")).toBeUndefined();
  });

  it("leaves a reply's row where it is, since the answer still stands", async () => {
    world.answers.reply = { ok: true, sent: 1, failed: [] };
    const { host } = await mount(pageOf());
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Reply"));
    expect(called("open")).toEqual([{ opportunityId: id("early"), people: [person("sana").id] }]);
    expect(dialog()).not.toBeNull();
    expect(settledLines(host)).toHaveLength(0);
  });
});

describe("asking about campus", () => {
  it("has the campus controls in the row, and settles it when the record changes", async () => {
    world.answers.record = { ok: true, previous: null, stamp: "2026-12-21T18:00:00.000Z" };
    world.answers.undoCampus = { ok: true };
    const { host } = await mount(pageOf(), false, "dates");
    const row = rowOf(host, /^Is campus running a selection/);
    expect(text(row)).toContain("“Each institution may submit one concept note.”");
    expect(text(row)).toContain("It has not been confirmed with campus.");
    expect(named(row, "Ask the program")).toBeDefined();
    expect(named(row, /^Record what they said/)).toBeDefined();
    await click(named(row, "Not limited"));
    expect(called("record")).toEqual([{ opportunityId: id("spatial"), state: "not_limited", reportedDue: null, note: null }]);
    expect(text(settledLines(host)[0])).toBe("✓ SettledMarked as not a limited submission.Undo");
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(called("undoCampus")).toEqual([{ opportunityId: id("spatial"), stamp: "2026-12-21T18:00:00.000Z", previous: null }]);
    expect(settledLines(host)).toHaveLength(0);
  });
});

describe("the visit, and the fixtures look at a settled line", () => {
  it("stamps the visit a moment after the page is read, not at once", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    await mount(pageOf());
    expect(called("visit")).toHaveLength(0);
    await act(async () => void vi.advanceTimersByTime(4000));
    expect(called("visit")).toHaveLength(1);
  });

  it("shows settled lines without writing anything when asked to in fixtures mode", async () => {
    const { host } = await mount(pageOf(), true);
    // One group shows at a time, so the sample is counted across them.
    let seen = 0;
    for (const g of ["New", "Waiting on you"]) {
      await click(chip(host, g));
      seen += settledLines(host).length;
    }
    expect(seen).toBeGreaterThanOrEqual(2);
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(toasts().join(" ")).toContain("Fixtures mode. Nothing was saved or sent.");
    expect(world.calls.filter(([n]) => n !== "visit")).toEqual([]);
  });
});

describe("the Dates tab: open, forecasted, and parent announcements", () => {
  const extras = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }));

  it("puts open notices and forecasts under their own headings, each row saying which it is", () => {
    const markup = html(extras, "dates");
    expect(markup.indexOf('data-part="open"')).toBeGreaterThan(-1);
    expect(markup.indexOf('data-part="forecast"')).toBeGreaterThan(markup.indexOf('data-part="open"'));
    expect(words(markup)).toContain("Open 2 The sponsor is taking applications.");
    expect(words(markup)).toContain("Forecasted 1 Announced, not open yet.");
    expect(markup.match(/data-status="open"/g)).toHaveLength(2);
    expect(markup.match(/data-status="forecast"/g)).toHaveLength(1);
  });

  it("has no headings on the other tabs, and no chip", () => {
    const markup = html(extras, "you");
    expect(markup).toContain('data-part="all"');
    expect(markup).not.toMatch(/data-part="(open|forecast|parents)"|data-status=/);
  });

  it("lists the parent announcements under Dates, with nothing to send from them", async () => {
    const { host } = await mount(extras, false, "dates");
    const part = host.querySelector<HTMLElement>('[data-part="parents"]')!;
    expect(text(part.querySelector("h2"))).toBe("NIH parent announcements 7");
    expect(text(part)).toContain("Prospera recommends nobody for a parent announcement");
    expect(Array.from(part.querySelectorAll("li")).map((li) => text(li).slice(0, 22))).toEqual(["Feb 5 · Parent R01NIH ", "Feb 5 · Parent R01NIH ", "Feb 12 · Parent P01NIH", "Feb 16 · Parent R21NIH", "Feb 16 · Parent R03NIH", "Apr 8 · Parent R43NIH ", "Standard NIH due dates"]);
    expect(part.querySelectorAll("button")).toHaveLength(0);
    expect(part.querySelectorAll("a")).toHaveLength(7);
    // They are not counted in what needs anyone.
    expect(headline(host)).toBe("Nine things need you today.");
  });

  it("lists the parent announcements before the rows under Dates, as the approach does for a day", async () => {
    const { host } = await mount(extras, false, "dates");
    const parts = Array.from(host.querySelectorAll<HTMLElement>("[data-part]")).map((part) => part.dataset.part);
    expect(parts.filter((part) => part === "parents" || part === "open" || part === "forecast")).toEqual(["parents", "open", "forecast"]);
    // And before the line that says nothing is under Dates, on a day with no row there.
    const quiet = await mount({ ...extras, rows: extras.rows.filter((r) => r.group !== "dates") }, false, "dates");
    const part = quiet.host.querySelector<HTMLElement>('[data-part="parents"]')!;
    const none = Array.from(quiet.host.querySelectorAll("p")).find((el) => text(el) === "Nothing under Dates right now.")!;
    expect(part.compareDocumentPosition(none) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("marks each day a parent announcement is due in a lane under the line, and opens that day's list from the mark", async () => {
    const { host } = await mount(extras, false, "you");
    const line = host.querySelector<HTMLElement>("[data-strip]")!;
    expect(Array.from(line.querySelectorAll<HTMLElement>("[data-parent-day]")).map((b) => b.dataset.parentDay)).toEqual(["2027-02-05", "2027-02-12", "2027-02-16"]);
    expect(host.querySelector('[data-legend="parent"]')).not.toBeNull();
    // Each is a gold square with a label: the award types due that day, the day, and how many.
    expect(Array.from(line.querySelectorAll<HTMLElement>("[data-parent-label]")).map(text)).toEqual(["R01Feb 5 · 2 parents", "P01Feb 12 · 1 parent", "R21 · R03Feb 16 · 2 parents"]);
    expect(Array.from(line.querySelectorAll<HTMLElement>("[data-parent-day] > span")).every((m) => m.className.includes("bg-orbit-gold"))).toBe(true);
    // The label opens the day's list as the square does.
    await click(line.querySelector<HTMLElement>('[data-parent-label="2027-02-12"]')!);
    expect(text(host.querySelector<HTMLElement>('[data-day="2027-02-12"]'))).toContain("1 NIH parent announcement");
    await click(line.querySelector<HTMLElement>('[data-parent-day="2027-02-05"]')!);
    const day = host.querySelector<HTMLElement>('[data-day="2027-02-05"]')!;
    expect(text(day)).toContain("2 NIH parent announcements");
    expect(day.querySelectorAll("[data-parents] li")).toHaveLength(2);
    // Nobody is recommended for one, so the list offers nothing to send.
    expect(text(day)).toContain("Prospera recommends nobody for a parent announcement");
    expect(Array.from(day.querySelectorAll("button")).map(text)).toEqual(["Close"]);
    await click(named(day, "Close"));
    expect(host.querySelector("[data-day]")).toBeNull();
  });

  it("lists a day's parent announcements before the dates that fall on it", async () => {
    // The tolerance R01 is due Feb 16, the day two parent announcements are.
    const { host } = await mount(extras, false, "you");
    await click(host.querySelector<HTMLElement>('[data-strip] [data-parent-day="2027-02-16"]')!);
    const day = host.querySelector<HTMLElement>('[data-day="2027-02-16"]')!;
    const said = text(day);
    expect(said).toContain("2 NIH parent announcements");
    expect(said).toContain("Matched notices 1");
    expect(said).toContain("Immune tolerance in type 1 diabetes");
    expect(said.indexOf("2 NIH parent announcements")).toBeLessThan(said.indexOf("Matched notices 1"));
    const parts = Array.from(day.querySelectorAll<HTMLElement>("[data-part]")).map((p) => p.dataset.part);
    expect(parts).toEqual(["parents", "dates"]);
  });

  it("raises a card for a parent date, with the announcements due that day listed first", async () => {
    const { host } = await mount(extras, false, "you");
    const hover = (el: HTMLElement) => act(async () => void el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    expect(host.querySelector("[data-card]")).toBeNull();
    await hover(host.querySelector<HTMLElement>('[data-strip] [data-parent-day="2027-02-16"]')!);
    const card = host.querySelector<HTMLElement>('[data-card="2027-02-16"]')!;
    const said = text(card);
    expect(said).toContain("Tue, Feb 16");
    expect(said).toContain("NIH Exploratory/Developmental Research Grant Program (Parent R21 Clinical Trial Not Allowed)");
    expect(said).toContain("NIH Small Research Grant Program (Parent R03 Clinical Trial Not Allowed)");
    expect(said.indexOf("2 NIH parent announcements")).toBeLessThan(said.indexOf("1 matched notice"));
    expect(said).toContain("Immune tolerance in type 1 diabetes");
  });

  it("draws a sponsor date that is too near apart, and says what the mark means", () => {
    const markup = html(extras, "you");
    expect(markup).toContain('data-legend="tight"');
    expect(words(markup)).toContain("Inside 30 days, nobody asked 1");
    expect(words(markup)).toContain("Jan 11 · Nobody asked");
    expect(markup).toContain('data-brick="tight"');
    // Without such a date the legend does not mention it.
    expect(html(pageOf(), "you")).not.toContain('data-legend="tight"');
  });
});

describe("the Settled tab", () => {
  const stored = (over: Partial<TodayPage["settled"][number]> = {}): TodayPage["settled"][number] => ({
    id: "00000000-0000-4000-8000-000000000901",
    rowId: "new",
    text: "Shortlisted Maya Chen for Tissue-resident T cell memory. Nothing has been sent.",
    when: "Dec 18",
    notice: { title: "Tissue-resident T cell memory", href: `/orbit/opportunities/${id("memory")}` },
    undo: { do: "shortlist", opportunityId: id("memory"), people: [{ investigatorId: person("maya").id, decidedAt: "2026-12-18T17:20:00Z" }] },
    ...over,
  });
  const lines = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLElement>("[data-history]"));
  const stageAnswer = { ok: true, previous: { stage: null, itemStage: "contacting" }, stamp: "2026-12-21T18:00:00.000Z" };

  it("keeps the line a row settled into, with what Undo needs, and lists it at once", async () => {
    world.answers.stage = stageAnswer;
    world.answers.recordSettled = { ok: true, id: "00000000-0000-4000-8000-000000000955" };
    const { host } = await mount(pageOf());
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Mark developing"));
    expect(called("recordSettled")).toEqual([
      { rowId: expect.stringMatching(/^reply:/), opportunityId: id("early"), title: "New investigators in autoimmunity", text: "Marked Sana Ellis as developing.", undo: { do: "stage", recipientId: expect.any(String), opportunityId: id("early"), stage: "pursuing", stamp: stageAnswer.stamp, previous: stageAnswer.previous } },
    ]);
    expect(text(chip(host, "Settled"))).toBe("Settled 1");
    await click(chip(host, "Settled"));
    expect(lines(host).map(text)).toEqual(["Just nowMarked Sana Ellis as developing. Details of New investigators in autoimmunityUndo"]);
    // It is not something that needs anyone.
    expect(headline(host)).toBe("Seven things need you today.");
  });

  it("lists what was settled on earlier visits, newest first, and says where there is no way back", async () => {
    const page = { ...pageOf(), settled: [stored(), stored({ id: "00000000-0000-4000-8000-000000000902", rowId: "write:x", text: "Message sent to Maya. Now waiting on them.", when: "Dec 17", undo: null })] };
    const { host } = await mount(page, false, "you");
    expect(text(chip(host, "Settled"))).toBe("Settled 2");
    await click(chip(host, "Settled"));
    expect(text(host.querySelector('[data-part="settled"] p'))).toContain("What you settled in the last 30 days");
    expect(lines(host).map(text)).toEqual(["Dec 18Shortlisted Maya Chen for Tissue-resident T cell memory. Nothing has been sent. Details of Tissue-resident T cell memoryUndo", "Dec 17Message sent to Maya. Now waiting on them. Details of Tissue-resident T cell memoryNo undo"]);
    expect(rows(host).filter((r) => r.dataset.row)).toEqual([]);
  });

  it("undoes a stored line through the change's own Undo, and takes it off the list", async () => {
    world.answers.undoShortlist = { ok: true, undone: 1, changed: 0 };
    const { host } = await mount({ ...pageOf(), settled: [stored()] }, false, "you");
    await click(chip(host, "Settled"));
    await click(named(lines(host)[0]!, "Undo"));
    expect(called("undoShortlist")).toEqual([{ opportunityId: id("memory"), people: [{ investigatorId: person("maya").id, decidedAt: "2026-12-18T17:20:00Z" }] }]);
    expect(called("closeSettled")).toEqual([{ id: "00000000-0000-4000-8000-000000000901", outcome: "undone" }]);
    expect(lines(host)).toEqual([]);
    expect(text(host.querySelector('[data-part="settled"]'))).toContain("Nothing settled in the last 30 days.");
    expect(toasts().join(" ")).toContain("Undone. It is back on your list.");
  });

  it("keeps the line and stops offering Undo when the record has moved on", async () => {
    world.answers.undoShortlist = { ok: false, error: "Someone has changed this since. Nothing was undone." };
    const { host } = await mount({ ...pageOf(), settled: [stored()] }, false, "you");
    await click(chip(host, "Settled"));
    await click(named(lines(host)[0]!, "Undo"));
    expect(called("closeSettled")).toEqual([{ id: "00000000-0000-4000-8000-000000000901", outcome: "refused" }]);
    expect(lines(host).map(text)).toEqual(["Dec 18Shortlisted Maya Chen for Tissue-resident T cell memory. Nothing has been sent. Details of Tissue-resident T cell memoryNo undo"]);
    expect(toasts().join(" ")).toContain("Someone has changed this since.");
  });

  it("marks the stored line undone when Undo is pressed on the line in the list itself", async () => {
    world.answers.stage = stageAnswer;
    world.answers.recordSettled = { ok: true, id: "00000000-0000-4000-8000-000000000955" };
    const page = pageOf();
    const { host, again } = await mount(page);
    await click(named(rowOf(host, /^Sana Ellis is interested/), "Mark developing"));
    await again(without(page, page.rows.find((r) => /^Sana Ellis/.test(r.headline))!.id));
    await click(named(settledLines(host)[0]!, "Undo"));
    expect(called("undoStage")).toHaveLength(1);
    expect(called("closeSettled")).toEqual([{ id: "00000000-0000-4000-8000-000000000955", outcome: "undone" }]);
    expect(text(chip(host, "Settled"))).toBe("Settled 0");
  });

  it("shows ten at a time", async () => {
    const many = Array.from({ length: 13 }, (_, i) => stored({ id: `00000000-0000-4000-8000-0000000009${String(i + 10)}`, when: "Dec 1" }));
    const { host } = await mount({ ...pageOf(), settled: many }, false, "you");
    await click(chip(host, "Settled"));
    expect(lines(host)).toHaveLength(10);
    await click(named(host.querySelector('[data-part="settled"]')!, /^Show 3 more/));
    expect(lines(host)).toHaveLength(13);
  });
});
