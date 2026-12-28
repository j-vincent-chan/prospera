import { describe, expect, it } from "vitest";
import example from "./example.json";
import { type Reading, type StoredAnswer } from "./reader";
import { z } from "zod";
import { failureReason, isReadingJob, readingCost, readingFromMessage, readingJob, readingParams, readingSettings, refusalReason, reserveReadingCost, TARIFF } from "./reading-worker";
import { readingKey } from "./readings";

const answer = example.assessment as unknown as StoredAnswer;
const citations: Record<string, string> = example.citations;
const good = example.reading as Reading;
const of = readingKey(answer, citations);
const message = (over: object = {}, text = JSON.stringify({ request: of, ...good })) => ({
  model: "claude-haiku-5-5",
  stop_reason: "end_turn",
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text },
  ],
  usage: { input_tokens: 4000, output_tokens: 2000 },
  ...over,
});

describe("readingSettings", () => {
  it("is off unless a priced model and a monthly amount are both set", () => {
    expect(readingSettings({})).toBeNull();
    expect(readingSettings({ FIT_V3_READING_MODEL: "claude-haiku-5-5" })).toBeNull();
    expect(readingSettings({ FIT_V3_READING_MONTHLY_USD: "5" })).toBeNull();
    expect(readingSettings({ FIT_V3_READING_MODEL: "some-other-model", FIT_V3_READING_MONTHLY_USD: "5" })).toBeNull();
    expect(readingSettings({ FIT_V3_READING_MODEL: "claude-haiku-5-5", FIT_V3_READING_MONTHLY_USD: "0" })).toBeNull();
    expect(readingSettings({ FIT_V3_READING_MODEL: "claude-haiku-5-5", FIT_V3_READING_MONTHLY_USD: "nonsense" })).toBeNull();
  });
  it("gives the model and the amount in microdollars when both are set", () => {
    expect(readingSettings({ FIT_V3_READING_MODEL: " claude-sonnet-5-6 ", FIT_V3_READING_MONTHLY_USD: "2.50" })).toEqual({ model: "claude-sonnet-5-6", cap: 2_500_000 });
  });
});

describe("readingParams", () => {
  const params = readingParams("claude-haiku-5-5", answer, citations, example.notice_title);
  it("sends the answer, its records and the notice title, and no name", () => {
    const sent = JSON.stringify(params);
    expect(sent).toContain(of);
    expect(sent).toContain(example.notice_title);
    expect(sent).not.toContain(example.who.name);
    expect(sent).not.toContain(example.who.first);
  });
  it("asks for the reading's shape and nothing sampled", () => {
    expect(params.output_config.format.type).toBe("json_schema");
    expect(Object.keys(params)).toEqual(["model", "system", "max_tokens", "messages", "output_config"]);
  });
});

describe("the cost of a request", () => {
  const payload = (model: string) => JSON.stringify(readingParams(model, answer, citations, example.notice_title));
  it("holds more than a request can cost, and refuses a model with no price", () => {
    for (const model of Object.keys(TARIFF)) {
      const held = reserveReadingCost(payload(model));
      // A batch request that used every token it was allowed, with one token to a byte.
      const worst = readingCost({ ...message(), model, usage: { input_tokens: Buffer.byteLength(payload(model)), output_tokens: 6000 } })!;
      expect(held).toBeGreaterThanOrEqual(worst * 2);
    }
    expect(() => reserveReadingCost(JSON.stringify({ model: "some-other-model", max_tokens: 6000 }))).toThrow(/tariff/);
  });
  it("prices a finished request at half the list price, by the model on the receipt", () => {
    // 4,000 in and 2,000 out. Haiku: (4000 × 0.1 + 2000 × 0.5) ÷ 2 = 700 microdollars. Opus: (4000 × 4 + 2000 × 20) ÷ 2 = 28,000.
    expect(readingCost(message())).toBe(700);
    expect(readingCost(message({ model: "claude-opus-5-6" }))).toBe(28_000);
  });
  it("keeps the hold when the receipt cannot be priced", () => {
    expect(readingCost(message({ model: "some-other-model" }))).toBeNull();
    expect(readingCost(message({ usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 5 } }))).toBeNull();
    expect(readingCost({})).toBeNull();
  });
});

describe("readingFromMessage", () => {
  it("takes a finished reply that passes every check", () => {
    expect(readingFromMessage(answer, citations, message()).reasons).toHaveLength(4);
  });
  it("refuses a reply that was cut short, declined, written for another answer, or fails a check", () => {
    expect(() => readingFromMessage(answer, citations, message({ stop_reason: "max_tokens" }))).toThrow("The request did not finish normally (max_tokens).");
    expect(() => readingFromMessage(answer, citations, message({ stop_reason: "refusal" }))).toThrow();
    expect(() => readingFromMessage(answer, citations, message({}, JSON.stringify({ request: "0".repeat(24), ...good })))).toThrow();
    expect(() => readingFromMessage(answer, citations, message({}, JSON.stringify({ request: of, ...good, answer: "{first} is a Moderate match." })))).toThrow(/grade/);
  });
});

describe("a reading's job key", () => {
  it("names the pair and the answer, and is told apart from a grading job", () => {
    const key = readingJob({ investigator_id: "11111111-1111-4111-8111-111111111111", opportunity_id: "22222222-2222-4222-8222-222222222222" }, of);
    expect(key).toBe(`reading/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/${of}`);
    expect(isReadingJob(key)).toBe(true);
    expect(isReadingJob("11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/token/structured")).toBe(false);
    expect(isReadingJob(null)).toBe(false);
  });
});

const secretText = "a sentence nobody should store";

describe("the outcome recorded for a reply that is not saved", () => {
  const reasonOf = (run: () => unknown) => {
    try {
      run();
    } catch (e) {
      return refusalReason(e);
    }
    return "passed";
  };
  it("is the message of the check the reply failed", () => {
    expect(reasonOf(() => readingFromMessage(answer, citations, message({}, JSON.stringify({ request: of, ...good, answer: "{first} is a Moderate match." }))))).toBe("A reading must not name a grade.");
    expect(reasonOf(() => readingFromMessage(answer, citations, message({ stop_reason: "refusal" })))).toBe("The request did not finish normally (refusal).");
  });
  it("names the field and the fault of a reply in the wrong shape, never a value", () => {
    const secret = "words from a reading";
    const reason = reasonOf(() => z.object({ answer: z.string().max(3) }).parse({ answer: secret }));
    expect(reason).toBe("The reply is not in the expected shape (answer: too_big).");
    expect(reasonOf(() => readingFromMessage(answer, citations, message({}, JSON.stringify({ request: of, ...good, summary: 7 }))))).not.toContain("7");
  });
  it("says a reply that is not JSON is not JSON, without quoting it", () => {
    expect(reasonOf(() => readingFromMessage(answer, citations, message({}, "Here is the reading: " + secretText)))).toBe("The reply is not valid JSON.");
  });
  it("keeps only the kind of failure for a request with no reply", () => {
    expect(failureReason({ type: "expired" })).toBe("The request expired before it was answered.");
    expect(failureReason({ type: "canceled" })).toBe("The request was cancelled.");
    expect(failureReason({ type: "errored", error: { error: { type: "invalid_request_error" } } })).toBe("The request failed (invalid_request_error).");
    expect(failureReason({ type: "errored", error: { error: { type: "Something long, with words in it" } } })).toBe("The request failed.");
  });
});
