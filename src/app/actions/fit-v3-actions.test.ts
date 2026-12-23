import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { gateReviewPage } from "@/lib/fit/review/guard";
import { openReview, requestFor, start, type Action, type Request } from "@/lib/fit/v3/review";
import { availability } from "@/lib/fit/v3/availability";
import { assessFitV3 } from "./fit-v3-actions";
vi.mock("@/lib/fit/v3/budget", () => ({
  production: () => true,
  reserve: async () => "mock-ticket",
  settle: async () => undefined,
}));
const backlog = vi.fn();
vi.mock("@/lib/supabase/admin-service", () => ({
  createServiceRoleClient: () => ({
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      limit: backlog,
    }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/fit/review/guard", () => ({ gateReviewPage: vi.fn() }));
const http = vi.fn<typeof fetch>();
const d = {
  case: "PrivateCase",
  notice: "RFA-1",
  title: "Rural care",
  records: { P1: "Travel time analysis" },
  sponsor_document:
    "Evaluate travel to rural clinics. Use travel time estimates and consider access to care across the region.",
};
const req: Request = { mode: "direct", dossier: d };
const basic = {
  grade: "Strong",
  eligibility: "unknown",
  capability: "Estimates travel time",
  record_ids: ["P1"],
  requirement: "Measure rural access",
  notice_quote: "Evaluate travel to rural clinics",
  bridge: "Travel data",
  gap: "Budget unverified",
  reason: "Direct expertise",
};
const detailed = {
  ...basic,
  design: "Data analysis",
  confidence: "High",
  uncertainty: "Limited records",
  eligibility_reason: "Not stated",
  eligibility_quote: "",
  boundary: "Experience is direct",
  would_change: "Exclusion",
  next_step: "Ask about interest",
  evidence: [{ finding: "Direct match", record_ids: ["P1"], notice_quote: "Use travel time estimates" }],
};
function reply(item: object, extra = {}) {
  http.mockImplementationOnce(async (_, options) => {
    const body = JSON.parse(String(options?.body));
    const { request } = JSON.parse(body.messages[0].content);
    return Response.json({
      model: "different-claude",
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ request, ...item }) }],
      ...extra,
    });
  });
}
beforeEach(() => {
  backlog.mockResolvedValue({ data: [], error: null });
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-only-secret");
  vi.stubEnv("FIT_V2_TEAM_IDS", "tid");
  vi.stubGlobal("fetch", http);
  vi.mocked(gateReviewPage).mockResolvedValue({
    ok: true,
    userId: "uid",
    teamId: "tid",
    role: "member",
    teamName: "T",
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("authorizes team access before spending or sending evidence", async () => {
  vi.mocked(gateReviewPage).mockResolvedValueOnce({ ok: false, redirect: "/login" });
  expect((await assessFitV3(req)).ok).toBe(false);
  vi.stubEnv("FIT_V2_TEAM_IDS", "different");
  expect((await assessFitV3(req)).ok).toBe(false);
  expect(http).not.toHaveBeenCalled();
});
it("keeps the model's grade despite unknown resources and records a model change", async () => {
  reply(basic);
  const result = await assessFitV3(req);
  expect(result).toMatchObject({
    ok: true,
    run: { answer: basic, model: "different-claude", requested: "claude-opus-5-6" },
  });
  const body = String(http.mock.calls[0][1]?.body);
  expect(body).not.toMatch(/PrivateCase|test-only-secret/);
  expect(JSON.stringify(result)).not.toContain("test-only-secret");
});
it("rejects extra inputs, oversized requests and missing prerequisites", async () => {
  expect((await assessFitV3({ ...req, notes: "private" } as Request)).ok).toBe(false);
  expect((await assessFitV3({ ...req, dossier: { ...d, sponsor_document: "a".repeat(525000) } })).ok).toBe(
    false,
  );
  expect(() => requestFor(start(d), "challenge")).toThrow();
  expect(http).not.toHaveBeenCalled();
});
it.each([
  { record_ids: ["P0"] },
  { record_ids: ["constructor"] },
  { record_ids: [] },
  { notice_quote: "A made up announcement excerpt" },
  { grade: "Maybe" },
  { request: "other" },
])("rejects invalid direct evidence %j", async (wrong) => {
  reply({ ...basic, ...wrong });
  expect((await assessFitV3(req)).ok).toBe(false);
});
it("checks every finding and requires evidence for an exclusion", async () => {
  for (const change of [
    { eligibility: "excluded" },
    { eligibility_quote: "not in this document" },
    { evidence: [{ ...detailed.evidence[0], record_ids: ["P2"] }] },
  ]) {
    reply({ ...detailed, ...change });
    expect((await assessFitV3({ mode: "structured", dossier: d })).ok).toBe(false);
  }
});
it("keeps opinions separate, protects notes and binds challenge to its prior and evidence", async () => {
  const call: Action = assessFitV3;
  reply(detailed);
  const first = await call({ mode: "structured", dossier: d });
  if (!first.ok) throw Error(first.error);
  const r = start(d);
  r.runs.push(first.run);
  r.decisions.push({
    at: new Date().toISOString(),
    grade: "Poor",
    eligibility: "Unverified",
    reason: "Private note",
    basedOn: 0,
  });
  const challenge = requestFor(r, "challenge", "Finding 1");
  reply({ ...detailed, grade: "Moderate", counterargument: "Data scope unclear", conclusion: "Ask first" });
  const second = await call(challenge);
  if (!second.ok) throw Error(second.error);
  const body = String(http.mock.calls[1][1]?.body);
  expect(body).not.toContain("Private note");
  expect(body).toContain("Finding 1");
  r.runs.push(second.run);
  expect((await openReview(JSON.parse(JSON.stringify(r)))).runs.map((x) => x.answer.grade)).toEqual([
    "Strong",
    "Moderate",
  ]);
  expect(requestFor(r, "direct")).toEqual(req);
  await expect(openReview({ ...r, dossier: { ...d, title: "other" } })).rejects.toThrow();
  first.run.answer.reason = "changed";
  await expect(openReview(r)).rejects.toThrow();
});
it("does not infer a grade from a refusal or unfinished response", async () => {
  for (const stop_reason of ["refusal", "max_tokens"]) {
    reply(basic, { stop_reason });
    expect((await assessFitV3(req)).ok).toBe(false);
  }
});
it("flags expired, closed and undated notices independently of fit", () => {
  const now = new Date("2026-12-22T19:30:00Z");
  const info = { status: null, forecasted: false, close_date: null, expiration: null };
  expect(availability(info, now)).toContain("No verified");
  expect(availability({ ...info, expiration: "2026-12-21" }, now)).toContain("Expired");
  expect(availability({ ...info, status: "closed" }, now)).toContain("Closed");
  expect(availability({ ...info, close_date: "2026-12-22" }, now)).toContain("Listed");
});

it("blocks paid requests locally even with valid credentials", async () => {
  vi.stubEnv("VERCEL", undefined);
  expect((await assessFitV3(req)).ok).toBe(false);
  expect(http).not.toHaveBeenCalled();
});

it("blocks manual API spending on missed notices and on a failed coverage check", async () => {
  backlog
    .mockResolvedValueOnce({ data: [{ id: "browser" }], error: null })
    .mockResolvedValueOnce({ error: { message: "offline" } });
  for (let i = 0; i < 2; i++) expect((await assessFitV3(req)).ok).toBe(false);
  expect(http).not.toHaveBeenCalled();
});
