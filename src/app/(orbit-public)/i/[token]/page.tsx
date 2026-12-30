import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "New Opportunities · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/**
 * /i/<token>: an investigator's own page (spec section 10, plan PR 8).
 *
 * The token is all the server is given. The person comes from the link it
 * resolves to. Opening the page records nothing: an answer needs a press,
 * because mail programs and link scanners open addresses on their own.
 *
 * A token that is malformed, unknown, expired or withdrawn, a caller who
 * has tried too many, and a database without the table all get the same
 * page, with the same status, so the page says nothing about which it was.
 */
export default async function TodayPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  return linkPage(params.token, [], searchParams);
}
