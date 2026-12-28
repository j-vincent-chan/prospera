import { describe, expect, it } from "vitest";
import { profileV2On } from "@/lib/orbit/people/profile-on";

describe("the setting for the redesigned profile", () => {
  it("is off on a live site unless ORBIT_PROFILE_V2 is 1", () => {
    expect(profileV2On({ fixtures: false }, {})).toBe(false);
    expect(profileV2On({ fixtures: false }, { ORBIT_PROFILE_V2: "0" })).toBe(false);
    expect(profileV2On({ fixtures: false }, { ORBIT_PROFILE_V2: "true" })).toBe(false);
    expect(profileV2On({ fixtures: false }, { ORBIT_PROFILE_V2: "1" })).toBe(true);
  });

  it("is on in fixtures mode unless ORBIT_PROFILE_V2 is 0", () => {
    expect(profileV2On({ fixtures: true }, {})).toBe(true);
    expect(profileV2On({ fixtures: true }, { ORBIT_PROFILE_V2: "1" })).toBe(true);
    expect(profileV2On({ fixtures: true }, { ORBIT_PROFILE_V2: "0" })).toBe(false);
  });

  it("is its own setting: the Atlas pages' setting does not turn it on", () => {
    expect(profileV2On({ fixtures: false }, { ORBIT_PEOPLE_ATLAS: "1" })).toBe(false);
  });
});
