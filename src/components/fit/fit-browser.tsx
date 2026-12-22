"use client";
import { useState } from "react";
import { acceptBrowser, browserModel, browserPrompt } from "@/lib/fit/v3/browser";
import {
  focusAreas,
  requestFor,
  validFocus,
  type Focus,
  type Mode,
  type Review,
  type Run,
} from "@/lib/fit/v3/review";

export function FitBrowser({ review, save }: { review: Review; save: (run: Run) => void }) {
  const [mode, choose] = useState<Mode>("structured"),
    [focus, setFocus] = useState<Focus>("Overall judgment");
  const [raw, set] = useState(""),
    [model, select] = useState(browserModel),
    [effort, level] = useState("medium");
  const [error, report] = useState(""),
    [busy, wait] = useState(false);
  const prior = review.runs.findLast((r) => r.mode === "structured");
  const req = requestFor(review, mode, focus);
  async function download() {
    wait(true);
    report("");
    try {
      const { prompt, token } = await browserPrompt(req);
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([prompt], { type: "text/plain" }));
      link.href = url;
      link.download = "fit-v3-" + mode + "-" + token + ".txt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      report("Could not generate the prompt. Check this dossier.");
    } finally {
      wait(false);
    }
  }
  async function accept() {
    wait(true);
    report("");
    try {
      save(await acceptBrowser(req, raw, model, effort));
    } catch {
      report("Check the model, prompt ID, quoted passages, record IDs and complete JSON response.");
    } finally {
      wait(false);
    }
  }
  return (
    <fieldset className="fv-card" disabled={busy || review.runs.length >= 30}>
      <h2>Claude in browser</h2>
      <p>Local review uses no paid API. Only attach public material.</p>
      <label>
        Assessment
        <select
          value={mode}
          onChange={(e) => {
            choose(e.target.value as Mode);
            set("");
            report("");
          }}
        >
          <option value="structured">Evidence review</option>
          <option value="direct">Direct rating</option>
          {prior && <option value="challenge">Second opinion</option>}
        </select>
      </label>
      {mode === "challenge" && prior?.mode === "structured" && (
        <label>
          Challenge the latest evidence review
          <select
            value={focus}
            onChange={(e) => {
              setFocus(e.target.value as Focus);
              set("");
            }}
          >
            {focusAreas
              .filter((x) => validFocus(x, prior.answer.evidence.length))
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
        </label>
      )}
      <button className="fv-primary" onClick={download}>
        Download prompt
      </button>
      <p>
        Attach the file in a fresh{" "}
        <a href="https://claude.ai/new" rel="noreferrer" target="_blank">
          Claude chat ↗
        </a>
        . Select Opus and ask Claude to follow the file and return JSON.
      </p>
      <label>
        Responding model
        <input value={model} onChange={(e) => select(e.target.value)} />
      </label>
      <label>
        Effort
        <input value={effort} onChange={(e) => level(e.target.value)} />
      </label>
      <label>
        Claude response
        <textarea rows={4} value={raw} onChange={(e) => set(e.target.value)} />
      </label>
      <button disabled={!raw.trim() || !model.trim() || !effort.trim()} onClick={accept}>
        Verify and add assessment
      </button>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
