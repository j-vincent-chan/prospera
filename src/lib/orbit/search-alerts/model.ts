/**
 * The email an investigator gets when new funding notices answer a search
 * they saved (owner's request, 2026-12-31). Pure: who is written to, and
 * the words. `run.ts` does the reading and the sending.
 *
 * It goes to the person alone, about their own saved searches. It says so,
 * and says how to stop it. It carries no grade, no reason and nobody else's
 * name: a search result is a notice and its facts.
 */

/** Set by hand to "1" to let the scheduled job send. Anything else, and it sends nothing. */
export const SEARCH_ALERTS_ENV = "ORBIT_SEARCH_ALERTS";
export const searchAlertsOn = (): boolean => process.env[SEARCH_ALERTS_ENV]?.trim() === "1";

/** The most notices listed under one search. The rest are counted. */
export const ALERT_LISTED = 8;
/** How far back a run looks at most, so switching the job on does not send weeks at once. */
export const ALERT_LOOKBACK_DAYS = 7;
/** The most people written to in one run. Anyone left is written to by the next. */
export const ALERT_MAX_PER_RUN = 40;

export type AlertNotice = { id: string; title: string; /** "NIH · NIDDK · R01 · Due Feb 16" */ facts: string; url: string | null };
export type AlertGroup = { query: string; notices: AlertNotice[]; /** How many more matched than are listed. */ more: number };

export type AlertPerson = { id: string; name: string; email: string | null; doNotContact: boolean; archived: boolean };

/** Pure. Whether this person is written to, and why not. */
export function decideAlert(person: AlertPerson | undefined, groups: readonly AlertGroup[]): "send" | "nothing_new" | "no_address" | "do_not_contact" | "gone" {
  if (!person || person.archived) return "gone";
  if (person.doNotContact) return "do_not_contact";
  if (!groups.some((g) => g.notices.length)) return "nothing_new";
  return person.email?.trim() ? "send" : "no_address";
}

/** Pure. Where a run starts looking for one search: where the last stopped, and never further back than the limit. */
export function lookFrom(notifiedThrough: string, now: Date): string {
  const floor = new Date(now.getTime() - ALERT_LOOKBACK_DAYS * 86_400_000).toISOString();
  const at = new Date(notifiedThrough);
  return Number.isNaN(at.getTime()) || at.toISOString() < floor ? floor : at.toISOString();
}

export type AlertEmail = { subject: string; text: string };

/** Pure. */
export function buildAlertEmail(input: { firstName: string | null; groups: readonly AlertGroup[]; /** Their Opportunities page, where they have an account to open it with. */ pageUrl: string | null }): AlertEmail {
  const groups = input.groups.filter((g) => g.notices.length);
  const total = groups.reduce((n, g) => n + g.notices.length + g.more, 0);
  const subject = groups.length === 1 ? `${total === 1 ? "1 new funding notice matches" : `${total} new funding notices match`} “${groups[0]!.query}”` : `${total} new funding notices match your saved searches`;
  const lines: string[] = [input.firstName ? `Hello ${input.firstName},` : "Hello,", "", total === 1 ? "A funding notice arrived that answers a search you saved in Prospera." : "Funding notices arrived that answer searches you saved in Prospera.", ""];
  for (const g of groups) {
    lines.push(`“${g.query}”`);
    for (const n of g.notices) {
      lines.push(`- ${n.title}`);
      if (n.facts) lines.push(`  ${n.facts}`);
      if (n.url) lines.push(`  ${n.url}`);
    }
    if (g.more) lines.push(`  And ${g.more} more. Run the search on your Opportunities page to see ${g.more === 1 ? "it" : "them"}.`);
    lines.push("");
  }
  lines.push(input.pageUrl ? `Your Opportunities page: ${input.pageUrl}` : "To see them in Prospera, open your page from the link your research development office sent you.");
  lines.push("");
  lines.push("You are getting this because you saved these searches and left “Email me new matches” on. To stop, open Opportunities in Prospera and untick it, or remove the search. Your saved searches are yours alone: your research development office does not see them and did not send this.");
  return { subject, text: lines.join("\n") };
}
