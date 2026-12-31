/**
 * What the person says and settles on "My research" (spec section 11, plan
 * PR 10): where they are headed, what was learned from their answers, the
 * papers only they can settle, and how often the brief comes. Their record
 * itself is Atlas's (`me-research.ts`).
 *
 * `buildResearch` is pure. `loadMyResearch` reads, server only, for the person
 * a resolved link names. It writes nothing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { countOf } from "@/lib/orbit/dates";
import { DEFAULT_CADENCE, type Cadence } from "@/lib/orbit/brief/model";
import { readCadence } from "@/lib/orbit/brief/store";
import { MAX_DIRECTIONS, readOwnDirections, readSharedDirections, type Direction } from "@/lib/orbit/investigator/directions";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { learnedFrom, type InvestigatorFacts, type Learned } from "@/lib/orbit/investigator/model";
import { readOutside } from "@/lib/orbit/investigator/private";
import { searchOpen } from "@/lib/orbit/investigator/search";
import { buildWaiting, readWaiting, type WaitingList, type WaitingPaper } from "@/lib/orbit/investigator/waiting";
import type { ResolvedLink } from "@/lib/orbit/links/store";
import type { CatalogIndex } from "@/lib/orbit/opportunities/catalog";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { loadOverlays } from "@/lib/orbit/today-load";

export type ResearchFacts = {
  facts: InvestigatorFacts;
  /** Null on a database without the directions table. */
  directions: readonly Direction[] | null;
  /** Things learned from notices that are no longer on the person's page. */
  learnedElsewhere: readonly Learned[];
  /** Papers under their name that only they can settle. */
  waiting: readonly WaitingPaper[];
  cadence: Cadence;
  /** The open catalog, for the counts. Null when it could not be read. */
  index: CatalogIndex | null;
  limited: ReadonlySet<string>;
};

export type ResearchPage = {
  name: string;
  office: string;
  directions: {
    /** False where directions cannot be kept yet. */
    available: boolean;
    /** `openCount`: how many open opportunities use its words today, which the page's link leads to. Null where the catalog could not be read. */
    rows: Array<{ id: string; body: string; shared: boolean; open: string | null; openCount: number | null }>;
    full: boolean;
  };
  learned: Array<{ id: string; text: string }>;
  waiting: WaitingList;
  cadence: Cadence;
};

/** Pure. */
export function buildResearch(input: ResearchFacts): ResearchPage {
  const { facts } = input;
  const index = input.index;
  const openFor = (words: string): { open: string | null; openCount: number | null } => {
    if (!index) return { open: null, openCount: null };
    const r = searchOpen(words, { index, today: facts.today, limited: input.limited, cards: [], office: facts.office });
    const n = r.rows.length + r.more;
    return { open: n ? `${countOf(n, "open opportunity", "open opportunities")} ${n === 1 ? "uses" : "use"} these words today` : "Nothing open uses these words today", openCount: n };
  };

  const learned = [...learnedFrom(facts.cards), ...input.learnedElsewhere].map((l) => ({
    id: l.opportunityId,
    text: `You said “${l.title}” was outside your work${l.moved.length ? `, so ${countOf(l.moved.length, "other", "others")} that ${l.moved.length === 1 ? "rests" : "rest"} on the same records of yours ${l.moved.length === 1 ? "comes" : "come"} later.` : ". Nothing on your page rests on the same records right now."}`,
  }));

  return {
    name: facts.person.name,
    office: facts.office,
    directions: {
      available: input.directions != null,
      rows: (input.directions ?? []).map((d) => ({ id: d.id, body: d.body, shared: d.shared, ...openFor(d.body) })),
      full: (input.directions?.length ?? 0) >= MAX_DIRECTIONS,
    },
    learned,
    waiting: buildWaiting(input.waiting, facts.person.name),
    cadence: input.cadence,
  };
}

/** The open catalog and the campus's one-per-institution list, as the investigator's pages read them. */
export async function loadOpenCatalog(admin: SupabaseClient, today: string): Promise<{ index: CatalogIndex | null; limited: Set<string> }> {
  const [index, overlays] = await Promise.all([getCatalogIndex("current", today).catch(() => null), loadOverlays(admin).catch(() => new Map<string, unknown>())]);
  return { index, limited: new Set(Array.from(overlays.keys())) };
}

/**
 * The words of one of the person's own interests, for the search its link
 * on their page opens. Null where the id names none of theirs: an address
 * can name only what the person wrote, and nobody else's.
 */
export async function loadInterestWords(admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId">, id: string): Promise<string | null> {
  const own = await readOwnDirections(admin, link.investigatorId).catch(() => null);
  return own?.find((d) => d.id === id)?.body ?? null;
}

/** The directions the person chose to share, in the shape of their own. */
const sharedOnly = async (admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId" | "teamId">): Promise<Direction[]> => (await readSharedDirections(admin, link.teamId, link.investigatorId)).map((d, i) => ({ id: `shared-${i}`, body: d.body, shared: true, createdAt: d.on }));

export async function loadMyResearch(admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId" | "teamId">, today: string, opts: { /** False leaves what the person keeps private unread, for someone else looking (`view-as.ts`). */ own?: boolean; } = {}): Promise<ResearchFacts | null> {
  const [facts, directions, cadence, outside, waiting, catalog] = await Promise.all([
    loadInvestigatorFacts(admin, link, today, { own: opts.own }),
    opts.own === false ? sharedOnly(admin, link) : readOwnDirections(admin, link.investigatorId),
    readCadence(admin, link.teamId, link.investigatorId).catch(() => DEFAULT_CADENCE),
    opts.own === false ? Promise.resolve([]) : readOutside(admin, link.investigatorId),
    // Asked of the person alone. Someone looking at their pages cannot answer.
    opts.own === false ? Promise.resolve([]) : readWaiting(admin, link.investigatorId),
    loadOpenCatalog(admin, today),
  ]);
  if (!facts) return null;

  // "Outside my work" said about a notice that has since left the page: still listed, so it can still be cleared.
  const onPage = new Set(facts.cards.map((c) => c.opportunityId));
  const gone = outside.filter((id) => !onPage.has(id));
  let learnedElsewhere: Learned[] = [];
  if (gone.length) {
    const { data } = await admin.from("funding_opportunities").select("id, title").in("id", gone);
    learnedElsewhere = ((data ?? []) as Array<{ id: string; title: string }>).map((n) => ({ opportunityId: n.id, title: n.title, moved: [] }));
  }
  return { facts, directions, learnedElsewhere, waiting, cadence, index: catalog.index, limited: catalog.limited };
}
