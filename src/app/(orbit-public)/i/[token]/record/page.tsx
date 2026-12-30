import type { Metadata } from "next";
import { InvalidLink } from "@/components/orbit/investigator/page-parts";
import { linkPage } from "@/components/orbit/investigator/link-page";
import { recordOn } from "@/lib/orbit/record/on";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "My record · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/**
 * /i/<token>/record: the person's own papers, grants and studies, and a way
 * to say what is wrong with one (profile spec, section 12). With the page's
 * setting off this address opens nothing, like any link that does not open.
 */
export default async function RecordPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return !recordOn() ? <InvalidLink /> : linkPage(params.token, ["record"], searchParams);
}
