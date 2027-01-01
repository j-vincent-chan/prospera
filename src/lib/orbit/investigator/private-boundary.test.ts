/**
 * The promise the page makes an investigator: "Not now", "Not for me" and
 * any reason are kept for them alone. These tests hold the code to it.
 *
 *   - Only one file names the private table, and only two files use what it
 *     offers the investigator's side. So no strategist loader, export,
 *     report, cron or notification can read a private answer: there is no
 *     code path to it.
 *   - What that file offers a strategist asks the database for "Interested"
 *     rows only, and never for a reason.
 *   - Through a stand-in database: a strategist's read of a person who gave
 *     all three kinds of answer returns the "Interested" one and nothing of
 *     the others.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { readSharedAnswers } from "@/lib/orbit/investigator/private";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const ROOT = join(__dirname, "../../../..");
const SRC = join(ROOT, "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" || name.startsWith(".next") ? [] : files(path);
    return /\.(ts|tsx|mjs|js)$/.test(name) ? [path] : [];
  });
}

const sources = [...files(SRC), ...files(join(ROOT, "scripts"))].map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, "utf8") }));
const isTest = (path: string) => /\.test\.tsx?$/.test(path) || path.includes("__support__");
const naming = (needle: string) => sources.filter((f) => !isTest(f.path) && f.text.includes(needle)).map((f) => f.path).sort();

describe("who can reach a private answer", () => {
  it("one file names the private table", () => {
    expect(naming("investigator_private_answers")).toEqual(["src/lib/orbit/investigator/private.ts"]);
  });

  it("the investigator's own answers are read by their page's loader and written by their page's action, and by nothing else", () => {
    expect(naming("readOwnAnswers")).toEqual(["src/lib/orbit/investigator/load.ts", "src/lib/orbit/investigator/private.ts"]);
    expect(naming("writeOwnAnswer")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/lib/orbit/investigator/private.ts"]);
  });

  it("the investigator's page loader is used by that page and its action only", () => {
    // The brief's runner is the one other reader (plan PR 9). What it shows a strategist is read with `own: false`.
    // Plan PR 10 adds the person's other pages, all behind the same link: Pursuits, and My research through its own loader.
    // An account that is also an investigator reads its own pages at /orbit/me, from the row stored for it.
    expect(naming("loadInvestigatorFacts")).toEqual([
      "src/app/actions/orbit-investigator-actions.ts",
      // Messages (step 9): the person's own pages, or, for the office, the same with `own: false`.
      "src/app/actions/orbit-talk-actions.ts",
      // The pages, for an account and for a personal link alike (step 10).
      "src/components/orbit/investigator/me-pages.tsx",
      "src/lib/orbit/brief/run.ts",
      "src/lib/orbit/investigator/load.ts",
      "src/lib/orbit/investigator/research.ts",
      "src/lib/orbit/investigator/view-as.ts",
    ]);
    expect(naming("loadMyResearch")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/research.ts", "src/lib/orbit/investigator/view-as.ts"]);
  });

  it("“outside my work” is read and cleared from the person's own pages only", () => {
    expect(naming("readOutside")).toEqual(["src/lib/orbit/investigator/private.ts", "src/lib/orbit/investigator/research.ts"]);
    expect(naming("clearOutside")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/lib/orbit/investigator/private.ts"]);
    // No strategist's screen, list or export is built from what was learned.
    for (const f of sources.filter((x) => !isTest(x.path) && /learnedFrom|outside_work/.test(x.text))) expect(f.path, f.path).toMatch(/^src\/lib\/orbit\/(investigator|fixtures)\//);
  });

  it("one file names the directions table, and a strategist is offered the shared ones only", () => {
    expect(naming("investigator_directions")).toEqual(["src/lib/orbit/investigator/directions.ts"]);
    expect(naming("readOwnDirections")).toEqual(["src/lib/orbit/investigator/directions.ts", "src/lib/orbit/investigator/research.ts"]);
    expect(naming("readSharedDirections")).toEqual(["src/lib/orbit/investigator/directions.ts", "src/lib/orbit/investigator/research.ts", "src/lib/orbit/investigator/strategist.ts"]);
    const text = sources.find((f) => f.path === "src/lib/orbit/investigator/directions.ts")!.text;
    const shared = text.slice(text.indexOf("export async function readSharedDirections"));
    expect(shared).toContain('.eq("shared", true)');
    expect(shared).toContain('.is("deleted_at", null)');
    expect(shared).toContain("teamHasLinked");
    // A direction is never written where signed-in users or the matching engine can read it.
    expect(naming("aspirations").filter((p) => p.includes("orbit"))).toEqual([]);
    expect(sources.filter((f) => f.path.startsWith("src/lib/fit/") && /investigator_directions|readOwnDirections|readSharedDirections/.test(f.text))).toEqual([]);
  });

  it("an investigator's search is sent in a request's body, and “I’m interested” is the only thing it can write to the office", () => {
    // The words never go into an address: no router, no search parameters, no link carrying them. Nor into the browser's own storage.
    for (const path of ["src/components/orbit/investigator/me-opportunities-screen.tsx"]) {
      expect(sources.find((f) => f.path === path)!.text, path).not.toMatch(/useRouter|useSearchParams|\?q=|encodeURIComponent|history\.|localStorage|sessionStorage/);
    }
    // The field on the line of Opportunities' lists moves to the list that shows results. The one address it goes to names that list and nothing typed.
    const bar = sources.find((f) => f.path === "src/components/orbit/investigator/me-search.tsx")!.text;
    expect(bar).not.toMatch(/useSearchParams|\?q=|encodeURIComponent|URLSearchParams|history\.|localStorage|sessionStorage|document\.cookie/);
    expect(bar.match(/router\.\w+\(/g)).toEqual(["router.push("]);
    expect(bar).toContain("router.push(opportunitiesPath(token), { scroll: false })");
    expect(naming("recordSearchInterest")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/lib/orbit/investigator/interest.ts"]);
    expect(naming("changeAskedAnswer")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/lib/orbit/investigator/interest.ts"]);
  });

  it("the brief reads private answers in one place only: just before a real send", () => {
    const text = sources.find((f) => f.path === "src/lib/orbit/brief/run.ts")!.text;
    const calls = Array.from(text.matchAll(/loadInvestigatorFacts\(([^\n]*)/g)).map((m) => m[1]!);
    expect(calls).toHaveLength(2);
    expect(calls.filter((c) => c.includes("own: false"))).toHaveLength(1);
    // The one call that may know them sits inside `sendBriefs`, after the dry-run stop.
    const send = text.slice(text.indexOf("export async function sendBriefs"));
    expect(send.indexOf("if (input.dryRun) return")).toBeGreaterThan(0);
    expect(send.indexOf("loadInvestigatorFacts(")).toBeGreaterThan(send.indexOf("if (input.dryRun) return"));
    expect(text.slice(0, text.indexOf("export async function sendBriefs")).match(/loadInvestigatorFacts\(/g)).toHaveLength(1);
  });

  it("one file names the brief's tables, and what earlier briefs used is read by the runner alone", () => {
    expect(naming("investigator_brief_settings")).toEqual(["src/lib/orbit/brief/store.ts"]);
    expect(naming("investigator_briefs")).toEqual(["src/components/orbit/brief/brief-screen.tsx", "src/lib/orbit/brief/store.ts"]);
    expect(naming("readCovered")).toEqual(["src/lib/orbit/brief/run.ts", "src/lib/orbit/brief/store.ts"]);
  });

  it("only the scheduled route can start a real send", () => {
    expect(naming("sendBriefs")).toEqual(["src/app/api/cron/orbit-brief/route.ts", "src/lib/orbit/brief/run.ts"]);
    expect(naming("sendTransactionalTextEmail").filter((p) => p.includes("brief"))).toEqual(["src/lib/orbit/brief/run.ts"]);
  });

  it("what a strategist is offered asks for the answers the person chose to tell, and no reason", () => {
    const text = sources.find((f) => f.path === "src/lib/orbit/investigator/private.ts")!.text;
    const shared = text.slice(text.indexOf("export async function readSharedAnswers"));
    expect(shared.match(/\.select\(/g)).toHaveLength(1);
    expect(shared).toContain('.select("opportunity_id, answer, answered_at")');
    expect(shared).toContain('.eq("told_office", true)');
    // Every other read there is of "Interested" alone: the rule from before it could be chosen.
    expect(shared.match(/rows\(\)\.(?!eq\("told_office", true\))[^\n]*/g)!.every((r) => r.includes('.eq("answer", "interested")'))).toBe(true);
    expect(shared).toContain("teamHasLinked");
    expect(shared).not.toMatch(/, reason|outside_work/);
    expect(naming("readSharedAnswers")).toEqual(["src/lib/orbit/investigator/private.ts", "src/lib/orbit/investigator/strategist.ts", "src/lib/orbit/investigator/view-as.ts"]);
  });

  it("the links table is named by its store, and in words on the screen that says it is not set up", () => {
    expect(naming("investigator_links")).toEqual(["src/components/orbit/people/person-link.tsx", "src/lib/orbit/links/store.ts"]);
  });

  it("which account is which investigator is read by the links' files alone, and nothing in the app writes it", () => {
    expect(naming("investigator_accounts")).toEqual(["src/lib/orbit/links/account.ts", "src/lib/orbit/links/store.ts"]);
    const account = sources.find((f) => f.path === "src/lib/orbit/links/account.ts")!.text;
    expect(account).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });

  it("the view is built in one place, for an account and for a personal link, and adds no reader", () => {
    // The older screens and the setting that chose between them are gone.
    expect(sources.filter((f) => !isTest(f.path) && /INVESTIGATOR_V2|investigator\/(pursuits|research|record|search|decision)-screen"/.test(f.text)).map((f) => f.path)).toEqual([]);
    expect(naming(" mePage(")).toEqual(["src/app/(orbit-as)/orbit/as/[[...page]]/page.tsx", "src/app/(orbit-me)/orbit/me/[[...page]]/page.tsx", "src/components/orbit/investigator/link-page.tsx", "src/components/orbit/investigator/me-pages.tsx"]);
    // On a personal link the token is checked before anything is read, and the person is the one that link was made for.
    const linked = sources.find((f) => f.path === "src/components/orbit/investigator/link-page.tsx")!.text;
    expect(linked.indexOf("openInvestigatorPage(token)")).toBeGreaterThan(0);
    expect(linked.indexOf("if (!opened) return")).toBeLessThan(linked.indexOf("await mePage("));
    expect(naming("linkPage(").filter((p) => !p.includes("(orbit-public)/i/[token]/"))).toEqual(["src/components/orbit/investigator/link-page.tsx"]);
    expect(naming("buildMeToday")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/components/orbit/investigator/me-today-screen.tsx", "src/lib/orbit/investigator/opportunities.ts", "src/lib/orbit/investigator/today.ts"]);
    // Step 2: the opportunity page, and the one reader of a notice's text for it.
    expect(naming("buildMeOpportunity")).toEqual(["src/components/orbit/investigator/me-opportunity-screen.tsx", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/opportunity-load.ts", "src/lib/orbit/investigator/opportunity.ts"]);
    expect(naming("loadNoticeDetail")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/fixtures/investigator.ts", "src/lib/orbit/investigator/opportunity-load.ts"]);
    // Pure rules: no database, and nothing from the assessment.
    expect(sources.find((f) => f.path === "src/lib/orbit/investigator/today.ts")!.text).not.toMatch(/supabase|@\/lib\/fit|tiers|\.from\(/);
  });

  it("the opportunity page is not built from the strategists' loader, and its drawings do not bring the words for a fit", () => {
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    for (const path of ["src/lib/orbit/investigator/opportunity.ts", "src/lib/orbit/investigator/opportunity-load.ts"]) expect(text(path), path).not.toMatch(/opportunity\/load"|buildBrief|buildOpportunityPage|@\/lib\/fit|orbit\/tiers|\.(insert|update|upsert|delete)\(/);
    for (const path of ["src/components/orbit/investigator/me-opportunity-screen.tsx", "src/components/orbit/opportunity/notice-view.tsx"]) expect(text(path), path).not.toMatch(/decision-view"|orbit\/tiers|TIER_|@\/lib\/fit/);
    // Of the office's campus record, one word is asked for.
    expect(text("src/lib/orbit/investigator/opportunity-load.ts")).toContain('.from("limited_submission_checks").select("state")');
  });

  it("of the office's reading of a match, the person is handed the reasons and nothing else", () => {
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    const rule = text("src/lib/orbit/investigator/evidence.ts");
    const load = text("src/lib/orbit/investigator/evidence-load.ts");
    const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    // The rule imports nothing, and is given reasons: it never holds a whole reading.
    expect(rule).not.toMatch(/^import /m);
    expect(code(rule)).not.toMatch(/caveats|summary|ask_first|next_steps|stronger_|weaker_|\.answer\b|grade\b/);
    // The reader takes `reasons` from a reading that passed the office's own check, reads only, and names nothing else of it.
    expect(load).toContain("currentReading(stored.data, v, row.tier)");
    expect(load).toContain("ownEvidence(reading.reasons,");
    expect(code(load)).not.toMatch(/reading\.(?!reasons\b)\w+|caveats|ask_first|next_steps|stronger_|weaker_|\.(insert|update|upsert|delete|rpc)\(/);
    // One place reads the readings for a person's own pages, and one page asks for them, only where their records are cited.
    const named = (word: RegExp) => sources.filter((f) => f.path.startsWith("src/lib/orbit/investigator/") || f.path.startsWith("src/components/orbit/investigator/")).filter((f) => !/\.test\.tsx?$/.test(f.path) && word.test(f.text)).map((f) => f.path).sort();
    expect(named(/fit_v3_readings/)).toEqual(["src/lib/orbit/investigator/evidence-load.ts"]);
    expect(named(/loadOwnEvidenceFor\b/)).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/evidence-load.ts"]);
    expect(text("src/components/orbit/investigator/me-pages.tsx")).toContain("page.cited.length ? await loadOwnEvidenceFor(opened, one)");
    // The screen draws what it is handed: a head, a sentence, the notice's words and their records.
    for (const path of ["src/components/orbit/investigator/me-opportunity-screen.tsx", "src/components/orbit/investigator/me-evidence-panel.tsx"]) expect(code(text(path)), path).not.toMatch(/caveat|ask_first|stronger|weaker|ReadingView|reading-view|opportunity\/evidence-panel"|orbit\/tiers|TIER_|@\/lib\/fit/);
    // The screen the reasons open in writes nothing and asks the server for nothing.
    expect(code(text("src/components/orbit/investigator/me-evidence-panel.tsx"))).not.toMatch(/Action\(|fetch\(|href=/);
  });

  it("someone else looking never asks for a private answer, and who may look is written by hand", () => {
    const text = sources.find((f) => f.path === "src/lib/orbit/investigator/view-as.ts")!.text;
    for (const loader of ["loadInvestigatorFacts", "loadMyResearch"]) {
      const calls = Array.from(text.matchAll(new RegExp(`${loader}\\(([^\\n]*)`, "g"))).map((m) => m[1]!);
      expect(calls, loader).toHaveLength(1);
      expect(calls[0], loader).toContain("own: false");
    }
    expect(text).not.toMatch(/readOwn|readOutside|\.(insert|update|upsert|delete)\(/);
    // The pages know someone looking by the token, and then read only through this file (step 10's follow-up).
    const pages = sources.find((f) => f.path === "src/components/orbit/investigator/me-pages.tsx")!.text;
    expect(pages).toContain("const looking = isViewAs(token);");
    expect(pages).toContain("isViewAs(token) ? NO_PLAN : opened ? readOwnPlan(");
    expect(pages.match(/readOwnPlan\(/g)).toHaveLength(1);
    for (const [loader, instead] of [["loadInvestigatorFacts", "loadFactsAs"], ["loadMyResearch", "loadResearchAs"]] as const) for (const line of pages.split("\n").filter((l) => l.includes(`${loader}(`))) expect(line.indexOf(`${instead}(`), line).toBeGreaterThan(-1);
    for (const line of pages.split("\n").filter((l) => l.includes("loadInvestigatorFacts("))) expect(/^const (read|kept) = looking \?/.test(line.trimStart()), line).toBe(true);
    expect(naming("investigator_viewers")).toEqual(["src/lib/orbit/investigator/view-as.ts"]);
    // The page, and the one read its Connections map asks for afterwards, which checks again who is asking.
    // Also the Opportunities search (owner's request, 2026-12-31): a read, by the person's shared facts alone, that writes nothing.
    expect(naming("openViewAs")).toEqual(["src/app/(orbit-as)/orbit/as/[[...page]]/page.tsx", "src/app/actions/orbit-own-connections-actions.ts", "src/app/actions/orbit-search-as-actions.ts", "src/lib/orbit/investigator/view-as.ts"]);
    const searchAs = sources.find((f) => f.path === "src/app/actions/orbit-search-as-actions.ts")!.text;
    expect(searchAs).toContain("loadFactsAs(admin, { investigatorId: person, teamId: context.team.id }, today)");
    expect(searchAs).toContain("calendarOf(calendar, NO_PLAN)");
    expect(searchAs).not.toMatch(/loadInvestigatorFacts|readOwn|openPages|saved-searches|\.(insert|update|upsert|delete|rpc)\(|console\./);
  });

  it("the Opportunities list is built from the person's own cards and the open catalog, and nothing from the assessment", () => {
    for (const path of ["src/lib/orbit/investigator/opportunities.ts", "src/lib/orbit/investigator/opp-order.ts", "src/components/orbit/investigator/me-opportunities-screen.tsx"]) expect(sources.find((f) => f.path === path)!.text, path).not.toMatch(/supabase|@\/lib\/fit|orbit\/tiers|opportunity\/load"|decision-view"|\.from\(/);
    expect(naming("searchMyOpportunities")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/app/actions/orbit-search-as-actions.ts", "src/lib/orbit/fixtures/investigator.ts", "src/lib/orbit/investigator/opportunities.ts", "src/lib/orbit/investigator/ways-in.ts"]);
  });

  it("the ways into everything open are counted from the person's own record and the open catalog, carry no words of theirs, and give someone looking no saved search", () => {
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    // Counting is pure: searches over the catalog in memory, and nothing from the assessment.
    expect(text("src/lib/orbit/investigator/ways-in.ts")).not.toMatch(/supabase|@\/lib\/fit|orbit\/tiers|(?<!Array)\.from\(|fetch\(|console\./);
    expect(naming("buildWaysIn")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/app/actions/orbit-search-as-actions.ts", "src/lib/orbit/fixtures/investigator.ts", "src/lib/orbit/investigator/ways-in.ts"]);
    // The person's own: who they are comes from the pages' key, and the request names no theme and no search.
    const own = text("src/app/actions/orbit-investigator-actions.ts");
    expect(own).toContain('const waysInput = z.object({ token: pagesKey, calendar: z.enum(["ucsf", "us_federal", "none"]) });');
    expect(own).toContain("loadMeRecord(opened.admin, opened.link, today)");
    expect(own).toContain("readOwnSavedSearches(opened.admin, opened.link.investigatorId)");
    // Someone looking: checked as the page checks them before anything is read, and handed no saved search.
    const as = text("src/app/actions/orbit-search-as-actions.ts");
    const ways = as.slice(as.indexOf("export async function waysInAsAction"));
    expect(ways.indexOf("viewableName(admin, person)")).toBeGreaterThan(0);
    expect(ways.indexOf("viewableName(admin, person)")).toBeLessThan(ways.indexOf("loadMeRecord("));
    expect(ways).toContain("saved: null");
    // The drawing keeps nothing, and puts nothing in an address: a press hands words to the search field.
    expect(text("src/components/orbit/investigator/me-ways-in.tsx")).not.toMatch(/localStorage|sessionStorage|document\.cookie|router\.|href=|Action\(/);
  });

  it("a saved search is the person's alone: no office screen, export or matching reads it, and only the scheduled route can send its email", () => {
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    const live = (word: RegExp) => sources.filter((f) => !isTest(f.path) && word.test(f.text)).map((f) => f.path).sort();
    // The table is named by its store, and read besides only by the alert's run.
    expect(live(/investigator_saved_searches|SAVED_SEARCHES_TABLE/)).toEqual(["src/lib/orbit/investigator/saved-searches.ts", "src/lib/orbit/search-alerts/run.ts"]);
    // Read for the person's own pages, and by their own request for the ways in, which counts what each finds.
    expect(live(/readOwnSavedSearches\b/)).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/saved-searches.ts"]);
    // Someone looking at the person's pages is given none.
    expect(text("src/components/orbit/investigator/me-pages.tsx")).toContain("const searches = looking ? null : opened ? await readOwnSavedSearches(opened.admin, opened.link.investigatorId)");
    // Every read and write names the person the caller resolved, and nothing logs the words.
    const store = text("src/lib/orbit/investigator/saved-searches.ts");
    for (const call of store.match(/admin\.from\(SAVED_SEARCHES_TABLE\)[^;]*;/g) ?? []) expect(call.includes('.eq("investigator_id", investigatorId)') || call.includes("investigator_id: investigatorId"), call).toBe(true);
    for (const path of ["src/lib/orbit/investigator/saved-searches.ts", "src/lib/orbit/search-alerts/run.ts", "src/lib/orbit/search-alerts/model.ts", "src/app/api/cron/orbit-search-alerts/route.ts"]) expect(text(path), path).not.toMatch(/console\./);
    // The three presses take the person's own address or link, never the one for looking.
    const actions = text("src/app/actions/orbit-investigator-actions.ts");
    for (const made of ["const keepInput = z.object({ token: pagesKey,", "const keptInput = z.object({ token: pagesKey,"]) expect(actions).toContain(made);
    // A real send starts in one place, and that place asks the setting first.
    expect(live(/sendSearchAlerts\(/)).toEqual(["src/app/api/cron/orbit-search-alerts/route.ts", "src/lib/orbit/search-alerts/run.ts"]);
    const route = text("src/app/api/cron/orbit-search-alerts/route.ts");
    expect(route.indexOf("if (!dryRun && !searchAlertsOn()) return")).toBeGreaterThan(-1);
    expect(route.indexOf("if (!dryRun && !searchAlertsOn()) return")).toBeLessThan(route.indexOf("sendSearchAlerts(admin"));
    expect(route.indexOf("authorizeCronRequest(req)")).toBeLessThan(route.indexOf("searchAlertsOn()) return"));
    // The run brings no word for a fit, and nobody else's name: a notice and its facts.
    for (const path of ["src/lib/orbit/search-alerts/run.ts", "src/lib/orbit/search-alerts/model.ts"]) expect(text(path), path).not.toMatch(/@\/lib\/fit|orbit\/tiers|loadInvestigatorFacts|fit_v3|readSharedBookmarks/);
  });

  it("what they answered on closed notices is read for Pursuits alone, and never the office's own notes", () => {
    expect(naming("kept: true")).toEqual(["src/app/actions/orbit-talk-actions.ts", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/load.ts", "src/lib/orbit/investigator/view-as.ts"]);
    expect(naming("buildMePursuits")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/components/orbit/investigator/me-pursuits-screen.tsx", "src/lib/orbit/investigator/me-pursuits.ts"]);
    for (const f of sources.filter((x) => !isTest(x.path) && /^src\/(lib|components)\/orbit\/investigator\//.test(x.path))) expect(f.text, f.path).not.toMatch(/next_step|pursuit_note|pursuit_outcome/);
    for (const path of ["src/lib/orbit/investigator/me-pursuits.ts", "src/components/orbit/investigator/me-pursuits-screen.tsx"]) expect(sources.find((f) => f.path === path)!.text, path).not.toMatch(/supabase|@\/lib\/fit|orbit\/tiers|opportunity\/load"|\.from\(|Action\(/);
  });

  it("the chart on Today reads one person's own grants, from the account's stored row or the link, and nothing from the assessment", () => {
    expect(naming("loadMeGrants")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/time-load.ts"]);
    expect(naming("readAtlasGrants")).toEqual(["src/lib/orbit/investigator/time-load.ts", "src/lib/orbit/people/atlas-source.ts"]);
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    expect(text("src/components/orbit/investigator/me-pages.tsx")).toContain("loadMeGrants(opened.admin, opened.link, context.today)");
    expect(text("src/lib/orbit/investigator/time-load.ts")).not.toMatch(/readAtlasRecord|readAtlasList|@\/lib\/fit|\.(insert|update|upsert|delete)\(/);
    for (const path of ["src/lib/orbit/investigator/time.ts", "src/lib/orbit/investigator/time-layout.ts", "src/components/orbit/investigator/me-time-chart.tsx"]) expect(text(path), path).not.toMatch(/supabase|@\/lib\/fit|orbit\/tiers|opportunity\/load"|(?<!Array)\.from\(|Action\(|localStorage|sessionStorage|document\.cookie/);
  });

  it("My research reads one person's own record, from the account's stored row or the link, and brings no word for a fit to the page", () => {
    // The two requests for the ways into Opportunities read it too, for the themes' names (guarded above).
    expect(naming("loadMeRecord")).toEqual(["src/app/actions/orbit-investigator-actions.ts", "src/app/actions/orbit-search-as-actions.ts", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/me-research-load.ts"]);
    expect(naming("buildMeResearch")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/components/orbit/investigator/me-research-screen.tsx", "src/lib/orbit/investigator/me-research.ts"]);
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    const page = text("src/components/orbit/investigator/me-pages.tsx");
    expect(page).toContain("loadMeRecord(opened.admin, opened.link, context.today)");
    expect(page).toContain("loadMyResearch(opened.admin, opened.link, context.today)");
    // Who the person is connected with is not asked for, and nothing is written.
    expect(text("src/lib/orbit/investigator/me-research-load.ts")).toContain("readAtlasRecord(admin, link.investigatorId, { alone: true })");
    expect(text("src/lib/orbit/investigator/me-research-load.ts")).not.toMatch(/@\/lib\/fit|\.(insert|update|upsert|delete)\(/);
    expect(text("src/lib/orbit/investigator/me-research.ts")).not.toMatch(/supabase|@\/lib\/fit|orbit\/tiers|people\/raise|opportunity\/load"|(?<!Array)\.from\(/);
    // The screen, and the pieces of the office's profile it shares.
    for (const path of ["src/components/orbit/investigator/me-research-screen.tsx", "src/components/orbit/people/career-drawing.tsx", "src/components/orbit/people/paper-list.tsx", "src/components/orbit/people/profile-parts.tsx", "src/components/orbit/people/profile-sections.tsx", "src/components/orbit/people/person-research.tsx", "src/components/orbit/people/person-funding.tsx"]) expect(text(path), path).not.toMatch(/person-raise|person-also|person-evidence|tier-mark|orbit\/tiers|TIER_|@\/lib\/fit|supabase|Action\(|localStorage|sessionStorage|document\.cookie/);
    // What the office's profile says to the office alone is not brought to the page: its reading, what to ask, who else is in range.
    expect(text("src/components/orbit/investigator/me-research-screen.tsx")).not.toMatch(/person-profile-screen|person-career"|person-atlas-screen|ReadingPanel|buildProfile|loadAlsoInRange|loadRaise/);
    expect(text("src/lib/orbit/investigator/me-research.ts")).not.toMatch(/buildProfile|people\/also|people\/profile-load/);
  });

  it("the Connections map on a person's own pages is theirs alone, and opens nobody's page", () => {
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    // Read by the pages, for the person they are of, and only with the section named.
    expect(naming("loadOwnConnections")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/connections/load.ts"]);
    expect(text("src/components/orbit/investigator/me-pages.tsx")).toContain('tab === "collaborators" && answer.state === "ready" ? await loadOwnConnections(opened?.admin ?? null, opened?.link.investigatorId ?? FIXTURE_ME)');
    // The one thing asked for afterwards is the papers behind a pair, and the server settles whose pair it is.
    const map = text("src/components/orbit/investigator/me-connections.tsx");
    expect(map.match(/\w+Action\(/g)).toEqual(["loadOwnPairEvidenceAction("]);
    expect(map).not.toMatch(/person-raise|tier-mark|orbit\/tiers|@\/lib\/fit|supabase|localStorage|sessionStorage|document\.cookie/);
    // Everyone they have written with is counted from the public author lists of their own papers, read by one file and changed by none.
    expect(naming("loadOwnCoAuthors")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/coauthors/load.ts"]);
    expect(naming("paper_authors").filter((p) => !p.startsWith("scripts/"))).toEqual(["src/lib/orbit/coauthors/load.ts"]);
    expect(text("src/lib/orbit/coauthors/load.ts")).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    // Which grants their papers acknowledge is public too, read by one file for Overview alone, and changed by none. The rule that turns it into a grant's theme is pure.
    expect(naming("loadOwnPaperGrants")).toEqual(["src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/grant-themes-load.ts"]);
    expect(naming("paper_grants").filter((p) => !p.startsWith("scripts/"))).toEqual(["src/lib/orbit/investigator/grant-themes-load.ts"]);
    expect(text("src/lib/orbit/investigator/grant-themes-load.ts")).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    expect(text("src/lib/orbit/investigator/grant-themes.ts")).not.toMatch(/^import /m);
    // The list and the map drawn over it ask the server for nothing, keep nothing, and open nobody's page.
    for (const file of ["src/components/orbit/investigator/me-coauthors.tsx", "src/components/orbit/investigator/me-coauthor-map.tsx"]) expect(text(file), file).not.toMatch(/Action\(|href=\{?["`]\/|@\/lib\/fit|orbit\/tiers|supabase|fetch\(|localStorage|sessionStorage|document\.cookie/);
    expect(text("src/components/orbit/investigator/me-coauthor-map.tsx")).not.toMatch(/<a |<Link|href=/);
    // The counting and the map's layout are pure: the one thing either brings in is the other.
    expect(text("src/lib/orbit/coauthors/model.ts").match(/^import .*$/gm)).toEqual(['import { buildCoAuthorMap, type CoAuthorMap } from "@/lib/orbit/coauthors/map";']);
    expect(text("src/lib/orbit/coauthors/map.ts")).not.toMatch(/^import /m);
    // The picture is the Connections map's own drawing: its rings and its types, and nothing that reads or scores.
    expect(text("src/lib/orbit/coauthors/scene.ts").match(/^import .*$/gm)).toEqual([
      'import type { Rgb } from "@/lib/orbit/atlas/geometry";',
      'import type { CoAuthorMap } from "@/lib/orbit/coauthors/map";',
      'import type { Scene, SceneEdge, SceneNode } from "@/lib/orbit/connections/model";',
      'import { egoLayout } from "@/lib/orbit/connections/netcalc";',
    ]);
    expect(naming("loadOwnPairEvidence(")).toEqual(["src/app/actions/orbit-own-connections-actions.ts", "src/lib/orbit/connections/load.ts"]);
    const action = text("src/app/actions/orbit-own-connections-actions.ts");
    expect(action).not.toMatch(/\.(insert|update|upsert|delete)\(|console\.|investigatorId: z\./);
    expect(action).toContain("await viewableName(admin, looked)");
  });

  it("correcting a record writes through the two correction actions alone, reads one person's own record, and never touches a fit", () => {
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    expect(naming("loadRecordFacts").filter((p) => /\(orbit-me\)|me-/.test(p))).toEqual(["src/components/orbit/investigator/me-pages.tsx"]);
    expect(text("src/components/orbit/investigator/me-pages.tsx")).toContain("loadRecordFacts(opened.admin, opened.link, context.today)");
    expect(text("src/lib/orbit/record/load.ts")).toContain("readAtlasRecord(admin, link.investigatorId, { alone: true })");
    // With the setting off no record is read for correcting, and no section is handed one.
    expect(text("src/components/orbit/investigator/me-pages.tsx")).toContain("const kinds = recordOn() ? EDITED[tab] : undefined;");
    const screen = text("src/components/orbit/investigator/me-record-edit.tsx");
    // The office's profile draws the same tables, and hands them nothing to correct with.
    expect(naming("RecordEditor")).toEqual(["src/components/orbit/investigator/me-record-edit.tsx", "src/components/orbit/investigator/me-research-screen.tsx"]);
    expect(sources.filter((f) => !isTest(f.path) && /^src\/(app\/\(orbit\)|components\/orbit\/people)\//.test(f.path) && /\bedit=\{/.test(f.text)).map((f) => f.path)).toEqual(["src/components/orbit/people/paper-list.tsx", "src/components/orbit/people/person-funding.tsx", "src/components/orbit/people/person-research.tsx"]);
    expect(Array.from(new Set(screen.match(/\b\w+Action\b/g)))).toEqual(["saveCorrectionAction", "undoCorrectionAction"]);
    expect(screen).not.toMatch(/@\/lib\/fit|tier|supabase|console\.|localStorage|sessionStorage|document\.cookie/i);
    expect(text("src/lib/orbit/investigator/me-record.ts")).not.toMatch(/@\/lib\/fit|supabase|console\.|(?<!Array)\.from\(/);
    // A correction never reaches matching: nothing that grades or lists matches reads one.
    expect(sources.filter((f) => !isTest(f.path) && /record_corrections|record\/(store|rules)"/.test(f.text) && /^src\/lib\/(fit|review|outreach)\//.test(f.path)).map((f) => f.path)).toEqual([]);
  });

  it("a person's own plans are named by one file and reached from their own pages alone: no strategist's page, export, email, scheduled job or matching", () => {
    const store = "src/lib/orbit/investigator/plan-store.ts";
    const [actions, page] = ["src/app/actions/orbit-investigator-actions.ts", "src/components/orbit/investigator/me-pages.tsx"];
    expect(naming("investigator_away_weeks")).toEqual([store]);
    expect(naming("investigator_notice_notes")).toEqual([store]);
    // Whatever way in there is to that file, these two are the only ones who take it.
    expect(naming("investigator/plan-store")).toEqual([actions, page]);
    expect(naming("readOwnPlan")).toEqual([actions, page, store]);
    // Neither the brief nor someone else looking lays a plan over a page, and the loader they share reads none.
    expect(naming("withPlan")).toEqual([actions, page, "src/lib/orbit/investigator/plan.ts"]);
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    expect(text("src/lib/orbit/investigator/load.ts")).not.toMatch(/readOwnPlan|bring_back_on|saved_at/);
    expect(text(page)).toContain("readOwnPlan(opened.admin, opened.link.investigatorId, context.today)");
    // Every read and write names the person, and nothing is offered for sharing.
    expect(text(store)).not.toMatch(/shared|team_id|console\./i);
    // The strategist's copy of a day travels with the answer. The action is the only one to send it.
    expect(naming("comeBackOn")).toEqual([actions, "src/lib/outreach/response.ts"]);
  });

  it("bookmarks are kept apart from the private plan: one file names the table, and the office reads them only through the check of who the person answers to", () => {
    const store = "src/lib/orbit/investigator/bookmarks.ts";
    const [actions, page, office] = ["src/app/actions/orbit-investigator-actions.ts", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/investigator/strategist.ts"];
    expect(naming("investigator_bookmarks")).toEqual([store]);
    expect(naming("readOwnBookmarks")).toEqual([actions, page, store]);
    expect(naming("setBookmark")).toEqual([actions, store]);
    expect(naming("readSharedBookmarks")).toEqual([store, office]);
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    // The office's read asks first whether the person answers to that team.
    expect(text(store)).toMatch(/readSharedBookmarks[^}]*teamHasLinked\(admin, teamId, investigatorId\)/);
    // The store of bookmarks knows nothing of the private plan, and the private plan's file reads no bookmark column.
    expect(text(store)).not.toMatch(/investigator_notice_notes|investigator_away_weeks|investigator\/plan-store"|checks|bring_back|console\./);
    expect(text("src/lib/orbit/investigator/plan-store.ts")).not.toMatch(/select\([^)]*saved_at|saved_at:/);
    // Someone looking at a person's pages is given no plan, so no bookmark is laid over one.
    expect(text(page)).toContain("opened && !isViewAs(token) ? withBookmarks(");
    // Wherever a bookmark is pressed, the person is told who sees it.
    expect(text("src/components/orbit/investigator/me-plan.tsx")).toContain("Your research development office can see what you bookmark.");
  });

  it("messages and checklists are named by one file, and reached from the person's pages and the office's own screens alone", () => {
    const store = "src/lib/orbit/talk/store.ts";
    const [actions, page, load] = ["src/app/actions/orbit-talk-actions.ts", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/talk/load.ts"];
    expect(naming("investigator_messages")).toEqual([store]);
    expect(naming("investigator_tasks")).toEqual([store]);
    expect(naming("talk/store")).toEqual([actions, page, load]);
    const text = (path: string) => sources.find((f) => f.path === path)!.text;
    // Every statement names the office.
    const statements = text(store).split("admin.from(").slice(1);
    expect(statements).toHaveLength(7);
    for (const s of statements) expect(s.split(";")[0], s.slice(0, 60)).toMatch(/team_id/);
    expect(text(store)).not.toMatch(/console\./);
    // The person's pages ask for that person's alone. For the office, no private answer is read.
    expect(text(page)).toContain("readTalk(opened.admin, opened.link)");
    expect(text(actions)).toContain('w.side === "office" ? loadInvestigatorFacts(w.admin, w.whose, isoToday(), { own: false, kept: true })');
    // The email to the office is written without the message.
    expect(text(actions).slice(text(actions).indexOf("await notifyImmediate("), text(actions).indexOf("Notifications are best-effort"))).not.toMatch(/body/);
    expect(naming("loadOfficeDesk")).toEqual(["src/app/(orbit)/orbit/all/page.tsx", "src/app/(orbit)/orbit/messages/page.tsx", "src/app/(orbit)/orbit/page.tsx", "src/app/(orbit)/orbit/pipeline/page.tsx", load]);
  });

  it("the numbers of cited records are read for My research alone", () => {
    expect(sources.filter((f) => !isTest(f.path) && /\.numbers\b/.test(f.text) && /^src\/(lib|components)\/orbit\/(investigator|brief)\//.test(f.path)).map((f) => f.path)).toEqual(["src/lib/orbit/investigator/me-research.ts"]);
  });

  it("nothing logs on the investigator's side", () => {
    for (const path of ["src/components/orbit/investigator/me-pages.tsx", "src/components/orbit/investigator/link-page.tsx", "src/components/orbit/investigator/not-me.tsx", "src/lib/orbit/investigator/open-page.ts", "src/lib/orbit/links/office.ts", "src/app/(orbit-public)/i/[token]/layout.tsx", "src/app/actions/orbit-talk-actions.ts", "src/lib/orbit/investigator/plan.ts", "src/lib/orbit/investigator/plan-store.ts", "src/components/orbit/investigator/me-plan.tsx", "src/lib/orbit/investigator/me-research.ts", "src/lib/orbit/investigator/me-research-load.ts", "src/components/orbit/investigator/me-research-screen.tsx", "src/components/orbit/investigator/me-connections.tsx", "src/app/actions/orbit-own-connections-actions.ts", "src/components/orbit/investigator/research-parts.tsx", "src/lib/orbit/investigator/time.ts", "src/lib/orbit/investigator/time-layout.ts", "src/lib/orbit/investigator/time-load.ts", "src/components/orbit/investigator/me-time-chart.tsx", "src/lib/orbit/investigator/me-pursuits.ts", "src/components/orbit/investigator/me-pursuits-screen.tsx", "src/lib/orbit/investigator/opportunities.ts", "src/lib/orbit/investigator/opp-order.ts", "src/components/orbit/investigator/me-opportunities-screen.tsx", "src/lib/orbit/investigator/opportunity.ts", "src/lib/orbit/investigator/opportunity-load.ts", "src/components/orbit/investigator/me-opportunity-screen.tsx", "src/lib/orbit/investigator/today.ts", "src/lib/orbit/investigator/me-words.ts", "src/components/orbit/investigator/me-today-screen.tsx", "src/components/orbit/investigator/me-nav.tsx", "src/components/orbit/investigator/me-shell.tsx", "src/app/(orbit-me)/layout.tsx", "src/components/orbit/investigator/me-pages.tsx", "src/lib/orbit/links/account.ts", "src/lib/orbit/investigator/directions.ts", "src/lib/orbit/investigator/interest.ts", "src/lib/orbit/investigator/research.ts", "src/lib/orbit/investigator/search.ts", "src/lib/orbit/investigator/open-page.ts", "src/app/(orbit-public)/i/[token]/research/page.tsx", "src/lib/orbit/investigator/private.ts", "src/lib/orbit/investigator/load.ts", "src/lib/orbit/links/store.ts", "src/lib/orbit/links/open.ts", "src/app/actions/orbit-investigator-actions.ts", "src/app/(orbit-public)/i/[token]/page.tsx", "src/lib/orbit/investigator/view-as.ts", "src/app/(orbit-as)/layout.tsx", "src/app/(orbit-as)/orbit/as/[[...page]]/page.tsx", "src/components/orbit/investigator/view-as-list.tsx"]) {
      expect(sources.find((f) => f.path === path)!.text, path).not.toMatch(/console\.(log|warn|error|info|debug)/);
    }
  });
});

describe("what a strategist's read returns", () => {
  const TEAM = "team-1";
  const MAYA = "person-maya";
  const rows = () => ({
    investigator_links: [{ id: "l-1", team_id: TEAM, investigator_id: MAYA }],
    investigator_private_answers: [
      { investigator_id: MAYA, opportunity_id: "n-interested", answer: "interested", reason: null, answered_at: "2026-12-20T10:00:00Z" },
      { investigator_id: MAYA, opportunity_id: "n-not-now", answer: "not_now", reason: "PRIVATE-REASON-ONE", answered_at: "2026-12-19T10:00:00Z" },
      { investigator_id: MAYA, opportunity_id: "n-not-for-me", answer: "not_for_me", reason: "PRIVATE-REASON-TWO", answered_at: "2026-12-18T10:00:00Z" },
    ],
  });

  it("is the “Interested” notice and its day, and nothing of the other two", async () => {
    const got = await readSharedAnswers(memoryDb(rows()) as never, TEAM, MAYA);
    expect(got).toEqual([{ opportunityId: "n-interested", answer: "interested", on: "2026-12-20T10:00:00Z" }]);
    const text = JSON.stringify(got);
    for (const hidden of ["n-not-now", "n-not-for-me", "PRIVATE-REASON", "not_now", "not_for_me", "reason"]) expect(text).not.toContain(hidden);
  });

  it("is nothing for an office that never gave the person a link", async () => {
    expect(await readSharedAnswers(memoryDb(rows()) as never, "another-team", MAYA)).toEqual([]);
  });
});
