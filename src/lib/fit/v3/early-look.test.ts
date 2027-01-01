import { describe, expect, it } from "vitest";
import { checkEarlyLooks, EARLY_GRADES, earlyLookInstructions, earlyLookKey, earlyLookProtocol, earlyLookRow, earlyLooksNeeded, earlyLooksSuperseded, earlyRequestText, earlyTheme, namesPerson, noticeText, packEarlyRequests, personText, summaryText, type EarlyBatch } from "./early-look";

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

describe("a line of work from its write-up", () => {
  it("is the questions, then each finding with why it matters, as one run of text", () => {
    const row = { questions: [{ text: "How do islets  fail?" }], findings: [{ text: "Stress comes first.", matters: "It can be measured." }, { text: "Beta cells recover.", matters: null }] };
    expect(earlyTheme("islet biology", row)).toEqual({ name: "islet biology", text: "How do islets fail? Stress comes first. It can be measured. Beta cells recover." });
  });

  it("is empty, not broken, for a row with nothing in it", () => {
    expect(earlyTheme("islet biology", {})).toEqual({ name: "islet biology", text: "" });
    expect(earlyTheme("islet biology", null)).toEqual({ name: "islet biology", text: "" });
  });
});

describe("which pairs the upkeep asks", () => {
  const K = "k".repeat(24),
    OLD = "o".repeat(24);
  const look = (investigator_id: string, opportunity_id: string, notice_key = K) => ({ investigator_id, opportunity_id, notice_key });

  it("asks everyone on the shortlist of a forecast that has no early look", () => {
    const got = earlyLooksNeeded([{ id: "n1", key: K, people: ["a", "b"] }], []);
    expect(got.pairs).toEqual([
      { investigator_id: "a", opportunity_id: "n1", need: "new" },
      { investigator_id: "b", opportunity_id: "n1", need: "new" },
    ]);
    expect(got.forecasts).toEqual({ new: 1, revised: 0, current: 0 });
  });

  it("asks everyone again when the sponsor has revised the summary", () => {
    const got = earlyLooksNeeded([{ id: "n1", key: K, people: ["a", "b"] }], [look("a", "n1", OLD), look("c", "n1", OLD)]);
    expect(got.pairs.map((p) => [p.investigator_id, p.need])).toEqual([
      ["a", "revised"],
      ["b", "revised"],
    ]);
    expect(got.forecasts).toEqual({ new: 0, revised: 1, current: 0 });
  });

  it("leaves a forecast whose looks are current alone, and counts who has joined its shortlist", () => {
    const got = earlyLooksNeeded([{ id: "n1", key: K, people: ["a", "b", "c"] }], [look("a", "n1"), look("b", "n1")]);
    expect(got.pairs).toEqual([]);
    expect(got.forecasts).toEqual({ new: 0, revised: 0, current: 1 });
    expect(got.joined).toBe(1);
  });

  it("asks only the people who joined, and only when told to", () => {
    const got = earlyLooksNeeded([{ id: "n1", key: K, people: ["a", "b", "c"] }], [look("a", "n1"), look("b", "n1")], true);
    expect(got.pairs).toEqual([{ investigator_id: "c", opportunity_id: "n1", need: "person" }]);
  });

  it("never asks for a notice that is not among the forecasts given", () => {
    expect(earlyLooksNeeded([], [look("a", "n9", OLD)]).pairs).toEqual([]);
  });
});

describe("pairs laid into requests", () => {
  const pairs = ["b", "a", "c"].flatMap((p) => ["n2", "n1"].map((n) => ({ investigator_id: p, opportunity_id: n })));
  const size = { person: () => 100, notice: () => 10 };

  it("keeps a person's pairs together, in a fixed order", () => {
    const got = packEarlyRequests(pairs, size);
    expect(got).toHaveLength(1);
    expect(got[0]!.map((p) => p.investigator_id + p.opportunity_id)).toEqual(["an1", "an2", "bn1", "bn2", "cn1", "cn2"]);
    expect(packEarlyRequests([...pairs].reverse(), size)).toEqual(got);
  });

  it("starts a new request at the most pairs one reply should hold", () => {
    expect(packEarlyRequests(pairs, size, 56000, 4).map((b) => b.length)).toEqual([4, 2]);
  });

  it("starts a new request when the text would run past the limit, counting each description once", () => {
    // One person and two notices are 120 characters; a second person would make 220.
    expect(packEarlyRequests(pairs, size, 200).map((b) => b.length)).toEqual([2, 2, 2]);
  });

  it("loses no pair and repeats none", () => {
    const got = packEarlyRequests(pairs, size, 130, 3).flat();
    expect(got).toHaveLength(pairs.length);
    expect(new Set(got.map((p) => p.investigator_id + p.opportunity_id)).size).toBe(pairs.length);
  });
});

describe("one request as a chat reads it", () => {
  const asked = [
    { id: "x0001", investigator_id: "person-1", opportunity_id: "notice-1" },
    { id: "x0002", investigator_id: "person-1", opportunity_id: "notice-2" },
    { id: "x0003", investigator_id: "person-2", opportunity_id: "notice-1" },
  ];
  const text = earlyRequestText(TOKEN, asked, { person: (id) => "Lines of published work:\n- About " + id.slice(-1), notice: (id) => "Title " + id.slice(-1) + "\nSponsor: NIH.\nSummary." });

  it("opens with the instructions and holds each researcher and notice once, under a label", () => {
    expect(text.startsWith(earlyLookInstructions(TOKEN) + "\n\n=== RESEARCHERS ===\n\n[R1]\nLines of published work:\n- About 1\n\n[R2]\n")).toBe(true);
    expect(text).toContain("=== NOTICES ===\n\n[N1] Title 1\nSponsor: NIH.\nSummary.\n\n[N2] Title 2\n");
    expect(text.match(/\[R\d+\]\n/g)).toHaveLength(2);
    expect(text.match(/\[N\d+\] /g)).toHaveLength(2);
  });

  it("ends with the pairs by label, and carries no database id", () => {
    expect(text.endsWith("=== PAIRS ===\n\nx0001: R1 with N1\nx0002: R1 with N2\nx0003: R2 with N1\n")).toBe(true);
    expect(text).not.toMatch(/person-\d|notice-\d/);
  });
});

describe("looks made from an older summary", () => {
  const K = "k".repeat(24),
    OLD = "o".repeat(24);
  const look = (investigator_id: string, opportunity_id: string, notice_key: string) => ({ investigator_id, opportunity_id, notice_key });
  const now = new Map([
    ["n1", K],
    ["n2", K],
  ]);

  it("are removed from a forecast that is getting new looks, except the ones being replaced", () => {
    const onFile = [look("a", "n1", OLD), look("b", "n1", OLD), look("c", "n1", K)];
    expect(earlyLooksSuperseded(onFile, [{ investigator_id: "a", opportunity_id: "n1" }], now)).toEqual([look("b", "n1", OLD)]);
  });

  it("are kept on a forecast that gets no new look, and on one whose summary cannot be read", () => {
    const onFile = [look("a", "n2", OLD), look("a", "n3", OLD)];
    expect(earlyLooksSuperseded(onFile, [{ investigator_id: "a", opportunity_id: "n1" }], now)).toEqual([]);
    expect(earlyLooksSuperseded(onFile, [{ investigator_id: "b", opportunity_id: "n3" }], now)).toEqual([]);
  });

  it("are none when nothing is being saved", () => {
    expect(earlyLooksSuperseded([look("a", "n1", OLD)], [], now)).toEqual([]);
  });
});
