/**
 * The server half of "email me a sign-in link": the sign-in service and the
 * mail. `lib/beta/sign-in-link.ts` decides who is sent one.
 */
import { createOneTimeSignIn } from "@/lib/auth/one-time-sign-in";
import { buildSignInLinkEmail, deliverBetaEmail } from "@/lib/beta/invitation-email";
import { keyedHash } from "@/lib/beta/public-request";
import { hashSecret, rateLimit } from "@/lib/beta/server";
import type { LinkAccess, SignInLinkDeps } from "@/lib/beta/sign-in-link";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

/** What the endpoint needs, against the real services. Null when the server has no service role. */
export function signInLinkDeps(): SignInLinkDeps | null {
  const db = createServiceRoleClient();
  const secret = hashSecret();
  if (!db || !secret) return null;
  return {
    hash: (value) => keyedHash(value, secret),
    rateLimit: (bucket, key, max, windowSeconds) => rateLimit(db, bucket, key, max, windowSeconds),
    now: () => Date.now(),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    findAccess: async (normalized) => {
      const { data, error } = await db.from("beta_access").select("id, email, status, invite_expires_at").eq("normalized_email", normalized).maybeSingle();
      if (error) return "error";
      const row = data as { id: string; email: string; status: string; invite_expires_at: string | null } | null;
      return row ? { id: row.id, email: row.email, status: row.status, inviteExpiresAt: row.invite_expires_at } : null;
    },
    sendLink: async (access: LinkAccess) => {
      const link = await createOneTimeSignIn(db, access.email, "/review");
      if (!link.ok) return false;
      const url = link.url;
      const delivery = await deliverBetaEmail({ to: access.email, email: buildSignInLinkEmail({ url }) });
      // On a developer's machine nothing is sent, so the link is printed for the developer to follow.
      // Never on a deployment: a sign-in link does not belong in a log.
      if (delivery.ok && !delivery.delivered && process.env.NODE_ENV === "development") console.info(`[beta] sign-in link for ${access.email} (not emailed in development): ${url}`);
      return delivery.ok;
    },
    record: async (accessId, action) => {
      await db.from("beta_access_events").insert({ access_id: accessId, action }).then(
        () => undefined,
        () => undefined,
      );
    },
  };
}
