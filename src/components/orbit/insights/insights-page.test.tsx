/**
 * The Insights address with the setting on and off: which page answers, where
 * the earlier addresses lead, and that Connections is the same view in both.
 * Fixtures mode only: every person here is invented.
 */
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock("server-only", () => ({}));
// `cache` is only in the server build of React.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("@/app/actions/orbit-match-actions", () => ({ shortlistMatchAction: vi.fn(), bringBackMatchAction: vi.fn() }));
vi.mock("@/app/actions/orbit-opportunity-actions", () => ({ watchOpportunityAction: vi.fn() }));
vi.mock("@/app/actions/orbit-insights-actions", () => ({ loadAheadReadingsAction: vi.fn() }));
vi.mock("@/app/actions/orbit-connections-actions", () => ({ loadPersonConnectionsAction: vi.fn(), loadPairEvidenceAction: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
  redirect: (href: string) => {
    throw new Error(`redirect ${href}`);
  },
}));
vi.mock("@/lib/orbit/context", async () => {
  const { FIXTURE_COMMUNITIES, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } = await import("@/lib/orbit/fixtures/data");
  return {
    getOrbitContext: async () => {
      at.order.push("gate");
      return { fixtures: true, today: FIXTURE_TODAY, communities: FIXTURE_COMMUNITIES, team: FIXTURE_TEAM, viewer: FIXTURE_VIEWER, calendar: "ucsf", classicAvailable: false };
    },
  };
});

import OrbitLandscapePage from "@/app/(orbit)/orbit/landscape/page";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";

type Query = Record<string, string>;
async function open(searchParams: Query = {}): Promise<string> {
  const page = (await OrbitLandscapePage({ searchParams })) as ReactElement;
  return renderToString(
    <OrbitSurfaceProvider fontVariables="font-a">
      <OrbitToastProvider>{page}</OrbitToastProvider>
    </OrbitSurfaceProvider>,
  ).replace(/<!-- -->/g, "");
}
const NAV = /<nav aria-label="Insights views"[^>]*>(.*?)<\/nav>/;
const tabs = (html: string) => Array.from(NAV.exec(html)![1]!.matchAll(/<a [^>]*>([^<]*)<\/a>/g)).map((m) => m[1]);
const current = (html: string) => /<a [^>]*aria-current="page"[^>]*>([^<]*)</.exec(NAV.exec(html)![1]!)?.[1];
const headline = (html: string) => /<h1[^>]*>([^<]*)<\/h1>/.exec(html)![1];
/** Everything after the tabs, to the end of the page. */
const under = (html: string) => html.slice(NAV.exec(html)!.index + NAV.exec(html)![0].length);

beforeEach(() => {
  at.order.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("with the setting on", () => {
  beforeEach(() => vi.stubEnv("ORBIT_INSIGHTS_V2", "1"));

  it("opens the four addresses", async () => {
    const briefing = await open();
    expect(tabs(briefing)).toEqual(["Briefing", "Ahead", "Field", "Connections"]);
    expect([current(briefing), headline(briefing)]).toEqual(["Briefing", "Ten things you may be missing."]);
    expect(under(briefing)).toContain("What this briefing cannot see.");
    const ahead = await open({ view: "ahead" });
    expect([current(ahead), headline(ahead)]).toEqual(["Ahead", "Three things should start this week, and four more in the next month."]);
    expect(under(ahead)).toContain("Start this week");
    expect(under(ahead)).not.toContain("Already in motion");
    expect(under(await open({ view: "ahead", motion: "1" }))).toContain("Already in motion");
    expect(current(await open({ view: "connections" }))).toBe("Connections");
    const field = await open({ view: "field", field: "infection" });
    expect([current(field), headline(field)]).toEqual(["Field", "Where your science meets the funding."]);
    expect(under(field)).toContain("Infection and host defense");
    expect(field).toContain("Insights · All communities · 21 fields");
  });

  it("reads the filters and the invented case from the address", async () => {
    const doc = await open({ lens: "attention", months: "12", community: "immunox" });
    expect(headline(doc)).toBe("One thing you may be missing.");
    expect(under(doc)).toContain('href="/orbit/landscape?lens=unasked&amp;months=12&amp;community=immunox"');
    expect(headline(await open({ show: "quiet" }))).toBe("Nothing stands out in this view.");
  });

  it.each([
    ["gaps", "/orbit/landscape"],
    ["awards", "/orbit/landscape?view=ahead"],
    ["themes", "/orbit/landscape?view=field"],
    ["community", "/orbit/landscape"],
  ])("leads ?view=%s on, after the gate, with the community kept", async (view, href) => {
    await expect(open({ view })).rejects.toThrow(`redirect ${href}`);
    expect(at.order).toEqual(["gate"]);
    await expect(open({ view, community: "immunox" })).rejects.toThrow(`redirect ${href}${href.includes("?") ? "&" : "?"}community=immunox`);
  });

  it("shows Connections as it was: the same headline, and the same map handed to the same view", async () => {
    const query = { view: "connections", community: "immunox" };
    const bodyOf = async () => ((await OrbitLandscapePage({ searchParams: query })) as ReactElement<{ page: { body: unknown } }>).props.page.body;
    const [after, afterBody] = [await open(query), await bodyOf()];
    vi.stubEnv("ORBIT_INSIGHTS_V2", "0");
    const [before, beforeBody] = [await open(query), await bodyOf()];
    expect(beforeBody).toMatchObject({ view: "connections", empty: null });
    expect(afterBody).toEqual(beforeBody);
    // The map itself is drawn in the browser. The server sends what stands in its place until then.
    expect(under(before)).toContain("Drawing the map");
    expect(under(after)).toBe(under(before));
    expect(headline(after)).toBe(headline(before));
  });
});

describe("with the setting off", () => {
  beforeEach(() => vi.stubEnv("ORBIT_INSIGHTS_V2", "0"));

  it("is the page as it was: five views, and every earlier address its own", async () => {
    for (const [query, word] of [[{}, "The community"], [{ view: "gaps" }, "Gaps"], [{ view: "awards" }, "Award years"], [{ view: "themes" }, "Themes in sight"]] as Array<[Query, string]>) {
      const doc = await open(query);
      expect(tabs(doc)).toEqual(["The community", "Themes in sight", "Award years", "Gaps", "Connections"]);
      expect(current(doc)).toBe(word);
      expect(headline(doc)).toBe("Where the gaps are.");
    }
  });
});
