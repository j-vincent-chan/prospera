/**
 * @vitest-environment jsdom
 *
 * My research as it is used: read against an opportunity, by theme, and as
 * the plain page for someone with no record. Everyone here is invented.
 */
import { act, isValidElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("@/lib/orbit/record/load", () => ({ loadRecordFacts: async () => null }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-investigator-actions", () => ({ addDirectionAction: async () => ({ ok: true }), clearLearnedAction: async () => ({ ok: true }), removeDirectionAction: async () => ({ ok: true }), shareDirectionAction: async () => ({ ok: true }), setBriefCadenceAction: async () => ({ ok: true }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import OwnPages from "@/app/(orbit-me)/orbit/me/[[...page]]/page";
import { MeResearchScreen } from "@/components/orbit/investigator/me-research-screen";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";

const open = (searchParams: Record<string, string> = {}) => OwnPages({ params: { page: ["research"] }, searchParams }) as Promise<ReactElement>;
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
  });
  await act(async () => root.render(
    <OrbitSurfaceProvider fontVariables="font-a">
      <OrbitToastProvider>{child}</OrbitToastProvider>
    </OrbitSurfaceProvider>,
  ));
  return host;
}
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const press = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));

describe("My research", () => {
  it("is the new page only where the setting is on", async () => {
    const page = await open();
    expect(isValidElement(page) && page.type === MeResearchScreen).toBe(true);
    vi.stubEnv("ORBIT_INVESTIGATOR_V2", "0");
    const older = await open();
    expect(isValidElement(older) && older.type === MeResearchScreen).toBe(false);
  });

  it("lights up the records behind an opportunity, says how many, and leads to it", async () => {
    const host = await mount(await open());
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);
    const select = host.querySelector<HTMLSelectElement>("[data-against]")!;
    await choose(select, select.options[1]!.value);
    expect(host.querySelectorAll("[data-cited]").length).toBeGreaterThan(0);
    expect(host.querySelector("[data-against-said]")!.textContent).toMatch(/what connected you with this/);
    expect(host.querySelector(`a[href="/orbit/me/opportunities/${select.value}"]`)).not.toBeNull();
    await choose(select, "");
    expect(host.querySelectorAll("[data-cited]")).toHaveLength(0);
  });

  it("a theme picks out its papers above and lists only them below, and takes the place of a chosen opportunity", async () => {
    const host = await mount(await open());
    const select = host.querySelector<HTMLSelectElement>("[data-against]")!;
    await choose(select, select.options[1]!.value);
    const theme = host.querySelector("[data-theme] button")!;
    await press(theme);
    expect(theme.getAttribute("aria-pressed")).toBe("true");
    expect([select.value, host.querySelectorAll("[data-cited]").length]).toEqual(["", 0]);
    await press(host.querySelector('[data-set="all"]')!);
    const count = theme.querySelector("span span.font-orbit-mono")!.firstChild!.textContent;
    expect(host.querySelector("[data-papers-status]")!.textContent).toContain(`of ${count} papers in`);
    await press(theme);
    expect(theme.getAttribute("aria-pressed")).toBe("false");
  });

  it("speaks to the person, and never as the office does", async () => {
    const host = await mount(await open());
    expect(host.textContent).toContain("Your own grants");
    expect(host.textContent).not.toMatch(/Maya|Their part|Read these first|Supports:|close fit|stored answer/);
  });

  it.each([["none", "no research record for you yet"], ["unread", "could not be read just now"]])("?record=%s still shows where they are headed and the brief", async (record, said) => {
    const host = await mount(await open({ record }));
    expect(host.textContent).toContain(said);
    expect(host.querySelector("[data-career]")).toBeNull();
    for (const h of ["Where I’m headed", "What Prospera learned from your answers", "How often the brief comes"]) expect(host.textContent).toContain(h);
  });
});
