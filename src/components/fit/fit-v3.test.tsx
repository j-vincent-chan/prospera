// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { start, tokenFor, type Action } from "@/lib/fit/v3/review";
import { FitV3 } from "./fit-v3";

it("starts without spending, preserves grades, and challenges a specific finding without sharing decisions", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", webcrypto);
  const initial = start({
    case: "A",
    title: "Access",
    notice: "Test",
    records: { P1: "Travel research" },
    sponsor_document:
      "Investigate urban travel and access to care. The study must account for patterns in the region.",
  });
  const div = document.createElement("div");
  document.body.appendChild(div);
  const root = createRoot(div);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    div.remove();
    vi.unstubAllGlobals();
  });
  const action = vi.fn<Action>(async (req) => {
    const header = {
      at: new Date().toISOString(),
      token: await tokenFor(req, "test"),
      instructions: "test",
      model: "returned",
      requested: "requested",
      effort: "medium",
      inputTokens: 100,
      outputTokens: 50,
    };
    const support = { record_ids: ["P1"], notice_quote: "Investigate urban travel and access to care" };
    const answer = {
      ...support,
      grade: "Strong" as const,
      eligibility: "unknown" as const,
      capability: "Travel research",
      requirement: "Study access",
      bridge: "Urban travel",
      gap: "Budget",
      reason: "Good match",
      design: "Observational",
      confidence: "High" as const,
      uncertainty: "Limited data",
      eligibility_reason: "Not stated",
      eligibility_quote: "",
      boundary: "Direct",
      would_change: "No interest",
      next_step: "Verify",
      evidence: [{ ...support, finding: "Travel analysis" }],
    };
    if (req.mode === "challenge")
      return {
        ok: true,
        run: {
          ...header,
          mode: req.mode,
          focus: req.focus,
          parent: req.parent,
          answer: {
            ...answer,
            grade: "Moderate",
            counterargument: "Coverage",
            conclusion: "Check geography",
          },
        },
      };
    if (req.mode === "structured") return { ok: true, run: { ...header, mode: req.mode, answer } };
    return { ok: false, error: "No assessment." };
  });
  await act(async () => root.render(<FitV3 initial={initial} action={action} />));
  const click = async (label: string) => {
    const b = [...div.querySelectorAll("button")].find((x) => x.textContent === label);
    expect(b).toBeDefined();
    await act(async () => b!.click());
    await vi.waitFor(
      async () => {
        await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));
        expect(div.querySelector('[role="status"]')).toBeNull();
      },
      { interval: 10 },
    );
  };
  expect(action).not.toHaveBeenCalled();
  await click("Run evidence review");
  expect(div.textContent).toContain("model switched");
  expect(div.querySelector("mark")?.textContent).toBe("Investigate urban travel and access to care");
  const textarea = div.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
      textarea,
      "Private strategist note",
    );
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Record decision");
  expect(div.textContent).toContain("Last strategist decision");
  const focus = div.querySelector("select")!;
  await act(async () => {
    focus.value = "Finding 1";
    focus.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await click("Request second opinion");
  expect(action.mock.calls[1][0]).toMatchObject({ mode: "challenge", focus: "Finding 1" });
  expect(JSON.stringify(action.mock.calls)).not.toContain("Private strategist note");
  expect(div.querySelector(".fv-grade")?.textContent).toBe("Moderate");
  expect(div.querySelector("nav")?.textContent).toContain("Strong");
  await click("Run direct rating");
  expect(div.querySelector('[role="alert"]')?.textContent).toBe("No assessment.");
  expect(div.querySelector(".fv-grade")?.textContent).toBe("Moderate");
});
