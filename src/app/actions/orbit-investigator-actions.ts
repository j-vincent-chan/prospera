"use server";

/**
 * What an investigator's own page writes (spec section 10, plan PR 8).
 *
 * These actions are public: the caller has no Prospera account. The token is
 * the only credential, and it is all the caller is trusted with:
 *
 *   - the investigator and the office are taken from the link the token
 *     resolves to, never from the request;
 *   - an answer is taken only for an opportunity that is on that person's
 *     own page, which is worked out again here, on the server;
 *   - a token that is wrong, expired or withdrawn gets one answer, the same
 *     for all three, and counts as a wrong try for that caller;
 *   - the token, the answer and the reason are never logged.
 *
 * Where an answer goes:
 *
 *   - **To a message a strategist sent:** through the response path the
 *     email's buttons already use (`recordResponse`), now with three values.
 *     The sender and their team see it, as the page says.
 *   - **To something nobody sent:** to the private answers table (`investigator/private.ts`), and
 *     nowhere else. No activity row, no notification, no cache of a
 *     strategist's screen. The one exception is "Interested", which the page
 *     says is shared: the office that made the link is told, with the
 *     notice's title and nothing more.
 *
 * Every action is wrapped with `orbitAction`: in fixtures mode it answers
 * "nothing was saved" and stops.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { CADENCES } from "@/lib/orbit/brief/model";
import { setCadence } from "@/lib/orbit/brief/store";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { ANSWERS, cardFor, REASON_MAX, toResponse } from "@/lib/orbit/investigator/model";
import { writeOwnAnswer } from "@/lib/orbit/investigator/private";
import { openLink } from "@/lib/orbit/links/open";
import { revokeOwnLink } from "@/lib/orbit/links/store";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { recordResponse } from "@/lib/outreach/response";
import type { ResponseContext } from "@/lib/outreach/response-types";

type Result = { ok: true } | { ok: false; error: string };

const INVALID = "This link is not valid any more. Nothing was saved.";
const NOT_SAVED = "Your answer could not be saved. Please try again.";
const NEEDS_MIGRATION = /check constraint/i;

const answerInput = z.object({
  token: z.string().regex(TOKEN_SHAPE),
  opportunityId: z.string().uuid(),
  answer: z.enum(ANSWERS),
  reason: z.string().max(REASON_MAX).nullable(),
});
const tokenInput = z.object({ token: z.string().regex(TOKEN_SHAPE) });

const firstOf = (name: string): string => name.trim().split(/\s+/)[0] || name;

const answer = orbitAction(async (input: z.input<typeof answerInput>): Promise<Result> => {
  const parsed = answerInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const v = parsed.data;
  const opened = await openLink(v.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;

  const facts = await loadInvestigatorFacts(admin, link, isoToday());
  const card = facts ? cardFor(facts, v.opportunityId) : null;
  if (!facts || !card) return { ok: false, error: "That opportunity is not on your page any more. Nothing was saved." };
  const reason = v.answer === "interested" ? null : v.reason?.trim() || null;

  const inv = card.invitation;
  if (inv) {
    // An answer to a message: the path the email's buttons use, so the sender sees it where they see every answer.
    const sender = inv.senderName?.trim() || facts.office;
    const ctx: ResponseContext = {
      messageRecipientId: inv.messageRecipientId,
      recipientId: inv.recipientId,
      itemId: inv.itemId,
      teamId: link.teamId,
      investigatorName: facts.person.name,
      firstName: firstOf(facts.person.name),
      strategistName: sender,
      strategistFirstName: firstOf(sender),
      replyTo: null,
      noticeNumber: card.notice.number,
      noticeTitle: card.notice.title,
      sentAt: inv.sentAt,
      response: inv.answer ? toResponse[inv.answer] : null,
      responseNote: inv.note,
      respondedAt: inv.answeredAt,
    };
    const done = await recordResponse(admin, ctx, { response: toResponse[v.answer], note: reason, via: "personal_link" });
    if (!done.ok) return { ok: false, error: NEEDS_MIGRATION.test(done.error) ? "That answer cannot be saved yet. Please reply to the message you were sent instead." : NOT_SAVED };
    for (const path of ["/outreach", "/review", "/orbit", "/orbit/pipeline", "/orbit/opportunities", `/orbit/opportunities/${v.opportunityId}`, `/orbit/people/${link.investigatorId}`]) revalidatePath(path);
    return { ok: true };
  }

  // An answer to something nobody sent. It is theirs alone, unless it is "Interested".
  const before = card.own?.answer ?? null;
  const saved = await writeOwnAnswer(admin, { investigatorId: link.investigatorId, opportunityId: v.opportunityId, answer: v.answer, reason });
  if (!saved) return { ok: false, error: NOT_SAVED };
  if (v.answer === "interested" && before !== "interested") {
    try {
      const { notifyImmediate } = await import("@/lib/notifications/digest");
      await notifyImmediate(admin, {
        teamId: link.teamId,
        eventType: "pi_reply",
        key: `orbit_interest:${link.investigatorId}:${v.opportunityId}`,
        subject: `${facts.person.name} is interested in ${card.notice.title}`,
        text: `${facts.person.name} said they are interested in ${card.notice.title}, from their own page. Nobody had written to them about it.`,
        href: `/orbit/people/${link.investigatorId}`,
      });
    } catch {
      // Notifications are best-effort.
    }
  }
  // A strategist's page shows "Interested" and nothing else, so it is refreshed only when that changes.
  if (v.answer === "interested" || before === "interested") revalidatePath(`/orbit/people/${link.investigatorId}`);
  return { ok: true };
});

const notMe = orbitAction(async (input: z.input<typeof tokenInput>): Promise<Result> => {
  const parsed = tokenInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const opened = await openLink(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;
  if (!(await revokeOwnLink(admin, link.linkId))) return { ok: false, error: "The link could not be withdrawn. Please tell the person who sent it." };
  try {
    const person = await admin.from("investigators").select("full_name").eq("id", link.investigatorId).maybeSingle();
    const name = (person.data as { full_name: string } | null)?.full_name ?? "an investigator";
    const { notifyImmediate } = await import("@/lib/notifications/digest");
    await notifyImmediate(admin, {
      teamId: link.teamId,
      eventType: "pi_reply",
      key: `orbit_link_not_me:${link.linkId}`,
      subject: `A personal link for ${name} was withdrawn`,
      text: `Someone opened the personal link made for ${name} and said it was not theirs. The link no longer works. Check the address it was sent to before making another.`,
      href: `/orbit/people/${link.investigatorId}`,
    });
  } catch {
    // Notifications are best-effort.
  }
  revalidatePath(`/orbit/people/${link.investigatorId}`);
  return { ok: true };
});

export async function answerCardAction(input: z.input<typeof answerInput>): Promise<Result | FixturesResult> {
  return answer(input);
}

const cadenceInput = z.object({ token: z.string().regex(TOKEN_SHAPE), cadence: z.enum(CADENCES) });

/** The investigator chooses how often the brief comes, or never. The person and the office come from the link. Nobody is notified. */
const cadence = orbitAction(async (input: z.input<typeof cadenceInput>): Promise<Result> => {
  const parsed = cadenceInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const opened = await openLink(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  const saved = await setCadence(opened.admin, { teamId: opened.link.teamId, investigatorId: opened.link.investigatorId, cadence: parsed.data.cadence });
  if (!saved.ok) return { ok: false, error: "That could not be saved. Please try again." };
  revalidatePath("/orbit/brief");
  return { ok: true };
});

export async function setBriefCadenceAction(input: z.input<typeof cadenceInput>): Promise<Result | FixturesResult> {
  return cadence(input);
}

export async function notMyLinkAction(input: z.input<typeof tokenInput>): Promise<Result | FixturesResult> {
  return notMe(input);
}
