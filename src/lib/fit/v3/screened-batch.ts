import { z } from "zod";
import { messageParams, parseResult } from "./claude";
import { screenSchema, screeningInstructions, screeningRequest, verifyScreen } from "./eligibility";
import type { Candidate } from "./candidates";
import { shapes } from "./review";
import { instructions } from "./prompt";
import { verifiedRow } from "./save";

// Keep the cohort key stable. The second key binds the time-sensitive award
// facts and eligibility protocol to the same investigator and sponsor document.
const system =
  instructions("direct")
    .replace("an incompatible restriction", "an incompatible scientific design")
    .replace(
      "Unknown eligibility is a separate finding. Label a confirmed exclusion Poor.",
      "Grade scientific fit independently of administrative eligibility. Never reduce a scientific grade for administrative reasons. In the legacy eligibility field use supported for Confirmed or Likely eligible, unknown otherwise. Use the separate screening for the full determination.",
    ) +
  "\nTreat today as the award review date. For screening only, copy screening_request into screening.request. Award keys starting with A belong only in screening, never in the scientific assessment.\n" +
  screeningInstructions;
const responseSchema = shapes.direct.extend({ request: z.string(), screening: screenSchema });
export async function screenedParams(p: Candidate, awards: Record<string, string>, date: string) {
  const params = await messageParams({ mode: "direct", dossier: p.evidence });
  const schema = z.toJSONSchema(responseSchema, {
    override: ({ jsonSchema }) => {
      for (const key of ["minLength", "maxLength", "minItems", "maxItems"]) delete jsonSchema[key];
    },
  });
  delete schema.$schema;
  const payload = JSON.parse(params.messages[0].content);
  if (payload.request !== p.token) throw Error("Stale scientific evidence");
  const screening_request = await screeningRequest(p.token, awards, date);
  return {
    ...params,
    system,
    max_tokens: 4800,
    messages: [
      { role: "user", content: JSON.stringify({ ...payload, screening_request, awards, today: date }) },
    ],
    output_config: { ...params.output_config, format: { type: "json_schema", schema } },
  };
}

const message = z
  .object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()) })
  .passthrough();
export async function screenedRow(p: Candidate, awards: Record<string, string>, date: string, body: unknown) {
  const result = message.parse(body);
  const blocks = result.content.filter((b) => b.type === "text");
  if (blocks.length !== 1 || !blocks[0].text) throw Error("Incomplete eligibility response");
  const { screening, ...answer } = responseSchema.parse(JSON.parse(blocks[0].text));
  const check = verifyScreen(screening, await screeningRequest(p.token, awards, date), {
    ...p.evidence,
    records: { ...p.evidence.records, ...awards },
  });
  blocks[0].text = JSON.stringify(answer);
  const parsed = await parseResult({ mode: "direct", dossier: p.evidence }, result);
  if (!parsed.ok || parsed.run.mode !== "direct" || parsed.run.answer.eligibility === "excluded")
    throw Error("Invalid independent assessment");
  const run = { ...parsed.run, batchInstructions: system };
  const row = await verifiedRow(p, run, false);
  return {
    ...row,
    screening: {
      ...check,
      source: "batch" as const,
      at: run.at,
      model: run.model,
      effort: run.effort,
      as_of: date,
    },
  };
}
