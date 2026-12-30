import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "Grants · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/**
 * /i/<token>/record: where "My record" was. A person's papers, grants and
 * studies are corrected where they are listed now, so a working link is led
 * to its Grants page, which is where My record opened. A link that does not
 * open says so, as on every other address.
 */
export default async function RecordPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return linkPage(params.token, ["record"], searchParams);
}
