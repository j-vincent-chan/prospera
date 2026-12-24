/**
 * @vitest-environment jsdom
 *
 * The page where a team's owner and admins choose which communities each
 * member serves. Every name here is invented.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const world = vi.hoisted(() => ({ calls: [] as unknown[], answer: null as unknown }));
vi.mock("@/app/actions/orbit-served-actions", () => ({ setMemberCommunitiesAction: async (input: { communityIds: string[] }) => (world.calls.push(input), world.answer ?? { ok: true, served: input.communityIds }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { ServedScreen } from "@/components/orbit/team/served-screen";
import type { ServedPage } from "@/lib/orbit/served-load";

const page = (over: Partial<ServedPage> = {}): ServedPage => ({
  team: "Research Development",
  communities: [{ id: "c-1", label: "ImmunoX" }, { id: "c-2", label: "Diabetes Center" }],
  members: [
    { id: "u-1", name: "Noor Haddad", role: "Member", isYou: false, served: ["c-1"] },
    { id: "u-2", name: "Felix Oyelaran", role: "Admin", isYou: true, served: [] },
  ],
  ready: true,
  ...over,
});

async function mount(p: ServedPage) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () =>
    root.render(
      <OrbitSurfaceProvider fontVariables="font-a">
        <OrbitToastProvider>
          <ServedScreen page={p} />
        </OrbitToastProvider>
      </OrbitSurfaceProvider>,
    ),
  );
  return host;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const click = (el: Element | null | undefined) => act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
const member = (host: ParentNode, id: string) => host.querySelector<HTMLElement>(`[data-member="${id}"]`)!;
const boxes = (row: ParentNode) => Array.from(row.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
const named = (row: ParentNode, name: string) => Array.from(row.querySelectorAll<HTMLButtonElement>("button")).find((b) => text(b) === name)!;

beforeEach(() => {
  world.calls = [];
  world.answer = null;
});

describe("choosing the communities each person serves", () => {
  it("shows each person's list, and says no ticks means every community", async () => {
    const host = await mount(page());
    expect(boxes(member(host, "u-1")).map((b) => b.checked)).toEqual([true, false]);
    expect(text(member(host, "u-1").querySelector("[data-summary]"))).toBe("Sees one community");
    expect(text(member(host, "u-2").querySelector("[data-summary]"))).toBe("Sees every community");
    expect(text(member(host, "u-2"))).toContain("Felix Oyelaran · you");
    expect(named(member(host, "u-1"), "Save").disabled).toBe(true);
  });

  it("saves one person's list when their row is changed, and nobody else's", async () => {
    const host = await mount(page());
    await click(boxes(member(host, "u-1"))[1]);
    expect(text(member(host, "u-1").querySelector("[data-summary]"))).toBe("Sees 2 communities together · not saved yet");
    await click(named(member(host, "u-1"), "Save"));
    expect(world.calls).toEqual([{ userId: "u-1", communityIds: ["c-1", "c-2"] }]);
    expect(text(member(host, "u-1").querySelector("[data-summary]"))).toBe("Sees 2 communities together");
    expect(document.body.textContent).toContain("Saved. Noor Haddad now sees 2 communities.");
  });

  it("puts a person back to every community by clearing their ticks", async () => {
    const host = await mount(page());
    await click(named(member(host, "u-1"), "Show every community"));
    await click(named(member(host, "u-1"), "Save"));
    expect(world.calls).toEqual([{ userId: "u-1", communityIds: [] }]);
    expect(document.body.textContent).toContain("Saved. Noor Haddad now sees every community.");
  });

  it("keeps the change unsaved, and says why, when the save is refused", async () => {
    world.answer = { ok: false, error: "Only an owner or admin can change this." };
    const host = await mount(page());
    await click(boxes(member(host, "u-2"))[0]);
    await click(named(member(host, "u-2"), "Save"));
    expect(text(member(host, "u-2").querySelector("[data-summary]"))).toBe("Sees one community · not saved yet");
    expect(document.body.textContent).toContain("Only an owner or admin can change this.");
  });

  it("can save nothing on a database without the table, and says so", async () => {
    const host = await mount(page({ ready: false }));
    expect(text(host)).toContain("has not been applied yet (team_member_communities)");
    expect(boxes(host).every((b) => b.disabled)).toBe(true);
  });
});
