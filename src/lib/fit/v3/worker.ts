import type { SupabaseClient } from "@supabase/supabase-js";
import { isoToday } from "../../funding-opportunities/receipt-cycles";
import { z } from "zod";
import { loadPair } from "../v2/load";
import { inventory, candidates } from "./candidates";
import { jobRef, save, verifiedRow } from "./save";
import { screenedParams, screenedRow } from "./screened-batch";
import { awardRecords } from "./eligibility";
import { production, readBudget, reserve, settle } from "./budget";
import { messageParams, parseResult } from "./claude";
import { nextRequest, verifiedStage, type Stage } from "./stages";
import { loadCronFitEngine } from "../flag";
import { isReadingJob, readings } from "./reading-worker";

const batchID = z.string().regex(/^msgbatch_[a-zA-Z0-9_-]+$/);
async function api(path: string, body?: string) {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!production() || !key) throw Error("Production matching not configured");
  const response = await fetch("https://api.anthropic.com/v1/messages/batches" + path, {
    method: body ? "POST" : "GET",
    body,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(45000),
    headers: { "anthropic-version": "2026-10-21", "x-api-key": key, "content-type": "application/json" },
  });
  if (!response.ok) throw Error("Batch request failed: " + response.status);
  return response;
}

async function submit(db: SupabaseClient) {
  const rows = await candidates(await inventory(db, "automatic"));
  const { data, error } = await db.rpc("fit_v3_sync", { items: rows.map(jobRef), bootstrap: false });
  if (error || data !== rows.length) throw Error("Could not synchronize the Fit-v3 inventory");
  const index = new Map(rows.map((p) => [[p.investigator_id, p.opportunity_id, p.token].join("/"), p]));
  const requests = [];
  const awards = new Map<string, Record<string, string>>();
  const started = Date.now();
  const pending = await db
    .from("fit_v3_next")
    .select("job_key,investigator_id,opportunity_id,token")
    .eq("stage", "direct")
    .order("priority", { ascending: false })
    .order("created_at")
    .order("token")
    .limit(250);
  if (pending.error) throw Error("Cannot load pending candidates");
  for (const row of pending.data) {
    const key = [row.investigator_id, row.opportunity_id, row.token].join("/");
    const pair = index.get(key);
    if (!pair) continue;
    if (!awards.has(pair.investigator_id))
      awards.set(pair.investigator_id, await awardRecords(db, pair.investigator_id));
    const params = await screenedParams(pair, awards.get(pair.investigator_id)!, isoToday());
    const id = await reserve(db, JSON.stringify(params), key);
    if (id) requests.push({ custom_id: id, params });
    if (requests.length >= 64 || Date.now() - started >= 90000) break;
  }
  return sendBatch(db, requests);
}

async function followup(
  db: SupabaseClient,
  investigator_id: string,
  opportunity_id: string,
  token: string,
  stage: Stage,
) {
  const { data, error } = await db
    .from("fit_v3_jobs")
    .select("run,structured")
    .eq("investigator_id", investigator_id)
    .eq("opportunity_id", opportunity_id)
    .eq("token", token)
    .eq("initial", false)
    .eq("active", true)
    .maybeSingle();
  if (error) throw Error("Review history unavailable");
  if (!data?.run || !["Strong", "Moderate"].includes(data.run.answer.grade)) return null;
  // A withdrawn notice or an archived investigator must not stall other pairs.
  const loaded = await loadPair(db, investigator_id, opportunity_id).catch(() => null);
  if (!loaded) return null;
  const { evidence } = loaded;
  const pair = { investigator_id, opportunity_id, token, evidence };
  const prior = stage === "challenge" ? data.structured?.run : undefined;
  if (stage === "challenge" && !prior) return null;
  try {
    await verifiedRow(pair, data.run, false);
    if (prior) await verifiedStage(pair, prior);
  } catch {
    return null;
  }
  return { pair, prior, req: nextRequest(pair, prior) };
}

// The hourly poll advances only already-rated, non-launch jobs. Recheck
// evidence before reserving, and again before accepting either follow-up.
async function advance(db: SupabaseClient) {
  const pending = await db
    .from("fit_v3_next")
    .select("investigator_id,opportunity_id,token,job_key,stage")
    .in("stage", ["structured", "challenge"])
    .order("priority", { ascending: false })
    .order("stage")
    .order("created_at")
    .order("token")
    .limit(64);
  if (pending.error) throw Error("Cannot read follow-up queue");
  const requests = [];
  const start = Date.now();
  for (const row of pending.data) {
    if (Date.now() - start > 85000) break;
    const task = await followup(db, row.investigator_id, row.opportunity_id, row.token, row.stage);
    if (!task) continue;
    const params = await messageParams(task.req);
    const id = await reserve(db, JSON.stringify(params), row.job_key);
    if (id) requests.push({ custom_id: id, params });
  }
  return sendBatch(db, requests);
}

async function sendBatch(db: SupabaseClient, requests: { custom_id: string; params: unknown }[]) {
  if (!requests.length) return { submitted: 0 };
  // Never retry a submission with an ambiguous network outcome. Its holds
  // and job keys stay in the ledger until the provider outcome is reconciled.
  const response = await api("", JSON.stringify({ requests }));
  const batch = batchID.parse((await response.json()).id);
  const linked = await db
    .from("fit_v3_ledger")
    .update({ batch_id: batch })
    .in(
      "id",
      requests.map((r) => r.custom_id),
    )
    .select("id");
  if (linked.error || linked.data.length !== requests.length)
    throw Error("Batch needs reconciliation: " + batch);
  return { submitted: requests.length };
}

async function poll(db: SupabaseClient) {
  const pending = await db
    .from("fit_v3_ledger")
    .select("id,job_key,batch_id,created_at")
    .not("batch_id", "is", null)
    .is("processed_at", null)
    .order("created_at")
    .limit(500);
  if (pending.error) throw Error("Cannot read pending batches");
  // A reading's batch is taken back by `reading-worker.ts`. Its job key is not a grading job's.
  const data = pending.data.filter((r) => !isReadingJob(r.job_key));
  let saved = 0,
    invalid = 0;
  for (const batch of new Set(data.map((r) => batchID.parse(r.batch_id)))) {
    const state = await (await api("/" + batch)).json();
    if (state.processing_status !== "ended") continue;
    const lines = (await (await api("/" + batch + "/results")).text()).trim().split("\n");
    for (const line of lines) {
      const { custom_id, result } = JSON.parse(line);
      const item = data.find((r) => r.id === custom_id && r.batch_id === batch);
      if (!item) continue;
      if (result.type === "succeeded") {
        await settle(db, item.id, result.message, true);
        const [investigator_id, opportunity_id, token, stage] = item.job_key.split("/");
        if (stage === "structured" || stage === "challenge") {
          const task = await followup(db, investigator_id, opportunity_id, token, stage);
          const parsed = task && (await parseResult(task.req, result.message));
          if (task && parsed?.ok) {
            const checked = await verifiedStage(task.pair, parsed.run, task.prior);
            const { data: n, error } = await db.rpc("fit_v3_save_stages", {
              items: [{ ...jobRef(task.pair), [stage]: checked }],
              browser_only: false,
            });
            if (error || n !== 1) throw Error("Could not save follow-up");
            saved++;
          } else invalid++;
        } else {
          const { evidence } = await loadPair(db, investigator_id, opportunity_id);
          const awards = await awardRecords(db, investigator_id);
          const row = await screenedRow(
            { investigator_id, opportunity_id, token, evidence },
            awards,
            isoToday(new Date(item.created_at)),
            result.message,
          ).catch(() => null);
          if (row) saved += await save(db, [row], false);
          else invalid++;
        }
      } else invalid++;
      const completed = await db
        .from("fit_v3_ledger")
        .update({ processed_at: new Date().toISOString() })
        .eq("id", item.id);
      if (completed.error) throw Error("Unable to finalize batch item");
    }
  }
  return { saved, invalid };
}
export async function worker(db: SupabaseClient, mode: "poll" | "submit") {
  if (!production() || !process.env.ANTHROPIC_API_KEY?.trim())
    return { skipped: "Production only or key unavailable" };
  if ((await loadCronFitEngine(db)) !== "fit-v3" || !(await readBudget(db))?.ready)
    return { skipped: "Browser import or activation pending" };
  if (mode === "submit") return submit(db);
  const result = await poll(db);
  const advanced = await advance(db);
  // Readings come last and may not fail the grading run.
  const read = await readings(db, api).catch(() => ({ error: "Check the reading batches." }));
  return { ...result, ...advanced, readings: read };
}
