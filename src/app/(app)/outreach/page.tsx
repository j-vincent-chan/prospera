import { redirect } from "next/navigation";
import { OutreachBoard } from "@/components/outreach/outreach-board";
import { getMatchBoard } from "@/lib/home/cached";
import { loadMatchBoard } from "@/lib/outreach/match-queries";
import { loadWorkspace } from "@/lib/outreach/queries";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser, getSessionWorkspace } from "@/lib/auth/session";
import { leadToOrbit } from "@/lib/orbit/cut-over-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function OutreachPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  // Orbit, plan PR 11: for a team whose default is Orbit, this address leads to Orbit's page. For every other team this returns at once.
  await leadToOrbit("/outreach", searchParams);
  const supabase = createClient();
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const context = await getSessionWorkspace();
  if (!context?.current) redirect("/onboarding");
  const { current } = context;
  const get = (k: string) => (typeof searchParams[k] === "string" ? (searchParams[k] as string) : "");
  // `?stage=` and `?community=` addressed the notice kanban; the match board has neither, and old links still land here.
  const itemId = get("item") || null;
  const tab = get("tab") === "compose" || get("tab") === "activity" ? (get("tab") as "compose" | "activity") : "recipients";
  const evidence = get("evidence") || null;

  const routing = { days: current.team.routingDays, dayType: current.team.routingDayType, holidayCalendar: current.team.routingHolidayCalendar } as const;
  // `isAdmin` gates the audit layer's link to the admin fit inspector, which
  // is behind `requireAdmin`; it comes off the profile `getSessionWorkspace`
  // already read, so no surface pays a read for it.
  const viewer = { id: user.id, name: context.profile.fullName?.trim() || context.profile.email || "You", title: (context.profile as { title?: string | null }).title ?? null, isAdmin: context.profile.legacyRole === "admin" };

  const [board, workspace] = await Promise.all([
    // The board from the data cache (a minute, revalidated by every Outreach and Review write); the live read only without a service-role client.
    getMatchBoard({ teamId: current.teamId, viewerId: user.id, routing, today: isoToday() }, () => loadMatchBoard(supabase, { teamId: current.teamId, viewerId: user.id, routing, today: isoToday() })),
    itemId ? loadWorkspace(supabase, current.teamId, itemId, viewer, routing) : Promise.resolve(null),
  ]);

  // A stale link (`?item=` on an item this team no longer has, or never had) used to land on the board in silence.
  const missingItem = Boolean(itemId && !workspace);
  return <OutreachBoard board={board} workspace={workspace} workspaceTab={tab} evidenceFor={evidence} viewer={viewer} missingItem={missingItem} />;
}
