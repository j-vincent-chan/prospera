import { beforeEach, expect, it, vi } from "vitest";
import { fakeDb } from "@/lib/fit/__fixtures__/fake-db";
import { importInvestigatorRowsAction, restoreInvestigatorAction, saveInvestigatorAction } from "./investigator-actions";
import { importInvestigatorsFromSignal } from "./investigators-pipeline";

const f = vi.hoisted(() => ({ check: vi.fn(), team: vi.fn(), service: vi.fn(), client: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/investigators/cached-directory", () => ({ revalidateDirectory: vi.fn() }));
vi.mock("@/lib/fit/v3/profile-gaps", () => ({ afterInvestigatorAdd: f.check }));
vi.mock("@/lib/team/require-team", () => ({ requireTeamRole: f.team }));
vi.mock("@/lib/auth/require-admin", () => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: f.client }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: f.service }));
vi.mock("@/lib/investigators/refresh-sources", () => ({ touchSource: vi.fn() }));
vi.mock("@/lib/investigators/record-orcid", () => ({ syncOrcidSource: vi.fn() }));
vi.mock("@/lib/email/send-investigator-emails", () => ({ sendBiosketchRequestEmail: vi.fn() }));

const old = "00000000-0000-4000-8000-000000000099";
const person = { first_name: "Test", last_name: "Researcher" };
function setup() {
  const db = fakeDb({ investigators: [{ id: old, full_name: "Existing Person", email: "old@example.invalid" }],
    investigator_profile_features: [], pipeline_communities: [] });
  const from = db.from;
  const client = { from: (table: string) => {
    const query = from(table);
    // The fixture's LIKE is already case-insensitive.
    return Object.assign(query, { ilike: (column: string, pattern: string) => query.select().like(column, pattern) });
  }, auth: { getUser: async () => ({ data: { user: { id: old } } }) } };
  f.team.mockResolvedValue({ ok: true, actor: { userId: old }, admin: client });
  f.client.mockReturnValue(client);
  f.service.mockReturnValue(db);
  f.check.mockResolvedValue({ state: "retry" });
  return { db, client };
}
beforeEach(() => vi.resetAllMocks());

it("checks manual additions and restored investigators, and leaves edits alone", async () => {
  const { client } = setup();
  await saveInvestigatorAction({ ...person, id: old });
  expect(f.check).not.toHaveBeenCalled();
  const made = await saveInvestigatorAction(person);
  expect(made).toMatchObject({ ok: true, created: true });
  if (!made.ok) throw Error(made.error);
  expect(f.check).toHaveBeenCalledWith(client, [made.id]);
  expect(await restoreInvestigatorAction(old)).toEqual({ ok: true });
  expect(f.check).toHaveBeenLastCalledWith(client, [old]);
});

it("checks only new Prospera IDs once for a mixed CSV import", async () => {
  const { client } = setup();
  const result = await importInvestigatorRowsAction({ fileName: null, defaultCommunityId: null, updateExisting: true,
    rows: [{ line: 1, ...person }, { line: 2, ...person, email: "old@example.invalid" }, { line: 3 }, { line: 4, ...person }] });
  expect(result).toMatchObject({ ok: true, created: 2, updated: 1 });
  if (!result.ok) throw Error(result.error);
  expect(f.check).toHaveBeenCalledOnce();
  expect(f.check).toHaveBeenCalledWith(client, result.ids.filter((id) => id !== old));
});

it("checks only IDs returned by Prospera on Signal insert, even if the caller supplies an ID", async () => {
  const { db } = setup();
  const result = await importInvestigatorsFromSignal([{ id: old, ...person }, { name: "Existing Person" }, {}]);
  expect(result).toMatchObject({ ok: true, inserted: 1, updated: 1 });
  expect(f.check).toHaveBeenCalledOnce();
  expect(f.check).toHaveBeenCalledWith(db, [db.tables.investigators![1].id]);
  expect(db.tables.investigators![1].id).not.toEqual(old);
});

it("never calls the service after a failed or unauthorized create", async () => {
  const { db } = setup();
  db.tables.investigators = null;
  expect(await saveInvestigatorAction(person)).toMatchObject({ ok: false });
  f.team.mockResolvedValue({ ok: false, error: "Denied" });
  f.client.mockReturnValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
  expect(await saveInvestigatorAction(person)).toMatchObject({ ok: false });
  expect(await importInvestigatorsFromSignal([person])).toHaveProperty("error");
  expect(f.service).not.toHaveBeenCalled();
  expect(f.check).not.toHaveBeenCalled();
});
