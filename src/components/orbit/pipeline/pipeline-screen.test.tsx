/**
 * @vitest-environment jsdom
 *
 * The Pipeline in Orbit: what the server's render says, and what a row's
 * panel and the "Log a conversation" panel do, with the actions stood in
 * for. Every person and notice here is invented.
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

vi.mock("@/app/actions/orbit-pipeline-actions", () => ({
  movePipelineStageAction: stand("move"),
  undoPipelineStageAction: stand("undoMove"),
  setPipelineStepAction: stand("step"),
  undoPipelineStepAction: stand("undoStep"),
}));
vi.mock("@/app/actions/orbit-talk-actions", () => ({ sendMessageAction: async () => ({ ok: true }), settleMessageAction: async () => ({ ok: true }), addTaskAction: async () => ({ ok: true }), tickTaskAction: async () => ({ ok: true }), removeTaskAction: async () => ({ ok: true }) }));
vi.mock("@/app/actions/orbit-people-actions", () => ({ addPersonNoteAction: stand("note"), logPersonCallAction: stand("call") }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void (world.refreshed += 1) }) }));

import type { ReactElement } from "react";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { OUTCOME_STEP, PipelineScreen } from "@/components/orbit/pipeline/pipeline-screen";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixturePipelineFacts } from "@/lib/orbit/fixtures/pipeline";
import { buildPipeline, type EndedFacts, type PipelineFacts, type PipelinePage, type PipelineView } from "@/lib/orbit/pipeline/model";

const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!;

const facts = (view: PipelineView = "stage", later = false, over: Partial<PipelineFacts> = {}): PipelineFacts => ({ ...fixturePipelineFacts({ community: null, view, later }), ...over });
const pageOf = (view: PipelineView = "stage", later = false, over: Partial<PipelineFacts> = {}): PipelinePage => buildPipeline(facts(view, later, over));

const wrap = (child: ReactElement) => (
  <OrbitSurfaceProvider fontVariables="font-a">
    <OrbitToastProvider>{child}</OrbitToastProvider>
  </OrbitSurfaceProvider>
);
const html = (child: ReactElement) => renderToString(wrap(child)).replace(/<!-- -->/g, "");
const words = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(wrap(child)));
  return { host, again: (next: ReactElement) => act(async () => root.render(wrap(next))) };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const named = (root: ParentNode, name: string | RegExp) => Array.from(root.querySelectorAll<HTMLElement>("button, a, summary")).find((el) => (typeof name === "string" ? text(el) === name : name.test(text(el))));
const click = (el: HTMLElement | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const submit = (form: HTMLFormElement) => act(async () => void form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const toasts = () => Array.from(document.body.querySelectorAll('[role="status"]:not(p), [role="alert"]')).map((t) => t.textContent ?? "");
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const called = (name: string) => world.calls.filter(([n]) => n === name).map(([, input]) => input);
const column = (root: ParentNode, stage: string) => root.querySelector<HTMLElement>(`[data-stage="${stage}"]`)!;
const rowOf = (root: ParentNode, name: string, title: string) => Array.from(root.querySelectorAll<HTMLElement>("li > button")).find((b) => text(b).startsWith(`${name}${title}`))!;

beforeEach(() => {
  world.calls = [];
  world.answers = {};
  world.refreshed = 0;
});

describe("by stage, as the server renders it", () => {
  it("draws the five stages in order, each with its count and its people", () => {
    const page = pageOf("stage", true);
    const markup = html(<PipelineScreen page={page} />);
    const said = words(markup);
    expect(said).toContain("Where everything stands.");
    const order = ["Asked", "Answered", "Developing", "Submitted", "Outcome"].map((w) => markup.indexOf(`>${w}</h2>`));
    expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
    for (const c of page.columns) {
      expect(markup).toContain(`data-stage="${c.stage}" data-count="${c.count}"`);
      for (const r of c.rows) expect(said).toContain(`${r.name} ${r.title}`);
    }
    expect(said).toContain(page.tally!);
  });

  it("says a state in words as well as in color, and never shows a score", () => {
    const said = words(html(<PipelineScreen page={pageOf("stage", true)} />));
    for (const word of ["Asked", "Interested", "Question", "Developing", "Submitted", "Funded", "Closed"]) expect(said).toContain(word);
    expect(said).toContain("No answer yet, 11 days");
    expect(said).not.toMatch(/\d\s?%|\bscore\b|probab|\bquiet\b/i);
  });

  it("says an empty stage is empty", () => {
    const said = words(html(<PipelineScreen page={pageOf("stage")} />));
    expect(said.match(/Nobody here/g)?.length).toBe(3);
  });

  it("lists parked matches apart, and says they are not outcomes", () => {
    const markup = html(<PipelineScreen page={pageOf("stage", true)} />);
    // "Set down for now." is on the screen; how it counts is behind the "?".
    expect(words(markup)).toContain("Set down for now.");
    expect(words(markup)).toContain("A parked match is not counted as an outcome.");
    const outcome = markup.slice(markup.indexOf('data-stage="outcome"'), markup.indexOf("<details"));
    expect(outcome).not.toContain("Sana Ellis");
  });

  it("says what could not be read", () => {
    const said = words(html(<PipelineScreen page={pageOf("stage", false, { live: null, ended: null })} />));
    expect(said).toContain("The Outreach records could not be read, so nothing is listed here.");
  });

  it("offers both views as real links, and marks the one that is open", () => {
    const markup = html(<PipelineScreen page={pageOf("stage", false, { community: { label: "ImmunoX", slug: "immunox" } })} />);
    expect(markup).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/orbit\/pipeline\?community=immunox"|<a[^>]*href="\/orbit\/pipeline\?community=immunox"[^>]*aria-current="page"/);
    expect(markup).toContain('href="/orbit/pipeline?view=dates&amp;community=immunox"');
    expect(words(markup)).toContain("Outreach · ImmunoX");
  });

  it("shows the first rows of a long Outcome column, and the rest on request", async () => {
    const many: EndedFacts[] = Array.from({ length: OUTCOME_STEP + 3 }, (_, i) => ({ recipientId: `r-${i}`, opportunityId: notice("early").id, investigatorId: person("theo").id, name: "Theo Shah", title: `Round ${String(i).padStart(2, "0")}`, end: "closed", outcome: null, note: null, changedAt: `2026-11-${String(i + 1).padStart(2, "0")}T17:00:00Z` }));
    const { host } = await mount(<PipelineScreen page={pageOf("stage", false, { ended: many })} />);
    const outcome = column(host, "outcome");
    expect(outcome.dataset.count).toBe(String(OUTCOME_STEP + 3));
    expect(outcome.querySelectorAll("li").length).toBe(OUTCOME_STEP);
    await click(named(outcome, `Show all ${OUTCOME_STEP + 3}`));
    expect(outcome.querySelectorAll("li").length).toBe(OUTCOME_STEP + 3);
  });
});

describe("by date, as the server renders it", () => {
  it("is a table of dates, soonest first, with the office's dates named as the office's", () => {
    const page = pageOf("dates", true);
    const markup = html(<PipelineScreen page={page} />);
    const said = words(markup);
    for (const heading of ["Date", "What", "Who and which opportunity", "When"]) expect(said).toContain(heading);
    expect((markup.match(/<tr role="row" data-kind=/g) ?? []).length).toBe(page.dates!.length);
    for (const d of page.dates!) expect(said).toContain(`${d.who} · ${d.title}`);
    expect(said).toContain("OSR routing");
    expect(said).toContain("Overdue, 3 days ago");
    expect(markup).not.toContain("data-stage=");
  });

  it("says so when there are no dates", () => {
    expect(words(html(<PipelineScreen page={pageOf("dates", false, { live: [] })} />))).toContain("No dates yet. They appear when someone is asked.");
  });
});

describe("a match's panel", () => {
  it("opens from its row with the record, the thread and two ways out", async () => {
    const { host } = await mount(<PipelineScreen page={pageOf("stage")} />);
    expect(dialog()).toBeNull();
    await click(rowOf(host, "Sana Ellis", notice("early").title));
    const panel = dialog()!;
    expect(text(panel.querySelector("h2"))).toBe(`Sana Ellis and ${notice("early").title}`);
    expect(text(panel)).toContain("Waiting on you, 2 days.");
    expect(text(panel)).toContain("What was said");
    expect(named(panel, "Open the match")!.getAttribute("href")).toBe(`/orbit/opportunities/${notice("early").id}?evidence=${person("sana").id}`);
    expect(named(panel, "Sana’s page")!.getAttribute("href")).toBe(`/orbit/people/${person("sana").id}`);
    // One primary button at most.
    expect(Array.from(panel.querySelectorAll("button")).filter((b) => /bg-orbit-act/.test(b.className)).map((b) => text(b))).toEqual(["Mark developing"]);
  });

  it("moves the match through the action, closes, says what happened, and offers Undo", async () => {
    world.answers.move = { ok: true, previous: { stage: null, itemStage: "contacting" }, stamp: "2026-12-21T18:00:00.000Z" };
    const { host } = await mount(<PipelineScreen page={pageOf("stage")} />);
    const row = pageOf("stage").columns[1]!.rows.find((r) => r.name === "Sana Ellis")!;
    await click(rowOf(host, "Sana Ellis", row.title));
    await click(named(dialog()!, "Mark developing"));
    expect(called("move")).toEqual([{ recipientId: row.recipientId, opportunityId: row.opportunityId, stage: "pursuing", outcome: null }]);
    expect(dialog()).toBeNull();
    expect(toasts().join(" ")).toContain(`Sana Ellis is now developing ${row.title}.`);
    expect(world.refreshed).toBe(1);

    await click(named(document.body, "Undo"));
    expect(called("undoMove")).toEqual([{ recipientId: row.recipientId, opportunityId: row.opportunityId, stage: "pursuing", stamp: "2026-12-21T18:00:00.000Z", previous: { stage: null, itemStage: "contacting" } }]);
    expect(toasts().join(" ")).toContain("Undone. It is back where it was.");
  });

  it("says why when the move is refused, and stays open", async () => {
    world.answers.move = { ok: false, error: "Fixtures mode. Nothing was saved or sent." };
    const { host } = await mount(<PipelineScreen page={pageOf("stage")} />);
    await click(rowOf(host, "Sana Ellis", notice("early").title));
    await click(named(dialog()!, "Mark developing"));
    expect(toasts().join(" ")).toContain("Fixtures mode. Nothing was saved or sent.");
    expect(dialog()).not.toBeNull();
  });

  it("records an outcome for a submitted match with the outcome's own word", async () => {
    world.answers.move = { ok: true, previous: { stage: "submitted", itemStage: "submitted" }, stamp: "2026-12-21T18:00:00.000Z" };
    const page = pageOf("stage", true);
    const row = page.columns[3]!.rows[0]!;
    const { host } = await mount(<PipelineScreen page={page} />);
    await click(rowOf(host, row.name, row.title));
    expect(text(dialog()!)).toContain("Record the outcome");
    await click(named(dialog()!, "Not funded"));
    expect(called("move")).toEqual([{ recipientId: row.recipientId, opportunityId: row.opportunityId, stage: "outcome", outcome: "not_funded" }]);
    expect(toasts().join(" ")).toContain(`Recorded for ${row.name}, ${row.title}: not funded.`);
  });

  it("saves a step with its day, and offers to undo it", async () => {
    world.answers.step = { ok: true, previous: { text: "Look again", date: "2026-12-24" } };
    const page = pageOf("stage");
    const row = page.columns[0]!.rows.find((r) => r.name === "Maya Chen")!;
    const { host } = await mount(<PipelineScreen page={page} />);
    await click(rowOf(host, "Maya Chen", row.title));
    const form = dialog()!.querySelector("form")!;
    const [words_, day] = Array.from(form.querySelectorAll("input"));
    expect([words_!.value, day!.value]).toEqual(["Look again", "2026-12-24"]);
    // Nothing to save until something changes.
    expect(named(form, "Save the step")!.hasAttribute("disabled")).toBe(true);
    await type(words_!, "Call about the aims");
    await type(day!, "2027-01-05");
    await submit(form);
    expect(called("step")).toEqual([{ recipientId: row.recipientId, opportunityId: row.opportunityId, text: "Call about the aims", date: "2027-01-05" }]);
    expect(toasts().join(" ")).toContain("Next step saved for Maya Chen.");
    await click(named(document.body, "Undo"));
    expect(called("undoStep")).toEqual([{ recipientId: row.recipientId, opportunityId: row.opportunityId, set: { text: "Call about the aims", date: "2027-01-05" }, previous: { text: "Look again", date: "2026-12-24" } }]);
  });

  it("removes a step when its words are cleared, with no day sent", async () => {
    world.answers.step = { ok: true, previous: { text: "Look again", date: "2026-12-24" } };
    const page = pageOf("stage");
    const row = page.columns[0]!.rows.find((r) => r.name === "Maya Chen")!;
    const { host } = await mount(<PipelineScreen page={page} />);
    await click(rowOf(host, "Maya Chen", row.title));
    const form = dialog()!.querySelector("form")!;
    await type(form.querySelector("input")!, "  ");
    expect(named(form, "Remove the step")).toBeTruthy();
    await submit(form);
    expect(called("step")).toEqual([{ recipientId: row.recipientId, opportunityId: row.opportunityId, text: "", date: null }]);
    expect(toasts().join(" ")).toContain("Next step removed for Maya Chen.");
  });

  it("offers nothing to change on a finished match", async () => {
    const page = pageOf("stage", true);
    const row = page.columns[4]!.rows[0]!;
    const { host } = await mount(<PipelineScreen page={page} />);
    await click(rowOf(host, row.name, row.title));
    const panel = dialog()!;
    expect(panel.querySelector("form")).toBeNull();
    expect(Array.from(panel.querySelectorAll("button")).map((b) => b.getAttribute("aria-label") ?? text(b))).toEqual(["Close"]);
    expect(named(panel, "Open the match")).toBeTruthy();
  });

  it("uses inputs a phone will not zoom into", async () => {
    const { host } = await mount(<PipelineScreen page={pageOf("stage")} />);
    await click(rowOf(host, "Maya Chen", notice("tolerance").title));
    for (const input of Array.from(dialog()!.querySelectorAll("input"))) expect(input.className).toMatch(/text-\[16px\]|text-base/);
  });
});

describe("logging a conversation", () => {
  const open = async (page = pageOf("stage")) => {
    const mounted = await mount(<PipelineScreen page={page} />);
    await click(named(mounted.host, "Log a conversation"));
    const panel = dialog()!;
    const [who, where] = Array.from(panel.querySelectorAll("select"));
    return { ...mounted, panel, note: panel.querySelector("textarea")!, who: who!, where: where! };
  };

  it("says that only what is pasted is kept, and that no mail is read", async () => {
    const { panel } = await open();
    expect(text(panel)).toContain("Only what you paste is kept. Prospera does not read your mail.");
    expect(named(panel, "File it")!.hasAttribute("disabled")).toBe(true);
  });

  it("suggests the person a note names, says it is a suggestion, and files nothing by itself", async () => {
    const { panel, note, who } = await open();
    await type(note, "Spoke with Sana Ellis. She wants to see the budget first.");
    expect(who.value).toBe(person("sana").id);
    expect(text(panel)).toContain("This reads as being about Sana Ellis. Change the person if that is wrong.");
    expect(world.calls).toEqual([]);
  });

  it("files a note on an opportunity through the Outreach board's own call log", async () => {
    const page = pageOf("stage");
    const sana = page.log.find((p) => p.id === person("sana").id)!;
    const { panel, note, who, where } = await open(page);
    await type(note, "  Wants to see the budget first.  ");
    await choose(who, sana.id);
    expect(Array.from(where.options).map((o) => o.textContent)).toEqual(["None in particular", ...sana.places.map((p) => `${p.title} · ${p.stateWord}`)]);
    await choose(where, sana.places[0]!.recipientId);
    expect(text(panel)).toContain("It is kept with that opportunity’s history, where the Outreach board shows it too.");
    await click(named(panel, "File it"));
    expect(called("call")).toEqual([{ investigatorId: sana.id, recipientId: sana.places[0]!.recipientId, note: "Wants to see the budget first." }]);
    expect(called("note")).toEqual([]);
    expect(dialog()).toBeNull();
    expect(toasts().join(" ")).toContain(`Filed under Sana Ellis, ${sana.places[0]!.title}.`);
  });

  it("files a note with no opportunity as a note about the person", async () => {
    const { panel, note, who } = await open();
    await type(note, "Prefers mornings.");
    await choose(who, person("maya").id);
    expect(text(panel)).toContain("With no opportunity chosen, it is kept as a note on the person’s page, for this team only.");
    await click(named(panel, "File it"));
    expect(called("note")).toEqual([{ investigatorId: person("maya").id, body: "Prefers mornings." }]);
    expect(toasts().join(" ")).toContain("Filed as a note about Maya Chen.");
  });

  it("keeps the person the strategist chose over the one the note names", async () => {
    const { note, who } = await open();
    await choose(who, person("maya").id);
    await type(note, "Theo Shah mentioned the imaging core.");
    expect(who.value).toBe(person("maya").id);
  });

  it("holds a note that is too long for where it is going, and says the limit", async () => {
    const page = pageOf("stage");
    const sana = page.log.find((p) => p.id === person("sana").id)!;
    const { panel, note, who, where } = await open(page);
    await choose(who, sana.id);
    await choose(where, sana.places[0]!.recipientId);
    await type(note, "x".repeat(1001));
    expect(text(panel)).toContain("A conversation filed on an opportunity holds 1,000 characters. This has 1,001.");
    expect(named(panel, "File it")!.hasAttribute("disabled")).toBe(true);
    // The same note fits as a note about the person.
    await choose(where, "");
    expect(named(panel, "File it")!.hasAttribute("disabled")).toBe(false);
  });

  it("says why when filing is refused, and keeps what was pasted", async () => {
    world.answers.note = { ok: false, error: "Notes need a database change that has not been applied yet (investigator_notes). Nothing was saved." };
    const { panel, note, who } = await open();
    await type(note, "Prefers mornings.");
    await choose(who, person("maya").id);
    await click(named(panel, "File it"));
    expect(toasts().join(" ")).toContain("Notes need a database change that has not been applied yet");
    expect(dialog()!.querySelector("textarea")!.value).toBe("Prefers mornings.");
  });

  it("says there is nobody to file under when no one has a place", async () => {
    const { panel } = await open(pageOf("stage", false, { live: [], ended: [] }));
    expect(text(panel)).toContain("Nobody has a place on an opportunity yet, so there is no conversation to file here.");
    expect(named(panel, "Investigators")!.getAttribute("href")).toBe("/orbit/people");
  });
});
