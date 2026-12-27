/**
 * Who may decide who gets into Prospera, and the database behind the
 * administrators' screen.
 *
 * A beta administrator is someone whose sign-in address is listed in
 * `BETA_ADMIN_EMAILS` and confirmed (`isBetaAdmin`). That is deliberately not
 * the gate on the other admin pages (`lib/auth/require-admin.ts`), which
 * was made for the fit inspectors. Who may let people into Prospera is
 * decided in one place, by the people who run the deployment.
 *
 * Server only.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ACCESS_COLUMNS, type AccessRow, type AccessStatus, type Patch } from "@/lib/beta/access";
import type { Actor, AuditEvent, BetaStore, Mailer } from "@/lib/beta/admin-service";
import { likePattern, PAGE_SIZE, type Counts, type WaitlistView } from "@/lib/beta/admin-view";
import { buildInvitationEmail, deliverBetaEmail } from "@/lib/beta/invitation-email";
import { isBetaAdmin } from "@/lib/beta/mode";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { createClient } from "@/lib/supabase/server";

export type BetaAdmin = { ok: true; actor: Actor; db: SupabaseClient } | { ok: false; status: 401 | 403 | 500; error: string };

/** The guard on the administrators' page, its export and every action behind it. */
export async function requireBetaAdmin(): Promise<BetaAdmin> {
  const session = createClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) return { ok: false, status: 401, error: "Sign in to continue." };
  if (!isBetaAdmin(user)) return { ok: false, status: 403, error: "Beta administrators only." };
  const db = createServiceRoleClient();
  if (!db) return { ok: false, status: 500, error: "Service role client is not configured." };
  return { ok: true, actor: { userId: user.id, email: (user.email ?? "").trim().toLowerCase() }, db };
}

export function supabaseBetaStore(db: SupabaseClient): BetaStore {
  return {
    async getRows(ids) {
      if (ids.length === 0) return [];
      const { data, error } = await db.from("beta_access").select(ACCESS_COLUMNS).in("id", ids);
      return error ? null : ((data ?? []) as unknown as AccessRow[]);
    },
    async getByEmail(normalizedEmail) {
      const { data, error } = await db.from("beta_access").select(ACCESS_COLUMNS).eq("normalized_email", normalizedEmail).maybeSingle();
      return error ? "error" : ((data as unknown as AccessRow | null) ?? null);
    },
    async add(email, normalizedEmail) {
      const { data, error } = await db.from("beta_access").insert({ email, normalized_email: normalizedEmail, status: "pending", source: "manual" }).select(ACCESS_COLUMNS).maybeSingle();
      if (!error && data) return data as unknown as AccessRow;
      // Someone joined the waitlist with this address in the same moment: use their row.
      const again = await db.from("beta_access").select(ACCESS_COLUMNS).eq("normalized_email", normalizedEmail).maybeSingle();
      return again.error ? null : ((again.data as unknown as AccessRow | null) ?? null);
    },
    async update(id, patch: Patch, guard: { from: AccessStatus[]; sendCount?: number }) {
      let query = db.from("beta_access").update(patch).eq("id", id).in("status", guard.from);
      if (guard.sendCount !== undefined) query = query.eq("invite_send_count", guard.sendCount);
      const { data, error } = await query.select(ACCESS_COLUMNS).maybeSingle();
      return error ? null : ((data as unknown as AccessRow | null) ?? null);
    },
    async record(event: AuditEvent) {
      // The audit log never stops the thing it describes. A failure to write it is reported to the server log, without the address.
      const { error } = await db.from("beta_access_events").insert({ access_id: event.accessId, action: event.action, actor_id: event.actor?.userId ?? null, actor_email: event.actor?.email ?? null, detail: event.detail ?? {} });
      if (error) console.error(`[beta] audit log write failed for "${event.action}": ${error.message}`);
    },
  };
}

/** The invitation, through Prospera's mail provider on production and not sent anywhere else. */
export const invitationMailer: Mailer = (row, idempotencyKey) => deliverBetaEmail({ to: row.email, email: buildInvitationEmail(), idempotencyKey });

const head = (db: SupabaseClient) => db.from("beta_access").select("id", { count: "exact", head: true });

export async function loadCounts(db: SupabaseClient): Promise<Counts | null> {
  const [total, pending, approved, sent, accepted] = await Promise.all([
    head(db),
    head(db).eq("status", "pending"),
    head(db).in("status", ["approved", "invited", "accepted"]),
    head(db).not("invited_at", "is", null),
    head(db).not("invited_at", "is", null).eq("status", "accepted"),
  ]);
  if ([total, pending, approved, sent, accepted].some((r) => r.error)) return null;
  return { total: total.count ?? 0, pending: pending.count ?? 0, approved: approved.count ?? 0, invitationsSent: sent.count ?? 0, invitationsAccepted: accepted.count ?? 0 };
}

function filtered(db: SupabaseClient, view: WaitlistView, columns: string, count?: "exact") {
  let query = db.from("beta_access").select(columns, count ? { count } : undefined);
  if (view.status !== "all") query = query.eq("status", view.status);
  if (view.q) query = query.ilike("normalized_email", likePattern(view.q));
  return query.order("created_at", { ascending: view.sort === "oldest" }).order("id", { ascending: true });
}

export async function loadPage(db: SupabaseClient, view: WaitlistView): Promise<{ rows: AccessRow[]; total: number } | null> {
  const from = (view.page - 1) * PAGE_SIZE;
  const { data, count, error } = await filtered(db, view, ACCESS_COLUMNS, "exact").range(from, from + PAGE_SIZE - 1);
  return error ? null : { rows: (data ?? []) as unknown as AccessRow[], total: count ?? 0 };
}

/** The most rows one export holds. */
export const EXPORT_MAX = 20_000;

/** Every row the current search and status show, for the export, read a thousand at a time. */
export async function loadAllForExport(db: SupabaseClient, view: WaitlistView): Promise<AccessRow[] | null> {
  const out: AccessRow[] = [];
  for (let from = 0; from < EXPORT_MAX; from += 1000) {
    const { data, error } = await filtered(db, view, ACCESS_COLUMNS).range(from, from + 999);
    if (error) return null;
    const rows = (data ?? []) as unknown as AccessRow[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export type HistoryLine = { id: number; action: string; actorEmail: string | null; detail: Record<string, unknown>; at: string };

export async function loadHistory(db: SupabaseClient, accessId: string): Promise<HistoryLine[] | null> {
  const { data, error } = await db.from("beta_access_events").select("id, action, actor_email, detail, created_at").eq("access_id", accessId).order("created_at", { ascending: false }).limit(100);
  if (error) return null;
  return ((data ?? []) as Array<{ id: number; action: string; actor_email: string | null; detail: Record<string, unknown> | null; created_at: string }>).map((e) => ({
    id: e.id,
    action: e.action,
    actorEmail: e.actor_email,
    detail: e.detail ?? {},
    at: e.created_at,
  }));
}

/** Whether the database's side of the gate is on. Null when it could not be read (the migration is not applied). */
export async function loadDatabaseGate(db: SupabaseClient): Promise<boolean | null> {
  const { data, error } = await db.from("beta_settings").select("invite_only").maybeSingle();
  if (error || !data) return null;
  return Boolean((data as { invite_only: boolean }).invite_only);
}
