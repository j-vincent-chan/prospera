/**
 * Keeps every stored notice's scope in step with its title.
 *
 * Runs at the end of each catalog sync, and from `npm run scope`. It reads
 * each notice's title and stored scope, asks `decideAnnouncementScope`, and
 * writes only the rows whose answer changed: a newly listed parent
 * announcement becomes a parent the night it arrives, and a notice whose
 * title lost its designation goes back to being matched. A text assessment
 * or a person's decision is never overwritten here.
 *
 * The sync itself does not write the scope columns, so an assessment
 * imported while a sync is running cannot be lost to it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { decideAnnouncementScope, SCOPE_COLUMNS, type AnnouncementScope, type StoredScope } from "@/lib/funding-opportunities/announcement-scope";

type Row = StoredScope & { id: string; title: string | null; opportunity_number: string | null };

export type ScopeChange = { id: string; number: string | null; title: string | null; from: AnnouncementScope | null; to: AnnouncementScope | null };

export type ScopeReconcileResult = {
  /** False when the database does not have the scope columns yet. */
  migrated: boolean;
  checked: number;
  changes: ScopeChange[];
  written: number;
  errors: string[];
};

const PAGE = 1000;

export async function reconcileAnnouncementScopes(supabase: SupabaseClient, opts: { apply: boolean; now?: string }): Promise<ScopeReconcileResult> {
  const now = opts.now ?? new Date().toISOString();
  const out: ScopeReconcileResult = { migrated: true, checked: 0, changes: [], written: 0, errors: [] };
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("funding_opportunities").select(`id, title, opportunity_number, ${SCOPE_COLUMNS}`).order("id").range(from, from + PAGE - 1);
    if (error) {
      if (/announcement_scope/.test(error.message) && /does not exist/i.test(error.message)) return { ...out, migrated: false };
      out.errors.push(error.message);
      return out;
    }
    const rows = (data ?? []) as unknown as Row[];
    for (const row of rows) {
      out.checked += 1;
      const { id, title, opportunity_number, ...stored } = row;
      const next = decideAnnouncementScope({ title }, stored, now);
      if (next === stored) continue;
      out.changes.push({ id, number: opportunity_number, title, from: stored.announcement_scope, to: next.announcement_scope });
      if (!opts.apply) continue;
      const { error: writeError } = await supabase.from("funding_opportunities").update(next).eq("id", id);
      if (writeError) out.errors.push(`${opportunity_number ?? id}: ${writeError.message}`);
      else out.written += 1;
    }
    if (rows.length < PAGE) break;
  }
  return out;
}
