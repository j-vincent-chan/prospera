import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "Opportunities · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/opportunities: what needs the person, every match with search, and what they are pursuing. The link itself opens on Overview. */
export default async function OpportunitiesPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return linkPage(params.token, ["opportunities"], searchParams);
}
