/**
 * Reads what the team set aside, and what this viewer's Briefing showed on
 * their last visit on an earlier day (Insights plan, step 4). Server only.
 *
 * On a database without the two tables the answer is `missing`, and Insights
 * works without them. Any other failure is `unread`, and the page says so.
 * Nothing here writes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { REASONS, type Reason, type Settle, type SetAside, type Subject } from "@/lib/orbit/insights/settle";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

export const ASIDE_TABLE = "orbit_insights_set_aside";
export const SEEN_TABLE = "orbit_insights_seen";
/** How a database without a table answers. */
export const MISSING_TABLE = /could not find the table|schema cache|relation .* does not exist/i;

type Row = { id: string; user_id: string; finding_key: string; subject_kind: string | null; subject_id: string | null; reason: string; note: string | null; signature: string; created_at: string; undone_at: string | null };

export async function loadSettle(db: SupabaseClient, opts: { teamId: string; userId: string; scope: string; today: string }): Promise<Settle> {
  const [asides, seen] = await Promise.all([
    fetchAllRows<Row>(async (from, to) => await db.from(ASIDE_TABLE).select("id, user_id, finding_key, subject_kind, subject_id, reason, note, signature, created_at, undone_at").eq("team_id", opts.teamId).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, to)),
    db.from(SEEN_TABLE).select("seen_on, findings").eq("team_id", opts.teamId).eq("user_id", opts.userId).eq("scope", opts.scope).lt("seen_on", opts.today).order("seen_on", { ascending: false }).limit(1),
  ]);
  const problem = asides.error ?? seen.error?.message ?? null;
  if (problem) {
    if (MISSING_TABLE.test(problem)) return { state: "missing" };
    console.warn(`[orbit:insights] set aside: ${problem}`);
    return { state: "unread" };
  }
  const rows = asides.data.filter((r) => (REASONS as readonly string[]).includes(r.reason));
  // A name is a courtesy: without it the line says "someone on the team".
  const others = Array.from(new Set(rows.filter((r) => r.user_id !== opts.userId && !r.undone_at).map((r) => r.user_id)));
  const { data: profiles } = others.length ? await db.from("profiles").select("id, full_name").in("id", others) : { data: [] };
  const names = new Map(((profiles ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name?.trim() || null]));
  const last = ((seen.data ?? []) as Array<{ seen_on: string; findings: Record<string, string> }>)[0];
  return {
    state: "ready",
    asides: rows.map((r): SetAside => ({
      id: r.id,
      key: r.finding_key,
      subject: r.subject_kind && r.subject_id ? { kind: r.subject_kind as Subject["kind"], id: r.subject_id } : null,
      reason: r.reason as Reason,
      note: r.note,
      signature: r.signature,
      by: names.get(r.user_id) ?? null,
      mine: r.user_id === opts.userId,
      day: isoToday(new Date(r.created_at)),
      at: r.created_at,
      undone: Boolean(r.undone_at),
    })),
    seen: last ? { day: last.seen_on.slice(0, 10), findings: last.findings ?? {} } : null,
  };
}
