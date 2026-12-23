import { expect, it } from "vitest";
import { announcementText } from "./candidates";
import { explanation, type Coverage } from "./coverage";
import { fundingListRowScope } from "../../funding-opportunities/funding-list-row-scope";

it("uses the same effective sponsor window as the queue, even for stale or missing dates", () => {
  const row = { status: "posted", forecasted: false, close_date: "2026-10-01" };
  const today = new Date("2026-12-22");
  expect(fundingListRowScope({ ...row, availability: "open" }, today)).toBe("open");
  expect(fundingListRowScope({ ...row, availability: "review", close_date: null }, today)).toBe("closed");
  expect(fundingListRowScope({ ...row, availability: "closed", close_date: "2027-06-02" }, today)).toBe(
    "closed",
  );
});
it("accepts all funders with usable sponsor sections and skips incomplete documents", () => {
  const text = "Official sponsor instructions. ".repeat(5);
  expect(announcementText([{ heading: "NSF", text }])).toBe(("NSF\n" + text).trim());
  for (const bad of [
    null,
    {},
    [],
    [null],
    [{ heading: "x", text: "tiny" }],
    [{ heading: text, text: " " }],
    [{ heading: "x", text: null }],
  ])
    expect(announcementText(bad)).toBeNull();
});
it("distinguishes missing documents from missed browser work", () => {
  const r = {
    coverage: "Missing evidence",
    opportunity_number: "24-123",
    guide_fetch_status: "not_found",
  } as Coverage;
  expect(explanation(r)).toMatch(/not found/);
  expect(explanation({ ...r, coverage: "Browser review" })).toMatch(/browser/);
});
