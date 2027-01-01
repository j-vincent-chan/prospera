# Fit-v3 review

The question is whether the available evidence justifies a conversation with this investigator as a potential lead. Claude assigns Strong, Moderate, Exploratory or Poor. Prospera checks references and presents the judgment for review. The default engine reviews promising direct judgments twice more before recommending outreach. It never sends outreach.

## Default matching

The initial cohort is frozen in `fit_v3_jobs`. Each unique open federal announcement with usable sponsor text has ten candidates at a roster size of 144. The count grows proportionally, rounded to the nearest whole number, with a minimum of ten where available. Retrieval combines existing embedding similarity and weighted public-record terms by reciprocal rank. It excludes profiles without verified public records. Retrieval and reviewer ratings never determine a grade. The result view exposes only active verified assessments. Its values 3, 2, 1 and 0 order the four grades and have no interpretation as percentages.

The browser intake shares a sponsor document across the candidates for that notice. Each assessment carries a token for the specific public evidence and direct rubric. Prospera verifies the token, source references and a contiguous sponsor quotation. It stores the original model label, timestamp, judgment, eligibility, gap and cited records. Check scientific interpretation manually. A missing assessment carries no grade.

### First Fit profile for a new investigator

The directory follows the latest share. Fit keeps dated evidence so a new paper cannot silently replace the input to an existing grade. A new investigator can have a directory record before a link or a dated profile exists.

With the Atlas evidence setting, Prospera checks the returned investigator IDs after manual additions, restores, CSV and Signal imports, and new links. The existing daily share sync and the applied sync script also check the full active roster after successful linking, including an unchanged copy. This catches late links, late evidence and interrupted fills. A failed Fit check leaves the completed import in place. The sync response includes aggregate `fitProfiles` counts or a `retry` or `skipped` state. Dry runs, held copies and failed links never fill profiles.

* The check reads Prospera's own synchronized tables. It requires a unique link, a matching source version, and at least one accepted publication, grant family or trial. Unlinked people and people without evidence remain separate counts. Neither condition assigns a grade.
* The service inserts at most 50 new dated profiles per transaction. It preserves every existing row, checks the source and links again, and defers unfinished grading work. If a later batch fails, rerunning skips committed profiles. A conflict needs the underlying link checked.
* For the people ready to fill, `history` compares each active assessment's scientific input and award screen on the original screening date. `same`, `changed` and `unverified` describe the inputs only. Changed and unverifiable assessments keep their historical evidence keys. No grade or outreach decision is transferred to the new input.
* Fit uses the public record text and award references. It ignores topic vectors for a different text version. New rows have `embedding_deferred` set so routine embedding refreshes make no paid request for them. Inventory preparation checks for late gaps without writing. An automatic run stops before selection if a missing profile is ready, in conflict, awaiting a grading result or changed during the read.

**Release and verification.** The migration `20270127100000_fit_v3_missing_profiles.sql` adds a flag and a service-only insert function. Applying the migration alone creates no profiles. Use the normal migration process before the matching application release. Ensure the embedding safeguard is running before filling any profiles. The first successful link reconciliation can fill the backlog.

`npm run fit:missing-profiles` previews counts using the Prospera service connection. Once a fill is authorized, `npm run fit:missing-profiles -- --apply` runs the same check and inserts eligible missing rows. Preview again to confirm zero remaining ready rows on an unchanged roster. A failed batch can be retried safely. To stop automatic additions, disable the new check at its callers while retaining the embedding safeguard and the saved profiles.

The fill never calls `fit_v3_sync`, sends grades, changes a restriction, or enables a scheduler. Do not use a full evidence refresh or shortlist sync to fill gaps. Before separately resuming paid work or replacing an active shortlist, compare every protected grade and outreach restriction, including older evidence versions and closed notices.

### Operating the browser intake

Use a private directory outside the repository and run from the application root. Prefer an existing inventory when resuming. Never overwrite it. The commands below use the default sibling directory `Fit-v3 launch`.

```sh
mkdir -p "../Fit-v3 launch"
node --env-file=.env.local --import tsx scripts/fit-v3-initial.ts prepare
node --env-file=.env.local --import tsx scripts/fit-v3-initial.ts bootstrap
node --import tsx scripts/fit-v3-initial.ts serve
node --env-file=.env.local --import tsx scripts/fit-v3-initial.ts import
```

Run prepare and bootstrap once. The local intake lists the remaining public-only prompt files. Attach one file per fresh Claude browser session. Submit a JSON array of envelopes containing file, raw, model and effort. Use refusal=true for a declined notice and leave it for manual resolution. Import rechecks completed answers and can be repeated safely. Unresolved initial requests keep paid calls locked. Local and preview deployments cannot dispatch Claude requests.

### Federal coverage and missed notices

Open **Team → Fit review → Coverage** to see the current window, exclusion reason and assessed pairs. The catalog evaluates application cycles in Pacific time, checks expiration and sponsor closure, and holds conflicting or implausible deadlines. A confirmed rolling program can be open without a date. For a multi-step application, use the first mandatory step for new applicants. The latest revision of a duplicate agency, number and title enters matching. Historical assessments remain available.

A service-role operator can record a public finding in `funding_window_checks` with the sponsor URL, reason, finding (closed, review or rolling), matching source timestamp and announcement text hash. A change to either version invalidates the finding. A closed or forecasted sponsor record takes precedence. Verify sponsor text and dates before including a recovered notice. A synopsis alone is insufficient.

The December 22, 2026 coverage migration protects the unassessed cohort in `fit_v3_browser_backlog`. Missing documents and uncertain dates can be resolved later without triggering a paid first review. For each new recovery pass choose an unused private directory outside Git. Resume an existing pass with serve or validate.

```sh
mkdir -p "../Fit-v3 coverage"
node --env-file=.env.local --import tsx scripts/fit-v3-initial.ts prepare-browser "../Fit-v3 coverage"
node --env-file=.env.local --import tsx scripts/fit-v3-backfill.ts awards
node --import tsx scripts/fit-v3-backfill.ts serve
node --import tsx scripts/fit-v3-backfill.ts validate
node --env-file=.env.local --import tsx scripts/fit-v3-backfill.ts publish
```

Use the same private Claude intake procedure described above. Each Strong or Moderate direct rating receives a structured review and then a second opinion. The intake validates screening, citations, request IDs and returned grades. The optional `extra.json` contains additional verified notice objects from the same inventory format. The optional `withdrawn.json` lists IDs withdrawn after preparation. Never edit answers to correct a failed check. The publisher rebuilds the live shortlist and checks its evidence tokens, then commits all jobs for a complete notice together. A pending or withdrawn notice stays protected. Verify dashboard counts and the matching ledger after import.

### Production

Apply the migration and deploy before switching an existing team to `fit-v3`. New teams default to Fit-v3. For rollback set `teams.fit_engine` to `fit-v1`, then refresh the shared community and suggestion caches. The prior results remain in place. Manual reruns in the single-pair editor stay in the exported copy. The explicit scientific and eligibility decision forms apply across teams to the current evidence version.

**Paused 2026-12-24.** The daily fit-results entry (`35 9 * * *`) is out of `vercel.json`, so nothing rebuilds the shortlist, sets a grade aside or submits a new direct match. Grades already stored stay as they are. A notice added or revised during the pause is not graded. The hourly fit-v3 cron still runs: it collects batches already submitted and sends follow-up reviews for Strong and Moderate grades that lack them. To resume, put the entry back. The first run after a pause sets aside every match whose text changed meanwhile, all at once, and grades them at 64 a day. The route is unchanged and still answers a GET carrying the cron secret.

After the browser import, the production fit-results cron refreshes candidates daily. It reads the same federal inventory and excludes unresolved browser work. It does not require a Fit-v1 profile. Only missing or changed evidence tokens qualify. A run submits up to 64 requests to the Anthropic Message Batches API. The hourly fit-v3 cron reconciles by reservation ID. Confirm the actual provider outcome before manually resolving an orphaned hold or an invalid result. Never retry ambiguous charges automatically.

Team Settings shows the global Claude matching ledger. It includes manual Claude reviews. It excludes unrelated application services. All reservations are serialized in PostgreSQL, in USD microdollars. Open holds carry across UTC months. At $150 the admin page alerts, from $180 only newly seen notices can reserve, and $200 stops paid matching. Check the Opus 5.6 tariff in `budget.ts` against Anthropic before changing models or enabling additional features. Unknown usage and changed models retain their full hold.


## Additional manual review of a single pair

Select **Fit-v3 review** on a strategist opportunity row or open **Team → Fit review → Fit-v3 review** and load a public dossier. Fit-v2 remains available from the review page and the selected pair.

When running locally, choose the assessment, download its prompt and attach it in a fresh Claude chat. Copy the JSON response, confirm the displayed model and effort and choose **Verify and add assessment**. Use public evidence only. The local page and CLI make no paid model requests. On Vercel the team-authorized API controls remain available.

1. Choose **Evidence review** to get a grade, a justification, a neighboring grade comparison, design fit, transfer of expertise, gaps, confidence, eligibility, suggested next steps and cited sources.
2. Optionally compare **Direct rating**. It uses the shorter benchmark rubric with a record list and a sponsor quotation. Neither initial opinion receives the other opinion.
3. Optionally select a focus or specific finding and choose **Second opinion**. A separate request receives the original evidence, latest structured answer and focus. It challenges the assessment and gives a separate grade. It can see the first assessment and may use the same model. This is a critique with access to the initial judgment.
4. Check the highlighted passages and investigator records. Record a strategist decision and a source for any correction. This preserves the original grades. Reassessment reads the public evidence again. Notes and overrides stay out of Claude's prompt. To correct the source material itself, open an updated public dossier as a new review.
5. **Export review** before leaving. The private JSON file includes the dossier, assessments, instructions, model names, effort, timestamps, token counts when available, and local decisions. Reopening checks the input fingerprint, response shape and citations. The export is editable and does not authenticate authorship. No automatic server archive is created.

## Guardrails and interpretation

- The server rechecks team membership and uses the existing Claude pilot allowlist, FIT_V2_TEAM_IDS. Configure this and ANTHROPIC_API_KEY on the server. Production requires a listed team. No key is included in an exported review or browser bundle.
- On Vercel each API assessment is one paid request. Opening a review and reviewing saved opinions are free. Requests default to Claude Opus 5.6 at medium effort. A valid reply from a changed model is retained and labeled with the actual model. Failures and refusals leave prior grades intact.
- The app loads up to 100 verified publications, 50 grants and 50 trials and requires sponsor text. Inputs from a public dossier can differ from the live database. Only import public evidence. The file format is the Fit-v2 dossier with case, notice, title, records keyed by ID, and sponsor_document. An imported review sends its public source fields only when a request is made, plus the structured answer and focus for a challenge.
- The quotation check accepts a contiguous passage of at least four words after normalizing whitespace and typographic quotes. The preferred length is 4–18 words. Record checks require an existing ID. Neither check proves that a source supports the interpretation. Confidence is the model's own estimate.
- Eligibility is a separate model opinion. Disagreements and possible exclusions prompt human verification. A strategist can record an exclusion independently of fit. Availability uses the stored notice status, expiration and deadline. Imported evidence has no verified live status. Closed notices can be assessed historically.
- The API caps each request at 512 KiB and a review at 30 assessments. There are no automatic retries.

## Local comparison

From the Prospera application directory, prepare a public prompt. In a new Claude browser chat, attach the resulting text file and request the JSON response. Save the response as answer.txt and import it with the displayed model and effort.

```sh
npm run fit:v3 -- public-case.json results structured
npm run fit:v3 -- public-case.json results structured answer.txt "Claude Opus 5.6" medium
```

The local runner has no paid API option. Choose direct, structured or challenge. Challenge requires a verified structured answer. Use a fresh directory for an independent replicate. Build a portable offline review from a saved review.

```sh
node scripts/fit-v3-preview.mjs results/fit-v3-CASE.json "Investigator name" review.html
```

## Evaluation

Treat reviewer grades as a comparison point. Disagreement alone does not establish which judgment is better. Inspect the evidence and discuss differences with strategists before changing the rubric.

The December 2026 comparison included 205 distinct pairs. The direct assessment returned 204 grades. All three modes returned grades for the same 191 pairs. On that subset, each mode recommended contact for the same 24 of 30 pairs rated Strong by reviewers. The critique changed three contact decisions, two toward reviewer judgments and one away. Most critiques were collected through the browser while the initial assessments used the API. Model interfaces and instructions both differed.

Keep coverage separate from agreement, retain model switches with their labels, and evaluate on new pairs before changing automatic rankings. Keep the private review files out of source control.

## Parent announcements and eligibility

Open **Discover → Parent announcements & eligibility**. The inventory defaults to Strong. Choose another grade or All, and filter by announcement type, eligibility or outreach screening. The notice and investigator pages link to the same inventory with their own selection applied.

The original judgment is retained in `fit_v3_jobs.run`. The full `fit_v3_results` view includes all current assessments. The default readers use `fit_v3_recommendations`, which only passes rows cleared by the eligibility and Parent rules. Existing grade, deadline and workflow filters still apply. No message is sent.

| Eligibility | Outreach screening |
| --- | --- |
| Confirmed | Pass when all mandatory conditions are documented |
| Likely eligible | Pass when there is no material concern |
| Verification needed | Review the specific unresolved sponsor condition |
| Likely ineligible | Hold pending resolution of contrary evidence |
| Ineligible | Suppress from recommendations |

A notice is a Parent when its stored scope (`funding_opportunities.announcement_scope`) is `parent`. The sponsor's title designation, such as **(Parent R01 …)** or **(Type 7 Parent …)**, sets that scope on every catalog sync, and a recorded person's decision overrides it. A PA or PAR number alone has no effect. A designated career development award (**Parent K…**) is not a Parent (a fellowship, **Parent F…**, or a training grant, **Parent T…**, still is): it is stored as `eligibility` and passes or holds on its eligibility status like any other notice, with no separate exception. See `docs/funding/ANNOUNCEMENT_SCOPE.md`. Parent pairs stay available through the filter. The Parent K exception, which let a Confirmed Parent K with documented career timing pass, was removed from the decision form on 2026-12-25: K awards are no longer Parents, so nothing needed it. Decisions recorded before then keep any timing note they carry. A recorded admin or owner decision supersedes screening for the exact current pair and evidence token across teams. It preserves the previous reviews and original rating. The original assessment editor still edits an export copy only.

The launch review covers all 200 Strong pairs. Other older rows with supported eligibility display Likely eligible and those with confirmed exclusion display Ineligible. Older unknowns without a new screen remain pending in the review inventory. Pending describes missing work and makes no claim about a sponsor condition. No automatic paid backfill runs. New production assessments include a separate eligibility response in the same metered batch request under the existing monthly limit. RePORTER dates, roles, mechanism and institute help check awards. Verify extensions, renewals and other changes with a current source before acting. An evidence check validates the quoted text and record keys. A strategist evaluates whether the cited facts justify the conclusion.

Use one private folder per grade to repeat the browser process. The last argument defaults to Strong. Run prepare once and keep its snapshot unchanged.

```sh
node --env-file=.env.local --import tsx scripts/fit-v3-eligibility.ts prepare "../Fit-v3 launch" "../Fit-v3 eligibility" Strong
node --import tsx scripts/fit-v3-eligibility.ts serve "../Fit-v3 launch" "../Fit-v3 eligibility" Strong
node --import tsx scripts/fit-v3-eligibility.ts validate "../Fit-v3 launch" "../Fit-v3 eligibility" Strong
node --env-file=.env.local --import tsx scripts/fit-v3-eligibility.ts import "../Fit-v3 launch" "../Fit-v3 eligibility" Strong
```

Use the same browser envelope format as the original intake. The import verifies the full set and rejects stale tokens or conflicting earlier screens. The monthly ledger covers the entire batch request. Browser intake never uses a model API.

### Recommendation order

Fit-v3 lists Strong matches before Moderate matches. Within each scientific grade, Confirmed eligibility comes before Likely eligible. The eligibility priority comes from the effective status, so a strategist decision can reorder an existing pair without another model call. Verification, hold, exclusion and Parent rules still apply before ranking.

The database orders by scientific score descending, eligibility priority ascending and stable IDs before limiting the results. Discover orders investigators within each notice this way. Its notice list keeps its limited-submission and deadline order. Outreach rechecks current eligibility when displaying saved suggestions. Community refreshes use the same priority for member order and retain the original counts.


## Three-stage scientific review

For a new Strong or Moderate direct rating, the hourly production worker advances two separate Claude requests in order. The structured review receives public evidence without the direct grade. The second opinion receives that evidence and the structured findings, checks the citations and considers a counterargument. It can use the same model. The two opinions may share errors. Even a dissenting structured grade gets a second opinion.

Prospera validates the evidence key, record references, sponsor quotations and the link to the structured review. Direct, structured and challenge runs stay in `fit_v3_jobs`. The active result displays the reason and citations of the latest assessment supporting the chosen grade.

* When all three grades are Strong or Moderate, the majority grade determines the recommendation.
* Any Exploratory or Poor follow-up moves the original pair to **Scientific disagreements**. An admin or owner can choose a reviewed rating and document the evidence under **Resolve scientific disagreement**. Earlier opinions and decisions are retained. Pending or disputed pairs display the original grade for reference.
* An explicit eligibility exclusion in a follow-up requires verification. Existing eligibility and Parent rules still apply. The scientific decision form cannot clear an eligibility hold.
* Direct Exploratory and Poor results keep their original behavior. Older initial pairs outside the approved browser cohort never enter the paid queue.

Open **Discover → Scientific review, Parent announcements & eligibility** and select **Scientific disagreements** or **Reviewed recommendations**. **Review this pair** opens the three opinions and their evidence.

### Browser-only cohort

The initial set used the original 199 validated browser assessments. For each of the 102 notices the intake grouped public records by request, then prepared a separate challenge file only after validating the structured response. The local private directory holds a frozen `cohort.json` array of investigator_id, opportunity_id and token from the 199 approved rows. Keep the original launch snapshot. No model API key is required.

```sh
node --import tsx scripts/fit-v3-stages.ts serve
node --import tsx scripts/fit-v3-stages.ts validate
node --env-file=.env.local --import tsx scripts/fit-v3-stages.ts import
```

Use a fresh browser chat for each prompt. Return the browser envelope described above. The validator reopens each chain and rejects missing, conflicting, stale or metered runs. Import writes identical histories idempotently. Service credentials are used only for database import.

### Ongoing charges

The daily job submits new direct matches. Each hourly poll reconciles completed batches and can submit up to 64 eligible follow-ups. The shared UTC-month ledger reserves each stage before submission. The job key combines investigator, opportunity, direct evidence token and follow-up stage. The existing $200 hard ceiling covers all matching calls together. Unfunded work waits. A reservation for an invalid or ambiguous result requires reconciliation and prevents an automatic duplicate charge. The paid queue excludes every initial job. The three-step review state is visible in the inventory even when the direct queue has emptied.

## Plain-English readings

The Evidence panel on a notice's Orbit page can show a reading: the stored answer rewritten for a reader outside the field (`src/lib/fit/v3/reader.ts`). A reading is kept in `fit_v3_readings` against the answer it was written from, and is shown only while that answer is the one on file and the reading still passes every check. Without one the panel shows the assessment as before.

A reading is written only for a pair a notice page lists: one that passes the eligibility check, for a person still in the directory.

### Free route: browser chats

`npm run fit:v3:readings -- plan` counts the listed pairs with and without a reading. `prompts <folder>` writes one request file for each pair without one, and `accept <folder> --apply` checks the replies and saves those that pass. Keep the folder outside the repository. Nothing is charged.

### Automatic route: off by default

`src/lib/fit/v3/reading-worker.ts` writes readings through the Message Batches API from the hourly Fit-v3 poll. It sends nothing unless both server settings are present:

- `FIT_V3_READING_MODEL`: `claude-opus-5-6`, `claude-sonnet-5-6` or `claude-haiku-5-5`.
- `FIT_V3_READING_MONTHLY_USD`: the most this step may commit in a UTC month. The database refuses more than $20 whatever is set.

It also needs the migrations `20270108100000_fit_v3_reading_budget.sql` and `20270109100000_fit_v3_ledger_outcome.sql`.

Each run takes back finished batches, then sends at most 32 requests for close fits and worth-checking pairs that are listed and have no reading for the answer on file. Possible leads are left out. Each request is reserved in the shared matching ledger first, under the readings' own monthly amount and the matching ceiling. The job key is `reading/<investigator>/<notice>/<answer key>`, so an answer is paid for at most once: a reply that fails a check is not retried, and that pair keeps the earlier layout until it is written through a browser chat. A request holds the answer, the records it cites and the notice's title, with no name and no notice text.

Each request's ledger row says what became of it in `outcome`: `saved`, or the one sentence that says why not (the message of the check the reply failed, or the kind of failure). The sentence is fixed text and never holds words from a reading. To see them:

```sql
select outcome, count(*) from fit_v3_ledger where job_key like 'reading/%' and processed_at is not null group by 1 order by 2 desc;
```

The readings were tuned on Claude Opus 5.6 at medium effort. Try a cheaper model on real pairs before setting it here.

## Early looks at forecasts

Fit-v3 grades a notice only once it is open and the sponsor's full text is on file, so a forecast has no grade. An early look answers a smaller question from the forecast's short summary: is this a notice to flag to this person now, to watch for when it opens? It is one of the four grade words and one sentence (`src/lib/fit/v3/early-look.ts`). It has no evidence, no quotation and no eligibility reading, and it is not a Fit-v3 grade: it is kept in `forecast_early_looks`, and `fit_v3_jobs` and the result views know nothing of it.

One page reads the table: a notice's page in Orbit (`src/lib/orbit/opportunity/load.ts`), and only while nobody has been assessed against the notice. There it lists the people flagged Strong or Moderate as "People to watch when this opens", in words no assessment uses ("Likely close fit", "May be worth checking"), with the look's one sentence and no decision to record. An assessment replaces it. A parent announcement shows none.

An investigator's own Opportunities reads it too (`src/lib/orbit/investigator/coming-load.ts`): only their own looks, and only those that came back Strong. They are listed under their own list as "Coming soon: forecasts that may fit your work", each with the sponsor and when it is expected to open. No grade and no sentence is shown there, because the sentence names a gap and the investigator's side shows none. A forecast leaves that list when it opens.

Early looks are collected through browser chats, so nothing is charged. `npm run fit:early-looks -- plan` counts the forecasts listed, the early looks on file by grade, and the stale ones. `accept <folder> [--apply]` checks each reply against what its request asked and saves those that pass. A pair is left out when its notice is no longer a forecast, when the sponsor has revised the summary, when the person has left the directory, or when the sentence names the person. Keep the folder outside the repository.

### Upkeep

Forecasts arrive and are revised every week, so the early looks on file go stale unless they are kept up. `prepare` finds what needs a look and writes the requests. It only reads the database.

- **What it covers.** NIH forecasts expected to open in the last three months or later, which is what the trial covered. `--all-sponsors` takes every sponsor's. NIH's general (parent) announcements are never covered: they are matched to nobody.
- **What it asks.** A forecast with no early look is asked for everyone the grading's own shortlist picks for it (`retriever` in `candidates.ts`, the same people a grade would be given to). So is a forecast whose summary the sponsor has revised since its looks were made. A forecast whose looks are current is left alone. `--joined` also asks for people who have since joined such a forecast's shortlist.
- **What it leaves alone.** A person whose record has changed keeps the look they have. A look for a notice that has since opened is kept too, and the notice's page says it was made while the notice was a forecast.

The weekly steps:

1. `npm run fit:early-looks -- prepare` prints the counts and writes nothing. It takes about four minutes, because it loads the same inventory the grading does.
2. `npm run fit:early-looks -- prepare <folder>` writes `manifest.json` and one file in `prompts/` for each chat. The folder must be outside the repository, and a folder that already holds requests is refused. The request files describe people by their work and never by name, and no database id is in them.
3. Each file in `prompts/` is pasted into a new private browser chat, all on one model. The reply is saved as `answers/<batch>.json`: `{ "raw": "<the reply>", "label": "Model: <the model>" }`.
4. `npm run fit:early-looks -- accept <folder>` checks the replies and prints what would be saved. With `--apply` it saves them. When a revised forecast gets its new looks, the looks made from its older summary are removed, so its page stops saying the summary has changed.

On 2027-01-01, with the trial's 1,806 looks on file, `prepare` found nothing to ask for NIH (127 forecasts covered, all current, the same people on every shortlist as in the trial). With `--all-sponsors` it found 181 forecasts with no look: 2,534 pairs in 85 requests.

The instructions use Fit-v3's own definitions of the four grades. They were tried on 2027-01-01 before anything was built: 240 pairs on open NIH notices that already had a Fit-v3 grade, each notice shown as its summary alone. Against the 135 grades Fit-v3 passes for showing, 21 of the 22 Strong pairs were flagged Strong or Moderate, 41 of the 46 flagged pairs were Strong or Moderate, and no early Strong was below Moderate. About one good pair in five was graded a step too low. Eligibility is not read: an early Strong says the science fits, not that the person qualifies.

