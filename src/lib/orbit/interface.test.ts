import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TEAM_INTERFACE, isTeamInterface, loadTeamInterface, orbitIsDefault, orbitIsOn, TEAM_INTERFACES } from "@/lib/orbit/interface";

/** A client whose one `teams` read answers with `result`, recording what was asked. */
function db(result: { data: unknown; error: { message: string } | null }) {
  const asked: { table?: string; columns?: string; id?: string } = {};
  const client = {
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (_column: string, id: string) => ({
          maybeSingle: async () => {
            Object.assign(asked, { table, columns, id });
            return result;
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { client, asked };
}

afterEach(() => vi.restoreAllMocks());

describe("the interface switch", () => {
  it("has three values, and classic is the default", () => {
    expect(TEAM_INTERFACES).toEqual(["classic", "orbit_preview", "orbit"]);
    expect(DEFAULT_TEAM_INTERFACE).toBe("classic");
    expect(isTeamInterface("orbit_preview")).toBe(true);
    expect(isTeamInterface("orbit")).toBe(true);
    expect(isTeamInterface("Orbit")).toBe(false);
    expect(isTeamInterface(null)).toBe(false);
  });

  it("opens Orbit for the preview and for the default, and never for classic", () => {
    expect(orbitIsOn("orbit_preview")).toBe(true);
    expect(orbitIsOn("orbit")).toBe(true);
    expect(orbitIsOn("classic")).toBe(false);
  });

  it("makes Orbit the default for one value only", () => {
    expect(orbitIsDefault("orbit")).toBe(true);
    expect(orbitIsDefault("orbit_preview")).toBe(false);
    expect(orbitIsDefault("classic")).toBe(false);
  });
});

describe("loadTeamInterface", () => {
  it("reads the team's own row", async () => {
    const { client, asked } = db({ data: { interface: "orbit_preview" }, error: null });
    expect(await loadTeamInterface(client, "team-1")).toBe("orbit_preview");
    expect(asked).toEqual({ table: "teams", columns: "interface", id: "team-1" });
  });

  it("is classic with no team, and asks nothing", async () => {
    const { client, asked } = db({ data: { interface: "orbit_preview" }, error: null });
    expect(await loadTeamInterface(client, null)).toBe("classic");
    expect(await loadTeamInterface(client, undefined)).toBe("classic");
    expect(asked).toEqual({});
  });

  it("reads the value that makes Orbit the default", async () => {
    const { client } = db({ data: { interface: "orbit" }, error: null });
    expect(await loadTeamInterface(client, "team-1")).toBe("orbit");
  });

  it("is classic for an unknown team and for a value outside the list", async () => {
    expect(await loadTeamInterface(db({ data: null, error: null }).client, "team-1")).toBe("classic");
    expect(await loadTeamInterface(db({ data: { interface: "orbit_everywhere" }, error: null }).client, "team-1")).toBe("classic");
    expect(await loadTeamInterface(db({ data: { interface: null }, error: null }).client, "team-1")).toBe("classic");
  });

  it("is classic, quietly, on a database without the column", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const message of ["column teams.interface does not exist", "Could not find the 'interface' column of 'teams' in the schema cache"]) {
      expect(await loadTeamInterface(db({ data: null, error: { message } }).client, "team-1")).toBe("classic");
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("is classic on any other failure, and says so in the log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await loadTeamInterface(db({ data: null, error: { message: "connection reset" } }).client, "team-1")).toBe("classic");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
