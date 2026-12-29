/**
 * "About this opportunity" on the notice page: whether it is open, and the
 * facts a strategist reads before deciding whom to ask — who funds it, how
 * much, who may apply, and its dates. Pure: stored values in, words out.
 *
 * Nothing here is worked out or summarised by Prospera. Each line is a stored
 * field of the notice, said plainly, and a field the notice does not give is
 * said to be "Not listed" where its absence matters (the amount, who may
 * apply, the next date) and left out where it does not.
 */
import { isPlaceholderDate } from "@/lib/funding-opportunities/receipt-cycles";
import { noticeStanding } from "@/lib/funding-opportunities/source-status";
import { countOf, calendarDaysBetween, shortDate } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

/** The stored fields the facts line does not already carry. All optional: a hand-built or fixture record may hold none. */
export type AboutFacts = {
  postedDate?: string | null;
  openDate?: string | null;
  closeDate?: string | null;
  expirationDate?: string | null;
  earliestStart?: string | null;
  /** Who may apply, as the sponsor lists it. */
  applicantTypes?: string | null;
  awardFloor?: number | null;
  expectedAwards?: number | null;
  loiNote?: string | null;
  clinicalTrialNote?: string | null;
};

export type AboutStatus = {
  word: "Open" | "Forecast" | "Closed";
  tone: "open" | "forecast" | "closed";
  /** One sentence under the word. Always present for a notice that cannot be applied to now, so that is never left to a date in small type. */
  note: string | null;
};

export type AboutGroup = { heading: string; items: Array<{ label: string; value: string }> };

export type About = {
  status: AboutStatus;
  /** The notice's own summary in full, when it runs past the opening already shown under the title. */
  summary: string | null;
  groups: AboutGroup[];
};

/** The sponsor feed's applicant codes, in words. */
const APPLICANT_WORDS: Record<string, string> = {
  state_governments: "state governments",
  county_governments: "county governments",
  city_or_township_governments: "city or township governments",
  special_district_governments: "special district governments",
  independent_school_districts: "school districts",
  public_and_state_institutions_of_higher_education: "public and state universities",
  private_institutions_of_higher_education: "private universities",
  federally_recognized_native_american_tribal_governments: "federally recognized Tribal governments",
  other_native_american_tribal_organizations: "other Tribal organizations",
  public_and_indian_housing_authorities: "public and Indian housing authorities",
  nonprofits_non_higher_education_with_501c3: "nonprofits with 501(c)(3) status",
  nonprofits_non_higher_education_without_501c3: "nonprofits without 501(c)(3) status",
  individuals: "individuals",
  for_profit_organizations_other_than_small_businesses: "larger businesses",
  small_businesses: "small businesses",
  unrestricted: "anyone",
  other: "others the notice names",
};
const APPLICANT_ORDER = Object.keys(APPLICANT_WORDS).sort((a, b) => Number(/universit/.test(APPLICANT_WORDS[b]!)) - Number(/universit/.test(APPLICANT_WORDS[a]!)));

/** Pure. Who may apply, in words: universities first, since that is what a campus office looks for. Text the sponsor wrote as words is left as it is. */
export function applicantWords(stored: string | null | undefined): string | null {
  const text = stored?.trim();
  if (!text) return null;
  const parts = text.split(/,\s*/);
  if (!parts.some((p) => p in APPLICANT_WORDS || p.includes("_"))) return text;
  const at = (p: string) => (p in APPLICANT_WORDS ? APPLICANT_ORDER.indexOf(p) : APPLICANT_ORDER.length - 1.5);
  const said = Array.from(new Set(parts)).sort((a, b) => at(a) - at(b)).map((p) => APPLICANT_WORDS[p] ?? p.replace(/_/g, " "));
  const joined = said.join(", ");
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const day = (iso: string | null | undefined, today: string): string | null => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? shortDate(iso.slice(0, 10), today) : null);

/** Pure. Open, forecast or closed, with the sentence that says what that means for this notice. */
export function aboutStatus(n: CatalogNotice, a: AboutFacts, today: string): AboutStatus {
  const standing = noticeStanding(n);
  if (n.bucket === "closed") {
    // The sponsor can still list a notice as open when no date is ahead. Both are said, so neither hides the other.
    if (standing.source === "open") {
      const why = standing.reason ? `: ${standing.reason}` : "";
      return { word: "Closed", tone: "closed", note: standing.actionability === "verify" ? `The sponsor lists this notice as open, but its dates need checking${why}. Nothing can be planned against it until they are settled.` : `The sponsor lists this notice as open, but nothing can be sent in now${why}.` };
    }
    const when = day(isPlaceholderDate(a.closeDate, today) ? null : a.closeDate, today) ?? day(a.expirationDate, today);
    const said = n.dueNote && /\d/.test(n.dueNote) ? `${n.dueNote}.` : when ? `Closed ${when}.` : "This notice is closed.";
    return { word: "Closed", tone: "closed", note: `${said} Applications are no longer accepted, and closed notices are not read against anyone.` };
  }
  if (n.bucket === "forecasted") {
    const opens = day(n.opens ?? a.openDate, today);
    return { word: "Forecast", tone: "forecast", note: opens ? `Not open yet. The sponsor expects to post it around ${opens}. There is no deadline until it opens.` : "Not open yet. The sponsor has announced it and given no opening date. There is no deadline until it opens." };
  }
  return { word: "Open", tone: "open", note: standing.actionability === "verify" && standing.reason ? `Open, and its dates need checking: ${standing.reason}.` : null };
}

/** Pure. The section. `lead` is the opening of the summary already shown under the title. */
export function aboutOf(n: CatalogNotice, summary: string | null, lead: string | null, a: AboutFacts | null | undefined, today: string): About {
  const facts = a ?? {};
  const groups: AboutGroup[] = [];
  const add = (heading: string, items: Array<[string, string | null | undefined]>) => {
    const kept = items.filter((i): i is [string, string] => Boolean(i[1]?.trim())).map(([label, value]) => ({ label, value: value.trim() }));
    if (kept.length) groups.push({ heading, items: kept });
  };

  add("Funder", [
    ["Sponsor", n.funder],
    [n.ics.length === 1 ? "Institute" : "Institutes", n.ics.length ? n.ics.join(", ") : null],
    ["Award type", [n.code, n.mechanism].filter(Boolean).join(" · ") || null],
    ["Notice number", n.number],
  ]);

  const floor = facts.awardFloor != null && facts.awardFloor > 0 ? facts.awardFloor : null;
  const amount = n.ceiling != null && n.ceiling > 0 ? (floor != null && floor < n.ceiling ? `${money(floor)} to ${money(n.ceiling)}` : `Up to ${money(n.ceiling)}`) : floor != null ? `From ${money(floor)}` : "Not listed";
  add("Award", [
    ["Amount", amount],
    // The catalog gives one figure and does not say what it covers, so the page does not guess.
    ["", n.ceiling != null && n.ceiling > 0 ? "The notice does not say whether this is for a year or for the whole award." : null],
    ["Expected awards", facts.expectedAwards != null && facts.expectedAwards > 0 ? String(facts.expectedAwards) : null],
  ]);

  const trial = n.trial === "required" ? "Required" : n.trial === "not_allowed" ? "Not allowed" : n.trial === "allowed" ? "Allowed, not required" : null;
  add("Who can apply", [
    ["Eligible applicants", applicantWords(facts.applicantTypes) ?? "Not listed"],
    ["Career stage", n.early ? "For early-stage or new investigators" : null],
    ["Clinical trials", [trial, facts.clinicalTrialNote?.trim()].filter(Boolean).join(". ") || null],
  ]);

  const closed = n.bucket === "closed";
  const forecast = n.bucket === "forecasted";
  const dueIn = n.due && !closed ? calendarDaysBetween(today, n.due) : null;
  const letter = n.loi != null && n.loi === n.due;
  add("Key dates", [
    ["Posted", day(facts.postedDate, today)],
    [forecast ? "Expected to open" : facts.openDate && facts.openDate.slice(0, 10) > today ? "Opens" : "Opened", day(forecast ? (n.opens ?? facts.openDate) : facts.openDate, today)],
    ["Letter of intent", n.loi ? [day(n.loi, today), facts.loiNote?.trim()].filter(Boolean).join(" · ") : facts.loiNote?.trim() || null],
    [closed ? "Closed" : letter ? "Full application" : "Next due", closed ? (day(isPlaceholderDate(facts.closeDate, today) ? null : facts.closeDate, today) ?? n.dueNote) : letter ? null : n.due ? `${day(n.due, today)} · ${dueIn === 0 ? "today" : `in ${countOf(dueIn ?? 0, "day")}`}` : forecast ? "None until it opens" : (n.dueNote ?? "Not listed")],
    ["Earliest start", day(facts.earliestStart, today)],
    [closed ? "Expired" : "Expires", day(facts.expirationDate, today)],
  ]);

  const whole = summary?.replace(/\s+/g, " ").trim() || null;
  const shown = lead?.replace(/…$/, "").trim() ?? "";
  return {
    status: aboutStatus(n, facts, today),
    // Only when there is more of it than the page already shows.
    summary: whole && whole.length > shown.length + 40 ? whole : null,
    groups,
  };
}
