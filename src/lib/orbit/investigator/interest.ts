/**
 * "I'm interested", said by an investigator about a notice they found by
 * searching from their own page (spec section 11, plan PR 10). Server only.
 *
 * It is written where Outreach and Discover already keep a person's place
 * on a notice: the office's item for the notice (made if there is none) and
 * the person's row on it, with `origin = 'investigator'` and the status an
 * "Interested" answer always writes. No second kind of record is made, so
 * the office sees it on Today, on the Outreach board and on the notice, as
 * it sees every answer.
 *
 * The person and the office come from the link the caller already resolved.
 * The same press twice changes nothing the second time.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Answer } from "@/lib/orbit/investigator/model";
import { ORBIT_ALL } from "@/lib/orbit/paths";

export const SEARCH_SOURCE = "investigator_search";
const STATUS: Record<Answer, "replied_interested" | "replied_not_now" | "declined"> = { interested: "replied_interested", not_now: "replied_not_now", not_for_me: "declined" };
const WORD: Record<Answer, string> = { interested: "Interested", not_now: "Not now", not_for_me: "Not for me" };

export type InterestResult = { ok: true; itemId: string; recipientId: string; changed: boolean } | { ok: false; error: string };

type Place = { id: string; status: string; removed_at: string | null; origin: string | null };

/** Tells the office, best effort. */
async function tell(admin: SupabaseClient, input: { teamId: string; key: string; subject: string; text: string; href: string }): Promise<void> {
  try {
    const { notifyImmediate } = await import("@/lib/notifications/digest");
    await notifyImmediate(admin, { teamId: input.teamId, eventType: "pi_reply", key: input.key, subject: input.subject, text: input.text, href: input.href });
  } catch {
    // Notifications are best-effort.
  }
}

export async function recordSearchInterest(
  admin: SupabaseClient,
  input: { teamId: string; investigatorId: string; opportunityId: string; personName: string; noticeTitle: string; now?: Date },
): Promise<InterestResult> {
  const now = (input.now ?? new Date()).toISOString();

  // The office's item for the notice: the one Outreach uses, or a new one nobody owns yet.
  const found = await admin.from("outreach_items").select("id").eq("team_id", input.teamId).eq("opportunity_id", input.opportunityId).limit(1);
  if (found.error) return { ok: false, error: found.error.message };
  let itemId: string;
  const existing = ((found.data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
  if (existing) itemId = existing;
  else {
    const made = await admin.from("outreach_items").insert({ team_id: input.teamId, opportunity_id: input.opportunityId }).select("id").maybeSingle();
    const id = (made.data as { id: string } | null)?.id ?? null;
    if (made.error || !id) return { ok: false, error: made.error?.message ?? "no item" };
    itemId = id;
  }

  const have = await admin.from("outreach_recipients").select("id, status, removed_at, origin").eq("item_id", itemId).eq("kind", "person").eq("investigator_id", input.investigatorId).limit(1);
  if (have.error) return { ok: false, error: have.error.message };
  const place = ((have.data ?? []) as Place[])[0] ?? null;

  let recipientId: string;
  if (place && !place.removed_at && place.status === "replied_interested") return { ok: true, itemId, recipientId: place.id, changed: false };
  if (place) {
    const { error } = await admin.from("outreach_recipients").update({ removed_at: null, removed_by: null, origin: "investigator", status: "replied_interested", replied_at: now, reply_note: null, reply_source: SEARCH_SOURCE }).eq("id", place.id);
    if (error) return { ok: false, error: error.message };
    recipientId = place.id;
  } else {
    const made = await admin.from("outreach_recipients").insert({ item_id: itemId, kind: "person", investigator_id: input.investigatorId, origin: "investigator", status: "replied_interested", replied_at: now, reply_source: SEARCH_SOURCE }).select("id").maybeSingle();
    const id = (made.data as { id: string } | null)?.id ?? null;
    if (made.error || !id) return { ok: false, error: made.error?.message ?? "no row" };
    recipientId = id;
  }

  await admin.from("outreach_activity").insert({ item_id: itemId, team_id: input.teamId, actor_id: null, actor_name: input.personName, kind: "reply", text: "said they are interested, after searching from their own page", payload: { response: "interested", source: SEARCH_SOURCE } });
  await admin.from("outreach_items").update({ last_activity_at: now }).eq("id", itemId);
  await tell(admin, {
    teamId: input.teamId,
    key: `orbit_search_interest:${recipientId}:${now}`,
    subject: `${input.personName} is interested in ${input.noticeTitle}`,
    text: `${input.personName} found ${input.noticeTitle} by searching from their own page and said they are interested. Nobody had written to them about it.`,
    href: ORBIT_ALL,
  });
  return { ok: true, itemId, recipientId, changed: true };
}

/** A change of answer on something they asked about themselves. The office was told of the interest, so it is told of the change. */
export async function changeAskedAnswer(
  admin: SupabaseClient,
  input: { teamId: string; recipientId: string; itemId: string; answer: Answer; note: string | null; personName: string; noticeTitle: string; now?: Date },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const now = (input.now ?? new Date()).toISOString();
  const note = input.answer === "interested" ? null : input.note?.trim().slice(0, 500) || null;
  const { error } = await admin.from("outreach_recipients").update({ status: STATUS[input.answer], replied_at: now, reply_note: note, reply_source: SEARCH_SOURCE }).eq("id", input.recipientId).eq("origin", "investigator");
  if (error) return { ok: false, error: error.message };
  await admin.from("outreach_activity").insert({ item_id: input.itemId, team_id: input.teamId, actor_id: null, actor_name: input.personName, kind: "reply", text: `changed their answer to ${WORD[input.answer]} from their own page${note ? ` · “${note.slice(0, 120)}”` : ""}`, payload: { response: input.answer, source: SEARCH_SOURCE } });
  await admin.from("outreach_items").update({ last_activity_at: now }).eq("id", input.itemId);
  await tell(admin, {
    teamId: input.teamId,
    key: `orbit_search_interest:${input.recipientId}:${now}`,
    subject: `${input.personName} changed their answer to ${WORD[input.answer]}`,
    text: `${input.personName} changed their answer on ${input.noticeTitle} to ${WORD[input.answer]}, from their own page${note ? `: “${note.slice(0, 200)}”` : ""}.`,
    href: ORBIT_ALL,
  });
  return { ok: true };
}
