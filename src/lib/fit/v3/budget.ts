import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createServiceRoleClient } from "../../supabase/admin-service";

export const production = () => process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production";
const budget = z.object({
  spent: z.number(),
  held: z.number(),
  ready: z.boolean(),
  total: z.number(),
  done: z.number(),
  pending: z.number(),
});
export async function readBudget(db = createServiceRoleClient()) {
  if (!db) return null;
  const { data, error } = await db.rpc("fit_v3_budget");
  const parsed = budget.safeParse(data);
  return error || !parsed.success ? null : parsed.data;
}
// Microdollars. Text-only, fixed schema, standard inference. Reserve at twice
// list rates with a byte upper bound and ample framing/schema allowance.
export function reserveCost(payload: string, batch: boolean) {
  const { model, max_tokens } = JSON.parse(payload);
  if (model !== "claude-opus-5-6" || !Number.isSafeInteger(max_tokens) || max_tokens < 1)
    throw Error("Unknown tariff");
  return (Buffer.byteLength(payload) + 16384) * (batch ? 4 : 8) + max_tokens * (batch ? 20 : 40);
}
const tokens = z.number().int().nonnegative();
const receipt = z.object({
  model: z.literal("claude-opus-5-6"),
  usage: z.object({
    input_tokens: tokens,
    output_tokens: tokens,
    cache_creation_input_tokens: z.literal(0).nullish(),
    cache_read_input_tokens: z.literal(0).nullish(),
  }),
});
export function usageCost(body: unknown, batch: boolean) {
  const parsed = receipt.safeParse(body);
  if (!parsed.success) return null;
  const u = parsed.data.usage;
  return u.input_tokens * (batch ? 2 : 4) + u.output_tokens * (batch ? 10 : 20);
}
export async function reserve(db: SupabaseClient, payload: string, job: string | null) {
  if (!production()) return null;
  const { data, error } = await db.rpc("fit_v3_reserve", { amount: reserveCost(payload, !!job), job });
  if (error) throw Error("Unable to reserve matching budget");
  return typeof data === "string" ? data : null;
}
export async function settle(db: SupabaseClient, id: string, body: unknown, batch: boolean) {
  const actual = usageCost(body, batch);
  if (actual === null) return; // incomplete receipt or model switch: keep the full hold
  const { error } = await db
    .from("fit_v3_ledger")
    .update({ actual, settled_at: new Date().toISOString() })
    .eq("id", id)
    .is("actual", null);
  if (error) throw Error("Matching budget reconciliation failed");
}
