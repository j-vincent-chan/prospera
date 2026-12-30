/**
 * What every page behind a personal link starts with (plan PR 8 and 10).
 * Server only.
 *
 * The token is all the server is given. A token that is malformed, unknown,
 * expired or withdrawn, and a caller who has tried too many, all give null,
 * and every page shows the same thing for null. In fixtures mode one invented
 * token opens the invented person, and nothing is read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { FIXTURE_LINK_TOKEN } from "@/lib/orbit/fixtures/investigator";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { openLink } from "@/lib/orbit/links/open";
import type { ResolvedLink } from "@/lib/orbit/links/store";

export type OpenedPage = { fixtures: true; today: string } | { fixtures: false; today: string; admin: SupabaseClient; link: ResolvedLink };

/** Once for each request: a link's frame and the page in it ask the same thing, and a wrong token counts as one try. */
export const openInvestigatorPage = cache(async (token: string): Promise<OpenedPage | null> => {
  if (orbitFixtures()) return token === FIXTURE_LINK_TOKEN ? { fixtures: true, today: FIXTURE_TODAY } : null;
  const opened = await openLink(token);
  return opened ? { fixtures: false, today: isoToday(), admin: opened.admin, link: opened.link } : null;
});
