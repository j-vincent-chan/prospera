import { instructions, outputSchema } from "./prompt";
import { type Request, type Run, evidenceFor, tokenFor, runSchema, verify } from "./review";

export const browserModel = "Claude Opus 5.6";
export async function browserPrompt(req: Request) {
  const system = instructions(req.mode);
  const token = await tokenFor(req, system);
  const prompt = [
    system,
    "Use no external sources or tools. Return one JSON object satisfying the schema. No Markdown.",
    "Response schema",
    JSON.stringify(outputSchema(req.mode)),
    "Evidence",
    JSON.stringify({ request: token, ...evidenceFor(req) }),
  ].join("\n");
  return { token, prompt };
}
export async function acceptBrowser(
  req: Request,
  raw: string,
  model: string,
  effort = "medium",
  at = new Date().toISOString(),
): Promise<Run> {
  const { token } = await browserPrompt(req);
  const body = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = JSON.parse(body.replace(/[“”]/g, '"'));
  }
  const { request, ...answer } = parsed;
  if (request !== token) throw Error("Check which prompt Claude answered.");
  const run = runSchema.parse({
    mode: req.mode,
    answer,
    token,
    requested: browserModel,
    model,
    effort,
    at,
    instructions: instructions(req.mode),
    inputTokens: null,
    outputTokens: null,
    ...(req.mode === "challenge" ? { focus: req.focus, parent: req.parent } : {}),
  });
  verify(req.dossier, run.answer);
  return run;
}
