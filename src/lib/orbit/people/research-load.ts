/**
 * Loaders for the Atlas-style People pages (owner's request, 2026-12-24).
 * Server only, and read only: nothing here writes.
 *
 * The switch: the new pages show in fixtures mode, and on a live site only
 * where `ORBIT_PEOPLE_ATLAS=1` is set. With it unset, which is how
 * production stands, People is exactly as it was.
 *
 * Where the research record comes from is decided in one place,
 * `atlas-source.ts`. Until that is connected a live page is built from
 * Prospera's own records, and says so on the screen.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DUST, ATLAS_PALETTE, hexOf, PLAIN_GLYPH } from "@/lib/orbit/atlas/geometry";
import { getDirectory } from "@/lib/investigators/cached-directory";
import { loadDirectory } from "@/lib/investigators/directory";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { personHref } from "@/lib/orbit/paths";
import { readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import { coreProject } from "@/lib/orbit/people/model";
import { buildResearch, fundingRunway, grantRowsFrom, listResearch, ownRecord, type GrantRow, type ListResearch, type OwnPaper, type ResearchRecord, type ResearchView, type TrialRow } from "@/lib/orbit/people/research";
import { academicRank } from "@/lib/review/queue";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const PUBLICATION_ROWS = 3000;
const warn = (what: string, message: string) => console.warn(`[orbit:people] ${what}: ${message}`);

/** Whether the Atlas-style People pages show. Off on a live site unless the setting is there. */
export function peopleAtlasOn(context: Pick<OrbitContext, "fixtures">, env: Record<string, string | undefined> = process.env): boolean {
  return context.fixtures ? env.ORBIT_PEOPLE_ATLAS !== "0" : env.ORBIT_PEOPLE_ATLAS === "1";
}

/** Pure. A stored publication row as the stand-in record reads it. */
export function ownPaperOf(row: { pmid: string | null; title?: string | null; journal?: string | null; publication_date?: string | null; author_position?: string | null; mesh?: unknown }): OwnPaper {
  const year = row.publication_date ? Number(row.publication_date.slice(0, 4)) : NaN;
  const majors: string[] = [];
  if (Array.isArray(row.mesh)) for (const h of row.mesh as unknown[]) if (h && typeof h === "object" && typeof (h as { name?: unknown }).name === "string" && (h as { major?: unknown }).major === true) majors.push((h as { name: string }).name);
  return { pmid: String(row.pmid ?? ""), title: row.title?.trim() || null, journal: row.journal?.trim() || null, year: Number.isFinite(year) && year > 1800 ? year : null, position: row.author_position ?? null, majors };
}

/** Pure. A stored trial row. */
export function trialRowOf(row: { nct_id: string | null; title?: string | null; overall_status?: string | null; conditions?: unknown; lead_sponsor?: string | null; start_date?: string | null }): TrialRow {
  return {
    nct: String(row.nct_id ?? ""),
    title: row.title?.trim() || String(row.nct_id ?? ""),
    status: row.overall_status?.trim() || null,
    phases: [],
    start: row.start_date ?? null,
    end: null,
    role: null,
    sponsor: row.lead_sponsor?.trim() || null,
    conditions: Array.isArray(row.conditions) ? (row.conditions as unknown[]).filter((c): c is string => typeof c === "string").slice(0, 3) : [],
  };
}

async function readOwnPapers(db: SupabaseClient, id: string): Promise<OwnPaper[]> {
  const res = await fetchAllRows<Parameters<typeof ownPaperOf>[0]>(
    async (from, to) => await db.from("investigator_publications").select("pmid, title, journal, publication_date, author_position, mesh").eq("investigator_id", id).eq("identity_status", "verified").order("pmid", { ascending: true }).range(from, to),
    { maxRows: PUBLICATION_ROWS },
  );
  if (res.error) {
    warn("investigator_publications", String(res.error));
    return [];
  }
  return res.data.map(ownPaperOf);
}

async function readOwnGrants(db: SupabaseClient, id: string, today: string): Promise<GrantRow[] | null> {
  const { data, error } = await db
    .from("investigator_nih_grants")
    .select("project_num, project_title, org_name, fiscal_year, start:raw_json->>project_start_date, end:raw_json->>project_end_date")
    .eq("investigator_id", id)
    .neq("identity_status", "rejected")
    .order("fiscal_year", { ascending: false })
    .limit(400);
  if (error) {
    warn("investigator_nih_grants", error.message);
    return null;
  }
  return grantRowsFrom((data ?? []) as unknown as Parameters<typeof grantRowsFrom>[0], today, coreProject);
}

async function readOwnTrials(db: SupabaseClient, id: string): Promise<TrialRow[] | null> {
  const { data, error } = await db.from("investigator_clinical_trials").select("nct_id, title, overall_status, conditions, lead_sponsor, start_date").eq("investigator_id", id).order("start_date", { ascending: false, nullsFirst: false }).limit(200);
  if (error) {
    warn("investigator_clinical_trials", error.message);
    return null;
  }
  return ((data ?? []) as Parameters<typeof trialRowOf>[0][]).map(trialRowOf);
}

type InvestigatorRow = { id: string; full_name: string; home_department: string | null; division: string | null; rank: string | null; degrees?: string[] | null };

async function ownLiveRecord(db: SupabaseClient, id: string, today: string): Promise<{ name: string; record: ResearchRecord } | null> {
  const read = (columns: string) => db.from("investigators").select(columns).eq("id", id).is("archived_at", null).maybeSingle();
  let res = await read("id, full_name, home_department, division, rank, degrees");
  if (res.error && MISSING.test(res.error.message)) res = await read("id, full_name, home_department, division, rank");
  if (res.error) warn("investigators", res.error.message);
  const inv = (res.data as InvestigatorRow | null) ?? null;
  if (!inv) return null;
  const [papers, grants, trials] = await Promise.all([readOwnPapers(db, id), readOwnGrants(db, id, today), readOwnTrials(db, id)]);
  return {
    name: inv.full_name,
    record: ownRecord({
      papers,
      title: academicRank(inv.rank) || null,
      department: [inv.home_department?.trim(), inv.division?.trim()].filter(Boolean).join(" · ") || null,
      degrees: Array.isArray(inv.degrees) && inv.degrees.length ? inv.degrees.join(", ") : null,
      profileUrl: null,
      grants,
      trials,
    }),
  };
}

/** One person's research pages, or null for someone the directory does not hold. The caller has already passed the gate. */
export async function loadResearch(context: OrbitContext, id: string, communitySlug: string | null): Promise<ResearchView | null> {
  if (context.fixtures) {
    const who = FIXTURE_PEOPLE.find((p) => p.id === id);
    const record = fixtureResearch(id, (other) => `${personHref(other, communitySlug)}${communitySlug ? "&" : "?"}tab=connections`);
    return who && record ? buildResearch({ id, name: who.name, today: context.today, record }) : null;
  }
  const db = createClient();
  const own = await ownLiveRecord(db, id, context.today);
  if (!own) return null;
  const atlas = await readAtlasRecord(db, id).catch((e: unknown) => {
    warn("atlas", e instanceof Error ? e.message : String(e));
    return { state: "not_connected" } as const;
  });
  return buildResearch({ id, name: own.name, today: context.today, record: atlas.state === "ready" ? atlas.record : own.record });
}

const GREY = hexOf(ATLAS_PALETTE[DUST]!);
const countIn = (chip: string | null | undefined): number | null => {
  const m = /\((\d[\d,]*)\)/.exec(chip ?? "");
  return m ? Number(m[1]!.replaceAll(",", "")) : null;
};

/**
 * What the list shows of each person's research, by person id. A person who
 * is missing from the answer is shown with nothing counted.
 *
 * Live, this is the stand-in: the directory's own tags and awards. The ring
 * is plain, because themes are Atlas's to give.
 */
export async function loadPeopleResearch(context: OrbitContext): Promise<Map<string, ListResearch>> {
  const out = new Map<string, ListResearch>();
  if (context.fixtures) {
    for (const p of FIXTURE_PEOPLE) {
      const record = fixtureResearch(p.id);
      if (record) out.set(p.id, listResearch(p.id, record, FIXTURE_COMMUNITIES.filter((c) => p.communities.includes(c.slug)).map((c) => c.label), context.today));
    }
    return out;
  }
  const db = createClient();
  const directory = await getDirectory(() => loadDirectory(db)).catch((e: unknown) => {
    warn("directory", e instanceof Error ? e.message : String(e));
    return null;
  });
  for (const p of directory?.people ?? []) {
    const grants = grantRowsFrom(
      p.grants.filter((g) => g.identity_status !== "rejected").map((g) => ({ project_num: g.project_num, project_title: g.project_title, fiscal_year: g.fiscal_year, start: g.start, end: g.end, role: g.role })),
      context.today,
      coreProject,
    );
    out.set(p.id, {
      source: "prospera",
      title: null,
      department: p.departmentLine,
      communities: p.communityLabel ? [p.communityLabel] : [],
      themes: p.tags.slice(0, 3).map((name) => ({ name, hex: GREY })),
      glyph: PLAIN_GLYPH,
      papers: countIn(p.chips.pubmed.count),
      years: null,
      grants: grants.length,
      trials: null,
      runway: fundingRunway(grants, context.today),
    });
  }
  return out;
}
