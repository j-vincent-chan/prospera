/**
 * @vitest-environment jsdom
 *
 * Ahead on screen: what is open at first, a row opened, a person shortlisted
 * and undone, a forecast watched, and the key. Everyone is invented.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ shortlist: [] as unknown[], back: [] as unknown[], watch: [] as unknown[], aside: [] as unknown[], undo: [] as unknown[], read: [] as Array<{ people: string[] }>, push: [] as string[], refuse: false }));
vi.mock("@/app/actions/orbit-match-actions", () => ({
  shortlistMatchAction: async (input: unknown) => (calls.shortlist.push(input), calls.refuse ? { ok: false, error: "No." } : { ok: true, resurfaceOn: null }),
  bringBackMatchAction: async (input: unknown) => (calls.back.push(input), { ok: true }),
}));
vi.mock("@/app/actions/orbit-opportunity-actions", () => ({ watchOpportunityAction: async (input: unknown) => (calls.watch.push(input), { ok: true }) }));
vi.mock("@/app/actions/orbit-insights-actions", () => ({ loadAheadReadingsAction: async (input: { people: string[] }) => (calls.read.push(input), { ok: true, readings: { [input.people[0]!]: "An invented first sentence." } }), setAsideAction: async (input: unknown) => (calls.aside.push(input), { ok: true, id: "a1" }), undoSetAsideAction: async (input: unknown) => (calls.undo.push(input), { ok: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: (href: string) => calls.push.push(href) }) }));
vi.mock("@/components/orbit/landscape/landscape-screen", () => ({ chip: "" }));

import { AheadBody } from "@/components/orbit/insights/ahead-body";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { fixtureBriefingFacts } from "@/lib/orbit/fixtures/insights";
import { buildAhead, DEFAULT_AHEAD, type AheadRequest } from "@/lib/orbit/insights/ahead";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const view = (over: Partial<AheadRequest> = {}, show: string | null = null) => buildAhead(fixtureBriefingFacts({ community: null, show, watched: null }), { ...DEFAULT_AHEAD, ...over });
let root: Root;
let host: HTMLElement;
const draw = (v = view()) => act(async () => root.render(<OrbitSurfaceProvider fontVariables=""><OrbitToastProvider><AheadBody view={v} /></OrbitToastProvider></OrbitSurfaceProvider>));
const button = (name: string) => Array.from(host.querySelectorAll("button")).find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (b: Element | undefined) => act(async () => void (b as HTMLElement).click());
const TITLE = "Digital tools for stroke recovery";
const PRESS = `Shortlist Dmitri Eriksen for ${TITLE}`;

beforeEach(() => {
  Object.assign(calls, { shortlist: [], back: [], watch: [], aside: [], undo: [], read: [], push: [], refuse: false });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("Ahead on screen", () => {
  it("asks for a reading only when a row is opened, and says why the date", async () => {
    await draw();
    expect(calls.read).toEqual([]);
    expect(host.textContent).not.toContain("Why this date");
    await press(button(TITLE));
    expect(calls.read).toHaveLength(1);
    for (const words of ["Why this date", "usually takes 15 working days", "Who is involved", "An invented first sentence.", "Open the notice"]) expect(host.textContent).toContain(words);
  });

  it("shortlists through the shared action, keeps the Undo once the notice has left, and takes it back", async () => {
    await draw();
    await press(button(TITLE));
    await press(button(PRESS));
    expect(calls.shortlist).toEqual([expect.objectContaining({ label: "strong" })]);
    const v = view();
    await draw({ ...v, groups: v.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.title !== TITLE) })) });
    expect(host.textContent).toContain("Queued in Outreach. Nothing has been sent.");
    await press(button("Undo shortlisting Dmitri Eriksen"));
    expect(calls.back).toHaveLength(1);
    expect(host.textContent).not.toContain("Shortlisted just now");
  });

  it("changes nothing when the action refuses", async () => {
    calls.refuse = true;
    await draw();
    await press(button(TITLE));
    await press(button(PRESS));
    expect(host.textContent).not.toContain("Shortlisted just now");
    expect(button(PRESS)).toBeDefined();
  });

  it("watches a forecast, and reads nobody against it", async () => {
    await draw();
    const forecast = view().groups.find((g) => g.key === "expected")!.rows.find((r) => r.watched === false)!;
    await press(button(forecast.title));
    expect(calls.read).toEqual([]);
    await press(button(`Watch ${forecast.title}`));
    expect(calls.watch).toEqual([{ opportunityId: forecast.id, watching: true }]);
  });

  it("names every shape on the strip in the key", async () => {
    await draw(view({ motion: true }));
    const key = host.querySelector('[aria-label="Key"]')!.textContent;
    for (const words of ["Someone is a close fit", "Worth checking, and no close fit", "Hollow: in motion", "Forecast", "Usual run-up, not started", "In motion", "Run-up already gone"]) expect(key).toContain(words);
  });

  it("opens a renewal to who it is about, without reading fit, and sets one person aside as the Briefing does", async () => {
    await draw();
    const row = view().groups.flatMap((g) => g.rows).find((r) => r.renewal)!;
    expect(host.querySelectorAll('[data-line="renewal"]')).toHaveLength(1);
    expect(host.querySelector('[aria-label="Key"]')!.textContent).toContain("Renewals due, on an NIH renewal date");
    await press(button(row.title));
    expect(calls.read).toEqual([]);
    for (const words of [row.why, "R01 ends Aug 31, 2027.", "Open the finding"]) expect(host.textContent).toContain(words);
    expect(host.textContent).not.toContain("Not pursuing");
    await press(button("Not a gap: Maya Chen, funding continuity"));
    await press(button("Already in hand"));
    expect(calls.aside).toEqual([{ ...row.renewal!.people.find((p) => p.name === "Maya Chen")!.target, reason: "in_hand", note: "" }]);
  });

  it("turns the switch by its address", async () => {
    await draw();
    const toggle = host.querySelector('[role="switch"]')!;
    expect([toggle.getAttribute("aria-checked"), toggle.textContent]).toEqual(["false", "In motion too (9)"]);
    await press(toggle);
    expect(calls.push).toEqual(["/orbit/landscape?view=ahead&motion=1"]);
  });

  it("keeps a Not pursuing for a notice, and lists the ones there are with Undo", async () => {
    await draw();
    await press(button(TITLE));
    await press(button(`Not pursuing: ${TITLE}`));
    expect(host.textContent).toContain("Why is it not being pursued?");
    await press(button("Not a priority now"));
    const target = view().groups.flatMap((g) => g.rows).find((r) => r.title === TITLE)!.target;
    expect(calls.aside).toEqual([{ ...target, reason: "not_now", note: "" }]);
    await draw(view({}, "set-aside"));
    expect(button("Biomarkers of preterm birth")).toBeUndefined();
    await press(button("Undo setting aside Biomarkers of preterm birth"));
    expect(calls.undo).toHaveLength(1);
  });
});
