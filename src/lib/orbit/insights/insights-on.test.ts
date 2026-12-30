import { describe, expect, it } from "vitest";
import { insightsV2On } from "@/lib/orbit/insights/insights-on";

describe("the setting for the rebuilt Insights", () => {
  it("is off on a live site unless ORBIT_INSIGHTS_V2 is 1", () => {
    expect(insightsV2On({ fixtures: false }, {})).toBe(false);
    expect(insightsV2On({ fixtures: false }, { ORBIT_INSIGHTS_V2: "0" })).toBe(false);
    expect(insightsV2On({ fixtures: false }, { ORBIT_INSIGHTS_V2: "true" })).toBe(false);
    expect(insightsV2On({ fixtures: false }, { ORBIT_INSIGHTS_V2: "1" })).toBe(true);
  });

  it("is on in fixtures mode unless ORBIT_INSIGHTS_V2 is 0", () => {
    expect(insightsV2On({ fixtures: true }, {})).toBe(true);
    expect(insightsV2On({ fixtures: true }, { ORBIT_INSIGHTS_V2: "0" })).toBe(false);
  });

  it("is its own setting: the other pages' settings do not turn it on", () => {
    expect(insightsV2On({ fixtures: false }, { ORBIT_PEOPLE_ATLAS: "1", ORBIT_PROFILE_V2: "1" })).toBe(false);
  });
});
