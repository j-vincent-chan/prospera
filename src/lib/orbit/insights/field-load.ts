/**
 * Reads which field of science each person and notice stands in (Insights,
 * step 7c). Server only, and read only: it writes nothing, never contacts
 * Atlas, and calls no model.
 *
 * People are placed from Prospera's copy of Atlas. That reads every theme
 * and paper, so it is worked out once for each copy of Atlas and kept for a
 * day, and only the answers are kept. What a notice is about was read
 * beforehand and stored (`docs/insights/FIELD_PROPOSAL.md`). It is kept for
 * five minutes. Both are kept under a digest of the list of fields, so a
 * change to the list shows at once.
 *
 * What is kept is the same for every viewer. The caller keeps to the people
 * its viewer may see.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import type { AtlasPaper, AtlasPaperTheme, AtlasTheme } from "@/lib/atlas-share/contract";
import { readAtlasAsOf } from "@/lib/atlas-share/people";
import { fetchMeshDescriptorRows } from "@/lib/fit/classify/mesh-db";
import type { OrbitContext } from "@/lib/orbit/context";
import type { FieldFacts, NoticeField } from "@/lib/orbit/insights/field";
import { FIELDS, KEPT_SHELVES } from "@/lib/orbit/insights/field-list";
import { fieldsOfPerson, headingIndex, labelsOf, shelfNames, type PersonFields, type ShelfKey } from "@/lib/orbit/insights/fields";
import { shelvesOfNotice, vocabularyOf, type NoticeKind, type NoticeSubjectEvidence } from "@/lib/orbit/insights/notice-subjects";
import { FIELD_PAPERS, FIELD_VOTES, FIELD_YEARS } from "@/lib/orbit/insights/rules";
import { digest } from "@/lib/orbit/insights/settle";
import { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

const DAY_SECONDS = 24 * 60 * 60;
/** Changes whenever what is kept changes shape, so new code never reads what an older version kept. */
const REVISION = "2";
/** Changes with the list of fields or a rule of placing. */
export const LIST_DIGEST = digest(JSON.stringify([FIELDS, KEPT_SHELVES, FIELD_PAPERS, FIELD_YEARS, FIELD_VOTES]));

/** Every row, or a throw: a field counted from part of the record would mislead. */
async function every<T>(db: SupabaseClient, table: string, columns: string, order: readonly string[], narrow: (q: ReturnType<ReturnType<SupabaseClient["from"]>["select"]>) => typeof q = (q) => q): Promise<T[]> {
  const { data, error, truncated } = await fetchAllRows<T>(async (from, to) => {
    let q = narrow(db.from(table).select(columns));
    for (const c of order) q = q.order(c, { ascending: true });
    const r = await q.range(from, to);
    return { data: r.data as T[] | null, error: r.error };
  });
  if (error || truncated) throw new Error(`${table} could not be read in full: ${error ?? "too many rows"}`);
  return data;
}

function service(): SupabaseClient {
  const db = createServiceRoleClient();
  if (!db) throw new Error("no service-role client");
  return db;
}

type KeptPeople = { labels: string[]; names: Array<[ShelfKey, string]>; people: Array<[string, PersonFields]> };

/** Everyone in Prospera's copy of Atlas whom Prospera knows, in their fields, and the name of every shelf there can be. */
export async function peopleInFields(db: SupabaseClient, year: string): Promise<KeptPeople> {
  const [mesh, people, themes, paperThemes, papers] = await Promise.all([
    fetchMeshDescriptorRows(db),
    every<{ person_id: string; investigator_id: string | null }>(db, "atlas_people_summary", "person_id, investigator_id", ["person_id"]),
    every<AtlasTheme>(db, "atlas_themes", "person_id, community, theme_index, name, is_primary, is_other, subjects", ["person_id", "community", "theme_index"], (q) => q.eq("is_primary", true)),
    every<AtlasPaperTheme>(db, "atlas_paper_themes", "person_id, community, is_primary, pmid, theme_index, theme_subjects", ["person_id", "community", "pmid"], (q) => q.eq("is_primary", true)),
    every<AtlasPaper>(db, "atlas_papers", "person_id, pmid, year, is_correction_notice, retracted", ["person_id", "pmid"]),
  ]);
  if (!people.length) throw new Error("the copy of Atlas is empty");
  const by = <T extends { person_id: string }>(rows: readonly T[]) => {
    const out = new Map<string, T[]>();
    for (const r of rows) {
      const list = out.get(r.person_id);
      if (list) list.push(r);
      else out.set(r.person_id, [r]);
    }
    return out;
  };
  const [themesOf, placesOf, papersOf] = [by(themes), by(paperThemes), by(papers)];
  const index = headingIndex(mesh);
  const nameOf = shelfNames(mesh);
  const tops = Array.from(new Set(mesh.flatMap((m) => m.tree_numbers).filter((t) => /^(C\d{2}|F03)$/.test(t)))).sort();
  return {
    labels: labelsOf(index),
    names: [...FIELDS.map((f) => f.key as ShelfKey), ...tops.map((t) => `mesh:${t}` as const)].map((key) => [key, nameOf(key)]),
    people: people.flatMap(({ person_id: id, investigator_id }) => (investigator_id ? [[investigator_id, fieldsOfPerson({ id, themes: themesOf.get(id) ?? [], paperThemes: placesOf.get(id) ?? [], papers: papersOf.get(id) ?? [] }, `${year}-12-31`, index)] as [string, PersonFields]] : [])),
  };
}

const keptPeople = (generation: number, year: string) =>
  unstable_cache(() => peopleInFields(service(), year), ["orbit-insights-field-people", REVISION, LIST_DIGEST, String(generation), year], { revalidate: DAY_SECONDS });

type NoticeRow = { id: string; insight_subjects_kind: NoticeKind; insight_subjects_evidence: NoticeSubjectEvidence | null };

/** Every notice that was read, with its fields. One that was not read is not here. */
export async function noticesInFields(db: SupabaseClient): Promise<Array<[string, NoticeField]>> {
  const rows = await every<NoticeRow>(db, "funding_opportunities", "id, insight_subjects_kind, insight_subjects_evidence", ["id"], (q) => q.not("insight_subjects_kind", "is", null));
  // What an unsettled reading proposed is kept with it, and is not an answer.
  const subjectsOf = (r: NoticeRow) => (r.insight_subjects_kind === "subjects" ? (r.insight_subjects_evidence?.subjects ?? []) : []);
  const uis = Array.from(new Set(rows.flatMap((r) => subjectsOf(r).map((s) => s.ui)))).sort();
  const pieces = Array.from({ length: Math.ceil(uis.length / 150) }, (_, i) => uis.slice(i * 150, (i + 1) * 150));
  const headings = (await Promise.all(pieces.map((piece) => every<{ ui: string; name: string; tree_numbers: string[] }>(db, "mesh_descriptors", "ui, name, tree_numbers", ["ui"], (q) => q.in("ui", piece))))).flat();
  const vocabulary = vocabularyOf(headings);
  return rows.map((r) => {
    const subjects = subjectsOf(r);
    return [r.id, { kind: r.insight_subjects_kind, shelves: shelvesOfNotice(subjects, vocabulary), research: r.insight_subjects_evidence?.research ?? null, subjects: subjects.map((s) => s.name), quote: (subjects.find((s) => s.lead) ?? subjects[0])?.quote ?? null }];
  });
}

const keptNotices = unstable_cache(() => noticesInFields(service()), ["orbit-insights-field-notices", REVISION, LIST_DIGEST], { revalidate: 5 * 60 });

/** "off" where this site does not read Atlas, null when either half could not be read. */
export async function loadFieldFacts(context: Pick<OrbitContext, "fixtures" | "today">, db: SupabaseClient): Promise<FieldFacts | "off" | null> {
  if (!peopleAtlasOn(context)) return "off";
  try {
    const asOf = await readAtlasAsOf(db);
    if (!asOf) throw new Error("the copy of Atlas has never been filled");
    const [people, notices] = await Promise.all([keptPeople(asOf.generation, context.today.slice(0, 4))(), keptNotices()]);
    return { names: new Map(people.names), people: new Map(people.people), notices: new Map(notices), labels: new Set(people.labels) };
  } catch (e) {
    console.warn(`[orbit:insights] fields: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
