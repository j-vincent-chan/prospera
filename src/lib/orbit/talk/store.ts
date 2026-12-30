/**
 * The two tables of messages and shared checklists (investigator plan,
 * step 9). Server only, with the service-role client: neither has a policy.
 *
 * This is the only file that names them, and a test keeps it so
 * (`private-boundary.test.ts`). What holds here:
 *   - Every read and write names the office, and it comes from the caller's
 *     session. A person's own pages also name the person, who comes from
 *     their account. Nobody else's conversation can be reached.
 *   - Nothing here logs what was written.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { NO_TALK, type MessageFact, type Side, type Talk, type TaskFact } from "@/lib/orbit/talk/model";

const MESSAGES = "investigator_messages";
const TASKS = "investigator_tasks";
const MISSING = /investigator_messages|investigator_tasks|schema cache|does not exist|PGRST205|42P01/i;
/** The most rows of each read at once, the latest first. */
const MOST = 1000;

export type Whose = { teamId: string; investigatorId: string };
export type About = Whose & { opportunityId: string };

type MessageRow = { id: string; investigator_id: string; opportunity_id: string; from_side: Side; author_name: string | null; to_name: string | null; body: string; created_at: string; settled_at: string | null };
type TaskRow = { id: string; investigator_id: string; opportunity_id: string; from_side: Side; author_name: string | null; body: string; created_at: string; done_at: string | null; done_by: string | null };

const message = (r: MessageRow): MessageFact => ({ id: r.id, investigatorId: r.investigator_id, opportunityId: r.opportunity_id, side: r.from_side, author: r.author_name, to: r.to_name, body: r.body, at: r.created_at, settledAt: r.settled_at });
const task = (r: TaskRow): TaskFact => ({ id: r.id, investigatorId: r.investigator_id, opportunityId: r.opportunity_id, side: r.from_side, author: r.author_name, body: r.body, at: r.created_at, doneAt: r.done_at, doneBy: r.done_by });

/** What one office and one person wrote, or, with no person named, what the office and everyone did. */
export async function readTalk(admin: SupabaseClient, whose: { teamId: string; investigatorId?: string }): Promise<Talk> {
  let messages = admin.from(MESSAGES).select("id, investigator_id, opportunity_id, from_side, author_name, to_name, body, created_at, settled_at").eq("team_id", whose.teamId);
  let tasks = admin.from(TASKS).select("id, investigator_id, opportunity_id, from_side, author_name, body, created_at, done_at, done_by").eq("team_id", whose.teamId);
  if (whose.investigatorId) {
    messages = messages.eq("investigator_id", whose.investigatorId);
    tasks = tasks.eq("investigator_id", whose.investigatorId);
  }
  const [m, t] = await Promise.all([messages.order("created_at", { ascending: false }).limit(MOST), tasks.order("created_at", { ascending: false }).limit(MOST)]);
  const error = m.error ?? t.error;
  if (error) return MISSING.test(`${error.message} ${error.code ?? ""}`) ? NO_TALK : { ...NO_TALK, state: "unread" };
  return { state: "ready", messages: ((m.data ?? []) as MessageRow[]).map(message), tasks: ((t.data ?? []) as TaskRow[]).map(task) };
}

export async function addMessage(admin: SupabaseClient, about: About, m: { side: Side; authorId: string | null; author: string | null; to: string | null; body: string }): Promise<boolean> {
  const { error } = await admin.from(MESSAGES).insert({ team_id: about.teamId, investigator_id: about.investigatorId, opportunity_id: about.opportunityId, from_side: m.side, author_id: m.authorId, author_name: m.author, to_name: m.to, body: m.body, created_at: new Date().toISOString(), settled_at: null });
  return !error;
}

/** "No answer needed", said by the side that received it. False where there is no such message for them. */
export async function settleMessage(admin: SupabaseClient, whose: Whose, id: string, by: Side): Promise<boolean> {
  const { data, error } = await admin.from(MESSAGES).update({ settled_at: new Date().toISOString() }).eq("id", id).eq("team_id", whose.teamId).eq("investigator_id", whose.investigatorId).eq("from_side", by === "office" ? "investigator" : "office").select("id");
  return !error && Boolean((data as unknown[] | null)?.length);
}

export async function addTask(admin: SupabaseClient, about: About, t: { side: Side; author: string | null; body: string }): Promise<boolean> {
  const { error } = await admin.from(TASKS).insert({ team_id: about.teamId, investigator_id: about.investigatorId, opportunity_id: about.opportunityId, from_side: t.side, author_name: t.author, body: t.body, created_at: new Date().toISOString(), done_at: null, done_by: null });
  return !error;
}

export async function tickTask(admin: SupabaseClient, whose: Whose, id: string, done: boolean, by: string | null): Promise<boolean> {
  const { data, error } = await admin.from(TASKS).update({ done_at: done ? new Date().toISOString() : null, done_by: done ? by : null }).eq("id", id).eq("team_id", whose.teamId).eq("investigator_id", whose.investigatorId).select("id");
  return !error && Boolean((data as unknown[] | null)?.length);
}

/** Only the side that added it takes it away. */
export async function removeTask(admin: SupabaseClient, whose: Whose, id: string, side: Side): Promise<boolean> {
  const { data, error } = await admin.from(TASKS).delete().eq("id", id).eq("team_id", whose.teamId).eq("investigator_id", whose.investigatorId).eq("from_side", side).select("id");
  return !error && Boolean((data as unknown[] | null)?.length);
}
