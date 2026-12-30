import type { Metadata } from "next";
import { InvalidLink } from "@/components/orbit/investigator/investigator-nav";
import { linkPage } from "@/components/orbit/investigator/link-page";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "An opportunity · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/opportunities/<id>: one opportunity on the person's own pages. In the redesigned view only. */
export default async function OpportunityPage({ params, searchParams }: { params: { token: string; id: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return linksV2On() ? linkPage(params.token, ["opportunities", params.id], searchParams) : <InvalidLink />;
}
