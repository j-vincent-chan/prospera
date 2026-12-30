/**
 * Reads who wrote each of some papers, by PubMed number. Server only, and
 * read only. The caller has already settled whose papers they are.
 *
 * Null where the lists cannot be read at all, which includes a database
 * that does not have the table yet: the page then says they have not been
 * read, and never shows a short list as if it were the whole.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { buildCoAuthors, type CoAuthorsView, type OwnPaper, type PaperAuthors } from "@/lib/orbit/coauthors/model";
import { fixturePaperAuthors } from "@/lib/orbit/fixtures/coauthors";

export const AUTHORS_TABLE = "paper_authors";
/** How many papers one read names. */
const CHUNK = 200;
/** The most papers read for one person. */
const MOST = 3000;

export async function loadPaperAuthors(admin: SupabaseClient, pmids: readonly string[]): Promise<Map<string, PaperAuthors> | null> {
  const wanted = Array.from(new Set(pmids.filter((p) => /^\d{1,12}$/.test(p)))).slice(0, MOST);
  const out = new Map<string, PaperAuthors>();
  try {
    for (let i = 0; i < wanted.length; i += CHUNK) {
      const { data, error } = await admin.from(AUTHORS_TABLE).select("pmid, authors, author_count").in("pmid", wanted.slice(i, i + CHUNK)).limit(CHUNK);
      if (error) return null;
      for (const row of (data ?? []) as Array<{ pmid: string; authors: unknown; author_count: number | null }>) {
        const authors = Array.isArray(row.authors) ? row.authors.filter((a): a is string => typeof a === "string") : [];
        out.set(row.pmid, { authors, count: row.author_count ?? authors.length });
      }
    }
  } catch {
    return null;
  }
  return out;
}

/**
 * Everyone the person has written with, from their own counted papers.
 * `admin` is null in fixtures mode, where the author lists are invented.
 * Never rejects.
 */
export async function loadOwnCoAuthors(admin: SupabaseClient | null, input: { name: string; today: string; papers: readonly OwnPaper[] }): Promise<CoAuthorsView> {
  const pmids = input.papers.map((p) => p.pmid);
  const authors = admin ? await loadPaperAuthors(admin, pmids) : fixturePaperAuthors(input.name, pmids);
  return buildCoAuthors({ ...input, authors });
}
