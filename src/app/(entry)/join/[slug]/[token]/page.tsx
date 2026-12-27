import Link from "next/link";
import { redirect } from "next/navigation";
import { joinViaLinkAction } from "@/app/actions/team-actions";
import { EntryPage } from "@/components/entry/entry-frame";
import { primary, prose } from "@/components/entry/styles";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils/cn";

export default async function JoinPage({ params }: { params: { slug: string; token: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/join/${params.slug}/${params.token}`)}`);

  const result = await joinViaLinkAction({ slug: params.slug, token: params.token });
  if (result.ok) redirect(result.alreadyMember ? "/review" : "/onboarding?step=waiting");

  return (
    <EntryPage eyebrow="Team invitation" title="This invite link can&apos;t be used">
      <p className={prose}>{result.error}</p>
      <div className="mt-5 flex">
        <Link href="/onboarding" className={cn(primary, "sm:w-auto")}>
          Find or create a team
        </Link>
      </div>
    </EntryPage>
  );
}
