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
import { FIXTURE_EXTRAS } from "@/lib/orbit/fixtures/catalog";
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
export function fixtureTodayFacts(opts: { community: string | null; includeLeads: boolean; /** A looking aid: Maya Chen found the rural notice by searching from her own page and said she is interested. Nobody is in range for that notice. */ searched?: boolean; /** Adds the notices that show the Dates rules: a date too near to start asking, a forecast, and NIH parent announcements (`FIXTURE_EXTRAS`). The page asks for them; the tests of the story itself do not. */ extras?: boolean }): TodayFacts {
  const today = FIXTURE_TODAY;
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const notices = new Map<string, TodayNotice>();
  const matches: TodayMatch[] = [];
  const pairs: TodayPair[] = [];

  // With `extras`, the day also holds a date too near to start asking and a forecast, so the rules for both can be seen.
  const listed: Array<{ id: string; key: FixtureNoticeKey | null }> = [...FIXTURE_NOTICES, ...(opts.extras ? [FIXTURE_EXTRAS.short, FIXTURE_EXTRAS.forecast].map((x) => ({ id: x.id, key: null })) : [])];
  for (const n of listed) {
    const page = fixturePageFacts(n.id, opts);
    if (!page) continue;
    notices.set(n.id, { notice: page.notice, overlay: page.overlay, check: page.check, finding: page.finding, fresh: n.key != null && FRESH.has(n.key) });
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
        addedAt: personKey && n.key ? fixtureAddedAt(n.key, personKey) : r.contactedAt,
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
    parents: opts.extras ? FIXTURE_EXTRAS.parents : [],
    settled: opts.extras ? fixtureSettled() : [],
  };
}

/** Lines the invented viewer settled earlier, for the Settled tab. The oldest is past thirty days and is not shown. */
function fixtureSettled(): TodayFacts["settled"] {
  const notice = (key: FixtureNoticeKey) => FIXTURE_NOTICES.find((n) => n.key === key)!;
  const person = (key: FixturePersonKey) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const line = (n: number, at: string, key: FixtureNoticeKey, text: string, undo: NonNullable<TodayFacts["settled"]>[number]["undo"]) => ({ id: `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`, rowId: `sample:${n}`, opportunityId: notice(key).id, noticeTitle: notice(key).title, line: text, undo, settledAt: at });
  return [
    line(1, "2026-12-18T17:20:00Z", "memory", `Shortlisted ${person("maya").name} for ${notice("memory").title}. Nothing has been sent.`, { do: "shortlist", opportunityId: notice("memory").id, people: [{ investigatorId: person("maya").id, decidedAt: "2026-12-18T17:20:00Z" }] }),
    line(2, "2026-12-17T19:05:00Z", "tolerance", `Message sent to ${person("maya").name.split(" ")[0]}. Now waiting on them.`, null),
    line(3, "2026-12-10T16:40:00Z", "pilot", `Set aside ${notice("pilot").title} for the team.`, { do: "set_aside", opportunityId: notice("pilot").id, people: [person("eli").id] }),
    line(4, "2026-11-12T16:00:00Z", "rural", `Set aside ${notice("rural").title} for the team.`, null),
  ];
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
    // Past twenty-five, the rest fall on the days the first ones took, to look at a day that has several dates.
    const at = i >= 25 ? (i - 25) % 6 : i;
    const day = count === 1 ? 23 : 2 + Math.floor(at / 4) * 12 + [0, 1, 3, 6][at % 4]!;
    const date = addDays(today, day);
    const kind = i % 3 === 0 ? "internal" : "sponsor";
    out.push({ id: `strip:${i}`, day, date, kind, title: INVENTED_TITLES[i % INVENTED_TITLES.length]!, sub: `${shortDate(date, today)} · ${kind === "internal" ? "Internal deadline" : "Application"}`, href: "/orbit/opportunities" });
  }
  return out;
}
