# Fit-v2 evidence review pilot

Claude interprets the scientific evidence. Prospera alone assigns Strong, Moderate, Exploratory or Poor using the [ordered rules](../../../src/lib/fit/v2/rules.ts). The pilot runs beside the active engine and never writes to fit results, profiles, team settings or outreach. Opening a page or loading a file makes no Claude requests.

## Enable the Claude API

1. Create a [developer API key](https://platform.claude.com/docs/en/manage-claude/api-keys) in an Anthropic workspace approved for this evidence. Configure a spend limit there. The pilot uses [Claude Opus 5.6](https://platform.claude.com/docs/en/models/overview) (`claude-opus-5-6`) at medium effort, matching the manual protocol.
2. In the Prospera application directory, add `ANTHROPIC_API_KEY` to your existing `.env.local`, or supply it as a server environment variable. Keep the key out of browser settings, chat, version control and `NEXT_PUBLIC_*` variables. Start or restart with `npm run dev`.
3. For a production deployment, also set `FIT_V2_TEAM_IDS` to a comma-separated list of permitted team UUIDs and redeploy. The page shows the current team's ID when access is disabled. The app checks membership and team access on each call. All signed-in members of an enabled team can spend against the server key. In development, the team list is optional and applies when configured.
4. Open **Team → Fit review → Fit-v2 pilot** and select **Check Claude connection**. This [reads the model description](https://platform.claude.com/docs/en/api/models/retrieve) without sending evidence or generating a response. It checks the API key and the model's support for structured output and medium effort. A successful check does not guarantee available credits for a review.

Only use public material approved for sending to Anthropic. Check imported evidence and any edited findings in particular. This opt-in pilot has its own server integration. The existing matching engine and its provider settings are unchanged.

## Reviewing a pair

Open **Fit-v2 pilot** on a strategist’s investigator–opportunity row, or open **Team → Fit review → Fit-v2 pilot** and choose an evidence file or a saved review. The pilot uses the existing signed-in team gate and session-limited reads. An edit affects only the current working copy. Choose **Export review** to preserve a private copy including sources, the imported findings and the revision history. Reopen it through **Open evidence or review**. A review file is editable and carries no digital signature.

To try the workflow without real investigator data, open the [fictional demo dossier](../../../examples/fit-v2-demo.json). Select **Run Claude review** to start up to three paid [Messages API requests](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/raw-json-schema). The page shows the remaining request count. Prospera sends the case to its server for validation. Each request to Anthropic starts a fresh conversation with only the evidence for that step.

| Step | What Anthropic receives | What Prospera checks |
| --- | --- | --- |
| Investigator capabilities | Public research records | Source IDs exist and each finding cites at least one record |
| Sponsor criteria | Notice number, title and sponsor document | Each quote occurs in the sponsor text and the central question and design are present |
| Alignment | The two validated lists of findings, including any edits to them | Each criterion is covered once and the capability references are valid |

Prospera excludes history notes, previous alignments and grades from these prompts. The request token binds each reply to its case, stage and inputs. Prospera rejects unexpected fields, including any proposed grade. It also checks for duplicate IDs. These checks establish that citations exist. A strategist still needs to verify that the citations support the interpretation.

Each accepted stage appears in **History** with the model and effort. An interruption, refusal, changed model or validation error stops the run without automatic retries. The current working copy keeps the last valid revision. Select **Continue Claude review** to resume missing steps, or export the partial review to resume later. **Rerun alignment** makes one new paid request using the current profiles and replaces the alignment only on success. The app allows up to 512 KiB of JSON per stage, including the dossier and any profiles. Each request allows up to 16,384 output tokens and four minutes. No review runs in the background.

Use **Challenge** beside a capability, sponsor condition or alignment. Enter the correction and explain why. Changing the force of sponsor language or strength of evidence immediately applies the rules. Rewording evidence, changing a source or reclassifying scope reopens affected inferences as unknown. Review those inferences individually or rerun the alignment step. Replacing a whole profile clears the previous alignment. **History** can restore a prior revision while retaining the intervening edits.

## Manual review

The manual exchange works without an API key, including in the standalone HTML file. Expand the manual prompts and download the first two prompts in either order. Attach each to a fresh incognito Claude conversation and request JSON only. Check the model and effort before and after each response. Leave switched or withheld responses unscored. Paste each response into its field and select **Validate and import**. Repeat for alignment after both profiles pass. Use a separate output directory for API reviews and keep them out of the frozen browser evaluation.

## Provisional decision policy

The pilot evaluates scientific fit for a possible lead. Deadline, current application plans, conflicts and outreach readiness need a separate operational check. Read the decisive criteria and linked records before acting.

1. Ignore optional examples. A conflict with a mandatory condition requires affirmative evidence. A documented mandatory conflict yields Poor. Only applicant and institution restrictions can exclude the applicant.
2. If no central question has direct or transferable support, return Poor. This describes support in the supplied evidence and makes no assertion about undisclosed expertise.
3. Remaining scientific gaps, unknowns or multiple transfers yield Exploratory. Research design, scientific question, experience and resources count here. Group allowed alternatives as one requirement.
4. A single manageable transfer or unresolved eligibility caps the result at Moderate. Missing eligibility evidence cannot establish a conflict. A proposal detail such as an unsubmitted budget is listed for verification.
5. Direct demonstrated scientific support and supported mandatory eligibility checks yield Strong. At least one explicit mandatory eligibility check is required for the pilot to treat eligibility as supported.

These rules and the one-transfer cutoff are pilot assumptions. They have not been calibrated on held-out decisions. The earlier grades from direct model judgments cannot be substituted for the three structured responses. The Betancur example demonstrates operation on a known case only. For evaluation, freeze rules and prompts, use fresh pairs, keep reviewer labels blinded, retain all missing responses in coverage reports, and audit false exclusions and unsupported recommendations.

## Evidence files and command line

The live loader takes verified public titles and roles from up to 100 publications, 50 grants and 50 trials, plus the stored announcement sections. It shows a truncation notice. It does not read private biosketches. Imported dossiers may include additional public profile records. The JSON format has exactly five fields, `case`, `notice`, `title`, `records` (an object keyed by source ID) and `sponsor_document`. The UI can also open a single original benchmark prompt file with the embedded dossier.

From the Prospera application directory, use a private output directory per case, separate from any exported edits. For a paid API review of one approved dossier, run

```sh
npm run fit:v2 -- dossier.json work --claude
```

The command reads the local API key and saves `work/claude-review.json` after each validated stage. Running it again with the same dossier and directory resumes a partial review or recomputes a finished grade without another request. Open the file in the pilot to inspect sources and challenge findings. The CLI uses your local credentials independently of app sign-in and team settings.

For the offline exchange, omit the flag.

```sh
npm run fit:v2 -- dossier.json work
```

Save each Opus JSON response beside the corresponding generated text prompt, replacing the .txt suffix with .json. Repeat the command after the two profiles and again after the alignment. The final command writes work/review.json. Use the following to package the same interface as a local file with no remote dependencies.

```sh
node scripts/fit-v2-preview.mjs work/review.json "Investigator name" work/review.html
```

The engine lives in src/lib/fit/v2. The live page is /team/fit-review/v2. The snapshot includes public data and local notes. Keep it private. No production deployment or migration is required for the standalone file.
