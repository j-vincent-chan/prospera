import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { getSessionUser, getSessionWorkspace } from "@/lib/auth/session";
import { leadToOrbitBeforeTheFrame } from "@/lib/orbit/cut-over-server";
import { orbitIsDefault, orbitIsOn } from "@/lib/orbit/interface";
import { getTeamInterface } from "@/lib/orbit/interface-cached";
import { getReviewBadges } from "@/lib/review/badges";

/** Routes a signed-in user without a team may still open. */
const NO_TEAM_ALLOWED = ["/onboarding", "/settings", "/invite", "/join", "/opportunities"];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Both reads are request-scoped: the page under this layout gets the same answer without repeating them.
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const context = await getSessionWorkspace();
  if (!context) redirect("/login");

  // Orbit, plan PR 11: a team whose default is Orbit is sent there before the classic frame is drawn, so signing in
  // never shows the classic navigation on the way. For every other team this returns at once.
  await leadToOrbitBeforeTheFrame();

  const pathname = headers().get("x-pathname") ?? "";
  if (!context.workspace && !NO_TEAM_ALLOWED.some((p) => pathname.startsWith(p))) {
    redirect("/onboarding");
  }

  // The nav's two counts come from Next's data cache (five minutes, and every
  // Review write revalidates them), so the shell pays no read per navigation.
  // Whether the team sees the link to the Orbit preview is cached the same way.
  const [badges, teamInterface] = await Promise.all([getReviewBadges(context.workspace?.id), getTeamInterface(context.workspace?.id)]);

  return (
    <AppShell
      user={{ name: context.profile.fullName, email: context.profile.email }}
      workspace={context.workspace}
      pendingCount={context.pendingCount}
      badges={badges}
      orbit={orbitIsOn(teamInterface)}
      orbitDefault={orbitIsDefault(teamInterface)}
    >
      {children}
    </AppShell>
  );
}
