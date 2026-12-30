/**
 * Which fields of science a person works in (step 7a). Pure.
 *
 * It rests on what Atlas already says about them: their themes, the subject
 * headings under each, and which papers sit in it. Each heading has a place
 * in the MeSH tree, and `FIELDS` says which parts of the tree make a field.
 * The list is only a start: a medical subject outside it goes on a shelf
 * named by the tree, such as "Eye Diseases", so a new community's work is
 * counted from the first day.
 *
 *   - A heading belongs to the field with the longest branch above it, in
 *     whichever part of the tree that is. Where two are as long, to both.
 *   - A theme belongs to the field most of its headings point to. Its name
 *     counts twice, and settles a tie of three. One subject alone is not
 *     enough.
 *   - A person is in a field when their themes there hold `FIELD_PAPERS`
 *     papers from the last `FIELD_YEARS` years.
 *
 * A person who cannot be placed is said to be so, with the reason. Papers
 * are the basis of a placing. They are not a strength, and never an order
 * among people. No model is called, and matching never reads any of this.
 */
import type { AtlasPaper, AtlasPaperTheme, AtlasTheme } from "@/lib/atlas-share/contract";
import { papersWithThemes } from "@/lib/atlas-share/paper-themes";
import { shownPapers } from "@/lib/atlas-share/people";
import { treeNumberIsUnder } from "@/lib/fit/classify/mesh";
import { foldMeshName } from "@/lib/fit/topic/notice-mesh";
import { FIELDS, KEPT_SHELVES, type Field, type FieldKey } from "@/lib/orbit/insights/field-list";
import { FIELD_PAPERS, FIELD_VOTES, FIELD_YEARS, QUIET_PEOPLE, THIN_BENCH } from "@/lib/orbit/insights/rules";

export type Heading = { name: string; tree_numbers: readonly string[] };
/** A heading's places in the tree, by its folded name. */
export type HeadingIndex = ReadonlyMap<string, readonly string[]>;

const LIST: readonly (Field & { key: FieldKey })[] = FIELDS;
const ORDER = new Map(LIST.map((f, i) => [f.key, i]));
const GENERAL = new Set(LIST.filter((f) => f.general).map((f) => f.key));

/** "Diabetes Mellitus, Type 1" as Atlas writes it: "Type 1 Diabetes Mellitus". */
const turned = (name: string): string => name.split(",").map((p) => p.trim()).reverse().join(" ");

/** Pure. Every heading by its own name and by Atlas's way of writing it. A heading's own name always wins. */
export function headingIndex(rows: readonly Heading[]): HeadingIndex {
  const out = new Map<string, readonly string[]>();
  for (const r of rows) out.set(foldMeshName(r.name), r.tree_numbers);
  for (const r of rows) {
    const key = foldMeshName(turned(r.name));
    if (!out.has(key)) out.set(key, r.tree_numbers);
  }
  return out;
}

/** Parts of the tree that say who was studied, how or where: people, study methods, survey and epidemiological methods, demography, social standing, disciplines, information, kinds of publication, and places. */
const LABEL_BRANCHES = ["M01", "E05", "N05.715", "N06.850.505", "N06.850.520", "N01.224", "N01.824", "I01.076", "I01.240", "I01.880", "H01", "H02", "L01", "V01", "V02", "V03", "V04", "Z01"] as const;

/** Pure. The headings with no place outside those parts, by folded name, each as `headingIndex` holds it. A heading the tree does not have is not one. */
export const labelsOf = (index: HeadingIndex): string[] => Array.from(index).filter(([, trees]) => trees.length > 0 && trees.every((t) => LABEL_BRANCHES.some((b) => treeNumberIsUnder(t, b)))).map(([name]) => name);

/** Pure. The fields a heading belongs to, from its places in the tree. */
export function fieldsOfHeading(trees: readonly string[]): FieldKey[] {
  let best = 0;
  let found: FieldKey[] = [];
  for (const f of LIST)
    for (const [branch] of f.branches) {
      if (!trees.some((t) => treeNumberIsUnder(t, branch))) continue;
      const length = branch.split(".").length;
      if (length > best) [best, found] = [length, [f.key]];
      else if (length === best && !found.includes(f.key)) found.push(f.key);
    }
  return found;
}

/** A named field, or a part of the tree standing in for one: "mesh:C11". */
export type ShelfKey = FieldKey | `mesh:${string}`;

/** Body parts and functions stand with the diseases of the same part, so eye biology and eye disease share a shelf. */
const SAME_PART: ReadonlyArray<readonly [branch: string, diseases: string]> = [
  ["A04", "C08"],
  ["A05", "C12"],
  ["A06", "C19"],
  ["A09.371", "C11"],
  ["A09.246", "C09"],
  ["A14", "C07"],
  ["A15", "C15"],
  ["A17", "C17"],
  ["E06", "C07"],
  ["G13", "C17"],
  ["G14", "C11"],
];
/** Animal diseases, and signs and symptoms of any disease, say nothing about a field. */
const NO_SHELF = new Set(["C22", "C23"]);

/**
 * Pure. Where a heading is shown: its fields, or else the parts of the tree
 * its diseases or body part belong to. Empty for a heading that is not
 * medical. It is still recorded as a subject.
 */
export function shelvesOfHeading(trees: readonly string[]): ShelfKey[] {
  const fields = fieldsOfHeading(trees);
  if (fields.length) return fields;
  const parts = trees.flatMap((t) => {
    const top = t.split(".")[0]!;
    if (top === "F03" || (top.startsWith("C") && !NO_SHELF.has(top))) return [top];
    return SAME_PART.filter(([branch]) => treeNumberIsUnder(t, branch)).map(([, diseases]) => diseases);
  });
  return Array.from(new Set(parts)).sort().map((p) => `mesh:${p}` as const);
}

/** Pure. A shelf's name: the owner's for a field, the tree's own for the rest. */
export function shelfNames(rows: readonly Heading[]): (key: ShelfKey) => string {
  const at = new Map<string, string>(LIST.map((f) => [f.key, f.name]));
  for (const r of rows) for (const t of r.tree_numbers) if (!t.includes(".")) at.set(`mesh:${t}`, r.name);
  for (const [key, name] of Object.entries(KEPT_SHELVES)) at.set(key, name);
  return (key) => at.get(key) ?? key;
}

/** The list's order, then the tree's. */
const byOrder = (a: ShelfKey, b: ShelfKey) => (ORDER.get(a as FieldKey) ?? LIST.length) - (ORDER.get(b as FieldKey) ?? LIST.length) || a.localeCompare(b);

/** Pure. The shelves a theme belongs to: one, two where they tie, or none. */
export function fieldsOfTheme(theme: Pick<AtlasTheme, "name" | "subjects">, index: HeadingIndex): ShelfKey[] {
  const votes = new Map<ShelfKey, number>();
  const count = (heading: string, n: number) => {
    for (const key of shelvesOfHeading(index.get(foldMeshName(heading)) ?? [])) votes.set(key, (votes.get(key) ?? 0) + n);
  };
  const named = shelvesOfHeading(index.get(foldMeshName(theme.name)) ?? []);
  count(theme.name, 2);
  for (const s of Array.from(new Set(theme.subjects))) if (s !== theme.name) count(s, 1);
  const top = (among: Array<[ShelfKey, number]>): ShelfKey[] => {
    const most = Math.max(0, ...among.map(([, n]) => n));
    const keys = most >= FIELD_VOTES ? among.filter(([, n]) => n === most).map(([key]) => key) : [];
    // Where three or more tie, the theme's own name decides. If it cannot, the theme is only mixed.
    const kept = keys.length > 2 ? keys.filter((key) => named.includes(key)) : keys;
    return kept.length > 2 ? [] : kept.sort(byOrder);
  };
  const all = Array.from(votes);
  const own = top(all.filter(([key]) => !GENERAL.has(key as FieldKey)));
  return own.length ? own : top(all.filter(([key]) => GENERAL.has(key as FieldKey)));
}

/** One placing and what it rests on. */
export type Placing = { field: ShelfKey; themes: string[]; papers: number };
/** Why a person is in no field: Atlas has no themes for them, none of their themes belongs to a field, or too few recent papers. */
export type Unplaced = "no_themes" | "no_field" | "few_recent";
export type PersonFields = { placed: Placing[]; why: Unplaced | null };

export type PersonThemes = {
  id: string;
  themes: readonly AtlasTheme[];
  paperThemes: readonly AtlasPaperTheme[];
  papers: readonly AtlasPaper[];
};

/**
 * Pure. The fields one person works in, in the list's order. It reads the
 * themes Atlas shows first for them, so the answer is the same whichever
 * community is chosen.
 */
export function fieldsOfPerson(person: PersonThemes, today: string, index: HeadingIndex): PersonFields {
  const themes = person.themes.filter((t) => t.person_id === person.id && t.is_primary && !t.is_other);
  if (!themes.length) return { placed: [], why: "no_themes" };
  const since = Number(today.slice(0, 4)) - FIELD_YEARS + 1;
  const recent = new Map<number, number>();
  for (const { paper, theme } of papersWithThemes(person.id, shownPapers(person.papers), person.paperThemes, person.themes))
    if (theme && paper.year != null && paper.year >= since) recent.set(theme.theme_index, (recent.get(theme.theme_index) ?? 0) + 1);

  const at = new Map<ShelfKey, Placing>();
  for (const t of themes)
    for (const field of fieldsOfTheme(t, index)) {
      const p = at.get(field) ?? { field, themes: [], papers: 0 };
      at.set(field, { field, themes: [...p.themes, t.name], papers: p.papers + (recent.get(t.theme_index) ?? 0) });
    }
  const placed = Array.from(at.values()).filter((p) => p.papers >= FIELD_PAPERS).sort((a, b) => byOrder(a.field, b.field));
  return { placed, why: placed.length ? null : at.size ? "few_recent" : "no_field" };
}

export type FieldTally = {
  people: number;
  placed: number;
  why: Record<Unplaced, number>;
  /** How many people are in one field, two, and so on. */
  spread: Map<number, number>;
  rows: Array<{ field: ShelfKey; name: string; people: number; by: number[]; size: "nobody" | "thin" | "between" | "full" }>;
};

/** Pure. How many people each field holds, in all and in each of `communities`, then each shelf the tree names that holds anyone. Counts only: no one is named. */
export function tallyFields(people: ReadonlyArray<{ communities: readonly string[]; fields: PersonFields }>, communities: readonly string[], nameOf: (key: ShelfKey) => string = shelfNames([])): FieldTally {
  const why: Record<Unplaced, number> = { no_themes: 0, no_field: 0, few_recent: 0 };
  const spread = new Map<number, number>();
  for (const { fields } of people) {
    if (fields.why) why[fields.why] += 1;
    else spread.set(fields.placed.length, (spread.get(fields.placed.length) ?? 0) + 1);
  }
  const found = new Set(people.flatMap((p) => p.fields.placed.map((x) => x.field)));
  const extra = Array.from(found).filter((key) => !ORDER.has(key as FieldKey)).sort(byOrder);
  const rows = [...LIST.map((f): ShelfKey => f.key), ...extra].map((key) => {
    const here = people.filter((p) => p.fields.placed.some((x) => x.field === key));
    const n = here.length;
    return { field: key, name: nameOf(key), people: n, by: communities.map((c) => here.filter((p) => p.communities.includes(c)).length), size: n === 0 ? ("nobody" as const) : n <= THIN_BENCH ? ("thin" as const) : n >= QUIET_PEOPLE ? ("full" as const) : ("between" as const) };
  });
  return { people: people.length, placed: people.filter((p) => !p.fields.why).length, why, spread, rows };
}

/** Pure. Branches of the list that this edition of the tree does not have, or has under another heading. Empty when the list stands. */
export function checkFields(rows: readonly Heading[]): Array<{ field: string; tree: string; heading: string; now: string | null }> {
  const at = new Map(rows.flatMap((r) => r.tree_numbers.map((t) => [t, r.name] as const)));
  return LIST.flatMap((f) => f.branches.filter(([tree, heading]) => at.get(tree) !== heading).map(([tree, heading]) => ({ field: f.name, tree, heading, now: at.get(tree) ?? null })));
}
