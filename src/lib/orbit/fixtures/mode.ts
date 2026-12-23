/**
 * Fixtures mode (Orbit plan, PR 1): `ORBIT_FIXTURES=1` makes Orbit's loaders
 * return invented people and makes every Orbit action answer "fixtures mode"
 * without touching a database. It is how an Orbit screen is looked at while
 * it is being built, because `.env.local` may point at the production
 * database and a send there emails real faculty.
 *
 * It must be impossible in production. Two refusals, either one enough:
 * `NODE_ENV === "production"` (every `next build` and `next start`) and any
 * `VERCEL` value (every Vercel deployment, previews included). Refused means
 * off: the app behaves as if the variable were not set.
 *
 * The variable has one accepted value, the string "1". A typo or "true" is
 * off, so nobody turns it on by accident.
 */
import { isOrbitPath } from "@/lib/orbit/paths";

export type FixturesEnv = {
  ORBIT_FIXTURES?: string | undefined;
  NODE_ENV?: string | undefined;
  VERCEL?: string | undefined;
};

/** Pure. Whether the environment asks for fixtures mode. */
export const fixturesRequested = (env: FixturesEnv): boolean => env.ORBIT_FIXTURES === "1";

/** Pure. Why a request for fixtures mode is refused; null when it is allowed, or was not asked for. */
export function fixturesRefusal(env: FixturesEnv): string | null {
  if (!fixturesRequested(env)) return null;
  if (env.NODE_ENV === "production") return "ORBIT_FIXTURES is ignored in a production build.";
  if (env.VERCEL) return "ORBIT_FIXTURES is ignored on Vercel.";
  return null;
}

/** Pure. Fixtures mode is on: asked for, and not refused. */
export const fixturesEnabled = (env: FixturesEnv): boolean => fixturesRequested(env) && fixturesRefusal(env) === null;

/**
 * Pure. Whether the session middleware lets a request through without a
 * sign-in or a Supabase client: an Orbit address, or an investigator's
 * own page (`/i/<token>`), in fixtures mode. Refused
 * in production and on Vercel like the mode itself, so there this is false
 * for every path and `/orbit` stays behind sign-in.
 */
export function skipsSessionForFixtures(path: string, env: FixturesEnv): boolean {
  return fixturesEnabled(env) && (isOrbitPath(path) || path.startsWith("/i/"));
}

let warned = false;

/**
 * Fixtures mode for the running process. Each variable is read by its own
 * name: the session middleware calls this on the edge runtime, where
 * `process.env` cannot be passed around or indexed by a computed key.
 * Server only; a client component is told through a prop.
 */
export function orbitFixtures(): boolean {
  const env: FixturesEnv = { ORBIT_FIXTURES: process.env.ORBIT_FIXTURES, NODE_ENV: process.env.NODE_ENV, VERCEL: process.env.VERCEL };
  const refusal = fixturesRefusal(env);
  if (refusal && !warned) {
    warned = true;
    console.warn(`[orbit] ${refusal}`);
  }
  return fixturesEnabled(env);
}

/** What an Orbit action answers in fixtures mode, and what the shell's banner says. */
export const FIXTURES_ACTION_MESSAGE = "Fixtures mode. Nothing was saved or sent.";
export const FIXTURES_BANNER = "Fixtures mode. Every person, opportunity and date here is invented, and nothing is saved or sent.";
