import { existsSync } from "node:fs";
import { jobRef, verifiedRow, save } from "../src/lib/fit/v3/save";
import { collect } from "./fit-v3-collect";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { candidates, inventory } from "../src/lib/fit/v3/candidates";
import { createServiceRoleClient } from "../src/lib/supabase/admin-service";
const folder = resolve(process.argv[3] || "../Fit-v3 launch");
const file = folder + "/inventory.json";
async function main() {
  const db = createServiceRoleClient();
  if (!db && process.argv[2] !== "serve") throw Error("Missing Supabase configuration.");
  if (["prepare", "prepare-browser"].includes(process.argv[2])) {
    const source = await inventory(db!, process.argv[2] === "prepare-browser" ? "browser" : "all");
    writeFileSync(file, JSON.stringify(source), { mode: 0o600, flag: "wx" });
  }
  const source: Awaited<ReturnType<typeof inventory>> = JSON.parse(readFileSync(file, "utf8"));
  const pairs = await candidates(source);
  console.log({
    notices: source.notices.length,
    skipped: source.skipped.length,
    people: source.profiles.length,
    withRecords: source.profiles.filter((p) => Object.keys(p.records).length).length,
    pairs: pairs.length,
    tokens: new Set(pairs.map((p) => p.token)).size,
  });
  if (process.argv[2] === "serve") return collect(folder, pairs);
  if (!db) return;
  if (process.argv[2] === "bootstrap") {
    const { data, error } = await db.rpc("fit_v3_sync", { items: pairs.map(jobRef), bootstrap: true });
    if (error || data !== pairs.length) throw Error(error?.message ?? "Count mismatch");
    console.log("Browser queue initialized", data);
  }
  if (process.argv[2] === "import") {
    let chunk = [],
      count = 0;
    for (const p of pairs) {
      const path = folder + "/answers/" + p.token + ".json";
      if (!existsSync(path)) continue;
      chunk.push(await verifiedRow(p, JSON.parse(readFileSync(path, "utf8")), true));
      if (chunk.length === 100) {
        count += await save(db, chunk, true);
        chunk = [];
      }
    }
    if (chunk.length) count += await save(db, chunk, true);
    console.log("New assessments imported", count);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
