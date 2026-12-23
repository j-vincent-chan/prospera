import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isPublicPath } from "@/lib/auth/public-paths";
import { asksForClassic, classicChoice, classicOnce, classicStay, orbitAddressFor } from "@/lib/orbit/cut-over";

const NOTICE = "00000000-0000-4000-8000-000000000101";
const PERSON = "00000000-0000-4000-8000-000000000001";

describe("where an old address leads", () => {
  it("leads each classic screen to Orbit's screen for the same work", () => {
    expect(orbitAddressFor("/review")).toBe("/orbit");
    expect(orbitAddressFor("/opportunities")).toBe("/orbit/opportunities");
    expect(orbitAddressFor("/investigators")).toBe("/orbit/people");
    expect(orbitAddressFor("/outreach")).toBe("/orbit/pipeline");
    expect(orbitAddressFor("/review/")).toBe("/orbit");
  });

  it("leads one opportunity and one person to their Orbit pages", () => {
    expect(orbitAddressFor(`/opportunities/${NOTICE}`)).toBe(`/orbit/opportunities/${NOTICE}`);
    expect(orbitAddressFor(`/investigators/${PERSON}`)).toBe(`/orbit/people/${PERSON}`);
  });

  it("leaves an address alone when it carries a filter, a saved search or anything else", () => {
    expect(orbitAddressFor("/opportunities", { q: "diabetes" })).toBeNull();
    expect(orbitAddressFor("/opportunities", { saved: "abc" })).toBeNull();
    expect(orbitAddressFor("/review", { notice: NOTICE, mode: "focus" })).toBeNull();
    expect(orbitAddressFor("/outreach", { item: "abc" })).toBeNull();
    expect(orbitAddressFor(`/opportunities/${NOTICE}`, { from: "review" })).toBeNull();
    // An empty value is nothing: `/review?filter=` is still the plain screen.
    expect(orbitAddressFor("/review", { filter: "", tags: [] })).toBe("/orbit");
  });

  it("leaves alone everything Orbit has no screen for", () => {
    for (const path of ["/calendar", "/library", "/library/queue", "/reports", "/settings", "/team", "/team/data-sources", "/communities", "/curate", "/admin/fit", "/outreach/draft", "/investigators/import", `/investigators/${PERSON}/fit`, `/opportunities/${NOTICE}/fit`, "/home", "/dashboard", "/"]) {
      expect(orbitAddressFor(path), path).toBeNull();
    }
  });

  it("never touches a public link, the calendar feed, an API address or Orbit itself", () => {
    for (const path of ["/r/some-token", "/biosketch/some-token", "/i/some-token", "/i/some-token/search", "/api/calendar/some-token.ics", "/api/cron/orbit-brief", "/auth/callback", "/login", "/invite/abc", "/orbit", "/orbit/people", `/orbit/opportunities/${NOTICE}`]) {
      expect(orbitAddressFor(path), path).toBeNull();
    }
  });

  it("does not take something that only looks like an id", () => {
    expect(orbitAddressFor("/opportunities/search")).toBeNull();
    expect(orbitAddressFor("/investigators/not-an-id")).toBeNull();
    expect(orbitAddressFor(`/opportunities/${NOTICE}/extra/more`)).toBeNull();
  });

  it("shows the classic screen whenever the address asks for it", () => {
    expect(orbitAddressFor("/review", { classic: "1" })).toBeNull();
    expect(orbitAddressFor(`/investigators/${PERSON}`, { classic: "stay" })).toBeNull();
    expect(asksForClassic({ classic: "1" })).toBe(true);
    expect(asksForClassic({ classic: "stay" })).toBe(true);
    expect(asksForClassic({ classic: "" })).toBe(false);
    expect(asksForClassic({})).toBe(false);
    expect(asksForClassic(null)).toBe(false);
  });
});

describe("asking for classic in an address", () => {
  it("adds the marker and keeps what was there", () => {
    expect(classicOnce("/investigators/abc")).toBe("/investigators/abc?classic=1");
    expect(classicStay("/review")).toBe("/review?classic=stay");
    expect(classicOnce("/opportunities?q=rural#top")).toBe("/opportunities?q=rural&classic=1#top");
    expect(classicStay(classicOnce("/review"))).toBe("/review?classic=stay");
  });

  it("makes an address that the rule then leaves alone", () => {
    const params = (href: string) => Object.fromEntries(new URLSearchParams(href.split("?")[1] ?? ""));
    for (const href of [classicOnce("/review"), classicStay("/review"), classicOnce(`/investigators/${PERSON}`)]) expect(orbitAddressFor(href.split("?")[0], params(href))).toBeNull();
  });
});

describe("remembering the choice", () => {
  const ask = (over: Partial<Parameters<typeof classicChoice>[0]>) => classicChoice({ path: "/review", param: null, hasCookie: false, prefetch: false, ...over });

  it("remembers classic when a classic address says stay", () => {
    expect(ask({ param: "stay" })).toBe("stay");
    expect(ask({ path: "/settings", param: "stay" })).toBe("stay");
  });

  it("does not remember one classic page opened on purpose", () => {
    expect(ask({ param: "1" })).toBeNull();
    expect(ask({ path: "/investigators/abc", param: "1" })).toBeNull();
  });

  it("forgets classic when the person opens Orbit again", () => {
    expect(ask({ path: "/orbit", hasCookie: true })).toBe("leave");
    expect(ask({ path: "/orbit/people/abc", hasCookie: true })).toBe("leave");
    expect(ask({ path: "/orbit" })).toBeNull();
  });

  it("changes nothing for an ordinary request", () => {
    expect(ask({})).toBeNull();
    expect(ask({ hasCookie: true })).toBeNull();
    expect(ask({ param: "stay", hasCookie: true })).toBeNull();
    expect(ask({ path: "/orbital", hasCookie: true })).toBeNull();
  });

  it("is never changed by the browser looking ahead", () => {
    expect(ask({ param: "stay", prefetch: true })).toBeNull();
    expect(ask({ path: "/orbit", hasCookie: true, prefetch: true })).toBeNull();
  });

  it("is never changed by an API address", () => {
    expect(ask({ path: "/api/calendar/x.ics", param: "stay" })).toBeNull();
  });
});

/** Every file under a folder. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("links that carry the choice", () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
  /** Every `<Link ...>` opening tag in a file. */
  const links = (source: string) => source.match(/<Link\b[^>]*>/g) ?? [];

  it("are never prefetched, so looking at a page cannot make the choice", () => {
    const shell = links(read("src/components/orbit/orbit-shell.tsx")).filter((l) => l.includes("CLASSIC_STAY_HREF"));
    expect(shell.length).toBeGreaterThan(0);
    for (const l of shell) expect(l).toMatch(/prefetch=\{(false|isDefault \? false : undefined)\}/);
    const menu = links(read("src/components/orbit/orbit-more-menu.tsx"));
    expect(menu.length).toBe(2);
    for (const l of menu) expect(l).toContain("prefetch={false}");
    // The only other place the value is written is the shell's own constant.
    const writers = files(join(process.cwd(), "src")).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(".test.") && /classicStay\(/.test(readFileSync(f, "utf8"))).map((f) => f.slice(process.cwd().length + 1)).sort();
    expect(writers).toEqual(["src/components/orbit/orbit-shell.tsx"]);
  });

  it("and neither is the classic navigation's link to Orbit", () => {
    const sidebar = links(read("src/components/layout/app-shell-sidebar.tsx")).filter((l) => l.includes("ORBIT_ROOT"));
    expect(sidebar.length).toBe(1);
    expect(sidebar[0]).toContain("prefetch={false}");
    expect(read("src/components/layout/mobile-tab-bar.tsx")).toContain("prefetch={m.href === ORBIT_ROOT ? false : undefined}");
  });
});

describe("which classic pages take part", () => {
  const APP = join(process.cwd(), "src/app/(app)");
  const callers = files(APP).filter((f) => f.endsWith("page.tsx") && readFileSync(f, "utf8").includes("leadToOrbit(")).map((f) => f.slice(APP.length).replace(/\/page\.tsx$/, "")).sort();

  it("is exactly the six pages Orbit has a page for", () => {
    expect(callers).toEqual(["/investigators", "/investigators/[id]", "/opportunities", "/opportunities/[id]", "/outreach", "/review"]);
  });

  it("each asks before it loads anything, with its own address and whatever the address carried", () => {
    for (const route of callers) {
      const source = readFileSync(join(APP, route, "page.tsx"), "utf8");
      const body = source.slice(source.indexOf("export default async function"));
      const call = body.indexOf("await leadToOrbit(");
      const firstAwait = body.indexOf("await ");
      expect(call, route).toBe(firstAwait);
      const args = body.slice(call, body.indexOf(");", call));
      expect(args, route).toContain(route.replace("/[id]", ""));
      expect(args, route).toContain("searchParams");
    }
  });

  it("is no page outside the signed-in classic screens", () => {
    const elsewhere = ["src/app/(public)", "src/app/(bare)", "src/app/(orbit-public)", "src/app/(orbit)", "src/app/api", "src/app/auth", "src/app/login"].flatMap((d) => files(join(process.cwd(), d))).filter((f) => /\.(ts|tsx)$/.test(f) && readFileSync(f, "utf8").includes("leadToOrbit"));
    expect(elsewhere).toEqual([]);
  });

  it("keeps the public links public", () => {
    for (const path of ["/r/abc", "/biosketch/abc", "/i/abc"]) expect(isPublicPath(path), path).toBe(true);
  });
});
