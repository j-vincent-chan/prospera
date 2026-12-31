/**
 * The saved-search alert: who is written to, what the email says, and that
 * nothing goes while it is switched off. Everyone and every notice here is
 * invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ mail: [] as Array<{ to: string; subject: string; text: string; idempotencyKey?: string | null }>, fail: false, denied: false, db: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email/send-transactional-text", () => ({ sendTransactionalTextEmail: async (input: { to: string; subject: string; text: string }) => (world.fail ? { ok: false, error: "refused" } : (world.mail.push(input), { ok: true, id: "mail-1" })) }));
vi.mock("@/lib/team/urls", () => ({ siteUrl: () => "https://app.example.org" }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalog } = await import("@/lib/orbit/fixtures/catalog");
  const { buildCatalogIndex } = await import("@/lib/orbit/opportunities/catalog");
  return { getCatalogIndex: async () => buildCatalogIndex(fixtureCatalog().notices) };
});
vi.mock("@/lib/cron/authorize-cron-request", () => ({ authorizeCronRequest: () => (world.denied ? new Response("no", { status: 401 }) : null) }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));

import type { SupabaseClient } from "@supabase/supabase-js";
import { GET } from "@/app/api/cron/orbit-search-alerts/route";
import { fixtureCatalog } from "@/lib/orbit/fixtures/catalog";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { SAVED_SEARCHES_TABLE } from "@/lib/orbit/investigator/saved-searches";
import { searchOpen } from "@/lib/orbit/investigator/search";
import { buildCatalogIndex } from "@/lib/orbit/opportunities/catalog";
import { ALERT_LISTED, buildAlertEmail, decideAlert, lookFrom, type AlertGroup } from "@/lib/orbit/search-alerts/model";
import { alertReaches, sendSearchAlerts } from "@/lib/orbit/search-alerts/run";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = "00000000-0000-4000-8000-0000000000a1";
const ELI = "00000000-0000-4000-8000-0000000000a2";
const NOOR = "00000000-0000-4000-8000-0000000000a3";
const NOW = new Date("2026-12-21T13:00:00.000Z");
const TODAY = fixtureInvestigatorFacts().today;
const SAVED_AT = "2026-12-19T00:00:00.000Z";
const index = buildCatalogIndex(fixtureCatalog().notices);
/** What the person's own page would show for these words. */
const found = (q: string) => searchOpen(q, { index, limited: new Set(), today: TODAY, cards: [], office: "" }).rows;
const CELL = found("cell");

let db: MemoryDb;
const admin = () => db as unknown as SupabaseClient;
const person = (id: string, over: Record<string, unknown> = {}) => ({ id, full_name: id === MAYA ? "Maya Chen" : id === ELI ? "Eli Stone" : "Noor Haddad", email: `${id.slice(-2)}@example.org`, do_not_contact_at: null, archived_at: null, ...over });
const kept = (id: string, investigator: string, query: string, over: Record<string, unknown> = {}) => ({ id, investigator_id: investigator, query, email_alerts: true, notified_through: SAVED_AT, last_emailed_at: null, ...over });
/** The notices that arrived, and when. Everything else in the catalog was there before. */
function seed(over: { searches?: Array<Record<string, unknown>>; people?: Array<Record<string, unknown>>; arrived?: Array<[string, string]>; accounts?: Array<Record<string, unknown>>; profiles?: Array<Record<string, unknown>> } = {}) {
  db = memoryDb({
    [SAVED_SEARCHES_TABLE]: over.searches ?? [kept("s1", MAYA, "cell")],
    investigators: over.people ?? [person(MAYA), person(ELI), person(NOOR)],
    investigator_accounts: over.accounts ?? [],
    profiles: over.profiles ?? [],
    funding_opportunities: (over.arrived ?? [[CELL[0]!.id, "2026-12-20T09:00:00.000Z"]]).map(([id, created_at]) => ({ id, created_at, guide_url: null, guide_fetch_status: null, source_system: "simpler", source_opportunity_id: `opp-${id.slice(-3)}`, raw_payload_json: null })),
    sync_job_logs: [],
  });
  world.db = db;
}
beforeEach(() => {
  world.mail.length = 0;
  world.fail = false;
  world.denied = false;
  expect(CELL.length).toBeGreaterThan(1);
  seed();
});
afterEach(() => vi.unstubAllEnvs());

describe("who is written to", () => {
  const some: AlertGroup[] = [{ query: "cell", notices: [{ id: "n", title: "A notice", facts: "", url: null }], more: 0 }];
  const who = { id: MAYA, name: "Maya Chen", email: "m@example.org", doNotContact: false, archived: false };

  it("someone with something new and an address, and nobody else", () => {
    expect(decideAlert(who, some)).toBe("send");
    expect(decideAlert(who, [{ query: "cell", notices: [], more: 0 }])).toBe("nothing_new");
    expect(decideAlert({ ...who, email: "  " }, some)).toBe("no_address");
    expect(decideAlert({ ...who, doNotContact: true }, some)).toBe("do_not_contact");
    expect(decideAlert({ ...who, archived: true }, some)).toBe("gone");
    expect(decideAlert(undefined, some)).toBe("gone");
  });

  it("a run never looks further back than a week, however long ago the search was saved", () => {
    expect(lookFrom("2026-12-20T00:00:00.000Z", NOW)).toBe("2026-12-20T00:00:00.000Z");
    expect(lookFrom("2026-10-01T00:00:00.000Z", NOW)).toBe("2026-12-14T13:00:00.000Z");
    expect(lookFrom("not a date", NOW)).toBe("2026-12-14T13:00:00.000Z");
  });
});

describe("the email", () => {
  it("lists each search's new notices with the sponsor's page, says why it came and how to stop it, and carries no word for a fit", () => {
    const email = buildAlertEmail({ firstName: "Maya", pageUrl: "https://app.example.org/orbit/me/opportunities?view=all", groups: [{ query: "cell", notices: [{ id: "a", title: "Cell atlas of the islet", facts: "NIH · NIDDK · R01 · Due Feb 16", url: "https://grants.example.org/a" }], more: 2 }, { query: "kidney", notices: [], more: 0 }] });
    expect(email.subject).toBe("3 new funding notices match “cell”");
    expect(email.text).toBe(
      ["Hello Maya,", "", "Funding notices arrived that answer searches you saved in Prospera.", "", "“cell”", "- Cell atlas of the islet", "  NIH · NIDDK · R01 · Due Feb 16", "  https://grants.example.org/a", "  And 2 more. Run the search on your Opportunities page to see them.", "", "Your Opportunities page: https://app.example.org/orbit/me/opportunities?view=all", "", "You are getting this because you saved these searches and left “Email me new matches” on. To stop, open Opportunities in Prospera and untick it, or remove the search. Your saved searches are yours alone: your research development office does not see them and did not send this."].join("\n"),
    );
    expect(email.text).not.toMatch(/close fit|worth checking|possible lead|strong|moderate|match(ed)? to your record|score/i);
    expect(email.text).not.toContain("kidney");
    // Someone with only a personal link is not given an address they cannot open.
    expect(buildAlertEmail({ firstName: null, pageUrl: null, groups: [{ query: "cell", notices: [{ id: "a", title: "One", facts: "", url: null }], more: 0 }] })).toMatchObject({ subject: "1 new funding notice matches “cell”", text: expect.stringContaining("open your page from the link your research development office sent you") });
  });
});

describe("a run", () => {
  it("writes to the person about what arrived since they saved, once, and remembers where it stopped", async () => {
    const result = await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false });
    expect(result).toMatchObject({ searches: 1, people: 1, newNotices: 1, sent: 1, failed: 0 });
    expect(world.mail).toHaveLength(1);
    expect(world.mail[0]).toMatchObject({ to: "a1@example.org", subject: "1 new funding notice matches “cell”", idempotencyKey: `search-alert:${MAYA}:${TODAY}` });
    expect(world.mail[0]!.text).toContain(`- ${CELL[0]!.title}`);
    // Everything else the search finds was there before, and is not sent.
    expect(world.mail[0]!.text).not.toContain(CELL[1]!.title);
    expect(db.tables[SAVED_SEARCHES_TABLE]![0]).toMatchObject({ notified_through: NOW.toISOString(), last_emailed_at: NOW.toISOString() });
    // The next day, with nothing new since: nothing goes.
    world.mail.length = 0;
    const next = await sendSearchAlerts(admin(), { now: new Date("2026-12-22T13:00:00.000Z"), today: TODAY, dryRun: false });
    expect([next.sent, world.mail.length]).toEqual([0, 0]);
  });

  it("sends nothing for a notice that arrived before the search was saved, or that the words do not find", async () => {
    seed({ arrived: [[CELL[0]!.id, "2026-12-18T09:00:00.000Z"]] });
    expect((await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false })).sent).toBe(0);
    seed({ searches: [kept("s1", MAYA, "zzzzqq")] });
    expect(await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false })).toMatchObject({ sent: 0, nothingNew: 1 });
    expect(world.mail).toEqual([]);
    // Looked at, so the next run starts from here.
    expect(db.tables[SAVED_SEARCHES_TABLE]![0]).toMatchObject({ notified_through: NOW.toISOString(), last_emailed_at: null });
  });

  it("puts a person's searches in one email, and leaves out a search with email off", async () => {
    seed({ searches: [kept("s1", MAYA, "cell"), kept("s2", MAYA, CELL[0]!.title.split(" ")[0]!), kept("s3", MAYA, "cell", { id: "s3", query: "cell experiments", email_alerts: false })] });
    await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false });
    expect(world.mail).toHaveLength(1);
    expect(world.mail[0]!.subject).toBe("2 new funding notices match your saved searches");
    expect(db.tables[SAVED_SEARCHES_TABLE]!.find((r) => r.id === "s3")).toMatchObject({ notified_through: SAVED_AT });
  });

  it("never writes to someone marked do-not-contact or archived, or with no address", async () => {
    seed({ searches: [kept("s1", MAYA, "cell"), kept("s2", ELI, "cell"), kept("s3", NOOR, "cell")], people: [person(MAYA, { do_not_contact_at: "2026-11-01T00:00:00Z" }), person(ELI, { archived_at: "2026-11-01T00:00:00Z" }), person(NOOR, { email: null })] });
    expect(await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false })).toMatchObject({ sent: 0, notContacted: 2, noAddress: 1 });
    expect(world.mail).toEqual([]);
    expect(await alertReaches(admin(), MAYA)).toBe(false);
    expect(await alertReaches(admin(), NOOR)).toBe(false);
  });

  it("uses the address the person's own account signs in with where their record has none, and then gives their page's address", async () => {
    seed({ people: [person(MAYA, { email: null })], accounts: [{ user_id: "u1", investigator_id: MAYA, team_id: "t1" }], profiles: [{ id: "u1", email: "maya@signin.example.org" }] });
    expect(await alertReaches(admin(), MAYA)).toBe(true);
    await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false });
    expect(world.mail[0]).toMatchObject({ to: "maya@signin.example.org" });
    expect(world.mail[0]!.text).toContain("Your Opportunities page: https://app.example.org/orbit/me/opportunities?view=all");
  });

  it("a failed send is not marked as done, so the next run tries again", async () => {
    world.fail = true;
    expect(await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false })).toMatchObject({ sent: 0, failed: 1 });
    expect(db.tables[SAVED_SEARCHES_TABLE]![0]).toMatchObject({ notified_through: SAVED_AT, last_emailed_at: null });
  });

  it("a dry run counts, and sends and writes nothing", async () => {
    expect(await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: true })).toMatchObject({ dryRun: true, sent: 1 });
    expect(world.mail).toEqual([]);
    expect(db.writes).toEqual([]);
  });

  it(`lists at most ${ALERT_LISTED} under one search, and counts the rest`, async () => {
    const many = found("NIH");
    expect(many.length).toBeGreaterThan(ALERT_LISTED);
    seed({ searches: [kept("s1", MAYA, "NIH")], arrived: many.map((r): [string, string] => [r.id, "2026-12-20T09:00:00.000Z"]) });
    await sendSearchAlerts(admin(), { now: NOW, today: TODAY, dryRun: false });
    expect(world.mail[0]!.text.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(ALERT_LISTED);
    expect(world.mail[0]!.text).toMatch(/And \d+ more\./);
  });
});

describe("the scheduled address", () => {
  const call = (query = "") => GET(new Request(`https://app.example.org/api/cron/orbit-search-alerts${query}`)).then((r) => r.json());
  // The address reads the clock itself: here it is the invented world's day.
  beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());

  it("sends nothing and reads nothing until it is switched on by hand", async () => {
    let read = 0;
    world.db = new Proxy(db as object, { get: (t, k) => (k === "from" ? (name: string) => ((read += 1), (db as unknown as { from: (n: string) => unknown }).from(name)) : Reflect.get(t, k)) });
    expect(await call()).toMatchObject({ ok: true, off: true });
    for (const value of ["", "0", "true", "on"]) {
      vi.stubEnv("ORBIT_SEARCH_ALERTS", value);
      expect(await call()).toMatchObject({ off: true });
    }
    expect([read, world.mail.length, db.writes.length]).toEqual([0, 0, 0]);
  });

  it("a dry run counts while it is off, and still sends nothing", async () => {
    expect(await call("?dry=1")).toMatchObject({ ok: true, dryRun: true, sent: 1 });
    expect(world.mail).toEqual([]);
    expect(db.tables[SAVED_SEARCHES_TABLE]![0]).toMatchObject({ notified_through: SAVED_AT });
  });

  it("switched on, it sends; and it answers nobody who is not the scheduler", async () => {
    vi.stubEnv("ORBIT_SEARCH_ALERTS", "1");
    expect(await call()).toMatchObject({ ok: true, dryRun: false, sent: 1 });
    expect(world.mail).toHaveLength(1);
    world.denied = true;
    world.mail.length = 0;
    expect((await GET(new Request("https://app.example.org/api/cron/orbit-search-alerts"))).status).toBe(401);
    expect(world.mail).toEqual([]);
  });
});
