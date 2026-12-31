/**
 * The saved-search alert's run (owner's request, 2026-12-31). Server only.
 *
 * Once a day, for every saved search that asks for email: the notices that
 * arrived since the run last looked are searched with the person's own
 * words, by the rule their Opportunities page uses, and what answers is
 * sent to that person in one email.
 *
 *   - It sends only when `ORBIT_SEARCH_ALERTS=1` (`searchAlertsOn`). The
 *     scheduled route checks that before calling `sendSearchAlerts`; a dry
 *     run counts and sends nothing, whatever the setting.
 *   - It writes to the person alone, at the address on their investigator
 *     record, or failing that the one their own account signs in with.
 *     Someone marked do-not-contact or archived is never written to.
 *   - A search is exact here: where a word had to be corrected, or not
 *     every word was found, nothing is sent for it.
 *   - Where it stopped is kept per search (`notified_through`), and moves
 *     only after the email went, or when there was nothing to send. A
 *     failed send is tried again by the next run.
 *   - The words of a search are never logged: the run's result is counts.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendTransactionalTextEmail } from "@/lib/email/send-transactional-text";
import { SAVED_SEARCHES_TABLE } from "@/lib/orbit/investigator/saved-searches";
import { noticeUrlsOf } from "@/lib/orbit/investigator/notice-urls";
import { runOpenSearch } from "@/lib/orbit/investigator/search";
import { ACCOUNTS_TABLE } from "@/lib/orbit/links/account";
import { OWN_PAGES_HREF, VIEW_PARAM } from "@/lib/orbit/links/paths";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import type { CatalogIndex } from "@/lib/orbit/opportunities/catalog";
import { ALERT_LISTED, ALERT_MAX_PER_RUN, buildAlertEmail, decideAlert, lookFrom, type AlertGroup, type AlertPerson } from "@/lib/orbit/search-alerts/model";
import { firstNameOf } from "@/lib/orbit/talk/words";
import { siteUrl } from "@/lib/team/urls";

export type AlertRunResult = { dryRun: boolean; searches: number; people: number; newNotices: number; sent: number; failed: number; nothingNew: number; noAddress: number; notContacted: number; left: number };

type Stored = { id: string; investigator_id: string; query: string; notified_through: string };

const NEW_LIMIT = 2000;

async function readAlertSearches(admin: SupabaseClient): Promise<Stored[]> {
  const { data, error } = await admin.from(SAVED_SEARCHES_TABLE).select("id, investigator_id, query, notified_through").eq("email_alerts", true).order("investigator_id").limit(5000);
  // A database without the table has nobody to write to.
  return error ? [] : ((data ?? []) as Stored[]);
}

/** When each notice arrived, for those that arrived since `since`. */
async function readArrivals(admin: SupabaseClient, since: string): Promise<Map<string, string>> {
  const { data, error } = await admin.from("funding_opportunities").select("id, created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(NEW_LIMIT);
  if (error) throw new Error(`funding_opportunities: ${error.message}`);
  return new Map(((data ?? []) as Array<{ id: string; created_at: string }>).map((r) => [r.id, r.created_at]));
}

async function readPeople(admin: SupabaseClient, ids: readonly string[]): Promise<Map<string, AlertPerson & { account: boolean }>> {
  const out = new Map<string, AlertPerson & { account: boolean }>();
  if (!ids.length) return out;
  const [{ data: people }, { data: accounts }] = await Promise.all([
    admin.from("investigators").select("id, full_name, email, do_not_contact_at, archived_at").in("id", ids),
    admin.from(ACCOUNTS_TABLE).select("investigator_id, user_id").in("investigator_id", ids),
  ]);
  const userOf = new Map(((accounts ?? []) as Array<{ investigator_id: string; user_id: string }>).map((a) => [a.investigator_id, a.user_id]));
  const users = Array.from(new Set(userOf.values()));
  const { data: profiles } = users.length ? await admin.from("profiles").select("id, email").in("id", users) : { data: [] };
  const emailOf = new Map(((profiles ?? []) as Array<{ id: string; email: string | null }>).map((p) => [p.id, p.email]));
  for (const p of (people ?? []) as Array<{ id: string; full_name: string; email: string | null; do_not_contact_at: string | null; archived_at: string | null }>) {
    const user = userOf.get(p.id);
    out.set(p.id, { id: p.id, name: p.full_name, email: p.email?.trim() || (user ? emailOf.get(user)?.trim() || null : null), doNotContact: p.do_not_contact_at != null, archived: p.archived_at != null, account: user != null });
  }
  return out;
}

/** Whether an alert could reach this person: an address is on file, and they may be written to. */
export async function alertReaches(admin: SupabaseClient, investigatorId: string): Promise<boolean> {
  const person = (await readPeople(admin, [investigatorId]).catch(() => null))?.get(investigatorId);
  return Boolean(person?.email && !person.doNotContact && !person.archived);
}

/** Pure. One saved search over what arrived since it was last looked at. */
export function newFor(search: Pick<Stored, "query" | "notified_through">, input: { index: CatalogIndex; today: string; arrivals: ReadonlyMap<string, string>; now: Date }): Omit<AlertGroup, "notices"> & { notices: Array<{ id: string; title: string; facts: string }> } {
  const from = lookFrom(search.notified_through, input.now);
  const only = new Set(Array.from(input.arrivals).filter(([, at]) => new Date(at).toISOString() > from).map(([id]) => id));
  if (!only.size) return { query: search.query, notices: [], more: 0 };
  const { result } = runOpenSearch(search.query, { index: input.index, today: input.today, limited: new Set(), cards: [], office: "" }, undefined, { only, strict: true });
  const listed = result.rows.slice(0, ALERT_LISTED);
  return { query: search.query, notices: listed.map((r) => ({ id: r.id, title: r.title, facts: r.facts })), more: result.rows.length - listed.length + result.more };
}

/**
 * The run. With `dryRun` it stops before anything is sent or written, and
 * only counts. The caller decides whether a real run is allowed.
 */
export async function sendSearchAlerts(admin: SupabaseClient, input: { now: Date; today: string; dryRun: boolean }): Promise<AlertRunResult> {
  const { now, today } = input;
  const result: AlertRunResult = { dryRun: input.dryRun, searches: 0, people: 0, newNotices: 0, sent: 0, failed: 0, nothingNew: 0, noAddress: 0, notContacted: 0, left: 0 };
  const searches = await readAlertSearches(admin);
  result.searches = searches.length;
  if (!searches.length) return result;

  const earliest = searches.map((s) => lookFrom(s.notified_through, now)).sort()[0]!;
  const arrivals = await readArrivals(admin, earliest);
  result.newNotices = arrivals.size;
  const byPerson = new Map<string, Stored[]>();
  for (const s of searches) byPerson.set(s.investigator_id, [...(byPerson.get(s.investigator_id) ?? []), s]);
  result.people = byPerson.size;
  const through = now.toISOString();
  const settle = async (rows: readonly Stored[], emailed: boolean) => {
    if (input.dryRun || !rows.length) return;
    await admin.from(SAVED_SEARCHES_TABLE).update({ notified_through: through, ...(emailed ? { last_emailed_at: through } : {}) }).in("id", rows.map((r) => r.id));
  };

  if (!arrivals.size) {
    result.nothingNew = byPerson.size;
    await settle(searches, false);
    return result;
  }
  const index = await getCatalogIndex("current", today);
  const people = await readPeople(admin, Array.from(byPerson.keys()));

  let written = 0;
  for (const [id, mine] of Array.from(byPerson)) {
    const person = people.get(id);
    const found = mine.map((s) => newFor(s, { index, today, arrivals, now }));
    const decision = decideAlert(person, found.map((g) => ({ ...g, notices: g.notices.map((n) => ({ ...n, url: null })) })));
    if (decision !== "send") {
      if (decision === "nothing_new") result.nothingNew += 1;
      else if (decision === "no_address") result.noAddress += 1;
      else result.notContacted += 1;
      // Looked at, and nothing to send or nobody to send it to: the next run starts from here.
      await settle(mine, false);
      continue;
    }
    if (written >= ALERT_MAX_PER_RUN) { result.left += 1; continue; }
    written += 1;
    if (input.dryRun) { result.sent += 1; continue; }

    const urls = await noticeUrlsOf(admin, found.flatMap((g) => g.notices.map((n) => n.id))).catch(() => new Map<string, string | null>());
    const groups: AlertGroup[] = found.map((g) => ({ ...g, notices: g.notices.map((n) => ({ ...n, url: urls.get(n.id) ?? null })) }));
    const email = buildAlertEmail({ firstName: firstNameOf(person!.name) || null, groups, pageUrl: person!.account ? `${siteUrl()}${OWN_PAGES_HREF}/opportunities?${VIEW_PARAM}=all` : null });
    const res = await sendTransactionalTextEmail({ to: person!.email!, subject: email.subject, text: email.text, fromName: "Prospera", idempotencyKey: `search-alert:${id}:${today}` });
    if (res.ok) {
      result.sent += 1;
      await settle(mine, true);
    } else {
      // Not moved on: the next run tries again.
      result.failed += 1;
    }
  }
  return result;
}
