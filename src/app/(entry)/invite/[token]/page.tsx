import Link from "next/link";
import { redirect } from "next/navigation";
import { signOutTo } from "@/app/actions/auth";
import { acceptInvitationAction } from "@/app/actions/team-actions";
import { EntryPage } from "@/components/entry/entry-frame";
import { panelPad, primary, prose, secondary, strong, textLink } from "@/components/entry/styles";
import { InviteSignInClient } from "@/components/onboarding/invite-sign-in-client";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { createClient } from "@/lib/supabase/server";
import { fmtShort } from "@/lib/team/format";
import { ROLE_LABEL, teamInitials, type InviteRole } from "@/lib/team/types";
import { cn } from "@/lib/utils/cn";

type InvitationLanding = {
  email: string;
  role: InviteRole;
  expiresAt: string;
  createdAt: string;
  accepted: boolean;
  closed: boolean;
  teamName: string;
  teamDescription: string | null;
  inviterName: string | null;
};

async function loadInvitation(token: string): Promise<InvitationLanding | null> {
  const admin = createServiceRoleClient();
  if (!admin) return null;
  const { data } = await admin
    .from("team_invitations")
    .select("email, role, expires_at, created_at, accepted_at, revoked_at, declined_at, teams:team_id (name, description, archived_at), inviter:invited_by (full_name)")
    .eq("token", token)
    .maybeSingle();
  const r = data as
    | {
        email: string;
        role: InviteRole;
        expires_at: string;
        created_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
        declined_at: string | null;
        teams: { name: string; description: string | null; archived_at: string | null } | null;
        inviter: { full_name: string | null } | null;
      }
    | null;
  if (!r) return null;
  return {
    email: r.email,
    role: r.role,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    accepted: Boolean(r.accepted_at),
    closed: Boolean(r.revoked_at || r.declined_at || r.teams?.archived_at),
    teamName: r.teams?.name ?? "the team",
    teamDescription: r.teams?.description ?? null,
    inviterName: r.inviter?.full_name?.trim() || null,
  };
}

const EYEBROW = "Team invitation";
/** A button's row under a message: full width on a phone, side by side with room. */
const actions = "mt-5 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap";

export default async function InvitePage({ params }: { params: { token: string } }) {
  const invitation = await loadInvitation(params.token);
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const here = `/invite/${params.token}`;

  if (!invitation || invitation.closed) {
    return (
      <EntryPage eyebrow={EYEBROW} title="This invitation can&apos;t be used">
        <p className={prose}>This invitation is no longer valid. Ask the team to send a new one.</p>
        <div className={actions}>
          <Link href={user ? "/onboarding" : "/login"} className={cn(primary, "sm:w-auto")}>
            {user ? "Find or create a team" : "Sign in"}
          </Link>
        </div>
      </EntryPage>
    );
  }

  if (invitation.accepted) {
    return (
      <EntryPage eyebrow={EYEBROW} title="This invitation was already used">
        <p className={prose}>
          <span className={strong}>{invitation.email}</span> already joined {invitation.teamName}. {user ? "" : "Sign in to open the workspace."}
        </p>
        <div className={actions}>
          <Link href={user ? "/review" : `/login?next=${encodeURIComponent("/review")}`} className={cn(primary, "sm:w-auto")}>
            {user ? "Open Discover" : "Sign in"}
          </Link>
        </div>
      </EntryPage>
    );
  }

  const expired = new Date(invitation.expiresAt).getTime() < Date.now();
  if (expired) {
    return (
      <EntryPage eyebrow={EYEBROW} title="This invitation has expired">
        <p className={prose}>
          The invitation to {invitation.teamName} for <span className={strong}>{invitation.email}</span> expired on {fmtShort(invitation.expiresAt)}. Ask a team owner to resend it.
        </p>
      </EntryPage>
    );
  }

  const userEmail = user?.email?.toLowerCase() ?? null;

  // Signed in with the invited address: join straight away.
  if (user && userEmail === invitation.email) {
    const result = await acceptInvitationAction({ token: params.token });
    if (result.ok) redirect(`/onboarding?step=invited&team=${result.teamId}`);
    return (
      <EntryPage eyebrow={EYEBROW} title="This invitation can&apos;t be used">
        <p className={prose}>{result.error}</p>
        <div className={actions}>
          <Link href="/onboarding" className={cn(primary, "sm:w-auto")}>
            Find or create a team
          </Link>
        </div>
      </EntryPage>
    );
  }

  // Signed in as someone else.
  if (user) {
    return (
      <EntryPage eyebrow={EYEBROW} title="This invitation is for a different account">
        <p className={prose}>
          It was sent to <span className={strong}>{invitation.email}</span>, but you&apos;re signed in as <span className={strong}>{userEmail}</span>. Sign out and open the link again to accept it as{" "}
          {invitation.email}.
        </p>
        <div className={actions}>
          <form action={signOutTo} className="flex">
            <input type="hidden" name="next" value={here} />
            <button type="submit" className={cn(primary, "sm:w-auto")}>
              Sign out and use this link
            </button>
          </form>
          <Link href="/review" className={cn(secondary, "min-h-[48px] sm:w-auto [overflow-wrap:anywhere]")}>
            Stay signed in as {userEmail}
          </Link>
        </div>
      </EntryPage>
    );
  }

  // Signed out: offer a one-time sign-in link (creates the account for new people).
  return (
    <EntryPage
      bare
      eyebrow={EYEBROW}
      title={<>You&apos;re invited to {invitation.teamName}</>}
      lead={
        <>
          {invitation.inviterName ?? "A team owner"} invited <span className={strong}>{invitation.email}</span> to join as {ROLE_LABEL[invitation.role] === "Admin" ? "an Admin" : "a Member"}. Prospera is
          where the team scans funding notices, matches investigators and runs outreach.
        </>
      }
    >
      <div className={cn(panelPad, "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4")}>
        <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-[9px] border border-orbit-line bg-orbit-raised font-orbit-mono text-[12.5px] font-medium text-orbit-ink">
          {teamInitials(invitation.teamName)}
        </span>
        <div>
          <p className="text-[16px] font-semibold leading-snug text-orbit-ink">{invitation.teamName}</p>
          <p className="mt-0.5 text-[13.5px] leading-normal text-orbit-muted">
            {invitation.teamDescription ? `${invitation.teamDescription} · ` : ""}Invited {fmtShort(invitation.createdAt)} · expires {fmtShort(invitation.expiresAt)}
          </p>
        </div>
        <span className="rounded-full border border-orbit-line px-2.5 py-1 font-orbit-mono text-[10.5px] font-medium uppercase leading-none tracking-[0.07em] text-orbit-text">{ROLE_LABEL[invitation.role]}</span>
      </div>
      <div className={cn(panelPad, "border-t border-orbit-rule")}>
        <InviteSignInClient token={params.token} email={invitation.email} teamName={invitation.teamName} />
      </div>
      <p className={cn(panelPad, "border-t border-orbit-rule !py-4 text-[13.5px] leading-normal text-orbit-muted")}>
        Already have a password?{" "}
        <Link href={`/login?next=${encodeURIComponent(here)}`} className={textLink}>
          Sign in with it
        </Link>{" "}
        and you&apos;ll come straight back here. UCSF MyAccess sign-in arrives when single sign-on is connected.
      </p>
    </EntryPage>
  );
}
