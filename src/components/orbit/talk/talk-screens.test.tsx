/**
 * @vitest-environment jsdom
 *
 * Messages and the checklist as each side uses them. Everyone is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const server = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, answer: { ok: true } as { ok: true } | { ok: false; error: string } }));
vi.mock("@/app/actions/orbit-talk-actions", () => Object.fromEntries(["sendMessageAction", "settleMessageAction", "addTaskAction", "tickTaskAction", "removeTaskAction"].map((n) => [n, async (input: unknown) => (server.calls.push([n, input]), server.answer)])));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { WaitingMessages, EarlierMessages } from "@/components/orbit/talk/me-messages";
import { OfficeMessagesScreen, OfficeMessagesStrip } from "@/components/orbit/talk/office-messages";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURE_ME, fixtureTalk, fixtureTalkKnown } from "@/lib/orbit/fixtures/talk";
import { meTalkRows, officeTalks, pursuitTalks } from "@/lib/orbit/talk/model";

const names = { office: "Fixtures team", today: "2026-12-21" };
const rows = () => meTalkRows(fixtureTalk("1"), FIXTURE_ME, fixtureInvestigatorFacts(), fixtureTalkKnown().titles);
const talks = (over: Partial<ReturnType<typeof fixtureTalkKnown>> = {}) => officeTalks(fixtureTalk("1"), { ...names, ...fixtureTalkKnown(), ...over });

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
  await act(async () => root.render(<OrbitSurfaceProvider fontVariables=""><OrbitToastProvider>{child}</OrbitToastProvider></OrbitSurfaceProvider>));
  return host;
}
const button = (h: Element, word: string) => Array.from(h.querySelectorAll("button")).find((b) => b.textContent!.startsWith(word))!;
const press = (el: Element) => act(async () => (el as HTMLElement).click());
const type = (el: HTMLTextAreaElement | HTMLInputElement, v: string) => act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); });
beforeEach(() => Object.assign(server, { calls: [], answer: { ok: true } }));

describe("the investigator's side", () => {
  it("shows what waits, says who will read an answer, and sends it", async () => {
    const h = await mount(<WaitingMessages rows={rows()} />);
    expect(h.querySelectorAll("[data-talk]")).toHaveLength(1);
    expect(h.textContent).toContain("Fixtures strategist and the rest of Fixtures team can read it.");
    expect((button(h, "Send") as HTMLButtonElement).disabled).toBe(true);
    await type(h.querySelector("textarea")!, " Theo, if he is free. ");
    await press(button(h, "Send"));
    expect(server.calls).toEqual([["sendMessageAction", { person: "me", opportunityId: "00000000-0000-4000-8000-000000000101", body: "Theo, if he is free." }]]);
    expect(h.querySelector("textarea")!.value).toBe("");
  });

  it("keeps what was typed when it could not be sent", async () => {
    server.answer = { ok: false, error: "Your message could not be sent. Please try again." };
    const h = await mount(<WaitingMessages rows={rows()} />);
    await type(h.querySelector("textarea")!, "A long thought");
    await press(button(h, "Send"));
    expect(h.querySelector("textarea")!.value).toBe("A long thought");
  });

  it("opens nothing by itself, and folds the ones that wait for nobody", async () => {
    const h = await mount(<><WaitingMessages rows={rows()} /><EarlierMessages rows={rows()} /></>);
    expect(h.querySelector('[data-talk="fixture-pursuit-pilot"]')!.hasAttribute("open")).toBe(false);
    expect(server.calls).toEqual([]);
  });

  it("never lists another person’s conversation, whatever it is handed", () => {
    expect(rows().map((r) => r.id).sort()).toEqual(["00000000-0000-4000-8000-000000000101", "fixture-pursuit-pilot"]);
  });
});

describe("the office's side", () => {
  it("lists what waits, the longest wait first, and says whom it was addressed to", async () => {
    const h = await mount(<OfficeMessagesStrip talks={talks()} />);
    expect(h.querySelector("h2")!.textContent).toBe("2 messages wait for an answer");
    const items = Array.from(h.querySelectorAll("li")).map((l) => l.textContent!);
    expect(items[0]).toContain("Eli Navarro");
    expect(items[0]).toContain("To the whole office");
    expect(items[1]).toContain("To Fixtures strategist");
    expect((await mount(<OfficeMessagesStrip talks={[]} />)).textContent).toBe("");
    // A list that could not be read is said, on both sides, never shown as nothing waiting.
    expect((await mount(<OfficeMessagesStrip talks={[]} unread />)).textContent).toContain("could not be read");
    expect((await mount(<WaitingMessages rows={[]} unread />)).textContent).toContain("could not be read");
  });

  it("answers someone with pages here, and offers email for someone without", async () => {
    const [eli] = talks();
    const h = await mount(<OfficeMessagesScreen talks={talks()} shown={eli!} unread={false} />);
    await type(h.querySelector("textarea")!, "Theo is.");
    await press(button(h, "Send"));
    await press(button(h, "No answer needed"));
    expect(server.calls.map((c) => c[0])).toEqual(["sendMessageAction", "settleMessageAction"]);
    expect(server.calls[0]![1]).toMatchObject({ person: eli!.investigatorId });
    const none = talks({ reachable: new Set() });
    const g = await mount(<OfficeMessagesScreen talks={none} shown={none[0]!} unread={false} />);
    expect(g.querySelector("textarea")).toBeNull();
    expect(g.textContent).toContain("Write by email instead.");
  });

  it("beside a pursuit, offers to write only to someone it would reach", () => {
    const talk = fixtureTalk();
    const about = { opportunityId: "n", title: "A notice" };
    const out = pursuitTalks({ state: "ready", talk, talks: [], reachable: new Set(["a"]) }, [{ investigatorId: "a", name: "A", ...about }, { investigatorId: "b", name: "B", ...about }], names);
    expect(Object.keys(out)).toEqual(["a:n"]);
    expect(pursuitTalks({ state: "none", talk, talks: [], reachable: new Set(["a"]) }, [{ investigatorId: "a", name: "A", ...about }], names)).toEqual({});
  });
});
