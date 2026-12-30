import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "Pursuits · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/pursuits: what the person said yes to, and what they put off (spec section 11). */
export default async function PursuitsPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return linkPage(params.token, ["pursuits"], searchParams);
}
