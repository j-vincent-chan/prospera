import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next-path";

describe("safeNextPath", () => {
  it("keeps an ordinary address inside Prospera exactly as it was given", () => {
    for (const path of [
      "/review",
      "/",
      "/invite/abc123",
      "/settings?password=reset",
      "/opportunities/5f0c?tab=fit&sort=deadline#notes",
      "/orbit/people/jane-doe",
      "/search?q=a%20b",
      "/a/b/../c",
      "/path/with%5Cencoded-backslash",
      "/path?next=https://elsewhere.example",
    ]) {
      expect(safeNextPath(path)).toBe(path);
    }
  });

  it("falls back when there is nothing to go to", () => {
    expect(safeNextPath(null)).toBe("/review");
    expect(safeNextPath(undefined)).toBe("/review");
    expect(safeNextPath("")).toBe("/review");
    expect(safeNextPath(["/review"])).toBe("/review");
    expect(safeNextPath(42)).toBe("/review");
  });

  it("uses the fallback it is given", () => {
    expect(safeNextPath(null, "/login")).toBe("/login");
    expect(safeNextPath("//elsewhere.example", "/login")).toBe("/login");
    expect(safeNextPath("/invite/abc", "/login")).toBe("/invite/abc");
  });

  it("refuses another site written as an address", () => {
    for (const elsewhere of [
      "https://elsewhere.example",
      "http://elsewhere.example/review",
      "//elsewhere.example",
      "//elsewhere.example/review",
      "elsewhere.example",
      "review",
      "javascript:alert(1)",
      "data:text/html,hello",
      "mailto:someone@elsewhere.example",
      " /review",
    ]) {
      expect(safeNextPath(elsewhere)).toBe("/review");
    }
  });

  it("refuses a backslash, which a browser reads as a slash", () => {
    for (const elsewhere of ["/\\elsewhere.example", "/\\/elsewhere.example", "\\\\elsewhere.example", "/review\\..\\x", "/a?b=\\c"]) {
      expect(safeNextPath(elsewhere)).toBe("/review");
    }
  });

  it("refuses control characters, which a browser drops before reading the address", () => {
    for (const elsewhere of ["/\t/elsewhere.example", "/\n/elsewhere.example", "/\r/elsewhere.example", "/review\u0000", "/re\u007fview", "\t//elsewhere.example"]) {
      expect(safeNextPath(elsewhere)).toBe("/review");
    }
  });

  it("refuses an address too long to be one of the app's", () => {
    expect(safeNextPath(`/${"a".repeat(2047)}`)).toBe(`/${"a".repeat(2047)}`);
    expect(safeNextPath(`/${"a".repeat(2048)}`)).toBe("/review");
  });

  it("returns only addresses a browser keeps on the same site", () => {
    const site = "https://prospera.example";
    const tried = [
      "/review",
      "/\\elsewhere.example",
      "//elsewhere.example",
      "/\t/elsewhere.example",
      "/a/../../..//elsewhere.example",
      "/.//elsewhere.example",
      "/;//elsewhere.example",
      "/%2F%2Felsewhere.example",
      "/%5Celsewhere.example",
      "/@elsewhere.example",
      "/:80",
      "/?//elsewhere.example",
      "/#//elsewhere.example",
    ];
    for (const raw of tried) {
      const kept = safeNextPath(raw);
      expect(new URL(kept, site).origin).toBe(site);
      expect(new URL(`${site}${kept}`).origin).toBe(site);
    }
  });
});

/** Every source file under `dir`, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("the pages and routes that take a `next`", () => {
  const files = sources(join(process.cwd(), "src"));
  const read = (path: string) => readFileSync(path, "utf8");

  it("all decide with safeNextPath", () => {
    for (const path of [
      "src/app/auth/callback/route.ts",
      "src/app/auth/confirm/route.ts",
      "src/app/auth/continue/page.tsx",
      "src/app/auth/sign-out/route.ts",
      "src/app/(entry)/set-password/page.tsx",
      "src/app/actions/auth.ts",
      "src/app/login/page.tsx",
      "src/lib/supabase/middleware.ts",
    ]) {
      expect(read(join(process.cwd(), path)), path).toContain("safeNextPath(");
    }
  });

  it("no file checks an address by hand any more", () => {
    const byHand = files.filter((path) => !path.endsWith("safe-next-path.ts") && /startsWith\((["'])\/\/\1\)/.test(read(path)));
    expect(byHand.map((path) => path.slice(process.cwd().length + 1))).toEqual([]);
  });
});
