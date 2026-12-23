// Local browser exchange. No credentials, API client, or network listener outside loopback.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { instructions, outputSchema } from "../src/lib/fit/v3/prompt";
import { acceptBrowser } from "../src/lib/fit/v3/browser";
import type { Candidate } from "../src/lib/fit/v3/candidates";
import { verifiedRow } from "../src/lib/fit/v3/save";
import { z } from "zod";
import type { Screening } from "../src/lib/fit/v3/eligibility";
export async function collect(
  folder: string,
  pairs: Candidate[],
  screen?: {
    instructions: string;
    schema: z.ZodType;
    check: (p: Candidate, run: Screening) => unknown;
    accept: (p: Candidate, row: unknown, model: string, effort: string) => Screening;
  },
) {
  process.umask(0o077);
  const prompts = folder + "/prompts/",
    answers = folder + "/answers/";
  for (const path of [prompts, answers]) mkdirSync(path, { recursive: true });
  const jobs = new Map<string, Candidate[]>(),
    refused = new Set<string>();
  for (const p of pairs) {
    if (existsSync(answers + p.token + ".json")) {
      const saved = JSON.parse(readFileSync(answers + p.token + ".json", "utf8"));
      if (screen) screen.check(p, saved);
      else await verifiedRow(p, saved, true);
      continue;
    }
    const group = jobs.get(p.opportunity_id) ?? [];
    group.push(p);
    jobs.set(p.opportunity_id, group);
  }
  const queue = new Map<string, Candidate[]>();
  function enqueue(group: Candidate[]) {
    if (!group.length) return;
    const { notice, title, sponsor_document } = group[0].evidence;
    const file = group[0].token + ".txt";
    const prompt = [
      screen?.instructions ?? instructions("direct"),
      "Assess each candidate independently against the same sponsor document. Keep record keys separate by request. Do not rank candidates against one another. Write one JSON array with one object per candidate in order. Use short sentences. Aim for 80 words per assessment. Use a single JSON code block. Do not use tools.",
      "Schema for EACH array item",
      JSON.stringify(screen ? z.toJSONSchema(screen.schema) : outputSchema("direct")),
      JSON.stringify({
        notice,
        title,
        sponsor_document,
        candidates: group.map((p) => ({ request: p.token, records: p.evidence.records })),
      }),
    ].join("\n");
    writeFileSync(prompts + file, prompt);
    queue.set(file, group);
  }
  for (const group of jobs.values()) enqueue(group);
  const list = () => [...queue.keys()].filter((x) => !refused.has(x));
  async function store(x: { file: string; raw: string; model: string; effort: string; refusal?: boolean }) {
    const group = queue.get(x.file);
    if (!group || !x.model?.startsWith("Claude ")) return "unknown";
    if (x.refusal) {
      refused.add(x.file);
      writeFileSync(folder + "/" + x.file + ".refused", "Refused");
      return "refused";
    }
    const raw = x.raw.slice(x.raw.indexOf("["), x.raw.lastIndexOf("]") + 1);
    let replies;
    try {
      replies = JSON.parse(raw);
    } catch {
      return "invalid JSON";
    }
    if (!Array.isArray(replies)) return "invalid array";
    const missing = [];
    for (const p of group) {
      const rows = replies.filter((a) => a?.request === p.token);
      try {
        if (rows.length !== 1) throw Error("Missing or duplicate");
        const run = screen
          ? screen.accept(p, rows[0], x.model, x.effort)
          : await acceptBrowser(
              { mode: "direct", dossier: p.evidence },
              JSON.stringify(rows[0]),
              x.model,
              x.effort,
            );
        if ("answer" in run) await verifiedRow(p, run, true);
        const path = answers + p.token + ".json";
        writeFileSync(path + ".tmp", JSON.stringify(run));
        renameSync(path + ".tmp", path);
      } catch (err) {
        if (screen) console.log(p.token, (err as Error).message.slice(0, 90));
        missing.push(p);
      }
    }
    queue.delete(x.file);
    enqueue(missing);
    return String(group.length - missing.length) + "/" + group.length;
  }
  serveIntake(folder, pairs.length, store, list, () => [...queue.values()].reduce((n, g) => n + g.length, 0));
}
export type Envelope = { file: string; raw: string; model: string; effort: string; refusal?: boolean };
export function serveIntake(
  folder: string,
  total: number | (() => number),
  store: (x: Envelope) => Promise<string>,
  list: () => string[],
  remaining: () => number,
) {
  const path = "/" + randomBytes(16).toString("hex");
  let host = "";
  const server = createServer(async (req, res) => {
    if (req.url !== path || req.headers.host !== host) {
      res.writeHead(404);
      return res.end();
    }
    let status = "Ready";
    if (req.method === "POST") {
      if (req.headers.origin !== "http://" + host || Number(req.headers["content-length"]) > 3000000) {
        res.writeHead(403);
        return res.end();
      }
      try {
        let body = "";
        req.setEncoding("utf8");
        for await (const s of req) {
          body += s;
          if (body.length > 3000000) throw Error();
        }
        const arr = JSON.parse(new URLSearchParams(body).get("data")!);
        if (!Array.isArray(arr) || arr.length > 15) throw Error();
        const results = [];
        for (const x of arr) results.push(await store(x));
        status = "Processed " + results.join(" ");
      } catch {
        status = "Check input";
      }
    }
    const pending = remaining(), count = typeof total === "number" ? total : total();
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    });
    res.end(
      "<!doctype html><title>Fit-v3</title><style>body{margin:36px;color:#193644;font:16px/1.5 system-ui}textarea{width:96%;display:block;height:90px}pre{white-space:pre-wrap}</style><h1>Fit-v3 · browser intake</h1><p role=status>" +
        status +
        "</p><p>" +
        String(count - pending) +
        " validated of " +
        count +
        "</p><form method=post><label>Opus responses<textarea name=data></textarea></label><button>Validate and save</button></form><h2>Next prompts</h2><pre>" +
        list()
          .filter((x) => !existsSync(folder + "/" + x + ".refused"))
          .join("\n") +
        "</pre>",
    );
  });
  server.listen(0, "127.0.0.1", () => {
    host = "127.0.0.1:" + (server.address() as import("node:net").AddressInfo).port;
    console.log("http://" + host + path);
  });
}
