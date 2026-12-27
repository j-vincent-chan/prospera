import type { ReactNode } from "react";
import { EntryFrame, EntryIdentity, EntryMain } from "@/components/entry/entry-frame";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/team/queries";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for an invitation and for choosing a first password: the dark
 * one the sign-in page uses, with who is signed in beside the logo. These
 * pages used to sit in the light onboarding frame (`app/(bare)`); the
 * addresses are the same.
 *
 * As there, signing in is not required to see the frame (an invitation is
 * opened signed out) and team membership is not looked at.
 */
export default async function EntryLayout({ children }: { children: ReactNode }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const profile = user ? await getProfile(supabase, user.id) : null;

  return (
    <EntryFrame logoHref="/review" aside={<EntryIdentity person={user ? { name: profile?.fullName ?? null, email: profile?.email ?? user.email ?? null } : null} />}>
      <EntryMain>{children}</EntryMain>
    </EntryFrame>
  );
}
