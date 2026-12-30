/**
 * The investigator's Today: its three groups and the sentence under the
 * headline. Apart from `today.ts` because the screen recounts in the
 * browser, which should not have to load the rules with it. Pure.
 */
import { countOf } from "@/lib/orbit/dates";
import { numberWord } from "@/lib/orbit/today-words";

export type MeGroup = "waiting" | "back" | "found" | "answered";
export const ME_GROUPS: readonly MeGroup[] = ["waiting", "back", "found", "answered"];
export const ME_GROUP_WORD: Record<MeGroup, string> = { waiting: "Waiting on you", back: "Back again", found: "Found for you", answered: "Answered" };

/** Pure. Who is waiting, and what was found. The screen recounts as rows are answered. */
export function meLead(counts: Record<MeGroup, number>, office: string): string {
  const parts: string[] = [];
  if (!counts.waiting) parts.push("No one is waiting for an answer from you.");
  else parts.push(counts.waiting === 1 ? "Someone is waiting for your answer." : `${numberWord(counts.waiting)} opportunities sent to you wait for an answer.`);
  if (counts.back) parts.push(counts.back === 1 ? "One you put off is back, on the day you chose." : `${numberWord(counts.back)} you put off are back, on the days you chose.`);
  if (counts.found) parts.push(`Prospera found ${countOf(counts.found, "opportunity", "opportunities")} close to your work. ${office} is told only if you say you are interested.`);
  return parts.join(" ");
}
