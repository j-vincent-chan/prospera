import { describe, expect, it } from "vitest";
import { ANA, fakeClient, rawShare } from "@/lib/atlas-share/__fixtures__/share";
import { ATLAS_VIEW_NAMES, AtlasShareError } from "@/lib/atlas-share/contract";
import { ATLAS_SHARE_URL_ENV, atlasShareConfigured, parseShareUrl, readAtlasSnapshot, readAtlasVersion, redact, selectFor, withAtlasShare } from "@/lib/atlas-share/reader";

// An invented address for the tests. No such host or login exists.
const FAKE_PASSWORD = "n0t-a-real/pass:word";
const FAKE_URL = `postgresql://prospera_reader.testref:${encodeURIComponent(FAKE_PASSWORD)}@pooler.invalid:5432/postgres`;

const caught = async (run: () => Promise<unknown>): Promise<AtlasShareError> => {
  try {
    await run();
  } catch (e) {
    expect(e).toBeInstanceOf(AtlasShareError);
    return e as AtlasShareError;
  }
  throw new Error("expected a failure");
};

describe("the address", () => {
  it("is read from one setting", () => {
    expect(atlasShareConfigured({})).toBe(false);
    expect(atlasShareConfigured({ [ATLAS_SHARE_URL_ENV]: "  " })).toBe(false);
    expect(atlasShareConfigured({ [ATLAS_SHARE_URL_ENV]: FAKE_URL })).toBe(true);
  });

  it("is taken apart, with a percent-encoded password decoded", () => {
    expect(parseShareUrl(FAKE_URL)).toEqual({ host: "pooler.invalid", port: 5432, user: "prospera_reader.testref", password: FAKE_PASSWORD, database: "postgres" });
  });

  it("is refused when it is missing, malformed, or not Atlas's read-only login, without repeating any of it", () => {
    const bad = [undefined, "", "not an address", "https://pooler.invalid/postgres", "postgresql://pooler.invalid:5432/postgres", `postgresql://postgres.testref:${encodeURIComponent(FAKE_PASSWORD)}@pooler.invalid:5432/postgres`];
    for (const value of bad) {
      let message = "";
      try {
        parseShareUrl(value);
      } catch (e) {
        expect(e).toBeInstanceOf(AtlasShareError);
        expect((e as AtlasShareError).kind).toBe("config");
        message = (e as Error).message;
      }
      expect(message).toContain(ATLAS_SHARE_URL_ENV);
      expect(message).not.toContain("n0t-a-real");
      expect(message).not.toContain("pooler.invalid");
    }
    expect(() => parseShareUrl(`postgresql://postgres.testref:x1234@pooler.invalid:5432/postgres`)).toThrow(/prospera_reader/);
  });

  it("is scrubbed from any message, however the password is spelled", () => {
    const secrets = [FAKE_URL, FAKE_PASSWORD];
    expect(redact(`connect failed for ${FAKE_URL}`, secrets)).toBe("connect failed for [hidden]");
    expect(redact(`password "${FAKE_PASSWORD}" rejected`, secrets)).toBe('password "[hidden]" rejected');
    expect(redact(`password ${encodeURIComponent(FAKE_PASSWORD)} rejected`, secrets)).toBe("password [hidden] rejected");
    expect(redact("could not reach postgres://someone:else@other.invalid/db today", [])).toBe("could not reach [connection address hidden] today");
    expect(redact("nothing secret here", secrets)).toBe("nothing secret here");
  });
});

describe("reading", () => {
  it("asks for the contract's columns by name, never for everything", () => {
    expect(selectFor("paper_subjects")).toBe('select "pmid", "subjects" from atlas_share."paper_subjects"');
    for (const view of ATLAS_VIEW_NAMES) expect(selectFor(view)).not.toContain("*");
  });

  it("reads the version, then every view inside one read-only repeatable-read transaction", async () => {
    const client = fakeClient(rawShare());
    const snapshot = await readAtlasSnapshot(client);

    expect(client.statements[0]).toBe("begin isolation level repeatable read read only");
    expect(client.statements[1]).toBe('select "contract_version" from atlas_share."version"');
    expect(client.statements[2]).toBe(selectFor("version"));
    expect(client.statements.slice(3, -1)).toEqual(ATLAS_VIEW_NAMES.map(selectFor));
    expect(client.statements.at(-1)).toBe("commit");

    expect(snapshot.version.contract_version).toBe("1.1");
    expect(snapshot.version.generation).toBe(93);
    expect(snapshot.rows.investigators.map((i) => i.person_id)).toEqual([ANA, "ix:IX-902", "ix:IX-903"]);
    expect(snapshot.rows.papers).toHaveLength(6);
    expect(snapshot.rows.connections[1]!.suggested_subjects).toEqual([{ subject: "Islets", a_papers: 3, b_papers: 4 }]);
  });

  it("refuses another major version before touching any other view", async () => {
    const share = rawShare();
    share.version.contract_version = "2.0";
    const client = fakeClient(share);
    const e = await caught(() => readAtlasSnapshot(client));
    expect(e.kind).toBe("contract");
    expect(e.message).toMatch(/contract version 2\.0/);
    expect(client.statements).toEqual(["begin isolation level repeatable read read only", 'select "contract_version" from atlas_share."version"', "rollback"]);
  });

  it("refuses a major version even when the rest of the version row has changed shape", async () => {
    const share = rawShare();
    share.version = { contract_version: "2.0", fingerprint: "renamed" };
    const e = await caught(() => readAtlasVersion(fakeClient(share)));
    expect(e.kind).toBe("contract");
  });

  it("refuses a view that breaks the contract, and rolls back", async () => {
    const share = rawShare();
    share.views.themes[0] = { ...share.views.themes[0]!, name: null };
    const client = fakeClient(share);
    const e = await caught(() => readAtlasSnapshot(client));
    expect(e.kind).toBe("data");
    expect(e.message).toMatch(/view "themes".*column name/);
    expect(client.statements.at(-1)).toBe("rollback");
    expect(client.statements).not.toContain("commit");
  });

  it("refuses views that do not describe the same results", async () => {
    const share = rawShare();
    share.version.investigator_count = 4;
    const e = await caught(() => readAtlasSnapshot(fakeClient(share)));
    expect(e.kind).toBe("data");
    expect(e.message).toMatch(/counts 4 investigators/);
  });

  it("reports a failed query as Atlas being unreachable, and rolls back", async () => {
    const client = fakeClient(rawShare(), { failOn: (sql) => (sql.includes('"connections"') ? new Error("canceling statement due to statement timeout") : null) });
    const e = await caught(() => readAtlasSnapshot(client));
    expect(e.kind).toBe("unreachable");
    expect(e.message).toMatch(/view "connections" could not be read: canceling statement due to statement timeout/);
    expect(client.statements.at(-1)).toBe("rollback");
  });
});

describe("one connection, always closed", () => {
  const env = { [ATLAS_SHARE_URL_ENV]: FAKE_URL };

  it("closes the connection after a read", async () => {
    const client = fakeClient(rawShare());
    const version = await withAtlasShare((c) => readAtlasVersion(c), { connect: async () => client, env });
    expect(version.results_sha256).toHaveLength(64);
    expect(client.ended).toBe(1);
  });

  it("closes the connection after a failure", async () => {
    const share = rawShare();
    share.version.contract_version = "2.0";
    const client = fakeClient(share);
    await caught(() => withAtlasShare((c) => readAtlasSnapshot(c), { connect: async () => client, env }));
    expect(client.ended).toBe(1);
  });

  it("never lets the address or password out in an error", async () => {
    const connectFailure = await caught(() =>
      withAtlasShare(async () => 1, {
        env,
        connect: async () => {
          throw new Error(`password authentication failed for ${FAKE_URL} (tried "${FAKE_PASSWORD}")`);
        },
      }),
    );
    expect(connectFailure.kind).toBe("unreachable");
    expect(connectFailure.message).toMatch(/^Atlas could not be reached/);
    expect(connectFailure.message).not.toContain("n0t-a-real");
    expect(connectFailure.message).not.toContain("pooler.invalid");

    const client = fakeClient(rawShare(), { failOn: () => new Error(`server at ${FAKE_URL} closed the connection`) });
    const queryFailure = await caught(() => withAtlasShare((c) => readAtlasVersion(c), { connect: async () => client, env }));
    expect(queryFailure.message).not.toContain("n0t-a-real");
    expect(queryFailure.message).not.toContain("pooler.invalid");
    expect(client.ended).toBe(1);
  });

  it("names the cause when the driver's error has no message of its own", async () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });
    const e = await caught(() =>
      withAtlasShare(async () => 1, {
        env,
        connect: async () => {
          throw new AggregateError([refused], "");
        },
      }),
    );
    expect(e.message).toBe("Atlas could not be reached: connect ECONNREFUSED 127.0.0.1:5432");
  });

  it("says plainly when the setting is missing", async () => {
    const e = await caught(() => withAtlasShare(async () => 1, { env: {} }));
    expect(e.kind).toBe("config");
    expect(e.message).toMatch(/ATLAS_SHARE_DATABASE_URL is not set/);
  });
});
