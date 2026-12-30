/**
 * Teams (Insights spec, 3.6 and 3.7): what counts as a team award, and what
 * is on record between the people in range for one. Pure.
 *
 * Every fact here is a line Connections draws (`connections/together.ts`).
 * "No paper together" is said only of two people Atlas holds. Nothing says
 * who would lead which part of an award: Prospera does not read a notice
 * into its parts.
 */
import { joinOf, type Join, type Together } from "@/lib/orbit/connections/together";
import { LINE_PEOPLE, SHARED_SUBJECTS_NAMED, TEAM_FAMILIES, TEAM_MIN } from "@/lib/orbit/insights/rules";
import { numberWord } from "@/lib/orbit/today-words";

export type Member = { id: string; name: string };
export type Joined = { a: Member; b: Member; join: Join };

const word = (n: number): string => numberWord(n).toLowerCase();
/** Pure. "A", "A and B", "A, B and C". */
const listOf = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
const byName = (a: Member, b: Member): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
const papers = (n: number): string => `${word(n)} ${n === 1 ? "paper" : "papers"} together`;

/** Pure. Whether an award type is in a team family. "P01", "UG3" and "UM1" are; "R61/U01" is, by its second. */
export const isTeamCode = (code: string | null): boolean => (code ?? "").toUpperCase().split(/[^A-Z0-9]+/).some((c) => /^[A-Z][A-Z0-9]\d$/.test(c) && (TEAM_FAMILIES as readonly string[]).includes(c[0]!));
/** Pure. A team award: its type, with enough people in range. The Briefing and Ahead both ask this. */
export const isTeamAward = (code: string | null, inRange: number): boolean => inRange >= TEAM_MIN && isTeamCode(code);

/** Pure. Every pair among some people that anything joins: papers first, the most first; then a shared project or trial; then shared subjects. */
export function joinsAmong(people: readonly Member[], t: Together): Joined[] {
  const sorted = [...people].sort(byName);
  const out: Joined[] = [];
  sorted.forEach((a, i) => sorted.slice(i + 1).forEach((b) => {
    const join = joinOf(t, a.id, b.id);
    if (join) out.push({ a, b, join });
  }));
  const kind = (j: Join) => (j.papers ? 0 : j.other ? 1 : 2);
  return out.sort((x, y) => kind(x.join) - kind(y.join) || y.join.papers - x.join.papers || y.join.subjects.length - x.join.subjects.length);
}

/** Pure. "Lena Brandt is not in Atlas, so papers with them are not known." Null when Atlas holds everyone. */
function missingLine(people: readonly Member[], t: Together): string | null {
  const missing = people.filter((p) => !t.held.has(p.id)).sort(byName);
  if (!missing.length) return null;
  const who = missing.length > SHARED_SUBJECTS_NAMED ? `${numberWord(missing.length)} of them` : listOf(missing.map((p) => p.name));
  return `${who} ${missing.length === 1 ? "is" : "are"} not in Atlas, so papers with them are not known.`;
}

/** Pure. What is on record between several people, in two or three sentences. */
export function papersWhy(people: readonly Member[], t: Together): string[] {
  const held = people.filter((p) => t.held.has(p.id)).sort(byName);
  const whole = held.length === people.length;
  const out: string[] = [];
  const written = joinsAmong(held, t).filter((j) => j.join.papers);
  if (held.length > 1 && !written.length) out.push(whole ? "No paper in Atlas names any two of them." : `No paper in Atlas names ${held.length === 2 ? "both of the two" : `any two of the ${word(held.length)}`} it holds.`);
  if (written.length) {
    const most = written[0]!.join.papers;
    out.push(written.length === 1 ? `Two of them have ${papers(most)}.` : `${numberWord(written.length)} pairs among them have papers together, the most being ${word(most)}.`);
    const lone = held.filter((p) => !written.some((j) => j.a.id === p.id || j.b.id === p.id));
    const others = whole ? (lone.length === 1 ? `${held.length === 3 ? "either" : "any"} of the other ${word(held.length - 1)}` : "any of the others") : "anyone else here that Atlas holds";
    if (lone.length) out.push(`${lone.length > SHARED_SUBJECTS_NAMED ? `${numberWord(lone.length)} of them` : listOf(lone.map((p) => p.name))} ${lone.length === 1 ? "has" : "have"} no paper with ${others}.`);
  }
  const missing = missingLine(people, t);
  return missing ? [...out, missing] : out;
}

/** Pure. "They share three subjects and no paper: X, Y and Z." */
export function subjectsWhy(join: Join, who = "They"): string {
  const n = join.subjects.length;
  const named = listOf(join.subjects.slice(0, SHARED_SUBJECTS_NAMED));
  return `${who} share ${word(n)} ${n === 1 ? "subject" : "subjects"} and no paper${n > SHARED_SUBJECTS_NAMED ? `, among them ${named}` : `: ${named}`}.`;
}

/** Pure. One join in words, for whoever does not see the drawing. */
function joinLine({ a, b, join }: Joined): string {
  const who = `${a.name} and ${b.name}`;
  if (join.papers) return `${who} have ${papers(join.papers)}.`;
  return join.other ? `${who} share ${join.other === "trial" ? "a clinical trial" : "an NIH project"} and no paper.` : subjectsWhy(join, who);
}

export type LineLink = { from: number; to: number; kind: "papers" | "other" | "subjects"; label: string };
/** The line of people. `order` puts those with something between them side by side, and says nothing else about them. */
export type TeamLine = { order: Member[]; links: LineLink[]; /** Every line in words, and who has none. */ says: string[]; note: string | null };

/** How long the lines would be, so the order with the shortest is drawn. A line between neighbours costs nothing. */
const costOf = (at: readonly number[], pairs: ReadonlyArray<readonly [number, number, number]>): number => pairs.reduce((n, [a, b, w]) => n + w * (Math.abs(at.indexOf(a) - at.indexOf(b)) - 1), 0);
function* orders(n: number): Generator<number[]> {
  if (n === 0) return yield [];
  for (const rest of orders(n - 1)) for (let i = rest.length; i >= 0; i--) yield [...rest.slice(0, i), n - 1, ...rest.slice(i)];
}

/** Pure. The drawing of some people and what joins them. At most `LINE_PEOPLE` are drawn: the ones something joins first. */
export function lineOf(people: readonly Member[], t: Together): TeamLine {
  const all = joinsAmong(people, t);
  const joined = new Set(all.flatMap((j) => [j.a.id, j.b.id]));
  const sorted = [...people].sort(byName);
  const drawn = (sorted.length > LINE_PEOPLE ? [...sorted].sort((a, b) => Number(joined.has(b.id)) - Number(joined.has(a.id)) || byName(a, b)).slice(0, LINE_PEOPLE) : sorted).sort(byName);
  const at = new Map(drawn.map((p, i) => [p.id, i]));
  const shown = all.filter((j) => at.has(j.a.id) && at.has(j.b.id));
  const pairs = shown.map((j) => [at.get(j.a.id)!, at.get(j.b.id)!, j.join.papers || j.join.other ? 2 : 1] as const);
  let best = drawn.map((_, i) => i);
  let least = costOf(best, pairs);
  for (const order of orders(drawn.length)) {
    const cost = costOf(order, pairs);
    if (cost < least) [best, least] = [order, cost];
  }
  const place = new Map(best.map((i, k) => [drawn[i]!.id, k]));
  const links = shown.map(({ a, b, join }): LineLink => {
    const [x, y] = [place.get(a.id)!, place.get(b.id)!];
    const n = join.subjects.length;
    return { from: Math.min(x, y), to: Math.max(x, y), kind: join.papers ? "papers" : join.other ? "other" : "subjects", label: join.papers ? `${join.papers} ${join.papers === 1 ? "paper" : "papers"}` : (join.other ?? `${n} ${n === 1 ? "subject" : "subjects"}`) };
  });
  const alone = sorted.filter((p) => t.held.has(p.id) && !joined.has(p.id));
  const held = sorted.filter((p) => t.held.has(p.id)).length;
  const says = shown.map(joinLine);
  if (held > 1 && alone.length === held) says.push(held === people.length ? "Nothing on record joins any two of them." : `Nothing on record joins ${held === 2 ? "the two" : `any two of the ${word(held)}`} Atlas holds.`);
  else if (held > 1) for (const p of alone) says.push(`Nothing on record joins ${p.name} to the others${held === people.length ? "" : " Atlas holds"}.`);
  const missing = missingLine(people, t);
  if (missing) says.push(missing);
  return { order: best.map((i) => drawn[i]!), links, says, note: people.length > drawn.length ? `The line shows ${word(drawn.length)} of the ${word(people.length)}, and what joins those ${word(drawn.length)}.` : null };
}
