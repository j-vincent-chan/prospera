/**
 * @vitest-environment jsdom
 *
 * The Briefing on screen: what is open at first, a row shortlisted and
 * undone, and the row staying when its finding goes. Everyone is invented.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ readings: [] as unknown[], shortlist: [] as unknown[], back: [] as unknown[], aside: [] as unknown[], undo: [] as unknown[], seen: [] as unknown[], push: [] as string[], refuse: false }));
vi.mock("@/app/actions/orbit-match-actions", () => ({
  shortlistMatchAction: async (input: unknown) => (calls.shortlist.push(input), calls.refuse ? { ok: false, error: "No." } : { ok: true, resurfaceOn: null }),
  bringBackMatchAction: async (input: unknown) => (calls.back.push(input), { ok: true }),
}));
vi.mock("@/app/actions/orbit-insights-actions", () => ({
  setAsideAction: async (input: unknown) => (calls.aside.push(input), calls.refuse ? { ok: false, error: "No." } : { ok: true, id: "a1" }),
  undoSetAsideAction: async (input: unknown) => (calls.undo.push(input), { ok: true }),
  loadAheadReadingsAction: async (input: { people: string[] }) => (calls.readings.push(input), { ok: true, readings: { [input.people[0]!]: "A stored first sentence." } }),
  recordInsightsSeenAction: async (input: unknown) => (calls.seen.push(input), { ok: true }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: (href: string) => calls.push.push(href) }) }));
vi.mock("@/components/orbit/landscape/landscape-screen", () => ({ chip: "" }));

import { BriefingBody } from "@/components/orbit/insights/briefing-body";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { fixtureBriefingFacts } from "@/lib/orbit/fixtures/insights";
import { buildBriefing, DEFAULT_BRIEFING, NOT_READ_IN_FULL } from "@/lib/orbit/insights/briefing";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const view = (show: string | null = null) => buildBriefing(fixtureBriefingFacts({ community: null, show, watched: { total: 1, nobody: [{ id: "w", title: "A watched notice", date: "Apr 26" }], unassessed: 0, unknown: 0 } }), DEFAULT_BRIEFING);

let root: Root;
let host: HTMLElement;
const draw = (v = view()) => act(async () => root.render(<OrbitSurfaceProvider fontVariables=""><OrbitToastProvider><BriefingBody view={v} /></OrbitToastProvider></OrbitSurfaceProvider>));
const button = (name: string) => Array.from(host.querySelectorAll("button")).find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const press = (b: Element | undefined) => act(async () => void (b as HTMLElement).click());
const FIRST = "Shortlist Dmitri Eriksen for Digital tools for stroke recovery";
const DONE = "Shortlisted. Queued in Outreach. Nothing has been sent.";

beforeEach(() => {
  Object.assign(calls, { readings: [], shortlist: [], back: [], aside: [], undo: [], seen: [], push: [], refuse: false });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("the Briefing on screen", () => {
  it("opens the first finding and keeps the second closed", async () => {
    await draw();
    expect(Array.from(host.querySelectorAll("button[aria-expanded][aria-controls]")).map((b) => [b.textContent, b.getAttribute("aria-expanded")])).toEqual([["Hide the evidence", "true"], ...Array.from({ length: 9 }, () => ["How we know", "false"])]);
    expect(host.textContent).not.toContain("No message on record");
    await press(Array.from(host.querySelectorAll("button")).filter((b) => b.textContent === "How we know").at(-4));
    expect(host.textContent).toContain("15 of 37 investigators have no message from this office on record.");
  });

  it("names a grade in words, and links only people who have a page", async () => {
    await draw();
    expect(host.textContent).toContain("Not on record");
    const links = Array.from(host.querySelectorAll("a")).map((a) => a.textContent);
    expect(links).toContain("Theo Shah");
    expect(links).not.toContain("Dmitri Eriksen");
  });

  it("puts a filter in the address", async () => {
    await draw();
    const period = host.querySelector<HTMLSelectElement>('select[aria-label="Period"]')!;
    await act(async () => {
      period.value = "12";
      period.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(calls.push).toEqual(["/orbit/landscape?months=12"]);
  });

  it("shortlists one row through the existing action, keeps it in place with its Undo, and puts it back", async () => {
    await draw();
    await press(button(FIRST));
    expect(calls.shortlist).toHaveLength(1);
    expect(Object.keys(calls.shortlist[0] as object).sort()).toEqual(["investigatorId", "label", "opportunityId"]);
    // The server's next answer no longer lists the pair as not asked.
    const next = view();
    const evidence = next.findings[0]!.evidence;
    if (evidence.kind === "unasked") evidence.rows = evidence.rows.slice(1);
    await draw(next);
    expect(host.textContent).toContain(DONE);
    expect(button(FIRST)).toBeUndefined();
    await press(button("Undo shortlisting Dmitri Eriksen"));
    expect(calls.back).toHaveLength(1);
    await draw();
    expect(host.textContent).not.toContain(DONE);
    expect(button(FIRST)).toBeDefined();
  });

  it("keeps the row and its Undo when the finding falls under its threshold", async () => {
    await draw();
    await press(button(FIRST));
    await draw(view("quiet"));
    expect(host.textContent).toContain("Shortlisted just now");
    expect(button("Undo shortlisting Dmitri Eriksen")).toBeDefined();
  });

  it("changes nothing when the action refuses", async () => {
    calls.refuse = true;
    await draw();
    await press(button(FIRST));
    expect(host.textContent).not.toContain(DONE);
    expect(button(FIRST)).toBeDefined();
  });

  it("leaves an empty view to its headline, which knows whether everything was read", async () => {
    const facts = fixtureBriefingFacts({ community: null, show: "no-messages", watched: null });
    const v = buildBriefing(facts, { ...DEFAULT_BRIEFING, lens: "attention" });
    expect([v.findings.length, v.headline]).toEqual([0, NOT_READ_IN_FULL]);
    await draw(v);
    expect(host.textContent).not.toContain("Nothing stands out");
  });

  it("lists watched notices with nobody in range", async () => {
    await draw();
    expect(Array.from(host.querySelectorAll("details a")).map((a) => a.textContent)).toEqual(["A watched notice"]);
  });

  it("asks why, and keeps the answer for the whole finding with its note", async () => {
    await draw();
    const f = view().findings.find((x) => x.lens === "attention")!;
    await press(button(`Not a gap: ${f.headline}`));
    expect(calls.aside).toEqual([]);
    expect(host.textContent).toContain("Why is it not a gap?");
    const note = host.querySelector<HTMLInputElement>('input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(note, "In January.");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press(button("Already in hand"));
    expect(calls.aside).toEqual([{ ...f.target, reason: "in_hand", note: "In January." }]);
    // The way back is on the message, before the page has been read again.
    await press(Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Undo"));
    expect(calls.undo).toEqual([{ id: "a1" }]);
  });

  it("sets one row aside alone, and Keep it closes the question and saves nothing", async () => {
    await draw();
    const [row] = (view().findings[0]!.evidence as { rows: Array<{ name: string; title: string; target: unknown }> }).rows;
    const open = `Not a gap: ${row!.name} for ${row!.title}`;
    await press(button(open));
    await press(button("Keep it"));
    expect([calls.aside, host.textContent!.includes("Why is it not a gap?"), document.activeElement === button(open)]).toEqual([[], false, true]);
    await press(button(open));
    await press(button("The record is wrong"));
    expect(calls.aside).toEqual([{ ...(row!.target as object), reason: "record_wrong", note: "" }]);
  });

  it("leaves the question open when the answer is refused", async () => {
    calls.refuse = true;
    await draw();
    await press(button(`Not a gap: ${view().findings[0]!.headline}`));
    await press(button("Not a priority now"));
    expect(host.textContent).toContain("Why is it not a gap?");
  });

  it("shows what was set aside as a line, with who, the note and Undo", async () => {
    await draw(view("set-aside"));
    for (const words of ["Set aside: already in hand. Prospera will not raise it again unless the record changes.", "By Fixtures teammate, Dec 12", "Note: We are widening the list in January.", "Set aside, and left out of the counts above"]) expect(host.textContent).toContain(words);
    await press(button("Undo setting aside Where the asking goes"));
    expect(calls.undo).toHaveLength(1);
  });

  it("draws one bar for each person who would renew, says each date in words, and sets one person aside", async () => {
    const v = buildBriefing(fixtureBriefingFacts({ community: null, show: null, watched: null }), { ...DEFAULT_BRIEFING, lens: "continuity" });
    await draw(v);
    const e = v.findings[0]!.evidence;
    if (e.kind !== "continuity") throw new Error(e.kind);
    for (const words of [...e.rows.map((r) => r.label), ...e.past.map((r) => r.gap!), e.mark.label, "Already past the last date without a gap", "Ending too, with no standard renewal date", "Ends within a year"]) expect(host.textContent).toContain(words);
    expect(Array.from(host.querySelectorAll("a")).find((a) => a.textContent === "Maya Chen")!.getAttribute("href")).toMatch(/tab=funding$/);
    await press(button("Not a gap: Maya Chen, funding continuity"));
    await press(button("Already in hand"));
    expect(calls.aside).toEqual([{ ...e.rows.find((r) => r.name === "Maya Chen")!.target, reason: "in_hand", note: "" }]);
  });

  it("draws the people of a team award, says every line in words, and links each to Connections", async () => {
    const at = view();
    const team = at.findings.find((f) => f.key.startsWith("team:") && f.evidence.kind === "team" && f.evidence.line?.links.length)!;
    await draw({ ...at, findings: [team] });
    expect(Array.from(host.querySelectorAll("path[data-link]")).map((p) => [p.getAttribute("data-link"), p.getAttribute("stroke-dasharray")])).toEqual([["papers", null], ["subjects", "5 5"]]);
    expect(host.querySelector("path[data-link]")!.closest("[aria-hidden]")).not.toBeNull();
    const said = Array.from(host.querySelectorAll("li")).map((l) => l.textContent);
    expect(said).toContain("Inés Duarte and Wei Zhao have five papers together.");
    expect(said).toContain("Nothing on record joins Arjun Tanaka to the others.");
    expect(Array.from(host.querySelectorAll("a")).find((a) => a.textContent === "Inés Duarte")!.getAttribute("href")).toMatch(/tab=connections$/);
    // The reading is the stored one, asked for when the evidence is open.
    expect(calls.readings).toEqual([{ opportunityId: expect.any(String), people: expect.any(Array) }]);
    expect(host.textContent).toContain("A stored first sentence.");
    expect(button("Shortlist")).toBeUndefined();
    await press(button(`Not a gap: ${team.headline}`) ?? Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Not a gap"));
    expect(host.textContent).toContain("Already in hand");
  });

  it("offers nothing to set aside on a database without the tables", async () => {
    await draw(view("no-tables"));
    expect(host.textContent).not.toContain("Not a gap");
    expect(calls.seen).toEqual([]);
  });

  it("notes what was shown once the page is on screen, and not again for the same view", async () => {
    await draw();
    await draw();
    expect(calls.seen).toEqual([view().seen]);
  });
});
