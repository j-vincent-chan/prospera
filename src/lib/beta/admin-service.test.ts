import { describe, expect, it } from "vitest";
import { INVITATION_DAYS, inviteBlock, isExpired, planApprove, planReject, planRevoke, shownStatus, type AccessRow, type AccessStatus } from "@/lib/beta/access";
import { approve, inviteEmails, reject, resend, revoke, type Actor, type AuditEvent, type BetaStore, type Mailer } from "@/lib/beta/admin-service";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const ADMIN: Actor = { userId: "admin-user", email: "admin@ucsf.edu" };

function row(email: string, status: AccessStatus, over: Partial<AccessRow> = {}): AccessRow {
  return {
    id: `id-${email}`,
    email,
    normalized_email: email.toLowerCase(),
    status,
    source: "waitlist",
    created_at: iso(NOW - 3 * DAY),
    last_requested_at: iso(NOW - 3 * DAY),
    request_count: 1,
    approved_at: null,
    invited_at: null,
    invite_expires_at: null,
    invite_send_count: 0,
    accepted_at: null,
    rejected_at: null,
    revoked_at: null,
    user_id: null,
    ...over,
  };
}

/** The database, as a few arrays. `update` honours the same guard the real one does. */
function world(rows: AccessRow[], opts: { mailFails?: boolean; mailThrows?: boolean; delivered?: boolean; unreadable?: boolean } = {}) {
  const keys: string[] = [];
  const table = new Map(rows.map((r) => [r.id, { ...r }]));
  const events: AuditEvent[] = [];
  const mail: Array<{ to: string; key: string }> = [];
  const store: BetaStore = {
    getRows: async (ids) => (opts.unreadable ? null : ids.flatMap((id) => (table.has(id) ? [{ ...table.get(id)! }] : []))),
    getByEmail: async (normalized) => {
      const found = Array.from(table.values()).find((r) => r.normalized_email === normalized);
      return found ? { ...found } : null;
    },
    add: async (email, normalized) => {
      const added = row(email, "pending", { id: `id-${normalized}`, normalized_email: normalized, source: "manual", created_at: iso(NOW), last_requested_at: iso(NOW) });
      table.set(added.id, added);
      return { ...added };
    },
    update: async (id, patch, guard) => {
      const current = table.get(id);
      if (!current || !guard.from.includes(current.status)) return null;
      if (guard.sendCount !== undefined && current.invite_send_count !== guard.sendCount) return null;
      const next = { ...current, ...patch } as AccessRow;
      table.set(id, next);
      return { ...next };
    },
    record: async (event) => void events.push(event),
  };
  const mailer: Mailer = async (to, key) => {
    keys.push(key);
    if (opts.mailThrows) throw new Error("fetch failed");
    if (opts.mailFails) return { ok: false, error: "provider said no" };
    mail.push({ to: to.email, key });
    return { ok: true, delivered: opts.delivered ?? true };
  };
  const get = (email: string) => table.get(`id-${email.toLowerCase()}`)!;
  const actions = () => events.map((e) => e.action);
  return { table, events, mail, keys, opts, store, mailer, get, actions };
}

describe("approving a request", () => {
  it("approves it, sends one invitation, and writes both to the audit log with who did it", async () => {
    const w = world([row("ada@ucsf.edu", "pending")]);
    const out = await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 1, invited: 1, delivered: true, skipped: [], warnings: [] });
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "invited", approved_by: "admin-user", approved_at: iso(NOW), invited_at: iso(NOW), invite_send_count: 1, invite_expires_at: iso(NOW + INVITATION_DAYS * DAY) });
    expect(w.mail).toEqual([{ to: "ada@ucsf.edu", key: "prospera-beta-invitation/id-ada@ucsf.edu/1" }]);
    expect(w.actions()).toEqual(["approved", "invited"]);
    expect(w.events.every((e) => e.actor?.userId === "admin-user")).toBe(true);
  });

  it("can approve without sending anything", async () => {
    const w = world([row("ada@ucsf.edu", "pending")]);
    const out = await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: false }, NOW);
    expect(out).toMatchObject({ changed: 1, invited: 0, delivered: null });
    expect(w.get("ada@ucsf.edu").status).toBe("approved");
    expect(w.mail).toEqual([]);
  });

  it("does several at once and says which it left alone", async () => {
    const w = world([row("a@ucsf.edu", "pending"), row("b@ucsf.edu", "rejected"), row("c@ucsf.edu", "accepted", { user_id: "user-c" })]);
    const out = await approve(w.store, w.mailer, ADMIN, ["id-a@ucsf.edu", "id-b@ucsf.edu", "id-c@ucsf.edu"], { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 2, invited: 2, skipped: [{ email: "c@ucsf.edu", reason: "already has access" }] });
    expect(w.mail.map((m) => m.to)).toEqual(["a@ucsf.edu", "b@ucsf.edu"]);
    expect(w.get("b@ucsf.edu")).toMatchObject({ status: "invited", rejected_at: null });
  });

  it("where mail is not really sent, says so rather than claiming it went", async () => {
    const w = world([row("ada@ucsf.edu", "pending")], { delivered: false });
    expect(await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW)).toMatchObject({ invited: 1, delivered: false });
    expect(w.events.at(-1)).toMatchObject({ action: "invited", detail: { delivered: false } });
  });

  it("keeps the approval when the email fails, takes back the 'sent' mark, and warns", async () => {
    const w = world([row("ada@ucsf.edu", "pending")], { mailFails: true });
    const out = await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 1, invited: 0 });
    expect(out?.warnings[0]).toContain("could not be sent");
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "approved", invited_at: null, invite_send_count: 0 });
    expect(w.actions()).toEqual(["approved", "invitation_failed"]);
  });

  it("treats a mail provider that cannot be reached the same way, and a second try is the same invitation, not a new one", async () => {
    const w = world([row("ada@ucsf.edu", "pending")], { mailThrows: true });
    const out = await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW);
    expect(out?.warnings[0]).toContain("could not be sent");
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "approved", invited_at: null, invite_send_count: 0 });
    expect(w.actions()).toEqual(["approved", "invitation_failed"]);
    // The provider comes back. The retry carries the same key, so if the first try did get through, one email arrives.
    w.opts.mailThrows = false;
    expect((await resend(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], NOW + 5_000))?.invited).toBe(1);
    expect(w.keys).toEqual(["prospera-beta-invitation/id-ada@ucsf.edu/1", "prospera-beta-invitation/id-ada@ucsf.edu/1"]);
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "invited", invite_send_count: 1 });
  });

  it("does not turn 'invited' back into 'approved' when a second administrator approves from an older view", async () => {
    const w = world([row("ada@ucsf.edu", "pending")]);
    const olderView: BetaStore = { ...w.store, getRows: async () => [row("ada@ucsf.edu", "approved", { approved_at: iso(NOW) })] };
    // The first administrator approves and the invitation goes out.
    await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW);
    expect(w.get("ada@ucsf.edu").status).toBe("invited");
    // The second, whose screen still shows "approved", clicks approve.
    const out = await approve(olderView, w.mailer, { userId: "admin-2", email: "second@ucsf.edu" }, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW + 2_000);
    expect(out).toMatchObject({ changed: 0, invited: 0 });
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "invited", invite_send_count: 1, approved_by: "admin-user" });
    expect(w.mail.length).toBe(1);
  });

  it("gives access straight back to someone it was taken from, with no new invitation", async () => {
    const w = world([row("ada@ucsf.edu", "revoked", { user_id: "user-ada", revoked_at: iso(NOW - DAY), accepted_at: iso(NOW - 9 * DAY) })]);
    const out = await approve(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 1, invited: 0 });
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "accepted", revoked_at: null, user_id: "user-ada" });
    expect(w.mail).toEqual([]);
    expect(w.actions()).toEqual(["restored"]);
  });

  it("leaves a row another administrator changed in the meantime, instead of overwriting it", async () => {
    const w = world([row("ada@ucsf.edu", "pending")]);
    const stale: BetaStore = { ...w.store, getRows: async () => [row("ada@ucsf.edu", "pending")] };
    w.table.set("id-ada@ucsf.edu", row("ada@ucsf.edu", "accepted", { user_id: "user-ada" }));
    const out = await approve(stale, w.mailer, ADMIN, ["id-ada@ucsf.edu"], { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 0, invited: 0 });
    expect(out?.skipped[0].reason).toContain("changed by someone else");
    expect(w.get("ada@ucsf.edu").status).toBe("accepted");
    expect(w.mail).toEqual([]);
  });

  it("reports a list it could not read as a failure, not as nothing to do", async () => {
    const w = world([], { unreadable: true });
    expect(await approve(w.store, w.mailer, ADMIN, ["x"], { sendEmail: true }, NOW)).toBeNull();
    expect(await resend(w.store, w.mailer, ADMIN, ["x"], NOW)).toBeNull();
    expect(await reject(w.store, ADMIN, ["x"], NOW)).toBeNull();
    expect(await revoke(w.store, ADMIN, ["x"], NOW)).toBeNull();
  });
});

describe("inviting an address that never joined the waitlist", () => {
  it("adds it, approves it and invites it", async () => {
    const w = world([]);
    const out = await inviteEmails(w.store, w.mailer, ADMIN, "New.Person@Example.org", { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 1, invited: 1, delivered: true });
    expect(w.get("new.person@example.org")).toMatchObject({ email: "New.Person@Example.org", status: "invited", source: "manual" });
    expect(w.actions()).toEqual(["added_by_administrator", "approved", "invited"]);
  });

  it("uses the row already there for an address on the list, and sets nonsense aside", async () => {
    const w = world([row("ada@ucsf.edu", "pending"), row("has@ucsf.edu", "accepted", { user_id: "u" })]);
    const out = await inviteEmails(w.store, w.mailer, ADMIN, "ADA@ucsf.edu, has@ucsf.edu, nonsense\nnew@lab.org", { sendEmail: true }, NOW);
    expect(out.changed).toBe(2);
    expect(out.invited).toBe(2);
    expect(out.skipped).toEqual([
      { email: "nonsense", reason: "not an email address" },
      { email: "has@ucsf.edu", reason: "already has access" },
    ]);
    expect(w.table.size).toBe(3);
    expect(w.get("ada@ucsf.edu").source).toBe("waitlist");
  });

  it("can give access without an email, for someone told in person", async () => {
    const w = world([]);
    const out = await inviteEmails(w.store, w.mailer, ADMIN, "quiet@lab.org", { sendEmail: false }, NOW);
    expect(out).toMatchObject({ changed: 1, invited: 0, delivered: null });
    expect(w.get("quiet@lab.org").status).toBe("approved");
    expect(w.mail).toEqual([]);
  });
});

describe("sending an invitation again", () => {
  it("sends it, counts it, and starts the thirty days over", async () => {
    const w = world([row("ada@ucsf.edu", "invited", { invited_at: iso(NOW - 40 * DAY), invite_expires_at: iso(NOW - 10 * DAY), invite_send_count: 1, approved_at: iso(NOW - 40 * DAY) })]);
    expect(isExpired(w.get("ada@ucsf.edu"), NOW)).toBe(true);
    const out = await resend(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], NOW);
    expect(out).toMatchObject({ invited: 1, skipped: [] });
    expect(w.get("ada@ucsf.edu")).toMatchObject({ status: "invited", invite_send_count: 2, invite_expires_at: iso(NOW + INVITATION_DAYS * DAY) });
    expect(w.mail).toEqual([{ to: "ada@ucsf.edu", key: "prospera-beta-invitation/id-ada@ucsf.edu/2" }]);
    expect(w.actions()).toEqual(["invitation_resent"]);
  });

  it("sends one email for a double click", async () => {
    const w = world([row("ada@ucsf.edu", "approved", { approved_at: iso(NOW) })]);
    const first = await resend(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], NOW);
    const second = await resend(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], NOW + 500);
    expect(first?.invited).toBe(1);
    expect(second).toMatchObject({ invited: 0, skipped: [{ email: "ada@ucsf.edu", reason: "an invitation was sent less than a minute ago" }] });
    expect(w.mail.length).toBe(1);
  });

  it("sends one email when two requests read the row at the same moment", async () => {
    const w = world([row("ada@ucsf.edu", "approved", { approved_at: iso(NOW) })]);
    const [a, b] = await Promise.all([resend(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], NOW), resend(w.store, w.mailer, ADMIN, ["id-ada@ucsf.edu"], NOW)]);
    expect((a?.invited ?? 0) + (b?.invited ?? 0)).toBe(1);
    expect(w.mail.length).toBe(1);
    expect(w.get("ada@ucsf.edu").invite_send_count).toBe(1);
  });

  it("does not invite someone who was not approved, or who is already in", async () => {
    const w = world([row("p@ucsf.edu", "pending"), row("r@ucsf.edu", "revoked"), row("in@ucsf.edu", "accepted", { user_id: "u" })]);
    const out = await resend(w.store, w.mailer, ADMIN, ["id-p@ucsf.edu", "id-r@ucsf.edu", "id-in@ucsf.edu"], NOW);
    expect(out?.invited).toBe(0);
    expect(out?.skipped.map((s) => s.reason)).toEqual(["approve the request first", "approve the request first", "already has access"]);
    expect(w.mail).toEqual([]);
  });
});

describe("turning down and taking away", () => {
  it("turns down a request nobody has decided, and only that", async () => {
    const w = world([row("p@ucsf.edu", "pending"), row("i@ucsf.edu", "invited"), row("in@ucsf.edu", "accepted", { user_id: "u" })]);
    const out = await reject(w.store, ADMIN, ["id-p@ucsf.edu", "id-i@ucsf.edu", "id-in@ucsf.edu"], NOW);
    expect(out?.changed).toBe(1);
    expect(w.get("p@ucsf.edu")).toMatchObject({ status: "rejected", rejected_at: iso(NOW), rejected_by: "admin-user" });
    expect(w.get("i@ucsf.edu").status).toBe("invited");
    expect(w.get("in@ucsf.edu").status).toBe("accepted");
    expect(w.actions()).toEqual(["rejected"]);
  });

  it("takes access away and keeps the row tied to the account", async () => {
    const w = world([row("in@ucsf.edu", "accepted", { user_id: "user-in" }), row("i@ucsf.edu", "invited")]);
    const out = await revoke(w.store, ADMIN, ["id-in@ucsf.edu", "id-i@ucsf.edu"], NOW);
    expect(out?.changed).toBe(2);
    expect(w.get("in@ucsf.edu")).toMatchObject({ status: "revoked", user_id: "user-in", revoked_by: "admin-user", revoked_at: iso(NOW) });
    expect(w.get("i@ucsf.edu").status).toBe("revoked");
    expect(w.actions()).toEqual(["revoked", "revoked"]);
  });

  it("will not let an administrator lock themselves out", async () => {
    const w = world([row("admin@ucsf.edu", "accepted", { user_id: "admin-user" })]);
    const out = await revoke(w.store, ADMIN, ["id-admin@ucsf.edu"], NOW);
    expect(out).toMatchObject({ changed: 0, skipped: [{ email: "admin@ucsf.edu", reason: "this is your own account" }] });
    expect(w.get("admin@ucsf.edu").status).toBe("accepted");
  });
});

describe("the rules, one status at a time", () => {
  const each = (fn: (r: AccessRow) => string) => Object.fromEntries((["pending", "approved", "invited", "accepted", "rejected", "revoked"] as const).map((s) => [s, fn(row("x@y.org", s))]));
  const kind = (plan: ReturnType<typeof planApprove>) => (plan.kind === "skip" ? "skip" : plan.event);

  it("approve, reject and revoke each apply where they make sense", () => {
    expect(each((r) => kind(planApprove(r, "a", NOW)))).toEqual({ pending: "approved", approved: "approved", invited: "approved", accepted: "skip", rejected: "approved", revoked: "approved" });
    expect(each((r) => kind(planReject(r, "a", NOW)))).toEqual({ pending: "rejected", approved: "skip", invited: "skip", accepted: "skip", rejected: "skip", revoked: "skip" });
    expect(each((r) => kind(planRevoke(r, "a", NOW)))).toEqual({ pending: "skip", approved: "revoked", invited: "revoked", accepted: "revoked", rejected: "skip", revoked: "skip" });
  });

  it("an approval lasts thirty days, and only an unused one can run out", () => {
    const old = iso(NOW - DAY);
    expect(shownStatus(row("x@y.org", "invited", { invite_expires_at: old }), NOW)).toBe("expired");
    expect(shownStatus(row("x@y.org", "approved", { invite_expires_at: old }), NOW)).toBe("expired");
    expect(shownStatus(row("x@y.org", "accepted", { invite_expires_at: old }), NOW)).toBe("accepted");
    expect(shownStatus(row("x@y.org", "invited", { invite_expires_at: iso(NOW + DAY) }), NOW)).toBe("invited");
    expect(inviteBlock(row("x@y.org", "invited", { invite_expires_at: old, invited_at: iso(NOW - 31 * DAY) }), NOW)).toBeNull();
  });
});

describe("how many can be invited at once", () => {
  it("refuses a list longer than the limit without inviting any of it", async () => {
    const { INVITE_MAX } = await import("@/lib/beta/admin-service");
    const w = world([]);
    const list = Array.from({ length: INVITE_MAX + 1 }, (_, n) => `p${n}@example.org`).join("\n");
    const out = await inviteEmails(w.store, w.mailer, ADMIN, list, { sendEmail: true }, NOW);
    expect(out).toMatchObject({ changed: 0, invited: 0 });
    expect(out.warnings[0]).toContain(`${INVITE_MAX} or fewer`);
    expect(w.table.size).toBe(0);
    expect(w.mail).toEqual([]);
  });
});
