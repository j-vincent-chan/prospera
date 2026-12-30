import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "Collaborators · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/collaborators: one section of the person's own record. */
export default async function CollaboratorsPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return linkPage(params.token, ["collaborators"], searchParams);
}
