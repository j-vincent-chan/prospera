import { redirect } from "next/navigation";
import { EntryPage } from "@/components/entry/entry-frame";
import { SetPasswordClient } from "@/components/onboarding/set-password-client";
import { createClient } from "@/lib/supabase/server";

/** First stop for accounts created from an invitation: choose a password, then continue. */
export default async function SetPasswordPage({ searchParams }: { searchParams: { next?: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const next = searchParams.next && searchParams.next.startsWith("/") && !searchParams.next.startsWith("//") ? searchParams.next : "/review";
  if (!user.user_metadata?.password_pending) redirect(next);

  return (
    <EntryPage
      eyebrow="Almost there"
      title={<>Set a password for {user.email}</>}
      lead="Your account was just created from the invitation. Choose a password so you can sign in next time; you can change it later in Settings."
    >
      <SetPasswordClient next={next} />
    </EntryPage>
  );
}
