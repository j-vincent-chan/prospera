/**
 * Reads a person's theme write-ups (`theme-writeups.ts`) and their Research
 * overview (`research-overview.ts`). Server only, and
 * read only. Tolerant: on a database without the table, or when the read
 * fails, there are simply none, and each chapter shows what the record holds.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { writeupKey } from "@/lib/orbit/people/theme-writeups";

const TABLE = "theme_writeups";
/** More themes than anyone has. */
const MOST = 40;

/** By theme key. Each value is as stored, to be checked where it is shown (`shownWriteup`). */
export async function readThemeWriteups(db: SupabaseClient, investigatorId: string): Promise<Record<string, unknown>> {
  try {
    const { data, error } = await db.from(TABLE).select("theme, model, at, text").eq("investigator_id", investigatorId).limit(MOST);
    if (error || !data) return {};
    const out: Record<string, unknown> = {};
    for (const row of data as Array<{ theme: string; model: string; at: string; text: unknown }>) {
      if (typeof row.text !== "object" || row.text === null) continue;
      out[writeupKey(row.theme)] = { ...(row.text as Record<string, unknown>), model: row.model, at: row.at };
    }
    return out;
  } catch {
    return {};
  }
}

const OVERVIEWS = "research_overviews";

/** The Research overview written for a person (`research-overview.ts`), as stored, to be checked where it is shown (`shownOverview`). Null where there is none, on a database without the table, or when the read fails. */
export async function readResearchOverview(db: SupabaseClient, investigatorId: string): Promise<unknown> {
  try {
    const { data, error } = await db.from(OVERVIEWS).select("model, at, text").eq("investigator_id", investigatorId).limit(1);
    const row = (data as Array<{ model: string; at: string; text: unknown }> | null)?.[0];
    if (error || !row || typeof row.text !== "object" || row.text === null) return null;
    return { ...(row.text as Record<string, unknown>), model: row.model, at: row.at };
  } catch {
    return null;
  }
}
