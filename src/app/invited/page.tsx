import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountLine } from "@/components/beta/account-line";
import { BetaFrame } from "@/components/beta/beta-frame";
import { EmailPanel } from "@/components/beta/email-panel";
import { eyebrow, headline, lead } from "@/components/beta/styles";
import { inviteOnlyMode } from "@/lib/beta/mode";
import { readAccessState } from "@/lib/beta/server";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "You're invited · Prospera", robots: { index: false, follow: false } };
// Decided on each request: without this the page is built once, with whatever INVITE_ONLY_MODE was at build time.
export const dynamic = "force-dynamic";

/**
 * Where the invitation email's button lands.
 *
 * Someone who has been approved may not have a password yet, so this page
 * sends a one-time sign-in link to the address the invitation went to. The
 * address is typed here, never carried in the link, and the page says the
 * same thing whether or not the address has an invitation.
 *
 * Someone who already has access goes straight in. With Prospera not
 * invite-only there are no invitations, and this leads to sign-in.
 */
export default async function InvitedPage() {
  if (!inviteOnlyMode()) redirect("/login");
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user && (await readAccessState(supabase)) === "granted") redirect("/review");

  return (
    <BetaFrame>
      <EmailPanel
        endpoint="/api/waitlist/sign-in-link"
        fieldLabel="The email address your invitation was sent to"
        placeholder="Enter your approved email"
        submitLabel="Email me a sign-in link"
        intro={
          <>
            <p className={eyebrow}>Private beta</p>
            <h1 className={`mt-6 ${headline}`}>You&rsquo;re invited.</h1>
            <p className={`mt-4 ${lead}`}>
              You&rsquo;ve been granted early access to Prospera. Enter the email address your invitation was sent to, and we&rsquo;ll send you a one-time sign-in link.
            </p>
          </>
        }
        doneTitle="Check your inbox."
        doneBody={<>If that address has an invitation, a sign-in link is on its way. It works once and expires in an hour.</>}
      />
      <AccountLine signedInAs={user?.email ?? null} question="Already set a password?" />
    </BetaFrame>
  );
}
