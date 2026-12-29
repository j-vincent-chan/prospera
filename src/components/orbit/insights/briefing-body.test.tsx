/**
 * @vitest-environment jsdom
 *
 * The Briefing on screen: what is open at first, a row shortlisted and
 * undone, and the row staying when its finding goes. Everyone is invented.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ shortlist: [] as unknown[], back: [] as unknown[], push: [] as string[], refuse: false }));
vi.mock("@/app/actions/orbit-match-actions", () => ({
  shortlistMatchAction: async (input: unknown) => (calls.shortlist.push(input), calls.refuse ? { ok: false, error: "No." } : { ok: true, resurfaceOn: null }),
  bringBackMatchAction: async (input: unknown) => (calls.back.push(input), { ok: true }),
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
  Object.assign(calls, { shortlist: [], back: [], push: [], refuse: false });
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
    expect(Array.from(host.querySelectorAll("button[aria-expanded][aria-controls]")).map((b) => [b.textContent, b.getAttribute("aria-expanded")])).toEqual([["Hide the evidence", "true"], ["How we know", "false"]]);
    expect(host.textContent).not.toContain("No message on record");
    await press(button("How we know"));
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
});
