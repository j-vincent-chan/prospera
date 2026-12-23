import { afterEach, describe, expect, it, vi } from "vitest";
import { fixturesEnabled, fixturesRefusal, fixturesRequested, orbitFixtures } from "@/lib/orbit/fixtures/mode";

describe("fixtures mode", () => {
  it("is off unless ORBIT_FIXTURES is exactly 1", () => {
    for (const value of [undefined, "", "0", "true", "yes", " 1", "1 "]) {
      expect(fixturesRequested({ ORBIT_FIXTURES: value, NODE_ENV: "development" }), String(value)).toBe(false);
      expect(fixturesEnabled({ ORBIT_FIXTURES: value, NODE_ENV: "development" }), String(value)).toBe(false);
    }
  });

  it("is on in development and in tests", () => {
    expect(fixturesEnabled({ ORBIT_FIXTURES: "1", NODE_ENV: "development" })).toBe(true);
    expect(fixturesEnabled({ ORBIT_FIXTURES: "1", NODE_ENV: "test" })).toBe(true);
    expect(fixturesEnabled({ ORBIT_FIXTURES: "1" })).toBe(true);
  });

  it("is impossible in a production build", () => {
    const env = { ORBIT_FIXTURES: "1", NODE_ENV: "production" };
    expect(fixturesEnabled(env)).toBe(false);
    expect(fixturesRefusal(env)).toMatch(/production/);
  });

  it("is impossible on Vercel, whatever NODE_ENV says", () => {
    for (const NODE_ENV of ["development", "test", "production", undefined]) {
      const env = { ORBIT_FIXTURES: "1", NODE_ENV, VERCEL: "1" };
      expect(fixturesEnabled(env), String(NODE_ENV)).toBe(false);
      expect(fixturesRefusal(env), String(NODE_ENV)).not.toBeNull();
    }
  });

  it("gives no refusal when nobody asked", () => {
    expect(fixturesRefusal({ NODE_ENV: "production", VERCEL: "1" })).toBeNull();
    expect(fixturesRefusal({ ORBIT_FIXTURES: "1", NODE_ENV: "development" })).toBeNull();
  });
});

describe("orbitFixtures (the running process)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("follows the process environment", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("ORBIT_FIXTURES", "");
    expect(orbitFixtures()).toBe(false);
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(orbitFixtures()).toBe(true);
  });

  it("refuses in production and on Vercel, and warns instead of failing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(orbitFixtures()).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", "1");
    expect(orbitFixtures()).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});
