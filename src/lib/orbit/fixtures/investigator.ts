/**
 * The invented investigator's own page, for looking at `/i/<token>` with no
 * database (plan PR 8). Built from the same invented story the strategist
 * screens show, so the two sides agree: what the fixtures strategist sent
 * Maya Chen is an invitation here, and what was only found for her is
 * "Prospera found this".
 *
 * One token opens it. Any other token shows the page for a link that is not
 * valid, so both can be looked at.
 */
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { Answer, CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { citedKind } from "@/lib/orbit/opportunity/model";

/** 43 characters, the shape of a real token, and plainly not one. */
export const FIXTURE_LINK_TOKEN = "fixtures-only-link-for-maya".padEnd(43, "0");

const KIND_WORD = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" } as const;
const SENT = new Set(["contacted", "replied_interested", "replied_not_now", "replied_maybe", "declined"]);

/**
 * `answered` is a looking aid: fixtures mode refuses every write, so an
 * answered card cannot be produced by pressing. With it, the first card that
 * was sent carries that answer.
 */
export function fixtureInvestigatorFacts(opts: { answered?: Answer | null; person?: FixturePersonKey } = {}): InvestigatorFacts {
  const maya = FIXTURE_PEOPLE.find((p) => p.key === (opts.person ?? "maya"))!;
  const cards: CardFacts[] = [];
  for (const n of FIXTURE_NOTICES) {
    const facts = fixturePageFacts(n.id, { community: null, includeLeads: false });
    const me = facts?.people.find((p) => p.id === maya.id);
    if (!facts || !me || facts.notice.bucket === "closed") continue;
    const sent = me.recipient && !me.recipient.removedAt && SENT.has(me.recipient.status);
    const inRange = me.tier === "strong" || me.tier === "moderate";
    if (!sent && (!inRange || (me.decision && me.decision.status !== "confirmed"))) continue;
    const first = sent && !cards.some((c) => c.invitation);
    cards.push({
      opportunityId: n.id,
      notice: facts.notice,
      noticeUrl: facts.links.notice,
      invitation: sent
        ? { messageRecipientId: `fixture-message-${n.key}`, recipientId: me.recipient!.id, itemId: `fixture-item-${n.key}`, senderName: FIXTURE_VIEWER.name, sentAt: me.recipient!.contactedAt ?? `${FIXTURE_TODAY}T17:00:00Z`, line: first ? "Your single-cell work on regulatory T cells is close to what this asks for." : null, answer: first ? (opts.answered ?? null) : null, answeredAt: first && opts.answered ? `${FIXTURE_TODAY}T18:00:00Z` : null, note: null }
        : null,
      cited: me.cited.map((c) => ({ title: c.title, meta: c.meta?.trim() || null, kindWord: KIND_WORD[citedKind(c)] })),
      limited: facts.overlay ? { cap: facts.overlay.cap, internalDue: facts.overlay.internalDue } : null,
      own: null,
    });
  }
  return { today: FIXTURE_TODAY, person: { name: maya.name }, office: FIXTURE_TEAM.name, cards };
}
