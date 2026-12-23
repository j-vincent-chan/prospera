"use client";

import { FitBrowser } from "./fit-browser";
import { useState } from "react";
import { dossier, normal, type Dossier } from "@/lib/fit/v2/evidence";
import {
  decisions,
  focusAreas,
  grades,
  openReview,
  requestFor,
  start,
  validFocus,
  type Action,
  type Focus,
  type Mode,
  type Review,
  type Run,
} from "@/lib/fit/v3/review";
import "./fit-v3.css";

const names = { direct: "Direct rating", structured: "Evidence review", challenge: "Second opinion" };
function Citation({ d, ids, quote }: { d: Dossier; ids: string[]; quote: string }) {
  const doc = normal(d.sponsor_document);
  const index = doc.indexOf(normal(quote));
  const end = index + normal(quote).length;
  return (
    <div className="fv-citation">
      <blockquote>“{quote}”</blockquote>
      <details>
        <summary>Read the sponsor passage</summary>
        <p>
          {index > 260 ? "…" : ""}
          {doc.slice(Math.max(index - 260, 0), index)}
          <mark>{doc.slice(index, end)}</mark>
          {doc.slice(end, end + 260)}
          {end + 260 < doc.length ? "…" : ""}
        </p>
      </details>
      {ids.map((id) => (
        <details key={id}>
          <summary>Investigator record · {id}</summary>
          <p>{d.records[id]}</p>
        </details>
      ))}
    </div>
  );
}
function Findings({ d, run }: { d: Dossier; run: Run }) {
  const a = run.answer;
  return (
    <>
      <section className="fv-card">
        <div className="fv-bar">
          <h2>Scientific fit</h2>
          <small>
            {run.model}
            {run.requested !== run.model ? " · model switched" : ""} · {run.effort} effort
          </small>
        </div>
        <div className="fv-line">
          <strong className="fv-grade">{a.grade}</strong>
          {"confidence" in a && <span>{a.confidence} confidence</span>}
        </div>
        <p className="fv-lead">{a.reason}</p>
        {"conclusion" in a && (
          <div className="fv-highlight">
            <h3>Strongest counterargument</h3>
            <p>{a.counterargument}</p>
            <h3>Second reviewer’s conclusion</h3>
            <p>{a.conclusion}</p>
          </div>
        )}
        <h3>Connection to the research question</h3>
        <p>{a.bridge}</p>
        {"design" in a && (
          <>
            <h3>Type of research</h3>
            <p>{a.design}</p>
          </>
        )}
        <h3>Main gap</h3>
        <p>{a.gap}</p>
        {"boundary" in a && (
          <>
            <h3>Why this grade?</h3>
            <p>{a.boundary}</p>
            <h3>What would change it?</h3>
            <p>{a.would_change}</p>
            <h3>Uncertainty</h3>
            <p>{a.uncertainty}</p>
            <h3>Suggested next step</h3>
            <p>{a.next_step}</p>
          </>
        )}
      </section>
      <section className="fv-card">
        <h2>{names[run.mode]} · eligibility {a.eligibility}</h2>
        <small>Claude’s interpretation. Verify applicant restrictions separately before contact.</small>
        {"eligibility_reason" in a && (
          <>
            <p>{a.eligibility_reason}</p>
            {a.eligibility_quote && <Citation d={d} ids={[]} quote={a.eligibility_quote} />}
          </>
        )}
        {a.eligibility === "excluded" && (
          <p className="fv-warn">Possible exclusion. Hold outreach for strategist review.</p>
        )}
      </section>
      <section className="fv-card">
        <h2>Evidence and citations</h2>
        <small>
          Prospera checked record IDs and quoted wording. Review whether each source supports the
          interpretation.
        </small>
        <h3>Investigator experience</h3>
        <p>{a.capability}</p>
        <h3>Decisive sponsor condition</h3>
        <p>{a.requirement}</p>
        <Citation d={d} ids={a.record_ids} quote={a.notice_quote} />
        {"evidence" in a &&
          a.evidence.map((e, i) => (
            <div key={i}>
              <h3>Finding {i + 1}</h3>
              <p>{e.finding}</p>
              <Citation d={d} ids={e.record_ids} quote={e.notice_quote} />
            </div>
          ))}
      </section>
      <details className="fv-card">
        <summary>Assessment instructions and provenance</summary>
        <p>
          {run.at} · Requested {run.requested} · Returned {run.model} · Effort {run.effort}
        </p>
        <p>
          Request {run.token} · Input tokens {run.inputTokens ?? "unknown"} · Output tokens{" "}
          {run.outputTokens ?? "unknown"}
        </p>
        {run.mode === "challenge" && (
          <p>
            Focus · {run.focus} · Reviewed request {run.parent}
          </p>
        )}
        <pre>{run.mode === "direct" ? run.batchInstructions ?? run.instructions : run.instructions}</pre>
      </details>
    </>
  );
}

function Decision({ r, index, save }: { r: Review; index: number; save: (r: Review) => void }) {
  const [grade, setGrade] = useState(r.runs[index].answer.grade);
  const [elig, setElig] = useState<(typeof decisions)[number]>("Unverified");
  const [reason, note] = useState("");
  return (
    <div className="fv-card">
      <h2>Strategist review</h2>
      <p>
        Record an agreement, correction or override of assessment {index + 1}. Your notes stay in this copy.
      </p>
      <label>
        Strategist rating
        <select value={grade} onChange={(e) => setGrade(grades[e.target.selectedIndex])}>
          {grades.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      <label>
        Eligibility check
        <select value={elig} onChange={(e) => setElig(decisions[e.target.selectedIndex])}>
          {decisions.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      <label>
        Reason and supporting source
        <textarea
          rows={4}
          value={reason}
          maxLength={1400}
          onChange={(e) => note(e.target.value)}
          placeholder="Identify the finding, correction and source."
        />
      </label>
      <button
        disabled={!reason.trim() || r.decisions.length >= 100}
        onClick={() => {
          save({
            ...r,
            decisions: [
              ...r.decisions,
              {
                grade,
                reason: reason.trim(),
                basedOn: index,
                eligibility: elig,
                at: new Date().toISOString(),
              },
            ],
          });
          note("");
        }}
      >
        Record decision
      </button>
    </div>
  );
}

export function FitV3({
  initial,
  name,
  action,
  availability,
  limited,
  setup,
  browser = false,
  preferred = "structured",
}: {
  browser?: boolean;
  preferred?: Mode;
  initial?: Review;
  name?: string;
  action?: Action;
  availability?: string;
  limited?: boolean;
  setup?: string;
}) {
  const [r, set] = useState(initial);
  const [selected, select] = useState(() =>
    Math.max(0, initial?.runs.findLastIndex((x) => x.mode === preferred) ?? 0),
  );
  const [busy, wait] = useState<string>();
  const [error, report] = useState("");
  const [imported, mark] = useState(0);
  const [dirty, update] = useState(false);
  const [focus, choose] = useState<Focus>("Overall judgment");
  const run = r?.runs[selected];
  const structured = r?.runs.findLastIndex((x) => x.mode === "structured") ?? -1;
  const latestStructured = r?.runs[structured]?.answer;
  const count = latestStructured && "evidence" in latestStructured ? latestStructured.evidence.length : 0;
  const last = r?.decisions.at(-1);
  async function perform(mode: Mode) {
    if (!r || !action || busy) return;
    wait(names[mode]);
    report("");
    try {
      const result = await action(requestFor(r, mode, focus));
      if (!result.ok) {
        report(result.error);
        return;
      }
      if (result.run.mode !== mode) throw Error();
      const next = await openReview({ ...r, runs: [...r.runs, result.run] });
      set(next);
      select(next.runs.length - 1);
      choose("Overall judgment");
      update(true);
    } catch {
      report("Unable to verify this response. Your previous results are unchanged.");
    } finally {
      wait(undefined);
    }
  }
  async function load(file: File) {
    if (busy || (dirty && !window.confirm("Replace this working copy? Unexported changes will be lost.")))
      return;
    wait("Checking file");
    report("");
    try {
      if (file.size > 5 * 1024 * 1024) throw Error();
      const obj = JSON.parse(await file.text());
      const next = obj?.version ? await openReview(obj) : start(dossier.parse(obj));
      set(next);
      mark((n) => n + 1);
      select(Math.max(0, next.runs.length - 1));
      update(false);
      choose("Overall judgment");
    } catch {
      report(
        "Open a valid public evidence file or Fit-v3 review up to 5 MiB. Check version, citations and evidence.",
      );
    } finally {
      wait(undefined);
    }
  }
  function download() {
    if (!r) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "fit-v3-" + r.dossier.case + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    update(false);
  }
  return (
    <div className="fv">
      <header className="fv-banner">
        <div className="fv-bar">
          <span className="fv-kicker">PROSPERA　 /　 FIT-V3 PILOT</span>
          <div className="fv-line">
            <label className="fv-file">
              Open file
              <input
                type="file"
                aria-label="Open file"
                accept=".json"
                disabled={!!busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void load(file);
                  e.target.value = "";
                }}
              />
            </label>
            {r && (
              <button disabled={!!busy} onClick={download}>
                Export review
              </button>
            )}
          </div>
        </div>
        <h1>{r ? (!imported && name) || r.dossier.notice : "Review a research match"}</h1>
        {r && (
          <p>
            {!imported && name ? r.dossier.notice + " · " : ""}
            {r.dossier.title}
          </p>
        )}
        <div>
          {r
            ? imported || !availability
              ? "Imported evidence · check current availability"
              : availability
            : "Choose Fit-v3 on a strategist’s opportunity row or open a public evidence or Fit-v3 review JSON file."}
        </div>
      </header>
      <p className="fv-sub">
        Scientific fit for an initial conversation. Changes made in this review stay in your copy. No outreach is sent.{" "}
        {dirty ? "Export to keep your changes before leaving." : "Export a copy to keep your review."}
      </p>
      {!imported && limited && (
        <p className="fv-warn">
          Records limited to 100 publications, 50 grants and 50 trials. Check gaps against the full profile.
        </p>
      )}
      {setup && <p className="fv-warn">{setup}</p>}
      {error && (
        <p className="fv-warn" role="alert">
          {error}
        </p>
      )}
      {r && (
        <>
          {new Set(r.runs.map((x) => x.answer.eligibility)).size > 1 && (
            <p className="fv-warn">
              Eligibility assessments differ.{" "}
              {r.runs
                .map((x, i) => i + 1 + " · " + names[x.mode] + " (" + x.answer.eligibility + ")")
                .join(" / ")}
              . Verify the restriction before outreach.
            </p>
          )}
          {last && (
            <div className="fv-highlight">
              <b>Last strategist decision · {last.grade}</b> · Assessment {last.basedOn + 1} · Eligibility{" "}
              {last.eligibility}
              <p>{last.reason}</p>
              {last.eligibility === "Excluded" && <b>Hold outreach · confirmed exclusion</b>}
            </div>
          )}
          <div className="fv-grid">
            <div>
              {r.runs.length > 0 && (
                <nav aria-label="Assessment history">
                  {r.runs.map((x, i) => (
                    <button key={i} disabled={!!busy} aria-pressed={selected === i} onClick={() => select(i)}>
                      {i + 1} · {names[x.mode]}
                      <b>{x.answer.grade}</b>
                    </button>
                  ))}
                </nav>
              )}
              {run ? (
                <Findings run={run} d={r.dossier} />
              ) : (
                <section className="fv-card">
                  <h2>Start with an evidence review</h2>
                  <p>
                    Claude assigns Strong, Moderate, Exploratory or Poor and explains the connection, the gaps
                    and what would change its judgment.
                  </p>
                  <h3>Direct rating</h3>
                  <p>
                    Compare with a shorter assessment based on the same sources. Neither first opinion sees
                    the other.
                  </p>
                  <h3>Second opinion</h3>
                  <p>
                    A fresh request challenges the latest evidence review and reports a separate grade. Both
                    opinions remain available.
                  </p>
                </section>
              )}
              <details className="fv-card">
                <summary>
                  Source material · {Object.keys(r.dossier.records).length} records and announcement
                </summary>
                <p>Case {r.dossier.case}</p>
                <details>
                  <summary>Funding announcement</summary>
                  <pre>{r.dossier.sponsor_document}</pre>
                </details>
                {Object.entries(r.dossier.records).map(([key, value]) => (
                  <p key={key}>
                    <b>{key}</b> · {value}
                  </p>
                ))}
              </details>
            </div>
            <aside>
              {browser && (
                <FitBrowser
                  key={imported + "-" + r.runs.length}
                  review={r}
                  save={(newRun) => {
                    set({ ...r, runs: [...r.runs, newRun] });
                    select(r.runs.length);
                    update(true);
                  }}
                />
              )}
              {!browser && action && (
                <fieldset disabled={!!busy || r.runs.length >= 30} className="fv-card">
                  <h2>Ask Claude</h2>
                  <p>
                    Each request uses the paid API. Send public evidence only. Strategist notes stay local.
                  </p>
                  <button className="fv-primary" onClick={() => perform("structured")}>
                    {structured < 0 ? "Run evidence review" : "Reassess evidence"}
                  </button>
                  <button onClick={() => perform("direct")}>Run direct rating</button>
                  {structured >= 0 && (
                    <>
                      <label>
                        Challenge assessment {structured + 1}
                        <select value={focus} onChange={(e) => choose(focusAreas[e.target.selectedIndex])}>
                          {focusAreas
                            .filter((f) => validFocus(f, count))
                            .map((f) => (
                              <option key={f}>{f}</option>
                            ))}
                        </select>
                      </label>
                      <p>A fresh request gets the sources and that assessment to check its conclusions.</p>
                      <button onClick={() => perform("challenge")}>Request second opinion</button>
                    </>
                  )}
                  {r.runs.length >= 30 && <p>Review limit reached. Export this copy.</p>}
                </fieldset>
              )}
              {busy && <p role="status">{busy}…</p>}
              {run && (
                <fieldset className="fv-plain" disabled={!!busy}>
                  <Decision
                    key={r.dossier.case + "-" + selected + "-" + imported}
                    r={r}
                    index={selected}
                    save={(next) => {
                      set(next);
                      update(true);
                    }}
                  />
                </fieldset>
              )}
              {r.decisions.length > 0 && (
                <details className="fv-card">
                  <summary>Decision history · {r.decisions.length}</summary>
                  {r.decisions.map((item, i) => (
                    <div key={i}>
                      <h3>
                        {item.grade} · {item.eligibility}
                      </h3>
                      <p>{item.reason}</p>
                      <small>
                        Assessment {item.basedOn + 1} · {item.at}
                      </small>
                    </div>
                  ))}
                </details>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
