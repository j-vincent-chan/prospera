/**
 * Reads who wrote each of some papers, by PubMed number. Server only, and
 * read only. The caller has already settled whose papers they are.
 *
 * Null where the lists cannot be read at all, which includes a database
 * that does not have the table yet: the page then says they have not been
 * read, and never shows a short list as if it were the whole.
 *
 * Full names are a later column (20270125100000). A database without it is
 * read as before, and every name stays as PubMed's summary prints it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { buildCoAuthors, type CoAuthorsView, type OwnPaper, type PaperAuthors } from "@/lib/orbit/coauthors/model";
import { fixturePaperAuthors } from "@/lib/orbit/fixtures/coauthors";

export const AUTHORS_TABLE = "paper_authors";
const COLUMNS = "pmid, authors, author_count";
/** How many papers one read names. */
const CHUNK = 200;
/** The most papers read for one person. */
const MOST = 3000;

export async function loadPaperAuthors(admin: SupabaseClient, pmids: readonly string[]): Promise<Map<string, PaperAuthors> | null> {
  const wanted = Array.from(new Set(pmids.filter((p) => /^\d{1,12}$/.test(p)))).slice(0, MOST);
  const out = new Map<string, PaperAuthors>();
  type Row = { pmid: string; authors: unknown; author_count: number | null; full_names?: unknown };
  const strings = (v: unknown): string[] | null => (Array.isArray(v) && v.every((a) => typeof a === "string") ? (v as string[]) : null);
  let columns = `${COLUMNS}, full_names`;
  try {
    for (let i = 0; i < wanted.length; i += CHUNK) {
      const read = (cols: string) => admin.from(AUTHORS_TABLE).select(cols).in("pmid", wanted.slice(i, i + CHUNK)).limit(CHUNK);
      let { data, error } = await read(columns);
      // No full names in this database yet: read what there is, and do not ask again.
      if (error && columns !== COLUMNS) ({ data, error } = await read((columns = COLUMNS)));
      if (error) return null;
      for (const row of (data ?? []) as unknown as Row[]) {
        const kept = Array.isArray(row.authors) ? row.authors : [];
        const authors = kept.filter((a): a is string => typeof a === "string");
        // A full name stands beside the name it belongs to, so the two lists are used together only where they are the same length.
        const full = authors.length === kept.length ? strings(row.full_names) : null;
        out.set(row.pmid, { authors, count: row.author_count ?? authors.length, ...(full && full.length === authors.length ? { full } : {}) });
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
