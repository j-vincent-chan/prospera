/**
 * Today in fixtures mode (Orbit plan, PR 5). Every person, record, date and
 * sentence here is invented. No real investigator or notice belongs in this
 * file: the repository is public.
 *
 * The facts are read off the same invented records the opportunity pages
 * use (`fixturePageFacts`), so Today and an opportunity's page can never
 * tell two stories. Where each person stands on the Outreach board is worked
 * out by the board's own rule (`matchView`), as it is for a live team.
 */
import { addDays, shortDate } from "@/lib/orbit/dates";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_REPLY_WINDOW_DAYS, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER, fixtureAddedAt, type FixtureNoticeKey, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { matchState } from "@/lib/orbit/state";
import type { StripDate, TodayFacts, TodayMatch, TodayNotice, TodayPair } from "@/lib/orbit/today";
import { matchView } from "@/lib/outreach/matches";

/** The notices that joined the queue since the invented last visit, the Friday before. */
const FRESH: ReadonlySet<FixtureNoticeKey> = new Set<FixtureNoticeKey>(["therapy"]);

/** The window the New row reports on, as the classic strip words it. */
export const FIXTURE_SINCE = "Since Dec 18";

const PERSON_KEY = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p.key]));

/** The records Today is built from, in the invented world. */
export function fixtureTodayFacts(opts: { community: string | null; includeLeads: boolean; /** A looking aid: Maya Chen found the rural notice by searching from her own page and said she is interested. Nobody is in range for that notice. */ searched?: boolean }): TodayFacts {
  const today = FIXTURE_TODAY;
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const notices = new Map<string, TodayNotice>();
  const matches: TodayMatch[] = [];
  const pairs: TodayPair[] = [];

  for (const n of FIXTURE_NOTICES) {
    const page = fixturePageFacts(n.id, opts);
    if (!page) continue;
    notices.set(n.id, { notice: page.notice, overlay: page.overlay, check: page.check, finding: page.finding, fresh: FRESH.has(n.key) });
    const members = page.community?.members ?? null;
    for (const p of page.people) {
      if (members && !members.has(p.id)) continue;
      const personKey = PERSON_KEY.get(p.id) as FixturePersonKey | undefined;

      if (p.tier === "strong" || p.tier === "moderate" || p.tier === "exploratory") {
        const state = matchState({ tier: p.tier, decision: p.decision, recipient: p.recipient }, { today, includeLeads: opts.includeLeads })?.state;
        if (state) pairs.push({ opportunityId: n.id, investigatorId: p.id, name: p.name, tier: p.tier, state, eligibility: p.eligibility });
      }

      const r = p.recipient;
      if (!r || r.removedAt) continue;
      const view = matchView({ status: r.status, contactedAt: r.contactedAt, pursuitStage: r.pursuitStage, nextStep: null, nextStepDate: null, itemStage: "contacting", routingDate: null, confirmed: p.decision?.status === "confirmed", replyWindowDays: FIXTURE_REPLY_WINDOW_DAYS, council: null, today });
      if (!view) continue;
      const sent = p.thread.filter((t) => t.kind === "sent").map((t) => t.when).sort();
      const reply = p.thread.filter((t) => t.kind === "reply").pop() ?? null;
      matches.push({
        recipientId: r.id,
        opportunityId: n.id,
        investigatorId: p.id,
        name: p.name,
        title: page.notice.title,
        state: view.state,
        group: view.group,
        addedAt: personKey ? fixtureAddedAt(n.key, personKey) : r.contactedAt,
        contactedAt: r.contactedAt,
        repliedAt: r.repliedAt,
        replyNote: reply?.body ?? null,
        lastSentAt: sent.length ? sent[sent.length - 1]! : null,
        tier: p.tier,
      });
    }
  }

  if (opts.searched) {
    const rural = FIXTURE_NOTICES.find((n) => n.key === "rural")!;
    const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
    const members = community ? fixturePageFacts(rural.id, opts)?.community?.members ?? null : null;
    if (!members || members.has(maya.id)) {
      matches.push({ recipientId: "00000000-0000-4000-8000-000000000961", opportunityId: rural.id, investigatorId: maya.id, name: maya.name, title: rural.title, state: "replied_interested", group: "now", addedAt: `${today}T15:00:00Z`, contactedAt: null, repliedAt: `${today}T15:00:00Z`, replyNote: null, lastSentAt: null, tier: null, bySearch: true });
    }
  }

  return {
    today,
    calendar: "ucsf",
    replyWindowDays: FIXTURE_REPLY_WINDOW_DAYS,
    since: FIXTURE_SINCE,
    notices,
    matches,
    pairs,
    matching: "ready",
    board: true,
    viewer: { id: FIXTURE_VIEWER.id, name: FIXTURE_VIEWER.name },
    office: FIXTURE_TEAM.name,
    community: community ? { label: community.label, slug: community.slug } : null,
    classic: false,
  };
}

const INVENTED_TITLES = [
  "Islet imaging methods",
  "Community diabetes prevention",
  "Autoimmune registry studies",
  "Beta cell replacement",
  "Pediatric immune tolerance",
  "Tissue repair signals",
  "Early detection cohorts",
  "T cell engineering",
  "Metabolic risk in adolescents",
  "Inflammation biomarkers",
  "Rural clinic networks",
  "Single-cell atlases",
];

/**
 * Invented dates for looking at the strip with none, one or many on it. Only
 * the fixtures page asks for these, through its `dates` address parameter:
 * the plan's done-when names 0, 1 and 25 dates. Several land within a few
 * days of each other on purpose, since crowding is what the layout is for.
 */
export function fixtureStripDates(count: number, today: string = FIXTURE_TODAY): StripDate[] {
  const out: StripDate[] = [];
  for (let i = 0; i < Math.max(0, Math.min(60, Math.floor(count))); i++) {
    // A spread across twelve weeks with clusters: steps of 1, 2, 3 and 6 days.
    const day = count === 1 ? 23 : 2 + Math.floor(i / 4) * 12 + [0, 1, 3, 6][i % 4]!;
    const date = addDays(today, day);
    const kind = i % 3 === 0 ? "internal" : "sponsor";
    out.push({ id: `strip:${i}`, day, date, kind, title: INVENTED_TITLES[i % INVENTED_TITLES.length]!, sub: `${shortDate(date, today)} · ${kind === "internal" ? "Internal deadline" : "Application"}`, href: "/orbit/opportunities" });
  }
  return out;
}
