/** @vitest-environment jsdom */
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (to: string) => void nav.pushed.push(to) }) }));
vi.mock("next/link", () => ({ default: ({ children, onClick, ...rest }: { children: ReactNode; onClick?: (e: unknown) => void; href: string }) => <a {...rest} onClick={(e) => { onClick?.(e); if (!e.defaultPrevented) nav.pushed.push(rest.href); e.preventDefault(); }}>{children}</a> }));

import { hasUnsaved, holdUnsaved } from "@/components/orbit/morning/unsaved";
import { AllTotal, TodayTabs } from "@/components/orbit/today/today-tabs";

async function mount(el: ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(el));
  return host;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const links = (host: ParentNode) => Array.from(host.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Today views"] a'));
const named = (host: ParentNode, name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) => text(b) === name)!;

beforeEach(() => {
  nav.pushed = [];
});

it("names the three pages, with the list's total and the open actions, and marks the one that is open", async () => {
  const host = await mount(<TodayTabs current="all" community="immunox" all={9} open={3} />);
  expect(links(host).map((a) => [text(a), a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
    ["Morning brief", "/orbit?community=immunox", null],
    ["Entire list 9 things need someone", "/orbit/all?community=immunox", "page"],
    ["Activity 3 open actions", "/orbit/activity?community=immunox", null],
  ]);
});

it("says nothing beside Activity when nothing is open or it could not be counted", () => {
  for (const open of [0, null]) expect(renderToStaticMarkup(<TodayTabs current="today" community={null} all={0} open={open} />)).toMatch(/>0<.*Activity <\/a>/);
});

it("shows the last total for the same community while it is counted again", async () => {
  await mount(<AllTotal community="immunox" total={7} />);
  expect(text(await mount(<AllTotal community="immunox" />))).toBe("7 things need someone");
  expect(text(await mount(<AllTotal community="diabetes-center" />))).toBe("");
});

it("asks before a tab leaves something unsaved, and only then", async () => {
  const host = await mount(<TodayTabs current="today" community={null} all={9} open={3} />);
  await act(async () => links(host)[1]!.click());
  expect(nav.pushed).toEqual(["/orbit/all"]);

  const release = holdUnsaved();
  await act(async () => links(host)[2]!.click());
  expect(nav.pushed).toEqual(["/orbit/all"]);
  expect(text(host.querySelector('[role="group"]'))).toContain("not saved");
  expect(document.activeElement).toBe(named(host, "Keep editing"));
  await act(async () => named(host, "Keep editing").click());
  expect([host.querySelector('[role="group"]'), document.activeElement]).toEqual([null, links(host)[2]]);

  await act(async () => links(host)[2]!.click());
  await act(async () => named(host, "Discard changes").click());
  expect(nav.pushed).toEqual(["/orbit/all", "/orbit/activity"]);
  release();
  release();
  expect(hasUnsaved()).toBe(false);
});
