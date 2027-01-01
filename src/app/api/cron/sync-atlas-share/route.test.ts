import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeDb } from "@/lib/fit/__fixtures__/fake-db";
import { GET, POST } from "./route";

const f = vi.hoisted(() => ({
  guard: vi.fn(), service: vi.fn(), sync: vi.fn(), refresh: vi.fn(), outbox: vi.fn(),
}));
vi.mock("@/lib/cron/authorize-cron-request", () => ({ authorizeCronRequest: f.guard }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: f.service }));
vi.mock("@/lib/atlas-share/sync", () => ({ runAtlasShareSyncJob: f.sync }));
vi.mock("@/lib/investigators/cached-directory", () => ({ revalidateDirectory: f.refresh }));
vi.mock("@/lib/orbit/record/atlas-send", () => ({ runRecordOutbox: f.outbox }));

const req = new Request("https://example.invalid/api/cron/sync-atlas-share");
const investigator = "00000000-0000-4000-8000-000000000001";
const report = {
  ok: true, dryRun: false, state: "unchanged", version: { generation: 13, contract_version: "1.2" },
  links: { stored: 0, report: { unmatched: [], ambiguous: [] }, newPeople: { created: [], held: [], failed: [] } },
};

beforeEach(() => {
  vi.resetAllMocks();
  f.outbox.mockResolvedValue({ state: "off" });
  f.sync.mockResolvedValue(report);
});
afterEach(() => vi.restoreAllMocks());

it("keeps the existing authorization check ahead of any Fit work", async () => {
  f.guard.mockReturnValue(new Response(null, { status: 401 }));
  expect((await GET(req)).status).toBe(401);
  expect(f.service).not.toHaveBeenCalled();
  expect(f.sync).not.toHaveBeenCalled();
});

it("checks late additions on an unchanged copy and returns counts without identifiers", async () => {
  const db = fakeDb({ fit_evidence_source: [{ source: "atlas" }], investigators: [{ id: investigator }], atlas_person_links: [] });
  f.service.mockReturnValue(db);
  const answer = await (await GET(req)).json();
  expect(answer.fitProfiles).toMatchObject({ state: "checked", active: 1, unlinked: 1, inserted: 0 });
  expect(JSON.stringify(answer)).not.toContain(investigator);
  expect(db.log.writes).toEqual([]);
  expect(f.refresh).not.toHaveBeenCalled();
});

it("skips a held copy or failed links and preserves the existing failure response", async () => {
  const db = fakeDb({});
  f.service.mockReturnValue(db);
  for (const result of [{ ...report, state: "held", links: null }, { ...report, links: { error: "failed" } }]) {
    f.sync.mockResolvedValueOnce(result);
    expect((await (await GET(req)).json()).fitProfiles).toEqual({ state: "skipped" });
  }
  f.sync.mockResolvedValueOnce({ ok: false, kind: "config", error: "missing" });
  expect((await GET(req)).status).toBe(503);
  expect(db.log.reads).toEqual([]);
});

it("keeps a completed import successful when the Fit check needs a retry", async () => {
  f.service.mockReturnValue(fakeDb({}));
  f.sync.mockResolvedValueOnce({ ...report, state: "copied", links: { ...report.links,
    newPeople: { ...report.links.newPeople, created: [{ investigator_id: investigator }] } } });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const answer = await (await POST(new Request(req, { method: "POST" }))).json();
  expect(answer).toMatchObject({ ok: true, links: { newRecords: 1 }, fitProfiles: { state: "retry" } });
  expect(f.refresh).toHaveBeenCalledOnce();
});
