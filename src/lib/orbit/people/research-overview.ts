/**
 * The Research overview at the top of a person's Research section: two or
 * three sentences on what the work as a whole is about, the questions that
 * drive it and how its themes connect (owner's request, 2026-12-31). Pure:
 * no database, no network, no model. This file is what the page needs; how
 * an overview is asked for and checked is in `theme-writeup-request.ts`.
 *
 * Where the words come from. The record holds no such paragraph, so it is
 * written by a model in the same browser chat that writes a person's theme
 * write-ups (`theme-writeups.ts`), from the same theme names, subjects,
 * titles and abstracts, and under the same rules: about the work and never
 * about a person, no word of praise, no question. The page says a model
 * wrote it.
 *
 * It is shown only while the named themes it was written from are still
 * exactly the person's named themes (`shownOverview`). When Atlas renames,
 * adds or drops a theme, the stale paragraph goes with no extra work, and
 * the page falls back to what the record itself holds.
 */
import { writeupKey } from "@/lib/orbit/people/theme-writeups";

export const OVERVIEW = { least: 2, most: 3, words: 90, sentenceWords: 45 } as const;

/** One person's overview as stored. `themes` are the keys (`writeupKey`) of the named themes it was written from. */
export type StoredOverview = { text: string; themes: string[]; model: string; at: string };
/** What the page shows of it. */
export type ShownOverview = { text: string; /** "Claude Opus 5.6". */ model: string; /** The day it was written, as an ISO date. Empty where that was not kept. */ on: string };

const clean = (s: string): string => s.replace(/\s+/g, " ").trim();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Pure. A paragraph as its sentences. A full stop inside a name ("P. aeruginosa") does not end one. */
export function sentencesOf(text: string): string[] {
  return clean(text)
    .split(/(?<=[.?!])\s+(?=[A-Z“"(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Pure. What of a stored overview can still be shown: all of it while the
 * person's named themes are the ones it was written from, and nothing
 * otherwise, or where it does not read as an overview at all.
 */
export function shownOverview(stored: unknown, namedThemes: readonly string[]): ShownOverview | null {
  if (!isRecord(stored)) return null;
  const text = typeof stored.text === "string" ? clean(stored.text) : "";
  if (!text || text.split(" ").length > OVERVIEW.words + 20) return null;
  const from = new Set(Array.isArray(stored.themes) ? stored.themes.map((t) => writeupKey(String(t))) : []);
  const now = new Set(namedThemes.map(writeupKey));
  if (!from.size || from.size !== now.size || Array.from(now).some((t) => !from.has(t))) return null;
  const model = typeof stored.model === "string" && clean(stored.model) ? clean(stored.model) : "a model";
  const on = typeof stored.at === "string" && /^\d{4}-\d{2}-\d{2}/.test(stored.at) ? stored.at.slice(0, 10) : "";
  return { text, model, on };
}
