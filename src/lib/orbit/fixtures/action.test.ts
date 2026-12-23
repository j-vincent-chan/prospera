import { afterEach, describe, expect, it, vi } from "vitest";
import { fixturesResult, isFixturesResult, orbitAction } from "@/lib/orbit/fixtures/action";

describe("an Orbit action in fixtures mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("answers fixtures mode and never runs", async () => {
    const run = vi.fn(async (id: string) => ({ ok: true as const, id }));
    const result = await orbitAction(run, () => true)("a");
    expect(run).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(isFixturesResult(result)).toBe(true);
  });

  it("runs as written when fixtures mode is off", async () => {
    const run = vi.fn(async (id: string, n: number) => ({ ok: true as const, id, n }));
    const result = await orbitAction(run, () => false)("a", 2);
    expect(run).toHaveBeenCalledWith("a", 2);
    expect(result).toEqual({ ok: true, id: "a", n: 2 });
    expect(isFixturesResult(result)).toBe(false);
  });

  it("follows the process environment by default, and is refused in production", async () => {
    const run = vi.fn(async () => ({ ok: true as const }));
    const action = orbitAction(run);
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(isFixturesResult(await action())).toBe(true);
    expect(run).not.toHaveBeenCalled();

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("NODE_ENV", "production");
    expect(await action()).toEqual({ ok: true });
    expect(run).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("tells a fixtures answer from an ordinary failure", () => {
    expect(isFixturesResult({ ok: false, error: "Sign in to continue." })).toBe(false);
    expect(isFixturesResult({ ok: true, fixtures: true })).toBe(false);
    expect(isFixturesResult(null)).toBe(false);
  });

  it("hands out a fresh answer each time", () => {
    const a = fixturesResult();
    a.error = "changed";
    expect(fixturesResult().error).toBe("Fixtures mode. Nothing was saved or sent.");
  });
});
