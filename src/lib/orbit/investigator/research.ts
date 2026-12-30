/**
 * An investigator's "My research" (spec section 11, plan PR 10): what
 * Prospera holds about them, where they say they are headed, what was
 * learned from their answers, and how often the brief comes.
 *
 * `buildResearch` is pure. `loadMyResearch` reads, server only, for the person
 * a resolved link names. It writes nothing.
 *
 * The page shows the person their own record and their own words. There is
 * no description of them here: none is stored, and one would have to be
 * invented.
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
import { readAwards, readPublications, readTrials } from "@/lib/orbit/people/load";
import { buildRing, ringLabel, ringOmissions, ringWords, sectorLine, type Ring, type RingSource } from "@/lib/orbit/ring";
import { loadOverlays } from "@/lib/orbit/today-load";

export type ResearchFacts = {
  facts: InvestigatorFacts;
  /** Null when the publications could not be read. */
  publications: readonly RingSource[] | null;
  awards: number | null;
  trials: number | null;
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
  /** "86 verified papers · 5 awards · 1 trial". */
  counts: string | null;
  ring: { ring: Ring; label: string; words: string[]; lines: Array<{ name: string; tone: number; line: string }>; omissions: string[] };
  directions: {
    /** False where directions cannot be kept yet. */
    available: boolean;
    rows: Array<{ id: string; body: string; shared: boolean; open: string | null }>;
    full: boolean;
  };
  learned: Array<{ id: string; text: string }>;
  waiting: WaitingList;
  /** "Search 1,304 opportunities". */
  searchWord: string;
  cadence: Cadence;
};

const firstOf = (name: string): string => name.trim().split(/\s+/)[0] || name;

/** Pure. */
export function buildResearch(input: ResearchFacts): ResearchPage {
  const { facts } = input;
  const read = input.publications != null;
  const ring = buildRing(input.publications ?? [], facts.person.name);
  const counts: string[] = [];
  if (read) counts.push(ring.counts.verified ? countOf(ring.counts.verified, "verified paper") : "No verified papers");
  if (input.awards != null) counts.push(input.awards ? countOf(input.awards, "award") : "No awards on record");
  if (input.trials) counts.push(countOf(input.trials, "trial"));

  const index = input.index;
  const openFor = (words: string): string | null => {
    if (!index) return null;
    const r = searchOpen(words, { index, today: facts.today, limited: input.limited, cards: [], office: facts.office });
    const n = r.rows.length + r.more;
    return n ? `${countOf(n, "open opportunity", "open opportunities")} ${n === 1 ? "uses" : "use"} these words today` : "Nothing open uses these words today";
  };

  const learned = [...learnedFrom(facts.cards), ...input.learnedElsewhere].map((l) => ({
    id: l.opportunityId,
    text: `You said “${l.title}” was outside your work${l.moved.length ? `, so ${countOf(l.moved.length, "other", "others")} that ${l.moved.length === 1 ? "rests" : "rest"} on the same records of yours ${l.moved.length === 1 ? "comes" : "come"} later.` : ". Nothing on your page rests on the same records right now."}`,
  }));

  const open = index ? index.entries.filter((e) => e.notice.bucket === "open").length : null;
  return {
    name: facts.person.name,
    office: facts.office,
    counts: counts.length ? counts.join(" · ") : null,
    ring: {
      ring,
      label: ringLabel(facts.person.name, ring),
      words: !read ? ["Your publication record could not be read just now."] : ring.drawable ? [] : ringWords(ring, firstOf(facts.person.name)),
      lines: ring.sectors.map((s) => ({ name: s.name, tone: s.tone, line: sectorLine(s) })),
      omissions: ring.drawable ? ringOmissions(ring) : [],
    },
    directions: {
      available: input.directions != null,
      rows: (input.directions ?? []).map((d) => ({ id: d.id, body: d.body, shared: d.shared, open: openFor(d.body) })),
      full: (input.directions?.length ?? 0) >= MAX_DIRECTIONS,
    },
    learned,
    waiting: buildWaiting(input.waiting, facts.person.name),
    searchWord: open ? `Search ${open.toLocaleString("en-US")} open opportunities` : "Search what is open",
    cadence: input.cadence,
  };
}

/** The open catalog and the campus's one-per-institution list, as the investigator's pages read them. */
export async function loadOpenCatalog(admin: SupabaseClient, today: string): Promise<{ index: CatalogIndex | null; limited: Set<string> }> {
  const [index, overlays] = await Promise.all([getCatalogIndex("current", today).catch(() => null), loadOverlays(admin).catch(() => new Map<string, unknown>())]);
  return { index, limited: new Set(Array.from(overlays.keys())) };
}

/** The directions the person chose to share, in the shape of their own. */
const sharedOnly = async (admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId" | "teamId">): Promise<Direction[]> => (await readSharedDirections(admin, link.teamId, link.investigatorId)).map((d, i) => ({ id: `shared-${i}`, body: d.body, shared: true, createdAt: d.on }));

export async function loadMyResearch(admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId" | "teamId">, today: string, opts: { /** False leaves what the person keeps private unread, for someone else looking (`view-as.ts`). */ own?: boolean; /** False leaves the older publication, award and trial tables unread: the redesigned page shows the Atlas record. */ tables?: boolean } = {}): Promise<ResearchFacts | null> {
  const [facts, publications, awards, trials, directions, cadence, outside, waiting, catalog] = await Promise.all([
    loadInvestigatorFacts(admin, link, today, { own: opts.own }),
    opts.tables === false ? null : readPublications(admin, link.investigatorId).catch(() => null),
    opts.tables === false ? null : readAwards(admin, link.investigatorId).catch(() => null),
    opts.tables === false ? null : readTrials(admin, link.investigatorId).catch(() => null),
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
  return { facts, publications, awards: awards ? awards.length : null, trials, directions, learnedElsewhere, waiting, cadence, index: catalog.index, limited: catalog.limited };
}
