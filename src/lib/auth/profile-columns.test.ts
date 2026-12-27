import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migration = readFileSync(join(root, "supabase/migrations/20270107100000_profiles_own_columns.sql"), "utf8");
/** The SQL without its comments, so a column named in the explanation is not mistaken for one in the list. */
const code = migration.replace(/--.*$/gm, "");

/** Every source file under `dir`, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("what an account may change on its own profile", () => {
  const list = code.match(/own_columns CONSTANT TEXT\[\] := ARRAY\[([^\]]+)\]/)?.[1] ?? "";
  const own = Array.from(list.matchAll(/'([a-z_]+)'/g), (m) => m[1]);

  it("is a short list of a person's own details and preferences", () => {
    expect(own).toEqual(["full_name", "title", "department", "digest_time", "digest_weekdays_only", "review_exploratory", "last_home_visit_at"]);
  });

  it("leaves out everything the server reads to decide what the account may do", () => {
    for (const column of ["role", "institution_roles", "current_team_id", "email", "id"]) {
      expect(own).not.toContain(column);
    }
  });

  it("replaces the table-wide grant instead of adding to it", () => {
    expect(code).toContain("REVOKE UPDATE ON public.profiles FROM PUBLIC, anon, authenticated;");
    expect(code).not.toMatch(/GRANT\s+(ALL|UPDATE)\s+ON\s+public\.profiles/i);
  });

  it("starts every new account at the ordinary role, whatever it says about itself", () => {
    const fn = code.slice(code.indexOf("CREATE OR REPLACE FUNCTION public.handle_new_user()"));
    expect(fn).toContain("INSERT INTO public.profiles (id, email, full_name, role)");
    expect(fn).toContain("'staff'");
    expect(fn).not.toContain("raw_user_meta_data->>'role'");
    // What the function did before is kept.
    expect(fn).toContain("raw_user_meta_data->>'full_name'");
    expect(fn).toContain("PERFORM public.default_notification_preferences(NEW.id);");
  });
});

describe("the app's own profile writes", () => {
  /**
   * The column grant is why this matters: a write made with the signed-in
   * person's own client is refused by the database unless every column in it
   * is on the list. Every write today goes through the server's client, which
   * the grant does not touch. A new write through any other client has to be
   * checked against the list (and this test told about it).
   */
  it("all go through the server's client", () => {
    const writes = sources(join(root, "src")).flatMap((path) =>
      Array.from(readFileSync(path, "utf8").matchAll(/([\w.]+)\s*\.from\("profiles"\)\s*\.(update|insert|upsert|delete)\(/g), (m) => ({
        file: path.slice(root.length + 1),
        client: m[1],
      })),
    );
    expect(writes.length).toBeGreaterThan(5);
    expect(writes.filter((w) => !["admin", "guard.admin", "db"].includes(w.client))).toEqual([]);
  });
});
