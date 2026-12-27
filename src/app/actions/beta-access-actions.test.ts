/**
 * The administrators' actions refuse anyone who is not a beta administrator,
 * before anything is read or changed. What the actions do once allowed is
 * tested in `lib/beta/admin-service.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { approveAccessAction, inviteEmailsAction, loadAccessHistoryAction, rejectAccessAction, resendInvitationAction, revokeAccessAction, setDatabaseGateAction } from "@/app/actions/beta-access-actions";
import { requireBetaAdmin } from "@/lib/beta/admin";

const ID = "00000000-0000-4000-8000-000000000001";
const world = vi.hoisted(() => ({ user: null as null | { id: string; email: string; email_confirmed_at: string | null }, touched: [] as string[] }));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ auth: { getUser: async () => ({ data: { user: world.user } }) } }) }));
vi.mock("@/lib/supabase/admin-service", () => ({
  // Any use of the service role is recorded, so a test can show it was never reached.
  createServiceRoleClient: () => new Proxy({}, { get: (_t, prop) => (...args: unknown[]) => void world.touched.push(`${String(prop)}(${String(args[0] ?? "")})`) }),
}));

const everyAction = () => [
  approveAccessAction({ ids: [ID], sendEmail: true }),
  inviteEmailsAction({ emails: "someone@example.org", sendEmail: true }),
  resendInvitationAction({ ids: [ID] }),
  rejectAccessAction({ ids: [ID] }),
  revokeAccessAction({ ids: [ID] }),
  loadAccessHistoryAction({ id: ID }),
  setDatabaseGateAction({ inviteOnly: false }),
];

beforeEach(() => {
  world.user = null;
  world.touched = [];
  vi.stubEnv("BETA_ADMIN_EMAILS", "admin@ucsf.edu");
});

describe("who may use the administrators' actions", () => {
  it("nobody who is signed out", async () => {
    for (const result of await Promise.all(everyAction())) expect(result).toMatchObject({ ok: false, status: 401 });
    expect(world.touched).toEqual([]);
  });

  it("not an ordinary signed-in person, even one whose profile says admin", async () => {
    world.user = { id: "user-1", email: "strategist@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z" };
    for (const result of await Promise.all(everyAction())) expect(result).toMatchObject({ ok: false, status: 403, error: "Beta administrators only." });
    expect(world.touched).toEqual([]);
  });

  it("not someone with a listed address that was never confirmed", async () => {
    world.user = { id: "user-2", email: "admin@ucsf.edu", email_confirmed_at: null };
    expect(await requireBetaAdmin()).toMatchObject({ ok: false, status: 403 });
  });

  it("nobody at all when no administrators are listed", async () => {
    vi.stubEnv("BETA_ADMIN_EMAILS", "");
    world.user = { id: "user-3", email: "admin@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z" };
    expect(await requireBetaAdmin()).toMatchObject({ ok: false, status: 403 });
  });

  it("a listed, confirmed administrator, named from the session and not from what the browser sent", async () => {
    world.user = { id: "user-admin", email: "Admin@UCSF.edu", email_confirmed_at: "2026-12-01T00:00:00Z" };
    expect(await requireBetaAdmin()).toMatchObject({ ok: true, actor: { userId: "user-admin", email: "admin@ucsf.edu" } });
  });
});

describe("what the actions accept", () => {
  beforeEach(() => void (world.user = { id: "user-admin", email: "admin@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z" }));

  it("refuses ids that are not ids, an empty selection and an over-long one, before touching the database", async () => {
    expect(await approveAccessAction({ ids: ["1; drop table beta_access"], sendEmail: true })).toMatchObject({ ok: false });
    expect(await revokeAccessAction({ ids: [] })).toEqual({ ok: false, error: "Choose at least one address." });
    expect(await rejectAccessAction({ ids: Array.from({ length: 201 }, () => ID) })).toEqual({ ok: false, error: "Choose 200 addresses or fewer at a time." });
    expect(await inviteEmailsAction({ emails: "   ", sendEmail: true })).toEqual({ ok: false, error: "Add at least one email address." });
    expect(await setDatabaseGateAction({ inviteOnly: "yes" as unknown as boolean })).toEqual({ ok: false, error: "Invalid input." });
    expect(world.touched).toEqual([]);
  });
});
