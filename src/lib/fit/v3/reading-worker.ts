/**
 * Readings written automatically, through the paid Message Batches route.
 *
 * Off unless two server settings are both present:
 *
 *   FIT_V3_READING_MODEL        one of the models priced in `TARIFF`
 *   FIT_V3_READING_MONTHLY_USD  the most this step may commit in a month
 *
 * With either one missing nothing is sent and nothing is spent. Readings can
 * always be written free through browser chats instead
 * (`scripts/fit-v3-readings.ts`); this route is for the trickle of new and
 * changed assessments, so nobody has to run that by hand.
 *
 * What it does, once an hour, from the Fit-v3 worker:
 *
 *   - `poll`: takes back any finished batch, checks each reply exactly as a
 *     browser reply is checked (`acceptReading`), and saves the ones that pass.
 *     Each request's ledger row then says what became of it (`outcome`):
 *     "saved", or the one sentence that says why not.
 *     It runs whether or not the step is switched on, so a reply already paid
 *     for is not lost when the step is switched off.
 *   - `submit`: finds close fits and worth-checking pairs that a notice page
 *     lists and that have no reading for the answer on file, and sends one
 *     request each, at batch (half) price. Only when switched on.
 *
 * Guards on cost:
 *
 *   - Only pairs a notice page lists. Possible leads are left out: they are
 *     most of the volume and show only for a viewer who asks for them.
 *   - One attempt for each answer. The ledger's unique job key is the pair and
 *     the answer's own key, so a reply that fails a check is not paid for
 *     twice; that pair goes on showing the assessment as it did before.
 *   - Every request is reserved in the matching ledger first, under the same
 *     lock as grading, against this step's own monthly amount and the
 *     matching budget's ceiling (`fit_v3_reserve_reading`).
 *
 * A request holds what a browser request holds: the answer, the records it
 * cites and the notice's title. No name and no notice text.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { resultTable } from "../flag";
import { readingInput, readingInstructions, readingSchema, type Reading, type StoredAnswer } from "./reader";
import { acceptReading, readingKey, readingRow } from "./readings";

/** List price in USD for a million tokens, input then output. A batch is half. Also microdollars for one token. */
export const TARIFF: Record<string, { name: string; input: number; output: number }> = {
  "claude-opus-5-6": { name: "Claude Opus 5.6", input: 4, output: 20 },
  "claude-sonnet-5-6": { name: "Claude Sonnet 5.6", input: 2, output: 10 },
  "claude-haiku-5-5": { name: "Claude Haiku 5.5", input: 0.1, output: 0.5 },
};
/** Room for the reply and the thinking before it. A reply is about 1,500 tokens. */
const MAX_TOKENS = 6000;
/** The effort the readings were tried at in the browser ("Medium"). */
const EFFORT = "medium";
/** At most this many requests in one hourly run. */
const PER_RUN = 32;
const KEY = "reading/";

export type ReadingSettings = { model: string; cap: number };

/** Pure. The step's settings, or null when it is switched off. `cap` is in microdollars. */
export function readingSettings(env: Record<string, string | undefined> = process.env): ReadingSettings | null {
  const model = env.FIT_V3_READING_MODEL?.trim();
  const usd = Number(env.FIT_V3_READING_MONTHLY_USD?.trim());
  if (!model || !TARIFF[model] || !Number.isFinite(usd) || usd <= 0) return null;
  return { model, cap: Math.round(usd * 1_000_000) };
}

/** Pure. One request: the instructions, then the answer and its cited records. The reply's shape is enforced by the schema. */
export function readingParams(model: string, answer: StoredAnswer, citations: Record<string, string>, noticeTitle: string) {
  return {
    model,
    system: readingInstructions,
    max_tokens: MAX_TOKENS,
    messages: [{ role: "user", content: JSON.stringify(readingInput(readingKey(answer, citations), answer, citations, noticeTitle)) }],
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: readingSchema() } },
  };
}

/** Pure. Microdollars to hold for one request: twice the batch price, on an upper bound of its size. */
export function reserveReadingCost(payload: string) {
  const { model, max_tokens } = JSON.parse(payload) as { model: string; max_tokens: number };
  const t = TARIFF[model];
  if (!t || !Number.isSafeInteger(max_tokens) || max_tokens < 1) throw Error("Unknown tariff");
  return Math.ceil((Buffer.byteLength(payload) + 4096) * t.input + max_tokens * t.output);
}

const tokens = z.number().int().nonnegative();
const message = z.object({
  model: z.string().trim().min(1),
  stop_reason: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  usage: z.object({ input_tokens: tokens, output_tokens: tokens, cache_creation_input_tokens: z.literal(0).nullish(), cache_read_input_tokens: z.literal(0).nullish() }),
});

/** Pure. Microdollars a finished batch request cost, priced by the model the receipt names, or null when the receipt cannot be read or names a model with no price here (the hold then stays). */
export function readingCost(body: unknown) {
  const parsed = message.safeParse(body);
  const t = parsed.success ? TARIFF[parsed.data.model] : undefined;
  if (!parsed.success || !t) return null;
  const u = parsed.data.usage;
  return Math.ceil((u.input_tokens * t.input + u.output_tokens * t.output) / 2);
}

/** Pure. The reading in a finished request, checked against the answer it was written from. Throws when it may not be used. */
export function readingFromMessage(answer: StoredAnswer, citations: Record<string, string>, body: unknown): Reading {
  const m = message.parse(body);
  const blocks = m.content.filter((b) => b.type === "text");
  if (m.stop_reason !== "end_turn") throw Error("The request did not finish normally" + (/^[a-z_]{1,40}$/.test(m.stop_reason) ? " (" + m.stop_reason + ")" : "") + ".");
  if (blocks.length !== 1 || !blocks[0].text) throw Error("The request did not finish with one answer.");
  return acceptReading(answer, citations, blocks[0].text);
}

/** The outcome recorded for a reply that was saved. */
export const SAVED = "saved";

/**
 * Pure. Why a reply may not be used, as one fixed sentence for the ledger.
 * A check's own message is such a sentence. A shape error names the field and
 * the kind of fault only, never a value, so nothing from a reading is kept.
 */
export function refusalReason(e: unknown) {
  if (e instanceof z.ZodError) {
    const first = e.issues[0];
    return ("The reply is not in the expected shape" + (first ? " (" + (first.path.join(".") || "reply") + ": " + first.code + ")" : "") + ".").slice(0, 200);
  }
  if (e instanceof SyntaxError) return "The reply is not valid JSON.";
  return e instanceof Error && e.message ? e.message.slice(0, 200) : "The reply could not be checked.";
}

/** Pure. Why a request that did not succeed has no reply: the kind of failure only. */
export function failureReason(result: { type?: unknown; error?: { error?: { type?: unknown } } } | null | undefined) {
  const kind = typeof result?.type === "string" ? result.type : "unknown";
  if (kind === "expired") return "The request expired before it was answered.";
  if (kind === "canceled") return "The request was cancelled.";
  const why = result?.error?.error?.type;
  return "The request failed" + (typeof why === "string" && /^[a-z_]{1,60}$/.test(why) ? " (" + why + ")" : "") + ".";
}

export const readingJob = (p: { investigator_id: string; opportunity_id: string }, of: string) => KEY + [p.investigator_id, p.opportunity_id, of].join("/");
/** Pure. A ledger row is this step's when its job key says so. The grading poll leaves those alone. */
export const isReadingJob = (key: string | null | undefined) => Boolean(key?.startsWith(KEY));
const jobParts = z.tuple([z.string().uuid(), z.string().uuid(), z.string().regex(/^[0-9a-f]{24}$/)]);

type Api = (path: string, body?: string) => Promise<Response>;
type Row = { investigator_id: string; opportunity_id: string; tier: string; components: unknown };

/** The answer on file for one pair, while a notice page lists it at a grade a reading is written for. */
async function listedAnswer(db: SupabaseClient, p: { investigator_id: string; opportunity_id: string }) {
  const { data, error } = await db.from(resultTable("fit-v3")).select("investigator_id, opportunity_id, tier, components").eq("investigator_id", p.investigator_id).eq("opportunity_id", p.opportunity_id).in("tier", ["strong", "moderate"]).maybeSingle();
  if (error) throw Error("Cannot read the answer on file");
  const v = ((data as Row | null)?.components as { v3?: { answer?: StoredAnswer; citations?: Record<string, string> } } | null)?.v3;
  // A reading is written for the grade on show. A person's ruling can differ from the answer's own grade, and then there is none.
  if (!data || !v?.answer || typeof v.answer.grade !== "string" || v.answer.grade.toLowerCase() !== data.tier) return null;
  return { answer: v.answer, citations: v.citations ?? {} };
}

/** Every row of a read, a thousand at a time: the database returns no more than that in one answer. */
async function every<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw Error("Cannot read the pairs that need a reading");
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

async function settle(db: SupabaseClient, id: string, body: unknown) {
  const actual = readingCost(body);
  if (actual === null) return; // unreadable receipt or an unpriced model: keep the full hold
  const { error } = await db.from("fit_v3_ledger").update({ actual, settled_at: new Date().toISOString() }).eq("id", id).is("actual", null);
  if (error) throw Error("Reading budget reconciliation failed");
}

async function poll(db: SupabaseClient, api: Api) {
  const { data, error } = await db.from("fit_v3_ledger").select("id,job_key,batch_id").like("job_key", KEY + "%").not("batch_id", "is", null).is("processed_at", null).order("created_at").limit(500);
  if (error) throw Error("Cannot read pending reading batches");
  let saved = 0,
    left = 0;
  const reasons: Record<string, number> = {};
  for (const batch of new Set(data.map((r) => String(r.batch_id)))) {
    const state = await (await api("/" + batch)).json();
    if (state.processing_status !== "ended") continue;
    const lines = (await (await api("/" + batch + "/results")).text()).trim().split("\n");
    for (const line of lines) {
      const { custom_id, result } = JSON.parse(line);
      const item = data.find((r) => r.id === custom_id && r.batch_id === batch);
      if (!item) continue;
      // One fixed sentence for the ledger: "saved", or why this reply was not.
      let outcome: string;
      if (result.type !== "succeeded") outcome = failureReason(result);
      else {
        await settle(db, item.id, result.message);
        const parts = jobParts.safeParse(String(item.job_key).slice(KEY.length).split("/"));
        if (!parts.success) outcome = "The job key cannot be read.";
        else {
          const [investigator_id, opportunity_id, of] = parts.data;
          const pair = { investigator_id, opportunity_id };
          // A failed read is not an outcome: it stops here, and the next run takes this reply back again.
          const now = await listedAnswer(db, pair);
          if (!now) outcome = "The pair is no longer listed at a grade a reading is written for.";
          // The answer may have changed while the batch ran. A reading of the old one is not saved.
          else if (readingKey(now.answer, now.citations) !== of) outcome = "The assessment changed before the reply came back.";
          else {
            let text: Reading | null = null;
            try {
              text = readingFromMessage(now.answer, now.citations, result.message);
              outcome = SAVED;
            } catch (e) {
              outcome = refusalReason(e); // failed a check: the pair goes on showing the assessment
            }
            if (text) {
              const wrote = String(result.message.model);
              const up = await db.from("fit_v3_readings").upsert(readingRow(pair, now.answer, now.citations, text, (TARIFF[wrote]?.name ?? wrote) + " (automatic)"), { onConflict: "investigator_id,opportunity_id" });
              if (up.error) throw Error("Could not save a reading");
            }
          }
        }
      }
      if (outcome === SAVED) saved++;
      else {
        left++;
        reasons[outcome] = (reasons[outcome] ?? 0) + 1;
      }
      const done = await db.from("fit_v3_ledger").update({ processed_at: new Date().toISOString(), outcome }).eq("id", item.id);
      if (done.error) throw Error("Unable to finalize a reading batch item");
    }
  }
  return { saved, left, ...(left ? { reasons } : {}) };
}

async function submit(db: SupabaseClient, api: Api, { model, cap }: ReadingSettings) {
  const started = Date.now();
  // The light columns first: which listed pairs have no reading, or one older than the answer, and have not been tried since the answer was written.
  const [listed, gone, have, tried] = await Promise.all([
    every<{ investigator_id: string; opportunity_id: string; computed_at: string | null }>((a, b) => db.from(resultTable("fit-v3")).select("investigator_id, opportunity_id, computed_at").in("tier", ["strong", "moderate"]).order("opportunity_id").order("investigator_id").range(a, b)),
    every<{ id: string }>((a, b) => db.from("investigators").select("id").not("archived_at", "is", null).order("id").range(a, b)),
    every<{ investigator_id: string; opportunity_id: string; of: string; at: string }>((a, b) => db.from("fit_v3_readings").select("investigator_id, opportunity_id, of, at").order("opportunity_id").order("investigator_id").range(a, b)),
    every<{ job_key: string; created_at: string }>((a, b) => db.from("fit_v3_ledger").select("job_key, created_at").like("job_key", KEY + "%").order("id").range(a, b)),
  ]);
  const archived = new Set(gone.map((r) => r.id));
  const pairOf = (r: { investigator_id: string; opportunity_id: string }) => r.investigator_id + " " + r.opportunity_id;
  const onFile = new Map(have.map((r) => [pairOf(r), r] as const));
  const attempted = new Set(tried.map((r) => r.job_key));
  const lastTry = new Map<string, number>();
  for (const r of tried) {
    const [investigator_id, opportunity_id] = r.job_key.slice(KEY.length).split("/");
    const k = pairOf({ investigator_id, opportunity_id });
    lastTry.set(k, Math.max(lastTry.get(k) ?? 0, Date.parse(r.created_at)));
  }
  const want = listed.filter((r) => {
    const written = r.computed_at ? Date.parse(r.computed_at) : 0;
    const reading = onFile.get(pairOf(r));
    if (archived.has(r.investigator_id) || (lastTry.get(pairOf(r)) ?? 0) > written) return false;
    return !reading || Date.parse(reading.at) < written;
  });

  const requests: { custom_id: string; params: unknown }[] = [];
  const titles = new Map<string, string>();
  for (const p of want) {
    if (requests.length >= PER_RUN || Date.now() - started > 60000) break;
    const now = await listedAnswer(db, p).catch(() => null);
    if (!now) continue;
    const of = readingKey(now.answer, now.citations);
    const job = readingJob(p, of);
    if (onFile.get(pairOf(p))?.of === of || attempted.has(job)) continue;
    if (!titles.has(p.opportunity_id)) {
      const t = await db.from("funding_opportunities").select("title").eq("id", p.opportunity_id).maybeSingle();
      if (t.error) throw Error("Cannot read a notice title");
      titles.set(p.opportunity_id, String(t.data?.title ?? ""));
    }
    const params = readingParams(model, now.answer, now.citations, titles.get(p.opportunity_id)!);
    const { data, error } = await db.rpc("fit_v3_reserve_reading", { amount: reserveReadingCost(JSON.stringify(params)), job, cap });
    // With nothing reserved yet a failure is reported. After that, what is reserved is still sent, so no hold is left without a request.
    if (error && !requests.length) throw Error("Unable to reserve the reading budget");
    // No ticket: the month's amount is committed, or this answer has been tried. Stop either way; the next run looks again.
    if (error || typeof data !== "string") break;
    requests.push({ custom_id: data, params });
  }
  if (!requests.length) return { submitted: 0 };
  // As in grading: never retry a submission with an ambiguous outcome. Its holds stay in the ledger until reconciled.
  const response = await api("", JSON.stringify({ requests }));
  const batch = z.string().regex(/^msgbatch_[a-zA-Z0-9_-]+$/).parse((await response.json()).id);
  const linked = await db.from("fit_v3_ledger").update({ batch_id: batch }).in("id", requests.map((r) => r.custom_id)).select("id");
  if (linked.error || linked.data.length !== requests.length) throw Error("Reading batch needs reconciliation: " + batch);
  return { submitted: requests.length };
}

/** One hourly pass. Returns what it did, or why it did nothing. Called by the Fit-v3 worker, which has already checked production, the key and the engine. */
export async function readings(db: SupabaseClient, api: Api) {
  const taken = await poll(db, api);
  const settings = readingSettings();
  if (!settings) return { ...taken, skipped: "Automatic readings are switched off" };
  return { ...taken, ...(await submit(db, api, settings)) };
}
