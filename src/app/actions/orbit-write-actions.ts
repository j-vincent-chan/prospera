"use server";

/**
 * Writing to people from Orbit (spec §6; live map, "Writing").
 *
 * There is one sender, the classic one. Every message here goes through
 * `sendOutreachAction`, so the same checks run (do not contact, the team's
 * limit for the quarter, a missing address), the same records are written
 * (one message, one row per recipient, the notice's activity) and Discover
 * and Outreach are revalidated as they are from the classic screens. Orbit
 * adds no second message, match or pursuit record.
 *
 * What these actions add on top is the order of things, and three refusals:
 *
 *   - the composer is rebuilt from the stored records at the moment of
 *     sending. If anyone's place on the notice has changed since the panel
 *     opened, nothing is sent and the strategist is told to open it again.
 *     That is what stops a message written as a first note from going to
 *     someone who has answered in the meantime;
 *   - a first message or a nudge needs the line about why for each person.
 *     The sender would otherwise fill in a stock sentence, and Orbit never
 *     sends that;
 *   - `sendFollowUpAction` is the only way to write to someone who has
 *     answered. It sends as a follow-up, which keeps their status and the
 *     day they answered (live map, trap 1).
 *
 * A first contact made outside Prospera (the strategist's own email, a call)
 * is recorded here too, because it stands where a first message would: the
 * person moves to Asked, and nothing is sent.
 *
 * Nothing here sends on its own: each send action is called from the
 * composer's Send button, after the full message has been on screen.
 *
 * Every write is wrapped with `orbitAction` (fixtures mode answers and
 * stops, before any session is read) and passes `requireOrbit`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordReplyAction, sendOutreachAction } from "@/app/actions/outreach-actions";
import { markContactedOutsideAction, setMatchNextStepAction, undoContactedOutsideAction } from "@/app/actions/outreach-match-actions";
import { decideMatchAction } from "@/app/actions/review-actions";
import { getOrbitContext } from "@/lib/orbit/context";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import { firstNameOf } from "@/lib/orbit/talk/words";
import { matchState } from "@/lib/orbit/state";
import { loadComposer, loadWriteFacts } from "@/lib/orbit/write/load";
import { writeStanding } from "@/lib/orbit/write/mode";
import { buildComposer, MAX_PEOPLE, type Composer } from "@/lib/orbit/write/model";
import { assembleBody } from "@/lib/outreach/beats";
import { OUTSIDE_WAYS } from "@/lib/outreach/outside-contact";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
export type SentResult = Result<{ sent: number; failed: Array<{ name: string; error: string }> }>;

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const AGAIN = "Open it again to see where things stand.";
/** What the classic board shows beside the day the strategist chose. */
const LOOK_AGAIN = "Look again";

function revalidateOrbit(opportunityId: string) {
  revalidatePath(`/orbit/opportunities/${opportunityId}`);
  revalidatePath("/orbit/opportunities");
  for (const path of TODAY_PATHS) revalidatePath(path);
}

// ---------------------------------------------------------------------------
// Opening the composer (a read)
// ---------------------------------------------------------------------------

const openInput = z.object({ opportunityId: uuid, people: z.array(uuid).min(1).max(MAX_PEOPLE * 3) });

/** What the composer shows for these people on this notice. Reads only; in fixtures mode the answer is invented. */
export async function openComposerAction(input: z.input<typeof openInput>): Promise<Result<{ composer: Composer }>> {
  const parsed = openInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose who to write to." };
  if (!orbitFixtures()) {
    const guard = await requireOrbit("member");
    if (!guard.ok) return guard;
  }
  try {
    const composer = await loadComposer(await getOrbitContext(), parsed.data);
    return composer ? { ok: true, composer } : { ok: false, error: "That opportunity could not be opened." };
  } catch (e) {
    console.warn(`[orbit:write] open: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, error: "The message could not be prepared. Try again." };
  }
}

// ---------------------------------------------------------------------------
// What both sends share
// ---------------------------------------------------------------------------

type Guard = Extract<Awaited<ReturnType<typeof requireOrbit>>, { ok: true }>;
type RecipientRow = { id: string; item_id: string; investigator_id: string | null; status: string };

/** Each person's place on this notice in Outreach, read at the moment of sending. Where a notice has two items, the one the page showed wins. */
async function recipientsOf(guard: Guard, opportunityId: string, investigatorIds: string[], shown: ReadonlyMap<string, string>): Promise<Map<string, RecipientRow>> {
  const { data, error } = await guard.admin
    .from("outreach_recipients")
    .select("id, item_id, investigator_id, status, outreach_items!inner(team_id, opportunity_id)")
    .eq("outreach_items.team_id", guard.actor.teamId)
    .eq("outreach_items.opportunity_id", opportunityId)
    .eq("kind", "person")
    .is("removed_at", null)
    .in("investigator_id", investigatorIds);
  if (error) throw new Error(error.message);
  const out = new Map<string, RecipientRow>();
  for (const r of (data ?? []) as RecipientRow[]) {
    if (!r.investigator_id) continue;
    if (!out.has(r.investigator_id) || shown.get(r.investigator_id) === r.id) out.set(r.investigator_id, r);
  }
  return out;
}

/** The day to look again, kept on the match as the classic board keeps a next step. Only when the strategist chose a day of their own. */
async function keepLookAgain(recipientIds: string[], date: string | null): Promise<void> {
  if (!date) return;
  for (const recipientId of recipientIds) await setMatchNextStepAction({ recipientId, text: LOOK_AGAIN, date });
}

// ---------------------------------------------------------------------------
// A first message, or a nudge
// ---------------------------------------------------------------------------

const line = (max: number) => z.string().trim().max(max);
const messageInput = z.object({
  opportunityId: uuid,
  mode: z.enum(["first", "nudge"]),
  people: z.array(z.object({ investigatorId: uuid, why: line(400) })).min(1).max(MAX_PEOPLE),
  subject: line(400),
  relevant: line(4000),
  know: line(4000),
  next: line(4000),
  /** A day the strategist chose themself. Null leaves the team's usual reply window to do its work. */
  lookAgain: day.nullable(),
});

const sendMessage = orbitAction(async (input: z.input<typeof messageInput>): Promise<SentResult> => {
  const parsed = messageInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The message could not be read." };
  const v = parsed.data;
  if (!v.subject) return { ok: false, error: "The message needs a subject." };
  if (!v.relevant || !v.next) return { ok: false, error: "The message needs its opening and its closing line." };
  if (v.people.some((p) => !p.why)) return { ok: false, error: "Write the line about why for each person first." };
  const ids = v.people.map((p) => p.investigatorId);
  if (new Set(ids).size !== ids.length) return { ok: false, error: "The message could not be read." };

  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const context = await getOrbitContext();
  if (v.lookAgain && v.lookAgain < context.today) return { ok: false, error: "The day to look again has passed. Choose another." };

  // The records as they stand now, not as they stood when the panel opened.
  const facts = await loadWriteFacts(context, { opportunityId: v.opportunityId, people: ids });
  if (!facts) return { ok: false, error: "That opportunity could not be opened." };
  const composer = buildComposer(facts);
  const out = composer.leftOut[0];
  if (out) return { ok: false, error: `Nothing was sent. ${out.name}: ${out.reason}` };
  if (composer.mode !== v.mode || composer.people.length !== ids.length) return { ok: false, error: `Nothing was sent, because something changed while this was open. ${AGAIN}` };

  // Someone with no place on the notice yet is shortlisted first, as in Discover: that is what queues them in Outreach.
  for (const p of composer.people.filter((x) => x.shortlists)) {
    const label = facts.page.people.find((x) => x.id === p.id)?.label ?? null;
    const res = await decideMatchAction({ opportunityId: v.opportunityId, investigatorId: p.id, status: "confirmed", label });
    if (!res.ok) return { ok: false, error: `Nothing was sent. ${p.name} could not be shortlisted: ${res.error}` };
  }

  const shown = new Map(facts.page.people.flatMap((p) => (p.recipient && !p.recipient.removedAt ? [[p.id, p.recipient.id] as const] : [])));
  let recipients: Map<string, RecipientRow>;
  try {
    recipients = await recipientsOf(guard, v.opportunityId, ids, shown);
  } catch {
    return { ok: false, error: "Nothing was sent. The records could not be read. Try again." };
  }
  const expected = v.mode === "first" ? "selected" : "contacted";
  const moved = composer.people.find((p) => recipients.get(p.id)?.status !== expected);
  if (moved) {
    revalidateOrbit(v.opportunityId);
    return { ok: false, error: `Nothing was sent, because ${moved.firstName}’s place on this notice changed while this was open. ${AGAIN}` };
  }

  // One classic send for each Outreach item. A notice has one, except where an old duplicate exists.
  const why = new Map(v.people.map((p) => [p.investigatorId, p.why]));
  const byItem = new Map<string, RecipientRow[]>();
  for (const p of composer.people) {
    const r = recipients.get(p.id)!;
    byItem.set(r.item_id, [...(byItem.get(r.item_id) ?? []), r]);
  }
  const parts = { relevant: v.relevant, know: v.know, next: v.next };
  const body = assembleBody(parts, facts.sender.signoff);
  let sent = 0;
  const failed: Array<{ name: string; error: string }> = [];
  const reached: string[] = [];
  let refusal: string | null = null;
  for (const [itemId, rows] of byItem) {
    const res = await sendOutreachAction({ itemId, subject: v.subject, body, mode: "personalized", recipientIds: rows.map((r) => r.id), hooks: Object.fromEntries(rows.map((r) => [r.id, why.get(r.investigator_id!)!])), email: parts });
    if (!res.ok) {
      refusal = res.error;
      continue;
    }
    sent += res.sent;
    failed.push(...res.failed);
    const missed = new Set(res.failed.map((f) => f.name));
    reached.push(...rows.filter((r) => !missed.has(composer.people.find((p) => p.id === r.investigator_id)?.name ?? "")).map((r) => r.id));
  }
  revalidateOrbit(v.opportunityId);
  if (!sent && refusal) return { ok: false, error: refusal };
  await keepLookAgain(reached, v.lookAgain);
  return { ok: true, sent, failed: refusal ? [...failed, { name: "Some messages", error: refusal }] : failed };
});

/**
 * Sends a first message, or a nudge, to the people named: the designed email
 * with its two answer buttons, one message each. Someone new is shortlisted
 * on the way. Afterwards each person stands at Asked.
 */
export async function sendMessageAction(input: z.input<typeof messageInput>): Promise<SentResult | FixturesResult> {
  return sendMessage(input);
}

// ---------------------------------------------------------------------------
// A reply to someone who has answered
// ---------------------------------------------------------------------------

const followUpInput = z.object({ opportunityId: uuid, investigatorId: uuid, subject: line(400), body: z.string().max(20_000), lookAgain: day.nullable() });

const sendFollowUp = orbitAction(async (input: z.input<typeof followUpInput>): Promise<SentResult> => {
  const parsed = followUpInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The message could not be read." };
  const v = parsed.data;
  const text = v.body.trim();
  if (!v.subject) return { ok: false, error: "The message needs a subject." };
  if (!text) return { ok: false, error: "Write your reply first." };

  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const context = await getOrbitContext();
  if (v.lookAgain && v.lookAgain < context.today) return { ok: false, error: "The day to look again has passed. Choose another." };

  const facts = await loadWriteFacts(context, { opportunityId: v.opportunityId, people: [v.investigatorId] });
  if (!facts) return { ok: false, error: "That opportunity could not be opened." };
  const composer = buildComposer(facts);
  const out = composer.leftOut[0];
  if (out) return { ok: false, error: `Nothing was sent. ${out.name}: ${out.reason}` };
  const person = composer.people[0];
  // Only a conversation that has started can be replied to. Anything else is a first message or a nudge, with the answer buttons.
  if (composer.mode !== "reply" || !person || !composer.reply) return { ok: false, error: `Nothing was sent, because this is not a conversation that can be replied to. ${AGAIN}` };
  if (text === composer.reply.start.trim()) return { ok: false, error: "Write your reply first." };

  const shown = new Map(facts.page.people.flatMap((p) => (p.recipient && !p.recipient.removedAt ? [[p.id, p.recipient.id] as const] : [])));
  let recipient: RecipientRow | undefined;
  try {
    recipient = (await recipientsOf(guard, v.opportunityId, [v.investigatorId], shown)).get(v.investigatorId);
  } catch {
    return { ok: false, error: "Nothing was sent. The records could not be read. Try again." };
  }
  // A follow-up to someone never written to would be sent as a first message, and mark them Asked. Refuse it here.
  if (!recipient || recipient.status === "selected") return { ok: false, error: `Nothing was sent, because ${person.firstName}’s place on this notice changed while this was open. ${AGAIN}` };

  const res = await sendOutreachAction({ itemId: recipient.item_id, subject: v.subject, body: text, mode: "one", recipientIds: [recipient.id], hooks: {}, email: null, followUp: true });
  revalidateOrbit(v.opportunityId);
  if (!res.ok) return res;
  if (res.sent) await keepLookAgain([recipient.id], v.lookAgain);
  return { ok: true, sent: res.sent, failed: res.failed };
});

/**
 * Answers someone who has replied, or whose pursuit is under way: plain text,
 * exactly as written, with no answer buttons. Their status and the day they
 * answered stay as they are; only the count of messages goes up.
 */
export async function sendFollowUpAction(input: z.input<typeof followUpInput>): Promise<SentResult | FixturesResult> {
  return sendFollowUp(input);
}

// ---------------------------------------------------------------------------
// Recording an answer that came by email
// ---------------------------------------------------------------------------

const answerInput = z.object({ opportunityId: uuid, investigatorId: uuid, answer: z.enum(["replied_interested", "replied_maybe", "replied_not_now", "declined"]), note: z.string().trim().max(1000).nullable() });

const recordAnswer = orbitAction(async (input: z.input<typeof answerInput>): Promise<Result> => {
  const parsed = answerInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose what they said." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  let recipient: RecipientRow | undefined;
  try {
    recipient = (await recipientsOf(guard, v.opportunityId, [v.investigatorId], new Map())).get(v.investigatorId);
  } catch {
    return { ok: false, error: "The records could not be read. Try again." };
  }
  // An answer is to a message. Someone nobody has written to has nothing to answer.
  if (!recipient || recipient.status === "selected") return { ok: false, error: "Nobody has written to them about this notice yet." };
  const res = await recordReplyAction({ recipientId: recipient.id, kind: v.answer, note: v.note || null });
  if (!res.ok) return res;
  revalidateOrbit(v.opportunityId);
  return { ok: true };
});

/**
 * Records what someone said when they answered by email or in person. An
 * email reply goes to the strategist's own inbox and never reaches Prospera,
 * so this is how it gets here (live map, trap 2). It is the classic "record a
 * reply", and it tells the team as that does.
 */
export async function recordAnswerAction(input: z.input<typeof answerInput>): Promise<Result | FixturesResult> {
  return recordAnswer(input);
}

// ---------------------------------------------------------------------------
// A first contact made outside Prospera
// ---------------------------------------------------------------------------

const outsideInput = z.object({ opportunityId: uuid, investigatorId: uuid, how: z.enum(OUTSIDE_WAYS), on: day, note: z.string().trim().max(1000).nullable() });

const recordOutside = orbitAction(async (input: z.input<typeof outsideInput>): Promise<Result<{ shortlisted: boolean }>> => {
  const parsed = outsideInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose how and when you contacted them." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const context = await getOrbitContext();
  if (v.on > context.today) return { ok: false, error: "That day has not come yet. Choose today or an earlier day." };

  // The same standing a first message needs, read from the records as they are now. An address on file and the
  // team's limit for the quarter are not asked for: they are about what Prospera sends, and this sends nothing.
  const facts = await loadWriteFacts(context, { opportunityId: v.opportunityId, people: [v.investigatorId] });
  if (!facts) return { ok: false, error: "That opportunity could not be opened." };
  const p = facts.page.people.find((x) => x.id === v.investigatorId);
  if (!p) return { ok: false, error: "Nothing was recorded. They are not listed on this notice." };
  const firstName = firstNameOf(p.name);
  const live = p.recipient && !p.recipient.removedAt ? p.recipient : null;
  const state = matchState({ tier: p.tier, decision: p.decision, recipient: p.recipient }, { today: context.today, includeLeads: true })?.state ?? null;
  const standing = writeStanding({ firstName, tier: p.tier, cannotAssess: p.cannotAssess, doNotContact: p.doNotContact, state, recipient: live, canDecide: facts.page.canDecide });
  if (!standing.mode) return { ok: false, error: `Nothing was recorded. ${standing.blocked}` };
  if (standing.mode !== "first") return { ok: false, error: `Nothing was recorded, because a conversation with ${firstName} is already on file. ${AGAIN}` };

  // Someone with no place on the notice yet is shortlisted first, as a first message does.
  if (standing.shortlists) {
    const res = await decideMatchAction({ opportunityId: v.opportunityId, investigatorId: p.id, status: "confirmed", label: p.label });
    if (!res.ok) return { ok: false, error: `Nothing was recorded. ${p.name} could not be shortlisted: ${res.error}` };
  }

  const shown = new Map(facts.page.people.flatMap((p) => (p.recipient && !p.recipient.removedAt ? [[p.id, p.recipient.id] as const] : [])));
  let recipient: RecipientRow | undefined;
  try {
    recipient = (await recipientsOf(guard, v.opportunityId, [v.investigatorId], shown)).get(v.investigatorId);
  } catch {
    return { ok: false, error: "Nothing was recorded. The records could not be read. Try again." };
  }
  if (!recipient || recipient.status !== "selected") {
    revalidateOrbit(v.opportunityId);
    return { ok: false, error: `Nothing was recorded, because ${firstName}’s place on this notice changed while this was open. ${AGAIN}` };
  }
  const res = await markContactedOutsideAction({ recipientId: recipient.id, how: v.how, on: v.on, note: v.note || null });
  revalidateOrbit(v.opportunityId);
  if (!res.ok) return res;
  return { ok: true, shortlisted: standing.shortlists };
});

/**
 * Records that the strategist reached this person themself, outside
 * Prospera: by their own email, by phone, in person. The person moves to
 * Asked on the day given, as after a first message, and the conversation
 * shows a line saying how. Nothing is sent. Someone new is shortlisted on the
 * way, as a first message does.
 */
export async function recordContactedOutsideAction(input: z.input<typeof outsideInput>): Promise<Result<{ shortlisted: boolean }> | FixturesResult> {
  return recordOutside(input);
}

const outsidePair = z.object({ opportunityId: uuid, investigatorId: uuid });

const undoOutside = orbitAction(async (input: z.input<typeof outsidePair>): Promise<Result> => {
  const parsed = outsidePair.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  let recipient: RecipientRow | undefined;
  try {
    recipient = (await recipientsOf(guard, v.opportunityId, [v.investigatorId], new Map())).get(v.investigatorId);
  } catch {
    return { ok: false, error: "The records could not be read, so nothing was undone." };
  }
  if (!recipient) return { ok: false, error: "They are not on this notice any more. Nothing was undone." };
  const res = await undoContactedOutsideAction({ recipientId: recipient.id });
  if (!res.ok) return res;
  revalidateOrbit(v.opportunityId);
  return { ok: true };
});

/** Takes back a contact recorded as made outside Prospera: the person is shortlisted again, with nothing sent. Refused once anything has followed from it. */
export async function undoContactedOutsideOrbitAction(input: z.input<typeof outsidePair>): Promise<Result | FixturesResult> {
  return undoOutside(input);
}
