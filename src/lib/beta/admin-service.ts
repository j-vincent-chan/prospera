/**
 * What an administrator can do to the private beta's list, applied: approve
 * (and invite), invite an address that never asked, send an invitation again,
 * turn a request down, take access away.
 *
 * The rules are `access.ts`. This file carries them out against a `BetaStore`
 * (the database in the app, a few arrays in the tests) and a `Mailer`, and
 * writes one line to the audit log for each thing that changed.
 *
 * Every function trusts its caller to have checked that the actor is a beta
 * administrator (`requireBetaAdmin`); the server actions that call these do.
 */
import { expiryFrom, inviteBlock, planApprove, planReject, planRevoke, type AccessRow, type AccessStatus, type Patch, type Plan } from "@/lib/beta/access";
import { parseEmailList } from "@/lib/beta/email";

export type Actor = { userId: string; email: string };

export type AuditEvent = { accessId: string | null; action: string; actor: Actor | null; detail?: Record<string, unknown> };

export type BetaStore = {
  getRows(ids: string[]): Promise<AccessRow[] | null>;
  /** The row for an address, null when there is none, "error" when it could not be read. */
  getByEmail(normalizedEmail: string): Promise<AccessRow | null | "error">;
  /** Adds an address an administrator typed. Null when it could not be added. */
  add(email: string, normalizedEmail: string): Promise<AccessRow | null>;
  /**
   * Changes a row, but only if it still has one of `from` and, when given,
   * still has `sendCount` invitations sent. Null when it had moved on (or the
   * write failed), and then nothing was changed.
   */
  update(id: string, patch: Patch, guard: { from: AccessStatus[]; sendCount?: number }): Promise<AccessRow | null>;
  record(event: AuditEvent): Promise<void>;
};

/** Sends the invitation. `delivered` is false where mail is not really sent (anywhere but production). */
export type Mailer = (row: AccessRow, idempotencyKey: string) => Promise<{ ok: true; delivered: boolean } | { ok: false; error: string }>;

export type Summary = {
  /** Rows changed. */
  changed: number;
  /** Invitations sent (or, outside production, built and not sent). */
  invited: number;
  /** False when mail is not really being delivered here. Null when no invitation was attempted. */
  delivered: boolean | null;
  /** Addresses nothing was done to, and why. */
  skipped: Array<{ email: string; reason: string }>;
  /** Things that half-worked: approved, but the email failed. */
  warnings: string[];
};

/** The most addresses one "Invite people" can take, so one request cannot send an unbounded number of emails. */
export const INVITE_MAX = 200;

const empty = (): Summary => ({ changed: 0, invited: 0, delivered: null, skipped: [], warnings: [] });

async function apply(store: BetaStore, row: AccessRow, plan: Plan, actor: Actor, out: Summary): Promise<AccessRow | null> {
  if (plan.kind === "skip") {
    out.skipped.push({ email: row.email, reason: plan.reason });
    return null;
  }
  const next = await store.update(row.id, plan.patch, { from: plan.from });
  if (!next) {
    out.skipped.push({ email: row.email, reason: "changed by someone else just now; reload and try again" });
    return null;
  }
  out.changed += 1;
  await store.record({ accessId: row.id, action: plan.event, actor, detail: { from: row.status } });
  return next;
}

/**
 * Sends one invitation. The row is marked as sent first, in a write that only
 * succeeds if nobody else has sent one since it was read, so two clicks, two
 * administrators or a retried request send one email between them. If the
 * mail then fails, the mark is taken back and the row stays approved.
 */
async function invite(store: BetaStore, mailer: Mailer, row: AccessRow, actor: Actor, now: number, out: Summary): Promise<void> {
  const block = inviteBlock(row, now);
  if (block) {
    out.skipped.push({ email: row.email, reason: block });
    return;
  }
  const count = row.invite_send_count;
  const claimed = await store.update(
    row.id,
    { status: "invited", invited_at: new Date(now).toISOString(), invite_send_count: count + 1, invite_expires_at: expiryFrom(now) },
    { from: ["approved", "invited"], sendCount: count },
  );
  if (!claimed) {
    out.skipped.push({ email: row.email, reason: "an invitation is already being sent" });
    return;
  }
  // The key names this row's Nth invitation. Taking the mark back below means a second try is the Nth again, with the
  // same key, so if the first try did reach the provider after all, the provider sends one email, not two.
  const sent = await mailer(claimed, `prospera-beta-invitation/${row.id}/${count + 1}`).catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : "The email could not be sent." }));
  if (!sent.ok) {
    await store.update(row.id, { status: row.status, invited_at: row.invited_at, invite_send_count: count, invite_expires_at: claimed.invite_expires_at }, { from: ["invited"], sendCount: count + 1 });
    await store.record({ accessId: row.id, action: "invitation_failed", actor, detail: { error: sent.error.slice(0, 300) } });
    out.warnings.push(`${row.email}: approved, but the invitation email could not be sent. Use Resend to try again.`);
    return;
  }
  out.invited += 1;
  out.delivered = out.delivered === false ? false : sent.delivered;
  await store.record({ accessId: row.id, action: count === 0 ? "invited" : "invitation_resent", actor, detail: { delivered: sent.delivered, number: count + 1 } });
}

async function approveRow(store: BetaStore, mailer: Mailer, row: AccessRow, actor: Actor, sendEmail: boolean, now: number, out: Summary): Promise<void> {
  const plan = planApprove(row, actor.userId, now);
  const next = await apply(store, row, plan, actor, out);
  if (next && plan.kind === "change" && plan.invite && sendEmail) await invite(store, mailer, next, actor, now, out);
}

/** Approve the rows, and send each an invitation unless `sendEmail` is off. */
export async function approve(store: BetaStore, mailer: Mailer, actor: Actor, ids: string[], opts: { sendEmail: boolean }, now: number): Promise<Summary | null> {
  const rows = await store.getRows(ids);
  if (!rows) return null;
  const out = empty();
  for (const row of rows) await approveRow(store, mailer, row, actor, opts.sendEmail, now, out);
  return out;
}

/**
 * Invite addresses that did not join the waitlist: each is added (or found,
 * if it is already on the list), approved, and sent an invitation unless
 * `sendEmail` is off.
 */
export async function inviteEmails(store: BetaStore, mailer: Mailer, actor: Actor, raw: string, opts: { sendEmail: boolean }, now: number): Promise<Summary> {
  const out = empty();
  const { emails, invalid } = parseEmailList(raw);
  if (emails.length > INVITE_MAX) {
    out.warnings.push(`That is ${emails.length} addresses. Invite ${INVITE_MAX} or fewer at a time.`);
    return out;
  }
  for (const bad of invalid) out.skipped.push({ email: bad, reason: "not an email address" });
  for (const { email, normalized } of emails) {
    let row = await store.getByEmail(normalized);
    if (row === "error") {
      out.warnings.push(`${email}: could not be looked up. Try again.`);
      continue;
    }
    if (!row) {
      row = await store.add(email, normalized);
      if (!row) {
        out.warnings.push(`${email}: could not be added. Try again.`);
        continue;
      }
      await store.record({ accessId: row.id, action: "added_by_administrator", actor });
    }
    await approveRow(store, mailer, row, actor, opts.sendEmail, now, out);
  }
  return out;
}

/** Send the invitation again to rows that are approved and have not signed in. It also renews an approval that ran out. */
export async function resend(store: BetaStore, mailer: Mailer, actor: Actor, ids: string[], now: number): Promise<Summary | null> {
  const rows = await store.getRows(ids);
  if (!rows) return null;
  const out = empty();
  for (const row of rows) await invite(store, mailer, row, actor, now, out);
  return out;
}

export async function reject(store: BetaStore, actor: Actor, ids: string[], now: number): Promise<Summary | null> {
  const rows = await store.getRows(ids);
  if (!rows) return null;
  const out = empty();
  for (const row of rows) await apply(store, row, planReject(row, actor.userId, now), actor, out);
  return out;
}

export async function revoke(store: BetaStore, actor: Actor, ids: string[], now: number): Promise<Summary | null> {
  const rows = await store.getRows(ids);
  if (!rows) return null;
  const out = empty();
  for (const row of rows) await apply(store, row, planRevoke(row, actor.userId, now), actor, out);
  return out;
}
