/**
 * "Is this yours?": papers that carry the person's name and that nothing
 * else confirms are theirs, for the person to settle on My research. Server
 * only, except `buildWaiting`, which is pure.
 *
 * What holds here:
 *   - A paper is asked about only while it waits: unverified, and nobody has
 *     answered. One that Atlas already accepts for them is not asked about.
 *   - An answer is written only on a waiting paper of that person's, so it
 *     can never change one the office or another source has settled.
 *   - A later refresh keeps the answer: a row with `reviewed_at` is left as
 *     it is (`pubmed-ingest.ts`, `refresh-sources.ts`).
 *   - `reviewed_by` stays empty. It names an account of the office, and here
 *     the person answered for themselves.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { acceptedByAtlas } from "@/lib/investigators/profiles-listing";

const TABLE = "investigator_publications";
const READ_MAX = 200;
export const WAITING_SHOWN = 5;
/** Undo is offered in the message that follows an answer, and is taken for this long. */
const UNDO_MS = 60 * 60 * 1000;

export type WaitingPaper = { id: string; pmid: string; title: string | null; journal: string | null; publishedOn: string | null; authors: readonly string[] };
export type WaitingAnswer = "mine" | "not_mine";
export type WaitingList = { rows: Array<{ id: string; title: string; authors: string | null; line: string; href: string; /** The year it was published, where one is on record. */ year?: number | null }>; more: number };

/** Newest first. Never rejects: a list that cannot be read is a list with nothing to ask. */
export async function readWaiting(admin: SupabaseClient, investigatorId: string): Promise<WaitingPaper[]> {
  try {
    const { data, error } = await admin
      .from(TABLE)
      .select("id, pmid, title, journal, publication_date, authors:raw_json->authors")
      .eq("investigator_id", investigatorId)
      .eq("identity_status", "unverified")
      .is("reviewed_at", null)
      .order("publication_date", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .limit(READ_MAX);
    if (error || !data?.length) return [];
    const rows = data as unknown as Array<{ id: string; pmid: string; title: string | null; journal: string | null; publication_date: string | null; authors?: unknown }>;
    const accepted = await acceptedByAtlas(admin, investigatorId, rows.map((r) => String(r.pmid)));
    return rows
      .filter((r) => !accepted.has(String(r.pmid)))
      .map((r) => ({
        id: r.id,
        pmid: String(r.pmid),
        title: r.title,
        journal: r.journal,
        publishedOn: r.publication_date,
        authors: Array.isArray(r.authors) ? r.authors.flatMap((a) => (typeof (a as { name?: unknown } | null)?.name === "string" ? [(a as { name: string }).name] : [])) : [],
      }));
  } catch {
    return [];
  }
}

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Pure. The first three authors, anyone with the person's last name, and the last author: "Ruiz A, Osei B, Lind C … Chen M … Park J". */
export function authorLine(authors: readonly string[], personName: string): string | null {
  if (!authors.length) return null;
  const last = plain(personName.trim().split(/\s+/).pop() ?? "");
  const keep = authors.flatMap((a, i) => (authors.length <= 6 || i < 3 || i === authors.length - 1 || (last && plain(a).split(/\s+/).includes(last)) ? [i] : []));
  return keep.map((i, n) => (n === 0 ? "" : i === keep[n - 1]! + 1 ? ", " : " … ") + authors[i]!).join("");
}

/** Pure. */
export function buildWaiting(papers: readonly WaitingPaper[], personName: string): WaitingList {
  return {
    rows: papers.slice(0, WAITING_SHOWN).map((p) => ({
      id: p.id,
      title: p.title?.trim() || `PubMed ${p.pmid}`,
      authors: authorLine(p.authors, personName),
      line: [p.journal?.trim(), p.publishedOn?.slice(0, 4)].filter(Boolean).join(" · "),
      href: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(p.pmid)}/`,
      year: /^\d{4}/.test(p.publishedOn ?? "") ? Number(p.publishedOn!.slice(0, 4)) : null,
    })),
    more: Math.max(0, papers.length - WAITING_SHOWN),
  };
}

/** Keeps one answer. False when the paper is not theirs to answer, or is not waiting any more. */
export async function answerWaiting(admin: SupabaseClient, input: { investigatorId: string; id: string; answer: WaitingAnswer; now: Date }): Promise<boolean> {
  const mine = input.answer === "mine";
  const { data, error } = await admin
    .from(TABLE)
    .update({ identity_status: mine ? "verified" : "rejected", match_confidence: mine ? "high" : "low", reviewed_at: input.now.toISOString(), reviewed_by: null, ...(mine ? { identity_method: "manual" } : {}) })
    .eq("id", input.id)
    .eq("investigator_id", input.investigatorId)
    .eq("identity_status", "unverified")
    .is("reviewed_at", null)
    .select("id");
  return !error && (data?.length ?? 0) === 1;
}

/** Puts a paper back to waiting, within the hour, and only where the answer was the person's own. Every waiting paper is `name_only`. */
export async function undoWaiting(admin: SupabaseClient, input: { investigatorId: string; id: string; answer: WaitingAnswer; now: Date }): Promise<boolean> {
  const { data, error } = await admin
    .from(TABLE)
    .update({ identity_status: "unverified", identity_method: "name_only", match_confidence: "medium", reviewed_at: null, reviewed_by: null })
    .eq("id", input.id)
    .eq("investigator_id", input.investigatorId)
    .eq("identity_status", input.answer === "mine" ? "verified" : "rejected")
    .is("reviewed_by", null)
    .gte("reviewed_at", new Date(input.now.getTime() - UNDO_MS).toISOString())
    .select("id");
  return !error && (data?.length ?? 0) === 1;
}
