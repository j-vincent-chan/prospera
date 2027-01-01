/**
 * Overview in the Investigator view (owner's request, 2026-12-30): what the
 * page leads with, which records stand behind each opportunity, and the one
 * sentence about funding. Pure: no database, no network, no model.
 *
 * Overview has one job the other sections do not: it connects the person's
 * work over time to their opportunities, and asks what only they can
 * answer. Each record still lives in its own section, and every row here
 * says which.
 *
 *   - **The lead** is the first of these that holds: an unanswered
 *     opportunity that rests on records in the drawing; a paper only they
 *     can settle; a grant of their own that ends within a year; a part of
 *     the record that is not loaded; and otherwise that nothing waits.
 *   - **The records behind an opportunity** are the marks its stored answer
 *     cites (`career.lit`), found by PubMed, NIH or registry number when
 *     the match was made. Nothing here judges one, and no reason is given:
 *     the reasons were written for the office.
 *   - **Funding** is said by the same rule as everywhere else
 *     (`ownFundingWords`), so Overview and Funding cannot disagree.
 *   - **A grant's theme** is the leading theme among the papers that
 *     acknowledge it (`grant-themes.ts`). It colours the grant, and its row
 *     says it in words.
 *
 * As everywhere on the investigator's side: no tier, no score, no gap, no
 * reason, and nobody else's name. Every sentence is fixed words around a
 * stored title, date or count.
 */
import { calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import { TRIALS_ANCHOR, type MeTab } from "@/lib/orbit/investigator/me-tabs";
import type { CardFacts } from "@/lib/orbit/investigator/model";
import { investigatorPath, opportunitiesPath, opportunityPath } from "@/lib/orbit/links/paths";
import { awardTypesOf, sharedAward } from "@/lib/orbit/people/award-kind";
import { awardWhen, trialWhen, type CareerView } from "@/lib/orbit/people/career";
import { awardPartWord, trialStatusWord } from "@/lib/orbit/people/funding";
import type { PaperRow } from "@/lib/orbit/people/papers";
import { ownFundingWords, wholeMonths, type OwnFunding } from "@/lib/orbit/people/profile";
import { SOON_DAYS } from "@/lib/orbit/people/profile-rules";
import type { GrantRow, TrialRow } from "@/lib/orbit/people/research";
import { numberWord } from "@/lib/orbit/today-words";
import { buildChange, type ChangeView } from "@/lib/orbit/investigator/overview-timeline";
import { EVIDENCE_ANCHOR, EVIDENCE_PARAM } from "@/lib/orbit/investigator/evidence";
import { buildGrantThemes, grantThemeWords, type GrantTheme } from "@/lib/orbit/investigator/grant-themes";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const monthYear = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** The address that names what is chosen on Overview, so coming back from an opportunity finds it as it was left. */
export const AGAINST_PARAM = "against";
export const RECORD_PARAM = "rec";
/** The opportunity page was opened from Overview, and its way back leads there. */
export const FROM_OVERVIEW = "overview" as const;
/** Where an award's row is on Funding, for a link that opens that grant. */
export const awardAnchor = (key: string): string => `award-${key.replace(/[^A-Za-z0-9_-]/g, "-")}`;

/** Pure. Overview with an opportunity chosen, and a record under it. */
export function overviewPath(token: string, against: string | null, record?: string | null): string {
  const q = new URLSearchParams();
  if (against) q.set(AGAINST_PARAM, against);
  if (record) q.set(RECORD_PARAM, record);
  const s = q.toString();
  return `${investigatorPath(token)}${s ? `?${s}` : ""}`;
}

/** Pure. One opportunity's page, opened from Overview with this record under the chosen opportunity. */
export function opportunityFromOverview(token: string, id: string, record?: string | null): string {
  const q = new URLSearchParams({ from: FROM_OVERVIEW });
  if (record) q.set(RECORD_PARAM, record);
  return `${opportunityPath(token, id)}?${q}`;
}

/** The same page, opened on the reasons behind the match: the way back still keeps the selection. */
export function evidenceFromOverview(token: string, id: string, record?: string | null): string {
  return `${opportunityFromOverview(token, id, record)}&${EVIDENCE_PARAM}=1#${EVIDENCE_ANCHOR}`;
}

/** One record as the list beside the drawing reads it. The key is the mark's: "p:{PubMed number}", "g:{award key}", "t:{registry number}". */
export type OverviewRecord = {
  key: string;
  kind: "Paper" | "Grant" | "Shared program" | "Study";
  /** What it is, over its title in the list: "Paper · 2026 · T cell regulation", "Your grant · R01DK133645", "Study · Recruiting". */
  line: string;
  title: string;
  date: string;
  /** The person's part in it. Null where none is on record. */
  role: string | null;
  /** Where the record came from: "PubMed 31234567". */
  source: string;
  /** The source's own page. */
  href: string | null;
  /** The section it lives in, and the link there. */
  tab: Exclude<MeTab, "overview" | "collaborators">;
  where: string;
  /** Where it is on that page: an award's own row on Funding, the studies on Research. */
  anchor: string | null;
  /** A grant of their own: its theme and how many of their papers it rests on, or why it has none. Absent where the papers' grants have not been read. */
  theme?: string;
};

/** Pure. A paper as the list reads it. The browser holds every paper's row already, so this is run there for the one that is chosen. */
export function paperRecord(p: Pick<PaperRow, "pmid" | "title" | "year" | "part" | "journal" | "theme">): OverviewRecord {
  return {
    key: `p:${p.pmid}`,
    kind: "Paper",
    line: ["Paper", p.year, p.theme].filter(Boolean).join(" · "),
    title: p.title,
    date: [p.year ?? "No year on record", p.journal].filter(Boolean).join(" · "),
    role: p.part || null,
    source: `PubMed ${p.pmid}`,
    href: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(p.pmid)}/`,
    tab: "research",
    where: "Open your papers in Research",
    anchor: null,
  };
}

/** Pure. `theme` is what is said of a grant of their own (`grantThemeWords`). */
export function awardRecord(g: GrantRow, theme?: string | null): OverviewRecord {
  const shared = sharedAward(g);
  const type = awardTypesOf(g.number).join("/");
  return {
    ...(theme && !shared ? { theme } : {}),
    key: `g:${g.key}`,
    kind: shared ? "Shared program" : "Grant",
    line: [shared ? "Shared grant" : "Your grant", g.number ?? (type || null)].filter(Boolean).join(" · "),
    title: g.title,
    date: awardWhen(g),
    role: g.roles.length ? g.roles.map(awardPartWord).join(", ") : null,
    source: g.number ? `NIH RePORTER ${g.number}` : "NIH RePORTER",
    href: g.href,
    tab: "grants",
    where: shared ? "Open this program in Funding" : `Open this ${type || "grant"} in Funding`,
    anchor: awardAnchor(g.key),
  };
}

/** Pure. */
export function trialRecord(t: TrialRow, today: string): OverviewRecord {
  return {
    key: `t:${t.nct}`,
    kind: "Study",
    line: t.status ? `Study · ${trialStatusWord(t.status)}` : "Study",
    title: t.title,
    date: trialWhen(t, today),
    role: t.role,
    source: `ClinicalTrials.gov ${t.nct}`,
    href: /^NCT\d+$/i.test(t.nct) ? `https://clinicaltrials.gov/study/${t.nct}` : null,
    tab: "research",
    where: "Open your studies in Research",
    anchor: TRIALS_ANCHOR,
  };
}

/** One opportunity the record can be read against, as a button over the drawing. */
export type OverviewOpp = {
  id: string;
  title: string;
  /** "NIH · NIDDK · R01 · Due Feb 16". */
  meta: string;
  /** "Show the 4 records behind it". */
  hint: string;
  /** The marks its stored answer cites, papers first and the newest of them first. */
  keys: string[];
  /** Its own page, opened from here. */
  href: string;
};

export type OverviewLead = {
  rule: "opportunity" | "waiting" | "ending" | "missing" | "quiet";
  eyebrow: string;
  text: string;
  sub: string | null;
  /** What the button does: light an opportunity's records, go to the question only they can answer, or open a page. */
  action: { do: "show"; id: string; label: string } | { do: "ask"; label: string } | { do: "open"; href: string; label: string };
  second: { href: string; label: string } | null;
};

export type OverviewFunding = {
  /** "missing": the awards are not loaded, which is not the same as none. */
  state: "missing" | "none" | "ready";
  own: string;
  shared: string | null;
  /** Each grant still running, from today to the day it ends, on one scale. */
  bars: Array<{ key: string; kind: "own" | "shared"; /** "Yours" or "Shared". */ tag: string; /** Its NIH number, or its type where none is on record. */ name: string; ends: string; /** From 0 to 1 of the longest. */ width: number; /** Beside its bar in the drawing: "Your R01 ends Aug 2027". */ mark: string }>;
  /** Where the scale ends: the month the last of them ends. Null with none to draw. */
  until: string | null;
  open: { href: string; label: string };
};

export type MeOverview = {
  lead: OverviewLead;
  opps: OverviewOpp[];
  /** Every grant and study in the drawing, by its mark's key. Papers are read from their own rows (`paperRecord`). */
  bars: Record<string, OverviewRecord>;
  /** What the list shows before anything is chosen: what is running now, then the newest papers they led. */
  current: string[];
  funding: OverviewFunding;
  /** Each lane of the drawing: something to draw, none on record, or never loaded. None is not the same as missing, and the lane says which. */
  lanes: { grants: "ready" | "none" | "missing"; studies: "ready" | "none" | "missing" };
  /** How the themes of their papers have shifted, counted from the dated papers. */
  change: ChangeView;
  /** The theme each grant of their own is drawn in, by the grant's key: the leading theme among the papers that acknowledge it. A grant with none is absent, and drawn plain. */
  grantThemes: Record<string, GrantTheme>;
};

const CURRENT_SHOWN = 5;
/** The most opportunities offered as buttons. The rest are on Opportunities. */
export const OVERVIEW_OPPS = 6;

const answered = (c: CardFacts): boolean => (c.invitation ? Boolean(c.invitation.answer) : Boolean(c.own || c.asked));

/** "Due Feb 16", or what stands in for a date. */
function dueWord(c: CardFacts, today: string): string | null {
  const n = c.notice;
  if (n.due) return `Due ${shortDate(n.due, today)}`;
  if (n.rolling) return "No deadline";
  return n.dueNote ?? null;
}

/**
 * Pure. Overview's own parts, from what My research has already built.
 * `cards` are the person's opportunities with a cited record, in their
 * page's order, and `career` the drawing they are read against.
 */
export function buildMeOverview(input: { token: string; today: string; office: string; cards: readonly CardFacts[]; career: CareerView; papers: readonly PaperRow[]; grants: readonly GrantRow[] | null; trials: readonly TrialRow[] | null; funding: OwnFunding; waiting: number; /** Corrections can be made in the sections. */ fix: boolean; /** The grant numbers each paper acknowledges, by PubMed number. Null or absent: not read. */ acknowledged?: ReadonlyMap<string, readonly string[]> | null }): MeOverview {
  const { token, today, career, funding } = input;
  // A line of time is drawn wherever one record has a date. A record too thin to say much about is still drawn.
  const drawing = career.axis != null;
  const thin = career.mode !== "drawing";
  const paperOf = new Map<string, PaperRow>(input.papers.map((p) => [`p:${p.pmid}`, p]));

  // ---- Each grant of their own takes the leading theme among the papers that acknowledge it.
  const ownGrants = (input.grants ?? []).filter((g) => !sharedAward(g));
  const themes = buildGrantThemes({ grants: ownGrants, papers: input.papers.filter((p) => !p.note), themes: career.legend.filter((l) => l.rgb != null), acknowledged: input.acknowledged ?? null });

  const bars: Record<string, OverviewRecord> = {};
  for (const g of input.grants ?? []) bars[`g:${g.key}`] = awardRecord(g, grantThemeWords(themes, g.key));
  for (const t of input.trials ?? []) bars[`t:${t.nct}`] = trialRecord(t, today);

  // ---- The opportunities, each with the marks behind it in the order the list reads them.
  const rank = (key: string): number => (key.startsWith("p:") ? 0 : bars[key]?.kind === "Grant" ? 1 : bars[key]?.kind === "Shared program" ? 2 : 3);
  const ordered = (keys: readonly string[]): string[] =>
    keys
      .filter((k) => paperOf.has(k) || bars[k])
      .sort((a, b) => rank(a) - rank(b) || (paperOf.get(b)?.year ?? 0) - (paperOf.get(a)?.year ?? 0) || a.localeCompare(b));
  const opps: OverviewOpp[] = !drawing
    ? []
    : input.cards
        .map((c) => ({ c, keys: ordered(career.lit[c.opportunityId] ?? []) }))
        .filter((o) => o.keys.length > 0)
        .slice(0, OVERVIEW_OPPS)
        .map(({ c, keys }) => ({
          id: c.opportunityId,
          title: c.notice.title,
          meta: [c.notice.funder, ...c.notice.ics, c.notice.code, dueWord(c, today)].filter(Boolean).join(" · "),
          hint: keys.length === 1 ? "Show the record behind it" : `Show the ${keys.length} records behind it`,
          keys,
          href: opportunityPath(token, c.opportunityId),
        }));

  // ---- What the list shows first: what is running now, then the newest papers they led.
  const running = [...funding.running.map((g) => `g:${g.key}`), ...funding.shared.map((g) => `g:${g.key}`)].filter((k) => bars[k]);
  const newest = [...input.papers].filter((p) => !p.note && p.year != null).sort((a, b) => Number(b.led) - Number(a.led) || b.year! - a.year! || a.pmid.localeCompare(b.pmid));
  const current = [...running.slice(0, 2), ...newest.map((p) => `p:${p.pmid}`)].slice(0, CURRENT_SHOWN);

  // ---- Funding, by the rule the Funding page says it with.
  const words = ownFundingWords("", funding, today, true);
  const horizon = Math.max(1, ...[...funding.running, ...funding.shared].map((g) => (g.end ? calendarDaysBetween(today, g.end) : 0)));
  const types = (key: string): string => awardTypesOf(input.grants?.find((g) => g.key === key)?.number).join("/");
  const numberOf = (key: string): string | null => input.grants?.find((g) => g.key === key)?.number ?? null;
  const fundingBars: OverviewFunding["bars"] = [
    ...funding.running.map((g) => {
      const type = g.types.join("/");
      return { key: g.key, kind: "own" as const, tag: "Yours", name: numberOf(g.key) ?? (type || "Grant"), ends: `ends ${monthYear(g.end)}`, width: Math.max(0.04, calendarDaysBetween(today, g.end) / horizon), mark: `Your ${type || "grant"} ends ${monthYear(g.end)}` };
    }),
    ...funding.shared.map((g) => {
      const type = types(g.key);
      return { key: g.key, kind: "shared" as const, tag: "Shared", name: numberOf(g.key) ?? (type || "Program"), ends: g.end ? `runs to ${monthYear(g.end)}` : "no end date on record", width: g.end ? Math.max(0.04, calendarDaysBetween(today, g.end) / horizon) : 1, mark: g.end ? `Shared ${type || "program"} runs to ${monthYear(g.end)}` : `Shared ${type || "program"}` };
    }),
  ];
  const lastEnd = [...funding.running, ...funding.shared].map((g) => g.end).filter((e): e is string => !!e).sort().pop() ?? null;
  const first = funding.running[0] ?? null;
  const firstType = first?.types.length === 1 ? first.types[0]! : "grant";
  const fundingView: OverviewFunding = {
    state: !funding.loaded ? "missing" : fundingBars.length ? "ready" : "none",
    own: funding.loaded ? words.own : `${words.own} That is missing, not zero.`,
    shared: words.shared,
    bars: fundingBars,
    until: lastEnd ? monthYear(lastEnd) : null,
    open: first ? { href: `${investigatorPath(token, "grants")}#${awardAnchor(first.key)}`, label: `Open ${funding.running.length === 1 ? "this" : "the first"} ${firstType} in Funding` } : { href: investigatorPath(token, "grants"), label: "Open Funding" },
  };

  // ---- None is said apart from missing, lane by lane.
  const laneOf = (rows: readonly unknown[] | null): "ready" | "none" | "missing" => (rows == null ? "missing" : rows.length ? "ready" : "none");
  const lanes = { grants: laneOf(input.grants), studies: laneOf(input.trials) };

  // ---- The lead: the first rule that holds.
  const counted = input.papers.filter((p) => !p.note).length;
  const toOpps = { href: opportunitiesPath(token), label: "Browse open opportunities" };
  let lead: OverviewLead;
  const open = opps.find((o) => !answered(input.cards.find((c) => c.opportunityId === o.id)!)) ?? null;
  const soon = funding.running.find((g) => calendarDaysBetween(today, g.end) < SOON_DAYS) ?? null;
  if (open) {
    const card = input.cards.find((c) => c.opportunityId === open.id)!;
    const n = open.keys.length;
    const due = card.notice.due?.slice(0, 10) ?? null;
    // The date is set against their own grant only where there is one such grant, it ends after the date, and within the years a renewal is thought about.
    const own = funding.running.length === 1 ? funding.running[0]! : null;
    const months = own && due && due < own.end ? wholeMonths(due, own.end) : 0;
    const ownWord = own?.types.length === 1 ? own.types[0]! : "grant";
    const beforeOwn = !!due && months >= 1 && months <= 24;
    const when = !due ? "" : beforeOwn ? `, and it is due ${numberWord(months).toLowerCase()} ${months === 1 ? "month" : "months"} before your own ${ownWord} ends` : `, and it is due ${shortDate(due, today)}`;
    // Named by who funds it and what kind it is, where both are short: "An open NIDDK R01".
    const who = [card.notice.ics.length === 1 ? card.notice.ics[0] : card.notice.funder, card.notice.code].filter((w): w is string => !!w).join(" ");
    const what = who && who.length <= 24 ? (card.notice.code ? who : `${who} opportunity`) : "opportunity";
    lead = {
      rule: "opportunity",
      eyebrow: card.invitation ? `Sent to you by ${input.office}` : "Worth your attention",
      text: `An open ${what} draws on ${numberWord(n).toLowerCase()} of your records${when}.`,
      sub: `“${open.title}”. ${open.meta}.`,
      action: { do: "show", id: open.id, label: n === 1 ? "Show the record behind this opportunity" : `Show the ${n} records behind this opportunity` },
      // The sentence that names their own grant leads to it. The opportunity itself is one press away once its records are shown.
      second: beforeOwn && own ? { href: `${investigatorPath(token, "grants")}#${awardAnchor(own.key)}`, label: `Open your ${ownWord} in Funding` } : { href: opportunityFromOverview(token, open.id), label: "Open the opportunity" },
    };
  } else if (input.waiting > 0) {
    const n = input.waiting;
    lead = {
      rule: "waiting",
      eyebrow: "Only you can answer",
      text: n === 1 ? "One paper carries your name, and only you can say whether it is yours." : `${numberWord(n)} papers carry your name, and only you can say whether they are yours.`,
      sub: "They are not counted until you say.",
      action: { do: "ask", label: n === 1 ? "Answer about this paper" : "Answer about these papers" },
      second: opps.length ? null : toOpps,
    };
  } else if (soon) {
    lead = {
      rule: "ending",
      eyebrow: "Your funding",
      text: words.own,
      sub: words.shared,
      action: { do: "open", href: fundingView.open.href, label: fundingView.open.label },
      second: toOpps,
    };
  } else if (input.grants == null || input.trials == null || thin) {
    const missing = [input.grants == null ? "your grants" : null, input.trials == null ? "your studies" : null].filter((s): s is string => s != null);
    const has = counted ? `Prospera has ${counted === 1 ? "one" : numberWord(counted).toLowerCase()} of your papers so far` : "Prospera has none of your papers yet";
    const toGrants = { href: investigatorPath(token, "grants"), label: "Add a missing grant in Funding" };
    lead = {
      rule: "missing",
      eyebrow: "Your record so far",
      text: missing.length ? `${has}, and ${missing.join(" and ")} have not been loaded yet.` : `${has}, which is too few to say much about.`,
      sub: "That is missing information, not a judgement of your work. Opportunities will be connected as more of your record arrives.",
      action: counted ? { do: "open", href: investigatorPath(token, "research"), label: counted === 1 ? "Check the paper in Research" : `Check the ${counted} papers in Research` } : input.fix ? { do: "open", ...toGrants } : { do: "open", ...toOpps },
      second: counted && input.fix ? toGrants : counted ? toOpps : null,
    };
  } else {
    lead = {
      rule: "quiet",
      eyebrow: "Today",
      text: "Nothing needs your attention today.",
      sub: opps.length ? `You have answered about every opportunity on your page. ${lower(countOf(opps.length, "opportunity rests", "opportunities rest"))} on your records, and you can still read your work against ${opps.length === 1 ? "it" : "them"} below.` : `When Prospera connects an opportunity with your records, or ${input.office} sends you one, it shows here first.`,
      action: { do: "open", ...toOpps },
      second: null,
    };
  }

  return { lead, opps, bars, current, funding: fundingView, lanes, change: buildChange(career), grantThemes: themes.by };
}
