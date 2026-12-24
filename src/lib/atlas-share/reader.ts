/**
 * Reads Atlas's read-only share. Server only: never import this from a
 * client component, and never call it while a page is being drawn.
 *
 * Atlas's heavier views take 1.5 to 4 seconds each, so pages read Prospera's
 * own copy (the `atlas_*` tables) and only the daily sync and its script
 * come here.
 *
 * The connection is a direct Postgres one through Supabase's session pooler,
 * which `@supabase/supabase-js` cannot make, so this uses the `pg` driver.
 * One setting holds the whole address, password included:
 * `ATLAS_SHARE_DATABASE_URL`. It is read here and nowhere else, is never
 * logged, and is scrubbed from any error before the error leaves this file.
 *
 * Limits Atlas sets on the login, and how this stays inside them:
 *   - at most 5 connections at once: one read opens exactly one connection
 *     and always closes it;
 *   - 60 seconds per query: each view is its own query, read one after
 *     another, and the driver gives up at the same 60 seconds;
 *   - read-only: nothing here writes, and the transaction says so too.
 *
 * How it reads, following the contract's "How to read it":
 *   1. the version row first. A major version other than 1 stops everything
 *      before any other view is touched;
 *   2. then every view inside one read-only, repeatable-read transaction, so
 *      they all describe the same results and the same page data;
 *   3. each view is asked for by the contract's column names only, so a
 *      column a later minor version adds is never fetched.
 */
import pg from "pg";
import {
  ATLAS_VIEW_NAMES,
  AtlasShareError,
  assertConsistent,
  assertSupportedContract,
  atlasColumns,
  parseVersionRow,
  parseViewRows,
  type AtlasRows,
  type AtlasSnapshot,
  type AtlasVersion,
  type AtlasViewName,
} from "@/lib/atlas-share/contract";

export const ATLAS_SHARE_URL_ENV = "ATLAS_SHARE_DATABASE_URL";
/** Optional. Supabase's certificate authority (the text of the .crt file from the Atlas project's database settings). With it, the connection also checks it is talking to Supabase. */
export const ATLAS_SHARE_CA_ENV = "ATLAS_SHARE_CA_CERT";

const SCHEMA = "atlas_share";
/** Atlas ends a query at 60 seconds. The driver gives up then too, so a stalled read cannot hold a connection. */
const QUERY_TIMEOUT_MS = 60_000;
const CONNECT_TIMEOUT_MS = 15_000;
/** Postgres's type number for `date`. Left as the text Postgres prints, so no time zone can move the day. */
const PG_DATE = 1082;

/** The little of a database client this file uses. A test passes its own. */
export type AtlasQueryClient = {
  query(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
};

type Env = Record<string, string | undefined>;

export function atlasShareConfigured(env: Env = process.env): boolean {
  return Boolean(env[ATLAS_SHARE_URL_ENV]?.trim());
}

// ---------------------------------------------------------------------------
// The address, and keeping it out of every message
// ---------------------------------------------------------------------------

type Address = { host: string; port: number; user: string; password: string; database: string };

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * Pure. The parts of the connection address. Throws a message that says what
 * is wrong without repeating any of the address: the setting holds a
 * password.
 */
export function parseShareUrl(raw: string | undefined): Address {
  const value = raw?.trim();
  if (!value) throw new AtlasShareError("config", `${ATLAS_SHARE_URL_ENV} is not set, so Prospera cannot reach Atlas.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AtlasShareError("config", `${ATLAS_SHARE_URL_ENV} is not a usable address. It should look like postgresql://USER:PASSWORD@HOST:5432/postgres, and a password with symbols in it must be percent-encoded.`);
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new AtlasShareError("config", `${ATLAS_SHARE_URL_ENV} must start with postgresql://.`);
  }
  const user = decode(url.username);
  const password = decode(url.password);
  if (!url.hostname || !user || !password) {
    throw new AtlasShareError("config", `${ATLAS_SHARE_URL_ENV} is missing its host, user or password.`);
  }
  // The only login Atlas made for Prospera. Any other one (Prospera's own database, an owner login) is a mistake worth stopping on.
  if (user !== "prospera_reader" && !user.startsWith("prospera_reader.")) {
    throw new AtlasShareError("config", `${ATLAS_SHARE_URL_ENV} must use Atlas's read-only login, prospera_reader. It names a different user, so nothing was read.`);
  }
  return { host: url.hostname, port: url.port ? Number(url.port) : 5432, user, password, database: decode(url.pathname.replace(/^\//, "")) || "postgres" };
}

/** Pure. A message with every secret taken out, however it is spelled. */
export function redact(message: string, secrets: ReadonlyArray<string | null | undefined>): string {
  let out = message;
  for (const secret of secrets) {
    if (!secret || secret.length < 4) continue;
    for (const form of new Set([secret, encodeURIComponent(secret)])) out = out.split(form).join("[hidden]");
  }
  // Whatever else it is, an address with a password in it is not printed.
  return out.replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, "[connection address hidden]");
}

/** What an error says. A refused connection can arrive as a bundle of errors with no message of its own. */
function messageOf(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.message) return e.message;
  const inner = e instanceof AggregateError ? e.errors.map(messageOf).find(Boolean) : null;
  return inner || (e as { code?: string }).code || e.name;
}

function secretsOf(env: Env): string[] {
  const raw = env[ATLAS_SHARE_URL_ENV]?.trim();
  if (!raw) return [];
  try {
    const url = new URL(raw);
    return [raw, url.password, decode(url.password)].filter(Boolean);
  } catch {
    return [raw];
  }
}

/** Any failure as one of ours, with the address scrubbed. */
function asShareError(e: unknown, what: string, secrets: string[]): AtlasShareError {
  if (e instanceof AtlasShareError) return new AtlasShareError(e.kind, redact(e.message, secrets));
  return new AtlasShareError("unreachable", redact(`${what}: ${messageOf(e)}`, secrets));
}

// ---------------------------------------------------------------------------
// The connection
// ---------------------------------------------------------------------------

/**
 * Opens one connection to the share. The caller must `end()` it;
 * `withAtlasShare` does that for you.
 *
 * The connection is always encrypted. Supabase signs its pooler's
 * certificate with its own authority, which Node does not know, so the
 * certificate is checked only when that authority's certificate is supplied
 * in `ATLAS_SHARE_CA_CERT`.
 */
export async function connectAtlasShare(env: Env = process.env): Promise<AtlasQueryClient> {
  const secrets = secretsOf(env);
  const address = parseShareUrl(env[ATLAS_SHARE_URL_ENV]);
  const ca = env[ATLAS_SHARE_CA_ENV]?.trim();
  const client = new pg.Client({
    ...address,
    ssl: ca ? { ca: ca.replace(/\\n/g, "\n"), rejectUnauthorized: true } : { rejectUnauthorized: false },
    application_name: "prospera-atlas-share",
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    types: { getTypeParser: ((oid: number, format?: string) => (oid === PG_DATE ? (value: string) => value : pg.types.getTypeParser(oid, format as "text"))) as typeof pg.types.getTypeParser },
  });
  // A dropped connection raises an event; without a listener Node would stop the whole process.
  client.on("error", () => undefined);
  try {
    await client.connect();
  } catch (e) {
    await client.end().catch(() => undefined);
    throw asShareError(e, "Atlas could not be reached", [...secrets, address.password]);
  }
  return {
    query: async (sql) => {
      try {
        const res = await client.query(sql);
        return { rows: res.rows as Record<string, unknown>[] };
      } catch (e) {
        throw asShareError(e, "Atlas did not answer a query", [...secrets, address.password]);
      }
    },
    end: () => client.end().catch(() => undefined),
  };
}

/**
 * Runs `fn` with one open connection and closes it whatever happens. Every
 * failure comes out as an `AtlasShareError` with the address scrubbed.
 */
export async function withAtlasShare<T>(fn: (client: AtlasQueryClient) => Promise<T>, opts: { connect?: () => Promise<AtlasQueryClient>; env?: Env } = {}): Promise<T> {
  const env = opts.env ?? process.env;
  const secrets = secretsOf(env);
  let client: AtlasQueryClient;
  try {
    client = await (opts.connect ? opts.connect() : connectAtlasShare(env));
  } catch (e) {
    throw asShareError(e, "Atlas could not be reached", secrets);
  }
  try {
    return await fn(client);
  } catch (e) {
    throw asShareError(e, "Reading Atlas failed", secrets);
  } finally {
    await client.end().catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** Pure. The query for one view: the contract's columns by name, and nothing else. */
export function selectFor(view: AtlasViewName | "version"): string {
  return `select ${atlasColumns(view).map(quoted).join(", ")} from ${SCHEMA}.${quoted(view)}`;
}

async function query(client: AtlasQueryClient, sql: string, what: string): Promise<Record<string, unknown>[]> {
  try {
    return (await client.query(sql)).rows;
  } catch (e) {
    if (e instanceof AtlasShareError) throw e;
    throw new AtlasShareError("unreachable", `${what}: ${messageOf(e)}`);
  }
}

/**
 * The version row. The contract version is asked for on its own first, so a
 * share that has moved to a new major version is refused with a clear
 * message even if the other columns of the row have changed.
 */
export async function readAtlasVersion(client: AtlasQueryClient): Promise<AtlasVersion> {
  const first = await query(client, `select ${quoted("contract_version")} from ${SCHEMA}.${quoted("version")}`, "Atlas's version could not be read");
  if (first.length !== 1) {
    throw new AtlasShareError("data", `Atlas's version view holds ${first.length} rows; the contract says exactly one. Nothing was read.`);
  }
  assertSupportedContract(first[0]!.contract_version);
  const rows = await query(client, selectFor("version"), "Atlas's version could not be read");
  if (rows.length !== 1) {
    throw new AtlasShareError("data", `Atlas's version view holds ${rows.length} rows; the contract says exactly one. Nothing was read.`);
  }
  const version = parseVersionRow(rows[0]);
  assertSupportedContract(version.contract_version);
  return version;
}

/**
 * Everything the share shows, read inside one read-only, repeatable-read
 * transaction: the version row again (this is the one the snapshot is named
 * by), then the fifteen views, one query each, one after another on the one
 * connection. Nothing is returned unless every view matched the contract and
 * the whole agrees with itself.
 */
export async function readAtlasSnapshot(client: AtlasQueryClient): Promise<AtlasSnapshot> {
  await query(client, "begin isolation level repeatable read read only", "Atlas would not start a read");
  try {
    const version = await readAtlasVersion(client);
    const rows = {} as AtlasRows;
    for (const view of ATLAS_VIEW_NAMES) {
      const raw = await query(client, selectFor(view), `Atlas's view "${view}" could not be read`);
      (rows as Record<AtlasViewName, unknown>)[view] = parseViewRows(view, raw);
    }
    await query(client, "commit", "Atlas's read could not be finished");
    const snapshot: AtlasSnapshot = { version, rows };
    assertConsistent(snapshot);
    return snapshot;
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}
