import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createOneTimeSignIn } from "@/lib/auth/one-time-sign-in";

type Account = { id: string; email: string; email_confirmed_at: string | null; user_metadata: Record<string, unknown>; password: string };

/** The sign-in service's admin calls, as a few objects. */
function service(accounts: Account[], opts: { resetFails?: boolean } = {}) {
  const calls: string[] = [];
  let n = 0;
  const db = {
    auth: {
      admin: {
        generateLink: async ({ type, email, options }: { type: string; email: string; options?: { data?: Record<string, unknown> } }) => {
          calls.push(`${type}:${email}`);
          let account = accounts.find((a) => a.email === email);
          if (type === "invite") {
            if (account) return { data: { user: null, properties: null }, error: { message: "A user with this email address has already been registered" } };
            account = { id: `new-${email}`, email, email_confirmed_at: null, user_metadata: { ...(options?.data ?? {}) }, password: "" };
            accounts.push(account);
          }
          if (!account) return { data: { user: null, properties: null }, error: { message: "User not found" } };
          return { data: { user: { ...account }, properties: { hashed_token: `token-${++n}` } }, error: null };
        },
        updateUserById: async (id: string, patch: { password: string; user_metadata: Record<string, unknown> }) => {
          calls.push(`update:${id}`);
          if (opts.resetFails) return { data: null, error: { message: "nope" } };
          const account = accounts.find((a) => a.id === id)!;
          account.password = patch.password;
          account.user_metadata = patch.user_metadata;
          return { data: { user: account }, error: null };
        },
      },
    },
  } as unknown as SupabaseClient;
  return { db, calls, accounts };
}

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://prospera.ucsf.edu"));

describe("a one-time sign-in link", () => {
  it("for a new address, makes the account and marks it as needing a password", async () => {
    const s = service([]);
    const link = await createOneTimeSignIn(s.db, "new@ucsf.edu", "/review");
    expect(link).toMatchObject({ ok: true });
    expect(link.ok && link.url).toContain("token-1");
    expect(link.ok && link.url).toContain("/auth/confirm");
    expect(s.accounts[0].user_metadata).toEqual({ password_pending: true });
    expect(s.calls).toEqual(["invite:new@ucsf.edu"]);
  });

  it("for an account that confirmed its address, is a plain sign-in link: the password is the person's own", async () => {
    const s = service([{ id: "u1", email: "ada@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z", user_metadata: { name: "Ada" }, password: "her own" }]);
    expect(await createOneTimeSignIn(s.db, "ada@ucsf.edu", "/review")).toMatchObject({ ok: true });
    expect(s.accounts[0]).toMatchObject({ password: "her own", user_metadata: { name: "Ada" } });
    expect(s.calls).toEqual(["invite:ada@ucsf.edu", "magiclink:ada@ucsf.edu"]);
  });

  it("for an account that never confirmed its address, throws away the password someone gave it first", async () => {
    // Anyone can start a sign-up for someone else's address and choose its password.
    const s = service([{ id: "u2", email: "victim@ucsf.edu", email_confirmed_at: null, user_metadata: { name: "x" }, password: "chosen by a stranger" }]);
    const link = await createOneTimeSignIn(s.db, "victim@ucsf.edu", "/invite/abc");
    expect(link).toMatchObject({ ok: true });
    expect(s.accounts[0].password).not.toBe("chosen by a stranger");
    expect(s.accounts[0].password.length).toBeGreaterThanOrEqual(40);
    expect(s.accounts[0].user_metadata).toEqual({ name: "x", password_pending: true });
    // The link is made again after the change, and that later one is the one handed out.
    expect(s.calls).toEqual(["invite:victim@ucsf.edu", "magiclink:victim@ucsf.edu", "update:u2", "magiclink:victim@ucsf.edu"]);
    expect(link.ok && link.url).toContain("token-2");
  });

  it("hands out no link at all if that password could not be replaced", async () => {
    const s = service([{ id: "u2", email: "victim@ucsf.edu", email_confirmed_at: null, user_metadata: {}, password: "chosen by a stranger" }], { resetFails: true });
    expect(await createOneTimeSignIn(s.db, "victim@ucsf.edu", "/review")).toEqual({ ok: false, error: "Could not create a sign-in link." });
  });
});

describe("where it is used", () => {
  it("team invitations and the private beta both make their links here, so neither can skip the check", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    for (const path of ["src/app/actions/team-actions.ts", "src/lib/beta/sign-in-link-server.ts"]) {
      const source = read(path);
      expect(source, path).toContain("createOneTimeSignIn(");
      expect(source, path).not.toMatch(/generateLink\(\{ type: "magiclink"/);
    }
  });
});
