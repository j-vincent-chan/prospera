import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { candidates, type Candidate } from "../src/lib/fit/v3/candidates";
import { verifiedRow, jobRef } from "../src/lib/fit/v3/save";
import { instructions, outputSchema } from "../src/lib/fit/v3/prompt";
import { acceptBrowser } from "../src/lib/fit/v3/browser";
import { evidenceFor, tokenFor, type Request, type Run } from "../src/lib/fit/v3/review";
import { nextRequest, verifiedStage } from "../src/lib/fit/v3/stages";
import { serveIntake, type Envelope } from "./fit-v3-collect";
import { createServiceRoleClient } from "../src/lib/supabase/admin-service";

type Item = { pair: Candidate; req: Request; token: string; prior?: Run };
async function main() {
  process.umask(0o077);
  const [mode, folder = "../Fit-v3 three reviews", base = "../Fit-v3 launch"] = process.argv.slice(2);
  const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
  const answers = folder + "/answers/",
    prompts = folder + "/prompts/";
  for (const dir of [answers, prompts]) mkdirSync(dir, { recursive: true });
  const cohort: Pick<Candidate, "investigator_id" | "opportunity_id" | "token">[] = read(
    folder + "/cohort.json",
  );
  const all = await candidates(read(base + "/inventory.json"));
  const jobs = new Map(all.map((p) => [p.token, p]));
  const pairs = cohort.map((c) => {
    const p = jobs.get(c.token);
    if (!p || c.investigator_id !== p.investigator_id || c.opportunity_id !== p.opportunity_id)
      throw Error("Evidence changed");
    return p;
  });
  if (!pairs.length || new Set(pairs).size !== pairs.length) throw Error("Duplicate or empty cohort");
  const queue = new Map<string, Item[]>(),
    pending = new Map<string, Item[]>();
  const totals: Record<string, number> = {};
  const results = [];
  let done = 0;
  async function item(pair: Candidate, prior?: Run) {
    const req = nextRequest(pair, prior);
    const token = await tokenFor(req, instructions(req.mode));
    return { pair, req, token, prior };
  }
  function enqueue(items: Item[]) {
    if (!items.length) return;
    const { req, token } = items[0];
    const { notice, title, sponsor_document } = req.dossier;
    const file = token + ".txt";
    const data = items.map(({ req, token }) => {
      const { records, prior, focus } = evidenceFor(req) as {
        records: Record<string, string>;
        prior?: unknown;
        focus?: unknown;
      };
      return { request: token, records, prior, focus };
    });
    writeFileSync(
      prompts + file,
      [
        instructions(req.mode),
        "Assess each candidate independently with the same sponsor document. Use only the records for that request. Never compare people. Copy each request key exactly. Return one JSON array in a single code block with one object per request. Keep it compact, about 160 words per candidate. Cite one or two decisive findings. Use exactly the schema below for each array item. Return no other text.",
        JSON.stringify(outputSchema(req.mode)),
        JSON.stringify({ notice, title, sponsor_document, candidates: data }),
      ].join("\n"),
    );
    queue.set(file, items);
  }
  for (const p of pairs) {
    const original = read(base + "/answers/" + p.token + ".json");
    await verifiedRow(p, original, true);
    if (!["Strong", "Moderate"].includes(original.answer.grade)) throw Error("Not a recommendation");
    let prior: Run | undefined;
    for (let i = 0; i < 2; i++) {
      const entry = await item(p, prior);
      const path = answers + entry.token + ".json";
      if (!existsSync(path)) {
        const key = p.opportunity_id + entry.req.mode;
        const group = pending.get(key) ?? [];
        group.push(entry);
        pending.set(key, group);
        break;
      }
      const checked = await verifiedStage(p, read(path), prior, true);
      if (prior) {
        const key = [original.answer.grade, prior.answer.grade, checked.run.answer.grade].join("/");
        totals[key] = (totals[key] ?? 0) + 1;
        results.push({
          ...jobRef(p),
          structured: await verifiedStage(p, prior, undefined, true),
          challenge: checked,
        });
      }
      prior = checked.run;
      done++;
    }
  }
  console.log({ pairs: pairs.length, done, complete: results.length, totals });
  if (mode === "validate") return;
  if (mode === "import") {
    if (results.length !== pairs.length) throw Error("Browser stages incomplete");
    const db = createServiceRoleClient()!;
    for (let i = 0; i < results.length; i += 20) {
      const items = results.slice(i, i + 20);
      const { data, error } = await db.rpc("fit_v3_save_stages", { items, browser_only: true });
      if (error || data !== items.length) throw Error(error?.message || "Incomplete write");
    }
    console.log(results.length, "verified browser pairs imported");
    return;
  }
  if (mode !== "serve") throw Error("Use serve, validate or import");
  for (const group of [...pending.values()].sort((a, b) => b.length - a.length)) enqueue(group);
  async function store(x: Envelope) {
    const group = queue.get(x.file);
    if (!group || !x.model?.startsWith("Claude ") || !x.effort) return "unknown";
    if (x.refusal) {
      writeFileSync(folder + "/" + x.file + ".refused", "Refused");
      return "refused";
    }
    let replies;
    try {
      replies = JSON.parse(x.raw.slice(x.raw.indexOf("["), x.raw.lastIndexOf("]") + 1));
    } catch {
      return "invalid JSON";
    }
    if (!Array.isArray(replies)) return "invalid array";
    const missing: Item[] = [],
      follow: Item[] = [];
    for (const e of group) {
      try {
        const rows = replies.filter((a) => a?.request === e.token);
        if (rows.length !== 1) throw Error("Missing or duplicate request");
        const run = await acceptBrowser(e.req, JSON.stringify(rows[0]), x.model, x.effort);
        await verifiedStage(e.pair, run, e.prior, true);
        const path = answers + e.token + ".json";
        writeFileSync(path + ".tmp", JSON.stringify(run));
        renameSync(path + ".tmp", path);
        if (!e.prior) follow.push(await item(e.pair, run));
        done++;
      } catch (err) {
        missing.push(e);
        console.log(e.token, (err as Error).message.slice(0, 96));
      }
    }
    queue.delete(x.file);
    enqueue(follow);
    enqueue(missing);
    return String(group.length - missing.length) + "/" + group.length;
  }
  serveIntake(
    folder,
    pairs.length * 2,
    store,
    () => [...queue.keys()],
    () => pairs.length * 2 - done,
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
