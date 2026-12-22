# Fit-v3 pilot

The question is whether the available evidence justifies a conversation with this investigator as a potential lead. Claude assigns Strong, Moderate, Exploratory or Poor. Prospera checks references and presents the judgment for review. This pilot writes no production grades, queues no outreach and runs no background requests.

## Use the pilot

Select **Fit-v3 pilot** on a strategist opportunity row or open **Team → Fit review → Fit-v3 pilot** and load a public dossier. Fit-v2 remains available from the review page and the selected pair.

When running locally, choose the assessment, download its prompt and attach it in a fresh Claude chat. Copy the JSON response, confirm the displayed model and effort and choose **Verify and add assessment**. Use public evidence only. The local page and CLI make no paid model requests. On Vercel the team-authorized API controls remain available.

1. Choose **Evidence review** to get a grade, a justification, a neighboring grade comparison, design fit, transfer of expertise, gaps, confidence, eligibility, suggested next steps and cited sources.
2. Optionally compare **Direct rating**. It uses the shorter benchmark rubric with a record list and a sponsor quotation. Neither initial opinion receives the other opinion.
3. Optionally select a focus or specific finding and choose **Second opinion**. A separate request receives the original evidence, latest structured answer and focus. It challenges the assessment and gives a separate grade. It can see the first assessment and may use the same model. This is a critique with access to the initial judgment.
4. Check the highlighted passages and investigator records. Record a strategist decision and a source for any correction. This preserves the original grades. Reassessment reads the public evidence again. Notes and overrides stay out of Claude's prompt. To correct the source material itself, open an updated public dossier as a new review.
5. **Export review** before leaving. The private JSON file includes the dossier, assessments, instructions, model names, effort, timestamps, token counts when available, and local decisions. Reopening checks the input fingerprint, response shape and citations. The export is editable and does not authenticate authorship. No automatic server archive is created.

## Guardrails and interpretation

- The server rechecks team membership and uses the existing Claude pilot allowlist, FIT_V2_TEAM_IDS. Configure this and ANTHROPIC_API_KEY on the server. Production requires a listed team. No key is included in an exported review or browser bundle.
- On Vercel each API assessment is one paid request. Opening the pilot and reviewing saved opinions are free. Requests default to Claude Opus 5.6 at medium effort. A valid reply from a changed model is retained and labeled with the actual model. Failures and refusals leave prior grades intact.
- The app loads up to 100 verified publications, 50 grants and 50 trials and requires sponsor text. Inputs from a public dossier can differ from the live database. Only import public evidence. The file format is the Fit-v2 dossier with case, notice, title, records keyed by ID, and sponsor_document. An imported review sends its public source fields only when a request is made, plus the structured answer and focus for a challenge.
- The quotation check accepts a contiguous passage of at least four words after normalizing whitespace and typographic quotes. The preferred length is 4–18 words. Record checks require an existing ID. Neither check proves that a source supports the interpretation. Confidence is the model's own estimate.
- Eligibility is a separate model opinion. Disagreements and possible exclusions prompt human verification. A strategist can record an exclusion independently of fit. Availability uses the stored notice status, expiration and deadline. Imported evidence has no verified live status. Closed notices can be assessed historically.
- The API caps each request at 512 KiB and a review at 30 assessments. There are no automatic retries. The pilot is isolated from the Fit-v1 matching engine.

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
