/**
 * A one-time link that signs `email` in and lands on `/auth/confirm`, which
 * hands it to the "continue" page (a mail scanner opening the link uses
 * nothing up). Used by team invitations and by the private beta's "email me
 * a sign-in link".
 *
 * A new person gets an account here, marked as needing a password, which the
 * middleware makes them choose before anything else.
 *
 * An address that already has an account gets a plain sign-in link, with one
 * exception. An account that has never confirmed its address was not made by
 * the person who owns the address reading their mail: anyone can start a
 * sign-up for any address and give it a password. If that account were simply
 * signed in, the link would confirm it, and whoever started it would still
 * know its password. So its password is replaced with one nobody knows and
 * it is marked as needing a new one before the link is made. The person who
 * owns the address then chooses their own.
 *
 * Server only: `db` is the service-role client.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { confirmUrl } from "@/lib/team/urls";

export type OneTimeSignIn = { ok: true; url: string } | { ok: false; error: string };

export async function createOneTimeSignIn(db: SupabaseClient, email: string, next: string): Promise<OneTimeSignIn> {
  let type: "invite" | "magiclink" = "invite";
  let made = await db.auth.admin.generateLink({ type: "invite", email, options: { data: { password_pending: true } } });
  if (made.error && /already|exists|registered/i.test(made.error.message)) {
    type = "magiclink";
    made = await db.auth.admin.generateLink({ type: "magiclink", email });
    const account = made.data?.user;
    if (!made.error && account && !account.email_confirmed_at) {
      const reset = await db.auth.admin.updateUserById(account.id, {
        password: randomBytes(32).toString("base64url"),
        user_metadata: { ...(account.user_metadata ?? {}), password_pending: true },
      });
      if (reset.error) return { ok: false, error: "Could not create a sign-in link." };
      // The link made above was for the account as it was; make it again for the account as it is now.
      made = await db.auth.admin.generateLink({ type: "magiclink", email });
    }
  }
  const token = made.data?.properties?.hashed_token;
  if (made.error || !token) return { ok: false, error: made.error?.message ?? "Could not create a sign-in link." };
  return { ok: true, url: confirmUrl(token, type, next) };
}
