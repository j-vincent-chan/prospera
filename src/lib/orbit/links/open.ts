/**
 * Opening a personal link, for the page and for its actions alike. Server
 * only.
 *
 * A token that is malformed, unknown, expired or withdrawn gives null, and
 * so does any token from a caller who has sent too many wrong ones. The
 * caller of this function shows one page for all of them.
 *
 * Nothing is written to the database, and neither the token nor the
 * caller's address is logged. The address is used only as a hash, as the key
 * the wrong tries are counted under.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { isLimited, noteWrongTry, type TryLog } from "@/lib/orbit/links/limit";
import { openAccountForAction, type OpenedPerson } from "@/lib/orbit/links/account";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { resolveLink, type ResolvedLink } from "@/lib/orbit/links/store";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

/** Wrong tries, for each caller, in this server's memory. See `limit.ts`. */
const tries: TryLog = new Map();

function caller(): string {
  let address = "unknown";
  try {
    address = headers().get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  } catch {
    // No request, as in a test.
  }
  return createHash("sha256").update(address).digest("hex").slice(0, 24);
}

export type OpenedLink = { admin: SupabaseClient; link: ResolvedLink };

export async function openLink(token: string): Promise<OpenedLink | null> {
  const who = caller();
  const now = Date.now();
  if (isLimited(tries, who, now)) return null;
  const admin = createServiceRoleClient();
  if (!admin) return null;
  const link = await resolveLink(admin, token);
  if (!link) {
    noteWrongTry(tries, who, now);
    return null;
  }
  return { admin, link };
}

/**
 * For an action on an investigator's pages: a personal link's token, or
 * `OWN_ACCOUNT`, which says "the signed-in person" and is then checked
 * against the session. A page never calls this: `/i/<token>` takes a token
 * and nothing else.
 */
export async function openPages(key: string): Promise<OpenedPerson | null> {
  return key === OWN_ACCOUNT ? openAccountForAction() : openLink(key);
}
