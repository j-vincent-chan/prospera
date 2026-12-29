/**
 * The two switches of "Your record" (profile redesign, step 7).
 *
 *   - `ORBIT_PROFILE_RECORD=1` shows the page, and lays a person's
 *     corrections over their record on the office's profile. Off by
 *     default: with it unset there is no such page, nothing links to it,
 *     and no correction is read or kept. Fixtures mode shows it, so that it
 *     can be looked at.
 *   - `ORBIT_RECORD_SEND=1` sends corrections on to Atlas. It also needs the
 *     address of Atlas's way in for corrections (`atlas-send.ts`). Off by
 *     default, and it stays off until Atlas can receive them: a correction
 *     is kept by Prospera in the meantime and waits to be sent.
 */
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";

export const RECORD_ENV = "ORBIT_PROFILE_RECORD";
export const RECORD_SEND_ENV = "ORBIT_RECORD_SEND";
/** The address of Atlas's way in for corrections: a login that can add a correction and do nothing else. Never the read-only login's address. */
export const RECORD_SEND_URL_ENV = "ATLAS_CORRECTIONS_DATABASE_URL";

/** Whether the page exists here. */
export const recordOn = (env: Record<string, string | undefined> = process.env, fixtures: boolean = orbitFixtures()): boolean => fixtures || env[RECORD_ENV] === "1";

/** Whether corrections are sent on to Atlas. Never in fixtures mode. */
export const recordSendOn = (env: Record<string, string | undefined> = process.env, fixtures: boolean = orbitFixtures()): boolean => !fixtures && env[RECORD_ENV] === "1" && env[RECORD_SEND_ENV] === "1" && Boolean(env[RECORD_SEND_URL_ENV]?.trim());
