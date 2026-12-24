/**
 * A loopback relay for a browser re-grade run by several chats at once.
 *
 *   tsx scripts/fit-v3-relay.ts "<folder>" "<backfill intake url>"
 *
 * `scripts/fit-v3-backfill.ts serve` owns the prompts and checks every
 * answer. This relay sits in front of it so that several browser chats can
 * work side by side without sharing the clipboard:
 *   GET  <secret>/agent?name=a      an agent's key and the three scripts its chat tab runs
 *   GET  <secret>/next?agent=a      hands out the next prompt file nobody holds
 *   GET  <secret>/land#<sealed>     where a chat tab brings its sealed answer (see sendScript)
 *   POST <secret>/form, /answer     the same answer by form post or JSON, where a site allows it
 *   POST <secret>/problem           records a chat that gave no usable answer
 *   GET  <secret>/status            progress
 * It listens on 127.0.0.1 only, behind a random path, and accepts answers
 * only from a chat that showed the expected model label. Nothing leaves
 * this machine: the only request it makes is to the backfill intake, also on
 * loopback.
 */
import { createDecipheriv, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";

const [folder, intake] = process.argv.slice(2);
if (!folder || !intake || !/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/.test(intake)) {
  console.error('Use: fit-v3-relay.ts "<folder>" "<backfill intake url>"');
  process.exit(1);
}
/**
 * The model labels an answer may carry, and the name each is saved under.
 * A chat is always started on Opus 5.6 Medium. The app sometimes moves a
 * chat to Opus 5 by itself ("Switched to Opus 5"); such an answer is kept
 * under that model's own name, as the earlier browser runs kept theirs, and
 * counted in the log. Anything else is refused.
 */
const MODELS: Record<string, string> = { "Model: Opus 5.6 Medium": "Claude Opus 5.6", "Model: Opus 5 Medium SWITCHED": "Claude Opus 5" };
const START_LABEL = "Model: Opus 5.6 Medium";
const CHAT_ORIGIN = "https://claude.ai";
const CLAIM_MS = 20 * 60_000;
const MAX_PROMPT_BYTES = Number(process.env.RELAY_MAX_PROMPT_BYTES ?? 0) || Infinity;
process.umask(0o077);
mkdirSync(`${folder}/raw`, { recursive: true });
const target = new URL(intake);
const claims = new Map<string, { agent: string; at: number }>();
const agents = new Map<string, Buffer>();
const set = new Map<string, string>();
const log = (row: Record<string, unknown>) => appendFileSync(`${folder}/meta.jsonl`, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n");

function backfill(body?: string): Promise<string> {
  return new Promise((done, fail) => {
    const req = request(
      { host: "127.0.0.1", port: target.port, path: target.pathname, method: body ? "POST" : "GET", headers: body ? { origin: target.origin, "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {} },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => (res.statusCode === 200 ? done(text) : fail(new Error(`intake ${res.statusCode}`))));
      },
    );
    req.on("error", fail);
    req.end(body);
  });
}
const queueOf = (html: string) => (/<pre>([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
const progressOf = (html: string) => /(\d+) validated of (\d+)/.exec(html)?.slice(1, 3).map(Number) ?? [0, 0];
const statusOf = (html: string) => /role=status[^>]*>([^<]*)</.exec(html)?.[1] ?? "";

async function next(agent: string) {
  const html = await backfill();
  const now = Date.now();
  for (const [file, c] of Array.from(claims)) if (now - c.at > CLAIM_MS) claims.delete(file);
  for (const file of queueOf(html)) {
    if (claims.has(file) || set.has(file)) continue;
    const path = `${folder}/prompts/${file}`;
    if (!existsSync(path)) continue;
    const bytes = statSync(path).size;
    if (bytes > MAX_PROMPT_BYTES) continue;
    claims.set(file, { agent, at: now });
    return { file, path, bytes };
  }
  return { file: null, remaining: queueOf(html).length, held: claims.size, setAside: set.size };
}

async function answer(x: { file?: string; raw?: string; label?: string; seconds?: number; agent?: string }) {
  const file = String(x.file ?? "");
  const raw = String(x.raw ?? "");
  if (!/^[0-9a-f]{16,}\.txt$/.test(file) || !claims.has(file)) return "not a file this relay handed out";
  const model = MODELS[String(x.label)];
  if (!model) {
    log({ file, agent: x.agent, label: x.label, seconds: x.seconds, status: "wrong model, not saved" });
    claims.delete(file);
    return "wrong model, not saved: " + String(x.label);
  }
  if (!raw.includes(file.slice(0, 24))) return "this is not the answer to that file";
  if (!raw.trim().endsWith("]")) return "the answer is not complete yet; wait and send again";
  writeFileSync(`${folder}/raw/${file}`, raw);
  const html = await backfill("data=" + encodeURIComponent(JSON.stringify([{ file, raw, model, effort: "medium" }])));
  const status = statusOf(html);
  log({ file, agent: x.agent, label: x.label, seconds: x.seconds, chars: raw.length, status });
  claims.delete(file);
  return status;
}

/**
 * What the chat tab runs once its answer is complete. The chat site allows
 * neither a request nor a form post to this machine, so the tab carries the
 * answer here itself: it seals the answer with a key only this relay holds
 * (AES-GCM, one key per prompt file) and opens the relay's landing page with
 * the sealed text after the "#", which a browser never sends anywhere. The
 * address therefore holds nothing readable, in the tab or in history.
 */
const WATCH = `const M=[...document.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')||'').find(x=>/^Model:/.test(x));if(M!=='${START_LABEL}')throw new Error('WRONG MODEL '+M);if(!/incognito/i.test(document.body.innerText))throw new Error('NOT INCOGNITO');const n0=document.querySelectorAll('pre code').length;if(n0)throw new Error('OLD CHAT IN TAB');window.__t0=Date.now();window.__len=0;window.__last=0;setInterval(()=>{const c=[...document.querySelectorAll('pre code')].pop(),n=c?c.innerText.length:0;if(n!==__len){__len=n;__last=Date.now()}},250);'ready'`;
const STATUS = `const st=()=>!!document.querySelector('button[aria-label*="Stop"]');for(let i=0;i<70&&(!__len||st()||Date.now()-__last<3000);i++)await new Promise(r=>setTimeout(r,500));const d=__len>0&&!st()&&Date.now()-__last>=3000,B=[...document.querySelectorAll('button')],m=(B.map(b=>b.getAttribute('aria-label')||'').find(x=>/^Model:/.test(x))||'')+(B.some(b=>/Switched to/.test(b.innerText))?' SWITCHED':'');JSON.stringify({d,len:__len,s:Math.round(((__last||Date.now())-__t0)/1000),m})`;
function sendScript(key: string, agent: string, base: string) {
  return `(async()=>{const c=[...document.querySelectorAll('pre code')].pop();const raw=c?c.innerText:'';const B=[...document.querySelectorAll('button')];const label=(B.map(b=>b.getAttribute('aria-label')||'').find(x=>/^Model:/.test(x))||'')+(B.some(b=>/Switched to/.test(b.innerText))?' SWITCHED':'');if(document.querySelector('button[aria-label*="Stop"]')||!raw.trim().endsWith(']'))return 'not complete';const seconds=Math.round(((window.__last||Date.now())-(window.__t0||Date.now()))/1000);const k=await crypto.subtle.importKey('raw',Uint8Array.from(atob('${key}'),x=>x.charCodeAt(0)),'AES-GCM',false,['encrypt']);const iv=crypto.getRandomValues(new Uint8Array(12));const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},k,new TextEncoder().encode(JSON.stringify({raw,label,seconds}))));const b=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s).replace(/\\+/g,'-').replace(/\\//g,'_')};setTimeout(()=>{location.href='${base}/land#${agent}.'+b(iv)+'.'+b(ct)},200);return 'sent'})()`;
}
const LANDING = `<!doctype html><title>Fit-v3 relay</title><p id=status>working</p><script>(async()=>{const h=location.hash.slice(1);history.replaceState(null,'',location.pathname);const s=document.getElementById('status');try{const r=await fetch(location.pathname.replace(/land$/,'sealed'),{method:'POST',headers:{'content-type':'text/plain'},body:h});s.textContent=(await r.json()).status}catch(e){s.textContent='relay unreachable'}})()</script>`;

function unseal(body: string) {
  const [agent = "", iv = "", data = ""] = body.split(".");
  const key = agents.get(agent);
  if (!key) return null;
  const bytes = Buffer.from(data, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(bytes.subarray(bytes.length - 16));
  const text = Buffer.concat([decipher.update(bytes.subarray(0, bytes.length - 16)), decipher.final()]).toString("utf8");
  const x = JSON.parse(text) as { raw: string; label: string; seconds: number };
  // The answer names its own prompt: each candidate's request id, the first of which is the file's name.
  const file = Array.from(claims).find(([f, c]) => c.agent === agent && String(x.raw).includes(f.slice(0, 24)))?.[0] ?? "";
  return { file, agent, ...x };
}

// Its address and the agents' keys are kept beside the run (owner-only file), so a restart does not strand a chat in progress.
const STATE = `${folder}/relay-state.json`;
const saved: { port?: number; secret?: string; agents?: Record<string, string> } = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
for (const [name, key] of Object.entries(saved.agents ?? {})) agents.set(name, Buffer.from(key, "base64"));
const secret = saved.secret ?? "/" + randomBytes(16).toString("hex");
const persist = (port: number) => writeFileSync(STATE, JSON.stringify({ port, secret, agents: Object.fromEntries(Array.from(agents, ([n, k]) => [n, k.toString("base64")])) }), { mode: 0o600 });
let host = "";
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const cors = { "Access-Control-Allow-Origin": CHAT_ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Private-Network": "true", "Cache-Control": "no-store" };
  if (req.headers.host !== host || !url.pathname.startsWith(secret + "/")) {
    res.writeHead(404);
    return res.end();
  }
  const route = url.pathname.slice(secret.length);
  const send = (value: unknown) => {
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.method === "GET" && route === "/next") {
      return send(await next((url.searchParams.get("agent") ?? "?").replace(/[^a-zA-Z0-9-]/g, "")));
    }
    if (req.method === "GET" && route === "/agent") {
      // One key and one set of page scripts per agent, good for its whole run.
      const name = (url.searchParams.get("name") ?? "").replace(/[^a-zA-Z0-9-]/g, "");
      if (!name) return send({ error: "name needed" });
      if (!agents.has(name)) {
        agents.set(name, randomBytes(32));
        persist(Number(host.split(":")[1]));
      }
      return send({ watch: WATCH, status: STATUS, send: sendScript(agents.get(name)!.toString("base64"), name, "http://" + host + secret) });
    }
    if (req.method === "GET" && route === "/land") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'" });
      return res.end(LANDING);
    }
    if (req.method === "GET" && route === "/status") {
      const html = await backfill();
      const [validated, required] = progressOf(html);
      return send({ validated, required, queued: queueOf(html).length, held: Array.from(claims, ([file, c]) => `${c.agent}:${file.slice(0, 8)}`), setAside: Array.from(set, ([file, note]) => `${file.slice(0, 8)}: ${note}`) });
    }
    if (req.method === "POST") {
      if (req.headers.origin && req.headers.origin !== CHAT_ORIGIN && req.headers.origin !== "http://" + host) {
        res.writeHead(403);
        return res.end();
      }
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 3_000_000) throw new Error("too large");
      }
      if (route === "/sealed") {
        if (body === "reachability-test") return send({ status: "reachable" });
        let x: ReturnType<typeof unseal> = null;
        try {
          x = unseal(body);
        } catch {
          return send({ status: "could not be opened: wrong key or damaged" });
        }
        if (x && !x.file) return send({ status: "this is not the answer to a file this agent holds" });
        return send({ status: x ? await answer(x) : "unknown agent" });
      }
      if (route === "/form") {
        // The chat page hands its answer over by an ordinary form post in its own tab, which lands here.
        const f = new URLSearchParams(body);
        const status = f.get("file") === "reachability-test" ? "reachable" : await answer({ file: f.get("file") ?? "", raw: f.get("raw") ?? "", label: f.get("label") ?? "", seconds: Number(f.get("seconds") ?? 0), agent: f.get("agent") ?? "?" });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'" });
        return res.end("<!doctype html><title>Fit-v3 relay</title><p id=status>" + status.replace(/[<&]/g, " ") + "</p>");
      }
      const x = JSON.parse(body);
      if (route === "/answer") return send({ status: await answer(x) });
      if (route === "/problem") {
        const file = String(x.file ?? "");
        if (!claims.has(file)) return send({ status: "not a file this relay handed out" });
        set.set(file, String(x.note ?? "").slice(0, 200));
        claims.delete(file);
        log({ file, agent: x.agent, status: "set aside", note: String(x.note ?? "").slice(0, 200) });
        return send({ status: "set aside" });
      }
    }
    res.writeHead(404, cors);
    res.end();
  } catch (e) {
    res.writeHead(500, cors);
    res.end(JSON.stringify({ status: "relay error: " + (e instanceof Error ? e.message : String(e)).slice(0, 120) }));
  }
});
server.listen(saved.port ?? 0, "127.0.0.1", () => {
  const address = server.address();
  host = "127.0.0.1:" + (typeof address === "object" && address ? address.port : 0);
  persist(Number(host.split(":")[1]));
  console.log("http://" + host + secret);
});
