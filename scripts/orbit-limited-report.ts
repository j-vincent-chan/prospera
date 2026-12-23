/**
 * Orbit, PR 3: what the limited-submission detector finds on the notices
 * already stored. For the owner to read before the "Ask about campus" row is
 * relied on (live map, trap 4).
 *
 * READ-ONLY. It runs SELECT on two tables and prints. It writes nothing, calls
 * no model and fetches nothing from the web. It reads no investigator data:
 * only notices, which are public, and the campus overlays.
 *
 *   npm run orbit:limited-report                 # open and forecasted notices; every sentence found
 *   npm run orbit:limited-report -- --limit 40   # print at most 40 findings (the counts still cover everything)
 *   npm run orbit:limited-report -- --closed     # include closed notices
 *   npm run orbit:limited-report -- --misses     # also list notices with a published overlay where no sentence was found
 *
 * How to read it. Each finding is the one sentence the page would quote, and
 * where it came from. A wrong finding costs a person one click ("Not
 * limited"); a missed one means the row never appears until someone enters an
 * overlay. The last lines count both against the published overlays, which
 * are the only record of what campus actually treats as limited.
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { isoToday } from "../src/lib/funding-opportunities/receipt-cycles";
import { CATALOG_COLUMNS, toCatalogNotice, type CatalogRow } from "../src/lib/orbit/opportunities/catalog";
import { detectInstitutionLimit } from "../src/lib/orbit/opportunity/limited-detect";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const valueOf = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1]! : null;
};
const LIMIT = valueOf("--limit") == null ? Infinity : Number(valueOf("--limit"));
const WITH_CLOSED = flag("--closed");
const SHOW_MISSES = flag("--misses");
const PAGE = 200;

if (!(LIMIT >= 0)) {
  console.error("--limit expects a non-negative number");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  process.exit(1);
}

type Row = CatalogRow & { description: string | null; guide_sections: unknown };

async function main() {
  const db = createClient(url!, key!, { auth: { persistSession: false } });
  const today = isoToday();
  console.log(`Limited-submission detector, read-only report · ${today}`);
  console.log(`Scope: ${WITH_CLOSED ? "every stored notice" : "open and forecasted notices"}. Nothing is written.\n`);

  // The published overlays: the notices campus is known to treat as limited.
  const overlays = await db.from("limited_submission_overlays").select("opportunity_id").eq("status", "published").is("deleted_at", null).limit(5000);
  if (overlays.error) console.log(`(The campus overlays could not be read: ${overlays.error.message}. The comparison is left out.)\n`);
  const listed = new Set(((overlays.data ?? []) as Array<{ opportunity_id: string | null }>).map((o) => o.opportunity_id).filter((x): x is string => Boolean(x)));

  let read = 0;
  let found = 0;
  let printed = 0;
  let foundListed = 0;
  let fromSummary = 0;
  const misses: string[] = [];

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("funding_opportunities").select(`${CATALOG_COLUMNS}, description, guide_sections`).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(`funding_opportunities: ${error.message}`);
    const rows = (data ?? []) as unknown as Row[];
    for (const row of rows) {
      const notice = toCatalogNotice(row, today);
      if (!WITH_CLOSED && notice.bucket === "closed") continue;
      read += 1;
      const finding = detectInstitutionLimit({ sections: row.guide_sections, summary: row.description });
      const label = `${notice.number ?? "(no number)"} · ${notice.title}`;
      if (!finding) {
        if (listed.has(row.id)) misses.push(label);
        continue;
      }
      found += 1;
      if (finding.source === "summary") fromSummary += 1;
      if (listed.has(row.id)) foundListed += 1;
      if (printed < LIMIT) {
        printed += 1;
        console.log(`${label}${listed.has(row.id) ? "  [campus overlay published]" : ""}`);
        console.log(`  ${finding.source === "notice" ? `Notice text${finding.heading ? `, under “${finding.heading}”` : ""}` : "Summary"}:`);
        console.log(`  “${finding.sentence}”\n`);
      }
    }
    if (rows.length < PAGE) break;
  }

  console.log("—".repeat(60));
  console.log(`Notices read: ${read}`);
  console.log(`With a sentence limiting applications for each institution: ${found}${found > printed ? ` (${printed} printed)` : ""}`);
  console.log(`  of which read from the summary, not the notice text: ${fromSummary}`);
  if (!overlays.error) {
    const listedInScope = foundListed + misses.length;
    console.log(`Notices in scope with a published campus overlay: ${listedInScope}`);
    console.log(`  the detector found a sentence in: ${foundListed}`);
    console.log(`  the detector found none in: ${misses.length}`);
    console.log(`Found by the detector with no overlay (for a person to check): ${found - foundListed}`);
    if (SHOW_MISSES && misses.length) {
      console.log("\nPublished overlay, no sentence found:");
      for (const m of misses) console.log(`  ${m}`);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
