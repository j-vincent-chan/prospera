/**
 * The pages behind a personal link (investigator plan, step 10),
 * as they are drawn: every address stays on the link, nothing leads into the
 * strategists' app, and a link that opens nothing says one thing. Everyone
 * here is invented.
 */
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ path: "" }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn, Suspense: ({ fallback, children }: { fallback: unknown; children: { type?: { name?: string } } }) => (children?.type?.name === "TimeWithGrants" ? fallback : children) }));
vi.mock("server-only", () => ({}));
vi.mock("next/font/google", () => new Proxy({}, { get: () => () => ({ variable: "f", className: "f" }), has: () => true }));
vi.mock("@/app/(orbit)/orbit/fonts", () => ({ orbitFontVariables: "" }));
vi.mock("@/app/(orbit)/orbit/orbit.css", () => ({}));
vi.mock("@/app/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => at.path,
  useSearchParams: () => new URLSearchParams(),
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw Object.assign(new Error(`REDIRECT ${to}`), { digest: `NEXT_REDIRECT;${to}` }); },
}));

import LinkLayout from "@/app/(orbit-public)/i/[token]/layout";
import Today from "@/app/(orbit-public)/i/[token]/page";
import Pursuits from "@/app/(orbit-public)/i/[token]/pursuits/page";
import Overview from "@/app/(orbit-public)/i/[token]/overview/page";
import Search from "@/app/(orbit-public)/i/[token]/search/page";
import Opportunities from "@/app/(orbit-public)/i/[token]/opportunities/page";
import Opportunity from "@/app/(orbit-public)/i/[token]/opportunities/[id]/page";
import { FIXTURE_LINK_TOKEN as TOKEN } from "@/lib/orbit/fixtures/investigator";

const NOTICE = "00000000-0000-4000-8000-000000000101";
const BASE = `/i/${TOKEN}`;
beforeEach(() => {
  vi.stubEnv("ORBIT_FIXTURES", "1");
  vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
});
afterEach(() => vi.unstubAllEnvs());

async function draw(path: string, page: Promise<ReactElement>, token = TOKEN): Promise<string> {
  at.path = path;
  // The chart's grants are streamed in after it. Here its first drawing, without them, stands.
  return renderToString((await LinkLayout({ params: { token }, children: await page })) as ReactElement).replace(/<!-- -->/g, "");
}
const p = { token: TOKEN };
const PAGES: Array<[string, string, () => Promise<ReactElement>]> = [
  ["Today", BASE, () => Today({ params: p, searchParams: { talk: "1", plan: "1" } })],
  ["All opportunities", BASE, () => Today({ params: p, searchParams: { plan: "1", view: "all" } })],
  ["one opportunity", `${BASE}/opportunities/${NOTICE}`, () => Opportunity({ params: { ...p, id: NOTICE }, searchParams: { talk: "1" } })],
  ["Pursuing", BASE, () => Today({ params: p, searchParams: { talk: "1", view: "pursuing" } })],
  ["Overview", `${BASE}/overview`, () => Overview({ params: p })],
];

describe("behind a personal link", () => {
  it.each(PAGES)("%s keeps every address on the link", async (_name, path, page) => {
    const html = await draw(path, page());
    const hrefs = Array.from(html.matchAll(/href="([^"]*)"/g)).map((m) => m[1]!).filter((h) => h.startsWith("/"));
    expect(hrefs.length).toBeGreaterThan(4);
    for (const h of hrefs) expect(h).toMatch(new RegExp(`^${BASE}(/|\\?|#|$)`));
    expect(html).not.toMatch(/Strategist view|Sign out|Switch view/);
    expect(html).toContain("Not Maya Chen? This isn’t me");
    expect(html).toContain("aria-current=\"page\"");
  });

  it("an answer link from the brief leads to the opportunity with the answer chosen", async () => {
    await expect(Today({ params: p, searchParams: { o: NOTICE, a: "interested" } })).rejects.toThrow(`REDIRECT ${BASE}/opportunities/${NOTICE}?a=interested`);
    // The list and Pursuits were pages of their own. Their addresses, and Search's, lead to New Opportunities' lists.
    await expect(Search({ params: p })).rejects.toThrow(`REDIRECT ${BASE}?view=all`);
    await expect(Opportunities({ params: p })).rejects.toThrow(`REDIRECT ${BASE}?view=all`);
    await expect(Pursuits({ params: p })).rejects.toThrow(`REDIRECT ${BASE}?view=pursuing`);
  });

  it("a link that opens nothing, and a page that is not theirs, say the same", async () => {
    const wrong = "x".repeat(43);
    const none = await draw(`/i/${wrong}`, Today({ params: { token: wrong } }), wrong);
    expect(none).toContain("This link does not open anything.");
    expect(none).not.toMatch(/Maya|This isn’t me|<nav/);
    expect(await draw(`${BASE}/opportunities/nope`, Opportunity({ params: { ...p, id: "nope" } }))).toContain("This link does not open anything.");
  });
});
