import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPublicRecords } from "../v2/load";
import { dossier, type Dossier } from "../v2/evidence";
import { cosine, parseVector } from "../vectors";
import { instructions } from "./prompt";
import { tokenFor } from "./review";

export type Candidate = { investigator_id: string; opportunity_id: string; token: string; evidence: Dossier };
type Profile = { id: string; records: Record<string, string>; vector: number[] };
type Announcement = Omit<Dossier, "records" | "case"> & { id: string; vector: number[] };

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
export function announcementText(sections: unknown) {
  if (
    !Array.isArray(sections) ||
    !sections.every((s) => typeof s?.heading === "string" && typeof s.text === "string") ||
    !sections.some((s) => s.text.trim())
  )
    return null;
  const value = sections
    .map((s) => s.heading + "\n" + s.text)
    .join("\n\n")
    .trim();
  return value.length >= 80 && value.length <= 2000000 ? value : null;
}
export async function inventory(db: SupabaseClient, channel: "browser" | "automatic" | "all" = "all") {
  const profiles: Profile[] = [];
  const vectors = new Map<string, number[]>();
  for (const kind of ["investigator", "opportunity"]) {
    for (let start = 0; ; start += 500) {
      const key = kind + "_id";
      const { data, error } = await db
        .from(kind + "_embeddings")
        .select(key + ",embedding")
        .order(key)
        .range(start, start + 499);
      if (error) throw Error(error.message);
      for (const row of data as unknown as Record<string, string>[])
        vectors.set(row[key], parseVector(row.embedding) ?? []);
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
  return { profiles, notices, skipped };
}
export async function candidates(source: Awaited<ReturnType<typeof inventory>>) {
  const retrieve = retriever(source.profiles);
  const rows: Candidate[] = [];
  for (const n of source.notices) {
    for (const p of retrieve(n)) {
      const evidence = dossier.parse({
        case: "F" + p.id + "-" + n.id,
        title: n.title,
        notice: n.notice,
        sponsor_document: n.sponsor_document,
        records: p.records,
      });
      const token = await tokenFor({ mode: "direct", dossier: evidence }, instructions("direct"));
      rows.push({ investigator_id: p.id, opportunity_id: n.id, evidence, token });
    }
  }
  if (!rows.length) throw Error("No verifiable candidates");
  return rows;
}
