/**
 * @vitest-environment jsdom
 *
 * Pursuits as it is used: a closed notice still there with its stage, one
 * pursuit at a time, and what was put off. Everyone here is invented.
 */
import { act, isValidElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({ answerCardAction: async () => ({ ok: true }), notMyLinkAction: async () => ({ ok: true }) }));
vi.mock("@/app/actions/orbit-talk-actions", () => ({ sendMessageAction: async () => ({ ok: true }), settleMessageAction: async () => ({ ok: true }), addTaskAction: async () => ({ ok: true }), tickTaskAction: async () => ({ ok: true }), removeTaskAction: async () => ({ ok: true }) }));
vi.mock("@/app/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/orbit/me/pursuits",
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { MePursuitsScreen } from "@/components/orbit/investigator/me-pursuits-screen";
import { PursuitsScreen } from "@/components/orbit/investigator/pursuits-screen";

const open = (searchParams: Record<string, string> = {}) => OwnPages({ params: { page: ["pursuits"] }, searchParams }) as Promise<ReactElement>;
beforeEach(() => {
  vi.stubEnv("ORBIT_FIXTURES", "1");
  vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
  vi.stubEnv("ORBIT_INVESTIGATOR_V2", "me");
});
afterEach(() => vi.unstubAllEnvs());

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
const press = (el: Element) => act(async () => (el as HTMLElement).click());

describe("Pursuits", () => {
  it("is the new page only with the setting on", async () => {
    expect((await open()).type).toBe(MePursuitsScreen);
    vi.stubEnv("ORBIT_INVESTIGATOR_V2", "0");
    const older = await open();
    expect(isValidElement(older)).toBe(true);
    expect((older.props as { children: ReactElement[] }).children[1]!.type).toBe(PursuitsScreen);
  });

  it("shows a submitted application on a closed notice, with where it is now", async () => {
    const host = await mount(await open());
    await press(host.querySelector('[data-pursuit="fixture-pursuit-sent"]')!);
    expect(host.querySelector("h2")!.textContent).toBe("Beta cell survival under immune attack");
    expect(host.querySelector('[aria-current="step"]')!.textContent).toBe("Submitted, where it is now");
    expect(host.textContent).toContain("Closed Dec 1");
  });

  it("opens on the one a link asks for, and on the first where it is not theirs", async () => {
    const at = async (p: string) => (await mount(await open({ p }))).querySelector('[data-pursuit][aria-current="true"]')!.getAttribute("data-pursuit");
    expect(await at("fixture-pursuit-outcome")).toBe("fixture-pursuit-outcome");
    expect(await at("somebody-elses")).toBe("fixture-pursuit-pilot");
  });

  it("lists what was put off apart, and offers a page only where there is one", async () => {
    const host = await mount(await open());
    const link = (id: string) => host.querySelector(`[data-later="fixture-pursuit-${id}"] a`)?.getAttribute("href") ?? null;
    expect(link("later")).toBe("/orbit/me/opportunities/fixture-pursuit-later?from=pursuits");
    expect(link("gone") ?? "").not.toContain("/orbit/me");
  });

  it("says so when there is nothing yet", async () => {
    const host = await mount(<MePursuitsScreen page={{ office: "Research Development", pursuits: [], later: [], backs: false }} />);
    expect(host.textContent).toContain("Nothing yet.");
    expect(host.querySelector("a")!.getAttribute("href")).toBe("/orbit/me/opportunities");
  });
});
