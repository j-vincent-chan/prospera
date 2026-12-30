import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "Search · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/search: search is part of Opportunities now, and this address leads there. */
export default async function SearchPage({ params }: { params: { token: string } }) {
  return linkPage(params.token, ["search"], undefined);
}
