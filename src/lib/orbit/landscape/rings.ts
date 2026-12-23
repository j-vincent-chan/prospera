/**
 * Many people's rings at once, for Landscape. Server only.
 *
 * A ring is drawn from every verified paper a person has, with its subject
 * headings. One person's page reads that for one person. Landscape needs it
 * for a whole community, and reading every paper on each visit is the kind
 * of read that has stalled the database before. So here:
 *
 *   - each person's ring is worked out once and kept in Next's data cache
 *     for a day, under the directory's tag, so a change to the directory
 *     drops it;
 *   - what is kept is the finished layout, a few thousand numbers, and not
 *     the papers;
 *   - on a cold cache the people are read a few at a time, never all at
 *     once, and for a few seconds at most. What was read is kept, so the
 *     next visit goes further;
 *   - a ring with many papers carries a sample of its dashes, so a page of
 *     rings stays light;
 *   - the caller caps how many people it asks for (`MAX_RINGS`).
 *
 * The cached function makes its own service-role client, since a
 * request-bound client cannot be captured by `unstable_cache`. Publications
 * are the public record every signed-in user may already read, and the page
 * that asks has passed Orbit's gate. Without a service-role client the ring
 * is read with the caller's own client and not cached.
 *
 * A read that fails is not cached: it throws, and the person's ring comes
 * back as null, which the page says could not be read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { DIRECTORY_TAG } from "@/lib/investigators/cached-directory";
import { readPublications } from "@/lib/orbit/people/load";
import { buildRing, compactRing, SMALL_RING_DASHES, type SmallRing } from "@/lib/orbit/ring";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

const DAY_SECONDS = 24 * 60 * 60;
/** People read side by side on a cold cache. */
export const RING_BATCH = 6;
/** How long one visit reads for before it stops and shows what it has. What it read is kept, so the next visit goes further. */
export const RING_BUDGET_MS = 8_000;

async function ringFor(db: SupabaseClient, id: string): Promise<SmallRing> {
  const papers = await readPublications(db, id);
  if (!papers) throw new Error("publications could not be read");
  return compactRing(buildRing(papers, id), { maxDashes: SMALL_RING_DASHES });
}

/** Said by the cached read when there is no service-role client. It is thrown, so it is never kept in the cache. */
const NO_SERVICE_CLIENT = "no service-role client";

const cachedRing = unstable_cache(
  async (id: string): Promise<SmallRing> => {
    const admin = createServiceRoleClient();
    if (!admin) throw new Error(NO_SERVICE_CLIENT);
    return ringFor(admin, id);
  },
  ["orbit-landscape-ring"],
  { revalidate: DAY_SECONDS, tags: [DIRECTORY_TAG] },
);

const warn = (e: unknown): null => {
  console.warn(`[orbit:landscape] ring: ${e instanceof Error ? e.message : String(e)}`);
  return null;
};

/** One person's ring: from the cache, or read with the caller's client where there is no service client. Null when it could not be read. Never throws. */
async function ringOf(db: SupabaseClient, id: string): Promise<SmallRing | null> {
  try {
    return await cachedRing(id);
  } catch (e) {
    // A read that failed is not tried a second time with another client: that would double the load on a database that is already slow.
    if (!(e instanceof Error) || e.message !== NO_SERVICE_CLIENT) return warn(e);
  }
  return ringFor(db, id).catch(warn);
}

/**
 * The rings of these people, a few at a time. A person whose papers could
 * not be read has null. Once the time allowed has passed no more are
 * started, and the people not reached are left out of the answer: the page
 * says they were not read this time.
 */
export async function loadRings(db: SupabaseClient, ids: readonly string[], opts: { budgetMs?: number; now?: () => number } = {}): Promise<Map<string, SmallRing | null>> {
  const now = opts.now ?? Date.now;
  const stopAt = now() + (opts.budgetMs ?? RING_BUDGET_MS);
  const out = new Map<string, SmallRing | null>();
  const unique = Array.from(new Set(ids));
  for (let i = 0; i < unique.length; i += RING_BATCH) {
    if (i > 0 && now() > stopAt) break;
    const batch = unique.slice(i, i + RING_BATCH);
    const rings = await Promise.all(batch.map((id) => ringOf(db, id)));
    batch.forEach((id, k) => out.set(id, rings[k] ?? null));
  }
  return out;
}
