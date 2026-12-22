import { binding, eligibility, protocol, validate, type Dossier, type Draft, type Alignment } from "./evidence";

export type Tier = "Strong" | "Moderate" | "Exploratory" | "Poor";
export const policy = [
  [
    "Poor",
    "A mandatory condition has a documented conflict, or every central question lacks a specific, credible connection.",
  ],
  [
    "Exploratory",
    "A central question, type of work, experience or resource has a substantial gap or lacks evidence, or more than one scientific criterion needs a transfer.",
  ],
  ["Moderate", "The scientific work is credible with one transferable capability or unresolved eligibility."],
  [
    "Strong",
    "Every decisive scientific criterion has direct, demonstrated support and applicable eligibility checks are supported.",
  ],
] as const;

// Pure, ordered rules for a scientific second opinion. No grades are read from the model.
export function score(d: Dossier, f: Draft) {
  validate(d, f);
  const { capabilities, requirements, alignment } = f;
  if (!capabilities || !requirements || !alignment) throw Error("A finding is still missing. No recommendation yet.");
  const trace = requirements.map((r) => {
    const a = alignment.find((x) => x.criterion === r.id)!;
    const cited = a.capabilities.map((id) => capabilities.find((c) => c.id === id)!);
    const proven = cited.some((c) => c.strength === "demonstrated");
    const related = cited.some((c) => c.strength === "related");
    let effective: Alignment["support"] = a.support;
    if (a.support === "conflict" && !proven) effective = "unknown";
    if (a.support === "direct" && !proven) effective = related ? "transfer" : "unknown";
    if (a.support === "transfer" && !proven && !related) effective = "unknown";
    const kind = !binding(r)
      ? "context"
      : eligibility(r)
        ? "eligibility"
        : r.scope === "project"
          ? "proposal"
          : "science";
    return {
      id: r.id,
      criterion: r,
      kind,
      support: a.support,
      effective,
      reason: a.reason,
      records: Array.from(new Set(cited.flatMap((c) => c.records))),
      capabilities: a.capabilities,
    };
  });
  const checks = trace.filter((x) => x.kind === "eligibility" && x.criterion.force === "mandatory");
  const excluded = checks.filter((x) => x.effective === "conflict");
  const unresolved = checks.filter((x) => x.effective !== "direct" && x.effective !== "conflict");
  const eligible = excluded.length ? "excluded" : !checks.length || unresolved.length ? "unknown" : "supported";
  const conflict = trace.filter((x) => x.criterion.force === "mandatory" && x.effective === "conflict");
  const science = trace.filter((x) => x.kind === "science");
  const central = science.filter((x) => x.criterion.scope === "question");
  const gaps = science.filter((x) => ["conflict", "gap", "unknown"].includes(x.effective));
  const transfers = science.filter((x) => x.effective === "transfer");
  const followUp = trace.filter((x) => x.kind === "proposal" && x.effective !== "direct");
  const decision = (tier: Tier, rule: string, why: string, drivers: typeof trace) => ({
    version: protocol,
    tier,
    rule,
    why,
    eligibility: eligible,
    trace,
    decisive: drivers.map((x) => x.id),
    verify: [...unresolved, ...followUp].map((x) => x.id),
  });
  if (conflict.length)
    return decision(
      "Poor",
      "mandatory-conflict",
      excluded.length
        ? "The evidence contradicts a mandatory eligibility condition."
        : "The evidence conflicts with a mandatory condition for this work.",
      conflict,
    );
  if (!central.some((x) => x.effective === "direct" || x.effective === "transfer"))
    return decision(
      "Poor",
      "central-question",
      "The records do not establish a specific connection to the central research question.",
      central,
    );
  if (gaps.length)
    return decision(
      "Exploratory",
      "scientific-gap",
      "At least one scientific expectation needs additional evidence or a substantial change of direction.",
      gaps,
    );
  if (transfers.length > 1)
    return decision(
      "Exploratory",
      "multiple-transfers",
      "More than one scientific criterion depends on transferring experience to a new setting.",
      transfers,
    );
  if (transfers.length || eligible === "unknown")
    return decision(
      "Moderate",
      "verify",
      transfers.length
        ? "One scientific criterion relies on transferable experience."
        : "The scientific evidence is direct. Eligibility still needs verification.",
      [...transfers, ...unresolved],
    );
  return decision(
    "Strong",
    "direct",
    "The documented capabilities directly support the scientific requirements and the listed eligibility checks.",
    [...science, ...checks],
  );
}
