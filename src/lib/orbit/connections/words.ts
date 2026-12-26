/**
 * Connections: the small words every part of the two maps shares.
 *
 * Counts, lists of names, how a typed name is matched, and what the record
 * says about one pair in a few plain facts. These are Atlas's own wordings
 * (its `core.js`), kept word for word so the two apps read alike.
 *
 * Pure. Nothing here words a connection's weight: a fact is always a count
 * of accepted records, or a year.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { Tie, TieAward } from "@/lib/orbit/connections/model";
import { RECENT } from "@/lib/orbit/connections/netcalc";

/** 12,345. */
export const fmt = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "1 pair", "2 pairs". */
export const nn = (n: number, one: string, many: string): string => `${fmt(n)} ${n === 1 ? one : many}`;

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "A", "A and B", "A, B and C". */
export const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));

export const papersN = (c: number): string => `${c}${c === 1 ? " paper" : " papers"}`;

export const accN = (c: number): string => `${c}${c === 1 ? " accepted paper" : " accepted papers"}`;

// Built from text so the pattern is the same on every compile target: marks, then anything that is neither a letter nor a digit.
const MARKS = new RegExp("\\p{M}", "gu");
const NOT_WORD = new RegExp("[^\\p{L}\\p{N}]+", "gu");

/** A name as it is compared: no accents, no capitals, no apostrophes, one space between words. */
export const foldText = (text: string | null | undefined): string =>
  String(text || "")
    .normalize("NFD")
    .replace(MARKS, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(NOT_WORD, " ")
    .trim();

export const tokens = (query: string): string[] => foldText(query).split(" ").filter(Boolean);

export const includesAll = (parts: readonly string[], text: string): boolean => parts.every((part) => text.includes(part));

/** Every word typed is found in the text, in any order. */
export const matches = (query: string, text: string): boolean => includesAll(tokens(query), foldText(text));

// ----- colours
// Group colours: eight hues checked to stay apart on the dark ground for readers with and without a colour-vision
// difference; a ninth group and later take a plain grey-blue. A group's name is always written beside its colour.
export const TONES: readonly Rgb[] = [
  [20, 176, 197],
  [220, 128, 126],
  [168, 124, 248],
  [162, 155, 4],
  [60, 115, 185],
  [181, 58, 147],
  [20, 131, 87],
  [167, 96, 16],
];
export const PLAIN: Rgb = [169, 180, 204];
export const toneIx = (g: number): number => (g >= 0 && g < TONES.length ? g : TONES.length);
export const toneOf = (g: number): Rgb => TONES[toneIx(g)] ?? PLAIN;

// ----- one pair

/** How many subjects a shared-subject pair has in common. */
export const sharedCount = (t: Tie): number => (t.shared ? t.shared.length : 0);

/** The subjects themselves, in Atlas's order. */
export const sharedNames = (t: Tie): string[] => (t.shared ?? []).map((x) => x[0]);

/** "2003–2026", "2019", or nothing where no year is known. */
export const spanOf = (t: Pick<Tie, "first" | "last">): string => (t.first ? (t.first === t.last ? String(t.first) : `${t.first}–${t.last}`) : "");

/** What the record says about one pair, in a few plain facts, the most telling first. `now` is the results year. */
export function tieFacts(now: number, t: Tie): string[] {
  const since = now - RECENT + 1;
  const f: string[] = [];
  if (t.kind === "subjects") return [nn(sharedCount(t), "shared subject", "shared subjects"), "no joint paper"];
  if (t.co) f.push(`${papersN(t.co)} together${t.first ? `, ${spanOf(t)}` : ""}`);
  if (t.isNew && t.co > 1) f.push("a new collaboration");
  else if (t.recent && !t.isNew) f.push(`${t.recent} since ${since}`);
  if (t.led2) f.push(t.co === 1 ? "both lead authors" : `both lead authors on ${t.led2}`);
  if (t.awards.length) f.push(`${nn(t.awards.length, "NIH project", "NIH projects")} together`);
  if (t.trials.length) f.push(`${nn(t.trials.length, "clinical trial", "clinical trials")} together`);
  return f;
}

/** The first `k` facts on one line. */
export const tieLine = (now: number, t: Tie, k?: number): string =>
  tieFacts(now, t)
    .slice(0, k || 9)
    .join(" · ");

/** The few words written under a name on a map. */
export const tieShort = (t: Tie): string => (t.kind === "subjects" ? nn(sharedCount(t), "shared subject", "shared subjects") : t.co ? papersN(t.co) : t.awards.length ? "NIH project together" : "trial together");

/** How a line is drawn: solid for papers, dashed for an NIH project or a trial with no joint paper, dotted for shared subjects. */
export const tieKind = (t: Tie): "papers" | "award" | "subjects" => (t.kind === "subjects" ? "subjects" : t.co ? "papers" : "award");

/** The line under an award both are named on. */
export const awardRole = (a: Pick<TieAward, "kind" | "open">): string =>
  (a.kind === "pi" ? "Both principal investigators" : a.kind === "programme" ? "Both lead parts of this programme" : "A centre, training or resource grant") + (a.open ? " · an NIH profile here is not yet confirmed" : "");

/** "R01AI000000 · 2019–2024". */
export const awardBy = (a: Pick<TieAward, "core" | "first" | "last">): string => `${a.core} · ${a.first === a.last ? a.first : `${a.first}–${a.last}`}`;

// ----- the lists a pair's papers are fetched for
// The browser does not hold paper titles: when a pair is opened the screen asks for them. These are Atlas's words
// for those lists, so the screen can say them once the rows arrive.
export const pairWords = {
  /** Heading over the first five papers the two wrote together, newest first. */
  together: "Papers together, newest first",
  /** The button under them: all of them, in the first person's papers. */
  allIn: (n: number, first: string): string => `All ${n} in ${first}'s papers`,
  /** One more tag beside the names: papers that list one or both only as members of a study group. */
  groupTag: (group: number, co: number): string => `${fmt(group)}${co ? " more" : ""} through a group`,
  group: "In common through a study group",
  groupWhy: (group: number, co: number): string =>
    `${co ? `They have ${accN(group).replace(" accepted", " more accepted")}` : `They have ${accN(group)}`} in common through a study group. There, one or both are listed as members of the group, not as authors, so ${group === 1 ? "it is" : "they are"} not counted as papers together.`,
  groupShow: (group: number): string => (group === 1 ? "Show the paper" : `Show all ${fmt(group)} papers`),
  /** Who is the group member on one of those papers. */
  inGroup: (who: "both" | "first" | "second", first: string, second: string): string => `${who === "both" ? "Both" : who === "first" ? first : second} in the group`,
  onShared: "Papers on the shared subjects",
  onlyOne: "Subjects only one of them publishes on",
  /** The tag of a pair Atlas lists under shared subjects. */
  listedTag: (n: number): string => `${n} shared subjects`,
  /**
   * Why a pair with no paper together is listed under shared subjects: the subjects, each with the two people's
   * accepted papers on it (the first person's, then the second's).
   */
  listed: (shared: ReadonlyArray<readonly [subject: string, first: number, second: number]>, first: string, second: string): string => {
    const stn = shared.map((x) => `${x[0]} (${x[1]} and ${x[2]})`);
    return `No accepted paper together. Both publish on ${listOf(stn.slice(0, 4))}${stn.length > 4 ? `, and on ${stn.length - 4} more shared ${stn.length - 4 === 1 ? "subject" : "subjects"}` : ""}. The numbers are accepted papers on that subject: ${first}'s first, then ${second}'s.`;
  },
  /** After "N accepted papers together, …": the subjects both publish on (the first three). */
  bothPublish: (subjects: readonly string[]): string => (subjects.length ? `Both publish on ${listOf(subjects.slice(0, 3))}.` : ""),
  /** For a pair with no paper together and no listed shared subjects: what their papers have in common, if anything. */
  touch: (subjects: readonly string[]): string =>
    subjects.length ? `Their papers touch some of the same subjects (${subjects.slice(0, 3).join(", ")}), though not enough to be listed as shared subjects under the rule used here.` : "Their accepted papers share little subject matter.",
  untitled: "Title not given",
  noYear: "n/a",
} as const;
