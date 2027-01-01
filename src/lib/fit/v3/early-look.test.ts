import { describe, expect, it } from "vitest";
import { checkEarlyLooks, EARLY_GRADES, earlyLookInstructions, earlyLookKey, earlyLookProtocol, earlyLookRow, namesPerson, noticeText, personText, summaryText, type EarlyBatch } from "./early-look";

const TOKEN = "0123456789abcdef01234567";
const pair = (id: string, again?: boolean) => ({ id, investigator_id: "person-" + id, opportunity_id: "notice-" + id, notice_key: "a".repeat(24), person_key: "b".repeat(24), again });
const batch: EarlyBatch = { name: "batch-001", token: TOKEN, pairs: [pair("x1"), pair("x2")] };
const reply = (pairs: unknown, request: unknown = TOKEN) => JSON.stringify({ request, pairs });
const two = [
  { id: "x1", grade: "Strong", why: "Leads islet transplant trials; running a registry is not documented." },
  { id: "x2", grade: "Poor", why: "Telomere research offers nothing on child language measures." },
];

describe("the instructions", () => {
  it("carry the request code and name the four grades in Fit-v3's words", () => {
    const text = earlyLookInstructions(TOKEN);
    expect(text).toContain(`{"request":"${TOKEN}"`);
    for (const g of EARLY_GRADES) expect(text).toContain(`"${g}"`);
    expect(text).toContain("Do not mention any person by name.");
    expect(earlyLookProtocol).toBe("early-look.1");
  });
});

describe("what a request holds", () => {
  it("reads a sponsor's summary as plain text", () => {
    expect(summaryText("<p>Cells &amp; tissues&nbsp;of the   lung.</p>\n<ul><li>One</li></ul>")).toBe("Cells & tissues of the lung. One");
    expect(summaryText(null)).toBe("");
  });

  it("lays a forecast out as its title, its sponsor and its summary", () => {
    expect(noticeText({ title: " Immune Drivers of Autoimmune Disease ", agency: "National Institutes of Health", description: "<p>Supports studies.</p>" })).toBe("Immune Drivers of Autoimmune Disease\nSponsor: National Institutes of Health.\nSupports studies.");
    expect(noticeText({ title: "A", agency: null, description: "B" })).toBe("A\nSponsor: National Institutes of Health.\nB");
  });

  it("describes a person by their lines of work, then grants and trials, and never by papers", () => {
    const text = personText({
      themes: [{ name: "graft rejection", text: " Can regulatory T cells prevent rejection? " }],
      records: { P1: "2026 | A paper. | last | PMID 1", G1: "2025 | Tolerance in islet transplant | R01AI000001 | contact PI", T1: "NCT00000001 | A trial" },
    });
    expect(text).toBe(["Lines of published work:", "- Graft rejection: Can regulatory T cells prevent rejection?", "Grants (year | title | number | role):", "- 2025 | Tolerance in islet transplant | R01AI000001 | contact PI", "Clinical trials:", "- NCT00000001 | A trial"].join("\n"));
    expect(text).not.toContain("A paper");
  });

  it("falls back to the records themselves where nothing has been written up", () => {
    expect(personText({ themes: [], records: { P1: "2026 | A paper. | last | PMID 1", G1: "2025 | A grant" } })).toBe("Records (papers P, grants G, trials T):\n- P1: 2026 | A paper. | last | PMID 1\n- G1: 2025 | A grant");
  });

  it("gives the same key for the same text and another for any change", () => {
    expect(earlyLookKey("one")).toMatch(/^[0-9a-f]{24}$/);
    expect(earlyLookKey("one")).toBe(earlyLookKey("one"));
    expect(earlyLookKey("one")).not.toBe(earlyLookKey("one."));
  });
});

describe("a reply", () => {
  it("is taken when it answers exactly the pairs asked", () => {
    expect(checkEarlyLooks(batch, reply(two))).toEqual(two);
  });

  it("is taken from inside a code fence, and its reason is put on one line", () => {
    const out = checkEarlyLooks(batch, "```json\n" + reply([{ ...two[0], why: "  Leads islet trials;\n no registry.  " }, two[1]]) + "\n```");
    expect(out[0]!.why).toBe("Leads islet trials; no registry.");
  });

  it.each([
    ["is not JSON", "not json", "not JSON"],
    ["answers another request", reply(two, "f".repeat(24)), "request code"],
    ["has no list", JSON.stringify({ request: TOKEN }), "no list"],
    ["leaves a pair out", reply([two[0]]), "exactly the pairs"],
    ["answers a pair twice", reply([two[0], two[0]]), "exactly the pairs"],
    ["invents a pair", reply([two[0], { ...two[1], id: "x9" }]), "exactly the pairs"],
    ["uses a grade of its own", reply([two[0], { ...two[1], grade: "Weak" }]), "four words"],
    ["gives no reason", reply([two[0], { ...two[1], why: " " }]), "no reason"],
    ["gives a paragraph", reply([two[0], { ...two[1], why: Array(40).fill("word").join(" ") }]), "too long"],
  ])("is turned away whole when it %s", (_, raw, message) => {
    expect(() => checkEarlyLooks(batch, raw)).toThrow(message);
  });
});

describe("a reason that names its person", () => {
  it("is spotted by first and last name, with or without a middle, or by a title", () => {
    expect(namesPerson("Maya Chen leads islet trials.", "Maya Chen")).toBe(true);
    expect(namesPerson("Work by Maya R. Chen on islets fits.", "Maya Chen")).toBe(true);
    expect(namesPerson("Dr. Chen leads islet trials.", "Maya R Chen")).toBe(true);
  });

  it("is not seen in a surname that is also a word, or in a single name", () => {
    expect(namesPerson("Studies young adults with diabetes over a long period.", "Alex Young")).toBe(false);
    expect(namesPerson("Leads islet trials.", "Chen")).toBe(false);
  });
});

describe("the row kept", () => {
  it("holds the grade, the reason and which texts it was made from, and no name", () => {
    const row = earlyLookRow(pair("x1"), two[0] as { id: string; grade: "Strong"; why: string }, "Claude Opus 5.6 Medium (browser)", "2027-01-01T00:00:00.000Z");
    expect(row).toEqual({ investigator_id: "person-x1", opportunity_id: "notice-x1", grade: "Strong", why: two[0]!.why, notice_key: "a".repeat(24), person_key: "b".repeat(24), protocol: "early-look.1", model: "Claude Opus 5.6 Medium (browser)", at: "2027-01-01T00:00:00.000Z" });
  });
});
