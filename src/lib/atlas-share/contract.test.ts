import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import columns from "@/lib/atlas-share/__fixtures__/contract-columns.json";
import { ANA, rawShare } from "@/lib/atlas-share/__fixtures__/share";
import {
  ATLAS_VIEW_NAMES,
  ATLAS_VIEWS,
  AtlasShareError,
  assertConsistent,
  assertSupportedContract,
  atlasColumns,
  atlasCounts,
  parseContractVersion,
  parseVersionRow,
  parseViewRows,
  versionSchema,
  type AtlasRows,
  type AtlasSnapshot,
  type AtlasViewName,
} from "@/lib/atlas-share/contract";

type Column = [name: string, type: string, neverNull: boolean];
const contract = columns as unknown as Record<AtlasViewName | "version", Column[]>;
const ALL = ["version", ...ATLAS_VIEW_NAMES] as Array<AtlasViewName | "version">;

const schemaOf = (view: AtlasViewName | "version") => (view === "version" ? versionSchema : ATLAS_VIEWS[view].schema);
const sampleOf = (view: AtlasViewName | "version") => (view === "version" ? rawShare().version : rawShare().views[view][0]!);

/** A value of the wrong kind for each Postgres type. */
const WRONG: Record<string, unknown> = {
  text: 5,
  integer: "five",
  bigint: "1.5",
  boolean: "yes",
  "text[]": "not a list",
  jsonb: "not a list",
  timestamptz: "not a time",
  date: "21 December",
  "double precision": "left",
};

function snapshot(): AtlasSnapshot {
  const raw = rawShare();
  const rows = Object.fromEntries(ATLAS_VIEW_NAMES.map((v) => [v, parseViewRows(v, raw.views[v])])) as unknown as AtlasRows;
  return { version: parseVersionRow(raw.version), rows };
}

describe("the schemas against contract 1.2", () => {
  it("covers all sixteen views", () => {
    expect(Object.keys(contract).filter((k) => k !== "_note").sort()).toEqual([...ALL].sort());
    expect(ALL).toHaveLength(16);
  });

  it.each(ALL)("%s has exactly the contract's columns, in its order", (view) => {
    expect(atlasColumns(view)).toEqual(contract[view].map(([name]) => name));
  });

  it.each(ALL)("%s accepts a row as the driver hands it over", (view) => {
    expect(schemaOf(view).safeParse(sampleOf(view)).success).toBe(true);
  });

  it.each(ALL)("%s lets a column be null only where the contract does", (view) => {
    for (const [name, , neverNull] of contract[view]) {
      const ok = schemaOf(view).safeParse({ ...sampleOf(view), [name]: null }).success;
      expect(ok, `${view}.${name} null`).toBe(!neverNull);
    }
  });

  it.each(ALL)("%s refuses a value of the wrong kind in any column", (view) => {
    for (const [name, type] of contract[view]) {
      const ok = schemaOf(view).safeParse({ ...sampleOf(view), [name]: WRONG[type] }).success;
      expect(ok, `${view}.${name} (${type})`).toBe(false);
    }
  });

  it("drops a column it does not know, as a minor version may add one", () => {
    const row = { ...rawShare().views.papers[0]!, abstract: "added in 1.2" };
    const [parsed] = parseViewRows("papers", [row]);
    expect(parsed).not.toHaveProperty("abstract");
    expect(parsed!.pmid).toBe("1001");
    expect(parseVersionRow({ ...rawShare().version, something_new: 1 })).not.toHaveProperty("something_new");
  });

  it("hands back plain data: a bigint as a number, a timestamp as ISO text, a day as text", () => {
    const v = parseVersionRow(rawShare().version);
    expect(v.generation).toBe(93);
    expect(v.stored_at).toBe("2026-12-23T05:16:31.843Z");
    expect(v.page_results_date).toBe("2026-12-21");
    expect(parseViewRows("grants", rawShare().views.grants)[0]!.reporter_appl_id).toBe(11642564);
  });

  it("holds the closed lists and leaves the open ones open", () => {
    const paper = rawShare().views.papers[0]!;
    expect(() => parseViewRows("papers", [{ ...paper, author_role: "senior" }])).toThrow(/author_role/);
    expect(parseViewRows("papers", [{ ...paper, acceptance_basis: "a_basis_added_later" }])[0]!.acceptance_basis).toBe("a_basis_added_later");
  });

  it("says which view, row and column broke the contract", () => {
    const rows = rawShare().views.papers;
    rows[2] = { ...rows[2]!, pmid: null };
    expect(() => parseViewRows("papers", rows)).toThrow(/view "papers".*row 3.*column pmid/);
    try {
      parseViewRows("papers", rows);
    } catch (e) {
      expect(e).toBeInstanceOf(AtlasShareError);
      expect((e as AtlasShareError).kind).toBe("data");
    }
  });
});

describe("the migrations against contract 1.2", () => {
  const sql = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20261231100000_atlas_share_copy.sql"), "utf8");
  // Columns a later contract added arrive as "alter table ... add column if not exists" in a later file.
  const later = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20261231120000_atlas_share_contract_1_2.sql"), "utf8");
  const columnOf = (line: string): Column => {
    const m = /^"?([a-z0-9_]+)"? (.+?)( not null)?( default '\{\}')?$/.exec(line);
    if (!m) throw new Error(`unreadable column line: ${line}`);
    return [m[1]!, m[2]!, Boolean(m[3])];
  };
  const tableOf = (view: string): Column[] => {
    const body = new RegExp(`create table if not exists public\\.atlas_${view} \\(([\\s\\S]*?)\\n\\);`).exec(sql)?.[1];
    if (!body) throw new Error(`no table for ${view}`);
    const created = body
      .split("\n")
      .map((line) => line.trim().replace(/,$/, ""))
      .filter((line) => line && !line.startsWith("primary key") && !line.startsWith("--"))
      .map(columnOf);
    const added = (new RegExp(`alter table public\\.atlas_${view}\\n([\\s\\S]*?);`).exec(later)?.[1] ?? "")
      .split("\n")
      .map((line) => line.trim().replace(/,$/, ""))
      .filter(Boolean)
      .map((line) => columnOf(line.replace(/^add column if not exists /, "")));
    return [...created, ...added];
  };

  it.each(ALL)("atlas_%s has the view's columns, types and never-null promises", (view) => {
    expect(tableOf(view)).toEqual(contract[view]);
  });

  it.each(ATLAS_VIEW_NAMES)("atlas_%s is keyed the way the reader checks it", (view) => {
    const body = new RegExp(`create table if not exists public\\.atlas_${view} \\(([\\s\\S]*?)\\n\\);`).exec(sql)![1]!;
    const key = /primary key \(([^)]+)\)/.exec(body)?.[1]?.split(", ").map((c) => c.replace(/"/g, "")) ?? null;
    expect(key).toEqual(ATLAS_VIEWS[view].key);
  });

  // The function was replaced twice (see the later files). Every definition is held to the same rules; the last is the live one.
  const publishWhere = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20261231110000_atlas_share_publish_where.sql"), "utf8");
  const publishFix = later;

  it("lets a link say the record was made from Atlas", () => {
    const created = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/20261231130000_atlas_person_links_created.sql"), "utf8");
    expect(created).toContain("check (method in ('orcid', 'profile_url', 'name', 'manual', 'created'))");
  });

  it("records which contract minor the copy's columns were written with", () => {
    expect(publishFix).toContain("coalesce((p_version ->> 'columns_minor')::integer, 1)");
    expect(publishFix).toContain("columns_minor = excluded.columns_minor");
  });

  it.each([["as first written", sql], ["with its deletes fixed", publishWhere], ["as it stands", publishFix]])("publishes every view the reader reads, in the reader's order (%s)", (_label, text) => {
    const list = /views constant text\[\] := array\[([\s\S]*?)\];/.exec(text)![1]!.match(/'([a-z_]+)'/g)!.map((s) => s.replace(/'/g, ""));
    expect(list).toEqual(ATLAS_VIEW_NAMES);
  });

  it("never deletes or updates without a WHERE clause: Supabase's Data API refuses such a statement", () => {
    const statements = publishFix.replace(/--.*$/gm, "").split(";").map((st) => st.replace(/\s+/g, " ").trim());
    const bare = statements.filter((st) => /\b(delete from|update public)\b/i.test(st) && !/\bwhere\b/i.test(st));
    expect(bare).toEqual([]);
    expect(publishFix).toContain("delete from public.atlas_version where true");
    expect(publishFix).toContain("'delete from public.%I where true'");
  });
});

describe("the version rule", () => {
  it("reads MAJOR.MINOR", () => {
    expect(parseContractVersion("1.2")).toEqual({ major: 1, minor: 2 });
    expect(parseContractVersion("12.30")).toEqual({ major: 12, minor: 30 });
    expect(parseContractVersion("1")).toBeNull();
    expect(parseContractVersion(1.1)).toBeNull();
    expect(parseContractVersion(null)).toBeNull();
  });

  it("accepts 1.2 and any later minor", () => {
    expect(assertSupportedContract("1.2")).toEqual({ major: 1, minor: 2 });
    expect(assertSupportedContract("1.7")).toEqual({ major: 1, minor: 7 });
  });

  it("refuses 1.1, which lacks columns the reader asks for by name", () => {
    expect(() => assertSupportedContract("1.1")).toThrow(/needs 1\.2 or later/);
  });

  it("refuses another major version, and says the copy is unchanged", () => {
    for (const v of ["2.0", "0.9", "3.1"]) {
      expect(() => assertSupportedContract(v)).toThrow(AtlasShareError);
    }
    expect(() => assertSupportedContract("2.0")).toThrow(/contract version 2\.0[\s\S]*reads version 1 only[\s\S]*copy is unchanged/);
  });

  it("refuses 1.0, which has no People page views, and anything unreadable", () => {
    expect(() => assertSupportedContract("1.0")).toThrow(/needs 1\.2 or later/);
    expect(() => assertSupportedContract("one")).toThrow(/did not say which contract version/);
    expect(() => assertSupportedContract(undefined)).toThrow(AtlasShareError);
  });
});

describe("a snapshot must agree with itself", () => {
  it("passes the invented share", () => {
    const s = snapshot();
    expect(() => assertConsistent(s)).not.toThrow();
    expect(atlasCounts(s.rows)).toMatchObject({ investigators: 3, papers: 6, paper_themes: 6, grant_years: 2 });
  });

  it("refuses a version row that counts different investigators", () => {
    const s = snapshot();
    s.version.investigator_count = 88;
    expect(() => assertConsistent(s)).toThrow(/counts 88 investigators.*holds 3/);
  });

  it("refuses a row that appears twice", () => {
    const s = snapshot();
    s.rows.papers.push({ ...s.rows.papers[0]! });
    expect(() => assertConsistent(s)).toThrow(/"papers" holds the same row twice \(person_id dc-full:DC-901, pmid 1001\)/);
  });

  it("refuses a row about someone who is not an investigator of these results", () => {
    const s = snapshot();
    s.rows.trials.push({ ...s.rows.trials[0]!, person_id: "ix:IX-999" });
    expect(() => assertConsistent(s)).toThrow(/"trials" names a person \(ix:IX-999\)/);
    const t = snapshot();
    t.rows.connections[0] = { ...t.rows.connections[0]!, person_id_b: "ix:IX-998" };
    expect(() => assertConsistent(t)).toThrow(/"connections" names a person \(ix:IX-998\)/);
  });

  it("lets the same paper belong to two people, and two fiscal years to one award", () => {
    const s = snapshot();
    expect(s.rows.papers.filter((p) => p.pmid === "1001").map((p) => p.person_id)).toHaveLength(2);
    expect(s.rows.grant_years.filter((g) => g.person_id === ANA)).toHaveLength(2);
  });
});
