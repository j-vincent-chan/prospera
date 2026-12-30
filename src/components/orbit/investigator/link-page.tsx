import type { ReactElement } from "react";
import { InvalidLink } from "@/components/orbit/investigator/investigator-nav";
import { mePage, type MeQuery } from "@/components/orbit/investigator/me-pages";
import { openInvestigatorPage } from "@/lib/orbit/investigator/open-page";
import { readPageOffice } from "@/lib/orbit/links/office";

/**
 * One of the redesigned pages behind a personal link (investigator plan,
 * step 10). The token is all the server is given: a link that does not
 * open, a page that is not there and a page that could not be read all show
 * the same thing, so nothing is said about which it was.
 */
export async function linkPage(token: string, parts: readonly string[], searchParams: MeQuery): Promise<ReactElement> {
  const opened = await openInvestigatorPage(token);
  if (!opened) return <InvalidLink />;
  const office = await readPageOffice(opened.fixtures ? null : opened);
  try {
    return (await mePage({ token, opened: opened.fixtures ? null : opened, context: { today: opened.today, calendar: office.calendar, routing: office.routing } }, parts, searchParams)) ?? <InvalidLink />;
  } catch (e) {
    // A redirect is thrown, and is let through. Anything else is a page that could not be read.
    if (typeof (e as { digest?: unknown } | null)?.digest === "string") throw e;
    return <InvalidLink />;
  }
}
