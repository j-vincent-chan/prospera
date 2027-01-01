"use server";

/**
 * What an investigator's own page writes (spec section 10, plan PR 8).
 *
 * These actions are public: the caller usually has no Prospera account. The
 * token is then the only credential, and it is all the caller is trusted
 * with. An account that is also an investigator sends `OWN_ACCOUNT` instead,
 * and the person is taken from its session (`links/account.ts`):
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
 *   - **To something they asked about themselves, after searching:** the
 *     office was told of the interest, so it is told of a change.
 *
 * Plan PR 10 adds the rest of their pages:
 *
 *   - **Search** reads the open catalog. What was searched for is not
 *     logged and not kept, unless the person presses "Keep looking for
 *     this", which makes it one of their own private directions.
 *   - **"I'm interested"** on a search result writes the person's place on
 *     the notice where Outreach keeps it (`investigator/interest.ts`), for
 *     an open notice nobody has written to them about.
 *   - **Directions** and **what was learned** are the person's own rows,
 *     named by the link and never by the request.
 *   - **"Is this yours?"** settles a paper that waits under their name
 *     (`investigator/waiting.ts`). The office sees it as it sees any paper.
 *
 * Every write is wrapped with `orbitAction`: in fixtures mode it answers
 * "nothing was saved" and stops.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { CADENCES } from "@/lib/orbit/brief/model";
import { setCadence } from "@/lib/orbit/brief/store";
import { fixtureListSearch, fixtureWaysIn } from "@/lib/orbit/fixtures/investigator";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { addDirection, DIRECTION_MAX, removeDirection, setDirectionShared } from "@/lib/orbit/investigator/directions";
import { changeAskedAnswer, recordSearchInterest } from "@/lib/orbit/investigator/interest";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { addNoticeUrls } from "@/lib/orbit/investigator/notice-urls";
import { ANSWER_WORD, ANSWERS, backWindow, cardFor, REASON_MAX, toResponse, wasTold } from "@/lib/orbit/investigator/model";
import { ORDERS, QUICK } from "@/lib/orbit/investigator/opp-order";
import { searchMyOpportunities, type OppSearch } from "@/lib/orbit/investigator/opportunities";
import { calendarOf, CHECK_ANSWERS, CHECK_CODES, dueBack, savedIds, weeksAhead, withBookmarks, withPlan, type MePlan } from "@/lib/orbit/investigator/plan";
import { readOwnBookmarks, setBookmark } from "@/lib/orbit/investigator/bookmarks";
import { readOwnSavedSearches, removeSavedSearch, SAVED_SEARCH_MAX, saveSearch, setSavedSearchEmail, type SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import { loadMeRecord } from "@/lib/orbit/investigator/me-research-load";
import { buildWaysIn, type WaysIn } from "@/lib/orbit/investigator/ways-in";
import { readBringBack, readOwnPlan, setAwayWeek, setBringBack, setCheck } from "@/lib/orbit/investigator/plan-store";
import { clearOutside, takeBackAnswer, writeOwnAnswer } from "@/lib/orbit/investigator/private";
import { loadOpenCatalog } from "@/lib/orbit/investigator/research";
import { answerWaiting, undoWaiting } from "@/lib/orbit/investigator/waiting";
import { revalidateDirectory } from "@/lib/investigators/cached-directory";
import { syncSourceCountsFromCaches } from "@/lib/investigators/refresh-sources";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { openLink, openPages } from "@/lib/orbit/links/open";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { revokeOwnLink } from "@/lib/orbit/links/store";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { recordResponse } from "@/lib/outreach/response";
import type { ResponseContext } from "@/lib/outreach/response-types";

type Result = { ok: true } | { ok: false; error: string };

const INVALID = "This link is not valid any more. Nothing was saved.";
const NOT_SAVED = "Your answer could not be saved. Please try again.";
const NEEDS_MIGRATION = /check constraint/i;

/** Whose pages: a personal link's token, or the signed-in person's own. Withdrawing a link takes a token only. */
const pagesKey = z.union([z.literal(OWN_ACCOUNT), z.string().regex(TOKEN_SHAPE)]);

const answerInput = z.object({
  token: pagesKey,
  opportunityId: z.string().uuid(),
  answer: z.enum(ANSWERS),
  reason: z.string().max(REASON_MAX).nullable(),
  /** On something nobody sent: whether the office is told. A page from before this could be chosen sends none, and keeps what it said then: only "Interested" is told. */
  tell: z.boolean().optional(),
  /** With "Not for me" on something nobody sent: it is outside their work. */
  outside: z.boolean().optional(),
  /** With "Not now", the day to bring it back, or null for none. */
  bringBackOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});
const tokenInput = z.object({ token: z.string().regex(TOKEN_SHAPE) });

/** A day that is in the calendar: not 30 February. */
const isDay = (iso: string): boolean => { const t = Date.parse(`${iso}T00:00:00Z`); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso; };
const firstOf = (name: string): string => name.trim().split(/\s+/)[0] || name;

/** The person's own plan, with what they bookmarked laid over it. */
const ownPlan = async (admin: SupabaseClient, investigatorId: string, today: string): Promise<MePlan> => withBookmarks(await readOwnPlan(admin, investigatorId, today), await readOwnBookmarks(admin, investigatorId));

/** The office's screens that show a person's place on a notice. */
const officePaths = (opportunityId: string, investigatorId: string): string[] => ["/outreach", "/review", ...TODAY_PATHS, "/orbit/pipeline", "/orbit/opportunities", `/orbit/opportunities/${opportunityId}`, `/orbit/people/${investigatorId}`];

const answer = orbitAction(async (input: z.input<typeof answerInput>): Promise<Result> => {
  const parsed = answerInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const v = parsed.data;
  const opened = await openPages(v.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;

  const today = isoToday();
  const plan = await ownPlan(admin, link.investigatorId, today);
  const read = await loadInvestigatorFacts(admin, link, today, { back: dueBack(plan, today) });
  const facts = read ? withPlan(read, plan) : null;
  const card = facts ? cardFor(facts, v.opportunityId) : null;
  if (!facts || !card) return { ok: false, error: "That opportunity is not on your page any more. Nothing was saved." };
  const reason = v.answer === "interested" ? null : v.reason?.trim() || null;

  // The day to bring it back is kept first: an answer that names a day no one will act on is worse than none.
  const comeBackOn = v.answer === "not_now" ? (v.bringBackOn ?? null) : null;
  let putBack = async (): Promise<void> => {};
  if (v.bringBackOn !== undefined) {
    if (comeBackOn) {
      const days = backWindow(card, today);
      if (!days || comeBackOn < days.min || comeBackOn > days.max || !isDay(comeBackOn)) return { ok: false, error: "Choose a day after today and before it is due. Nothing was saved." };
    }
    const target = { investigatorId: link.investigatorId, opportunityId: v.opportunityId };
    const before = await readBringBack(admin, link.investigatorId, v.opportunityId);
    if (comeBackOn || before) {
      if (!(await setBringBack(admin, { ...target, on: comeBackOn })) && comeBackOn) return { ok: false, error: "The day to bring it back could not be kept, so nothing was saved. Please try again." };
      putBack = async () => void (await setBringBack(admin, { ...target, on: before ?? null }));
    }
  }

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
    const done = await recordResponse(admin, ctx, { response: toResponse[v.answer], note: reason, via: "personal_link", comeBackOn });
    if (!done.ok) await putBack();
    if (!done.ok) return { ok: false, error: NEEDS_MIGRATION.test(done.error) ? "That answer cannot be saved yet. Please reply to the message you were sent instead." : NOT_SAVED };
    for (const path of officePaths(v.opportunityId, link.investigatorId)) revalidatePath(path);
    return { ok: true };
  }

  // A change of answer on something they asked about themselves: the office knew, so the office is told.
  if (card.asked) {
    if (card.asked.answer === v.answer && (card.asked.note?.trim() || null) === reason) return { ok: true };
    const done = await changeAskedAnswer(admin, { teamId: link.teamId, recipientId: card.asked.recipientId, itemId: card.asked.itemId, answer: v.answer, note: reason, personName: facts.person.name, noticeTitle: card.notice.title });
    if (!done.ok) await putBack();
    if (!done.ok) return { ok: false, error: NOT_SAVED };
    for (const path of officePaths(v.opportunityId, link.investigatorId)) revalidatePath(path);
    return { ok: true };
  }

  // An answer to something nobody sent. The person chose whether the office is told of it. Their reason is never passed on.
  const before = card.own?.answer ?? null;
  const knew = Boolean(card.own && wasTold(card.own));
  const told = v.tell ?? wasTold({ answer: v.answer });
  const saved = await writeOwnAnswer(admin, { investigatorId: link.investigatorId, opportunityId: v.opportunityId, answer: v.answer, reason, outside: v.outside === true, told });
  if (!saved) {
    await putBack();
    return { ok: false, error: NOT_SAVED };
  }
  if (told && !(knew && before === v.answer)) {
    try {
      const { notifyImmediate } = await import("@/lib/notifications/digest");
      await notifyImmediate(admin, {
        teamId: link.teamId,
        eventType: "pi_reply",
        key: v.answer === "interested" ? `orbit_interest:${link.investigatorId}:${v.opportunityId}` : `orbit_answer:${link.investigatorId}:${v.opportunityId}:${v.answer}`,
        subject: v.answer === "interested" ? `${facts.person.name} is interested in ${card.notice.title}` : `${facts.person.name} answered ${ANSWER_WORD[v.answer]}: ${card.notice.title}`,
        text: `${facts.person.name} ${v.answer === "interested" ? "said they are interested in" : `answered ${ANSWER_WORD[v.answer]} to`} ${card.notice.title}, from their own page. Nobody had written to them about it.`,
        href: `/orbit/people/${link.investigatorId}`,
      });
    } catch {
      // Notifications are best-effort.
    }
  }
  // A strategist's page shows what the office was told and nothing else, so it is refreshed only when that changes.
  if (told || knew) revalidatePath(`/orbit/people/${link.investigatorId}`);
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

const cadenceInput = z.object({ token: pagesKey, cadence: z.enum(CADENCES) });

/** The investigator chooses how often the brief comes, or never. The person and the office come from the link. Nobody is notified. */
const cadence = orbitAction(async (input: z.input<typeof cadenceInput>): Promise<Result> => {
  const parsed = cadenceInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const opened = await openPages(parsed.data.token);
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

// ---------------------------------------------------------------------------
// Search, directions and what was learned (plan PR 10)
// ---------------------------------------------------------------------------

const listInput = z.object({ token: pagesKey, query: z.string().max(QUERY_MAX), quick: z.array(z.enum(QUICK)).max(QUICK.length), order: z.enum(ORDERS), /** Which holidays the page counted with. It changes a count of days and nothing else. */ calendar: z.enum(["ucsf", "us_federal", "none"]), /** With no words: everything open or forecast. */ browse: z.boolean().optional(), /** Asked as the words are typed: the first few, and what one press would change. */ peek: z.boolean().optional() });

const NOT_OPENED = "Your pages could not be opened. Please reload and try again.";
const NOT_READ = "The list of opportunities could not be read just now. Please try again.";

/**
 * A read: everything open that answers the words, or with no words and
 * `browse`, everything open. The words come in the request's body, not its
 * address, and are neither logged nor kept. Keeping them is the person's
 * own press (`saveSearchAction`). The field asks as the words are typed
 * (`peek`): the same read, with the first few rows and what one press would
 * change. Those words are not logged or kept either.
 */
export async function searchListAction(input: z.input<typeof listInput>): Promise<{ ok: true; result: OppSearch } | { ok: false; error: string }> {
  const parsed = listInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That search could not be read. Try fewer words." };
  const { token, query, quick, order, calendar, browse, peek } = parsed.data;
  if (orbitFixtures()) return { ok: true, result: fixtureListSearch(query, { quick, order, calendar, browse, peek, narrow: !peek }) };
  const opened = await openPages(token);
  if (!opened) return { ok: false, error: NOT_OPENED };
  const today = isoToday();
  const plan = await ownPlan(opened.admin, opened.link.investigatorId, today);
  const [read, catalog] = await Promise.all([loadInvestigatorFacts(opened.admin, opened.link, today, { back: dueBack(plan, today) }), loadOpenCatalog(opened.admin, today)]);
  const facts = read ? withPlan(read, plan) : null;
  if (!facts || !catalog.index) return { ok: false, error: NOT_READ };
  const result = searchMyOpportunities(query, { index: catalog.index, limited: catalog.limited, facts, calendar: calendarOf(calendar, plan), quick, order, browse, peek, narrow: !peek, ...(plan.state === "ready" && !plan.noBookmarks ? { saved: new Set(savedIds(plan)) } : {}) });
  await addNoticeUrls(opened.admin, result.rows);
  return { ok: true, result };
}

const waysInput = z.object({ token: pagesKey, calendar: z.enum(["ucsf", "us_federal", "none"]) });

/**
 * A read: the ways into everything open, each with the number of notices it
 * leads to (`ways-in.ts`). Asked for when the search field is first used, or
 * when the person's list is empty. It carries no words of theirs: the themes
 * are read from their record and the saved searches from their own list,
 * here. Nothing is logged or kept.
 */
export async function waysInAction(input: z.input<typeof waysInput>): Promise<{ ok: true; ways: WaysIn } | { ok: false; error: string }> {
  const parsed = waysInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: NOT_READ };
  const { token, calendar } = parsed.data;
  if (orbitFixtures()) return { ok: true, ways: fixtureWaysIn({ calendar }) };
  const opened = await openPages(token);
  if (!opened) return { ok: false, error: NOT_OPENED };
  const today = isoToday();
  const plan = await ownPlan(opened.admin, opened.link.investigatorId, today);
  const [read, catalog, record, saved] = await Promise.all([
    loadInvestigatorFacts(opened.admin, opened.link, today, { back: dueBack(plan, today) }),
    loadOpenCatalog(opened.admin, today),
    loadMeRecord(opened.admin, opened.link, today),
    readOwnSavedSearches(opened.admin, opened.link.investigatorId).catch(() => null),
  ]);
  const facts = read ? withPlan(read, plan) : null;
  if (!facts || !catalog.index) return { ok: false, error: NOT_READ };
  return { ok: true, ways: buildWaysIn({ index: catalog.index, limited: catalog.limited, facts, calendar: calendarOf(calendar, plan), record: record.state === "ready" ? record.record : null, saved }) };
}

// ---------------------------------------------------------------------------
// Saved searches (owner's request, 2026-12-31)
// ---------------------------------------------------------------------------

const SEARCH_NOT_SAVED = "That search could not be saved. Please try again.";
const keepInput = z.object({ token: pagesKey, query: z.string().min(1).max(QUERY_MAX) });

/**
 * Keeps the words of a search, for the person alone: no office sees a saved
 * search. This is the one way a search's words are kept, and it is the
 * person's own press.
 */
const keepSearch = orbitAction(async (input: z.input<typeof keepInput>): Promise<{ ok: true; search: SavedSearch } | { ok: false; error: string }> => {
  const parsed = keepInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: SEARCH_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  const saved = await saveSearch(opened.admin, opened.link.investigatorId, parsed.data.query);
  if (saved.ok) return saved;
  return { ok: false, error: saved.why === "full" ? `You can keep ${SAVED_SEARCH_MAX} searches. Remove one to save another.` : SEARCH_NOT_SAVED };
});
export async function saveSearchAction(input: z.input<typeof keepInput>): Promise<{ ok: true; search: SavedSearch } | { ok: false; error: string } | FixturesResult> {
  return keepSearch(input);
}

const keptInput = z.object({ token: pagesKey, id: z.string().uuid() });
const dropSearch = orbitAction(async (input: z.input<typeof keptInput>): Promise<Result> => {
  const parsed = keptInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: SEARCH_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  return (await removeSavedSearch(opened.admin, opened.link.investigatorId, parsed.data.id)) ? { ok: true } : { ok: false, error: "That search could not be removed. Please try again." };
});
export async function removeSavedSearchAction(input: z.input<typeof keptInput>): Promise<Result | FixturesResult> {
  return dropSearch(input);
}

const alertInput = keptInput.extend({ email: z.boolean() });
const alertSearch = orbitAction(async (input: z.input<typeof alertInput>): Promise<Result> => {
  const parsed = alertInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: SEARCH_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  return (await setSavedSearchEmail(opened.admin, opened.link.investigatorId, parsed.data.id, parsed.data.email, new Date())) ? { ok: true } : { ok: false, error: "That could not be changed. Please try again." };
});
export async function setSearchAlertAction(input: z.input<typeof alertInput>): Promise<Result | FixturesResult> {
  return alertSearch(input);
}

const interestInput = z.object({ token: pagesKey, opportunityId: z.string().uuid() });

const interest = orbitAction(async (input: z.input<typeof interestInput>): Promise<Result> => {
  const parsed = interestInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const v = parsed.data;
  const opened = await openPages(v.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;
  const today = isoToday();
  const [facts, catalog] = await Promise.all([loadInvestigatorFacts(admin, link, today), loadOpenCatalog(admin, today)]);
  if (!facts) return { ok: false, error: INVALID };

  // Only an open notice, and only one nothing connects with them yet. Anything on their page is answered on its own card.
  const notice = catalog.index?.byId.get(v.opportunityId)?.notice;
  if (!notice || notice.bucket !== "open") return { ok: false, error: "That opportunity is not open any more. Nothing was saved." };
  const card = facts.cards.find((c) => c.opportunityId === v.opportunityId);
  if (card?.asked?.answer === "interested") return { ok: true };
  if (card && !card.asked) return { ok: false, error: `This one is already on your Today page. Please answer it there.` };

  const done = await recordSearchInterest(admin, { teamId: link.teamId, investigatorId: link.investigatorId, opportunityId: v.opportunityId, personName: facts.person.name, noticeTitle: notice.title });
  if (!done.ok) return { ok: false, error: NEEDS_MIGRATION.test(done.error) ? "That cannot be saved yet. Please tell the person who sent you this link." : NOT_SAVED };
  for (const path of officePaths(v.opportunityId, link.investigatorId)) revalidatePath(path);
  return { ok: true };
});

/** "I'm interested" on a search result. The office is told, as the page says. */
export async function interestedAction(input: z.input<typeof interestInput>): Promise<Result | FixturesResult> {
  return interest(input);
}

const DIRECTION_WHY = { empty: "Write a few words first.", full: "That is the most that can be kept. Remove one to add another.", failed: "That could not be saved. Please try again." } as const;
const directionInput = z.object({ token: pagesKey, body: z.string().max(DIRECTION_MAX * 2), shared: z.boolean() });
const directionRow = z.object({ token: pagesKey, id: z.string().uuid() });

/** A direction changes what a strategist sees only when it is shared, or was. */
const afterDirection = (investigatorId: string, touchesShared: boolean): void => {
  if (touchesShared) revalidatePath(`/orbit/people/${investigatorId}`);
};

const addOne = orbitAction(async (input: z.input<typeof directionInput>): Promise<Result> => {
  const parsed = directionInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: DIRECTION_WHY.failed };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  const done = await addDirection(opened.admin, { investigatorId: opened.link.investigatorId, body: parsed.data.body, shared: parsed.data.shared });
  if (!done.ok) return { ok: false, error: DIRECTION_WHY[done.why] };
  afterDirection(opened.link.investigatorId, true);
  return { ok: true };
});

const shareOne = orbitAction(async (input: z.input<typeof directionRow> & { shared: boolean }): Promise<Result> => {
  const parsed = directionRow.extend({ shared: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: DIRECTION_WHY.failed };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  if (!(await setDirectionShared(opened.admin, { investigatorId: opened.link.investigatorId, id: parsed.data.id, shared: parsed.data.shared }))) return { ok: false, error: DIRECTION_WHY.failed };
  afterDirection(opened.link.investigatorId, true);
  return { ok: true };
});

const removeOne = orbitAction(async (input: z.input<typeof directionRow>): Promise<Result> => {
  const parsed = directionRow.safeParse(input);
  if (!parsed.success) return { ok: false, error: DIRECTION_WHY.failed };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  if (!(await removeDirection(opened.admin, { investigatorId: opened.link.investigatorId, id: parsed.data.id }))) return { ok: false, error: DIRECTION_WHY.failed };
  afterDirection(opened.link.investigatorId, true);
  return { ok: true };
});

export async function addDirectionAction(input: z.input<typeof directionInput>): Promise<Result | FixturesResult> {
  return addOne(input);
}
export async function shareDirectionAction(input: z.input<typeof directionRow> & { shared: boolean }): Promise<Result | FixturesResult> {
  return shareOne(input);
}
export async function removeDirectionAction(input: z.input<typeof directionRow>): Promise<Result | FixturesResult> {
  return removeOne(input);
}

const clearInput = z.object({ token: pagesKey, opportunityId: z.string().uuid().nullable() });

/** Takes back "outside my work", on one notice or on all. Private: nobody is told and no strategist's screen changes. */
const clearOne = orbitAction(async (input: z.input<typeof clearInput>): Promise<Result> => {
  const parsed = clearInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  if (!(await clearOutside(opened.admin, opened.link.investigatorId, parsed.data.opportunityId))) return { ok: false, error: "That could not be cleared. Please try again." };
  return { ok: true };
});

export async function clearLearnedAction(input: z.input<typeof clearInput>): Promise<Result | FixturesResult> {
  return clearOne(input);
}

// ---------------------------------------------------------------------------
// The person's own plans (investigator plan, step 8)
// ---------------------------------------------------------------------------

const PLAN_NOT_SAVED = "That could not be saved. Please try again.";
const ownNotice = z.object({ token: pagesKey, opportunityId: z.string().uuid() });

// The person, signed in or on their personal link. Nobody is told of anything written this way, and no strategist's screen changes.
const awayInput = z.object({ token: pagesKey, week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), away: z.boolean() });
const away = orbitAction(async (input: z.input<typeof awayInput>): Promise<Result> => {
  const parsed = awayInput.safeParse(input);
  if (!parsed.success || !weeksAhead(isoToday()).includes(parsed.data.week)) return { ok: false, error: PLAN_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  return (await setAwayWeek(opened.admin, { investigatorId: opened.link.investigatorId, week: parsed.data.week, away: parsed.data.away })) ? { ok: true } : { ok: false, error: PLAN_NOT_SAVED };
});
export async function setAwayWeekAction(input: z.input<typeof awayInput>): Promise<Result | FixturesResult> {
  return away(input);
}

const savedInput = ownNotice.extend({ saved: z.boolean() });
const save = orbitAction(async (input: z.input<typeof savedInput>): Promise<Result> => {
  const parsed = savedInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: PLAN_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  return (await setBookmark(opened.admin, { investigatorId: opened.link.investigatorId, opportunityId: parsed.data.opportunityId, on: parsed.data.saved })) ? { ok: true } : { ok: false, error: PLAN_NOT_SAVED };
});
export async function saveNoticeAction(input: z.input<typeof savedInput>): Promise<Result | FixturesResult> {
  return save(input);
}

const checkInput = ownNotice.extend({ code: z.enum(CHECK_CODES), answer: z.enum(CHECK_ANSWERS).nullable() });
const check = orbitAction(async (input: z.input<typeof checkInput>): Promise<Result> => {
  const parsed = checkInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: PLAN_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  return (await setCheck(opened.admin, { investigatorId: opened.link.investigatorId, opportunityId: parsed.data.opportunityId, code: parsed.data.code, answer: parsed.data.answer })) ? { ok: true } : { ok: false, error: PLAN_NOT_SAVED };
});
export async function answerCheckAction(input: z.input<typeof checkInput>): Promise<Result | FixturesResult> {
  return check(input);
}

/** Leaves something that is back put off, with no new day. The "Not now" stands as it was given, so nobody is told again. */
const leave = orbitAction(async (input: z.input<typeof ownNotice>): Promise<Result> => {
  const parsed = ownNotice.safeParse(input);
  if (!parsed.success) return { ok: false, error: PLAN_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;
  const on = await readBringBack(admin, link.investigatorId, parsed.data.opportunityId);
  // A day still ahead may have been shared, so it is changed with the answer and not here.
  if (!on || on.slice(0, 10) > isoToday()) return { ok: false, error: PLAN_NOT_SAVED };
  return (await setBringBack(admin, { investigatorId: link.investigatorId, opportunityId: parsed.data.opportunityId, on: null })) ? { ok: true } : { ok: false, error: PLAN_NOT_SAVED };
});
export async function leavePutOffAction(input: z.input<typeof ownNotice>): Promise<Result | FixturesResult> {
  return leave(input);
}

/** Takes back an answer nobody was told of. One someone was told of cannot be unsaid: it is changed instead. */
const takeBack = orbitAction(async (input: z.input<typeof ownNotice>): Promise<Result> => {
  const parsed = ownNotice.safeParse(input);
  if (!parsed.success) return { ok: false, error: PLAN_NOT_SAVED };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;
  if (!(await takeBackAnswer(admin, link.investigatorId, parsed.data.opportunityId))) return { ok: false, error: "That answer could not be taken back. Please try again." };
  if (await readBringBack(admin, link.investigatorId, parsed.data.opportunityId)) await setBringBack(admin, { investigatorId: link.investigatorId, opportunityId: parsed.data.opportunityId, on: null });
  return { ok: true };
});
export async function takeBackAnswerAction(input: z.input<typeof ownNotice>): Promise<Result | FixturesResult> {
  return takeBack(input);
}

const waitingInput = z.object({ token: pagesKey, id: z.string().uuid(), answer: z.enum(["mine", "not_mine"]) });

/** One paper, answered or put back. The person comes from the link or the session; the paper must be one of theirs. */
const settle = (keep: typeof answerWaiting, refused: string) =>
  orbitAction(async (input: z.input<typeof waitingInput>): Promise<Result> => {
    const parsed = waitingInput.safeParse(input);
    if (!parsed.success) return { ok: false, error: INVALID };
    const opened = await openPages(parsed.data.token);
    if (!opened) return { ok: false, error: INVALID };
    const { investigatorId } = opened.link;
    if (!(await keep(opened.admin, { investigatorId, id: parsed.data.id, answer: parsed.data.answer, now: new Date() }))) return { ok: false, error: refused };
    // The counts follow from the papers, and the next refresh works them out again.
    await syncSourceCountsFromCaches(opened.admin, investigatorId).catch(() => undefined);
    revalidateDirectory();
    for (const path of ["/investigators", `/investigators/${investigatorId}`, `/orbit/people/${investigatorId}`]) revalidatePath(path);
    return { ok: true };
  });

const settleOne = settle(answerWaiting, "That could not be saved. It may have been settled already. Reload the page to see.");
const unsettleOne = settle(undoWaiting, "That could not be undone. Nothing was changed.");

export async function answerWaitingPaperAction(input: z.input<typeof waitingInput>): Promise<Result | FixturesResult> {
  return settleOne(input);
}
export async function undoWaitingPaperAction(input: z.input<typeof waitingInput>): Promise<Result | FixturesResult> {
  return unsettleOne(input);
}
