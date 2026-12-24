import { it, expect, vi, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { poolSize, retriever } from "./candidates";
import { reserve, reserveCost, usageCost } from "./budget";
import { worker } from "./worker";
import { resultTable, cronFitEngine } from "../flag";
import { fitVerdicts, type VerdictInput } from "../verdicts";
import { verdictPanel } from "../verdict-panel";
import { auditView } from "../audit-view";
import { anthropicRequest } from "../anthropic";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("uses direct judgments, source evidence and uncertainty even without a v1 profile", () => {
  const answer = {
    grade: "Strong",
    eligibility: "unknown",
    reason: "Demonstrated expertise",
    gap: "Check resources",
    capability: "Care access",
    record_ids: ["P1"],
    notice_quote: "Study access to care",
    bridge: "Prior work",
    requirement: "Rural care",
  };
  const row = {
    components: { v3: { answer, citations: { P1: "Paper | PMID 12345" }, model: "Claude" } },
    tier: "strong",
    flags: ["fit-v3"],
  };
  const input = { row, audience: "strategist" } as unknown as VerdictInput;
  expect(fitVerdicts(input)).toMatchObject({
    label: "strong",
    reason: answer.reason,
    eligibility: { tone: "caution" },
  });
  const panel = verdictPanel({
    row: input.row,
    label: "strong",
    notice: null,
    rationale: { text: answer.reason, source: "engine", fallback: "none", evidence: [] },
  });
  expect(panel.items[0].href).toContain("12345");
  expect(panel.why).toContain(answer.notice_quote);
  expect(auditView(input).components).toEqual([]);
  expect(resultTable(cronFitEngine(["fit-v3"]))).toBe("fit_v3_recommendations");
  expect(resultTable("fit-v1")).toBe("fit_results");
});
it("scales selection without assigning grades or selecting missing evidence", () => {
  expect([144, 250, 350, 450, 500].map(poolSize)).toEqual([10, 17, 24, 31, 35]);
  const pick = retriever([
    { id: "A", records: { P1: "Care access" }, vector: [] },
    { id: "B", records: {}, vector: [1] },
  ]);
  expect(
    pick({ id: "N", title: "Care", notice: "N", sponsor_document: "Care", vector: [1] }).map((p) => p.id),
  ).toEqual(["A"]);
});
it("does not widen the shortlist for people who have no records", () => {
  // 144 people with records are shortlisted ten at a time. Thirty more with nothing on file
  // (records made from Atlas before any evidence is read) must leave it at ten: an eleventh
  // and twelfth place would send more of the existing people to a paid review.
  const withRecords = Array.from({ length: 144 }, (_, i) => ({ id: `P${String(i).padStart(3, "0")}`, records: { P1: "Care access study" }, vector: [] }));
  const empty = Array.from({ length: 30 }, (_, i) => ({ id: `Z${i}`, records: {}, vector: [] }));
  const notice = { id: "N", title: "Care", notice: "N", sponsor_document: "Care access", vector: [] };
  expect(retriever(withRecords)(notice)).toHaveLength(10);
  expect(retriever([...withRecords, ...empty])(notice)).toHaveLength(10);
  expect(retriever([...withRecords, ...empty])(notice).map((p) => p.id)).toEqual(retriever(withRecords)(notice).map((p) => p.id));
});
it("accounts for batch discounts and retains the hold for unknown usage or model switches", () => {
  const model = "claude-opus-5-6",
    usage = { input_tokens: 10000, output_tokens: 1000 };
  expect(usageCost({ model, usage }, true)).toBe(30000);
  expect(usageCost({ model, usage }, false)).toBe(60000);
  expect(usageCost({ model: "other", usage }, true)).toBeNull();
  expect(usageCost({ model }, true)).toBeNull();
  expect(reserveCost(JSON.stringify({ model, max_tokens: 3000 }), true)).toBeGreaterThan(60000);
});
it("blocks local and preview charges and fails closed during browser import", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("ANTHROPIC_API_KEY", "fixture");
  const rpc = vi.fn(async () => ({ data: null, error: null })),
    db = { rpc } as unknown as SupabaseClient;
  const payload = JSON.stringify({ model: "claude-opus-5-6", max_tokens: 3000 });
  for (const env of ["development", "preview"]) {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", env);
    expect(await reserve(db, payload, null)).toBeNull();
    expect((await anthropicRequest(payload)).ok).toBe(false);
    await worker(db, "submit");
  }
  expect(rpc).not.toHaveBeenCalled();
  vi.stubEnv("VERCEL_ENV", "production");
  expect(await reserve(db, payload, null)).toBeNull();
  expect(rpc).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});
