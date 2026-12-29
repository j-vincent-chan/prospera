/**
 * What an NIH award pays for: the person's own research, or a program that
 * serves many people. The funding runway needs the difference. A strategist
 * who reads "~78 mo" because someone helps lead a campus-wide program to
 * 2033 does not learn that the person's own grants end in the spring.
 *
 * The award's type decides, not the person's part in it. Someone who leads
 * one project inside a program project (P01, U19) is funded for their own
 * research, so those count as their own. An award of a type that is not
 * listed here also counts as their own: nothing is set aside by guessing.
 */
const SHARED_PROGRAM_TYPES: ReadonlySet<string> = new Set([
  // Core and planning centers, and national resources.
  "P20", "P30", "P41", "U24", "U41",
  // Clinical and translational science programs and networks.
  "UL1", "UM1",
  // Training, career-development and education programs for other people.
  "T32", "T34", "T35", "T90", "TL1", "TL4", "K12", "KL2", "D43", "R25", "R90",
  // Meetings, shared instruments and buildings.
  "R13", "U13", "S10", "C06", "G20", "UC6",
]);

/** Pure. "P30" from "P30XX900001". Null where the number does not start with an award type, such as a contract's. */
const typeOf = (number: string): string | null => /^([A-Z][A-Z0-9]\d)(?=[A-Z]{2}\d)/.exec(number.trim().toUpperCase())?.[1] ?? null;

/** Pure. The award types an award's numbers name: ["R01"] from "R01DK133645", and both from a family that holds two. Empty where no number starts with one. */
export function awardTypesOf(number: string | null | undefined): string[] {
  const types = (number ?? "").split("/").map((n) => typeOf(n)).filter((t): t is string => t != null);
  return Array.from(new Set(types));
}

/** Pure. True when an activity code names a shared program: a center, a training program, a meeting or a shared instrument. The one list, used for a person's awards and for the notices raised with them. */
export function isSharedType(code: string | null | undefined): boolean {
  return SHARED_PROGRAM_TYPES.has((code ?? "").trim().toUpperCase());
}

/** Pure. True when every number an award holds ("UG3DK142187 / UH3DK142187") is of a shared type. An award with no number is not. */
export function isSharedProgram(number: string | null | undefined): boolean {
  const types = (number ?? "").split("/").map((n) => n.trim()).filter(Boolean).map(typeOf);
  return types.length > 0 && types.every((t) => t != null && SHARED_PROGRAM_TYPES.has(t));
}

/**
 * Pure. Whether one award on a person's record is a shared program. The
 * award's type decides (`isSharedProgram`), unless the person has said how
 * it should be counted on their own record page: `counted` is then their
 * answer, kept on the row. Everything that sorts a person's awards asks
 * here, so the two never disagree.
 */
export function sharedAward(award: { number?: string | null; counted?: "own" | "shared" | null }): boolean {
  return award.counted ? award.counted === "shared" : isSharedProgram(award.number);
}

