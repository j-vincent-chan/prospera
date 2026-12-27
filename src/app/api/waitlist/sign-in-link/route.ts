import { inviteOnlyMode } from "@/lib/beta/mode";
import { MESSAGES, toPublicRequest } from "@/lib/beta/public-request";
import { handleSignInLinkRequest } from "@/lib/beta/sign-in-link";
import { signInLinkDeps } from "@/lib/beta/sign-in-link-server";

export const dynamic = "force-dynamic";

const json = (status: number, body: { ok: boolean; error?: string }) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * "Email me a sign-in link", from `/invited`. One address in; the same answer
 * whether or not that address has been approved (`lib/beta/sign-in-link.ts`).
 * A 404 while Prospera is not invite-only.
 */
export async function POST(request: Request): Promise<Response> {
  if (!inviteOnlyMode()) return json(404, { ok: false, error: "Not found." });
  const deps = signInLinkDeps();
  if (!deps) return json(500, { ok: false, error: MESSAGES.failed });
  const answer = await handleSignInLinkRequest(await toPublicRequest(request), deps);
  return json(answer.status, answer.body);
}
