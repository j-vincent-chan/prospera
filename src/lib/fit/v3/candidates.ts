import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPublicRecords } from "../v2/load";
import { loadFitEvidenceSource } from "../evidence-source";
import type { Dossier } from "../v2/evidence";
import { cosine, parseVector } from "../vectors";
import { announcementText, directInput } from "./grade-input";
import { checkFitProfiles } from "./profile-gaps";
export { announcementText } from "./grade-input";

/**
 * Why a pair is on the list. "search" is the ordinary shortlist. The other
 * two are added after it and never take a place from it:
 *   - "award": the person's own award records name a project this notice
 *     (or the notice it reissues) has funded. Someone already on the award
 *     being renewed is always scored, however their other work reads.
 *   - "kept": the pair already has a live Strong or Moderate grade on
 *     exactly this evidence. Adding people to the pool must not switch a
 *     good grade off.
 */
export type Why = "search" | "award" | "kept";
export type Candidate = {
  investigator_id: string;
  opportunity_id: string;
  token: string;
  evidence: Dossier;
  why?: Why;
};
/** A live Strong or Moderate grade, with the token of the evidence it was given. */
export type Kept = { investigator_id: string; opportunity_id: string; token: string };
type Profile = { id: string; records: Record<string, string>; vector: number[] };
/** `awards`: core project numbers funded under this notice or the notice it reissues. Absent in older saved inventories. */
type Announcement = Omit<Dossier, "records" | "case"> & { id: string; vector: number[]; awards?: string[] };

const coreProject = /\b[A-Z][A-Z0-9]{2}[A-Z]{2}\d{6}\b/g;
/** Pure. Who holds each award: core project number to the people whose award lines (keys G1..) name it. */
export function awardHolders(profiles: Profile[]) {
  const holders = new Map<string, string[]>();
  for (const p of profiles)
    for (const [key, line] of Object.entries(p.records))
      if (key.startsWith("G"))
        for (const award of new Set(line.toUpperCase().match(coreProject) ?? []))
          holders.set(award, [...(holders.get(award) ?? []), p.id]);
  return holders;
}

/**
 * How many people are shortlisted for one notice: ten for every 144 people
 * who have public records. People with no records are never shortlisted, so
 * they are not counted either: a record added with nothing in it (one made
 * from Atlas before its evidence is read, say) must not widen the shortlist
 * and send more existing people to a paid review.
 */
export const poolSize = (n: number) => Math.min(n, Math.max(10, Math.round((n * 10) / 144)));
function terms(text: string) {
  return new Set(text.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? []);
}

// Reciprocal rank fusion for retrieval only. No grade, threshold or reviewer data enters this step.
export function retriever(profiles: Profile[]) {
  const df = new Map<string, number>();
  const index = profiles
    .filter((p) => Object.keys(p.records).length)
    .map((p) => {
      const words = terms(Object.values(p.records).join(" "));
      for (const w of words) df.set(w, (df.get(w) ?? 0) + 1);
      return { ...p, words };
    });
  return (notice: Announcement) => {
    const title = terms(notice.title),
      body = terms(notice.sponsor_document.slice(0, 22000));
    const ranked = index.map((p) => {
      let weight = 0;
      for (const w of p.words)
        if (title.has(w) || body.has(w))
          weight += (title.has(w) ? 5 : 1) * Math.log((index.length + 1) / (df.get(w)! + 1)) ** 2;
      return {
        p,
        lex: weight / Math.sqrt(50 + p.words.size),
        semantic: cosine(p.vector, notice.vector),
        rank: 0,
      };
    });
    for (const key of ["lex", "semantic"] as const) {
      ranked.sort((a, b) => b[key] - a[key] || a.p.id.localeCompare(b.p.id));
      ranked.forEach((r, i) => {
        if (r[key] > 0) r.rank += 1 / (10 + i);
      });
    }
    return ranked
      .sort((a, b) => b.rank - a.rank || a.p.id.localeCompare(b.p.id))
      .slice(0, poolSize(index.length))
      .map((r) => r.p);
  };
}
export async function inventory(db: SupabaseClient, channel: "browser" | "automatic" | "all" = "all") {
  const profiles: Profile[] = [];
  // A person returning to Fit may still have a vector for an older profile.
  // Keep word search available without treating that vector as current.
  const hashes = (await loadFitEvidenceSource(db)) === "atlas" ? new Map<string, string>() : null;
  if (hashes) {
    for (let start = 0; ; start += 500) {
      const { data, error } = await db.from("fit_atlas_records").select("investigator_id,search_hash")
        .order("investigator_id").range(start, start + 499);
      if (error) throw Error("Cannot check Fit search text");
      for (const row of data) hashes.set(row.investigator_id, row.search_hash);
      if (data.length < 500) break;
    }
  }
  const vectors = new Map<string, number[]>();
  for (const kind of ["investigator", "opportunity"]) {
    for (let start = 0; ; start += 500) {
      const key = kind + "_id";
      const { data, error } = await db
        .from(kind + "_embeddings")
        .select(key + ",embedding" + (kind === "investigator" && hashes ? ",content_hash" : ""))
        .order(key)
        .range(start, start + 499);
      if (error) throw Error(error.message);
      for (const row of data as unknown as Record<string, string>[]) {
        if (kind === "investigator" && hashes && (!row.content_hash || hashes.get(row[key]) !== row.content_hash)) continue;
        vectors.set(row[key], parseVector(row.embedding) ?? []);
      }
      if (data.length < 500) break;
    }
  }
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from("investigators")
      .select("investigator_id:id")
      .is("archived_at", null)
      .order("id")
      .range(start, start + 499);
    if (error) throw Error(error.message);
    for (let i = 0; i < data.length; i += 6)
      profiles.push(
        ...(await Promise.all(
          data.slice(i, i + 6).map(async ({ investigator_id: id }) => ({
            id,
            vector: vectors.get(id) ?? [],
            records: (await loadPublicRecords(db, id)).records,
          })),
        )),
      );
    if (data.length < 500) break;
  }
  // A link may have arrived since the last sync. Inventory is read-only,
  // so report gaps without filling them or rebuilding a person's evidence.
  if (hashes) {
    const ids = profiles.filter((p) => !hashes.has(p.id)).map((p) => p.id);
    const gaps = await checkFitProfiles(db, { investigatorIds: ids });
    if (gaps.ready || gaps.conflicts || gaps.pending || gaps.existing) {
      const message = "Fit profiles need reconciliation before activation. Run npm run fit:missing-profiles.";
      if (channel === "automatic") throw Error(message);
      console.warn(message, gaps);
    }
  }
  const notices: Announcement[] = [],
    skipped: string[] = [];
  // No dependency on the old NIH-only model. The same Pacific calendar
  // gates the catalog, recommendations and reservations in Postgres.
  const ids: string[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = db
      .from("fit_v3_inventory")
      .select("id")
      .eq("availability", "open")
      .eq("copy_number", 1)
      .eq("has_sections", true);
    if (channel !== "all") query = query.eq("browser_only", channel === "browser");
    const { data, error } = await query.order("id").range(offset, offset + 499);
    if (error) throw Error(error.message);
    ids.push(...data.map((r) => r.id));
    if (data.length < 500) break;
  }
  for (let start = 0; start < ids.length; start += 20) {
    const group = ids.slice(start, start + 20);
    const { data, error } = await db
      .from("funding_opportunities")
      .select("id,title,opportunity_number,guide_sections")
      .in("id", group)
      .order("id");
    if (error || data.length !== group.length) throw Error(error?.message ?? "Incomplete inventory");
    for (const n of data) {
      const sponsor_document = announcementText(n.guide_sections);
      if (
        !sponsor_document ||
        !n.opportunity_number?.trim() ||
        n.opportunity_number.length > 1200 ||
        !n.title?.trim() ||
        n.title.length > 1200
      ) {
        skipped.push(n.id);
        continue;
      }
      notices.push({
        id: n.id,
        title: n.title,
        notice: n.opportunity_number,
        sponsor_document,
        vector: vectors.get(n.id) ?? [],
      });
    }
  }
  if (!profiles.length || !notices.length) throw Error("Empty matching inventory");
  // Awards already made under each notice (or the notice it reissues), from the public RePORTER copy.
  const byNumber = new Map<string, Set<string>>();
  const numbers = [...new Set(notices.map((n) => n.notice))];
  for (let start = 0; start < numbers.length; start += 20) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db
        .from("opportunity_exemplars")
        .select("opportunity_number,core_project_num")
        .in("opportunity_number", numbers.slice(start, start + 20))
        .not("core_project_num", "is", null)
        .order("opportunity_number")
        .order("project_num")
        .range(offset, offset + 999);
      if (error) throw Error(error.message);
      for (const r of data)
        byNumber.set(
          r.opportunity_number,
          (byNumber.get(r.opportunity_number) ?? new Set()).add(String(r.core_project_num).toUpperCase()),
        );
      if (data.length < 1000) break;
    }
  }
  for (const n of notices) n.awards = [...(byNumber.get(n.notice) ?? [])].sort();
  // Live good grades. A manual decision below Moderate is not one: the view reports the settled grade.
  const kept: Kept[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db
      .from("fit_v3_ranked")
      .select("investigator_id,opportunity_id,token")
      .in("tier", ["strong", "moderate"])
      .order("investigator_id")
      .order("opportunity_id")
      .range(offset, offset + 999);
    if (error) throw Error(error.message);
    kept.push(...data);
    if (data.length < 1000) break;
  }
  return { profiles, notices, skipped, kept };
}
type Inventory = { profiles: Profile[]; notices: Announcement[]; skipped: string[]; kept?: Kept[] };
export async function candidates(source: Inventory) {
  const retrieve = retriever(source.profiles);
  const people = new Map(source.profiles.filter((p) => Object.keys(p.records).length).map((p) => [p.id, p]));
  const holders = awardHolders([...people.values()]);
  const keptFor = new Map<string, Kept[]>();
  for (const k of source.kept ?? [])
    keptFor.set(k.opportunity_id, [...(keptFor.get(k.opportunity_id) ?? []), k]);
  const rows: Candidate[] = [];
  for (const n of source.notices) {
    const listed = new Set<string>();
    const add = async (p: Profile, why: Why, only?: string) => {
      if (listed.has(p.id)) return;
      const { evidence, token } = await directInput(p, n);
      // A kept grade describes the evidence it was given. If that has changed, the search decides as usual.
      if (only && only !== token) return;
      listed.add(p.id);
      rows.push({ investigator_id: p.id, opportunity_id: n.id, evidence, token, why });
    };
    for (const p of retrieve(n)) await add(p, "search");
    const onAward = [...new Set((n.awards ?? []).flatMap((a) => holders.get(a.toUpperCase()) ?? []))].sort();
    for (const id of onAward) await add(people.get(id)!, "award");
    for (const k of [...(keptFor.get(n.id) ?? [])].sort((a, b) => a.investigator_id.localeCompare(b.investigator_id))) {
      const p = people.get(k.investigator_id);
      if (p) await add(p, "kept", k.token);
    }
  }
  if (!rows.length) throw Error("No verifiable candidates");
  return rows;
}
