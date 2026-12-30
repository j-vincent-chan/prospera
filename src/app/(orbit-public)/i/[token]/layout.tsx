import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReactNode } from "react";
import { LinkFrame } from "@/components/orbit/investigator/link-frame";
import { MeShell } from "@/components/orbit/investigator/me-shell";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { openInvestigatorPage } from "@/lib/orbit/investigator/open-page";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { readPageOffice } from "@/lib/orbit/links/office";
import { recordOn } from "@/lib/orbit/record/on";
import { orbitFontVariables } from "../../../(orbit)/orbit/fonts";

export const dynamic = "force-dynamic";

const nameOf = async (admin: SupabaseClient, id: string): Promise<string | null> => {
  const { data } = await admin.from("investigators").select("full_name").eq("id", id).maybeSingle();
  return (data as { full_name: string } | null)?.full_name ?? null;
};

/**
 * The frame of a personal link's pages, once they are redesigned: the
 * investigator's own navigation for a link that opens, and the plain frame
 * for one that does not, so that page is the same for every such link. Each
 * page checks the token again: a frame is not a gate.
 */
export default async function LinkLayout({ params, children }: { params: { token: string }; children: ReactNode }) {
  if (!linksV2On()) return children;
  const opened = await openInvestigatorPage(params.token);
  if (!opened) return <LinkFrame fontVariables={orbitFontVariables}>{children}</LinkFrame>;
  const [office, name] = await Promise.all([readPageOffice(opened.fixtures ? null : opened), opened.fixtures ? fixtureInvestigatorFacts().person.name : nameOf(opened.admin, opened.link.investigatorId)]);
  // Without a person the page under this says the link opens nothing, and so does its frame.
  if (!name) return <LinkFrame fontVariables={orbitFontVariables}>{children}</LinkFrame>;
  return (
    <MeShell fontVariables={orbitFontVariables} fixtures={orbitFixtures()} record={recordOn()} token={params.token} person={{ name, office: office.name }}>
      {children}
    </MeShell>
  );
}
