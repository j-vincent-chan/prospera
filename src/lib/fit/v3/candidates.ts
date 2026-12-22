import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPublicRecords } from "../v2/load";
import { dossier, type Dossier } from "../v2/evidence";
import { cosine, parseVector } from "../vectors";
import { instructions } from "./prompt";
import { tokenFor } from "./review";

export type Candidate = { investigator_id: string; opportunity_id: string; token: string; evidence: Dossier };
type Profile = { id: string; records: Record<string, string>; vector: number[] };
type Announcement = Omit<Dossier, "records" | "case"> & { id: string; vector: number[] };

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
      .slice(0, poolSize(profiles.length))
      .map((r) => r.p);
  };
}
export async function inventory(
  db: SupabaseClient,
  today = new Date().toISOString().slice(0, 10),
  since?: string,
) {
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
          data
            .slice(i, i + 6)
            .map(async ({ investigator_id: id }) => ({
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
  for (let start = 0; ; start += 20) {
    const { data, error } = await db
      .from("opportunity_fit_profiles")
      .select("opportunity_id,funding_opportunities!inner(title,opportunity_number,guide_sections)")
      .or("close_date.gte." + today + ",next_due.gte." + today + ",expiration_date.gte." + today, {
        referencedTable: "funding_opportunities",
      })
      .not("profile", "is", null)
      .order("opportunity_id")
      .range(start, start + 19);
    if (error) throw Error(error.message);
    for (const row of data) {
      const id = row.opportunity_id,
        n = row.funding_opportunities as unknown as {
          title: string;
          opportunity_number: string;
          guide_sections: { heading: string; text: string }[];
        };
      const sponsor_document = Array.isArray(n.guide_sections)
        ? n.guide_sections
            .map((s) => s.heading + "\n" + s.text)
            .join("\n\n")
            .trim()
        : "";
      if (sponsor_document.length < 80 || !n.opportunity_number) {
        skipped.push(id);
        continue;
      }
      notices.push({
        id,
        title: n.title,
        notice: n.opportunity_number,
        sponsor_document,
        vector: vectors.get(id) ?? [],
      });
    }
    if (data.length < 20) break;
  }
  // New Guide notices can enter directly without a paid v1 profile.
  // Older unprofiled inventory is outside the approved initial cohort.
  if (since) {
    const seen = new Set(notices.map((n) => n.id));
    for (let offset = 0; ; offset += 20) {
      const { data, error } = await db
        .from("funding_opportunities")
        .select("id,title,opportunity_number,guide_sections")
        .gte("created_at", since)
        .not("guide_sections", "is", null)
        .or("close_date.gte." + today + ",next_due.gte." + today + ",expiration_date.gte." + today)
        .order("id")
        .range(offset, offset + 19);
      if (error) throw Error(error.message);
      for (const n of data) {
        if (seen.has(n.id) || !Array.isArray(n.guide_sections)) continue;
        const sponsor_document = n.guide_sections
          .map((s) => s.heading + "\n" + s.text)
          .join("\n\n")
          .trim();
        if (!n.opportunity_number || sponsor_document.length < 80) continue;
        notices.push({
          id: n.id,
          title: n.title,
          notice: n.opportunity_number,
          sponsor_document,
          vector: vectors.get(n.id) ?? [],
        });
      }
      if (data.length < 20) break;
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
