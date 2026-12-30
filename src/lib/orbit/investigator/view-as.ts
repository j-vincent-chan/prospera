/**
 * The Investigator view of someone else, for the few accounts allowed it
 * (`/orbit/as`). Server only.
 *
 * What holds here:
 *   - Who may look: an account with a row in `investigator_viewers` for its
 *     current team, that is also an owner or admin of it. Rows are written
 *     by hand; nothing here writes.
 *   - What is private stays private. The person's own answers are never
 *     asked for (`own: false`). What they shared with the office is read
 *     through the readers a strategist's page already uses.
 *   - `withoutPrivate` then drops anything private a second time, so a
 *     change to a loader cannot let it through.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import type { CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { answerOf } from "@/lib/orbit/investigator/pursuits";
import { readSharedInterest } from "@/lib/orbit/investigator/private";
import { loadMyResearch, type ResearchFacts } from "@/lib/orbit/investigator/research";
import type { PagePerson } from "@/lib/orbit/links/account";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const VIEWERS_TABLE = "investigator_viewers";

/** The server's client when this account may look at anyone's pages, or null. A database without the table gives null. */
export async function openViewAs(context: OrbitContext): Promise<SupabaseClient | null> {
  if (context.fixtures || !context.viewer.isAdmin) return null;
  const admin = createServiceRoleClient();
  if (!admin) return null;
  const { data, error } = await admin.from(VIEWERS_TABLE).select("user_id").eq("user_id", context.viewer.id).eq("team_id", context.team.id).maybeSingle();
  return error || !data ? null : admin;
}

/** Whether the header offers it. In fixtures mode it does, so that it can be looked at. */
export const canViewAs = async (context: OrbitContext): Promise<boolean> => context.fixtures || (await openViewAs(context).catch(() => null)) !== null;

/** Pure. Only what the office may know: "Interested" without a reason, and nothing else the person answered or planned for themselves. */
export function withoutPrivate(facts: InvestigatorFacts): InvestigatorFacts {
  const open = (c: CardFacts): CardFacts => ({ ...c, plan: undefined, own: c.own?.answer === "interested" ? { answer: "interested", reason: null, answeredAt: c.own.answeredAt } : null });
  // What was kept only for a private answer goes with it.
  return { ...facts, cards: facts.cards.map(open), ...(facts.kept ? { kept: facts.kept.map(open).filter((c) => answerOf(c) || c.stage) } : {}) };
}

/** Pure. The same for My research: shared directions only, and nothing learned from private answers. */
export function researchWithoutPrivate(facts: ResearchFacts): ResearchFacts {
  return { ...facts, facts: withoutPrivate(facts.facts), directions: facts.directions?.filter((d) => d.shared) ?? null, learnedElsewhere: [], waiting: [] };
}

/** `kept`: also what they answered on notices that have closed since, for Pursuits. */
export async function loadFactsAs(admin: SupabaseClient, person: PagePerson, today: string, opts: { kept?: boolean } = {}): Promise<InvestigatorFacts | null> {
  const [facts, interest] = await Promise.all([loadInvestigatorFacts(admin, person, today, { own: false, ...(opts.kept ? { kept: true } : {}) }), readSharedInterest(admin, person.teamId, person.investigatorId)]);
  if (!facts) return null;
  const said = new Map(interest.map((i) => [i.opportunityId, i.on]));
  return withoutPrivate({ ...facts, cards: facts.cards.map((c) => { const on = said.get(c.opportunityId); return on ? { ...c, own: { answer: "interested", reason: null, answeredAt: on } } : c; }) });
}

export async function loadResearchAs(admin: SupabaseClient, person: PagePerson, today: string, opts: { tables?: boolean } = {}): Promise<ResearchFacts | null> {
  const facts = await loadMyResearch(admin, person, today, { own: false, ...opts });
  return facts ? researchWithoutPrivate(facts) : null;
}

export type ViewablePerson = { id: string; name: string; department: string | null };

/** Everyone in the directory who is not archived, by last name. In pages, because one read returns at most 1,000 rows. */
export async function listViewable(admin: SupabaseClient): Promise<ViewablePerson[] | null> {
  const PAGE = 1000;
  const out: ViewablePerson[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from("investigators").select("id, full_name, home_department").is("archived_at", null).order("last_name", { ascending: true }).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return null;
    const rows = (data ?? []) as Array<{ id: string; full_name: string; home_department: string | null }>;
    out.push(...rows.map((r) => ({ id: r.id, name: r.full_name, department: r.home_department?.trim() || null })));
    if (rows.length < PAGE) return out;
  }
}

/** The name of a person in that list, or null: an archived or unknown one has no page here. */
export async function viewableName(admin: SupabaseClient, id: string): Promise<string | null> {
  const { data, error } = await admin.from("investigators").select("full_name").eq("id", id).is("archived_at", null).maybeSingle();
  return error ? null : ((data as { full_name: string } | null)?.full_name ?? null);
}
export const isViewable = async (admin: SupabaseClient, id: string): Promise<boolean> => (await viewableName(admin, id)) !== null;

/** The invented world has one investigator's pages: Maya Chen's. */
export const fixtureViewable = (): ViewablePerson[] => FIXTURE_PEOPLE.filter((p) => p.key === "maya").map((p) => ({ id: p.id, name: p.name, department: null }));
