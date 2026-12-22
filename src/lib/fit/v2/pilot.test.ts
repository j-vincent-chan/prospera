import { describe, it, expect } from "vitest";
import { accept, dossier, requestFor, type Findings, type Stage } from "./evidence";
import { score } from "./rules";
import { start, append, correct, latest, openReview } from "./review";

const d = dossier.parse({
  case: "Test1",
  records: { P1: "Measured access to rural care, PMID 123456.", G1: "Lead award in population research" },
  notice: "RFA-TEST",
  title: "Service access",
  sponsor_document:
    "Study rural access to care. Analyze population data on service use. Eligible applicants have led prior research. Community consultation is optional.",
});
const f: Findings = {
  capabilities: [
    { id: "C1", finding: "Population data analysis", strength: "demonstrated", records: ["P1"] },
    { id: "C2", finding: "Prior project lead", strength: "demonstrated", records: ["G1"] },
  ],
  requirements: [
    { id: "R1", scope: "question", force: "mandatory", finding: "Rural access", quote: "Study rural access to care." },
    {
      id: "R2",
      scope: "design",
      force: "mandatory",
      finding: "Population data",
      quote: "Analyze population data on service use.",
    },
    {
      id: "R3",
      scope: "applicant",
      force: "mandatory",
      finding: "Prior lead",
      quote: "Eligible applicants have led prior research.",
    },
    {
      id: "R4",
      scope: "resource",
      force: "optional",
      finding: "Consultation",
      quote: "Community consultation is optional.",
    },
  ],
  alignment: ["R1", "R2", "R3", "R4"].map((criterion, i) => ({
    criterion,
    support: i === 3 ? "unknown" : "direct",
    capabilities: i === 3 ? [] : [i === 2 ? "C2" : "C1"],
    reason: "Cited record.",
  })),
};
const fixture = () => structuredClone(f);
describe("Fit-v2 evidence boundary", () => {
  it("binds each independent response to its own sources, without leaking the other side", async () => {
    const c = await requestFor(d, {}, "capabilities"),
      r = await requestFor(d, {}, "requirements");
    expect(c.prompt).not.toContain(d.sponsor_document);
    expect(r.prompt).not.toContain(d.records.P1);
    const reply = JSON.stringify({ stage: "capabilities", request: c.token, items: f.capabilities });
    expect(await accept(d, {}, "capabilities", reply)).toEqual({ capabilities: f.capabilities });
    await expect(accept({ ...d, records: { P1: "New title" } }, {}, "capabilities", reply)).rejects.toThrow();
    await expect(accept(d, {}, "requirements", reply)).rejects.toThrow();
  });
  it("rejects injected model scores, ungrounded records, weak quotes and mismatched links", async () => {
    for (const stage of ["capabilities", "requirements", "alignment"] as Stage[]) {
      const { token } = await requestFor(d, f, stage);
      const reply = { stage, request: token, items: f[stage] };
      await expect(accept(d, f, stage, JSON.stringify({ ...reply, grade: "Strong" }))).rejects.toThrow();
      await expect(
        accept(d, f, stage, JSON.stringify({ ...reply, items: [{ ...f[stage][0], tier: "Strong" }] })),
      ).rejects.toThrow();
    }
    for (const mutate of [
      (x: Findings) => (x.capabilities[0].records = ["P99"]),
      (x: Findings) => (x.requirements[0].quote = "not in sponsor evidence"),
      (x: Findings) => x.alignment.pop(),
      (x: Findings) => (x.alignment[0].capabilities = ["C17"]),
      (x: Findings) => (x.alignment[1].criterion = "R1"),
      (x: Findings) => (x.alignment[0].capabilities = []),
    ]) {
      const x = fixture();
      mutate(x);
      expect(() => score(d, x)).toThrow();
    }
    expect(() => score(d, {})).toThrow();
  });
  it("drops old alignment on reimport and refuses a stale alignment response", async () => {
    const { token } = await requestFor(d, f, "alignment");
    const req = await requestFor(d, f, "requirements");
    const changed = fixture();
    changed.requirements[0].finding = "Updated rural access";
    const next = await accept(
      d,
      f,
      "requirements",
      JSON.stringify({ stage: "requirements", request: req.token, items: changed.requirements }),
    );
    expect(next.alignment).toBeUndefined();
    await expect(
      accept(d, next, "alignment", JSON.stringify({ stage: "alignment", request: token, items: f.alignment })),
    ).rejects.toThrow();
  });
});
describe("Prospera rules and corrections", () => {
  it("scores the four tiers deterministically and preserves citations", () => {
    const x = fixture();
    const first = score(d, x);
    expect(first).toEqual(score(d, x));
    expect(first.tier).toBe("Strong");
    expect(first.trace[0].records).toEqual(["P1"]);
    x.alignment[0].support = "transfer";
    expect(score(d, x).tier).toBe("Moderate");
    x.alignment[1].support = "transfer";
    expect(score(d, x).tier).toBe("Exploratory");
    x.alignment[0].support = "gap";
    expect(score(d, x).tier).toBe("Poor");
  });
  it("distinguishes missing eligibility, demonstrated exclusion and project scope", () => {
    const x = fixture();
    x.alignment[2].support = "unknown";
    expect(score(d, x)).toMatchObject({ tier: "Moderate", eligibility: "unknown" });
    x.alignment[2].support = "conflict";
    expect(score(d, x)).toMatchObject({ tier: "Poor", eligibility: "excluded" });
    x.capabilities[1].strength = "uncertain";
    expect(score(d, x).eligibility).toBe("unknown");
    x.capabilities[1].strength = "demonstrated";
    x.requirements[2].scope = "project";
    expect(score(d, x)).toMatchObject({ tier: "Poor", eligibility: "unknown" });
    x.alignment[2].support = "unknown";
    expect(score(d, x).verify).toContain("R3");
  });
  it("requires evidence behind a claimed gap and keeps application details separate", () => {
    const x = fixture();
    x.alignment[0].support = "gap";
    x.alignment[0].capabilities = [];
    expect(() => score(d, x)).toThrow(/citation/);
    const y = fixture();
    y.requirements[3].scope = "project";
    y.requirements[3].force = "mandatory";
    expect(score(d, y)).toMatchObject({ tier: "Strong", verify: ["R4"] });
    y.alignment[3].support = "conflict";
    y.alignment[3].capabilities = ["C1"];
    expect(score(d, y)).toMatchObject({ tier: "Poor", eligibility: "supported" });
  });
  it("honors research design and ignores examples, even conflicting ones", () => {
    const x = fixture();
    x.requirements[3].force = "example";
    x.alignment[3].support = "conflict";
    x.alignment[3].capabilities = ["C1"];
    expect(score(d, x).tier).toBe("Strong");
    x.alignment[1].support = "unknown";
    expect(score(d, x).tier).toBe("Exploratory");
    x.alignment[1].support = "conflict";
    expect(score(d, x).tier).toBe("Poor");
  });
  it("keeps a reversible audit trail and reopens revised evidence", () => {
    const before = append(start(d), f, "Opus import", "Initial");
    const r = correct(before, "capabilities", "C1", { ...f.capabilities[0], strength: "related" }, "Attribution");
    expect(score(d, latest(r)).tier).toBe("Exploratory");
    const next = correct(before, "requirements", "R2", { ...f.requirements[1], finding: "New scope" }, "Recheck");
    expect(latest(next).alignment?.[1].support).toBe("unknown");
    expect(score(d, latest(before)).tier).toBe("Strong");
    const fixed = correct(next, "alignment", "R2", f.alignment[1], "Confirmed with source");
    expect(score(d, latest(openReview(JSON.parse(JSON.stringify(fixed))))).tier).toBe("Strong");
    expect(fixed.history.length).toBe(3);
    expect(() => correct(next, "alignment", "R2", f.alignment[1], " ")).toThrow();
  });
});
