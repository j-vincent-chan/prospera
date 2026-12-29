import type { Metadata } from "next";
import { OrbitShell } from "@/components/orbit/orbit-shell";
import { getOrbitContext } from "@/lib/orbit/context";
import { canViewAs } from "@/lib/orbit/investigator/view-as";
import { hasInvestigatorView } from "@/lib/orbit/links/account";
import { orbitFontVariables } from "./fonts";
import "./orbit.css";

/**
 * Orbit: the redesigned interface, beside the classic one, under `/orbit`
 * (design_handoff_orbit, plan PR 1). Its own route group, so it shares the
 * root layout with the classic screens and nothing else: its own shell, its
 * own stylesheet, its own fonts.
 *
 * `getOrbitContext` makes the classic layout's checks (signed in, has a team)
 * and then reads the team's switch. A team that is not on `orbit_preview`
 * gets a 404 here, and so does every page under this layout, because each
 * page asks the same question before it loads anything.
 */
/** "Orbit preview" while it sits beside the classic screens; plain "Prospera" once it is the team's default (plan PR 11). */
export async function generateMetadata(): Promise<Metadata> {
  const { isDefault } = await getOrbitContext();
  return { title: isDefault ? "Prospera" : "Orbit preview · Prospera" };
}

// Every Orbit page depends on who is asking. Nothing here is ever built ahead of a request.
export const dynamic = "force-dynamic";

export default async function OrbitLayout({ children }: { children: React.ReactNode }) {
  const context = await getOrbitContext();
  const [investigatorView, viewAs] = await Promise.all([hasInvestigatorView(context), canViewAs(context)]);
  return (
    <OrbitShell context={context} fontVariables={orbitFontVariables} investigatorView={investigatorView} viewAs={viewAs}>
      {children}
    </OrbitShell>
  );
}
