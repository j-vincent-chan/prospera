/**
 * The Pipeline in fixtures mode (Orbit plan, PR 7). Every person, record,
 * date and sentence here is invented. No real investigator or notice belongs
 * in this file: the repository is public.
 *
 * The rows are read off the same invented records the opportunity pages use
 * (`fixturePageFacts`), and each is placed by the Outreach board's own rule
 * (`matchView`), as it is for a live team. So the Pipeline, Today and an
 * opportunity's page tell one story.
 *
 * That story opens with nobody past Answered. `later` adds four invented
 * later stages, so the other columns and the parked list can be looked at.
 * They exist only here and change no other screen.
 */
import { internalRoutingDate } from "@/lib/funding-opportunities/receipt-cycles";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_REPLY_WINDOW_DAYS, FIXTURE_TODAY, type FixtureNoticeKey, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { DateFacts, EndedFacts, LiveFacts, OwnStep, PipelineFacts, PipelineView } from "@/lib/orbit/pipeline/model";
import { matchView, type MatchState } from "@/lib/outreach/matches";

const PERSON = new Map(FIXTURE_PEOPLE.map((p) => [p.key, p]));
const NOTICE = new Map(FIXTURE_NOTICES.map((n) => [n.key, n]));

/** The day the office said it would look again, for the two people still to answer. */
const STEPS: Readonly<Record<string, OwnStep>> = {
  "cohort~omar": { text: "Look again", date: "2026-12-18" },
  "tolerance~maya": { text: "Look again", date: "2026-12-24" },
};

const laterId = (n: number): string => `00000000-0000-4000-8000-0000007${String(n).padStart(5, "0")}`;

type Later = { notice: FixtureNoticeKey; person: FixturePersonKey; state: MatchState; changedAt: string; step?: OwnStep };

/** Invented later stages, for looking at the columns the story does not reach. */
const LATER_LIVE: readonly Later[] = [
  { notice: "therapy", person: "ines", state: "pursuing", changedAt: "2026-12-08T17:00:00Z", step: { text: "Draft the aims page", date: "2027-01-11" } },
  { notice: "repair", person: "eli", state: "submitted", changedAt: "2026-12-11T17:00:00Z" },
];

const LATER_ENDED: ReadonlyArray<{ notice: FixtureNoticeKey; person: FixturePersonKey; end: EndedFacts["end"]; outcome: EndedFacts["outcome"]; note: string | null; changedAt: string }> = [
  { notice: "early", person: "theo", end: "outcome", outcome: "funded", note: null, changedAt: "2026-11-20T17:00:00Z" },
  { notice: "memory", person: "eli", end: "closed", outcome: null, note: "Not this cycle. Ask again in the spring.", changedAt: "2026-12-02T17:00:00Z" },
  { notice: "spatial", person: "sana", end: "parked", outcome: null, note: "Waiting on the imaging core.", changedAt: "2026-12-12T17:00:00Z" },
];

/** The records the Pipeline is built from, in the invented world. */
export function fixturePipelineFacts(opts: { community: string | null; view: PipelineView; later: boolean }): PipelineFacts {
  const today = FIXTURE_TODAY;
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const members = community ? new Set(FIXTURE_PEOPLE.filter((p) => p.communities.includes(community.slug)).map((p) => p.id)) : null;

  const live: LiveFacts[] = [];
  const dates: DateFacts[] = [];
  const keyOf = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p.key]));

  for (const n of FIXTURE_NOTICES) {
    const page = fixturePageFacts(n.id, { community: null, includeLeads: false });
    if (!page) continue;
    for (const p of page.people) {
      const r = p.recipient;
      if (!r || r.removedAt) continue;
      const view = matchView({ status: r.status, contactedAt: r.contactedAt, pursuitStage: r.pursuitStage, nextStep: null, nextStepDate: null, itemStage: "contacting", routingDate: null, confirmed: p.decision?.status === "confirmed", replyWindowDays: FIXTURE_REPLY_WINDOW_DAYS, council: null, today });
      if (!view) continue;
      const personKey = keyOf.get(p.id);
      live.push({
        recipientId: r.id,
        opportunityId: n.id,
        investigatorId: p.id,
        name: p.name,
        title: page.notice.title,
        state: view.state,
        contactedAt: r.contactedAt,
        repliedAt: r.repliedAt,
        stageChangedAt: null,
        due: page.notice.due,
        step: (personKey && STEPS[`${n.key}~${personKey}`]) || null,
        thread: p.thread.map((t) => ({ head: t.head, body: t.body })),
      });
    }
    if (page.notice.due) {
      dates.push({ date: page.notice.due, kind: page.notice.loi != null && page.notice.loi === page.notice.due ? "letter" : "sponsor", opportunityId: n.id });
      dates.push({ date: internalRoutingDate(page.notice.due, { days: 5, dayType: "business", holidayCalendar: "ucsf" }), kind: "routing", opportunityId: n.id });
    }
    // The campus program's deadline: the published one, else the one the team recorded.
    const internal = page.overlay?.internalDue ?? (page.check?.state === "known" ? page.check.reportedDue : null);
    if (internal) dates.push({ date: internal, kind: "internal", opportunityId: n.id });
  }

  const ended: EndedFacts[] = [];
  if (opts.later) {
    LATER_LIVE.forEach((x, i) => {
      const person = PERSON.get(x.person)!;
      const notice = NOTICE.get(x.notice)!;
      live.push({ recipientId: laterId(i + 1), opportunityId: notice.id, investigatorId: person.id, name: person.name, title: notice.title, state: x.state, contactedAt: "2026-11-30T17:00:00Z", repliedAt: "2026-12-03T17:00:00Z", stageChangedAt: x.changedAt, due: notice.sponsorDate, step: x.step ?? null, thread: [] });
    });
    LATER_ENDED.forEach((x, i) => {
      const person = PERSON.get(x.person)!;
      const notice = NOTICE.get(x.notice)!;
      ended.push({ recipientId: laterId(i + 11), opportunityId: notice.id, investigatorId: person.id, name: person.name, title: notice.title, end: x.end, outcome: x.outcome, note: x.note, changedAt: x.changedAt });
    });
  }

  for (const m of live) if (m.step?.date) dates.push({ date: m.step.date, kind: "follow", opportunityId: m.opportunityId, recipientId: m.recipientId, text: m.step.text });

  return {
    today,
    view: opts.view,
    community: community ? { label: community.label, slug: community.slug } : null,
    members,
    live,
    ended,
    replyWindowDays: FIXTURE_REPLY_WINDOW_DAYS,
    canMove: true,
    dates: opts.view === "dates" ? dates : null,
  };
}
