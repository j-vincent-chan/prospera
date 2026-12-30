/**
 * The page's own setting. Off, the address opens nothing and nothing is
 * read: no link is resolved, so a caller cannot even learn whether a token
 * is good. Everyone here is invented.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ on: false, opened: 0 }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/orbit/record/on", () => ({ recordOn: () => world.on, recordSendOn: () => false }));
vi.mock("@/components/orbit/investigator/link-page", () => ({ linkPage: async (_token: string, parts: string[]) => ((world.opened += 1), <h1>{parts.join("/")}</h1>) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import RecordPage from "@/app/(orbit-public)/i/[token]/record/page";

const TOKEN = "t".repeat(43);
const html = async () => renderToStaticMarkup(await RecordPage({ params: { token: TOKEN } }));

beforeEach(() => {
  world.on = false;
  world.opened = 0;
});

describe("/i/<token>/record", () => {
  it("opens nothing, and resolves no link, while the setting is off", async () => {
    const out = await html();
    expect(out).toContain("This link does not open anything.");
    expect(world.opened).toBe(0);
  });

  it("is the page once the setting is on", async () => {
    world.on = true;
    const out = await html();
    expect(out).toContain("<h1>record</h1>");
    expect(world.opened).toBe(1);
  });
});
