/**
 * What an opened row reads: the first sentence of a stored reading, with the
 * person's name in it, and nothing where there is none. Everyone is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ fixtures: true, readings: new Map<string, unknown>(), asked: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<object>()), cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/orbit/context", () => ({ getOrbitContext: async () => ({ fixtures: at.fixtures, team: { id: "team" } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/fit/flag", async (orig) => ({ ...(await orig<object>()), loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/orbit/landscape/load", () => ({ readDirectory: async () => ({ people: [{ id: "00000000-0000-4000-8000-00000000000a", fullName: "Person A" }] }) }));
vi.mock("@/lib/orbit/opportunity/load", () => ({ loadReadings: async (...args: unknown[]) => (at.asked.push(args.slice(1)), at.readings) }));

import { loadAheadReadingsAction } from "@/app/actions/orbit-insights-actions";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";

const notice = FIXTURE_NOTICES.find((n) => n.key === "tolerance")!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
beforeEach(() => Object.assign(at, { fixtures: true, readings: new Map(), asked: [] }));

describe("the readings of an opened row", () => {
  it("gives one sentence each, with the name, for the people asked about only", async () => {
    expect(await loadAheadReadingsAction({ opportunityId: notice, people: [person("maya"), person("omar")] })).toEqual({ ok: true, readings: { [person("maya")]: "Maya Chen is a strong candidate and worth contacting." } });
  });
  it("uses the notice page's reader on a live team, and leaves out who has none", async () => {
    at.fixtures = false;
    at.readings = new Map([[A, { answer: "{first} fits. More follows.", summary: "", stronger_if: "", weaker_if: "", ask_first: "", next_steps: "", reasons: [], caveats: [] }]]);
    expect(await loadAheadReadingsAction({ opportunityId: notice, people: [A, B] })).toEqual({ ok: true, readings: { [A]: "Person A fits." } });
    expect(at.asked).toEqual([[notice, [A, B], "fit-v3"]]);
  });
  it("refuses what is not a notice", async () => {
    expect((await loadAheadReadingsAction({ opportunityId: "x", people: [A] })).ok).toBe(false);
    expect((await loadAheadReadingsAction({ opportunityId: notice, people: [] })).ok).toBe(false);
  });
});
