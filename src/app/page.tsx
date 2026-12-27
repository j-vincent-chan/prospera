import { redirect } from "next/navigation";
import { WaitlistLanding } from "@/components/beta/waitlist-landing";
import { inviteOnlyMode } from "@/lib/beta/mode";
import { readAccessState } from "@/lib/beta/server";
import { createClient } from "@/lib/supabase/server";

/**
 * The front door.
 *
 * While Prospera is invite-only (`INVITE_ONLY_MODE`), a visitor sees the
 * waitlist here, and so does someone who is signed in without access.
 * Someone with access goes straight in and never sees it.
 *
 * With the switch off this is what it always was: in if signed in, the
 * sign-in page if not.
 */
export default async function Home() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!inviteOnlyMode()) redirect(user ? "/review" : "/login");
  if (user && (await readAccessState(supabase)) === "granted") redirect("/review");

  return <WaitlistLanding signedInAs={user?.email ?? null} />;
}
