/**
 * Where "My record" was. The address hands the visit on like every other
 * address under a link, whatever the setting, and the pages lead it to
 * Grants. Whether a record can be corrected there is the setting's to say
 * (`me-pages.tsx`). Everyone here is invented.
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
  it.each([[false], [true]])("hands the visit to the link's pages, with the setting %s", async (on) => {
    world.on = on;
    const out = await html();
    expect(out).toContain("<h1>record</h1>");
    expect(world.opened).toBe(1);
  });
});
