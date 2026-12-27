import { describe, expect, it } from "vitest";
import { BODY_MAX, keyedHash, MESSAGES, sameOrigin, type PublicRequest } from "@/lib/beta/public-request";
import { handleWaitlistRequest, WAITLIST_LIMITS, type WaitlistDeps } from "@/lib/beta/waitlist-request";

/** A stand-in for the database: one row per normalized address, and a counter per key. */
function world(opts: { failJoin?: boolean; failLimit?: boolean } = {}) {
  const rows = new Map<string, { email: string; asked: number }>();
  const hits = new Map<string, number>();
  const deps: WaitlistDeps = {
    hash: (value) => keyedHash(value, "test-secret"),
    rateLimit: async (bucket, key, max) => {
      if (opts.failLimit) return null;
      const k = `${bucket}:${key}`;
      const n = hits.get(k) ?? 0;
      if (n >= max) return false;
      hits.set(k, n + 1);
      return true;
    },
    join: async (email) => {
      if (opts.failJoin) return false;
      const key = email.trim().toLowerCase();
      const row = rows.get(key);
      if (row) row.asked += 1;
      else rows.set(key, { email: email.trim(), asked: 1 });
      return true;
    },
  };
  return { rows, hits, deps };
}

const request = (fields: unknown, over: Partial<PublicRequest> = {}): PublicRequest => ({
  origin: "https://prospera.ucsf.edu",
  host: "prospera.ucsf.edu",
  contentType: "application/json",
  body: typeof fields === "string" ? fields : JSON.stringify(fields),
  ip: "203.0.113.7",
  ...over,
});

const OK = { status: 200, body: { ok: true } };

describe("joining the waitlist", () => {
  it("stores a new address and says so", async () => {
    const w = world();
    expect(await handleWaitlistRequest(request({ email: "Ada@UCSF.edu" }), w.deps)).toEqual(OK);
    expect(Array.from(w.rows)).toEqual([["ada@ucsf.edu", { email: "Ada@UCSF.edu", asked: 1 }]]);
  });

  it("gives the same answer for an address already on file, and makes no second row, however it is typed", async () => {
    const w = world();
    const first = await handleWaitlistRequest(request({ email: "ada@ucsf.edu" }), w.deps);
    const again = await handleWaitlistRequest(request({ email: "  ADA@ucsf.EDU " }), w.deps);
    expect(again).toEqual(first);
    expect(again).toEqual(OK);
    expect(w.rows.size).toBe(1);
    expect(w.rows.get("ada@ucsf.edu")?.asked).toBe(2);
  });

  it("two requests for one address at the same moment still make one row", async () => {
    const w = world();
    const answers = await Promise.all([handleWaitlistRequest(request({ email: "ada@ucsf.edu" }), w.deps), handleWaitlistRequest(request({ email: "ADA@ucsf.edu" }), w.deps)]);
    expect(answers).toEqual([OK, OK]);
    expect(w.rows.size).toBe(1);
  });

  it("refuses an empty or invalid address with a sentence to show, and stores nothing", async () => {
    const w = world();
    for (const email of ["", "   ", "ada", "ada@ucsf", "a@b.org, c@d.org", null, 7]) {
      expect(await handleWaitlistRequest(request({ email }), w.deps), JSON.stringify(email)).toEqual({ status: 400, body: { ok: false, error: MESSAGES.invalid } });
    }
    expect(await handleWaitlistRequest(request({}), w.deps)).toEqual({ status: 400, body: { ok: false, error: MESSAGES.invalid } });
    expect(await handleWaitlistRequest(request("not json"), w.deps)).toEqual({ status: 400, body: { ok: false, error: MESSAGES.invalid } });
    expect(await handleWaitlistRequest(request("[1]"), w.deps)).toEqual({ status: 400, body: { ok: false, error: MESSAGES.invalid } });
    expect(w.rows.size).toBe(0);
    // An invalid address is not counted against the caller either.
    expect(w.hits.size).toBe(0);
  });

  it("stops a caller after the limit, and leaves other callers alone", async () => {
    const w = world();
    for (let n = 0; n < WAITLIST_LIMITS.perCaller.max; n++) expect((await handleWaitlistRequest(request({ email: `p${n}@example.org` }), w.deps)).status).toBe(200);
    expect(await handleWaitlistRequest(request({ email: "one-more@example.org" }), w.deps)).toEqual({ status: 429, body: { ok: false, error: MESSAGES.busy } });
    expect(w.rows.has("one-more@example.org")).toBe(false);
    expect((await handleWaitlistRequest(request({ email: "elsewhere@example.org" }, { ip: "198.51.100.9" }), w.deps)).status).toBe(200);
  });

  it("counts callers by a keyed hash, never by the address itself", async () => {
    const w = world();
    await handleWaitlistRequest(request({ email: "ada@ucsf.edu" }), w.deps);
    const keys = Array.from(w.hits.keys()).join(" ");
    expect(keys).not.toContain("203.0.113.7");
    expect(keyedHash("203.0.113.7", "a")).not.toBe(keyedHash("203.0.113.7", "b"));
  });

  it("says something went wrong when the database fails, and nothing more", async () => {
    expect(await handleWaitlistRequest(request({ email: "ada@ucsf.edu" }), world({ failJoin: true }).deps)).toEqual({ status: 500, body: { ok: false, error: MESSAGES.failed } });
    expect(await handleWaitlistRequest(request({ email: "ada@ucsf.edu" }), world({ failLimit: true }).deps)).toEqual({ status: 500, body: { ok: false, error: MESSAGES.failed } });
  });

  it("gives a program that fills in the hidden field the ordinary answer and stores nothing", async () => {
    const w = world();
    expect(await handleWaitlistRequest(request({ email: "bot@example.org", company: "Acme" }), w.deps)).toEqual(OK);
    expect(w.rows.size).toBe(0);
  });

  it("refuses a post from another site, one with no origin, one that is not JSON, and one that is too long", async () => {
    const w = world();
    const fields = { email: "ada@ucsf.edu" };
    expect((await handleWaitlistRequest(request(fields, { origin: "https://evil.example" }), w.deps)).status).toBe(403);
    expect((await handleWaitlistRequest(request(fields, { origin: null }), w.deps)).status).toBe(403);
    expect((await handleWaitlistRequest(request(fields, { origin: "null" }), w.deps)).status).toBe(403);
    expect((await handleWaitlistRequest(request(fields, { contentType: "application/x-www-form-urlencoded" }), w.deps)).status).toBe(415);
    expect((await handleWaitlistRequest(request(fields, { body: null }), w.deps)).status).toBe(413);
    expect(w.rows.size).toBe(0);
    expect(BODY_MAX).toBeLessThanOrEqual(4096);
  });
});

describe("whether a request came from this site", () => {
  it("compares the origin's host with the host the request was made to", () => {
    expect(sameOrigin("https://prospera.ucsf.edu", "prospera.ucsf.edu")).toBe(true);
    expect(sameOrigin("http://localhost:3000", "localhost:3000")).toBe(true);
    expect(sameOrigin("https://prospera.ucsf.edu.evil.example", "prospera.ucsf.edu")).toBe(false);
    expect(sameOrigin("http://localhost:3001", "localhost:3000")).toBe(false);
    expect(sameOrigin("not a url", "prospera.ucsf.edu")).toBe(false);
    expect(sameOrigin(null, "prospera.ucsf.edu")).toBe(false);
    expect(sameOrigin("https://prospera.ucsf.edu", null)).toBe(false);
  });
});
