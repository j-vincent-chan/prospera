/**
 * The invented dry run of the brief, for looking at `/orbit/brief` with no
 * database (plan PR 9). Built with the same pure rules as the real one, over
 * the invented people, so every kind of line shows once: one held because
 * the brief is off, one waiting for approval, one not due, one marked do
 * not contact, one who said never, and one with no address on file.
 */
import { PREVIEW_ASSETS } from "@/lib/email/outreach-email-html";
import { renderBriefEmail } from "@/lib/orbit/brief/email-html";
import { buildBriefEmail, decideBrief, NO_SETTINGS, orderRows, pickBrief, summaryOf, type BriefPlan, type BriefPerson, type BriefRow, type BriefSettings } from "@/lib/orbit/brief/model";
import { FIXTURE_PEOPLE, FIXTURE_TODAY, FIXTURE_VIEWER, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";


const STORY: Record<FixturePersonKey, { person?: Partial<BriefPerson>; settings?: Partial<BriefSettings> }> = {
  maya: { settings: { approvedAt: "2026-12-18T17:00:00Z", approvedByName: FIXTURE_VIEWER.name } },
  eli: {},
  sana: { settings: { approvedAt: "2026-11-20T17:00:00Z", approvedByName: FIXTURE_VIEWER.name, lastSentAt: "2026-12-07T16:00:00Z" } },
  omar: { person: { doNotContact: true } },
  ines: { settings: { cadence: "never" } },
  theo: { person: { hasEmail: false } },
};

function look(key: FixturePersonKey) {
  const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const person: BriefPerson = { name: who.name, hasEmail: true, archived: false, doNotContact: false, ...STORY[key].person };
  const settings: BriefSettings = { ...NO_SETTINGS, ...STORY[key].settings };
  const facts = fixtureInvestigatorFacts({ person: key });
  const early = decideBrief({ teamOn: false, person, settings, today: FIXTURE_TODAY, items: null });
  const picked = early.content ? pickBrief(facts.cards, new Set(), { own: false }) : [];
  const decision = early.content ? decideBrief({ teamOn: false, person, settings, today: FIXTURE_TODAY, items: picked.length }) : early;
  const row: BriefRow = { investigatorId: who.id, name: who.name, action: decision.action, reason: decision.reason, cadence: settings.cadence, approved: Boolean(settings.approvedAt), items: picked.map((c) => ({ id: c.opportunityId, title: c.notice.title, kind: c.invitation ? "sent" : "found" })) };
  return { row, facts, picked, settings };
}

export function fixtureBriefPlan(): BriefPlan {
  const rows = orderRows(FIXTURE_PEOPLE.map((p) => look(p.key).row));
  return { available: true, teamOn: false, rows, summary: summaryOf(rows) };
}

export function fixtureBriefPreview(investigatorId: string): { row: BriefRow; html: string | null } | null {
  const who = FIXTURE_PEOPLE.find((p) => p.id === investigatorId);
  if (!who) return null;
  const l = look(who.key);
  if (!l.picked.length) return { row: l.row, html: null };
  return { row: l.row, html: renderBriefEmail(buildBriefEmail(l.facts, l.picked, { pageUrl: "#your-page", cadence: l.settings.cadence, waitingElsewhere: 0 }), PREVIEW_ASSETS) };
}
