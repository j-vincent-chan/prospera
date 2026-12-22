/** Offline by default. Only --claude opts into a paid review of this dossier. */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, renameSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { accept, dossierInput, requestFor, stages, type Dossier, type Draft } from "../src/lib/fit/v2/evidence";
import { latest, start, openReview, type Review } from "../src/lib/fit/v2/review";
import { score } from "../src/lib/fit/v2/rules";

function save(dest: string, review: Review) {
  const data = JSON.stringify(openReview(review), null, 2);
  const tmp = dest + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, data, { mode: 0o600, flag: "wx" });
  renameSync(tmp, dest);
  return data;
}

function printVerdict(review: Review) {
  const verdict = score(review.dossier, latest(review));
  console.log(verdict.tier, verdict.rule, verdict.decisive.join(", "), verdict.eligibility);
}

async function runClaude(d: Dossier, dir: string) {
  const dotenv = await import("dotenv");
  dotenv.config({ path: ".env.local", quiet: true });
  const { callClaude, CLAUDE_MODEL, CLAUDE_EFFORT } = await import("../src/lib/fit/v2/claude");
  const { reviewStage, claudeNote } = await import("../src/lib/fit/v2/claude-review");
  const dest = join(dir, "claude-review.json");
  const read = () => (existsSync(dest) ? readFileSync(dest, "utf8") : undefined);
  let saved = read();
  let review = saved === undefined ? start(d) : openReview(JSON.parse(saved));
  if (!isDeepStrictEqual(review.dossier, d))
    throw Error("Different evidence in claude-review.json. Use a new directory.");

  // Resume only an uninterrupted sequence from this model, with no manual edits.
  let previous: Draft = {};
  for (const [index, revision] of review.history.entries()) {
    const stage = stages[index];
    if (
      !stage ||
      revision.source !== "Claude API" ||
      revision.note !== claudeNote(stage, CLAUDE_MODEL, CLAUDE_EFFORT) ||
      !revision.findings[stage] ||
      !isDeepStrictEqual(revision.findings, { ...previous, [stage]: revision.findings[stage] })
    ) {
      throw Error("The saved review has different stages, edits or model settings. Use a new directory.");
    }
    previous = revision.findings;
  }
  for (const stage of stages.slice(review.history.length)) {
    console.log("Requesting", stage, "from", CLAUDE_MODEL, CLAUDE_EFFORT);
    review = await reviewStage(review, stage, callClaude);
    if (read() !== saved)
      throw Error("claude-review.json changed during the request. No changes were written for this stage.");
    saved = save(dest, review);
  }
  printVerdict(review);
}

async function main() {
  const [, , path, dir, mode, ...extra] = process.argv;
  if (!path || !dir || dir === "--claude" || (mode !== undefined && mode !== "--claude") || extra.length)
    throw Error("Usage: npm run fit:v2 -- dossier.json output-directory [--claude]");
  const d = dossierInput(readFileSync(path, "utf8"));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (mode === "--claude") return runClaude(d, dir);
  const review = start(d);
  let f: Draft = {};
  for (const stage of stages) {
    if (stage === "alignment" && (!f.capabilities || !f.requirements)) continue;
    const { prompt, token } = await requestFor(d, f, stage);
    const prefix = join(dir, stage + "-" + token);
    const file = prefix + ".json";
    if (existsSync(file)) {
      f = await accept(d, f, stage, readFileSync(file, "utf8"));
      review.history.push({ at: statSync(file).mtime.toISOString(), source: "Opus import", findings: f, note: stage });
    } else {
      writeFileSync(prefix + ".txt", prompt, { mode: 0o600 });
      console.log("Awaiting response", file);
    }
  }
  if (f.alignment) {
    save(join(dir, "review.json"), review);
    printVerdict(review);
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
