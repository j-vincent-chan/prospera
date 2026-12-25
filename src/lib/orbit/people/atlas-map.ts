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
import type { AtlasConnection, AtlasMapPosition } from "@/lib/atlas-share/contract";
import { isLed, shownPapers, type AtlasAsOf, type AtlasListPerson, type AtlasPersonCopy, type AtlasPersonSummary } from "@/lib/atlas-share/people";
import { glyph, hexOf, rgbFromHex, themeRgb, type FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { NetPair, NetPerson } from "@/lib/orbit/atlas/network";
import { fundingRunway, lastFundedOf, roleWord, type GrantRow, type ListResearch, type ResearchPaper, type ResearchRecord, type ResearchTheme, type TrialRow } from "@/lib/orbit/people/research";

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

/** Everything the map needs of the people around one person. `mayOpen` says whose page the viewer can go to. */
export type MapInput = {
  people: readonly AtlasPersonSummary[];
  positions: readonly AtlasMapPosition[];
  connections: readonly AtlasConnection[];
  mayOpen: (investigatorId: string) => boolean;
  hrefOf: (investigatorId: string) => string | null;
};

/**
 * The map around one person: everyone Atlas places, the threads between
 * people who share accepted papers, and this person's own dotted lines to
 * people Atlas suggests (shared subjects, no paper together). Null when
 * Atlas has not placed this person.
 */
export function netFromAtlas(personId: string, map: MapInput): ResearchRecord["net"] {
  const at = new Map(map.positions.map((p) => [p.person_id, [p.x, p.y] as const]));
  if (!at.has(personId)) return null;
  // The order is Atlas's own (`sortPeople`): the bend of a line and the side a name sits on follow a person's place in it.
  const placed = map.people.filter((p) => at.has(p.person_id));
  const index = new Map(placed.map((p, i) => [p.person_id, i]));
  const me = index.get(personId);
  if (me == null) return null;
  const people: NetPerson[] = placed.map((p) => ({ id: p.investigator_id ?? p.person_id, name: text(p.name) ?? "Name not on file", accepted: p.accepted_papers }));
  const pairs: NetPair[] = [];
  for (const c of map.connections) {
    const a = index.get(c.person_id_a);
    const b = index.get(c.person_id_b);
    if (a == null || b == null || a === b) continue;
    const co = c.papers_together ?? 0;
    const mine = a === me || b === me;
    // Only this person's suggested pairs are drawn, so the rest are not carried to the browser.
    const shared = co > 0 ? c.shared_subjects : mine && c.suggested ? c.suggested_subjects.map((s) => s.subject) : [];
    if (!co && !shared.length) continue;
    pairs.push({ i: Math.min(a, b), j: Math.max(a, b), co, shared });
  }
  return {
    net: { people, pos: placed.map((p) => at.get(p.person_id)!), pairs },
    me,
    hrefs: placed.map((p, i) => (i !== me && p.investigator_id && map.mayOpen(p.investigator_id) ? map.hrefOf(p.investigator_id) : null)),
  };
}

const reporterHref = (applId: number | string | null | undefined): string | null => (applId != null && /^\d+$/.test(String(applId)) ? `https://reporter.nih.gov/project-details/${applId}` : null);

/** One person's research record, from everything the copy holds about them. */
export function recordFromAtlas(person: AtlasPersonCopy, asOf: AtlasAsOf, map: MapInput | null): ResearchRecord {
  const { summary, profile } = person;
  const community = (person.themes.find((t) => t.is_primary) ?? person.themes[0])?.community ?? null;
  const set = [...firstSet(person.themes, community)].sort((a, b) => a.theme_index - b.theme_index);
  const place = new Map(set.map((t, i) => [t.theme_index, i]));
  const themes: ResearchTheme[] = set.map((t, i) => ({ name: t.name, rgb: t.color ? rgbFromHex(t.color) : themeRgb(i), other: t.is_other || undefined, subjects: t.subjects, methods: t.methods, summary: text(t.summary) }));
  const themeOf = new Map(firstSet(person.paperThemes, community).map((t) => [t.pmid, t]));

  const papers: ResearchPaper[] = shownPapers(person.papers).map((p) => {
    const mine = themeOf.get(p.pmid);
    return { pmid: p.pmid, title: text(p.title) ?? "Title not on file", journal: text(p.journal), year: p.year, k: mine ? (place.get(mine.theme_index) ?? -1) : -1, led: isLed(p), decision: "accept", role: roleWord(p.author_role), tags: mine?.theme_subjects ?? [] };
  });

  // Not loaded yet is not the same as none: Atlas says which by the day it last checked.
  const grants: GrantRow[] | null = summary.grants_checked_on
    ? person.grants.map((g) => ({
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
      }))
    : null;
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
    grants,
    trials,
    net: map ? netFromAtlas(summary.person_id, map) : null,
  };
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
  // The runway uses what Atlas counted on the day it fetched the awards: how many were active, and the latest day one of those ends.
  const awards: Array<Pick<GrantRow, "end" | "status">> | null = !s.grants_checked_on ? null : s.active_awards > 0 ? [{ status: "active", end: s.latest_active_project_end }] : s.award_families > 0 ? [{ status: "ended", end: null }] : [];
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
