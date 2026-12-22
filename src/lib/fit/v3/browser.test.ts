import { it, expect, vi } from "vitest";
import { acceptBrowser, browserPrompt } from "./browser";
import { openReview, start, requestFor } from "./review";
const d = {
  case: "PrivateKey",
  records: { P1: "Urban travel times" },
  title: "Rural travel",
  notice: "A",
  sponsor_document:
    "Study access to rural care. Use travel time estimates. Include a description of services in the application.",
};
it("prepares public evidence and imports a browser assessment without a paid call", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    const r = start(d);
    const req = requestFor(r, "direct");
    const { token, prompt } = await browserPrompt(req);
    expect(prompt).not.toContain("PrivateKey");
    expect(prompt).toContain(d.sponsor_document);
    const a = {
      request: token,
      grade: "Moderate",
      eligibility: "unknown",
      capability: "Travel times",
      record_ids: ["P1"],
      requirement: "Rural travel times",
      notice_quote: "Study access to rural care",
      bridge: "Related experience",
      gap: "Rural setting",
      reason: "Credible transfer",
    };
    const raw = JSON.stringify(a);
    const run = await acceptBrowser(req, raw, "Claude Sonnet 5.6");
    expect(run.model).toBe("Claude Sonnet 5.6");
    expect(run.inputTokens).toBeNull();
    expect((await openReview({ ...r, runs: [run] })).runs[0].answer.grade).toBe("Moderate");
    await expect(acceptBrowser(req, raw.replace(token, "other"), "Claude")).rejects.toThrow();
    await expect(acceptBrowser(req, raw.replace("P1", "G2"), "Claude")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
