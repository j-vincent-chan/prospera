/**
 * The strategist's actions on the brief, the investigator's choice of how
 * often, and the scheduled route. Every person here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { approveBriefAction, previewBriefAction, withdrawBriefApprovalAction } from "@/app/actions/orbit-brief-actions";
import { setBriefCadenceAction } from "@/app/actions/orbit-investigator-actions";
import { GET } from "@/app/api/cron/orbit-brief/route";
import { fixtureBriefPlan, fixtureBriefPreview } from "@/lib/orbit/fixtures/brief";
import { FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { FIXTURES_ACTION_MESSAGE } from "@/lib/orbit/fixtures/mode";
import { ELI, EXPIRED_TOKEN, INTERNAL, MAYA, seed, TEAM, TOKEN } from "@/lib/orbit/investigator/__support__/world";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ db: null as unknown, guard: null as unknown, fixtures: false, mail: [] as unknown[], notified: [] as unknown[], revalidated: [] as string[], n: 0 }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: (name: string) => (name === "x-forwarded-for" ? `203.0.114.${world.n}` : null) }) }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => void world.revalidated.push(path), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async (_db: unknown, input: unknown) => void world.notified.push(input) }));
vi.mock("@/lib/orbit/fixtures/mode", async (orig) => ({ ...(await orig<Record<string, unknown>>()), orbitFixtures: () => world.fixtures }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => world.guard }));
vi.mock("@/lib/email/send-transactional-text", () => ({ sendTransactionalTextEmail: async (input: unknown) => (world.mail.push(input), { ok: true, id: "p-1" }) }));
vi.mock("@/lib/email/outreach-email-assets", () => ({ outreachEmailAttachments: () => [] }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

let db: MemoryDb;
beforeEach(() => {
  db = memoryDb({ ...seed(), sync_job_logs: [] });
  world.db = db;
  world.guard = { ok: true, admin: db, actor: { userId: "user-1", teamId: TEAM } };
  world.fixtures = false;
  world.mail = [];
  world.notified = [];
  world.revalidated = [];
  world.n += 1;
  process.env.CRON_SECRET = "test-secret";
});

const settingsOf = (who: string) => db.tables.investigator_brief_settings!.find((s) => s.investigator_id === who);

describe("seeing and approving a first brief", () => {
  it("shows the email, and reads only", async () => {
    const seen = await previewBriefAction({ investigatorId: MAYA });
    if (!seen.ok) throw new Error(seen.error);
    expect(seen.row.action).toBe("approve");
    expect(seen.html).toContain("worth a minute, Maya");
    for (const internal of Object.values(INTERNAL)) expect(seen.html).not.toContain(internal);
    expect(db.writes).toEqual([]);
    expect(world.mail).toEqual([]);
  });

  it("approval records who and when, and sends nothing", async () => {
    expect(await approveBriefAction({ investigatorId: MAYA })).toEqual({ ok: true });
    expect(settingsOf(MAYA)).toMatchObject({ team_id: TEAM, approved_by: "user-1", approved_at: expect.any(String) });
    expect(db.writes.map((w) => w.table)).toEqual(["investigator_brief_settings"]);
    expect(world.mail).toEqual([]);
    expect(world.revalidated).toEqual(["/orbit/brief"]);
    expect(await approveBriefAction({ investigatorId: MAYA })).toEqual({ ok: false, error: "This person’s first brief is already approved." });
  });

  it("is refused where a rule stops the brief", async () => {
    db.tables.investigators!.find((p) => p.id === ELI)!.do_not_contact_at = "2026-11-01T00:00:00Z";
    expect(await approveBriefAction({ investigatorId: ELI })).toEqual({ ok: false, error: "Nothing to approve. Marked do not contact." });
    expect(await approveBriefAction({ investigatorId: "00000000-0000-4000-8000-00000000ffff" })).toEqual({ ok: false, error: "That person is not in the directory." });
    expect(db.writes).toEqual([]);
  });

  it("can be taken back", async () => {
    await approveBriefAction({ investigatorId: MAYA });
    expect(await withdrawBriefApprovalAction({ investigatorId: MAYA })).toEqual({ ok: true });
    expect(settingsOf(MAYA)).toMatchObject({ approved_at: null, approved_by: null });
  });

  it("needs a member of a team with Orbit on, and writes nothing in fixtures mode", async () => {
    world.guard = { ok: false, error: "Orbit is not turned on for this team." };
    expect(await approveBriefAction({ investigatorId: MAYA })).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(await previewBriefAction({ investigatorId: MAYA })).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    world.fixtures = true;
    expect(await approveBriefAction({ investigatorId: MAYA })).toEqual({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });
    expect(db.writes).toEqual([]);
  });
});

describe("the investigator chooses how often", () => {
  it("from their own page: the person and the office come from the link, and nobody is notified", async () => {
    expect(await setBriefCadenceAction({ token: TOKEN, cadence: "never" })).toEqual({ ok: true });
    expect(settingsOf(MAYA)).toMatchObject({ team_id: TEAM, cadence: "never", cadence_set_at: expect.any(String) });
    expect(db.writes.map((w) => w.table)).toEqual(["investigator_brief_settings"]);
    expect(world.notified).toEqual([]);
    // Choosing does not approve anything.
    expect(settingsOf(MAYA)!.approved_at ?? null).toBeNull();
  });

  it("keeps an approval when the person changes how often", async () => {
    await approveBriefAction({ investigatorId: MAYA });
    await setBriefCadenceAction({ token: TOKEN, cadence: "twelve_weeks" });
    expect(settingsOf(MAYA)).toMatchObject({ cadence: "twelve_weeks", approved_by: "user-1" });
  });

  it("refuses a link that does not open, and a choice that is not one of the three, the same way", async () => {
    const invalid = { ok: false, error: "This link is not valid any more. Nothing was saved." };
    expect(await setBriefCadenceAction({ token: EXPIRED_TOKEN, cadence: "never" })).toEqual(invalid);
    expect(await setBriefCadenceAction({ token: TOKEN, cadence: "daily" as never })).toEqual(invalid);
    expect(db.writes).toEqual([]);
  });
});

describe("the scheduled route", () => {
  const call = (query = "", secret = "test-secret") => GET(new Request(`https://app.example.org/api/cron/orbit-brief${query}`, { headers: { authorization: `Bearer ${secret}` } }));

  it("refuses a caller without the secret", async () => {
    expect((await call("", "wrong")).status).toBe(401);
    expect(db.writes).toEqual([]);
  });

  it("finds no team and stops, while the brief is off everywhere", async () => {
    await approveBriefAction({ investigatorId: MAYA });
    db.writes.length = 0;
    const body = await (await call()).json();
    expect(body).toEqual({ ok: true, dryRun: false, teams: 0, runs: [] });
    expect(world.mail).toEqual([]);
    expect(db.writes).toEqual([]);
  });

  it("skips a team with the brief on but Orbit off", async () => {
    Object.assign(db.tables.teams!.find((t) => t.id === TEAM)!, { orbit_brief: "on", interface: "classic" });
    expect((await (await call()).json()).teams).toBe(0);
  });

  it("with ?dry=1 counts and sends nothing; without it, sends to the approved", async () => {
    db.tables.teams!.find((t) => t.id === TEAM)!.orbit_brief = "on";
    await approveBriefAction({ investigatorId: MAYA });
    const dry = await (await call("?dry=1")).json();
    expect(dry).toMatchObject({ ok: true, dryRun: true, teams: 1 });
    expect(world.mail).toEqual([]);
    expect(db.tables.investigator_briefs).toEqual([]);
    const real = await (await call()).json();
    expect(real.runs[0]).toMatchObject({ sent: 1, failed: 0 });
    expect(world.mail).toHaveLength(1);
    expect(db.tables.sync_job_logs!.map((l) => l.job_type)).toEqual(["orbit_brief", "orbit_brief"]);
    // The log line holds counts, and no address or token.
    expect(JSON.stringify(db.tables.sync_job_logs)).not.toMatch(/example\.org\/i\/|maya\.chen/);
  });
});

describe("the invented dry run", () => {
  it("shows every kind of line once, and holds everything because the brief is off", () => {
    const plan = fixtureBriefPlan();
    expect(plan.teamOn).toBe(false);
    expect(plan.rows).toHaveLength(FIXTURE_PEOPLE.length);
    expect(plan.rows.some((r) => r.action === "send")).toBe(false);
    const reasons = plan.rows.map((r) => r.reason).join("\n");
    for (const part of ["Held: the brief is off for this team.", "Waits for a person to approve", "Not due until Jan 4.", "Marked do not contact.", "asked not to get the brief.", "No email address on file."]) expect(reasons).toContain(part);
  });

  it("builds the invented email for the invented person", () => {
    const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
    const preview = fixtureBriefPreview(maya.id)!;
    expect(preview.html).toContain("worth a minute, Maya");
    for (const other of FIXTURE_PEOPLE.filter((p) => p.key !== "maya")) expect(preview.html).not.toContain(other.name);
    expect(fixtureBriefPreview("nobody")).toBeNull();
  });
});
