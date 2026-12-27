import { describe, expect, it } from "vitest";
import { keyedHash, MESSAGES, type PublicRequest } from "@/lib/beta/public-request";
import { handleSignInLinkRequest, LINK_ANSWER_MS, LINK_LIMITS, mayHaveLink, type LinkAccess, type SignInLinkDeps } from "@/lib/beta/sign-in-link";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const later = "2027-01-20T00:00:00Z";
const earlier = "2026-12-01T00:00:00Z";

function world(rows: LinkAccess[], opts: { failSend?: boolean; failRead?: boolean; throwSend?: boolean; hold?: Promise<void> } = {}) {
  const waits: number[] = [];
  const sent: string[] = [];
  const log: Array<[string, string]> = [];
  const hits = new Map<string, number>();
  const deps: SignInLinkDeps = {
    hash: (value) => keyedHash(value, "test-secret"),
    now: () => NOW,
    rateLimit: async (bucket, key, max) => {
      const k = `${bucket}:${key}`;
      const n = hits.get(k) ?? 0;
      if (n >= max) return false;
      hits.set(k, n + 1);
      return true;
    },
    findAccess: async (normalized) => (opts.failRead ? "error" : (rows.find((r) => r.email.toLowerCase() === normalized) ?? null)),
    wait: async (ms) => {
      waits.push(ms);
      await opts.hold;
    },
    sendLink: async (access) => {
      if (opts.throwSend) throw new Error("the sign-in service is down");
      if (opts.failSend) return false;
      sent.push(access.email);
      return true;
    },
    record: async (id, action) => void log.push([id, action]),
  };
  return { sent, log, waits, deps };
}

const request = (email: unknown, over: Partial<PublicRequest> = {}): PublicRequest => ({ origin: "https://prospera.ucsf.edu", host: "prospera.ucsf.edu", contentType: "application/json", body: JSON.stringify({ email }), ip: "203.0.113.7", ...over });
const row = (email: string, status: string, inviteExpiresAt: string | null = later): LinkAccess => ({ id: `id-${email}`, email, status, inviteExpiresAt });
const OK = { status: 200, body: { ok: true } };

describe("emailing a sign-in link", () => {
  it("sends one to an invited address, an approved one and one already in use", async () => {
    const w = world([row("ada@ucsf.edu", "invited"), row("grace@ucsf.edu", "approved"), row("linus@ucsf.edu", "accepted", null)]);
    for (const email of ["Ada@UCSF.edu", "grace@ucsf.edu", "linus@ucsf.edu"]) expect(await handleSignInLinkRequest(request(email), w.deps)).toEqual(OK);
    expect(w.sent).toEqual(["ada@ucsf.edu", "grace@ucsf.edu", "linus@ucsf.edu"]);
    expect(w.log.map(([, action]) => action)).toEqual(["sign_in_link_sent", "sign_in_link_sent", "sign_in_link_sent"]);
  });

  it("sends nothing to an address that was not approved, and gives the very same answer", async () => {
    const w = world([row("waiting@ucsf.edu", "pending"), row("no@ucsf.edu", "rejected"), row("gone@ucsf.edu", "revoked"), row("late@ucsf.edu", "invited", earlier)]);
    for (const email of ["waiting@ucsf.edu", "no@ucsf.edu", "gone@ucsf.edu", "late@ucsf.edu", "stranger@example.org"]) {
      expect(await handleSignInLinkRequest(request(email), w.deps), email).toEqual(OK);
    }
    expect(w.sent).toEqual([]);
    expect(w.log).toEqual([]);
  });

  it("gives the same answer when the mail or the lookup fails, so a failure says nothing about the address", async () => {
    const failing = world([row("ada@ucsf.edu", "invited")], { failSend: true });
    expect(await handleSignInLinkRequest(request("ada@ucsf.edu"), failing.deps)).toEqual(OK);
    expect(failing.log).toEqual([["id-ada@ucsf.edu", "sign_in_link_failed"]]);
    expect(await handleSignInLinkRequest(request("ada@ucsf.edu"), world([], { failRead: true }).deps)).toEqual(OK);
  });

  it("sends an address at most a few an hour, whoever asks, without saying it has stopped", async () => {
    const w = world([row("ada@ucsf.edu", "invited")]);
    for (let n = 0; n < LINK_LIMITS.perAddress.max + 2; n++) expect(await handleSignInLinkRequest(request("ada@ucsf.edu", { ip: `198.51.100.${n}` }), w.deps)).toEqual(OK);
    expect(w.sent.length).toBe(LINK_LIMITS.perAddress.max);
  });

  it("stops one caller after the limit", async () => {
    const w = world([]);
    for (let n = 0; n < LINK_LIMITS.perCaller.max; n++) expect((await handleSignInLinkRequest(request(`p${n}@example.org`), w.deps)).status).toBe(200);
    expect(await handleSignInLinkRequest(request("again@example.org"), w.deps)).toEqual({ status: 429, body: { ok: false, error: MESSAGES.busy } });
  });

  it("refuses an invalid address and a post from another site", async () => {
    const w = world([row("ada@ucsf.edu", "invited")]);
    expect(await handleSignInLinkRequest(request("ada"), w.deps)).toEqual({ status: 400, body: { ok: false, error: MESSAGES.invalid } });
    expect((await handleSignInLinkRequest(request("ada@ucsf.edu", { origin: "https://evil.example" }), w.deps)).status).toBe(403);
    expect(w.sent).toEqual([]);
  });
});

describe("how long the answer takes", () => {
  it("is held for the same minimum whether or not anything was sent, so the wait says nothing about the address", async () => {
    const known = world([row("ada@ucsf.edu", "invited")]);
    const unknown = world([]);
    await handleSignInLinkRequest(request("ada@ucsf.edu"), known.deps);
    await handleSignInLinkRequest(request("stranger@example.org"), unknown.deps);
    expect(known.waits).toEqual([LINK_ANSWER_MS]);
    expect(unknown.waits).toEqual([LINK_ANSWER_MS]);
    expect(LINK_ANSWER_MS).toBeGreaterThanOrEqual(2000);
  });

  it("does not answer before that minimum has passed, even with nothing to send", async () => {
    let release = () => {};
    const hold = new Promise<void>((resolve) => (release = resolve));
    const w = world([], { hold });
    let answered = false;
    const answer = handleSignInLinkRequest(request("stranger@example.org"), w.deps).then((a) => ((answered = true), a));
    await new Promise((r) => setTimeout(r, 20));
    expect(answered).toBe(false);
    release();
    expect(await answer).toEqual(OK);
  });

  it("an invalid address, which says nothing about anyone, is answered at once", async () => {
    const w = world([]);
    await handleSignInLinkRequest(request("nonsense"), w.deps);
    expect(w.waits).toEqual([]);
  });

  it("a sign-in service that throws is a failed send, with the same answer", async () => {
    const w = world([row("ada@ucsf.edu", "invited")], { throwSend: true });
    expect(await handleSignInLinkRequest(request("ada@ucsf.edu"), w.deps)).toEqual(OK);
    expect(w.log).toEqual([["id-ada@ucsf.edu", "sign_in_link_failed"]]);
  });
});

describe("who may be sent a link", () => {
  it("an approval that has run out may not, until it is sent again", () => {
    expect(mayHaveLink(row("a@b.org", "invited", earlier), NOW)).toBe(false);
    expect(mayHaveLink(row("a@b.org", "invited", later), NOW)).toBe(true);
    expect(mayHaveLink(row("a@b.org", "approved", null), NOW)).toBe(true);
    expect(mayHaveLink(row("a@b.org", "accepted", earlier), NOW)).toBe(true);
    expect(mayHaveLink(row("a@b.org", "pending", later), NOW)).toBe(false);
  });
});
