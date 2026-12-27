import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccessPending } from "@/components/beta/access-pending";
import { inviteOnlyMode } from "@/lib/beta/mode";
import { readAccessState } from "@/lib/beta/server";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Access pending · Prospera", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Where a signed-in account without access lands, from any address in the
 * app (`lib/beta/gate.ts`). It asks the database again, so someone who has
 * just been approved, or who opens this page by hand, goes straight in.
 */
export default async function AccessPendingPage() {
  if (!inviteOnlyMode()) redirect("/review");
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const state = await readAccessState(supabase);
  if (state === "granted") redirect("/review");

  return <AccessPending email={user.email ?? ""} state={state} />;
}
