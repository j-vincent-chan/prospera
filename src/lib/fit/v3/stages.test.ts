import { it, expect, vi, afterEach } from "vitest";
import { acceptBrowser, browserPrompt } from "./browser";
import { messageParams, parseResult } from "./claude";
import { nextRequest, verifiedStage } from "./stages";
import { tokenFor, type Run, type Request } from "./review";
import { reserveCost } from "./budget";
import { fakeDb, type Row } from "../__fixtures__/fake-db";
import { worker } from "./worker";
import { instructions } from "./prompt";

const pair = {
  investigator_id: "private-pi",
  opportunity_id: "private-nofo",
  token: "original",
  evidence: {
    case: "private",
    title: "Research",
    notice: "R01",
    records: { P1: "Study of community outcomes", G1: "Funded cohort research" },
    sponsor_document:
      "The sponsor requests community outcomes research using longitudinal cohorts. Applications from all qualified investigators are welcome.",
  },
};
const quote = "The sponsor requests community outcomes research";
const details = {
  grade: "Strong",
  eligibility: "unknown",
  capability: "Community outcomes",
  record_ids: ["P1"],
  requirement: "Community outcomes research",
  notice_quote: quote,
  bridge: "Cohort experience",
  gap: "Location unclear",
  reason: "Relevant prior work",
  design: "Cohort",
  confidence: "Medium",
  uncertainty: "Missing location",
  eligibility_reason: "No identified restriction",
  eligibility_quote: "",
  boundary: "Relevant grant",
  would_change: "No current cohort",
  next_step: "Confirm cohort",
  evidence: [{ finding: "Grant evidence", record_ids: ["G1"], notice_quote: quote }],
};
async function response(req: Request, answer: object) {
  const { token } = await browserPrompt(req);
  return acceptBrowser(req, JSON.stringify({ ...answer, request: token }), "Claude Opus 5");
}
it("hides direct grades and private IDs, binding a separate challenge to the exact structured review", async () => {
  const request = nextRequest(pair);
  const params = await messageParams(request);
  expect(params.messages[0].content).not.toContain("private");
  expect(JSON.parse(params.messages[0].content)).not.toHaveProperty("prior");
  const structured = await response(request, details);
  expect((await verifiedStage(pair, structured, undefined, true)).citations).toEqual(pair.evidence.records);
  const req = nextRequest(pair, structured);
  expect(req).toMatchObject({
    mode: "challenge",
    prior: details,
    focus: "Overall judgment",
    parent: structured.token,
  });
  const reloaded = {
    ...structured,
    answer: Object.fromEntries(Object.entries(structured.answer).reverse()),
  } as Run;
  expect((await browserPrompt(nextRequest(pair, reloaded))).token).toBe((await browserPrompt(req)).token);
  const challenge = await response(req, {
    ...details,
    grade: "Moderate",
    counterargument: "Cohort access uncertain",
    conclusion: "A manageable gap",
  });
  await verifiedStage(pair, challenge, structured, true);
  await expect(
    verifiedStage(pair, challenge, await response(request, { ...details, grade: "Exploratory" }), true),
  ).rejects.toThrow();
  await expect(verifiedStage(pair, { ...challenge, inputTokens: 3 }, structured, true)).rejects.toThrow();
  await expect(verifiedStage(pair, challenge, undefined, true)).rejects.toThrow();
});
it("uses the metered batch format for each follow-up and rejects uncited evidence", async () => {
  const req = nextRequest(pair);
  const structured = await response(req, details);
  for (const step of [req, nextRequest(pair, structured)]) {
    const params = await messageParams(step);
    expect(reserveCost(JSON.stringify(params), true)).toBeGreaterThan(0);
    const { request } = JSON.parse(params.messages[0].content);
    const answer =
      step.mode === "challenge"
        ? { ...details, conclusion: "Agreed", counterargument: "Resource uncertainty" }
        : details;
    const result = async (a: object) =>
      parseResult(step, {
        model: "claude-opus-5-6",
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify({ ...a, request }) }],
        usage: { input_tokens: 100, output_tokens: 80 },
      });
    expect((await result(answer)).ok).toBe(true);
    expect((await result({ ...answer, record_ids: ["P999"] })).ok).toBe(false);
    expect((await result({ ...answer, notice_quote: "Not present in the actual announcement" })).ok).toBe(
      false,
    );
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("advances a new direct match through two metered polls, including when the structured reviewer dissents", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("ANTHROPIC_API_KEY", "fixture-only");
  const investigator_id = "12345678-aaaa-4aaa-bbbb-012345678901",
    opportunity_id = "12345678-aaaa-4aaa-bbbb-012345678902";
  const evidence = { ...pair.evidence, records: { P1: "Study of community outcomes" } };
  const token = await tokenFor({ dossier: evidence, mode: "direct" }, instructions("direct"));
  const key = { investigator_id, opportunity_id, token };
  const base = Object.values(key).join("/");
  const job: Row = {
    ...key,
    run: {
      mode: "direct",
      token,
      requested: "test",
      model: "test",
      effort: "medium",
      at: new Date().toISOString(),
      instructions: instructions("direct"),
      inputTokens: 1,
      outputTokens: 2,
      answer: {
        grade: "Strong",
        eligibility: "unknown",
        capability: "Community",
        record_ids: ["P1"],
        requirement: "Outcomes",
        notice_quote: quote,
        bridge: "Prior work",
        gap: "Access",
        reason: "Relevant",
      },
    },
    active: true,
    initial: false,
  };
  const queue: Row[] = [{ ...key, stage: "structured", job_key: base + "/structured" }];
  const ledger: Row[] = [];
  const db = fakeDb({
    fit_v3_next: queue,
    fit_v3_jobs: [job],
    fit_v3_ledger: ledger,
    teams: [{ fit_engine: "fit-v3" }],
    investigators: [{ id: investigator_id, full_name: "Test" }],
    funding_opportunities: [
      {
        id: opportunity_id,
        title: evidence.title,
        opportunity_number: evidence.notice,
        guide_sections: [{ heading: "", text: evidence.sponsor_document }],
      },
    ],
    investigator_publications: [{ investigator_id, identity_status: "verified", title: evidence.records.P1 }],
    investigator_nih_grants: [],
    investigator_clinical_trials: [],
  });
  const original = db.from.bind(db);
  // The shared fixture does not simulate update().select() returning matched IDs.
  Object.assign(db, {
    from: (t: string) => {
      const q = original(t);
      if (t !== "fit_v3_ledger") return q;
      const update = q.update.bind(q);
      return Object.assign(q, {
        update: (values: Row) =>
          values.batch_id
            ? {
                in: (_k: string, ids: string[]) => ({
                  select: async () => {
                    const rows = ledger.filter((x) => ids.includes(String(x.id)));
                    rows.forEach((r) => Object.assign(r, values));
                    return { data: rows, error: null };
                  },
                }),
              }
            : update(values),
      });
    },
  });
  let blocked = true;
  const reserved: string[] = [];
  Object.assign(db, {
    rpc: async (name: string, args: { job: string; amount: number; items: Row[]; browser_only: boolean }) => {
      if (name === "fit_v3_budget")
        return { data: { spent: 0, held: 0, ready: true, total: 1, done: 1, pending: 0 } };
      if (name === "fit_v3_reserve") {
        expect(args.amount).toBeGreaterThan(0);
        if (blocked) return { data: null };
        reserved.push(args.job);
        queue.shift();
        const id = "job" + reserved.length;
        ledger.push({ id, job_key: args.job, batch_id: null, processed_at: null });
        return { data: id };
      }
      expect(name).toBe("fit_v3_save_stages");
      expect(args.browser_only).toBe(false);
      Object.assign(job, args.items[0]);
      if (!job.challenge) queue.push({ ...key, stage: "challenge", job_key: base + "/challenge" });
      return { data: 1 };
    },
  });
  const replies = new Map<string, unknown>();
  const api = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      const { custom_id, params } = JSON.parse(String(init.body)).requests[0];
      const input = JSON.parse(params.messages[0].content);
      const second = custom_id === "job2";
      if (second) expect(input.prior.grade).toBe("Exploratory");
      else expect(input.prior).toBeUndefined();
      const answer = {
        ...details,
        request: input.request,
        grade: second ? "Moderate" : "Exploratory",
        evidence: [{ finding: "Study", record_ids: ["P1"], notice_quote: quote }],
        ...(second ? { counterargument: "Study access", conclusion: "Credible" } : {}),
      };
      const id = "msgbatch_" + custom_id;
      replies.set(id, {
        custom_id,
        result: {
          type: "succeeded",
          message: {
            model: "claude-opus-5-6",
            stop_reason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(answer) }],
            usage: { input_tokens: 200, output_tokens: 120 },
          },
        },
      });
      return Response.json({ id });
    }
    if (url.endsWith("/results")) return Response.json(replies.get(url.split("/").at(-2)!));
    return Response.json({ processing_status: "ended" });
  });
  vi.stubGlobal("fetch", api);
  expect(await worker(db, "poll")).toMatchObject({ submitted: 0 });
  expect(api).not.toHaveBeenCalled();
  blocked = false;
  expect(await worker(db, "poll")).toMatchObject({ submitted: 1, saved: 0 });
  expect(await worker(db, "poll")).toMatchObject({ submitted: 1, saved: 1 });
  expect(await worker(db, "poll")).toMatchObject({ submitted: 0, saved: 1 });
  expect(reserved).toEqual([base + "/structured", base + "/challenge"]);
  expect(job.challenge).toMatchObject({ run: { mode: "challenge", answer: { grade: "Moderate" } } });
  expect(ledger.every((x) => x.processed_at && x.settled_at)).toBe(true);
});
