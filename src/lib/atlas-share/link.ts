/**
 * Which Prospera investigator is each Atlas person? Pure: lists in, lists
 * out. No database, no network.
 *
 * Prospera keeps its own record of every person (email, do-not-contact,
 * consent, self-declared interests) on its `investigators` row. Atlas names
 * people by `person_id`. This works out the tie between the two, in the
 * order the office asked for, and never guesses:
 *
 *   1. the same ORCID iD;
 *   2. else the same UCSF Profiles page;
 *   3. else the same name, when exactly one Prospera investigator carries it
 *      and exactly one Atlas person does.
 *
 * A tie is made only when it points one way. Everything else is handed back
 * for a person to settle:
 *   - ambiguous: more than one Prospera investigator fits, or two Atlas
 *     people fit the same investigator, or the two records agree on one
 *     identifier and disagree on a stronger one;
 *   - unmatched: nobody fits. People with the same last name are offered as
 *     suggestions, and are never linked.
 *
 * A link that already exists is kept as it is and is never re-decided here:
 * `person_id` does not change, and a person may have settled it by hand.
 */
import { normalizeProfilesUrlName } from "@/lib/ingestion/ucsf-profiles/client";

export type AtlasPerson = { person_id: string; name: string | null; orcid: string | null; profile_url: string | null };
export type ProsperaPerson = { id: string; full_name: string; orcid: string | null; profiles_url_name: string | null };
export type ExistingLink = { person_id: string; investigator_id: string; method: string };

export type LinkMethod = "orcid" | "profile_url" | "name";
export type ProposedLink = { person_id: string; investigator_id: string; method: LinkMethod; detail: string; atlasName: string | null; prosperaName: string };
export type Candidate = { id: string; name: string; why: string };
export type Unsettled = { person_id: string; name: string | null; orcid: string | null; profile_url: string | null; reason: string; candidates: Candidate[] };

export type LinkReport = {
  /** Links that already exist and still point at a Prospera investigator. */
  kept: ExistingLink[];
  /** New ties, each one-way and unshared. Safe to store. */
  proposed: ProposedLink[];
  /** More than one answer, or a contradiction. A person decides. */
  ambiguous: Unsettled[];
  /** No answer. `candidates` are suggestions only. */
  unmatched: Unsettled[];
  /** Existing links whose Prospera investigator is gone (archived or deleted). A person decides. */
  broken: Array<ExistingLink & { name: string | null }>;
  /** Prospera investigators no Atlas person is tied to, after the proposed links. Atlas has no evidence for them. */
  prosperaOnly: Array<{ id: string; name: string }>;
};

// ---------------------------------------------------------------------------
// Normal forms
// ---------------------------------------------------------------------------

/** Pure. An ORCID iD as sixteen characters with hyphens, from a bare iD or an orcid.org link; null for anything else. */
export function normalizeOrcid(value: string | null | undefined): string | null {
  const digits = (value ?? "").toUpperCase().replace(/^.*ORCID\.ORG\//, "").replace(/[^0-9X]/g, "");
  if (!/^\d{15}[\dX]$/.test(digits)) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8, 12)}-${digits.slice(12)}`;
}

/** Pure. The `first.last` part of a UCSF Profiles link; null when the text is not one. A bare name is not a link. */
export function profileKey(value: string | null | undefined): string | null {
  const t = (value ?? "").trim();
  if (!t || /\s/.test(t)) return null;
  return normalizeProfilesUrlName(t);
}

/** Words around a name that are not part of it: titles, generational suffixes, degrees. */
const SUFFIXES = new Set(["dr", "prof", "professor", "jr", "sr", "ii", "iii", "iv", "md", "phd", "mph", "ms", "mas", "dds", "dvm", "pharmd", "rn", "mbbs", "dphil", "msc", "scd"]);

export type NameParts = { full: string; first: string; last: string; middles: string[] };

/**
 * Pure. A name reduced to what two spellings of it share: lower case, no
 * accents or punctuation, no degrees or generational suffixes. Null when
 * fewer than two words are left.
 */
export function nameParts(value: string | null | undefined): NameParts | null {
  const words = (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    // Degrees after a comma ("Ana Ruiz, MD, PhD") are not part of the name.
    .replace(/,.*$/, "")
    .replace(/[^a-z\s'-]+/g, " ")
    .replace(/['-]+/g, "")
    .split(/\s+/)
    .filter((w) => w && !SUFFIXES.has(w));
  if (words.length < 2) return null;
  return { full: words.join(" "), first: words[0]!, last: words[words.length - 1]!, middles: words.slice(1, -1) };
}

/**
 * Pure. Whether two names are the same person's name as far as spelling can
 * say: the same first and last name, and middle names that do not disagree
 * (one side has none, or they agree word for word or initial for initial).
 * A nickname is not a match ("Jeff" and "Jeffrey" differ).
 */
export function sameName(a: NameParts, b: NameParts): boolean {
  if (a.first !== b.first || a.last !== b.last) return false;
  const n = Math.min(a.middles.length, b.middles.length);
  for (let i = 0; i < n; i += 1) {
    const x = a.middles[i]!;
    const y = b.middles[i]!;
    const agree = x === y || ((x.length === 1 || y.length === 1) && x[0] === y[0]);
    if (!agree) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// The match
// ---------------------------------------------------------------------------

type Found = { method: LinkMethod; candidates: ProsperaPerson[]; detail: string };

const candidateOf = (p: ProsperaPerson, why: string): Candidate => ({ id: p.id, name: p.full_name, why });

/** Pure. Why a Prospera record cannot be this Atlas person although one identifier agrees: a stronger identifier disagrees. */
function contradiction(atlas: AtlasPerson, prospera: ProsperaPerson, method: LinkMethod): string | null {
  const [ao, po] = [normalizeOrcid(atlas.orcid), normalizeOrcid(prospera.orcid)];
  if (method !== "orcid" && ao && po && ao !== po) return `Atlas has ORCID ${ao} and Prospera has ${po}`;
  const [ap, pp] = [profileKey(atlas.profile_url), profileKey(prospera.profiles_url_name)];
  if (method === "name" && ap && pp && ap !== pp) return `Atlas has the Profiles page ${ap} and Prospera has ${pp}`;
  return null;
}

/**
 * Pure. Ties Atlas people to Prospera investigators. `prospera` is the
 * investigators that are not archived. See the top of the file for the
 * rules.
 */
export function linkPeople(atlas: readonly AtlasPerson[], prospera: readonly ProsperaPerson[], existing: readonly ExistingLink[] = []): LinkReport {
  const prosperaById = new Map(prospera.map((p) => [p.id, p]));
  const atlasById = new Map(atlas.map((a) => [a.person_id, a]));

  const kept: ExistingLink[] = [];
  const broken: LinkReport["broken"] = [];
  const taken = new Set<string>();
  const settled = new Set<string>();
  for (const link of existing) {
    // A link to an Atlas person who is no longer in Atlas is left alone: they may come back, and person_id never changes.
    settled.add(link.person_id);
    if (prosperaById.has(link.investigator_id)) {
      kept.push(link);
      taken.add(link.investigator_id);
    } else if (atlasById.has(link.person_id)) {
      broken.push({ ...link, name: atlasById.get(link.person_id)?.name ?? null });
    }
  }

  const byOrcid = new Map<string, ProsperaPerson[]>();
  const byProfile = new Map<string, ProsperaPerson[]>();
  const named: Array<{ person: ProsperaPerson; parts: NameParts }> = [];
  const push = (map: Map<string, ProsperaPerson[]>, key: string | null, p: ProsperaPerson) => {
    if (key) map.set(key, [...(map.get(key) ?? []), p]);
  };
  for (const p of prospera) {
    push(byOrcid, normalizeOrcid(p.orcid), p);
    push(byProfile, profileKey(p.profiles_url_name), p);
    const parts = nameParts(p.full_name);
    if (parts) named.push({ person: p, parts });
  }
  const atlasNames = atlas.map((a) => ({ person: a, parts: nameParts(a.name) }));

  /** The first rung of the ladder that finds anybody. */
  const find = (a: AtlasPerson): Found | null => {
    const orcid = normalizeOrcid(a.orcid);
    const viaOrcid = orcid ? (byOrcid.get(orcid) ?? []) : [];
    if (viaOrcid.length) return { method: "orcid", candidates: viaOrcid, detail: `Same ORCID iD (${orcid})` };
    const profile = profileKey(a.profile_url);
    const viaProfile = profile ? (byProfile.get(profile) ?? []) : [];
    if (viaProfile.length) return { method: "profile_url", candidates: viaProfile, detail: `Same UCSF Profiles page (${profile})` };
    const parts = nameParts(a.name);
    const viaName = parts ? named.filter((n) => sameName(parts, n.parts)).map((n) => n.person) : [];
    if (viaName.length) return { method: "name", candidates: viaName, detail: `Same name, and nobody else in either list has it` };
    return null;
  };

  const unsettled = (a: AtlasPerson, reason: string, candidates: Candidate[]): Unsettled => ({ person_id: a.person_id, name: a.name, orcid: a.orcid, profile_url: a.profile_url, reason, candidates });

  const tentative: Array<{ atlas: AtlasPerson; prospera: ProsperaPerson; method: LinkMethod; detail: string }> = [];
  const ambiguous: Unsettled[] = [];
  const unmatched: Unsettled[] = [];

  for (const a of atlas) {
    if (settled.has(a.person_id)) continue;
    const found = find(a);
    if (!found) {
      const parts = nameParts(a.name);
      const suggestions = parts ? named.filter((n) => n.parts.last === parts.last).map((n) => candidateOf(n.person, "Same last name")) : [];
      unmatched.push(unsettled(a, "No Prospera investigator has this ORCID iD, Profiles page or name.", suggestions));
      continue;
    }
    if (found.candidates.length > 1) {
      ambiguous.push(unsettled(a, `${found.candidates.length} Prospera investigators fit (${found.detail.toLowerCase()}).`, found.candidates.map((c) => candidateOf(c, found.detail))));
      continue;
    }
    const only = found.candidates[0]!;
    const clash = contradiction(a, only, found.method);
    if (clash) {
      ambiguous.push(unsettled(a, `${found.detail}, but ${clash}.`, [candidateOf(only, found.detail)]));
      continue;
    }
    if (found.method === "name") {
      const parts = nameParts(a.name)!;
      const twins = atlasNames.filter((n) => n.person.person_id !== a.person_id && n.parts && sameName(parts, n.parts));
      if (twins.length) {
        ambiguous.push(unsettled(a, `${twins.length + 1} Atlas people share this name, so the name alone does not say which one this is.`, [candidateOf(only, found.detail)]));
        continue;
      }
    }
    if (taken.has(only.id)) {
      ambiguous.push(unsettled(a, `${found.detail}, but that Prospera investigator is already linked to another Atlas person.`, [candidateOf(only, found.detail)]));
      continue;
    }
    tentative.push({ atlas: a, prospera: only, method: found.method, detail: found.detail });
  }

  // Two Atlas people must not land on one Prospera investigator. When they do, neither is linked.
  const claims = new Map<string, number>();
  for (const t of tentative) claims.set(t.prospera.id, (claims.get(t.prospera.id) ?? 0) + 1);
  const proposed: ProposedLink[] = [];
  for (const t of tentative) {
    if ((claims.get(t.prospera.id) ?? 0) > 1) {
      ambiguous.push(unsettled(t.atlas, `${t.detail}, but another Atlas person fits the same Prospera investigator.`, [candidateOf(t.prospera, t.detail)]));
    } else {
      proposed.push({ person_id: t.atlas.person_id, investigator_id: t.prospera.id, method: t.method, detail: t.detail, atlasName: t.atlas.name, prosperaName: t.prospera.full_name });
      taken.add(t.prospera.id);
    }
  }

  const byName = (x: { name: string | null }, y: { name: string | null }) => (x.name ?? "").localeCompare(y.name ?? "");
  return {
    kept,
    proposed,
    ambiguous: ambiguous.sort(byName),
    unmatched: unmatched.sort(byName),
    broken,
    prosperaOnly: prospera.filter((p) => !taken.has(p.id)).map((p) => ({ id: p.id, name: p.full_name })).sort(byName),
  };
}

/** Pure. One line on how the linking stands. */
export function linkSummary(r: LinkReport): string {
  const parts = [
    `${r.kept.length + r.proposed.length} linked${r.proposed.length ? ` (${r.proposed.length} new)` : ""}`,
    r.ambiguous.length ? `${r.ambiguous.length} ambiguous` : null,
    r.unmatched.length ? `${r.unmatched.length} unmatched` : null,
    r.broken.length ? `${r.broken.length} link${r.broken.length === 1 ? "" : "s"} to a removed Prospera record` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}
