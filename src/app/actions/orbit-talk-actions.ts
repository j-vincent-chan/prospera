"use server";

/**
 * Messages between an investigator and their office, and the checklist they
 * share on a pursuit (investigator plan, step 9).
 *
 * `person` says which side is writing. `OWN_ACCOUNT` is the investigator,
 * taken from the session and never from the request, and a personal link's
 * token is the investigator that link was made for. Anything else names the
 * investigator a member of the office is writing to, and the office is the
 * member's own.
 *
 * What is written from a personal link carries that beside the name: whoever
 * holds the link can write, so the office is told how it came.
 *
 *   - The person writes about a notice on their own pages, worked out again
 *     here, or one they and the office have already written about.
 *   - The office writes only to someone with pages here, so that no message
 *     is sent where nobody can read it, and only about a notice that person
 *     has a place on, or one already written about.
 *   - The office is told by email that a message has come, once a day for
 *     each conversation, through the setting that covers answers. The email
 *     does not carry what was written. The person is sent no email.
 *   - Nothing that was written is logged.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { placeOf } from "@/lib/orbit/investigator/me-pursuits";
import { investigatorV2On, redesignedFor } from "@/lib/orbit/investigator/redesign-on";
import { peopleWithPages } from "@/lib/orbit/links/account";
import { openPages } from "@/lib/orbit/links/open";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import { heldBy, strategistOf, type Side } from "@/lib/orbit/talk/model";
import { addMessage, addTask, readTalk, removeTask, settleMessage, tickTask, type Whose } from "@/lib/orbit/talk/store";
import { MESSAGE_MAX, messagesHref, TASK_MAX, TASKS_MAX, fromLink } from "@/lib/orbit/talk/words";

type Result = { ok: true } | { ok: false; error: string };
type Writer = { admin: SupabaseClient; whose: Whose; side: Side; authorId: string | null; author: string | null };

const INVALID = "That could not be opened. Nothing was sent.";
const NOT_SENT = "Your message could not be sent. Please try again.";
const NOT_SAVED = "That could not be saved. Please try again.";

const uuid = z.string().uuid();
const link = z.string().regex(TOKEN_SHAPE);
const person = z.union([z.literal(OWN_ACCOUNT), link, uuid]);

async function writerOf(who: z.infer<typeof person>): Promise<Writer | null> {
  const byLink = TOKEN_SHAPE.test(who);
  if (byLink || who === OWN_ACCOUNT) {
    const opened = redesignedFor(who) ? await openPages(who) : null;
    if (!opened) return null;
    const { data } = await opened.admin.from("investigators").select("full_name").eq("id", opened.link.investigatorId).maybeSingle();
    const name = (data as { full_name: string } | null)?.full_name ?? null;
    return { admin: opened.admin, whose: { teamId: opened.link.teamId, investigatorId: opened.link.investigatorId }, side: "investigator", authorId: null, author: name && byLink ? fromLink(name) : name };
  }
  if (!investigatorV2On()) return null;
  const guard = await requireOrbit("member");
  if (!guard.ok) return null;
  return { admin: guard.admin, whose: { teamId: guard.actor.teamId, investigatorId: who }, side: "office", authorId: guard.actor.userId, author: guard.actor.fullName ?? null };
}

/** The person's own pages, or, for the office, the same without a private answer. */
const factsFor = (w: Writer) => (w.side === "office" ? loadInvestigatorFacts(w.admin, w.whose, isoToday(), { own: false, kept: true }) : loadInvestigatorFacts(w.admin, w.whose, isoToday(), { kept: true }));

const refresh = (w: Writer, opportunityId?: string) => {
  for (const p of [...TODAY_PATHS, "/orbit/messages", "/orbit/pipeline", ...(opportunityId ? [`/orbit/opportunities/${opportunityId}`] : [])]) revalidatePath(p);
};

const sendInput = z.object({ person, opportunityId: uuid, body: z.string().trim().min(1).max(MESSAGE_MAX) });
const send = orbitAction(async (input: z.input<typeof sendInput>): Promise<Result> => {
  const parsed = sendInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Write a message of up to ${MESSAGE_MAX.toLocaleString("en-US")} characters.` };
  const { opportunityId, body } = parsed.data;
  const w = await writerOf(parsed.data.person);
  if (!w) return { ok: false, error: INVALID };

  const talk = await readTalk(w.admin, w.whose);
  if (talk.state !== "ready") return { ok: false, error: NOT_SENT };
  const begun = talk.messages.some((m) => m.opportunityId === opportunityId);

  if (w.side === "office") {
    if (!(await peopleWithPages(w.admin, w.whose.teamId)).has(w.whose.investigatorId)) return { ok: false, error: "They do not have pages in Prospera, so they could not read it. Write to them by email instead." };
    if (!begun) {
      const { data } = await w.admin.from("outreach_recipients").select("id, outreach_items!inner(team_id, opportunity_id)").eq("investigator_id", w.whose.investigatorId).eq("outreach_items.team_id", w.whose.teamId).eq("outreach_items.opportunity_id", opportunityId).is("removed_at", null).limit(1);
      if (!((data ?? []) as unknown[]).length) return { ok: false, error: "They have no place on that opportunity. Nothing was sent." };
    }
    if (!(await addMessage(w.admin, { ...w.whose, opportunityId }, { side: "office", authorId: w.authorId, author: w.author, to: null, body }))) return { ok: false, error: NOT_SENT };
    refresh(w, opportunityId);
    return { ok: true };
  }

  const facts = await factsFor(w);
  const card = facts ? heldBy(facts, opportunityId) : null;
  if (!facts || (!card && !begun)) return { ok: false, error: "That opportunity is not on your page any more. Nothing was sent." };
  if (!(await addMessage(w.admin, { ...w.whose, opportunityId }, { side: "investigator", authorId: null, author: w.author, to: strategistOf(card), body }))) return { ok: false, error: NOT_SENT };
  try {
    const { notifyImmediate } = await import("@/lib/notifications/digest");
    const about = card ? ` about ${card.notice.title}` : "";
    await notifyImmediate(w.admin, {
      teamId: w.whose.teamId,
      eventType: "pi_reply",
      key: `orbit_message:${w.whose.investigatorId}:${opportunityId}:${isoToday()}`,
      subject: `${facts.person.name} wrote to your office${about}`,
      text: `${w.author ?? facts.person.name} wrote to ${facts.office}${about}. Read it and answer in Prospera. A reply to this email does not reach them.`,
      href: messagesHref(w.whose.investigatorId, opportunityId),
    });
  } catch {
    // Notifications are best-effort.
  }
  refresh(w, opportunityId);
  return { ok: true };
});
export async function sendMessageAction(input: z.input<typeof sendInput>): Promise<Result | FixturesResult> {
  return send(input);
}

const settleInput = z.object({ person, messageId: uuid });
/** The latest message needs no answer. It leaves the list of what waits, and the other side is not told. */
const settle = orbitAction(async (input: z.input<typeof settleInput>): Promise<Result> => {
  const parsed = settleInput.safeParse(input);
  const w = parsed.success ? await writerOf(parsed.data.person) : null;
  if (!parsed.success || !w || !(await settleMessage(w.admin, w.whose, parsed.data.messageId, w.side))) return { ok: false, error: NOT_SAVED };
  refresh(w);
  return { ok: true };
});
export async function settleMessageAction(input: z.input<typeof settleInput>): Promise<Result | FixturesResult> {
  return settle(input);
}

const taskInput = z.object({ person, opportunityId: uuid, body: z.string().trim().min(1).max(TASK_MAX) });
const add = orbitAction(async (input: z.input<typeof taskInput>): Promise<Result> => {
  const parsed = taskInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Write it in up to ${TASK_MAX} characters.` };
  const { opportunityId, body } = parsed.data;
  const w = await writerOf(parsed.data.person);
  if (!w) return { ok: false, error: NOT_SAVED };
  if (w.side === "office" && !(await peopleWithPages(w.admin, w.whose.teamId)).has(w.whose.investigatorId)) return { ok: false, error: "They do not have pages in Prospera, so they could not see it. Nothing was added." };
  const [facts, talk] = await Promise.all([factsFor(w), readTalk(w.admin, w.whose)]);
  const card = facts ? heldBy(facts, opportunityId) : null;
  if (!card || placeOf(card) !== "yes") return { ok: false, error: w.side === "office" ? "This is not under their Pursuits yet. A checklist can be shared once they say they are interested." : "A checklist is kept on what you said you are interested in. Nothing was added." };
  if (talk.state !== "ready") return { ok: false, error: NOT_SAVED };
  if (talk.tasks.filter((t) => t.opportunityId === opportunityId).length >= TASKS_MAX) return { ok: false, error: `A checklist holds ${TASKS_MAX} things. Remove one first.` };
  if (!(await addTask(w.admin, { ...w.whose, opportunityId }, { side: w.side, author: w.author, body }))) return { ok: false, error: NOT_SAVED };
  refresh(w, opportunityId);
  return { ok: true };
});
export async function addTaskAction(input: z.input<typeof taskInput>): Promise<Result | FixturesResult> {
  return add(input);
}

const tickInput = z.object({ person, taskId: uuid, done: z.boolean() });
const tick = orbitAction(async (input: z.input<typeof tickInput>): Promise<Result> => {
  const parsed = tickInput.safeParse(input);
  const w = parsed.success ? await writerOf(parsed.data.person) : null;
  if (!parsed.success || !w || !(await tickTask(w.admin, w.whose, parsed.data.taskId, parsed.data.done, w.author))) return { ok: false, error: NOT_SAVED };
  refresh(w);
  return { ok: true };
});
export async function tickTaskAction(input: z.input<typeof tickInput>): Promise<Result | FixturesResult> {
  return tick(input);
}

const removeInput = z.object({ person, taskId: uuid });
const remove = orbitAction(async (input: z.input<typeof removeInput>): Promise<Result> => {
  const parsed = removeInput.safeParse(input);
  const w = parsed.success ? await writerOf(parsed.data.person) : null;
  if (!parsed.success || !w || !(await removeTask(w.admin, w.whose, parsed.data.taskId, w.side))) return { ok: false, error: NOT_SAVED };
  refresh(w);
  return { ok: true };
});
export async function removeTaskAction(input: z.input<typeof removeInput>): Promise<Result | FixturesResult> {
  return remove(input);
}
