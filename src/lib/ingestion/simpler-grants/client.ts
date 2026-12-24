import type { SimplerSearchBody, SimplerSearchResponse, SimplerOpportunityHit } from "./types";

const DEFAULT_BASE = "https://api.simpler.grants.gov";

/** A reply from Simpler that was not a success, with its HTTP status, so a caller can tell "not found" from "try later". */
export class SimplerHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "SimplerHttpError";
  }
}

export type SimplerClientOptions = {
  /** Extra tries after the first, for a rate limit (429), a server fault (5xx) or a dropped connection. */
  retries?: number;
  /** The wait before the first retry; it doubles each time. */
  baseDelayMs?: number;
  /** Replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
};

const RETRYABLE = (status: number) => status === 429 || status >= 500;
/** The longest a single wait may be, whatever the server asks for. */
const MAX_WAIT_MS = 20_000;
/** No single request waits longer than this; a stalled one is tried again like any dropped connection. */
const REQUEST_TIMEOUT_MS = 30_000;

export class SimplerGrantsClient {
  private readonly retries: number;
  private readonly baseDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = DEFAULT_BASE,
    options: SimplerClientOptions = {}
  ) {
    this.retries = Math.max(0, options.retries ?? 3);
    this.baseDelayMs = Math.max(0, options.baseDelayMs ?? 1000);
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  }

  /**
   * One request, tried again after a rate limit, a server fault or a dropped
   * connection. A reply that will not change on a second try (400, 401, 404)
   * is thrown at once as a {@link SimplerHttpError}.
   */
  private async request(label: string, url: string, init: RequestInit): Promise<string> {
    let last: Error = new Error(`${label} failed`);
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      let wait = this.baseDelayMs * 2 ** attempt;
      try {
        const res = await this.fetchImpl(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        const text = await res.text();
        if (res.ok) return text;
        last = new SimplerHttpError(res.status, `${label} failed: ${res.status} ${text.slice(0, 500)}`);
        if (!RETRYABLE(res.status)) throw last;
        const asked = Number(res.headers.get("retry-after"));
        if (Number.isFinite(asked) && asked > 0) wait = Math.max(wait, asked * 1000);
      } catch (e) {
        if (e instanceof SimplerHttpError && !RETRYABLE(e.status)) throw e;
        last = e instanceof Error ? e : new Error(String(e));
      }
      if (attempt < this.retries) await this.sleep(Math.min(wait, MAX_WAIT_MS));
    }
    throw last;
  }

  async searchOpportunities(body: SimplerSearchBody): Promise<SimplerSearchResponse> {
    const text = await this.request("Simpler search", `${this.baseUrl}/v1/opportunities/search`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": this.apiKey,
      },
      body: JSON.stringify(body),
    });
    return JSON.parse(text) as SimplerSearchResponse;
  }

  async getOpportunity(opportunityId: string): Promise<SimplerOpportunityHit> {
    const text = await this.request("Simpler get opportunity", `${this.baseUrl}/v1/opportunities/${opportunityId}`, {
      method: "GET",
      headers: {
        "X-API-Key": this.apiKey,
        Accept: "application/json",
      },
    });
    const json = JSON.parse(text) as { data?: SimplerOpportunityHit } | SimplerOpportunityHit;
    if (json && typeof json === "object" && "data" in json && json.data) {
      return json.data as SimplerOpportunityHit;
    }
    return json as SimplerOpportunityHit;
  }
}

export function createSimplerGrantsClient(): SimplerGrantsClient | null {
  const key = process.env.SIMPLER_GRANTS_API_KEY?.trim();
  if (!key) return null;
  const base = process.env.SIMPLER_GRANTS_API_BASE_URL?.trim() || DEFAULT_BASE;
  return new SimplerGrantsClient(key, base);
}
