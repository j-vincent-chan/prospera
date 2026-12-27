import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { selfDeclaredFormFromRow } from "@/lib/fit/self-declared";
import { SelfDeclaredFields } from "./self-declared-fields";

const value = selfDeclaredFormFromRow({ self_declared_axes: null, aspirations: null, do_not_suggest: null });
const draw = (tone?: "day" | "night") => renderToStaticMarkup(<SelfDeclaredFields value={value} onChange={() => {}} tone={tone} />);
/** The words on the page, without the markup around them. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("SelfDeclaredFields", () => {
  it("draws the light form in the light screens' classes when no tone is named", () => {
    const html = draw();
    expect(html).toContain("accent-navy");
    expect(html).toContain("text-ink");
    expect(html).not.toContain("orbit-");
    expect(draw("day")).toBe(html);
  });

  it("draws the dark form in Orbit's classes only", () => {
    const html = draw("night");
    expect(html).toContain("accent-[rgb(var(--orbit-act))]");
    for (const light of ["accent-navy", "text-ink", "border-line", "text-dense", "text-meta", "bg-card"]) expect(html, light).not.toContain(light);
  });

  it("asks the same questions in the same words either way", () => {
    expect(words(draw("night"))).toBe(words(draw("day")));
  });

  it("keeps every control in both: the same radios, tick boxes and one text box", () => {
    const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
    for (const re of [/type="radio"/g, /type="checkbox"/g, /<textarea/g]) expect(count(draw("night"), re), String(re)).toBe(count(draw("day"), re));
    expect(count(draw("night"), /type="radio"/g)).toBeGreaterThan(0);
  });
});
