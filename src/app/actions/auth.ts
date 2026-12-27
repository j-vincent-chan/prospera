"use server";

import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { createClient } from "@/lib/supabase/server";

export async function signOut() {
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Sign out, then land on `next` (used by the wrong-account invitation page). */
export async function signOutTo(formData: FormData) {
  const next = safeNextPath(formData.get("next"), "/login");
  const supabase = createClient();
  await supabase.auth.signOut();
  redirect(next);
}
