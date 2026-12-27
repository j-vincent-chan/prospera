import { describe, expect, it } from "vitest";
import example from "./example.json";
import { readingProtocol, type Reading, type StoredAnswer } from "./reader";
import { acceptReading, currentReading, readingKey, readingPrompt, readingRow, storedReading } from "./readings";

const answer = example.assessment as unknown as StoredAnswer;
const citations: Record<string, string> = example.citations;
const good = example.reading as Reading;
const of = readingKey(answer, citations);
const pair = { investigator_id: "11111111-1111-4111-8111-111111111111", opportunity_id: "22222222-2222-4222-8222-222222222222" };
const row = () => readingRow(pair, answer, citations, good, "Claude Opus (browser)", "2026-12-26T00:00:00.000Z");
const v = { answer, citations };

describe("readingKey", () => {
  it("is the same whatever order the answer's fields come back in", () => {
    const shuffled = Object.fromEntries(Object.entries(answer).reverse()) as StoredAnswer;
    expect(readingKey(shuffled, Object.fromEntries(Object.entries(citations).reverse()))).toBe(of);
    expect(of).toMatch(/^[0-9a-f]{24}$/);
  });
  it("changes when the answer or a cited record changes", () => {
    expect(readingKey({ ...answer, gap: answer.gap + " " }, citations)).not.toBe(of);
    expect(readingKey(answer, { ...citations, G5: "another title" })).not.toBe(of);
  });
});

describe("readingPrompt", () => {
  it("sends the answer, its records and the notice title, and no name", () => {
    const { prompt, of: key } = readingPrompt(answer, citations, example.notice_title);
    expect(key).toBe(of);
    expect(prompt).toContain(example.notice_title);
    expect(prompt).toContain(of);
    expect(prompt).not.toContain(example.who.name);
    expect(prompt).not.toContain(example.who.first);
  });
});

describe("acceptReading", () => {
  const reply = (over: object = {}) => JSON.stringify({ request: of, ...good, ...over });
  it("takes a reply, in a code block or not", () => {
    expect(acceptReading(answer, citations, reply()).reasons).toHaveLength(4);
    expect(acceptReading(answer, citations, "```json\n" + reply() + "\n```").answer).toBe(good.answer);
  });
  it("refuses a reply written for another answer", () => {
    expect(() => acceptReading(answer, citations, reply({ request: "0".repeat(24) }))).toThrow();
  });
  it("refuses a reply that fails a check", () => {
    expect(() => acceptReading(answer, citations, reply({ answer: "{first} is a Moderate match." }))).toThrow(/grade/);
  });
});

describe("currentReading", () => {
  it("gives the reading while it is for the answer on file and the grade on show", () => {
    expect(storedReading.parse(row()).protocol).toBe(readingProtocol);
    expect(currentReading(row(), v, "moderate")).toEqual(good);
  });
  it("shows a change that only makes the grade on show more secure, with no grade beside it", () => {
    const same = { ...row(), text: { ...good, stronger_grade: answer.grade } };
    expect(currentReading(same, v, "moderate")).toEqual({ ...good, stronger_grade: null });
    expect(acceptReading(answer, citations, JSON.stringify({ request: of, ...good, stronger_grade: answer.grade })).stronger_grade).toBeNull();
  });
  it("gives nothing once the answer or its records have changed", () => {
    expect(currentReading(row(), { answer: { ...answer, gap: "Something else." }, citations }, "moderate")).toBeNull();
    expect(currentReading(row(), { answer, citations: { ...citations, P73: "A different paper" } }, "moderate")).toBeNull();
  });
  it("gives nothing when a person's ruling shows a different grade from the answer's", () => {
    expect(currentReading(row(), v, "strong")).toBeNull();
    expect(currentReading(row(), v, null)).toBeNull();
  });
  it("gives nothing for a row that is missing, malformed, or no longer passes the checks", () => {
    expect(currentReading(undefined, v, "moderate")).toBeNull();
    expect(currentReading({ ...row(), text: { answer: "x" } }, v, "moderate")).toBeNull();
    expect(currentReading({ ...row(), text: { ...good, answer: "{first} is worth checking." } }, v, "moderate")).toBeNull();
    expect(currentReading(row(), null, "moderate")).toBeNull();
  });
});
