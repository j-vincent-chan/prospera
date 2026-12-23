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
import { readSharedInterest } from "@/lib/orbit/investigator/private";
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
    expect(naming("loadInvestigatorFacts")).toEqual(["src/app/(orbit-public)/i/[token]/page.tsx", "src/app/actions/orbit-investigator-actions.ts", "src/lib/orbit/investigator/load.ts"]);
  });

  it("what a strategist is offered asks for “Interested” rows and no reason", () => {
    const text = sources.find((f) => f.path === "src/lib/orbit/investigator/private.ts")!.text;
    const shared = text.slice(text.indexOf("export async function readSharedInterest"));
    expect(shared).toContain('.select("opportunity_id, answered_at")');
    expect(shared).toContain('.eq("answer", "interested")');
    expect(shared).not.toMatch(/reason/);
    expect(naming("readSharedInterest")).toEqual(["src/lib/orbit/investigator/private.ts", "src/lib/orbit/investigator/strategist.ts"]);
  });

  it("the links table is named by its store, and in words on the screen that says it is not set up", () => {
    expect(naming("investigator_links")).toEqual(["src/components/orbit/people/person-link.tsx", "src/lib/orbit/links/store.ts"]);
  });

  it("nothing logs on the investigator's side", () => {
    for (const path of ["src/lib/orbit/investigator/private.ts", "src/lib/orbit/investigator/load.ts", "src/lib/orbit/links/store.ts", "src/lib/orbit/links/open.ts", "src/app/actions/orbit-investigator-actions.ts", "src/app/(orbit-public)/i/[token]/page.tsx"]) {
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
    const got = await readSharedInterest(memoryDb(rows()) as never, TEAM, MAYA);
    expect(got).toEqual([{ opportunityId: "n-interested", on: "2026-12-20T10:00:00Z" }]);
    const text = JSON.stringify(got);
    for (const hidden of ["n-not-now", "n-not-for-me", "PRIVATE-REASON", "not_now", "not_for_me", "reason"]) expect(text).not.toContain(hidden);
  });

  it("is nothing for an office that never gave the person a link", async () => {
    expect(await readSharedInterest(memoryDb(rows()) as never, "another-team", MAYA)).toEqual([]);
  });
});
