/**
 * How an Orbit server action behaves in fixtures mode: it answers
 * "fixtures mode" and stops. The check runs before the action's own guard, so
 * no session is read, no client is made and no row is touched. A screen shows
 * the answer's `error` the way it shows any refusal.
 *
 * Every Orbit action is built with `orbitAction`, so the check cannot be
 * forgotten in one of them:
 *
 *   export const shortlist = orbitAction(async (input: Input): Promise<Result> => { … });
 */
import { FIXTURES_ACTION_MESSAGE, orbitFixtures } from "@/lib/orbit/fixtures/mode";

export type FixturesResult = { ok: false; fixtures: true; error: string };

/** A fresh answer each time, so a caller that edits what it was handed changes nothing for the next. */
export const fixturesResult = (): FixturesResult => ({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });

/** Pure. Whether an action's answer is the fixtures-mode refusal, and not a failure of the action itself. */
export function isFixturesResult(result: unknown): result is FixturesResult {
  return typeof result === "object" && result !== null && (result as { fixtures?: unknown }).fixtures === true && (result as { ok?: unknown }).ok === false;
}

/**
 * Wraps an Orbit server action. In fixtures mode the wrapped action is never
 * called. `fixtures` is a parameter only so a test can set it.
 */
export function orbitAction<Args extends unknown[], Result>(run: (...args: Args) => Promise<Result>, fixtures: () => boolean = orbitFixtures): (...args: Args) => Promise<Result | FixturesResult> {
  return async (...args: Args) => (fixtures() ? fixturesResult() : run(...args));
}
