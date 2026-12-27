import { readFileSync } from "node:fs";
import path from "node:path";
import { requireBetaAdmin } from "@/lib/beta/admin";
import { buildInvitationEmail } from "@/lib/beta/invitation-email";

export const dynamic = "force-dynamic";

/**
 * The invitation email, drawn in the browser exactly as it is sent, for a
 * beta administrator to look at. Nothing is sent. In an email the icon
 * travels as an attachment; here it is put in the page itself.
 */
export async function GET(): Promise<Response> {
  const admin = await requireBetaAdmin();
  if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
  let iconSrc: string | undefined;
  try {
    iconSrc = `data:image/png;base64,${readFileSync(path.join(process.cwd(), "public", "brand", "prospera-app-icon.png")).toString("base64")}`;
  } catch {
    iconSrc = undefined;
  }
  const email = buildInvitationEmail({ iconSrc });
  return new Response(email.html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
