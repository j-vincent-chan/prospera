import type { ReactNode } from "react";
import { EntryFrame, EntryIdentity, EntryMain } from "@/components/entry/entry-frame";
import { OrbitSurfaceProvider } from "@/components/orbit/orbit-surface";
import { OrbitToastProvider } from "@/components/orbit/orbit-toast";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/team/queries";
import { orbitFontVariables } from "../(orbit)/orbit/fonts";
import "../(orbit)/orbit/orbit.css";

/**
 * The frame for onboarding: the dark one the sign-in and invitation pages
 * use, with who is signed in beside the logo. Onboarding has several steps
 * of different heights, so its column starts under the header instead of
 * being centred, and it raises toasts, so Orbit's toast is mounted here (it
 * needs to be told Orbit's fonts, because it draws outside this frame).
 *
 * Auth required (the page sends a signed-out visitor to sign in); team
 * membership not.
 */
export default async function BareLayout({ children }: { children: ReactNode }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const profile = user ? await getProfile(supabase, user.id) : null;

  return (
    <EntryFrame logoHref="/review" aside={<EntryIdentity person={user ? { name: profile?.fullName ?? null, email: profile?.email ?? user.email ?? null } : null} />}>
      <OrbitSurfaceProvider fontVariables={orbitFontVariables}>
        <OrbitToastProvider>
          <EntryMain top>{children}</EntryMain>
        </OrbitToastProvider>
      </OrbitSurfaceProvider>
    </EntryFrame>
  );
}
