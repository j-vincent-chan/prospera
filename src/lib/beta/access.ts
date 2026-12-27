/**
 * The private beta's list of who has asked for access and who has it: the
 * shape of a row, and what each thing an administrator can do to one changes.
 *
 * Pure. `admin-service.ts` applies these to the database, with the row's
 * status re-checked in the same write, so two administrators acting on one
 * row at once cannot both win.
 */
export const ACCESS_STATUSES = ["pending", "approved", "invited", "accepted", "rejected", "revoked"] as const;
export type AccessStatus = (typeof ACCESS_STATUSES)[number];

export type AccessSource = "waitlist" | "manual" | "existing_account";

/** A `beta_access` row, with the database's column names. */
export type AccessRow = {
  id: string;
  email: string;
  normalized_email: string;
  status: AccessStatus;
  source: AccessSource;
  created_at: string;
  last_requested_at: string;
  request_count: number;
  approved_at: string | null;
  invited_at: string | null;
  invite_expires_at: string | null;
  invite_send_count: number;
  accepted_at: string | null;
  rejected_at: string | null;
  revoked_at: string | null;
  user_id: string | null;
};

export const ACCESS_COLUMNS =
  "id, email, normalized_email, status, source, created_at, last_requested_at, request_count, approved_at, invited_at, invite_expires_at, invite_send_count, accepted_at, rejected_at, revoked_at, user_id";

/** How long an approval can wait to be used. Sending the invitation again starts it over. */
export const INVITATION_DAYS = 30;
/** The least time between two invitation emails to one address, so a double click or a retry sends one. */
export const RESEND_GAP_MS = 60_000;

const DAY = 86_400_000;
export const expiryFrom = (now: number): string => new Date(now + INVITATION_DAYS * DAY).toISOString();

/** An approval that was not used in time. The database refuses it the same way (`beta_access_check`). */
export function isExpired(row: Pick<AccessRow, "status" | "invite_expires_at">, now: number): boolean {
  return (row.status === "approved" || row.status === "invited") && Boolean(row.invite_expires_at) && new Date(row.invite_expires_at as string).getTime() < now;
}

export type ShownStatus = AccessStatus | "expired";
/** What the administrators' table shows: the stored status, or "expired" for an approval that ran out. */
export const shownStatus = (row: Pick<AccessRow, "status" | "invite_expires_at">, now: number): ShownStatus => (isExpired(row, now) ? "expired" : row.status);

export const STATUS_LABEL: Record<ShownStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  invited: "Invited",
  expired: "Invitation expired",
  accepted: "Accepted",
  rejected: "Rejected",
  revoked: "Revoked",
};

export type Patch = Partial<Omit<AccessRow, "id" | "email" | "normalized_email" | "created_at">> & { approved_by?: string | null; rejected_by?: string | null; revoked_by?: string | null };

export type Plan =
  | { kind: "skip"; reason: string }
  /** `from`: the statuses the row must still have when the change is written. */
  | { kind: "change"; patch: Patch; from: AccessStatus[]; event: string; invite: boolean };

/**
 * Approving. Someone waiting, turned down or approved before becomes
 * `approved`, with a fresh thirty days to use it, and is ready to be sent an
 * invitation. Someone whose access was taken away after they had used it gets
 * it straight back, because the row still belongs to their account, and no
 * invitation is needed.
 */
export function planApprove(row: AccessRow, actorId: string, now: number): Plan {
  const at = new Date(now).toISOString();
  if (row.status === "accepted") return { kind: "skip", reason: "already has access" };
  if (row.status === "revoked" && row.user_id) {
    return { kind: "change", from: ["revoked"], event: "restored", invite: false, patch: { status: "accepted", revoked_at: null, revoked_by: null, approved_at: at, approved_by: actorId } };
  }
  return {
    kind: "change",
    // Exactly as it was read: if someone else has moved the row on since (sent the invitation, say), this does nothing.
    from: [row.status],
    event: "approved",
    invite: true,
    patch: { status: row.status === "invited" ? "invited" : "approved", approved_at: row.approved_at ?? at, approved_by: actorId, invite_expires_at: expiryFrom(now), rejected_at: null, rejected_by: null, revoked_at: null, revoked_by: null },
  };
}

/** Turning a request down. Only a request nobody has decided can be turned down; anything later is taken away with Revoke. */
export function planReject(row: AccessRow, actorId: string, now: number): Plan {
  if (row.status === "rejected") return { kind: "skip", reason: "already rejected" };
  if (row.status !== "pending") return { kind: "skip", reason: "already decided; use Revoke to take access away" };
  return { kind: "change", from: ["pending"], event: "rejected", invite: false, patch: { status: "rejected", rejected_at: new Date(now).toISOString(), rejected_by: actorId } };
}

/**
 * Taking access away, from someone who has it or has been approved for it.
 * The row keeps its account, so the same person cannot come back in by
 * changing the address they sign in with. An administrator cannot do this to
 * their own account.
 */
export function planRevoke(row: AccessRow, actorId: string, now: number): Plan {
  if (row.status === "revoked") return { kind: "skip", reason: "already revoked" };
  if (row.status === "pending" || row.status === "rejected") return { kind: "skip", reason: "has no access to take away" };
  if (row.user_id && row.user_id === actorId) return { kind: "skip", reason: "this is your own account" };
  return { kind: "change", from: ["approved", "invited", "accepted"], event: "revoked", invite: false, patch: { status: "revoked", revoked_at: new Date(now).toISOString(), revoked_by: actorId } };
}

/** Whether an invitation may be sent to a row now, and why not when it may not. */
export function inviteBlock(row: AccessRow, now: number): string | null {
  if (row.status !== "approved" && row.status !== "invited") return row.status === "accepted" ? "already has access" : "approve the request first";
  if (row.invited_at && now - new Date(row.invited_at).getTime() < RESEND_GAP_MS) return "an invitation was sent less than a minute ago";
  return null;
}
