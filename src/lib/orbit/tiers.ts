/**
 * What a tier is called and drawn as in Orbit (spec §1, decision 4). Pure.
 *
 * Orbit renames the tiers on screen and changes nothing stored: the engine
 * still writes Strong, Moderate, Exploratory and Poor, and the classic
 * screens still say so. A tier is never only a color. Each has a word and a
 * shape, and nothing here is a score: Orbit shows no number for a fit.
 */
import type { StoredTier } from "@/lib/orbit/state";

export type OrbitTier = "close_fit" | "worth_checking" | "possible_lead" | "ruled_out" | "not_assessed";

/** The shape drawn beside the word. Ruled out and not assessed have none: they are words in a quiet color. */
export type TierShape = "circle" | "diamond" | "ring" | null;

/** The color name, from Orbit's tokens (`orbit-mint`, `orbit-amber`…). */
export type TierColor = "mint" | "amber" | "violet" | "muted";

export const TIER_LOOK: Record<OrbitTier, { word: string; shape: TierShape; color: TierColor }> = {
  close_fit: { word: "Close fit", shape: "circle", color: "mint" },
  worth_checking: { word: "Worth checking", shape: "diamond", color: "amber" },
  possible_lead: { word: "Possible lead", shape: "ring", color: "violet" },
  ruled_out: { word: "Ruled out", shape: null, color: "muted" },
  not_assessed: { word: "Not assessed yet", shape: null, color: "muted" },
};

/**
 * What each word means, said when a person asks (hover, focus or tap on the
 * word). One or two plain sentences: what the assessment found, and what a
 * strategist would usually do next. Nothing here is a score.
 */
export const TIER_MEANS: Record<OrbitTier, string> = {
  close_fit: "Their published work, awards or trials directly match what this notice asks for. Usually worth asking.",
  worth_checking: "Their record matches part of what this notice asks for, with a gap or an open question. Read the evidence before asking.",
  possible_lead: "A stretch: related expertise that could apply, with nothing direct on record. Worth a look only if they want a new direction.",
  ruled_out: "Read against this notice and found not to fit, or set aside by someone on the team. The reason is listed with the notice.",
  not_assessed: "Nobody has read this person against this notice yet. It says nothing about whether they fit.",
};

const FROM_STORED: Record<StoredTier, OrbitTier> = {
  strong: "close_fit",
  moderate: "worth_checking",
  exploratory: "possible_lead",
  poor: "ruled_out",
};

/**
 * Pure. The tier Orbit shows for a pair.
 *
 * `ruledOutByPerson` is a person's own ruling (the match was set aside):
 * it reads "Ruled out" whatever the assessment said. With no current
 * assessment the pair is "Not assessed yet", which is not a poor fit:
 * Fit-v3 assesses about ten candidates for each notice and nobody else.
 */
export function orbitTier(tier: StoredTier | null, opts: { ruledOutByPerson?: boolean } = {}): OrbitTier {
  if (opts.ruledOutByPerson) return "ruled_out";
  return tier ? FROM_STORED[tier] : "not_assessed";
}

/** Pure. The word alone. */
export const tierWord = (tier: StoredTier | null, opts: { ruledOutByPerson?: boolean } = {}): string => TIER_LOOK[orbitTier(tier, opts)].word;
