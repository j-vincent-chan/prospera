import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ssoEnabled } from "./sso";

describe("ssoEnabled", () => {
  it("is off when nothing is set, so the MyAccess button cannot be pressed", () => {
    expect(ssoEnabled(undefined)).toBe(false);
    expect(ssoEnabled("")).toBe(false);
    expect(ssoEnabled("   ")).toBe(false);
  });

  it("is off for anything that does not plainly say on", () => {
    for (const value of ["false", "0", "off", "no", "enabled", "ucsf.edu", "truthy"]) {
      expect(ssoEnabled(value)).toBe(false);
    }
  });

  it("is on for the usual ways of saying so", () => {
    for (const value of ["true", "TRUE", " true ", "1", "on", "yes"]) {
      expect(ssoEnabled(value)).toBe(true);
    }
  });
});

describe("the sign-in page", () => {
  const login = readFileSync(join(process.cwd(), "src/app/login/page.tsx"), "utf8");

  it("greys the MyAccess button out while single sign-on is off", () => {
    expect(login).toContain("const SSO_ENABLED = ssoEnabled()");
    expect(login).toContain("disabled={!SSO_ENABLED || busy !== null}");
  });

  it("never starts single sign-on while it is off, even if the button is pressed some other way", () => {
    const start = login.indexOf("async function signInWithSso()");
    const guard = login.indexOf("if (!SSO_ENABLED) return;", start);
    const call = login.indexOf("signInWithSSO(", start);
    expect(start).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(start);
    expect(guard).toBeLessThan(call);
  });
});
