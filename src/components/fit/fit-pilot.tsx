"use client";

import { useRef, useState } from "react";
import { reviewStage, type ClaudeAction } from "@/lib/fit/v2/claude-review";
import {
  accept,
  alignment,
  capability,
  dossier,
  normal,
  OPUS,
  requirement,
  requestFor,
  stages,
  type Alignment,
  type Capability,
  type Requirement,
  type Stage,
} from "@/lib/fit/v2/evidence";
import { append, correct, latest, openReview, revisionLimit, start, type Review } from "@/lib/fit/v2/review";
import { policy, score } from "@/lib/fit/v2/rules";
import "./fit-pilot.css";

const labels = { capabilities: "Investigator capabilities", requirements: "Sponsor criteria", alignment: "Alignment" };
type Item = Capability | Requirement | Alignment;
function download(name: string, value: string) {
  const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Editor({
  item,
  stage,
  save,
}: {
  item: Item;
  stage: Stage;
  save: (stage: Stage, id: string, next: Item, note: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const id = "criterion" in item ? item.criterion : item.id;
  const pick = (name: string, label: string, value: string, options: readonly string[]) => (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
  if (!editing)
    return (
      <button className="fp-link" onClick={() => setEditing(true)}>
        Challenge {id} · {stage === "alignment" ? "alignment" : "finding"}
      </button>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const get = (key: string) => String(data.get(key) ?? "").trim();
        const list = (key: string) =>
          get(key)
            .split(/[,\s]+/)
            .filter(Boolean);
        try {
          const next =
            "criterion" in item
              ? alignment.parse({
                  criterion: id,
                  capabilities: list("refs"),
                  support: get("support"),
                  reason: get("reason"),
                })
              : "strength" in item
                ? capability.parse({ id, finding: get("finding"), records: list("refs"), strength: get("strength") })
                : requirement.parse({
                    id,
                    finding: get("finding"),
                    quote: get("quote"),
                    force: get("force"),
                    scope: get("scope"),
                  });
          save(stage, id, next, get("note"));
          setEditing(false);
        } catch (err) {
          setError(String(err));
        }
      }}
    >
      <b>
        Correct {id} · {labels[stage]}
      </b>
      {"finding" in item && (
        <label>
          Finding
          <textarea name="finding" required defaultValue={item.finding} />
        </label>
      )}
      {"strength" in item && (
        <>
          {pick("strength", "Evidence", item.strength, capability.shape.strength.options)}
          <label>
            Record IDs
            <input name="refs" required defaultValue={item.records.join(", ")} />
          </label>
        </>
      )}
      {"scope" in item && (
        <>
          {pick("scope", "Applies to", item.scope, requirement.shape.scope.options)}
          {pick("force", "Sponsor language", item.force, requirement.shape.force.options)}
          <label>
            Verbatim sponsor quotation
            <textarea name="quote" required defaultValue={item.quote} />
          </label>
        </>
      )}
      {"criterion" in item && (
        <>
          {pick("support", "How the evidence aligns", item.support, alignment.shape.support.options)}
          <label>
            Capability IDs
            <input name="refs" defaultValue={item.capabilities.join(", ")} />
          </label>
          <label>
            Reason
            <textarea name="reason" required defaultValue={item.reason} />
          </label>
        </>
      )}
      {stage !== "alignment" && (
        <p>
          Changes to wording, scope or sources reopen affected alignments. Strength and sponsor language changes apply
          immediately.
        </p>
      )}
      <label>
        Why are you correcting this?
        <input name="note" required maxLength={900} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="fp-row">
        <button className="fp-primary">Save and recalculate</button>
        <button
          type="button"
          onClick={() => {
            setError("");
            setEditing(false);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function Excerpt({ doc, quote }: { doc: string; quote: string }) {
  const normalized = normal(doc);
  const start = normalized.indexOf(normal(quote));
  const end = start + normal(quote).length;
  return (
    <blockquote>
      {start > 0 ? "…" + normalized.slice(Math.max(0, start - 155), start) : ""}
      <mark>{normalized.slice(start, end)}</mark>
      {normalized.slice(end, end + 155)}
      {end < normalized.length ? "…" : ""}
    </blockquote>
  );
}

function Sources({ ids, r }: { ids: string[]; r: Review }) {
  return (
    <>
      {ids.map((id) => {
        const record = r.dossier.records[id];
        const pmid = record.match(/PMID (\d+)/)?.[1];
        return (
          <p key={id}>
            <b>{id}</b> · {record}{" "}
            {pmid && (
              <a href={"https://pubmed.ncbi.nlm.nih.gov/" + pmid + "/"} target="_blank" rel="noreferrer">
                PubMed ↗
              </a>
            )}
          </p>
        );
      })}
    </>
  );
}

type FitPilotProps = {
  initial?: Review;
  name?: string;
  claudeAction?: ClaudeAction;
  checkClaudeAction?: () => Promise<{ ok: true } | { ok: false; error: string }>;
  claudeSetup?: string;
};

export function FitPilot({ initial, name, claudeAction, checkClaudeAction, claudeSetup }: FitPilotProps) {
  const pilot = useRef<HTMLElement>(null);
  const [r, setReview] = useState(initial);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("All criteria");
  const [view, setView] = useState("Alignment");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [connection, setConnection] = useState("");
  const [exchange, setExchange] = useState(false);
  const [changed, setChanged] = useState(false);
  const [session, setSession] = useState(0);
  const [title, setTitle] = useState(name);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress("");
      setBusy(false);
    }
  };
  const update = (next: Review) => {
    setReview(next);
    setChanged(true);
    setError("");
    setFilter("All criteria");
  };
  const checkConnection = async () => {
    if (!checkClaudeAction) return;
    setConnection("Checking model access…");
    try {
      const status = await checkClaudeAction();
      setConnection(status.ok ? `Connected to ${OPUS}.` : status.error);
    } catch {
      setConnection("Could not reach Prospera to check Claude access.");
    }
  };
  const f = r ? latest(r) : {};
  const result = r && f.alignment ? score(r.dossier, f) : null;
  const caps = f.capabilities ?? [],
    reqs = f.requirements ?? [];
  const history = r?.history ?? [];
  const previous = history.at(-2)?.findings;
  const pending: Stage[] = f.alignment ? ["alignment"] : stages.filter((stage) => !f[stage]);
  const reviewLabel = f.alignment
    ? "Rerun alignment"
    : pending.length === stages.length
      ? "Run Claude review"
      : "Continue Claude review";
  const runClaude = async () => {
    if (!r || !claudeAction) return;
    setConnection("");
    if (pilot.current?.querySelector(".fp-findings form"))
      throw Error("Save or cancel your open corrections before running Claude.");
    if (history.length + pending.length > revisionLimit)
      throw Error(
        "This review has too few revisions left to finish. Export it and open the original evidence to start again.",
      );
    if (
      f.alignment &&
      !window.confirm("Replace the current alignment, including edits? You can restore it in History.")
    )
      return;
    let current = r;
    for (const [index, stage] of pending.entries()) {
      setProgress(`Request ${index + 1} of ${pending.length} · ${labels[stage]}…`);
      current = await reviewStage(current, stage, claudeAction);
      // Leaving this page stops any further paid requests.
      if (!pilot.current) return;
      update(current);
      setView(stage === "capabilities" ? "Capabilities" : "Alignment");
    }
    setExchange(false);
  };
  const save = (stage: Stage, id: string, next: Item, note: string) => update(correct(r!, stage, id, next, note));
  const filtered = reqs.filter(
    (q) =>
      !result ||
      filter === "All criteria" ||
      (filter === "Decisive" && result.decisive.includes(q.id)) ||
      (filter === "Verify" && result.verify.includes(q.id)) ||
      (filter === "Eligibility" && result.trace.some((t) => t.id === q.id && t.kind === "eligibility")) ||
      (filter === "Scientific gaps" &&
        result.trace.some((t) => t.id === q.id && t.kind === "science" && t.effective !== "direct")),
  );
  const editor = (stage: Stage, item: Item) => <Editor stage={stage} item={item} save={save} />;
  const open = async (file: File) => {
    if (changed && !window.confirm("Replace your current review? Export first to keep your edits.")) return;
    if (file.size > 25000000) throw Error("Choose a file smaller than 25 MB.");
    const text = await file.text();
    const raw = JSON.parse(text.trimStart().startsWith("{") ? text : text.slice(text.indexOf('{"case":')));
    const next = raw.version ? openReview(raw) : start(dossier.parse(raw));
    setReview(next);
    setSession((x) => x + 1);
    setChanged(false);
    setTitle(undefined);
    setView("Alignment");
    setFilter("All criteria");
    setExchange(false);
  };
  return (
    <section className="fp" ref={pilot}>
      <header className="fp-row">
        <div>
          <small>PROSPERA &nbsp; / &nbsp; FIT-V2 &nbsp; / &nbsp; PILOT</small>
          <h1>{title || "Evidence review"}</h1>
        </div>
        <div className="fp-row">
          <label className="fp-file">
            Open evidence or review
            <input
              type="file"
              accept=".json,.txt"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void run(() => open(file));
                e.target.value = "";
              }}
            />
          </label>
          {r && (
            <button
              className="fp-primary"
              disabled={busy}
              onClick={() => {
                download("Fit-v2-" + r.dossier.case + ".json", JSON.stringify(r, null, 2));
                setChanged(false);
              }}
            >
              Export review
            </button>
          )}
        </div>
      </header>
      <p className="fp-muted">
        This private pilot leaves production scoring and outreach unchanged.{" "}
        {changed ? "Export to keep unsaved edits before leaving." : "You can reopen an exported review to continue."}
      </p>
      {!claudeAction && claudeSetup && <p className="fp-setup">{claudeSetup}</p>}
      {checkClaudeAction && (
        <div className="fp-row fp-connection">
          <button type="button" className="fp-link" disabled={busy} onClick={() => void run(checkConnection)}>
            Check Claude connection
          </button>
          <span role="status" className="fp-muted">
            {connection || "Checks model access without sending evidence."}
          </span>
        </div>
      )}
      {!r && error && <p role="alert">{error}</p>}
      {!r && (
        <article>
          <h2>Start with a research pair</h2>
          <p>
            Choose Fit-v2 pilot on an investigator’s opportunity row, or open a public evidence file from the benchmark.
            You can also open a saved Fit-v2 review.
          </p>
          <p>
            Use one JSON file containing case, records, notice, title and sponsor_document. The records field maps each
            record ID to its text.
          </p>
        </article>
      )}
      {r && (
        <>
          <aside>
            <small>
              {r.dossier.notice} &nbsp; · &nbsp; {Object.keys(r.dossier.records).length} records
            </small>
            <h2>{r.dossier.title}</h2>
            {result ? (
              <div aria-live="polite" className="fp-verdict">
                <div>
                  <small>Scientific fit</small>
                  <strong>{result.tier}</strong>
                  {previous?.alignment && <span>Previously {score(r.dossier, previous).tier}</span>}
                </div>
                <div>
                  <b>{result.why}</b>
                  {result.decisive.map((id) => (
                    <p key={id}>
                      <a
                        href={"#fp-" + id}
                        onClick={() => {
                          setFilter("All criteria");
                          setView("Alignment");
                        }}
                      >
                        {id}
                      </a>{" "}
                      · {result.trace.find((t) => t.id === id)?.reason}
                    </p>
                  ))}
                </div>
                <div>
                  <small>Eligibility</small>
                  <strong>{result.eligibility}</strong>
                  {result.verify.length > 0 && (
                    <button
                      onClick={() => {
                        setFilter("Verify");
                        setView("Alignment");
                      }}
                    >
                      Verify {result.verify.length} conditions
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p>Waiting for evidence. Complete all three stages to calculate fit.</p>
            )}
          </aside>
          <details>
            <summary>How Prospera assigns the grade</summary>
            {policy.map(([tier, rule]) => (
              <p key={tier}>
                <b>{tier}</b> · {rule}
              </p>
            ))}
            <p>
              Rules apply in order. An example or optional criterion has no effect. A proposal detail such as a future
              budget stays on the verification list unless the evidence contradicts a mandatory restriction. Only an
              applicant or institution rule can exclude the applicant. Unknown eligibility caps fit at Moderate. Verify
              deadlines separately.
            </p>
          </details>
          {claudeAction && (
            <article className="fp-claude">
              <h2>Review evidence with {OPUS}</h2>
              <p>
                Claude interprets the scientific evidence. Prospera applies the grading rules above.{" "}
                {pending.length === 1
                  ? "Only the current capabilities and sponsor criteria go to Anthropic. Check that both are approved for sharing."
                  : "Only send public records, sponsor text and current findings approved for sharing with Anthropic."}
              </p>
              <div className="fp-row">
                <button type="button" className="fp-primary" disabled={busy} onClick={() => void run(runClaude)}>
                  {progress ? "Reviewing evidence…" : reviewLabel}
                </button>
                <span role="status">
                  {progress || (pending.length === 1 ? "1 paid API request" : `${pending.length} paid API requests`)}
                </span>
              </div>
            </article>
          )}
          {error && <p role="alert">{error}</p>}
          <details
            key={session}
            open={(!claudeAction && !result) || exchange}
            onToggle={(e) => setExchange(e.currentTarget.open)}
          >
            <summary>
              {claudeAction ? "Download prompts and import responses manually" : `Interpret evidence with ${OPUS}`}
            </summary>
            <p>
              Download each prompt and attach it to a fresh incognito Claude chat. Ask for the requested JSON only.
              Check the model before and after, then paste the response below. Use only public records approved for
              sharing. {!claudeAction && "This page makes no model calls."}
            </p>
            {stages.map((stage) => (
              <form
                key={stage}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const raw = String(new FormData(form).get("response"));
                  void run(async () => {
                    const next = await accept(r.dossier, f, stage, raw);
                    if (
                      f[stage] &&
                      !window.confirm(
                        "Replace this stage? Replacing either profile removes the previous alignment until you rerun it.",
                      )
                    )
                      return;
                    update(append(r, next, "Opus import", labels[stage]));
                    form.reset();
                    setView(stage === "capabilities" ? "Capabilities" : "Alignment");
                    if (stage === "alignment") setExchange(false);
                  });
                }}
              >
                <div className="fp-row">
                  <b>
                    {labels[stage]} · {f[stage]?.length ?? "pending"}
                  </b>
                  <button
                    type="button"
                    disabled={busy || (stage === "alignment" && (!f.capabilities || !f.requirements))}
                    onClick={() =>
                      void run(async () => {
                        const task = await requestFor(r.dossier, f, stage);
                        download(stage + "-" + task.token + ".txt", task.prompt);
                      })
                    }
                  >
                    Download prompt
                  </button>
                </div>
                <label>
                  {labels[stage]} JSON
                  <textarea name="response" required disabled={busy} />
                </label>
                <button disabled={busy}>Validate and import</button>
              </form>
            ))}
          </details>
          <nav className="fp-row">
            {["Alignment", "Capabilities", "Source records", "History"].map((tab) => (
              <button key={tab} aria-pressed={view === tab} onClick={() => setView(tab)}>
                {tab}
              </button>
            ))}
          </nav>
          <fieldset className="fp-findings" disabled={busy} key={session + "-" + history.length + "-" + view}>
            {view === "Alignment" && (
              <>
                {result && (
                  <div className="fp-row">
                    <h2>How the evidence aligns</h2>
                    <label>
                      Show{" "}
                      <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                        {["All criteria", "Decisive", "Verify", "Eligibility", "Scientific gaps"].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                {!reqs.length && (
                  <p>
                    {claudeAction
                      ? "Sponsor criteria will appear here."
                      : "Import the announcement criteria above to review them."}
                  </p>
                )}
                {reqs.length > 0 && !filtered.length && (
                  <p>No findings in this view. Choose All criteria to see every sponsor condition.</p>
                )}
                {filtered.map((q) => {
                  const a = f.alignment?.find((x) => x.criterion === q.id),
                    t = result?.trace.find((x) => x.id === q.id);
                  return (
                    <article
                      key={q.id}
                      id={"fp-" + q.id}
                      className={result?.decisive.includes(q.id) ? "fp-decisive" : ""}
                    >
                      <div className="fp-row">
                        <small>
                          {q.id} · {q.scope} · {q.force}
                        </small>
                        <b>
                          {result?.decisive.includes(q.id) ? "Decisive · " : ""}
                          {t?.effective}
                        </b>
                      </div>
                      <h3>{q.finding}</h3>
                      {a && <p>{a.reason}</p>}
                      {a && t && t.support !== t.effective && (
                        <p>
                          Prospera reduced {a.support} to {t.effective} because of the cited evidence strength.
                        </p>
                      )}
                      <details>
                        <summary>Sponsor quote · {a?.capabilities.length || 0} linked capabilities</summary>
                        <Excerpt doc={r.dossier.sponsor_document} quote={q.quote} />
                        {a?.capabilities.map((id) => (
                          <p key={id}>
                            <b>{id}</b> · {caps.find((c) => c.id === id)?.finding}
                          </p>
                        ))}
                        {t && <Sources ids={t.records} r={r} />}
                        {a && !a.capabilities.length && (
                          <p>No capability linked. Check the investigator profile before relying on a gap.</p>
                        )}
                      </details>
                      <div className="fp-row">
                        {editor("requirements", q)}
                        {a && editor("alignment", a)}
                      </div>
                    </article>
                  );
                })}
              </>
            )}
            {view === "Capabilities" && (
              <>
                <h2>Investigator capabilities</h2>
                {!caps.length && <p>No capability recorded.</p>}
                {caps.map((c) => (
                  <article key={c.id}>
                    <small>
                      {c.id} · {c.strength}
                    </small>
                    <h3>{c.finding}</h3>
                    <details>
                      <summary>Evidence · {c.records.join(", ")}</summary>
                      <Sources ids={c.records} r={r} />
                    </details>
                    {editor("capabilities", c)}
                  </article>
                ))}
              </>
            )}
            {view === "Source records" && (
              <>
                <details>
                  <summary>Full announcement · {r.dossier.notice}</summary>
                  <p className="fp-document">{r.dossier.sponsor_document}</p>
                </details>
                <article>
                  <h2>Investigator records</h2>
                  <Sources ids={Object.keys(r.dossier.records)} r={r} />
                </article>
              </>
            )}
            {view === "History" && (
              <>
                <h2>Revision history</h2>
                {!history.length && <p>No imports yet.</p>}
                {history
                  .map((h, index) => (
                    <article key={index}>
                      <small>
                        {h.source} · {h.at}
                      </small>
                      <h3>{h.note}</h3>
                      <p>{h.findings.alignment ? score(r.dossier, h.findings).tier : "Awaiting alignment"}</p>
                      <details>
                        <summary>Inspect findings</summary>
                        <pre>{JSON.stringify(h.findings, null, 2)}</pre>
                      </details>
                      {index < history.length - 1 && (
                        <button
                          onClick={() =>
                            void run(async () =>
                              update(append(r, h.findings, "Strategist", "Restored revision " + (index + 1))),
                            )
                          }
                        >
                          Restore revision {index + 1}
                        </button>
                      )}
                    </article>
                  ))
                  .reverse()}
              </>
            )}
          </fieldset>
        </>
      )}
    </section>
  );
}
