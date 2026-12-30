/**
 * What joins two people, by Prospera's own ids for them. Pure.
 *
 * It reads the pack both Connections maps are drawn from (`pack.ts`), so a
 * page that names a count of papers together, or the subjects two people
 * share, says what the map says about the same pair.
 *
 * Someone Atlas does not hold is not in `held`. Nothing is known about papers
 * with them, which is not the same as none.
 */
import type { Pack, PackPerson } from "@/lib/orbit/connections/pack";

/** `other` is a link the map draws with no joint paper behind it. `subjects` is empty for two people anything else joins. */
export type Join = { papers: number; other: "NIH project" | "trial" | null; subjects: string[] };
export type Together = { held: ReadonlySet<string>; joins: ReadonlyMap<string, Join> };

/** Pure. One name for a pair, whichever comes first. */
export const joinKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Pure. What joins two people, or null where nothing on the map does. */
export const joinOf = (t: Together, a: string, b: string): Join | null => t.joins.get(joinKey(a, b)) ?? null;

/** Pure. Every pair the maps join, among the people `idOf` knows. */
export function togetherOf(pack: Pack, idOf: (person: PackPerson) => string | null = ([, , investigatorId]) => investigatorId): Together {
  const ids = pack.people.map(idOf);
  const joins = new Map<string, Join>();
  const add = (a: number, b: number, join: Join) => {
    const [x, y] = [ids[a], ids[b]];
    if (x && y) joins.set(joinKey(x, y), join);
  };
  // Kind 0 is a connection made by papers; `co` is the papers that name both.
  for (const [a, b, kind, co] of pack.ties) add(a, b, { papers: kind === 0 ? co : 0, other: kind === 0 ? null : kind === 1 ? "NIH project" : "trial", subjects: [] });
  // Three numbers for each subject: which one, and how many papers each has on it.
  for (const [a, b, , flat] of pack.shared) add(a, b, { papers: 0, other: null, subjects: flat.filter((_, i) => i % 3 === 0).map((k) => pack.terms[k]!) });
  return { held: new Set(ids.filter((id): id is string => Boolean(id))), joins };
}
