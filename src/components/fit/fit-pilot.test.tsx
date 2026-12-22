// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import type { ClaudeAction } from "@/lib/fit/v2/claude-review";
import { requestFor } from "@/lib/fit/v2/evidence";
import { append, latest, revisionLimit, start } from "@/lib/fit/v2/review";
import { FitPilot } from "./fit-pilot";

function fixture() {
  const text = "Study access to rural care. Use population data for this project. Applicants must have prior funding.";
  return append(
    start({
      case: "Test",
      records: { P1: "Cohort analysis" },
      title: "Rural access",
      notice: "Test1",
      sponsor_document: text,
    }),
    {
      capabilities: [{ id: "C1", strength: "demonstrated", records: ["P1"], finding: "Analyzes population data" }],
      requirements: [
        {
          id: "R1",
          scope: "question",
          force: "mandatory",
          finding: "Rural access",
          quote: "Study access to rural care.",
        },
        {
          id: "R2",
          scope: "design",
          force: "mandatory",
          finding: "Population data",
          quote: "Use population data for this project.",
        },
        {
          id: "R3",
          scope: "applicant",
          force: "mandatory",
          finding: "Prior funding",
          quote: "Applicants must have prior funding.",
        },
      ],
      alignment: [
        { criterion: "R1", support: "gap", reason: "Adjacent cohort work", capabilities: ["C1"] },
        { criterion: "R2", support: "direct", reason: "Population expertise", capabilities: ["C1"] },
        { criterion: "R3", support: "unknown", reason: "Funding unconfirmed", capabilities: [] },
      ],
    },
    "Opus import",
    "Fixture",
  );
}

const reply: ClaudeAction = async ({ dossier, stage, profiles }) => {
  const { token } = await requestFor(dossier, profiles ?? {}, stage);
  return {
    ok: true,
    raw: JSON.stringify({ request: token, stage, items: latest(fixture())[stage] }),
    model: "claude-opus-5-6",
    effort: "medium",
  };
};

async function renderPilot(props: ComponentProps<typeof FitPilot>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", webcrypto);
  const div = document.createElement("div");
  document.body.appendChild(div);
  const root = createRoot(div);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    div.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const click = async (label: string) => {
    const button = Array.from(div.querySelectorAll("button")).find((x) => x.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  const grade = () => div.querySelector(".fp-verdict strong")?.textContent;
  const ready = async () => {
    // Each stage computes a request token asynchronously through Web Crypto.
    await vi.waitFor(
      async () => {
        await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));
        expect(div.querySelector('input[type="file"]:disabled')).toBeNull();
      },
      { interval: 5 },
    );
  };
  await act(async () => root.render(<FitPilot {...props} />));
  return { div, click, grade, ready };
}

it("recalculates after a cited challenge and restores the original through history", async () => {
  const { div, click, grade } = await renderPilot({ initial: fixture() });
  expect(div.querySelector(".fp-claude")).toBeNull();
  expect(div.textContent).toContain("Download prompt");
  expect(grade()).toBe("Poor");
  await click("Challenge R1 · alignment");
  const edit = div.querySelector("#fp-R1 form")!;
  edit.querySelector("select")!.value = "transfer";
  edit.querySelector("textarea")!.value = "Cohort measures can be reused";
  edit.querySelector<HTMLInputElement>('[name="note"]')!.value = "Verified method";
  await click("Save and recalculate");
  expect(grade()).toBe("Moderate");
  await click("History");
  expect(div.textContent).toContain("Verified method");
  await click("Restore revision 1");
  expect(grade()).toBe("Poor");
});

it("shows the server setup message before opening a pair", async () => {
  const { div } = await renderPilot({ claudeSetup: "Configure the server key." });
  expect(div.textContent).toContain("Configure the server key.");
  expect(div.querySelector(".fp-claude")).toBeNull();
});

it("checks Claude access independently of a review", async () => {
  const check = vi.fn(async () => ({ ok: true as const }));
  const action = vi.fn(reply);
  const { div, click } = await renderPilot({ checkClaudeAction: check, claudeAction: action });
  expect(check).not.toHaveBeenCalled();
  await click("Check Claude connection");
  expect(check).toHaveBeenCalledWith();
  expect(div.textContent).toContain("Connected to Claude Opus 5.6 Medium.");
  expect(action).not.toHaveBeenCalled();
});

it("runs only on request and resumes at the failed stage before grading", async () => {
  let fail = true;
  const action = vi.fn<ClaudeAction>(async (input) => {
    if (fail && input.stage === "requirements") {
      fail = false;
      return { ok: false, error: "Could not load sponsor criteria." };
    }
    return reply(input);
  });
  const { div, click, grade, ready } = await renderPilot({
    initial: start(fixture().dossier),
    claudeAction: action,
  });
  expect(action).not.toHaveBeenCalled();
  expect(div.textContent).toContain("3 paid API requests");
  expect(div.textContent).toContain("Download prompt");
  await click("Run Claude review");
  await ready();
  expect(div.querySelector('[role="alert"]')?.textContent).toContain("Could not load sponsor criteria.");
  expect(div.textContent).toContain("2 paid API requests");
  expect(div.textContent).toContain("Analyzes population data");
  expect(grade()).toBeUndefined();
  await click("Continue Claude review");
  await ready();
  expect(action.mock.calls.map(([input]) => input.stage)).toEqual([
    "capabilities",
    "requirements",
    "requirements",
    "alignment",
  ]);
  expect(div.querySelector('[role="alert"]')).toBeNull();
  expect(grade()).toBe("Poor");
  expect(div.textContent).toContain("1 paid API request");
  await click("History");
  expect(div.querySelectorAll(".fp-findings article")).toHaveLength(3);
  expect(div.textContent).toContain("Claude API");
  expect(div.textContent).toContain("claude-opus-5-6");
});

it("protects open edits, confirms alignment replacement and locks changes during the request", async () => {
  const pending = Promise.withResolvers<void>();
  const action = vi.fn<ClaudeAction>(async (input) => {
    await pending.promise;
    return reply(input);
  });
  const { div, click, ready, grade } = await renderPilot({ initial: fixture(), claudeAction: action });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await click("Challenge R1 · alignment");
  await click("Rerun alignment");
  expect(div.textContent).toContain("Save or cancel");
  expect(confirm).not.toHaveBeenCalled();
  await click("Cancel");
  await click("Rerun alignment");
  expect(confirm).toHaveBeenCalledOnce();
  expect(action).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await click("Rerun alignment");
  expect(div.textContent).toContain("Request 1 of 1 · Alignment");
  expect(div.querySelector(".fp-findings button:disabled")).toBeTruthy();
  expect(div.querySelector(".fp-claude button:disabled")).toBeTruthy();
  await act(async () => pending.resolve());
  await ready();
  expect(action.mock.calls.map(([input]) => input.stage)).toEqual(["alignment"]);
  expect(grade()).toBe("Poor");
  expect(div.querySelector(".fp-findings button:disabled")).toBeNull();
});

it("keeps the existing grade after an unsuccessful rerun", async () => {
  const action = vi.fn<ClaudeAction>().mockResolvedValue({ ok: false, error: "Alignment failed." });
  const { div, click, ready, grade } = await renderPilot({ initial: fixture(), claudeAction: action });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await click("Rerun alignment");
  await ready();
  expect(div.querySelector('[role="alert"]')?.textContent).toContain("Alignment failed.");
  expect(grade()).toBe("Poor");
  await click("History");
  expect(div.querySelectorAll(".fp-findings article")).toHaveLength(1);
});

it("avoids paid calls if the remaining revisions cannot fit the missing stages", async () => {
  const action = vi.fn(reply);
  const review = fixture();
  const partial = { ...review.history[0], findings: { capabilities: latest(review).capabilities } };
  review.history = Array(revisionLimit - 1).fill(partial);
  const { div, click } = await renderPilot({ initial: review, claudeAction: action });
  await click("Continue Claude review");
  expect(div.querySelector('[role="alert"]')?.textContent).toContain("too few revisions");
  expect(action).not.toHaveBeenCalled();
});
