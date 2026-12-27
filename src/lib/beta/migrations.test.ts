/**
 * The database's half of the private beta, read as text. What it does when
 * run is tested against a real Postgres in `supabase/tests/beta_access.test.sql`;
 * this keeps the parts that are easy to lose in a later edit.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
const BETA = "20270106100000_beta_access.sql";
const read = (name: string) => readFileSync(join(DIR, name), "utf8");
const sql = read(BETA);
/** The migration without its comments, so a rule about the code is not met by a sentence about it. */
const code = sql.replace(/--.*$/gm, "");

describe("the private beta migration", () => {
  it("keeps its tables closed: row security on, nothing granted to a browser", () => {
    for (const table of ["beta_settings", "beta_access", "beta_access_events", "beta_rate_limits"]) expect(code, table).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    expect(code).toMatch(/REVOKE ALL ON public\.beta_settings, public\.beta_access, public\.beta_access_events, public\.beta_rate_limits FROM PUBLIC, anon, authenticated/);
    // No policy on them at all: a table with row security and no policy answers nobody but the service role.
    expect(code).not.toMatch(/CREATE POLICY[^;]*ON public\.beta_(settings|access|access_events|rate_limits)\b/);
  });

  it("stores each address once, whatever its capitals", () => {
    expect(code).toMatch(/CONSTRAINT beta_access_normalized_email_key UNIQUE \(normalized_email\)/);
    expect(code).toContain("normalized_email = lower(btrim(normalized_email))");
    expect(code).toMatch(/ON CONFLICT \(normalized_email\)/);
  });

  it("lets a browser call only the two questions about itself", () => {
    expect(code).toContain("GRANT EXECUTE ON FUNCTION public.has_beta_access() TO authenticated, service_role");
    expect(code).toContain("GRANT EXECUTE ON FUNCTION public.beta_access_check() TO authenticated, service_role");
    for (const fn of ["beta_waitlist_join(TEXT)", "beta_rate_limit_hit(TEXT, TEXT, INTEGER, INTEGER)", "beta_gate_apply()", "beta_gate_remove()"]) {
      expect(code, fn).toContain(`REVOKE EXECUTE ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated`);
    }
  });

  it("pins the search path of every function that runs with its owner's rights", () => {
    const definers = code.match(/SECURITY DEFINER\s+SET search_path = public/g) ?? [];
    expect(definers.length).toBe((code.match(/SECURITY DEFINER/g) ?? []).length);
    expect(definers.length).toBeGreaterThanOrEqual(4);
  });

  it("decides access from the account the session belongs to, never from anything sent with the request", () => {
    expect(code).toContain("auth.uid()");
    expect(code).toContain("email_confirmed_at");
    // Neither question takes an argument a caller could set.
    expect(code).toMatch(/FUNCTION public\.has_beta_access\(\)/);
    expect(code).toMatch(/FUNCTION public\.beta_access_check\(\)/);
  });

  it("lets nobody in who signs up after it runs: new accounts are never approved by it", () => {
    // The only rows it writes as 'accepted' are for accounts that exist now and belong to a team.
    const accepted = code.match(/'accepted'[^;]*FROM auth\.users[^;]*;/g) ?? [];
    expect(accepted.length).toBe(1);
    expect(accepted[0]).toContain("team_memberships");
    expect(code).not.toMatch(/CREATE TRIGGER[^;]*ON auth\.users/i);
  });

  it("changes nothing for anyone when it is applied: the database gate starts off", () => {
    expect(code).toMatch(/invite_only BOOLEAN NOT NULL DEFAULT false/);
    expect(code).toContain("INSERT INTO public.beta_settings (id, invite_only) VALUES (true, false)");
    // A missing settings row still counts as on: the gate fails closed.
    expect(code).toContain("COALESCE((SELECT s.invite_only FROM public.beta_settings s LIMIT 1), true)");
  });

  it("puts the gate on every table, and can take it off again", () => {
    expect(code).toContain("AS RESTRICTIVE");
    expect(code).toMatch(/SELECT public\.beta_gate_apply\(\);/);
    expect(code).toContain("FUNCTION public.beta_gate_remove()");
  });
});

describe("migrations written after it", () => {
  it("cover any table they add: a new table is outside the gate until beta_gate_apply() runs again", () => {
    const later = readdirSync(DIR).filter((name) => name.endsWith(".sql") && name > BETA);
    for (const name of later) {
      const text = read(name).replace(/--.*$/gm, "");
      if (/CREATE TABLE/i.test(text)) expect(text, `${name} creates a table; end it with SELECT public.beta_gate_apply();`).toMatch(/beta_gate_apply\(\)/);
    }
  });
});
