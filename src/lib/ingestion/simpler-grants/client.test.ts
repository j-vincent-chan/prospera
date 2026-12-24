import { describe, expect, it, vi } from "vitest";
import { SimplerGrantsClient, SimplerHttpError } from "./client";

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const page = { data: [], pagination_info: { page_offset: 1, page_size: 100, total_pages: 0, total_records: 0 } };
const body = { pagination: { page_offset: 1, page_size: 100, sort_order: [] } };

function clientWith(replies: Array<Response | Error>) {
  const waits: number[] = [];
  const fetchImpl = vi.fn(async () => {
    const next = replies.shift();
    if (!next) throw new Error("no reply left");
    if (next instanceof Error) throw next;
    return next;
  });
  const client = new SimplerGrantsClient("key", "https://simpler.test", { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async (ms) => void waits.push(ms), baseDelayMs: 100 });
  return { client, fetchImpl, waits };
}

describe("the Simpler client retries what a second try can fix", () => {
  it("tries again after a rate limit, waiting as long as the server asks", async () => {
    const { client, fetchImpl, waits } = clientWith([reply(429, "slow down", { "retry-after": "2" }), reply(200, page)]);
    await expect(client.searchOpportunities(body)).resolves.toEqual(page);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([2000]);
  });
  it("tries again after a server fault and after a dropped connection, waiting longer each time", async () => {
    const { client, fetchImpl, waits } = clientWith([reply(503, "down"), new Error("socket hang up"), reply(200, page)]);
    await expect(client.searchOpportunities(body)).resolves.toEqual(page);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([100, 200]);
  });
  it("gives up after its tries, with the last failure", async () => {
    const { client, fetchImpl } = clientWith([reply(500, "a"), reply(500, "b"), reply(500, "c"), reply(500, "d")]);
    await expect(client.searchOpportunities(body)).rejects.toThrow(/500 d/);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
  it("does not retry “not found”, and says it was not found", async () => {
    const { client, fetchImpl, waits } = clientWith([reply(404, { message: "Could not find Opportunity" })]);
    const error = await client.getOpportunity("abc").catch((e) => e);
    expect(error).toBeInstanceOf(SimplerHttpError);
    expect((error as SimplerHttpError).status).toBe(404);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });
  it("unwraps a detail record", async () => {
    const { client } = clientWith([reply(200, { data: { opportunity_id: "abc", opportunity_title: "T", opportunity_status: "closed" } })]);
    await expect(client.getOpportunity("abc")).resolves.toMatchObject({ opportunity_id: "abc", opportunity_status: "closed" });
  });
});
