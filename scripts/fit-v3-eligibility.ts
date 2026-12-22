import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { grades } from "../src/lib/fit/v3/review";
import { candidates, type Candidate } from "../src/lib/fit/v3/candidates";
import {
  awardRecords,
  verifyScreen,
  screeningRequest,
  screeningInstructions,
  screenSchema,
  type Screening,
} from "../src/lib/fit/v3/eligibility";
import { createServiceRoleClient } from "../src/lib/supabase/admin-service";
import { collect } from "./fit-v3-collect";

async function main() {
  process.umask(0o077);
  const [mode, base, folder, grade = "Strong"] = process.argv.slice(2);
  if (!grades.some((g) => g === grade)) throw Error("Unknown scientific grade");
  if (!folder) throw Error("Specify snapshot and screening directories");
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const pairs = (await candidates(read(base + "/inventory.json"))).filter(
    (p) => read(base + "/answers/" + p.token + ".json").answer.grade === grade,
  );
  const file = folder + "/snapshot.json";
  if (mode === "prepare") {
    if (existsSync(file)) throw Error("Snapshot already exists");
    mkdirSync(folder, { recursive: true });
    const db = createServiceRoleClient()!;
    const ids = [...new Set(pairs.map((p) => p.investigator_id))];
    const grants: Record<string, Record<string, string>> = {};
    while (ids.length)
      await Promise.all(
        ids.splice(0, 6).map(async (id) => {
          grants[id] = await awardRecords(db, id);
        }),
      );
    writeFileSync(file, JSON.stringify({ grants, grade, date: new Date().toISOString().slice(0, 10) }));
    console.log(pairs.length, Object.values(grants).flatMap((x) => Object.values(x)).length);
    return;
  }
  const { grants, date, grade: storedGrade = "Strong" } = read(file);
  if (storedGrade !== grade) throw Error("Use a separate folder per grade");
  const source = new Map<string, string>();
  const screens: Candidate[] = [];
  for (const p of pairs) {
    const awards = grants[p.investigator_id];
    const token = await screeningRequest(p.token, awards, date);
    source.set(token, p.token);
    screens.push({ ...p, token, evidence: { ...p.evidence, records: { ...p.evidence.records, ...awards } } });
  }
  function check(p: Candidate, run: Screening) {
    const { at, model, effort, source: channel, citations, ...result } = run;
    if (!model.startsWith("Claude ") || channel !== "browser" || !effort || isNaN(Date.parse(at)))
      throw Error("Browser provenance required");
    return { ...verifyScreen(result, p.token, p.evidence), at, model, effort, source: channel };
  }
  if (mode === "serve")
    return collect(folder, screens, {
      instructions: screeningInstructions + " Today is " + date + ".",
      schema: screenSchema,
      check,
      accept: (p, row, model, effort) => ({
        ...verifyScreen(row, p.token, p.evidence),
        model,
        effort,
        at: new Date().toISOString(),
        source: "browser" as const,
      }),
    });
  if (mode !== "import" && mode !== "validate") throw Error("Unknown command");
  const items = screens.map((p) => ({
    investigator_id: p.investigator_id,
    opportunity_id: p.opportunity_id,
    token: source.get(p.token),
    screening: { ...check(p, read(folder + "/answers/" + p.token + ".json")), as_of: date },
  }));
  console.log(
    items.reduce(
      (counts, item) => {
        const k = item.screening.status;
        counts[k] = (counts[k] || 0) + 1;
        return counts;
      },
      {} as Record<string, number>,
    ),
  );
  if (mode === "import") {
    const { data, error } = await createServiceRoleClient()!.rpc("fit_v3_screen", { items });
    if (error || data !== items.length) throw Error(error?.message ?? "Partial import");
    console.log(data, "verified");
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
