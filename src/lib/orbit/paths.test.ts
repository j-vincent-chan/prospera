import { describe, expect, it } from "vitest";
import { isPublicPath } from "@/lib/auth/public-paths";
import { skipsSessionForFixtures } from "@/lib/orbit/fixtures/mode";
import { chosenCommunity, isOrbitPath, opportunityHref, ORBIT_SECTIONS, orbitSectionOf, withCommunity } from "@/lib/orbit/paths";

describe("isOrbitPath", () => {
  it("is /orbit and everything under it", () => {
    for (const p of ["/orbit", "/orbit/", "/orbit/opportunities", "/orbit/people/abc"]) expect(isOrbitPath(p), p).toBe(true);
  });
  it("is nothing that only starts with the same letters", () => {
    for (const p of ["/", "/orbital", "/orbit-preview", "/review", "/api/orbit", "/opportunities"]) expect(isOrbitPath(p), p).toBe(false);
  });
});

describe("Orbit and the session middleware", () => {
  it("keeps /orbit behind sign-in: it is not a public path", () => {
    for (const p of ["/orbit", "/orbit/opportunities", "/orbit/people/abc"]) expect(isPublicPath(p), p).toBe(false);
  });

  it("lets an Orbit address through without a session in fixtures mode, and nothing else", () => {
    const dev = { ORBIT_FIXTURES: "1", NODE_ENV: "development" };
    expect(skipsSessionForFixtures("/orbit", dev)).toBe(true);
    expect(skipsSessionForFixtures("/orbit/pipeline", dev)).toBe(true);
    // An investigator's own page is looked at in fixtures mode too.
    expect(skipsSessionForFixtures("/i/some-token", dev)).toBe(true);
    expect(skipsSessionForFixtures("/investigators", dev)).toBe(false);
    expect(skipsSessionForFixtures("/i/some-token", { ...dev, VERCEL: "1" })).toBe(false);
    for (const p of ["/", "/review", "/outreach", "/orbital", "/api/cron/sync"]) expect(skipsSessionForFixtures(p, dev), p).toBe(false);
  });

  it("never does in production or on Vercel, even when the variable is set", () => {
    expect(skipsSessionForFixtures("/orbit", { ORBIT_FIXTURES: "1", NODE_ENV: "production" })).toBe(false);
    expect(skipsSessionForFixtures("/orbit", { ORBIT_FIXTURES: "1", NODE_ENV: "development", VERCEL: "1" })).toBe(false);
    expect(skipsSessionForFixtures("/orbit", { NODE_ENV: "development" })).toBe(false);
  });
});

describe("the five sections", () => {
  it("are Today, Opportunities, People, Pipeline, Landscape, in that order", () => {
    expect(ORBIT_SECTIONS.map((s) => s.label)).toEqual(["Today", "Opportunities", "People", "Pipeline", "Landscape"]);
    expect(ORBIT_SECTIONS.every((s) => isOrbitPath(s.href))).toBe(true);
  });

  it("marks the section a path sits under", () => {
    expect(orbitSectionOf("/orbit")).toBe("today");
    expect(orbitSectionOf("/orbit/")).toBe("today");
    expect(orbitSectionOf("/orbit/opportunities")).toBe("opportunities");
    expect(orbitSectionOf("/orbit/opportunities/123")).toBe("opportunities");
    expect(orbitSectionOf("/orbit/people/abc")).toBe("people");
    expect(orbitSectionOf("/orbit/pipeline")).toBe("pipeline");
    expect(orbitSectionOf("/orbit/landscape")).toBe("landscape");
  });

  it("marks none for an unknown Orbit address or a classic one", () => {
    expect(orbitSectionOf("/orbit/nowhere")).toBeNull();
    expect(orbitSectionOf("/orbit/peoples")).toBeNull();
    expect(orbitSectionOf("/review")).toBeNull();
  });
});

describe("opportunityHref", () => {
  it("is the opportunity's own page under Opportunities, with the community carried along", () => {
    expect(opportunityHref("abc")).toBe("/orbit/opportunities/abc");
    expect(opportunityHref("abc", "immunox")).toBe("/orbit/opportunities/abc?community=immunox");
    expect(orbitSectionOf(opportunityHref("abc"))).toBe("opportunities");
  });
});

describe("withCommunity", () => {
  it("carries the chosen community on a link", () => {
    expect(withCommunity("/orbit/people", "immunox")).toBe("/orbit/people?community=immunox");
    expect(withCommunity("/orbit/opportunities?view=all", "diabetes-center")).toBe("/orbit/opportunities?view=all&community=diabetes-center");
  });
  it("leaves the link alone for all communities", () => {
    expect(withCommunity("/orbit", null)).toBe("/orbit");
    expect(withCommunity("/orbit", "")).toBe("/orbit");
  });
  it("replaces an earlier choice instead of repeating it", () => {
    expect(withCommunity("/orbit?community=immunox", "diabetes-center")).toBe("/orbit?community=diabetes-center");
  });
});

describe("chosenCommunity", () => {
  const list = [{ slug: "immunox", label: "ImmunoX" }, { slug: "diabetes-center", label: "Diabetes Center" }];
  it("finds the community an address names", () => {
    expect(chosenCommunity(list, "diabetes-center")?.label).toBe("Diabetes Center");
    expect(chosenCommunity(list, ["immunox", "diabetes-center"])?.label).toBe("ImmunoX");
  });
  it("is all communities for no choice and for a slug that is not on the list", () => {
    for (const param of [undefined, null, "", "nowhere", []]) expect(chosenCommunity(list, param)).toBeNull();
  });
});
