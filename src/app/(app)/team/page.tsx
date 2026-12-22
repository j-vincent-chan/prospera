import { readBudget } from "@/lib/fit/v3/budget";
import { redirect } from "next/navigation";
import { TeamSettingsClient, type SubTab, type TopTab } from "@/components/team/team-settings-client";
import { loadClosingLine } from "@/lib/outreach/draft-queries";
import { loadReplyWindowDays } from "@/lib/outreach/match-queries";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser, getSessionWorkspace } from "@/lib/auth/session";
import {
  getInviteLink,
  listFormerMembers,
  listTeamAccessRequests,
  listTeamInvitations,
  listTeamMembers,
} from "@/lib/team/queries";

export default async function TeamSettingsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const supabase = createClient();
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const context = await getSessionWorkspace();
  if (!context?.current) redirect("/onboarding");
  const { current } = context;
  const isAdmin = current.role !== "member";

  const [members, formerMembers, requests, invitations, inviteLink] = await Promise.all([
    listTeamMembers(supabase, current.teamId, user.id),
    listFormerMembers(supabase, current.teamId),
    isAdmin ? listTeamAccessRequests(supabase, current.teamId) : Promise.resolve([]),
    isAdmin ? listTeamInvitations(supabase, current.teamId) : Promise.resolve([]),
    isAdmin ? getInviteLink(supabase, current.teamId) : Promise.resolve(null),
  ]);

  const tab = searchParams.tab;
  const initialTab: TopTab = tab === "general" || tab === "outreach" ? tab : "members";
  const initialSub: SubTab =
    tab === "requests" ? "requests" : tab === "invites" || tab === "invitations" ? "invites" : "members";

  const budget = isAdmin ? await readBudget() : null;
  const money = (n: number) => "$" + (n / 1_000_000).toFixed(2);
  const committed = budget ? budget.spent + budget.held : 0;
  return (
    <>
      {budget && (
        <aside className="my-4 rounded-lg border bg-white p-4 text-sm">
          <h2 className="font-semibold">Fit-v3 matching</h2>
          <p>
            {budget.done.toLocaleString()} of {budget.total.toLocaleString()} browser assessments saved ·{" "}
            {budget.pending.toLocaleString()} pending
          </p>
          <p>
            Monthly Claude budget · {money(budget.spent)} used · {money(budget.held)} reserved · $200 limit
            (UTC)
          </p>
          <progress
            className="w-full accent-teal"
            aria-label="Committed matching budget"
            max={200000000}
            value={committed}
          />
          {!budget.ready && (
            <p>Paid matching paused until the browser import is complete and Fit-v3 is active.</p>
          )}
          {committed >= 150000000 && (
            <p role="alert">
              {committed >= 200000000
                ? "Monthly limit reached."
                : committed >= 180000000
                  ? "Funding for new opportunities only."
                  : "Matching budget has reached $150."}
            </p>
          )}
        </aside>
      )}
      <TeamSettingsClient
        team={current.team}
        replyWindowDays={await loadReplyWindowDays(supabase, current.teamId)}
        closingLine={await loadClosingLine(supabase, current.teamId)}
        viewerId={user.id}
        viewerRole={current.role}
        members={members}
        formerMembers={formerMembers}
        requests={requests}
        invitations={invitations}
        inviteLink={inviteLink}
        initialTab={initialTab}
        initialSub={initialSub}
      />
    </>
  );
}
