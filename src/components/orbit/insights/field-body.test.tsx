import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fixtureBriefingFacts, type InsightsCase } from "@/lib/orbit/fixtures/insights";
import type { FieldRequest } from "@/lib/orbit/insights/field";
import { buildField } from "@/lib/orbit/insights/field-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/orbit/landscape", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/actions/orbit-insights-actions", () => ({ settleFinding: vi.fn(), undoSettled: vi.fn(), markSeen: vi.fn() }));

import { FieldBody } from "@/components/orbit/insights/field-body";

const view = (request: Partial<FieldRequest> = {}, show: InsightsCase | null = null) => buildField(fixtureBriefingFacts({ community: null, show, watched: null }), { lens: null, field: null, ...request });
const html = (v: ReturnType<typeof view>) => renderToStaticMarkup(<FieldBody view={v} />);
const count = (s: string, what: RegExp) => (s.match(what) ?? []).length;

describe("the Field on screen", () => {
  it("lists every field once by name with its counts, beside a picture hidden from a screen reader", () => {
    const v = view();
    const out = html(v);
    expect(count(out, /<th scope="row"/g)).toBe(v.tiles.length);
    expect(count(out, /<svg /g)).toBe(count(out, /<svg aria-hidden="true"/g));
    expect(count(out, /data-line="runup"/g)).toBe(v.tiles.length);
    expect(out).toContain("Position has no meaning.");
  });
  it("shows one field in full, with a mark for each person and notice, and more on request", () => {
    const v = view({ field: "infection" });
    const { detail } = v.chosen!;
    const section = html(v).match(/<section aria-labelledby="chosen-field"[\s\S]*?How this field is defined/)![0];
    expect(count(section, /data-person=/g)).toBe(detail.people.length);
    expect(count(section, /data-notice=/g)).toBe(detail.notices.length);
    expect(section).toContain(`Show more, ${detail.notices.length - 25} left`);
    for (const p of detail.people) expect(section).toContain(p.name);
  });
  it("says a count of asks is not known, rather than none", () => {
    expect(html(view({}, "no-standing"))).toContain("Not known");
    expect(html(view())).not.toContain("Not known");
  });
  it("shows bridges as rows", () => {
    const out = html(view({ lens: "bridges" }, "bridges"));
    expect(out).toContain("Show the pairs");
    expect(out).toContain('aria-expanded="false"');
  });
});
