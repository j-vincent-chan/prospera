/**
 * Atlas's rows, shaped into what the People pages draw. Pure: rows in, a
 * record out. No Supabase, no clock.
 *
 * The rows are Prospera's copy of Atlas's read-only share, as
 * `lib/atlas-share/people.ts` hands them over. Everything is taken as Atlas
 * gives it and counted by Atlas's own rules: a correction notice or a
 * retracted paper is left out, "led" is first, last or sole author, and the
 * themes are the set Atlas shows first for the person.
 *
 * Nothing here measures fit.
 */
import { isLed, shownPapers, type AtlasAsOf, type AtlasListPerson, type AtlasPersonCopy } from "@/lib/atlas-share/people";
import { placesByTheme, placesOfPaper } from "@/lib/orbit/people/places";
import { glyph, hexOf, rgbFromHex, themeRgb, type FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { AwardFacts } from "@/lib/orbit/people/profile";
import { fundingRunway, lastFundedOf, roleWord, type GrantRow, type ListResearch, type ResearchPaper, type ResearchRecord, type ResearchTheme, type RunwayAward, type TrialRow } from "@/lib/orbit/people/research";

/** What Atlas seeds a person's drawing with: the digits of its own id for them ("IX-902" is 902). */
export function atlasSeed(caseId: string): number | undefined {
  const digits = caseId.replace(/\D/g, "");
  return digits ? Number(digits) : undefined;
}

const text = (s: string | null | undefined): string | null => s?.trim() || null;

/** The themes Atlas shows first for a person, in its order. Atlas keeps a set for each community they are in. */
function firstSet<T extends { community: string; is_primary: boolean }>(rows: readonly T[], community: string | null): T[] {
  return community == null ? [] : rows.filter((r) => r.community === community);
}

const reporterHref = (applId: number | string | null | undefined): string | null => (applId != null && /^\d+$/.test(String(applId)) ? `https://reporter.nih.gov/project-details/${applId}` : null);

/** A person's awards, as every page shows them. Null: not loaded yet, which is not the same as none. Atlas says which by the day it last checked. */
export function grantRowsFromAtlas(checkedOn: string | null, grants: AtlasPersonCopy["grants"]): GrantRow[] | null {
  if (!checkedOn) return null;
  return grants.map((g) => ({
    key: g.award_key,
    title: text(g.title) ?? g.core_projects[0] ?? g.award_key,
    // A family can hold more than one number (a UG3 that became a UH3). Atlas lists them in no order of time, so none is singled out.
    number: text(g.core_projects.join(" / ")),
    years: text(g.years),
    status: g.status ?? "unknown",
    end: g.project_end,
    lastYear: g.last_funded_year,
    roles: g.roles,
    organization: text(g.organization),
    href: reporterHref(g.reporter_appl_id),
  }));
}

/**
 * One person's research record, from everything the copy holds about them.
 * Their connections are not part of it: the Connections maps are worked out
 * for everyone at once, and read apart (`lib/orbit/connections`).
 */
export function recordFromAtlas(person: AtlasPersonCopy, asOf: AtlasAsOf): ResearchRecord {
  const { summary, profile } = person;
  const community = (person.themes.find((t) => t.is_primary) ?? person.themes[0])?.community ?? null;
  const set = [...firstSet(person.themes, community)].sort((a, b) => a.theme_index - b.theme_index);
  const place = new Map(set.map((t, i) => [t.theme_index, i]));
  // Atlas's plain description of a subject, where it wrote one, for the sub-themes of a theme's chapter.
  const described = new Map(firstSet(person.subjects, community).flatMap((s) => (text(s.description) ? [[s.subject, text(s.description)!] as const] : [])));
  const named: ResearchTheme[] = set.map((t, i) => {
    const notes = Object.fromEntries(t.subjects.flatMap((s) => (described.has(s) ? [[s, described.get(s)!] as const] : [])));
    return { name: t.name, rgb: t.color ? rgbFromHex(t.color) : themeRgb(i), other: t.is_other || undefined, subjects: t.subjects, methods: t.methods, summary: text(t.summary), ...(t.key_pmids.length ? { typical: t.key_pmids } : {}), ...(Object.keys(notes).length ? { notes } : {}) };
  });
  const themeOf = new Map(firstSet(person.paperThemes, community).map((t) => [t.pmid, t]));

  const papers: ResearchPaper[] = shownPapers(person.papers).map((p) => {
    const mine = themeOf.get(p.pmid);
    return { pmid: p.pmid, title: text(p.title) ?? "Title not on file", journal: text(p.journal), year: p.year, k: mine ? (place.get(mine.theme_index) ?? -1) : -1, led: isLed(p), decision: "accept", role: roleWord(p.author_role), tags: mine?.theme_subjects ?? [] };
  });

  // Where each theme's papers are about: the place headings on its papers, or a place named in the title of a paper with no headings yet.
  const subjectsOf = new Map(person.paperSubjects.map((s) => [s.pmid, s.subjects]));
  const places = placesByTheme(named.length, papers.map((p) => ({ k: p.k, places: placesOfPaper(subjectsOf.get(p.pmid), p.title) })));
  const themes: ResearchTheme[] = named.map((t, i) => (places[i]!.length ? { ...t, places: places[i]! } : t));

  const grants = grantRowsFromAtlas(summary.grants_checked_on, person.grants);
  const trials: TrialRow[] | null = summary.trials_checked_on
    ? person.trials.map((t) => ({ nct: t.nct, title: text(t.title) ?? t.nct, status: text(t.status), phases: t.phases, start: t.start_date, end: t.end_date, role: text(t.role), sponsor: text(t.sponsor), conditions: t.conditions.slice(0, 3) }))
    : null;

  return {
    seed: atlasSeed(summary.case_id),
    asOf: asOf.resultsDate,
    profile: {
      degrees: text(profile?.degrees ?? summary.degrees),
      title: text(profile?.title ?? summary.title),
      department: text(profile?.department ?? summary.department),
      brief: text(profile?.research_brief ?? summary.research_brief),
      briefSource: profile?.research_brief_source ?? null,
      profileUrl: text(summary.profile_url),
    },
    education: person.education.map((e) => ({ label: text(e.label), detail: text(e.detail), organization: text(e.organization), years: text(e.years), source: e.source })),
    themes,
    papers,
    headings: Object.fromEntries(papers.flatMap((p) => (subjectsOf.get(p.pmid)?.length ? [[p.pmid, subjectsOf.get(p.pmid)!] as const] : []))),
    grants,
    trials,
  };
}

/**
 * The awards Atlas called active on the day it fetched them, for one person
 * of the list. Atlas calls an award active when its end date is still ahead,
 * so these are the ones a person's own page counts as running. Null: not
 * loaded yet, or the rows could not be found, neither of which is none.
 */
export function runningFromAtlas(row: Pick<AtlasListPerson, "summary" | "activeAwards">): AwardFacts[] | null {
  if (!row.summary.grants_checked_on || !row.activeAwards) return null;
  return row.activeAwards.map((a, i) => {
    const number = text(a.core_projects.join(" / "));
    return { key: number ?? `award-${i}`, title: number ?? "NIH award", number, status: "active", end: a.project_end };
  });
}

/**
 * What the list shows of one Atlas person. It is made from Atlas's counts
 * alone, with no paper read: the ring's slices are sized by how many papers
 * each theme holds.
 */
export function listFromAtlas(row: AtlasListPerson, today: string): ListResearch {
  const s = row.summary;
  const community = (row.themes.find((t) => t.is_primary) ?? row.themes[0])?.community ?? null;
  const set = [...firstSet(row.themes, community)].sort((a, b) => a.theme_index - b.theme_index);
  const themes = set.map((t, i) => ({ name: t.name, rgb: t.color ? rgbFromHex(t.color) : themeRgb(i), other: t.is_other || undefined, count: Math.max(0, t.paper_count ?? 0) }));
  const ring: FingerprintPerson = { id: s.person_id, themes, papers: themes.flatMap((t, k) => Array.from({ length: t.count }, (_, n) => ({ pmid: `${k}-${n}`, title: "", journal: null, year: 2000, k, led: false, decision: "accept" as const }))) };
  // The runway uses the awards Atlas called active on the day it fetched them. Where those rows could not be found, it falls back on the one date the summary holds.
  const active: RunwayAward[] = row.activeAwards?.map((a) => ({ status: "active", end: a.project_end, number: a.core_projects.join(" / ") || null })) ?? (s.active_awards > 0 ? [{ status: "active", end: s.latest_active_project_end }] : []);
  const awards: RunwayAward[] | null = !s.grants_checked_on ? null : s.award_families > active.length ? [...active, { status: "ended", end: null }] : active;
  return {
    title: text(s.title),
    department: text(s.department),
    communities: row.communities.map((c) => text(c.name) ?? c.community),
    themes: themes
      .filter((t) => !t.other && t.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map((t) => ({ name: t.name, hex: hexOf(t.rgb) })),
    glyph: glyph(ring),
    papers: s.accepted_papers,
    years: s.first_year && s.last_year ? `${s.first_year}–${s.last_year}` : null,
    grants: s.grants_checked_on ? s.award_families : null,
    trials: s.trials_checked_on ? s.trials : null,
    ...lastFundedOf(s.grants_checked_on ? [s.last_funded_year] : null),
    runway: fundingRunway(awards, today),
  };
}
