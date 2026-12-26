/**
 * Connections: Prospera's copy of Atlas, as the facts the arithmetic reads.
 *
 * Atlas's own page works its Connections maps out from its page data. The
 * copy holds the same facts as rows (`lib/atlas-share`), and this turns
 * those rows into `NetInput`, following Atlas's page rule for rule:
 *
 *   - a paper joins two people when both are named authors on it. A paper
 *     that lists one or both only as members of a study group does not
 *     (`through_group`), and neither does a correction notice or a
 *     retracted paper (`shownPapers`);
 *   - "led" is first, last or sole author (`isLed`);
 *   - an award is someone's to lead when they are its contact PI or a PI,
 *     not when they lead only a component of it;
 *   - a person Atlas found no NIH profile for joins nobody through awards;
 *   - the subjects and methods are the ones Atlas shows first for a person
 *     (`is_primary`);
 *   - shared subjects with no joint paper are the pairs Atlas marked
 *     (`suggested`), with the subjects it gave.
 *
 * The copy holds accepted records only. Atlas's page also draws on award
 * years it lists for context, so a pair joined on Atlas's page only through
 * such a year is not joined here.
 *
 * Pure: the caller reads the rows. Rows may come in any order; the answer
 * is the same.
 */
import type { AtlasConnection, AtlasGrant, AtlasGrantYear, AtlasPaper, AtlasSharedPaper, AtlasSubject, AtlasTheme, AtlasTrial } from "@/lib/atlas-share/contract";
import { isLed, shownPapers, sortGrants, sortPapers, sortPeople, sortTrials, type AtlasPersonSummary } from "@/lib/atlas-share/people";
import type { InputAward, InputPaper, InputPair, InputPerson, InputTrial, NetInput } from "@/lib/orbit/connections/model";

export type AtlasNetRows = {
  /** The day of the results in the copy (`AtlasAsOf.resultsDate`). */
  resultsDate: string | null;
  /** Everyone Atlas holds, in any order. */
  people: AtlasPersonSummary[];
  sharedPapers: Array<Pick<AtlasSharedPaper, "person_id" | "pmid" | "other_person_id" | "through_group">>;
  /** Only the papers named in `sharedPapers` are needed. */
  papers: Array<Pick<AtlasPaper, "person_id" | "pmid" | "title" | "year" | "author_count" | "author_role" | "is_correction_notice" | "retracted">>;
  grants: Array<Pick<AtlasGrant, "person_id" | "award_key" | "title" | "core_projects" | "years" | "last_funded_year" | "roles">>;
  grantYears: Array<Pick<AtlasGrantYear, "person_id" | "award_key" | "fiscal_year">>;
  trials: Array<Pick<AtlasTrial, "person_id" | "nct" | "title" | "start_date">>;
  subjects: Array<Pick<AtlasSubject, "person_id" | "is_primary" | "subject">>;
  themes: Array<Pick<AtlasTheme, "person_id" | "is_primary" | "methods">>;
  /** Every pair Atlas worked out. Pairs with no paper together are needed too: how alike two people's subjects are places the people with no connection. */
  connections: Array<Pick<AtlasConnection, "person_id_a" | "person_id_b" | "papers_together" | "similarity" | "suggested" | "suggested_subjects">>;
};

/** Atlas's names for the roles that lead a whole award (`derive.GRANT_ROLES`, the first two). "Component Contact PI" leads a part of one. */
export const LEAD_ROLES: ReadonlySet<string> = new Set(["Contact PI", "PI (not contact)"]);

const byPerson = <T extends { person_id: string }>(rows: readonly T[]): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.person_id);
    if (list) list.push(r);
    else out.set(r.person_id, [r]);
  }
  return out;
};

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Pure. The copy's rows as the facts the Connections arithmetic reads. */
export function netInputFromAtlas(rows: AtlasNetRows): NetInput {
  // Atlas's order of people, each of them once. Two people with one name keep the order of their ids, whatever order the rows came in.
  const once = Array.from(new Map(rows.people.map((p) => [p.person_id, p])).values());
  const people = sortPeople(once.sort((x, y) => text(x.person_id, y.person_id)));
  const loaded = new Set(people.map((p) => p.person_id));

  const papersOf = byPerson(shownPapers(rows.papers));
  const awardsOf = byPerson(rows.grants);
  const trialsOf = byPerson(rows.trials);
  const subjectsOf = byPerson(rows.subjects.filter((s) => s.is_primary));
  const themesOf = byPerson(rows.themes.filter((t) => t.is_primary));

  // Who else is named as an author on each of a person's papers.
  const withOf = new Map<string, Map<string, Set<string>>>();
  for (const s of rows.sharedPapers) {
    if (s.through_group || s.person_id === s.other_person_id || !loaded.has(s.other_person_id)) continue;
    let mine = withOf.get(s.person_id);
    if (!mine) {
      mine = new Map();
      withOf.set(s.person_id, mine);
    }
    const others = mine.get(s.pmid);
    if (others) others.add(s.other_person_id);
    else mine.set(s.pmid, new Set([s.other_person_id]));
  }

  // The fiscal years each person is named on each of their awards.
  const yearsOf = new Map<string, Set<number>>();
  for (const y of rows.grantYears) {
    if (y.award_key == null || y.fiscal_year == null) continue;
    const k = y.person_id + "\n" + y.award_key;
    const set = yearsOf.get(k);
    if (set) set.add(y.fiscal_year);
    else yearsOf.set(k, new Set([y.fiscal_year]));
  }

  const out: InputPerson[] = people.map((p) => {
    const id = p.person_id;
    const mine = withOf.get(id);
    const seen = new Set<string>();
    const papers: InputPaper[] = [];
    for (const row of sortPapers(papersOf.get(id) ?? [])) {
      const others = mine?.get(row.pmid);
      if (!others || seen.has(row.pmid)) continue;
      seen.add(row.pmid);
      papers.push({ pmid: row.pmid, year: row.year, authors: row.author_count, led: isLed(row), title: row.title, with: Array.from(others).sort(text) });
    }
    const awards: InputAward[] = sortGrants(awardsOf.get(id) ?? []).map((g) => ({
      cores: g.core_projects,
      fiscalYears: Array.from(yearsOf.get(id + "\n" + g.award_key) ?? []).sort((x, y) => x - y),
      yearsText: g.years,
      lastYear: g.last_funded_year,
      lead: g.roles.some((r) => LEAD_ROLES.has(r)),
      title: g.title,
    }));
    const trials: InputTrial[] = sortTrials(trialsOf.get(id) ?? []).map((t) => ({ nct: t.nct, title: t.title, start: t.start_date }));
    // Listed once each, in a fixed order: the arithmetic only counts who publishes on what.
    const subjects = Array.from(new Set((subjectsOf.get(id) ?? []).map((s) => s.subject))).sort(text);
    const methods = Array.from(new Set((themesOf.get(id) ?? []).flatMap((t) => t.methods))).sort(text);
    // Someone Atlas has no name for is named by their id, so that a map never shows a blank.
    const name = p.name && p.name.trim() ? p.name : id;
    return { id, name, investigatorId: p.investigator_id, role: p.position_line ?? p.title, papers, nihProfile: p.nih_profile, awards, trials, subjects, methods };
  });

  const pairs: InputPair[] = [];
  for (const c of rows.connections) {
    if (!loaded.has(c.person_id_a) || !loaded.has(c.person_id_b)) continue;
    pairs.push({
      a: c.person_id_a,
      b: c.person_id_b,
      co: c.papers_together ?? 0,
      sim: c.similarity ?? 0,
      shared: c.suggested ? c.suggested_subjects.map((s) => ({ subject: s.subject, a: s.a_papers ?? 0, b: s.b_papers ?? 0 })) : [],
    });
  }
  // Atlas's order of pairs: by the first person's place, then the second's. Nothing depends on it, and a fixed order keeps the answer the same.
  const place = new Map(out.map((p, i) => [p.id, i]));
  const at = (id: string) => place.get(id) as number;
  pairs.sort((x, y) => Math.min(at(x.a), at(x.b)) - Math.min(at(y.a), at(y.b)) || Math.max(at(x.a), at(x.b)) - Math.max(at(y.a), at(y.b)));

  const year = Number(String(rows.resultsDate ?? "").slice(0, 4));
  return { resultsYear: year || null, people: out, pairs };
}
