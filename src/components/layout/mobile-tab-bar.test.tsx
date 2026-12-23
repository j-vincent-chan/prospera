/**
 * @vitest-environment jsdom
 *
 * The phone tab bar as the server renders it (decision N2): four tabs and
 * More, no Home.
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";

vi.mock("next/navigation", () => ({ usePathname: () => "/review" }));

describe("the tab bar (N2)", () => {
  const html = renderToString(<MobileTabBar badges={{ review: 35, outreach: 0 }} />);

  it("is Discover · Outreach · Funding Notices · More, on four columns", () => {
    for (const label of ["Discover", "Outreach", "Funding Notices", "More"]) expect(html).toContain(label);
    expect(html).toContain("grid-cols-4");
    expect(html).not.toContain("grid-cols-5");
    expect(html).not.toContain('href="/home"');
    expect(html).not.toContain(">Home<");
  });

  it("shows the undecided count on Discover and marks it current", () => {
    expect(html).toContain('aria-label="35 undecided"');
    expect(html).toContain('aria-current="page" href="/review"');
  });
});

describe("the link to the Orbit preview in More", () => {
  /** Mounts the bar, opens More and returns the sheet's links in order. */
  async function moreLinks(orbit?: boolean, orbitDefault?: boolean): Promise<Array<{ label: string; href: string | null }>> {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const div = document.createElement("div");
    document.body.appendChild(div);
    const root = createRoot(div);
    onTestFinished(async () => {
      await act(async () => root.unmount());
      div.remove();
      vi.unstubAllGlobals();
    });
    await act(async () => root.render(<MobileTabBar orbit={orbit} orbitDefault={orbitDefault} />));
    const more = Array.from(div.querySelectorAll("button")).find((b) => b.textContent === "More");
    await act(async () => more?.click());
    return Array.from(div.querySelectorAll('nav[aria-label="More"] a')).map((a) => ({ label: a.textContent ?? "", href: a.getAttribute("href") }));
  }

  const CLASSIC = ["Calendar", "Investigators", "Communities", "Reports", "Proposal Library", "Settings", "Team settings"];

  it("is absent unless the team is on the preview", async () => {
    expect((await moreLinks()).map((l) => l.label)).toEqual(CLASSIC);
    expect((await moreLinks(false)).map((l) => l.label)).toEqual(CLASSIC);
    expect(renderToString(<MobileTabBar orbit />)).toBe(renderToString(<MobileTabBar />));
  });

  it("is the last link in the sheet for a team on the preview", async () => {
    const links = await moreLinks(true);
    expect(links.map((l) => l.label)).toEqual([...CLASSIC, "Orbit preview"]);
    expect(links[links.length - 1]).toEqual({ label: "Orbit preview", href: "/orbit" });
  });

  it("is named as the way back once Orbit is the team's default", async () => {
    const links = await moreLinks(true, true);
    expect(links.map((l) => l.label)).toEqual([...CLASSIC, "Back to Orbit"]);
    expect(links[links.length - 1]).toEqual({ label: "Back to Orbit", href: "/orbit" });
    expect((await moreLinks(false, true)).map((l) => l.label)).toEqual(CLASSIC);
  });
});
