import { z } from "zod";
import { anthropicRequest, CLAUDE_EFFORT, CLAUDE_MODEL } from "../anthropic";
import {
  evidenceFor,
  requestSchema,
  runSchema,
  tokenFor,
  validFocus,
  verify,
  type Action,
  type Request,
} from "./review";

import { instructions, outputSchema } from "./prompt";
export { instructions, outputSchema } from "./prompt";
const message = z.object({
  model: z.string().trim().min(1),
  stop_reason: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }).optional(),
});
const fail = (error: string) => ({ ok: false as const, error });
export const assess: Action = async (input) => {
  if (Buffer.byteLength(JSON.stringify(input) ?? "") > 512 * 1024)
    return fail("The evidence exceeds the 512 KiB request limit.");
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid evidence or review request.");
  const req = parsed.data;
  const { mode, dossier } = req;
  if (mode === "challenge") {
    if (!validFocus(req.focus, req.prior.evidence.length)) return fail("Missing challenged finding.");
    try {
      verify(dossier, req.prior);
    } catch {
      return fail("Check the earlier citations before requesting a second review.");
    }
  }
  const params = await messageParams(req);
  const result = await anthropicRequest(JSON.stringify(params));
  if (!result.ok) return result;
  return parseResult(req, result.body);
};

export async function messageParams(req: Request) {
  const { mode } = req;
  const system = instructions(mode);
  const token = await tokenFor(req, system);
  return {
    model: CLAUDE_MODEL,
    system,
    max_tokens: mode === "direct" ? 3000 : 6000,
    messages: [{ role: "user", content: JSON.stringify({ request: token, ...evidenceFor(req) }) }],
    output_config: { effort: CLAUDE_EFFORT, format: { type: "json_schema", schema: outputSchema(mode) } },
  };
}
export async function parseResult(req: Request, body: unknown) {
  const { mode, dossier } = req;
  const system = instructions(mode);
  const token = await tokenFor(req, system);
  const parsedMessage = message.safeParse(body);
  if (!parsedMessage.success) return fail("Claude returned an unreadable response.");
  const { model, stop_reason, content, usage } = parsedMessage.data;
  const blocks = content.filter((b) => b.type === "text");
  if (stop_reason !== "end_turn" || blocks.length !== 1 || !blocks[0].text)
    return fail(
      stop_reason === "refusal"
        ? "Claude declined this assessment."
        : "Claude did not complete an assessment. No partial grade was used.",
    );
  try {
    const { request, ...answer } = JSON.parse(blocks[0].text);
    if (request !== token) return fail("The response belongs to a different request.");
    const run = runSchema.parse({
      mode,
      token,
      answer,
      at: new Date().toISOString(),
      instructions: system,
      requested: CLAUDE_MODEL,
      model,
      effort: CLAUDE_EFFORT,
      inputTokens: usage?.input_tokens ?? null,
      outputTokens: usage?.output_tokens ?? null,
      ...(mode === "challenge" ? { focus: req.focus, parent: req.parent } : {}),
    });
    verify(dossier, run.answer);
    return { ok: true as const, run };
  } catch (err) {
    if (err instanceof z.ZodError)
      return fail(
        "Claude returned an invalid assessment. Check the field " + err.issues[0]?.path.join(".") + ".",
      );
    return fail("Claude’s answer failed a record, quotation or format check. No grade was saved.");
  }
}
