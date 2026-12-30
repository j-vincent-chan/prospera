import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { world, screen } = vi.hoisted(() => {
  const world = { gate: 0, props: {} as Record<string, Record<string, unknown>>, moved: [] as string[] };
  const screen = (name: string) =>
    function Screen(props: Record<string, unknown>) {
      world.props[name] = props;
      return (
        <div>
          {name}
          {props.views as ReactNode}
        </div>
      );
    };
  return { world, screen };
});
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    world.moved.push(to);
    throw new Error("moved");
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => { throw new Error("no database in fixtures mode"); } }));
vi.mock("@/lib/orbit/context", async () => {
  const { FIXTURE_TODAY } = await import("@/lib/orbit/fixtures/data");
  return { getOrbitContext: async () => { world.gate += 1; return { fixtures: true, today: FIXTURE_TODAY, calendar: "ucsf", routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" }, team: { id: "t", name: "Office" }, viewer: { id: "v" }, communities: [{ slug: "immunox", label: "ImmunoX" }] }; } };
});
vi.mock("@/components/orbit/today/today-tabs", () => ({ TodayTabs: screen("tabs"), AllTotal: () => null }));
vi.mock("@/components/orbit/today/today-screen", () => ({ TodayScreen: screen("list") }));
vi.mock("@/components/orbit/morning/morning-screen", () => ({ MorningScreen: screen("brief") }));
vi.mock("@/components/orbit/morning/activity-screen", () => ({ ActivityScreen: screen("activity") }));

import OrbitActivityPage from "@/app/(orbit)/orbit/activity/page";
import OrbitAllPage from "@/app/(orbit)/orbit/all/page";
import OrbitMorningPage from "@/app/(orbit)/orbit/morning/page";
import OrbitTodayPage from "@/app/(orbit)/orbit/page";

type Page = (props: { searchParams?: Record<string, string> }) => Promise<JSX.Element>;
const draw = async (page: Page, searchParams: Record<string, string> = {}) => renderToStaticMarkup(await page({ searchParams }));

beforeEach(() => {
  world.gate = 0;
  world.props = {};
  world.moved = [];
});

describe("the three pages of Today", () => {
  it("/orbit is the morning brief, and its way to the entire list is /orbit/all", async () => {
    expect(await draw(OrbitTodayPage, { community: "immunox" })).toContain("brief");
    expect(world.props.brief).toMatchObject({ community: "immunox", allHref: "/orbit/all?community=immunox" });
    expect(world.props.tabs).toMatchObject({ current: "today", community: "immunox" });
  });

  it("/orbit/all is the entire list", async () => {
    expect(await draw(OrbitAllPage)).toContain("list");
    expect(world.props.tabs).toMatchObject({ current: "all", community: null });
  });

  it("/orbit/activity is the person's own record", async () => {
    // Drawn by hand: the total it streams in is a server component.
    const el = await (OrbitActivityPage as Page)({});
    expect((el.props.views as ReactElement).props).toMatchObject({ current: "activity", open: 0 });
  });

  it.each(["", "worked", "returned", "clear"])("the switch says the same numbers on each page (%s)", async (day) => {
    const at: Record<string, string> = day ? { day } : {};
    await draw(OrbitTodayPage, at);
    const brief = world.props.tabs!;
    await draw(OrbitAllPage, at);
    const list = world.props.tabs!;
    const activity = (await (OrbitActivityPage as Page)({ searchParams: at })).props.views.props;
    expect(brief.all).toBe(list.all);
    expect(brief.all).toBeGreaterThan(0);
    expect([list.open, activity.open]).toEqual([brief.open, brief.open]);
  });

  it("an address with a community nobody offers reads as all communities", async () => {
    await draw(OrbitTodayPage, { community: "nowhere" });
    expect(world.props.brief).toMatchObject({ community: null, allHref: "/orbit/all" });
  });

  it("/orbit/morning leads to /orbit with what it carried, after the gate", async () => {
    await expect(OrbitMorningPage({ searchParams: { community: "immunox" } })).rejects.toThrow("moved");
    expect(world.moved).toEqual(["/orbit?community=immunox"]);
    expect(world.gate).toBe(1);
  });
});
