/**
 * Keeps people's UCSF Profiles photos, by hand: the same two steps the
 * nightly job runs (`src/lib/orbit/photos-upkeep.ts`,
 * `/api/cron/investigator-photos`).
 *
 *   1. For everyone whose Profiles page is on file and whose photo address
 *      is not, read that one address from Profiles and keep it.
 *   2. For everyone with a photo address and no copy of the photo in
 *      Prospera's own storage, fetch the photo and keep a copy. A page shows
 *      the copy, so it does not depend on Profiles' photo server being up.
 *
 *   npm run backfill-profiles-photos -- --counts                 # where things stand (no network)
 *   npm run backfill-profiles-photos -- --dry-run --limit 10     # ask and fetch for 10, print what would be kept, write nothing
 *   npm run backfill-profiles-photos                             # everyone; safe to run again, it carries on where it stopped
 *   npm run backfill-profiles-photos -- --undo <file.sql>        # also writes the way back for the addresses it keeps
 *   npm run backfill-profiles-photos -- --no-copies              # step 1 only
 *
 * It reads the photo and nothing else: no paper is added, no name,
 * department, email or ORCID is changed, and matching is untouched. That is
 * the difference from `backfill-investigator-sources`, which reads the whole
 * page and adds the papers it lists.
 *
 * Profiles is asked only for a page already on file for the person; no page
 * is guessed from a name, and the surname on the page must agree. A photo
 * someone uploaded is never touched. Someone whose photo could not be
 * fetched is left as they are and tried again on the next run.
 */
import { writeFileSync } from "node:fs";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { runPhotoUpkeep, upkeepSummary } from "../src/lib/orbit/photos-upkeep";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};
const COUNTS = flag("--counts");
const DRY_RUN = flag("--dry-run") || COUNTS;
const LIMIT = COUNTS ? 0 : opt("--limit") ? Number(opt("--limit")) : Infinity;
const UNDO = opt("--undo");
const sql = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  const db = createClient(url, key, { auth: { persistSession: false } });

  const undo: string[] = [];
  const tally = await runPhotoUpkeep(db, {
    dryRun: DRY_RUN,
    addressLimit: LIMIT,
    copyLimit: flag("--no-copies") ? 0 : LIMIT,
    log: (line) => console.log(line),
    onAddress: ({ investigatorId, url: kept, hadKey }) => {
      const where = `WHERE investigator_id = ${sql(investigatorId)} AND source = 'profiles' AND meta->>'photo_url' = ${sql(kept)};`;
      undo.push(hadKey ? `UPDATE public.investigator_sources SET meta = jsonb_set(meta, '{photo_url}', 'null'::jsonb) ${where}` : `UPDATE public.investigator_sources SET meta = meta - 'photo_url' ${where}`);
    },
  });
  if (COUNTS) {
    console.log(`${tally.people} people · ${tally.addresses.have} have a photo address · ${tally.addresses.due} to ask Profiles about · ${tally.addresses.noPage} with no Profiles page on file · ${tally.copies.have} copies in place · ${tally.copies.due} photos to copy`);
    return;
  }
  console.log(upkeepSummary(tally, DRY_RUN));
  if (!DRY_RUN && UNDO) {
    writeFileSync(UNDO, `-- Takes back the photo addresses kept by backfill-profiles-photos on ${new Date().toISOString()}.\n-- Each line changes a row only if it still holds the address that run kept.\nBEGIN;\n${undo.join("\n")}\nCOMMIT;\n`);
    console.log(`The way back for ${undo.length} addresses is in ${UNDO}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
