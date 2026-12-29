/**
 * @vitest-environment jsdom
 *
 * The list under a person's Connections map: who else their listed notices
 * were matched to. Every person and notice here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";

type Answer = { ok: true; facts: AlsoFacts } | { ok: false; error: string };
const server = vi.hoisted(() => ({ asked: [] as Array<{ investigatorId: string; notices: string[] }>, answer: null as unknown, hold: null as null | Promise<void> }));
vi.mock("@/app/actions/orbit-raise-actions", () => ({
  loadAlsoInRangeAction: async (input: { investigatorId: string; notices: string[] }) => {
    server.asked.push(input);
    if (server.hold) await server.hold;
    if (server.answer === "throw") throw new Error("offline");
    return server.answer;
  },
}));

import { PersonAlso } from "@/components/orbit/people/person-also";
import { ALSO_READING, ALSO_UNREAD, type AlsoFacts } from "@/lib/orbit/people/also";
import type { RaiseRow, RaiseView } from "@/lib/orbit/people/raise";
import type { OrbitTier } from "@/lib/orbit/tiers";

const ME = "00000000-0000-4000-8000-0000000000aa";
const id = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const who = (n: number) => `00000000-0000-4000-8000-0000000008${String(n).padStart(2, "0")}`;
const row = (n: number, over: Partial<RaiseRow> = {}) => ({ opportunityId: id(n), title: `Invented notice ${n}`, href: `/orbit/opportunities/${id(n)}`, general: false, ...over }) as RaiseRow;
const list = (rows: RaiseRow[]) => ({ groups: [{ id: "g", rows }], shown: 3 }) as unknown as Pick<RaiseView, "groups" | "shown">;
const inRange = (n: number, people: Array<[number, OrbitTier]>) => ({ opportunityId: id(n), people: people.map(([p, tier]) => ({ id: who(p), name: `Person ${String.fromCharCode(64 + p)}`, tier })) });
const RAISE = list([row(1), row(2)]);

async function mount(child: ReactElement, answer: Answer | "throw") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  server.answer = answer;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    server.asked.length = 0;
    server.hold = null;
  });
  await act(async () => root.render(child));
  return { host, again: (next: ReactElement) => act(async () => root.render(next)) };
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const all = (host: ParentNode, selector: string) => Array.from(host.querySelectorAll<HTMLElement>(selector));
const also = (raise = RAISE) => <PersonAlso personId={ME} firstName="Maya" community={null} raise={raise} />;

describe("also in range, under the Connections map", () => {
  it("asks once for the notices in the person's list, and lists each other person with the notice, the fit word and papers together", async () => {
    const facts: AlsoFacts = { notices: [inRange(1, [[1, "close_fit"], [2, "worth_checking"]]), inRange(2, [[2, "close_fit"]])], together: { [who(1)]: 0, [who(2)]: 3 } };
    const { host } = await mount(also(), { ok: true, facts });
    expect(server.asked).toEqual([{ investigatorId: ME, notices: [id(1), id(2)] }]);
    expect(host.querySelector("[data-also]")!.getAttribute("data-also")).toBe("ready");
    expect(text(host.querySelector("h2"))).toBe("Also in range for what you might raise");
    expect(all(host, "[data-also-person]").map(text)).toEqual([
      "Person B3 papers with Maya in Atlas.Close fitforInvented notice 2Worth checkingforInvented notice 1",
      "Person ANo papers with Maya in Atlas.Close fitforInvented notice 1",
    ]);
    const first = host.querySelector("[data-also-person]")!;
    expect(first.querySelector("a")!.getAttribute("href")).toBe(`/orbit/people/${who(2)}`);
    expect(all(first, "[data-also-notice] a").map((a) => a.getAttribute("href"))).toEqual([`/orbit/opportunities/${id(2)}`, `/orbit/opportunities/${id(1)}`]);
  });

  it("says in words that nobody is described as filling a gap, and shows no score", async () => {
    const { host } = await mount(also(), { ok: true, facts: { notices: [inRange(1, [[1, "close_fit"]])], together: null } });
    expect(text(host)).toContain("Prospera does not say that anyone here fills a gap.");
    expect(text(host).replace("Prospera does not say that anyone here fills a gap.", "")).not.toMatch(/gap|could help/i);
    expect(text(host)).not.toMatch(/\d\s?%|score/i);
    // The fit is a word beside its mark, so colour is never the only sign.
    expect(text(host.querySelector("[data-also-notice]"))).toMatch(/^Close fit/);
  });

  it("says it is reading until the answer arrives", async () => {
    let release = () => undefined as void;
    server.hold = new Promise<void>((done) => (release = done));
    const { host } = await mount(also(), { ok: true, facts: { notices: [inRange(1, [[1, "close_fit"]])], together: null } });
    expect(host.querySelector("[data-also]")!.getAttribute("data-also")).toBe("reading");
    expect(text(host.querySelector('[role="status"]'))).toBe(ALSO_READING);
    await act(async () => release());
    expect(host.querySelector("[data-also]")!.getAttribute("data-also")).toBe("ready");
    expect(all(host, "[data-also-person]")).toHaveLength(1);
  });

  it("says so when it could not be read, and names nobody", async () => {
    for (const answer of [{ ok: false as const, error: "no" }, "throw" as const]) {
      const { host } = await mount(also(), answer);
      await act(async () => undefined);
      expect(host.querySelector("[data-also]")!.getAttribute("data-also")).toBe("unread");
      expect(text(host.querySelector("[data-also] p"))).toBe(ALSO_UNREAD);
      expect(all(host, "[data-also-person]")).toHaveLength(0);
    }
  });

  it("says when no one else is in range", async () => {
    const { host } = await mount(also(), { ok: true, facts: { notices: [inRange(1, []), inRange(2, [])], together: null } });
    expect(text(host.querySelector("[data-also-none]"))).toBe("No one else is in range for the notices in Maya’s list.");
    expect(text(host)).not.toContain("fills a gap");
  });

  it("asks nothing where the list has only general NIH notices, and says why there is no one to list", async () => {
    const { host } = await mount(also(list([row(1, { general: true })])), { ok: true, facts: { notices: [], together: null } });
    expect(server.asked).toEqual([]);
    expect(text(host.querySelector("[data-also-none]"))).toBe("Maya has no listed notice to read this from. General NIH notices are not counted, because they set no topic.");
  });

  it("does not ask again when the page draws again with the same list", async () => {
    const answer: Answer = { ok: true, facts: { notices: [inRange(1, [[1, "close_fit"]])], together: null } };
    const { again } = await mount(also(), answer);
    await again(also(list([row(1), row(2)])));
    expect(server.asked).toHaveLength(1);
    await again(also(list([row(1), row(2), row(3)])));
    expect(server.asked.map((a) => a.notices.length)).toEqual([2, 3]);
  });
});
