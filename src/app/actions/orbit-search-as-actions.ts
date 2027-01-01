"use server";

/**
 * The Opportunities search, for someone allowed to look at another person's
 * pages (`/orbit/as`; owner's request, 2026-12-31). A read, and the only
 * thing those pages ask the server for besides the pages themselves and the
 * Connections map.
 *
 *   - Who may look is checked here again, as the page checks it
 *     (`openViewAs`), and the person must be one whose pages can be looked at.
 *   - The person's own plans and private answers are not read
 *     (`loadFactsAs`), so a result says nothing the pages do not.
 *   - Nothing is written. The words are not kept for the person or for the
 *     one looking, and are not logged. Saving a search is the person's own
 *     press, and takes no address of this kind.
 */
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { getOrbitContext } from "@/lib/orbit/context";
import { fixtureListSearch, fixtureWaysIn } from "@/lib/orbit/fixtures/investigator";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { addNoticeUrls } from "@/lib/orbit/investigator/notice-urls";
import { ORDERS, QUICK } from "@/lib/orbit/investigator/opp-order";
import { searchMyOpportunities, type OppSearch } from "@/lib/orbit/investigator/opportunities";
import { calendarOf, NO_PLAN } from "@/lib/orbit/investigator/plan";
import { loadMeRecord } from "@/lib/orbit/investigator/me-research-load";
import { loadOpenCatalog } from "@/lib/orbit/investigator/research";
import { loadFactsAs, openViewAs, viewableName } from "@/lib/orbit/investigator/view-as";
import { buildWaysIn, type WaysIn } from "@/lib/orbit/investigator/ways-in";
import { QUERY_MAX } from "@/lib/orbit/search/query";

const input = z.object({ person: z.string().uuid(), query: z.string().max(QUERY_MAX), quick: z.array(z.enum(QUICK)).max(QUICK.length), order: z.enum(ORDERS), calendar: z.enum(["ucsf", "us_federal", "none"]), /** With no words: everything open or forecast. */ browse: z.boolean().optional(), /** Asked as the words are typed: the first few, and what one press would change. */ peek: z.boolean().optional() });

export async function searchAsAction(raw: z.input<typeof input>): Promise<{ ok: true; result: OppSearch } | { ok: false; error: string }> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That search could not be read. Try fewer words." };
  const { person, query, quick, order, calendar, browse, peek } = parsed.data;
  const context = await getOrbitContext().catch(() => null);
  if (!context) return { ok: false, error: "These pages could not be opened. Please reload and try again." };
  if (context.fixtures || orbitFixtures()) return { ok: true, result: fixtureListSearch(query, { quick, order, calendar, browse, peek, narrow: !peek }) };
  const admin = await openViewAs(context).catch(() => null);
  if (!admin || !(await viewableName(admin, person))) return { ok: false, error: "These pages could not be opened. Please reload and try again." };
  const today = isoToday();
  const [facts, catalog] = await Promise.all([loadFactsAs(admin, { investigatorId: person, teamId: context.team.id }, today), loadOpenCatalog(admin, today)]);
  if (!facts || !catalog.index) return { ok: false, error: "The list of opportunities could not be read just now. Please try again." };
  const result = searchMyOpportunities(query, { index: catalog.index, limited: catalog.limited, facts, calendar: calendarOf(calendar, NO_PLAN), quick, order, browse, peek, narrow: !peek });
  await addNoticeUrls(admin, result.rows);
  return { ok: true, result };
}

const waysInput = z.object({ person: z.string().uuid(), calendar: z.enum(["ucsf", "us_federal", "none"]) });

/**
 * The ways into everything open, for the person whose pages are being looked
 * at: their themes from the record those pages already show, and the counts
 * any search gives. Their saved searches are private and are not read.
 */
export async function waysInAsAction(raw: z.input<typeof waysInput>): Promise<{ ok: true; ways: WaysIn } | { ok: false; error: string }> {
  const parsed = waysInput.safeParse(raw);
  const NOT_OPENED = "These pages could not be opened. Please reload and try again.";
  if (!parsed.success) return { ok: false, error: NOT_OPENED };
  const { person, calendar } = parsed.data;
  const context = await getOrbitContext().catch(() => null);
  if (!context) return { ok: false, error: NOT_OPENED };
  if (context.fixtures || orbitFixtures()) return { ok: true, ways: fixtureWaysIn({ calendar, looking: true }) };
  const admin = await openViewAs(context).catch(() => null);
  if (!admin || !(await viewableName(admin, person))) return { ok: false, error: NOT_OPENED };
  const today = isoToday();
  const link = { investigatorId: person, teamId: context.team.id };
  const [facts, catalog, record] = await Promise.all([loadFactsAs(admin, link, today), loadOpenCatalog(admin, today), loadMeRecord(admin, link, today)]);
  if (!facts || !catalog.index) return { ok: false, error: "The list of opportunities could not be read just now. Please try again." };
  return { ok: true, ways: buildWaysIn({ index: catalog.index, limited: catalog.limited, facts, calendar: calendarOf(calendar, NO_PLAN), record: record.state === "ready" ? record.record : null, saved: null }) };
}
