import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

/** The pages on the way in, and the layout each one is drawn inside. */
const PAGES: Record<string, string> = {
  "src/app/login/page.tsx": "src/app/login/layout.tsx",
  "src/app/(entry)/set-password/page.tsx": "src/app/(entry)/layout.tsx",
  "src/app/(entry)/invite/[token]/page.tsx": "src/app/(entry)/layout.tsx",
  "src/app/(entry)/join/[slug]/[token]/page.tsx": "src/app/(entry)/layout.tsx",
  "src/app/auth/continue/page.tsx": "src/app/auth/continue/layout.tsx",
  "src/app/(bare)/onboarding/page.tsx": "src/app/(bare)/layout.tsx",
};

describe("the pages on the way in", () => {
  it("are each drawn in the dark frame, with Orbit's stylesheet loaded", () => {
    for (const [page, layout] of Object.entries(PAGES)) {
      expect(existsSync(join(process.cwd(), page)), page).toBe(true);
      const source = read(layout);
      expect(source, layout).toContain("<EntryFrame");
      // The frame's colors are variables this stylesheet sets; without it the page is unstyled.
      expect(source, layout).toMatch(/import "[./]*\/\(orbit\)\/orbit\/orbit\.css";/);
    }
  });

  it("use none of the light screens' controls", () => {
    const sources = [...Object.keys(PAGES), "src/components/onboarding/set-password-client.tsx", "src/components/onboarding/invite-sign-in-client.tsx", "src/components/onboarding/onboarding-client.tsx", "src/components/entry/entry-frame.tsx"];
    for (const path of sources) expect(read(path), path).not.toContain("@/components/ui/");
  });

  it("are not also left behind in the light frames, where the same address would be defined twice", () => {
    for (const path of ["src/app/(bare)/set-password", "src/app/(bare)/invite", "src/app/(bare)/join", "src/app/(public)/auth"]) expect(existsSync(join(process.cwd(), path)), path).toBe(false);
  });

  it("mount Orbit's toast where a page raises one, with the fonts it needs outside the frame", () => {
    const layout = read("src/app/(bare)/layout.tsx");
    expect(layout).toContain("<OrbitSurfaceProvider fontVariables={orbitFontVariables}>");
    expect(layout.indexOf("<OrbitSurfaceProvider")).toBeLessThan(layout.indexOf("<OrbitToastProvider>"));
    const onboarding = read("src/components/onboarding/onboarding-client.tsx");
    expect(onboarding).toContain("useOrbitToast()");
    expect(onboarding).not.toContain("useToast()");
  });

  it("give a button that is sometimes a link its own hover color", () => {
    // Orbit's stylesheet gives a hovered link its parent's color unless a class names one.
    const styles = read("src/components/entry/styles.ts");
    expect(styles).toContain("text-orbit-act-ink hover:text-orbit-act-ink");
    expect(styles).toContain("hover:text-orbit-ink");
  });
});
