import { it, expect } from "vitest";
import { verifyScreen, screeningRequest } from "./eligibility";
import { screenedParams, screenedRow } from "./screened-batch";
import { instructions } from "./prompt";
import { tokenFor, openReview, start } from "./review";
import { reserveCost } from "./budget";
import { fitVerdicts, type VerdictInput } from "../verdicts";

const evidence = {
  case: "F1",
  title: "A targeted opportunity (R01)",
  notice: "PA-99-999",
  sponsor_document:
    "We seek studies of community outcomes. The principal investigator must hold an active qualifying grant at the time of application.",
  records: { P1: "A study of community outcomes" },
};
const awards = { A1: "Contact PI on award through 2025" };
const date = "2026-12-22";
const check = {
  requirement: "Active award",
  quote: "must hold an active qualifying grant",
  record_ids: ["A1"],
  evidence: "Previous award ended",
  gap: "Extension unverified",
  next_step: "Check award renewal with the grants office",
};
const screen = { request: "key", status: "Likely ineligible", career_timing: "", checks: [check] };
const answer = {
  grade: "Strong",
  eligibility: "unknown",
  record_ids: ["P1"],
  reason: "Prior work directly addresses outcomes",
  capability: "Community research",
  bridge: "Similar study",
  gap: "Confirm access",
  requirement: "Community outcomes",
  notice_quote: "We seek studies of community outcomes.",
};
const dossier = { ...evidence, records: { ...evidence.records, ...awards } };

it("binds checks to supplied quotes, investigator keys and the right request", () => {
  expect(verifyScreen(screen, "key", dossier).citations).toEqual(awards);
  expect(() => verifyScreen(screen, "other", dossier)).toThrow();
  for (const change of [
    { quote: "must hold an active grant" },
    { record_ids: ["G8"] },
    { record_ids: [] },
    { next_step: "None" },
  ]) {
    expect(() => verifyScreen({ ...screen, checks: [{ ...check, ...change }] }, "key", dossier)).toThrow();
  }
});
it("allows missing records for a specific verification and restricts the Parent K exception", () => {
  const missing = {
    ...screen,
    status: "Verification needed",
    checks: [{ ...check, record_ids: [], evidence: "No record of award" }],
  };
  expect(verifyScreen(missing, "key", dossier).citations).toEqual({});
  const timely = { ...screen, career_timing: "Documented current window", status: "Confirmed" };
  expect(() => verifyScreen(timely, "key", dossier)).toThrow();
  const career = { ...dossier, title: "Mentored award (Parent K23 Clinical Trial Required)" };
  expect(() => verifyScreen({ ...timely, status: "Likely eligible" }, "key", career)).toThrow();
  expect(verifyScreen(timely, "key", career).career_timing).toBe(timely.career_timing);
});
it("keeps an independent Strong rating with a blocking eligibility judgment", async () => {
  const token = await tokenFor({ mode: "direct", dossier: evidence }, instructions("direct"));
  const pair = { token, evidence, investigator_id: "p1", opportunity_id: "o1" };
  const params = await screenedParams(pair, awards, date);
  expect(reserveCost(JSON.stringify(params), true)).toBeGreaterThan(0);
  const payload = JSON.parse(params.messages[0].content);
  expect(payload.screening_request).toBe(await screeningRequest(token, awards, date));
  expect(params.output_config.format.schema.properties).toHaveProperty("screening");
  const body = {
    model: "claude-opus-5-6",
    stop_reason: "end_turn",
    usage: { input_tokens: 300, output_tokens: 180 },
    content: [
      {
        type: "text",
        text: JSON.stringify({
          ...answer,
          request: token,
          screening: { ...screen, request: payload.screening_request },
        }),
      },
    ],
  };
  const result = await screenedRow(pair, awards, date, body);
  expect(result.run.answer.grade).toBe("Strong");
  expect(result.screening.status).toBe("Likely ineligible");
  expect(result.screening.citations).toEqual(awards);
  expect(result.citations).toEqual(evidence.records);
  await openReview({ ...start(evidence), runs: [result.run] });
  await expect(screenedRow(pair, {}, date, body)).rejects.toThrow();
  await expect(screenedRow(pair, awards, "2026-12-23", body)).rejects.toThrow();
});
it("shows reviewed eligibility independently from legacy uncertainty", () => {
  const input = {
    row: { tier: "strong", components: { v3: { answer, status: "Confirmed" } } },
    audience: "strategist",
  } as unknown as VerdictInput;
  expect(fitVerdicts(input)).toMatchObject({
    label: "strong",
    eligibility: { tone: "ok", text: "Confirmed" },
  });
});
