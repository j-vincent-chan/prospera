/**
 * A Prospera record for every Atlas person.
 *
 * Atlas decides who the investigators are. When the linker finds no Prospera
 * investigator for an Atlas person, the sync makes one: a bare record that
 * holds the name and the two identifiers, so the person has somewhere to
 * keep what only Prospera knows (email, do-not-contact, consent, their own
 * stated interests). Their evidence stays in the copy of Atlas; nothing is
 * fetched from PubMed, RePORTER or ClinicalTrials.gov for them, and no model
 * is called.
 *
 * It does not guess. A person is held for someone to settle when Prospera
 * already has somebody with the same last name who cannot be shown to be a
 * different person (someone who goes by a middle name is two names to the
 * linker and one person to anybody who knows them). "Shown to be different" means both
 * have an ORCID iD and they differ, or both have a UCSF Profiles page and
 * they differ.
 *
 * Everything here is pure. The reads and the insert are in `copy-store.ts`.
 */
import { parseDegrees } from "@/lib/fit/self-declared";
import { nameParts, normalizeOrcid, profileKey, type ProsperaPerson, type Unsettled } from "@/lib/atlas-share/link";

/** Atlas's community slug → Prospera's `pipeline_communities.slug`. A community not listed here gives no membership, and is reported. */
export const ATLAS_COMMUNITY_SLUGS: Readonly<Record<string, string>> = {
  dc: "diabetes_center",
  "bakar-immunox-initiative": "immunox",
  "institute-for-health-and-aging": "iha",
};

/** The most records one run makes. More than this at once is not an ordinary day; the rest wait for the next run. */
export const MAX_NEW_PEOPLE_PER_RUN = 50;

/** What the copy says about one Atlas person, beyond the name and identifiers. */
export type NewPersonDetail = {
  degrees: string | null;
  title: string | null;
  department: string | null;
  /** Atlas community slugs the person belongs to and has not left. */
  communities: string[];
};

export type ProsperaCommunity = { id: string; slug: string };

/** The columns written to `investigators`. Nothing here is evidence, and nothing here is text a model reads. */
export type NewInvestigatorRow = {
  first_name: string;
  last_name: string;
  middle_initial: string | null;
  full_name: string;
  orcid: string | null;
  profiles_url_name: string | null;
  home_department: string | null;
  rank: string | null;
  degrees: string[];
  research_community_id: string | null;
  affiliations: [];
  raw_profile_json: { source: "atlas"; atlas_person_id: string };
};

export type NewPerson = {
  person_id: string;
  name: string;
  investigator: NewInvestigatorRow;
  /** Prospera communities beyond the primary one (the primary is `research_community_id`). */
  otherCommunityIds: string[];
  /** Atlas communities Prospera has no community for. */
  unmappedCommunities: string[];
};

export type HeldPerson = { person_id: string; name: string | null; reason: string };

export type NewPeoplePlan = {
  create: NewPerson[];
  /** Left for a person: see the top of the file. */
  held: HeldPerson[];
  /** How many more would be made if the run's limit allowed it. */
  deferred: number;
};

const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** A word as `nameParts` reduces it, to find the person's own spelling of their first and last name. */
const fold = (word: string) => word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");

/** Pure. Why this Prospera person cannot be the Atlas person, or null when nothing rules them out. */
function shownDifferent(atlas: Pick<Unsettled, "orcid" | "profile_url">, prospera: ProsperaPerson | undefined): boolean {
  if (!prospera) return true; // the candidate is gone (archived or deleted since the match)
  const [ao, po] = [normalizeOrcid(atlas.orcid), normalizeOrcid(prospera.orcid)];
  if (ao && po && ao !== po) return true;
  const [ap, pp] = [profileKey(atlas.profile_url), profileKey(prospera.profiles_url_name)];
  return Boolean(ap && pp && ap !== pp);
}

/**
 * Pure. Which unmatched Atlas people get a new Prospera record, and which
 * are held. `unmatched` is the linker's list; `prospera` the investigators
 * it matched against.
 */
export function planNewPeople(
  unmatched: readonly Unsettled[],
  details: ReadonlyMap<string, NewPersonDetail>,
  communities: readonly ProsperaCommunity[],
  prospera: readonly ProsperaPerson[],
  limit: number = MAX_NEW_PEOPLE_PER_RUN,
): NewPeoplePlan {
  const byId = new Map(prospera.map((p) => [p.id, p]));
  const communityId = new Map(communities.map((c) => [c.slug, c.id]));
  const create: NewPerson[] = [];
  const held: HeldPerson[] = [];
  let deferred = 0;

  for (const person of unmatched) {
    const parts = nameParts(person.name);
    if (!person.name || !parts || !parts.first || !parts.last) {
      held.push({ person_id: person.person_id, name: person.name, reason: "Atlas gives no name that splits into a first and a last name." });
      continue;
    }
    const lookalike = person.candidates.find((c) => !shownDifferent(person, byId.get(c.id)));
    if (lookalike) {
      held.push({
        person_id: person.person_id,
        name: person.name,
        reason: `Prospera already has ${lookalike.name}, with the same last name and nothing that shows they are someone else. A person says whether they are the same.`,
      });
      continue;
    }
    if (create.length >= limit) {
      deferred += 1;
      continue;
    }

    const detail = details.get(person.person_id) ?? { degrees: null, title: null, department: null, communities: [] };
    const mapped: string[] = [];
    const unmappedCommunities: string[] = [];
    for (const slug of [...detail.communities].sort()) {
      const id = communityId.get(ATLAS_COMMUNITY_SLUGS[slug] ?? "");
      if (id) mapped.push(id);
      else unmappedCommunities.push(slug);
    }

    // Atlas prints the name as the person writes it; the parts are only for the columns that sort and search.
    const words = person.name.replace(/,.*$/, "").trim().split(/\s+/);
    const first = words.find((w) => fold(w) === parts.first) ?? title(parts.first);
    const last = [...words].reverse().find((w) => fold(w) === parts.last) ?? title(parts.last);

    create.push({
      person_id: person.person_id,
      name: person.name.trim(),
      investigator: {
        first_name: first,
        last_name: last,
        middle_initial: parts.middles[0] ? parts.middles[0].charAt(0).toUpperCase() : null,
        full_name: person.name.trim(),
        orcid: normalizeOrcid(person.orcid),
        profiles_url_name: profileKey(person.profile_url),
        home_department: detail.department?.trim() || null,
        rank: detail.title?.trim() || null,
        degrees: parseDegrees(detail.degrees),
        research_community_id: mapped[0] ?? null,
        affiliations: [],
        raw_profile_json: { source: "atlas", atlas_person_id: person.person_id },
      },
      otherCommunityIds: mapped.slice(1),
      unmappedCommunities,
    });
  }
  return { create, held, deferred };
}
