import { readFileSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { ANA, BO, CY, rawShare } from "@/lib/atlas-share/__fixtures__/share";
import { ATLAS_VIEW_NAMES, parseVersionRow, parseViewRows, type AtlasConnection, type AtlasViewName } from "@/lib/atlas-share/contract";
import { correctionsByPaper, isLed, pairFor, readAtlasNetwork, readAtlasPeopleList, readAtlasPerson, shownPapers, sortGrantYears, sortGrants, sortPapers, sortPeople, sortTrials } from "@/lib/atlas-share/people";

type Row = Record<string, unknown>;

/** The copy as the sync leaves it, from the invented share, plus the view the database would compute and two links. */
function copyOf(links: Array<{ person_id: string; investigator_id: string }> = [{ person_id: ANA, investigator_id: "inv-ana" }, { person_id: BO, investigator_id: "inv-bo" }]) {
  const share = rawShare();
  const tables: Record<string, Row[]> = {};
  for (const view of ATLAS_VIEW_NAMES) tables[`atlas_${view}`] = parseViewRows(view as AtlasViewName, share.views[view]) as Row[];
  tables.atlas_version = [parseVersionRow(share.version) as Row];
  tables.atlas_sync_state = [{ synced_at: "2026-12-24T16:28:10Z", checked_at: "2026-12-25T07:40:02Z" }];
  tables.atlas_person_links = links;
  // What public.atlas_people_summary computes (see the migration, and the test of its text below).
  tables.atlas_people_summary = tables.atlas_investigators!.map((i) => {
    const profile = tables.atlas_profiles!.find((p) => p.person_id === i.person_id) ?? {};
    const works = tables.atlas_papers!.filter((p) => p.person_id === i.person_id && !p.is_correction_notice && !p.retracted);
    const years = works.map((p) => p.year as number | null).filter((y): y is number => y != null);
    const grants = tables.atlas_grants!.filter((g) => g.person_id === i.person_id);
    const funded = grants.map((g) => g.last_funded_year as number | null).filter((y): y is number => y != null);
    return {
      person_id: i.person_id, case_id: i.case_id, name: i.name, orcid: i.orcid, profile_url: i.profile_url,
      investigator_id: links.find((l) => l.person_id === i.person_id)?.investigator_id ?? null,
      degrees: profile.degrees ?? null, title: profile.title ?? null, department: profile.department ?? null, position_line: profile.position_line ?? null,
      research_brief: profile.research_brief ?? null, nih_profile: profile.nih_profile ?? null, grants_checked_on: profile.grants_checked_on ?? null, trials_checked_on: profile.trials_checked_on ?? null,
      accepted_papers: works.length, led_papers: works.filter((p) => ["first", "last", "sole"].includes(p.author_role as string)).length,
      first_year: years.length ? Math.min(...years) : null, last_year: years.length ? Math.max(...years) : null,
      award_families: grants.length, last_funded_year: funded.length ? Math.max(...funded) : null,
      active_awards: grants.filter((g) => g.status === "active").length,
      latest_active_project_end: grants.filter((g) => g.status === "active" && g.project_end).map((g) => g.project_end as string).sort().pop() ?? null,
      trials: tables.atlas_trials!.filter((t) => t.person_id === i.person_id).length,
    };
  });
  return tables;
}

/** A read-only stand-in for the Data API: filters, orders and pages rows, records which tables were read, and has no way to write. */
function fakeDb(tables: Record<string, Row[]>, opts: { missing?: string[]; fail?: string } = {}) {
  const reads: string[] = [];
  const db = {
    from(table: string) {
      reads.push(table);
      let rows = [...(tables[table] ?? [])];
      const orders: string[] = [];
      let window: [number, number] | null = null;
      const result = () => {
        if (opts.missing?.includes(table)) return { data: null, error: { message: `Could not find the table 'public.${table}' in the schema cache` } };
        if (opts.fail === table) return { data: null, error: { message: "canceling statement due to statement timeout" } };
        const sorted = [...rows].sort((a, b) => {
          for (const column of orders) {
            const [x, y] = [a[column], b[column]];
            if (x === y) continue;
            return (x as string | number) < (y as string | number) ? -1 : 1;
          }
          return 0;
        });
        return { data: window ? sorted.slice(window[0], window[1] + 1) : sorted, error: null };
      };
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => ((rows = rows.filter((r) => r[column] === value)), builder),
        order: (column: string) => (orders.push(column), builder),
        range: (from: number, to: number) => ((window = [from, to]), builder),
        maybeSingle: async () => {
          const r = result();
          return r.error ? r : { data: r.data![0] ?? null, error: null };
        },
        then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return builder;
    },
  };
  return { db: db as unknown as SupabaseClient, reads };
}

describe("Atlas's own rules", () => {
  it("shows and counts neither a correction notice nor a retracted paper", () => {
    const papers = [
      { pmid: "1", is_correction_notice: false, retracted: false },
      { pmid: "2", is_correction_notice: true, retracted: false },
      { pmid: "3", is_correction_notice: false, retracted: true },
    ];
    expect(shownPapers(papers).map((p) => p.pmid)).toEqual(["1"]);
  });

  it("calls first, last and sole authorship 'led', and nothing else", () => {
    expect((["first", "last", "sole", "middle", "consortium", "unknown"] as const).map((author_role) => isLed({ author_role }))).toEqual([true, true, true, false, false, false]);
  });

  it("orders papers newest first, undated last, then by PMID as a number", () => {
    const papers = [{ year: 2020, pmid: "900" }, { year: null, pmid: "5" }, { year: 2024, pmid: "10000" }, { year: 2020, pmid: "88" }, { year: 2024, pmid: "9999" }];
    expect(sortPapers(papers).map((p) => p.pmid)).toEqual(["9999", "10000", "88", "900", "5"]);
  });

  it("puts a correction notice under the paper it corrects", () => {
    const share = copyOf();
    expect(correctionsByPaper(share.atlas_papers as never)).toEqual(new Map([["1001", ["1004"]]]));
  });

  it("orders awards, yearly records and trials as Atlas's tables do", () => {
    expect(sortGrants([{ years: "2005–2010", award_key: "B" }, { years: "2015–2024", award_key: "A" }, { years: null, award_key: "C" }]).map((g) => g.award_key)).toEqual(["A", "B", "C"]);
    expect(sortGrantYears([{ fiscal_year: 2020, project_number: "5R01B" }, { fiscal_year: 2024, project_number: "5R01A" }, { fiscal_year: 2020, project_number: "5R01A" }]).map((y) => `${y.fiscal_year}${y.project_number}`)).toEqual(["20245R01A", "20205R01A", "20205R01B"]);
    expect(sortTrials([{ start_date: "2019-01-01", nct: "NCT1" }, { start_date: null, nct: "NCT9" }, { start_date: "2022-05-01", nct: "NCT2" }, { start_date: "2022-05-01", nct: "NCT3" }]).map((t) => t.nct)).toEqual(["NCT3", "NCT2", "NCT1", "NCT9"]);
  });

  it("orders people by last name, then the whole name", () => {
    expect(sortPeople([{ name: "Cy Okafor" }, { name: "Bo Chen" }, { name: "Ana Ruiz" }, { name: "Al Chen" }, { name: null }]).map((p) => p.name)).toEqual([null, "Al Chen", "Bo Chen", "Cy Okafor", "Ana Ruiz"]);
  });

  it("turns a pair round for the person on its second side", () => {
    const pair = { person_id_a: ANA, person_id_b: BO, papers_together: 2, papers_through_group: 1, shared_subjects: ["Islets"], a_brings: ["A only"], b_brings: ["B only"], a_methods: ["A method"], b_methods: ["B method"], suggested: false, suggested_subjects: [{ subject: "Islets", a_papers: 4, b_papers: 9 }] } as unknown as AtlasConnection;
    expect(pairFor(ANA, pair)).toMatchObject({ otherPersonId: BO, mine: { brings: ["A only"], methods: ["A method"] }, theirs: { brings: ["B only"] }, suggestedSubjects: [{ subject: "Islets", myPapers: 4, theirPapers: 9 }] });
    expect(pairFor(BO, pair)).toMatchObject({ otherPersonId: ANA, mine: { brings: ["B only"], methods: ["B method"] }, theirs: { brings: ["A only"] }, suggestedSubjects: [{ subject: "Islets", myPapers: 9, theirPapers: 4 }] });
  });
});

describe("reading one person from the copy", () => {
  it("returns everything the copy holds about them, in Atlas's order, by Prospera's id", async () => {
    const { db, reads } = fakeDb(copyOf());
    const answer = await readAtlasPerson(db, "inv-ana");
    if (answer.state !== "ready") throw new Error(answer.state);
    const p = answer.person;
    expect(p.summary).toMatchObject({ person_id: ANA, investigator_id: "inv-ana", name: "Ana Ruiz", accepted_papers: 3, led_papers: 3 });
    expect(p.profile).toMatchObject({ degrees: "MD, PhD", profile_interests: ["Invented islets", "Invented tools"], profile_statement_is_excerpt: true });
    expect(p.communities.map((c) => c.community)).toEqual(["bakar-immunox-initiative", "dc"]);
    expect(p.education.map((e) => e.position)).toEqual([1, 2]);
    // Every row of theirs, the correction notice included: the page decides what to show.
    expect(p.papers.map((x) => x.pmid).sort()).toEqual(["1001", "1002", "1003", "1004"]);
    expect(p.papers).toEqual(sortPapers(p.papers));
    expect(p.papers[0]!.pmid).toBe("1003");
    expect(p.papers.every((x) => x.person_id === ANA)).toBe(true);
    expect(shownPapers(p.papers)).toHaveLength(3);
    expect(p.connections.length).toBeGreaterThan(0);
    expect(p.connections.every((c) => c.person_id_a === ANA || c.person_id_b === ANA)).toBe(true);
    // Each other person in a pair comes with their name and their Prospera id, where they have one, and never the person themself.
    expect(p.partners.has(ANA)).toBe(false);
    expect(p.partners.get(BO)).toMatchObject({ name: "Bo Chen", investigator_id: "inv-bo", case_id: "IX-902" });
    for (const c of p.connections) expect(p.partners.has(c.person_id_a === ANA ? c.person_id_b : c.person_id_a)).toBe(true);
    expect(answer.asOf).toMatchObject({ contractVersion: "1.2", generation: 93, copiedAt: "2026-12-24T16:28:10Z" });
    // Nothing outside the copy is read: no investigators row, no email, no Prospera evidence table.
    expect(reads.every((t) => t.startsWith("atlas_"))).toBe(true);
  });

  it("finds the pairs a person is the second side of", async () => {
    const { db } = fakeDb(copyOf());
    const answer = await readAtlasPerson(db, "inv-bo");
    if (answer.state !== "ready") throw new Error(answer.state);
    expect(answer.person.connections.some((c) => c.person_id_b === BO)).toBe(true);
  });

  it("answers not_in_atlas for an investigator Atlas does not have", async () => {
    const { db } = fakeDb(copyOf());
    expect(await readAtlasPerson(db, "inv-someone-else")).toMatchObject({ state: "not_in_atlas", asOf: { generation: 93 } });
  });

  it("answers not_copied before the first sync, and before the migrations", async () => {
    const empty = copyOf();
    empty.atlas_version = [];
    expect(await readAtlasPerson(fakeDb(empty).db, "inv-ana")).toEqual({ state: "not_copied" });
    expect(await readAtlasPerson(fakeDb(copyOf(), { missing: ["atlas_version", "atlas_sync_state"] }).db, "inv-ana")).toEqual({ state: "not_copied" });
    expect(await readAtlasPerson(fakeDb(copyOf(), { missing: ["atlas_people_summary"] }).db, "inv-ana")).toEqual({ state: "not_copied" });
  });

  it("says which table failed, and never treats a failure as 'no evidence'", async () => {
    await expect(readAtlasPerson(fakeDb(copyOf(), { fail: "atlas_papers" }).db, "inv-ana")).rejects.toThrow(/reading atlas_papers: canceling statement/);
  });
});

describe("reading the list and the map", () => {
  it("lists everyone in Atlas's order with communities and themes, and reads no papers", async () => {
    const { db, reads } = fakeDb(copyOf());
    const list = await readAtlasPeopleList(db);
    expect(list!.people.map((p) => p.summary.name)).toEqual(["Bo Chen", "Cy Okafor", "Ana Ruiz"]);
    const ana = list!.people.find((p) => p.summary.person_id === ANA)!;
    expect(ana.communities.map((c) => c.community)).toEqual(["bakar-immunox-initiative", "dc"]);
    expect(ana.themes.length).toBeGreaterThan(0);
    // Cy was removed from the one community that listed them, and has no Prospera record yet.
    const cy = list!.people.find((p) => p.summary.person_id === CY)!;
    expect(cy.communities).toEqual([]);
    expect(cy.summary.investigator_id).toBeNull();
    expect(reads).not.toContain("atlas_papers");
    expect(reads).not.toContain("atlas_paper_themes");
  });

  it("returns everyone, the map positions and every pair for the Connections drawings", async () => {
    const { db } = fakeDb(copyOf());
    const net = await readAtlasNetwork(db);
    expect(net!.people).toHaveLength(3);
    expect(net!.positions.map((p) => p.person_id).sort()).toEqual([ANA, BO, CY].sort());
    expect(net!.connections).toHaveLength(2);
  });

  it("returns null for both before the first sync", async () => {
    const empty = copyOf();
    empty.atlas_version = [];
    expect(await readAtlasPeopleList(fakeDb(empty).db)).toBeNull();
    expect(await readAtlasNetwork(fakeDb(empty).db)).toBeNull();
  });
});

describe("the counting view", () => {
  const sql = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20261231140000_atlas_people_summary.sql"), "utf8");
  it("counts the way Atlas's page does and is read with the reader's own rights", () => {
    expect(sql).toContain("with (security_invoker = true)");
    expect(sql).toContain("where not is_correction_notice and not retracted");
    expect(sql).toContain("author_role in ('first', 'last', 'sole')");
    expect(sql).toContain("max(project_end) filter (where status = 'active') as latest_active_project_end");
    expect(sql).toMatch(/revoke all on public\.atlas_people_summary from public, anon;/);
  });
});
