/** Browser exchange only. This local command does not use credentials or a network client. */
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { dossierInput } from "../src/lib/fit/v2/evidence";
import { openReview, requestFor, start, modes } from "../src/lib/fit/v3/review";
import { browserPrompt, acceptBrowser } from "../src/lib/fit/v3/browser";

async function main() {
  const [path, dir, mode, response, model, effort, ...extra] = process.argv.slice(2);
  const choice = modes.find((m) => m === mode);
  if (!path || !dir || !choice || extra.length || response?.startsWith("--") || (response && !model))
    throw Error(
      "Usage: npm run fit:v3 -- dossier.json directory direct|structured|challenge [answer.txt 'Claude Opus 5.6' medium]",
    );
  const dossier = dossierInput(readFileSync(path, "utf8"));
  const file = join(dir, "fit-v3-" + dossier.case + ".json");
  const previous = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const review = previous ? await openReview(JSON.parse(previous)) : start(dossier);
  if (!isDeepStrictEqual(dossier, review.dossier)) throw Error("Different evidence. Choose a new directory.");
  const req = requestFor(review, choice);
  const { prompt, token } = await browserPrompt(req);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!response) {
    const output = join(dir, choice + "-" + token + ".txt");
    writeFileSync(output, prompt, { mode: 0o600 });
    console.log("Attach this public evidence prompt to a fresh Claude chat", output);
    return;
  }
  const run = await acceptBrowser(req, readFileSync(response, "utf8"), model, effort ?? "medium");
  const next = await openReview({ ...review, runs: [...review.runs, run] });
  const tmp = file + "." + randomUUID() + ".tmp";
  if ((existsSync(file) ? readFileSync(file, "utf8") : undefined) !== previous)
    throw Error("The working copy changed.");
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600, flag: "wx" });
  renameSync(tmp, file);
  console.log("Verified", run.mode, run.model, run.answer.grade, file);
}
main().catch((e) => {
  console.error(
    e instanceof Error && e.name === "Error" ? e.message : "Check the evidence and response format.",
  );
  process.exitCode = 1;
});
