"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { loadResponseContext, recordResponse, TOKEN_RE } from "@/lib/outreach/response";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

/**
 * Public action behind the emailed response link. No Prospera session is
 * involved — like `biosketch-public-actions.ts`, the token is the credential
 * and it only ever reaches the one message-recipient row it was minted for.
 * A GET never writes (link scanners open URLs); this action runs when the
 * person presses Send on the page.
 */

type Result = { ok: true } | { ok: false; error: string };

const schema = z.object({
  token: z.string().regex(TOKEN_RE),
  // "not_for_me" is given from the investigator's own page (Orbit). The email's page can only send it again unchanged.
  response: z.enum(["interested", "pass", "not_for_me"]),
  note: z.string().max(1000).nullable(),
});

export async function respondFromEmailAction(input: { token: string; response: "interested" | "pass" | "not_for_me"; note: string | null }): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "This link is no longer valid." };
  const admin = createServiceRoleClient();
  if (!admin) return { ok: false, error: "Service unavailable." };
  const ctx = await loadResponseContext(admin, parsed.data.token);
  if (!ctx) return { ok: false, error: "This link is no longer valid." };
  const r = await recordResponse(admin, ctx, { response: parsed.data.response, note: parsed.data.note });
  if (!r.ok) return r;
  revalidatePath("/outreach");
  revalidatePath("/review");
  revalidatePath(`/outreach?item=${ctx.itemId}`);
  return { ok: true };
}
