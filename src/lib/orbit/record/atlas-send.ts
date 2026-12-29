/**
 * Taking corrections to Atlas, and writing down what Atlas decided (profile
 * redesign, step 7). Server only.
 *
 * SWITCHED OFF, AND UNPROVEN. Atlas has no way in for corrections yet: the
 * function and the narrow login this file expects are described in the
 * hand-off's Atlas prompt (part 2) and have not been built. Until they are,
 * `recordSendOn()` is false, nothing here opens a connection, and every
 * correction waits in Prospera's own table. The names marked "proposed"
 * below are to be agreed with Atlas when its half is built.
 *
 * What holds, on or off:
 *   - The outbox is the table itself (`store.ts`). A correction leaves it
 *     only when Atlas has confirmed it. One that could not be delivered
 *     stays, with the reason and the time of the next try, so none is lost
 *     when Atlas cannot be reached.
 *   - Each correction carries its own id from Prospera, so sending one
 *     twice changes nothing twice.
 *   - A correction that was sent and then undone is sent again as
 *     withdrawn.
 *   - This never uses the read-only login, and refuses to if it is given
 *     that login's address. The read-only login is not widened.
 *   - Nothing here is logged but counts. A value, a note and the address
 *     never are.
 *   - Matching is not involved. A correction reaches matching only by being
 *     accepted in Atlas and coming back in the daily copy.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";
import { z } from "zod";
import { redact } from "@/lib/atlas-share/reader";
import { RECORD_SEND_URL_ENV, recordSendOn } from "@/lib/orbit/record/on";
import { keepAtlasAnswer, markNotSent, markSent, readOutbox, type Outgoing } from "@/lib/orbit/record/store";

/** Proposed: the login Atlas makes for this, which can call the one function and do nothing else. */
export const ATLAS_INTAKE_USER = "prospera_corrections";
/** Proposed: the function Atlas offers. It takes one correction as JSON and answers with nothing. */
export const ATLAS_INTAKE_CALL = "select atlas_intake.add_correction($1::jsonb)";

const BATCH = 50;
const FIRST_WAIT_MS = 15 * 60_000;
const LONGEST_WAIT_MS = 24 * 60 * 60_000;

/** What Atlas receives for one correction (Atlas prompt, part 2, "What arrives"). */
export type AtlasCorrection = {
  /** Prospera's id for it. A repeat with the same id is harmless. */
  id: string;
  /** Atlas's own id for the person. */
  person_id: string;
  record_kind: "paper" | "grant" | "trial";
  /** The PubMed number, the award's key or the registry number. Null for a record to add. */
  record_key: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  note: string | null;
  created_at: string;
  /** Set when the person has undone it since it was sent. */
  withdrawn_at: string | null;
};

/** Delivers one correction, or throws. */
export type Transport = { send: (correction: AtlasCorrection) => Promise<void>; close: () => Promise<void> };

/** Pure. A correction as Atlas receives it. */
export function toAtlas(o: Outgoing, personId: string): AtlasCorrection {
  return { id: o.id, person_id: personId, record_kind: o.kind, record_key: o.key, field: o.field, old_value: o.oldValue, new_value: o.newValue, note: o.note, created_at: o.createdAt, withdrawn_at: o.withdraw ? o.undoneAt : null };
}

/** Pure. How long to wait before trying one again: fifteen minutes, doubling, a day at most. */
export function retryAfter(attempts: number, now: Date): Date {
  const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** Math.max(0, Math.min(attempts - 1, 12)));
  return new Date(now.getTime() + wait);
}

type Env = Record<string, string | undefined>;

/**
 * The real way in: one connection as the narrow login. Throws a message
 * with no part of the address in it. Refuses the read-only login, so that a
 * wrong setting can never turn the reader into a writer.
 */
export async function connectAtlasIntake(env: Env = process.env): Promise<Transport> {
  const raw = env[RECORD_SEND_URL_ENV]?.trim();
  if (!raw) throw new Error(`${RECORD_SEND_URL_ENV} is not set.`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${RECORD_SEND_URL_ENV} is not a usable address.`);
  }
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (user !== ATLAS_INTAKE_USER && !user.startsWith(`${ATLAS_INTAKE_USER}.`)) throw new Error(`${RECORD_SEND_URL_ENV} must use the login Atlas made for corrections. It names a different one, so nothing was sent.`);
  const secrets = [raw, password, url.password];
  const client = new pg.Client({ host: url.hostname, port: url.port ? Number(url.port) : 5432, user, password, database: decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres", ssl: { rejectUnauthorized: false }, application_name: "prospera-record-corrections", connectionTimeoutMillis: 15_000, query_timeout: 30_000 });
  client.on("error", () => undefined);
  try {
    await client.connect();
  } catch (e) {
    await client.end().catch(() => undefined);
    throw new Error(redact(`Atlas could not be reached: ${e instanceof Error ? e.message : String(e)}`, secrets));
  }
  return {
    send: async (correction) => {
      try {
        await client.query(ATLAS_INTAKE_CALL, [JSON.stringify(correction)]);
      } catch (e) {
        throw new Error(redact(`Atlas did not take it: ${e instanceof Error ? e.message : String(e)}`, secrets));
      }
    },
    close: () => client.end().catch(() => undefined),
  };
}

/** Atlas's own id for each of these people, from Prospera's copy of Atlas. A person Atlas does not hold is absent. */
async function atlasPeople(admin: SupabaseClient, investigatorIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!investigatorIds.length) return out;
  const { data, error } = await admin.from("atlas_people_summary").select("person_id, investigator_id").in("investigator_id", Array.from(new Set(investigatorIds)));
  if (error) return out;
  for (const r of (data ?? []) as Array<{ person_id: string | number; investigator_id: string | null }>) if (r.investigator_id) out.set(r.investigator_id, String(r.person_id));
  return out;
}

export type OutboxRun = { state: "off" } | { state: "unreachable"; waiting: number; why: string } | { state: "ran"; sent: number; withdrawn: number; kept: number };

/**
 * One pass over the outbox. With sending off it does nothing at all. With
 * it on, each waiting correction is tried once: delivered ones are marked
 * sent, and one that fails stays, with the reason and a later time to try
 * again. `connect` is a parameter so a test can stand in for Atlas.
 */
export async function runRecordOutbox(admin: SupabaseClient, opts: { on?: boolean; connect?: () => Promise<Transport>; now?: Date; limit?: number } = {}): Promise<OutboxRun> {
  if (!(opts.on ?? recordSendOn())) return { state: "off" };
  const now = opts.now ?? new Date();
  const waiting = await readOutbox(admin, { now, limit: opts.limit ?? BATCH });
  if (!waiting?.length) return { state: "ran", sent: 0, withdrawn: 0, kept: 0 };

  let transport: Transport;
  try {
    transport = await (opts.connect ?? connectAtlasIntake)();
  } catch (e) {
    // Atlas cannot be reached: every correction stays where it is, untouched, for the next pass.
    return { state: "unreachable", waiting: waiting.length, why: e instanceof Error ? e.message.slice(0, 200) : "Atlas could not be reached." };
  }

  const people = await atlasPeople(admin, waiting.map((w) => w.investigatorId));
  let sent = 0;
  let withdrawn = 0;
  let kept = 0;
  try {
    for (const w of waiting) {
      const personId = people.get(w.investigatorId);
      try {
        if (!personId) throw new Error("Atlas does not hold this person.");
        await transport.send(toAtlas(w, personId));
        await markSent(admin, { id: w.id, withdraw: w.withdraw, now });
        if (w.withdraw) withdrawn += 1;
        else sent += 1;
      } catch (e) {
        kept += 1;
        await markNotSent(admin, { id: w.id, attempts: w.attempts + 1, why: e instanceof Error ? e.message : "It could not be sent.", after: retryAfter(w.attempts + 1, now) });
      }
    }
  } finally {
    await transport.close();
  }
  return { state: "ran", sent, withdrawn, kept };
}

/** What Atlas says about one correction, as the share would give it back (Atlas prompt, part 2, "What goes back"). */
const decision = z.object({
  id: z.string().uuid(),
  status: z.enum(["accepted", "declined", "asked"]),
  reason: z.string().trim().max(2000).nullable().optional(),
  decided_at: z.string().min(10).nullable().optional(),
});

/**
 * Writes down what Atlas decided. Rows that are not in the expected shape
 * are left out and counted, never guessed at; a decision about a correction
 * Prospera never sent changes nothing.
 *
 * Not yet called by anything: the share has no such rows until its contract
 * gains them in a new minor version.
 */
export async function keepAtlasDecisions(admin: SupabaseClient, rows: readonly unknown[]): Promise<{ kept: number; skipped: number }> {
  let kept = 0;
  let skipped = 0;
  for (const raw of rows) {
    const parsed = decision.safeParse(raw);
    if (!parsed.success) {
      skipped += 1;
      continue;
    }
    await keepAtlasAnswer(admin, { id: parsed.data.id, answer: { status: parsed.data.status, reason: parsed.data.reason?.trim() || null, decidedAt: parsed.data.decided_at ?? null } });
    kept += 1;
  }
  return { kept, skipped };
}
