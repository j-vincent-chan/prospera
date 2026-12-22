import { z } from "zod";
import { dossier, normal, type Dossier } from "../v2/evidence";

export const protocol = "fit-v3-pilot.1";
export const grades = ["Strong", "Moderate", "Exploratory", "Poor"] as const;
export const modes = ["direct", "structured", "challenge"] as const;
export const focusAreas = [
  "Overall judgment",
  "Research design",
  "Transferable expertise",
  "Eligibility",
  "Missing evidence",
  "Finding 1",
  "Finding 2",
  "Finding 3",
  "Finding 4",
] as const;
const text = z.string().trim().min(1).max(1400);
const quote = text.refine((s) => {
  const n = normal(s).split(" ").length;
  return n >= 4;
});
const ids = z
  .array(z.string().min(1).max(91))
  .min(1)
  .max(3)
  .refine((a) => new Set(a).size === a.length);
const basic = z.strictObject({
  grade: z.enum(grades),
  eligibility: z.enum(["unknown", "supported", "excluded"]),
  capability: text,
  record_ids: ids,
  requirement: text,
  notice_quote: quote,
  bridge: text,
  gap: text,
  reason: text,
});
const detailed = basic.extend({
  design: text,
  confidence: z.enum(["Low", "Medium", "High"]),
  uncertainty: text,
  eligibility_reason: text,
  eligibility_quote: z.union([quote, z.literal("")]),
  boundary: text,
  would_change: text,
  next_step: text,
  evidence: z
    .array(z.strictObject({ finding: text, record_ids: ids, notice_quote: quote }))
    .min(1)
    .max(4),
});
const critic = detailed.extend({ counterargument: text, conclusion: text });
export const shapes = { direct: basic, structured: detailed, challenge: critic };
export type Mode = (typeof modes)[number];
export type Focus = (typeof focusAreas)[number];
export function validFocus(focus: Focus, count: number) {
  return !focus.startsWith("Finding ") || Number(focus.slice(8)) <= count;
}
export type Assessment = z.infer<typeof basic> | z.infer<typeof detailed> | z.infer<typeof critic>;
export const requestSchema = z.discriminatedUnion("mode", [
  z.strictObject({ dossier, mode: z.enum(["direct", "structured"]) }),
  z.strictObject({
    dossier,
    mode: z.literal("challenge"),
    prior: detailed,
    parent: z.string().regex(/^[0-9a-f]{24}$/),
    focus: z.enum(focusAreas),
  }),
]);
export type Request = z.infer<typeof requestSchema>;

export function verify(d: Dossier, a: Assessment) {
  const doc = normal(d.sponsor_document);
  function checkQuote(q: string) {
    if (!doc.includes(normal(q))) throw Error("A quotation did not match the announcement.");
  }
  function checkIds(list: string[]) {
    for (const id of list) if (!Object.hasOwn(d.records, id)) throw Error("A cited record is missing.");
  }
  checkQuote(a.notice_quote);
  checkIds(a.record_ids);
  if ("evidence" in a) {
    for (const item of a.evidence) {
      checkQuote(item.notice_quote);
      checkIds(item.record_ids);
    }
    if (a.eligibility_quote) checkQuote(a.eligibility_quote);
    else if (a.eligibility !== "unknown") throw Error("Missing eligibility citation.");
  }
}

const base = z.strictObject({
  at: z.iso.datetime(),
  requested: text,
  model: text,
  effort: text,
  instructions: z.string().min(1).max(12000),
  token: z.string().regex(/^[0-9a-f]{24}$/),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
});
export const runSchema = z.discriminatedUnion("mode", [
  base.extend({
    mode: z.literal("direct"),
    answer: basic,
    batchInstructions: z.string().min(1).max(12000).optional(),
  }),
  base.extend({ mode: z.literal("structured"), answer: detailed }),
  base.extend({
    mode: z.literal("challenge"),
    answer: critic,
    focus: z.enum(focusAreas),
    parent: z.string(),
  }),
]);
export type Run = z.infer<typeof runSchema>;
export type Action = (req: Request) => Promise<{ ok: true; run: Run } | { ok: false; error: string }>;
export const decisions = ["Unverified", "Eligible", "Excluded"] as const;
const override = z.strictObject({
  at: z.iso.datetime(),
  grade: z.enum(grades),
  reason: text,
  eligibility: z.enum(decisions),
  basedOn: z.number().int().nonnegative(),
});
const file = z.strictObject({
  version: z.literal(protocol),
  dossier,
  runs: z.array(runSchema).max(30),
  decisions: z.array(override).max(100),
});
export type Review = z.infer<typeof file>;
export function start(d: Dossier): Review {
  return { version: protocol, dossier: d, runs: [], decisions: [] };
}

// Only public evidence and (for a challenge) the selected AI opinion and focus.
// Never attach private case keys, strategist decisions or review notes.
export function evidenceFor(req: Request) {
  const { records, title, notice, sponsor_document } = req.dossier;
  return {
    records,
    title,
    notice,
    sponsor_document,
    ...(req.mode === "challenge" ? { prior: req.prior, focus: req.focus } : {}),
  };
}
export async function tokenFor(req: Request, instructions: string) {
  const data = JSON.stringify([protocol, req.mode, instructions, evidenceFor(req)]);
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(h).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function requestFor(review: Review, mode: Mode, focus: Focus = "Overall judgment"): Request {
  if (mode !== "challenge") return { mode, dossier: review.dossier };
  const prior = review.runs.findLast((r) => r.mode === "structured");
  if (!prior || prior.mode !== "structured") throw Error("Run the structured assessment first.");
  return { mode, dossier: review.dossier, prior: prior.answer, parent: prior.token, focus };
}
export async function openReview(value: unknown): Promise<Review> {
  const r = file.parse(value);
  const previous = start(r.dossier);
  for (const run of r.runs) {
    verify(r.dossier, run.answer);
    const req = requestFor(previous, run.mode, run.mode === "challenge" ? run.focus : undefined);
    if (req.mode === "challenge" && !validFocus(req.focus, req.prior.evidence.length))
      throw Error("Missing challenged finding.");
    if (run.token !== (await tokenFor(req, run.instructions)))
      throw Error("This assessment belongs to different evidence.");
    if (
      run.mode === "challenge" &&
      previous.runs.findLast((item) => item.mode === "structured")?.token !== run.parent
    )
      throw Error("Mismatched challenge.");
    previous.runs.push(run);
  }
  for (const decision of r.decisions) if (!r.runs[decision.basedOn]) throw Error("Missing assessed version.");
  return r;
}
