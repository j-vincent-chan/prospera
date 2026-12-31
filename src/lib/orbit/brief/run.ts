/**
 * The brief's runner (plan PR 9). Server only.
 *
 * `planBrief` is the dry run: for every person in the directory, whether
 * they would get a brief, what it would hold, and why. It reads, and writes
 * nothing. What it lists is worked out without the investigators' private
 * answers, so a strategist cannot learn one from it.
 *
 * `sendBriefs` is the real run, used by the scheduled route alone. It sends
 * only where the plan says "send": the team's switch is on, the person may
 * be contacted, has not said never, is due, and a person approved their
 * first one. Just before each send it reads that person's facts again, this
 * time with their private answers, and leaves out what they already
 * answered for themselves.
 *
 * Each brief carries a fresh personal link. Its address goes into the email
 * and nowhere else.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { outreachEmailAttachments } from "@/lib/email/outreach-email-assets";
import { CID_ASSETS, PREVIEW_ASSETS } from "@/lib/email/outreach-email-html";
import { sendTransactionalTextEmail } from "@/lib/email/send-transactional-text";
import { renderBriefEmail } from "@/lib/orbit/brief/email-html";
import { buildBriefEmail, briefText, decideBrief, NO_SETTINGS, orderRows, pickBrief, summaryOf, type BriefPlan, type BriefRow } from "@/lib/orbit/brief/model";
import { readCovered, readSettings, readTeamBrief, recordBrief, type StoredSettings } from "@/lib/orbit/brief/store";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import type { CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { createLink, revokeLink } from "@/lib/orbit/links/store";
import { investigatorPath } from "@/lib/orbit/links/paths";
import { linkPath } from "@/lib/orbit/links/token";
import { siteUrl } from "@/lib/team/urls";

/** How many people's facts are read at once. */
const AT_ONCE = 6;
/** The most briefs one run sends. The rest wait for the next run. */
export const MAX_PER_RUN = 40;
/** Where the dry run's answer links point. A real address exists only once a link is made for a real send. */
export const PREVIEW_PAGE_URL = "#your-page";

type PersonRow = { id: string; full_name: string; email: string | null; archived_at: string | null; do_not_contact_at: string | null };

async function inBatches<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(fn))));
  return out;
}

async function readPeople(admin: SupabaseClient, only?: string): Promise<PersonRow[]> {
  let q = admin.from("investigators").select("id, full_name, email, archived_at, do_not_contact_at");
  if (only) q = q.eq("id", only);
  const { data } = await q.order("full_name").limit(2000);
  return (data ?? []) as PersonRow[];
}

type Looked = { person: PersonRow; settings: StoredSettings | typeof NO_SETTINGS; facts: InvestigatorFacts | null; picked: CardFacts[]; covered: Set<string>; row: BriefRow };

async function look(admin: SupabaseClient, teamId: string, teamOn: boolean, person: PersonRow, settings: StoredSettings | undefined, today: string): Promise<Looked> {
  const s = settings ?? NO_SETTINGS;
  const about = { name: person.full_name, hasEmail: Boolean(person.email?.trim()), archived: Boolean(person.archived_at), doNotContact: Boolean(person.do_not_contact_at) };
  const base = { investigatorId: person.id, name: person.full_name, cadence: s.cadence, approved: Boolean(s.approvedAt) };
  const early = decideBrief({ teamOn, person: about, settings: s, today, items: null });
  if (!early.content) return { person, settings: s, facts: null, picked: [], covered: new Set(), row: { ...base, action: early.action, reason: early.reason, items: [] } };

  // Without the person's private answers: this is what a strategist is shown.
  const [facts, covered] = await Promise.all([loadInvestigatorFacts(admin, { investigatorId: person.id, teamId }, today, { own: false }).catch(() => null), readCovered(admin, teamId, person.id)]);
  const picked = facts ? pickBrief(facts.cards, covered, { own: false }) : [];
  const decision = decideBrief({ teamOn, person: about, settings: s, today, items: picked.length });
  return { person, settings: s, facts, picked, covered, row: { ...base, action: decision.action, reason: decision.reason, items: picked.map((c) => ({ id: c.opportunityId, title: c.notice.title, kind: c.invitation ? "sent" : "found" })) } };
}

/** The dry run. Reads only. */
export async function planBrief(admin: SupabaseClient, teamId: string, today: string): Promise<BriefPlan> {
  const [teamOn, settings, people] = await Promise.all([readTeamBrief(admin, teamId), readSettings(admin, teamId), readPeople(admin)]);
  if (teamOn === null || settings === null) return { available: false, teamOn: false, rows: [], summary: "" };
  const looked = await inBatches(people, (p) => look(admin, teamId, teamOn, p, settings.get(p.id), today));
  const rows = orderRows(looked.map((l) => l.row));
  return { available: true, teamOn, rows, summary: summaryOf(rows) };
}

/** What one person's brief would look like, for a person to see before approving it. Reads only, and makes no link. */
export async function previewBrief(admin: SupabaseClient, teamId: string, investigatorId: string, today: string): Promise<{ row: BriefRow; html: string | null } | null> {
  const [teamOn, settings, people] = await Promise.all([readTeamBrief(admin, teamId), readSettings(admin, teamId), readPeople(admin, investigatorId)]);
  const person = people[0];
  if (teamOn === null || settings === null || !person) return null;
  const l = await look(admin, teamId, teamOn, person, settings.get(person.id), today);
  if (!l.facts || !l.picked.length) return { row: l.row, html: null };
  const email = buildBriefEmail(l.facts, l.picked, { pageUrl: PREVIEW_PAGE_URL, cadence: l.settings.cadence, waitingElsewhere: 0 });
  return { row: l.row, html: renderBriefEmail(email, PREVIEW_ASSETS) };
}

export type BriefRunResult = { teamId: string; dryRun: boolean; sent: number; failed: number; skipped: number; held: number; left: number };

/**
 * The real run for one team. With `dryRun`, it stops before anything is
 * made or sent and only counts.
 */
export async function sendBriefs(admin: SupabaseClient, input: { teamId: string; now: Date; today: string; dryRun: boolean }): Promise<BriefRunResult> {
  const { teamId, now, today } = input;
  const result: BriefRunResult = { teamId, dryRun: input.dryRun, sent: 0, failed: 0, skipped: 0, held: 0, left: 0 };
  const [teamOn, settings, people, team] = await Promise.all([readTeamBrief(admin, teamId), readSettings(admin, teamId), readPeople(admin), admin.from("teams").select("name, reply_to_email").eq("id", teamId).maybeSingle()]);
  if (!teamOn || !settings) return result;
  const office = team.data as { name: string; reply_to_email?: string | null } | null;

  // Only people a person approved can be sent to, so only they are looked at.
  const approved = people.filter((p) => settings.get(p.id)?.approvedAt);
  const looked = await inBatches(approved, (p) => look(admin, teamId, true, p, settings.get(p.id), today));
  const due = looked.filter((l) => l.row.action === "send");
  result.skipped = looked.filter((l) => l.row.action === "skip").length;
  result.held = looked.filter((l) => l.row.action === "wait").length;
  result.left = Math.max(0, due.length - MAX_PER_RUN);
  if (input.dryRun) return { ...result, sent: 0 };

  const attachments = outreachEmailAttachments();
  for (const l of due.slice(0, MAX_PER_RUN)) {
    const s = l.settings as StoredSettings;
    const to = l.person.email?.trim();
    if (!to || !s.approvedBy) { result.skipped += 1; continue; }
    // Again, now with the person's own answers: what they answered for themselves is left out.
    const facts = await loadInvestigatorFacts(admin, { investigatorId: l.person.id, teamId }, today).catch(() => null);
    const picked = facts ? pickBrief(facts.cards, l.covered, { own: true }) : [];
    if (!facts || !picked.length) { result.skipped += 1; continue; }

    const link = await createLink(admin, { teamId, investigatorId: l.person.id, createdBy: s.approvedBy, now });
    if (!link.ok) { result.failed += 1; continue; }
    const waitingElsewhere = Math.max(0, facts.cards.filter((c) => (c.invitation ? !c.invitation.answer : !c.own)).length - picked.length);
    const email = buildBriefEmail(facts, picked, { pageUrl: `${siteUrl()}${linkPath(link.token)}`, openUrl: `${siteUrl()}${investigatorPath(link.token, "for-you")}`, cadence: s.cadence, waitingElsewhere });
    const res = await sendTransactionalTextEmail({ to, subject: email.subject, text: briefText(email), html: renderBriefEmail(email, CID_ASSETS), replyTo: office?.reply_to_email ?? null, fromName: office ? `Prospera at ${office.name}` : "Prospera", attachments: attachments.length ? attachments : undefined });
    // Used up: what went, and what the dry run showed and a private answer kept out. Neither comes back in a later brief.
    const coveredIds = Array.from(new Set([...picked.map((c) => c.opportunityId), ...l.picked.map((c) => c.opportunityId)]));
    if (res.ok) {
      result.sent += 1;
      await recordBrief(admin, { teamId, investigatorId: l.person.id, linkId: link.linkId, coveredIds, status: "sent", providerId: res.id, now });
    } else {
      result.failed += 1;
      // The address went nowhere, so the link is withdrawn.
      await revokeLink(admin, { teamId, linkId: link.linkId, now });
      await recordBrief(admin, { teamId, investigatorId: l.person.id, linkId: link.linkId, coveredIds: [], status: "failed", error: res.error.slice(0, 300), now });
    }
  }
  return result;
}
