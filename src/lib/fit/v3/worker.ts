import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadPair } from "../v2/load";
import { inventory, candidates } from "./candidates";
import { jobRef, save } from "./save";
import { screenedParams, screenedRow } from "./screened-batch";
import { awardRecords } from "./eligibility";
import { production, readBudget, reserve, settle } from "./budget";
import { loadCronFitEngine } from "../flag";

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
  const first = await db
    .from("fit_v3_jobs")
    .select("created_at")
    .eq("initial", true)
    .order("created_at")
    .limit(1)
    .single();
  if (first.error || !first.data.created_at) throw Error("Browser cohort missing");
  const rows = await candidates(await inventory(db, undefined, first.data.created_at));
  const { data, error } = await db.rpc("fit_v3_sync", { items: rows.map(jobRef), bootstrap: false });
  if (error || data !== rows.length) throw Error("Could not synchronize the Fit-v3 inventory");
  const index = new Map(rows.map((p) => [[p.investigator_id, p.opportunity_id, p.token].join("/"), p]));
  const requests = [];
  const awards = new Map<string, Record<string, string>>();
  const started = Date.now();
  for (let offset = 0; Date.now() - started < 90000 && requests.length < 64; offset += 250) {
    const pending = await db
      .from("fit_v3_jobs")
      .select("investigator_id,opportunity_id,token")
      .eq("active", true)
      .eq("initial", false)
      .is("run", null)
      .order("priority", { ascending: false })
      .order("created_at")
      .order("token")
      .range(offset, offset + 249);
    if (pending.error) throw Error("Cannot load pending candidates");
    for (const row of pending.data) {
      const key = [row.investigator_id, row.opportunity_id, row.token].join("/");
      const pair = index.get(key);
      if (!pair) continue;
      if (!awards.has(pair.investigator_id))
        awards.set(pair.investigator_id, await awardRecords(db, pair.investigator_id));
      const params = await screenedParams(
        pair,
        awards.get(pair.investigator_id)!,
        new Date().toISOString().slice(0, 10),
      );
      const id = await reserve(db, JSON.stringify(params), key);
      if (id) requests.push({ custom_id: id, params });
      if (requests.length >= 64 || Date.now() - started >= 90000) break;
    }
    if (pending.data.length < 250) break;
  }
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
  const { data, error } = await db
    .from("fit_v3_ledger")
    .select("id,job_key,batch_id,created_at")
    .not("batch_id", "is", null)
    .is("processed_at", null)
    .order("created_at")
    .limit(500);
  if (error) throw Error("Cannot read pending batches");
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
        const [investigator_id, opportunity_id, token] = item.job_key.split("/");
        const { evidence } = await loadPair(db, investigator_id, opportunity_id);
        const awards = await awardRecords(db, investigator_id);
        const row = await screenedRow(
          { investigator_id, opportunity_id, token, evidence },
          awards,
          item.created_at.slice(0, 10),
          result.message,
        ).catch(() => null);
        if (row) saved += await save(db, [row], false);
        else invalid++;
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
  return mode === "poll" ? poll(db) : submit(db);
}
