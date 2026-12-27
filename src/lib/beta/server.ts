/**
 * The private beta's reads and writes that need the server: the service
 * role, the request's session, and the key the rate limiter hashes with.
 *
 * `beta_access` and the tables beside it have no policy and no grant to a
 * signed-in person, so nothing here can be reached from a browser.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { toAccessState, type AccessState } from "@/lib/beta/gate";
import { keyedHash } from "@/lib/beta/public-request";
import type { WaitlistDeps } from "@/lib/beta/waitlist-request";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

/** The caller's standing, asked of the database with the caller's own session. `error` when it could not be asked. */
export async function readAccessState(session: SupabaseClient): Promise<AccessState> {
  const { data, error } = await session.rpc("beta_access_check");
  return error ? "error" : toAccessState(data);
}

/**
 * The key the rate limiter hashes a caller's address with. It only has to be
 * a secret that never leaves the server, so the service-role key does, and no
 * new variable is needed. Null where there is none (a build with no
 * environment), and then nothing is counted or stored.
 */
function hashSecret(): string | null {
  return process.env.BETA_HASH_SECRET?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
}

/** Counts a request against a limit. Null when the count could not be made. */
export async function rateLimit(db: SupabaseClient, bucket: string, key: string, max: number, windowSeconds: number): Promise<boolean | null> {
  const { data, error } = await db.rpc("beta_rate_limit_hit", { p_bucket: bucket, p_key: key, p_max: max, p_window_seconds: windowSeconds });
  return error || typeof data !== "boolean" ? null : data;
}

/** What the waitlist endpoint needs, against the real database. Null when the server has no service role. */
export function waitlistDeps(): WaitlistDeps | null {
  const db = createServiceRoleClient();
  const secret = hashSecret();
  if (!db || !secret) return null;
  return {
    hash: (value) => keyedHash(value, secret),
    rateLimit: (bucket, key, max, windowSeconds) => rateLimit(db, bucket, key, max, windowSeconds),
    join: async (email) => {
      const { error } = await db.rpc("beta_waitlist_join", { p_email: email });
      return !error;
    },
  };
}

export { hashSecret };
