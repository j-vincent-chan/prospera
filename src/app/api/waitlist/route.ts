import { inviteOnlyMode } from "@/lib/beta/mode";
import { MESSAGES, toPublicRequest } from "@/lib/beta/public-request";
import { waitlistDeps } from "@/lib/beta/server";
import { handleWaitlistRequest } from "@/lib/beta/waitlist-request";

export const dynamic = "force-dynamic";

const json = (status: number, body: { ok: boolean; error?: string }) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * The waitlist form posts here. It takes one email address and answers the
 * same way whoever the address belongs to (`lib/beta/waitlist-request.ts`).
 * Nothing about the request is logged: not the address, not the caller.
 * While Prospera is not invite-only there is no waitlist and this is a 404.
 */
export async function POST(request: Request): Promise<Response> {
  if (!inviteOnlyMode()) return json(404, { ok: false, error: "Not found." });
  const deps = waitlistDeps();
  if (!deps) return json(500, { ok: false, error: MESSAGES.failed });
  const answer = await handleWaitlistRequest(await toPublicRequest(request), deps);
  return json(answer.status, answer.body);
}
