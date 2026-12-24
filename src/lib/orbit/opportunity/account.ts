/**
 * A stored Fit-v3 assessment, laid out as an account a person can read: what
 * the notice asks, what the record shows for it, what holds the grade back,
 * and what would change it. Pure, and nothing here is written for the
 * occasion: every sentence is the assessment's own, and every record is one
 * the assessment cited and that exists in its citations.
 *
 * A pair has one of three answers on file (`reviews.selected`): the first
 * pass ("direct"), which has the reason, the capability, the bridge to the
 * notice and the gap; or the fuller ones ("structured", "challenge"), which
 * add separate findings, the uncertainty, the boundary and what would change
 * the grade. `full` says which this is, so a screen can lay a short account
 * out as a short one and not as a long one with holes in it.
 */
import type { DirectEvidence } from "@/lib/fit/v3/display";

export type AccountRecord = { id: string; title: string; source: "PubMed" | "ClinicalTrials.gov" | "NIH RePORTER"; href: string | null };

export type AccountFinding = {
  /** What the record shows. */
  finding: string;
  /** The notice's own words that the finding answers. */
  noticeQuote: string;
  records: AccountRecord[];
};

export type FitAccount = {
  /** True for an answer with separate findings and "what would change it". */
  full: boolean;
  /** The assessment's one-line reason. */
  reason: string;
  /** What the person's record shows they can do. */
  capability: string;
  /** What the notice requires, and its own words for it. */
  requirement: string;
  noticeQuote: string;
  /** How the capability meets the requirement. */
  bridge: string;
  /** The main thing missing. */
  gap: string;
  /** The records the answer as a whole cites. */
  records: AccountRecord[];
  findings: AccountFinding[];
  uncertainty: string | null;
  /** Where the fit stops applying. */
  boundary: string | null;
  eligibilityReason: string | null;
  wouldChange: string | null;
  nextStep: string | null;
  /** The challenge pass's strongest case against, and what it concluded. */
  counterargument: string | null;
  conclusion: string | null;
};

/** "None", "None.", "N/A" and an empty string all mean the assessment had nothing to say there. */
const said = (s: unknown): string | null => {
  const t = typeof s === "string" ? s.trim() : "";
  return !t || /^(none|n\/a|not applicable|nothing)\.?$/i.test(t) ? null : t;
};

/** One cited record, resolved the way `citationItems` resolves it. An id with no title on file is dropped: nothing is cited that cannot be named. */
function recordOf(citations: Record<string, string>, id: string): AccountRecord | null {
  const title = citations[id];
  if (typeof title !== "string" || !title.trim()) return null;
  const pmid = title.match(/PMID (\d+)/)?.[1];
  const trial = title.match(/NCT\d+/)?.[0];
  return {
    id,
    title,
    source: pmid ? "PubMed" : trial ? "ClinicalTrials.gov" : "NIH RePORTER",
    href: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : trial ? `https://clinicaltrials.gov/study/${trial}` : null,
  };
}

const recordsOf = (citations: Record<string, string>, ids: readonly string[] | undefined): AccountRecord[] => (ids ?? []).flatMap((id) => recordOf(citations, id) ?? []);

/** Pure. The stored answer as an account. Null when there is no answer to read. */
export function fitAccount(v: DirectEvidence | null | undefined): FitAccount | null {
  const a = v?.answer as (Record<string, unknown> & DirectEvidence["answer"]) | undefined;
  if (!a || typeof a.reason !== "string") return null;
  const citations = v!.citations ?? {};
  const raw = Array.isArray(a.evidence) ? (a.evidence as Array<{ finding?: unknown; record_ids?: unknown; notice_quote?: unknown }>) : [];
  const findings: AccountFinding[] = raw.flatMap((f) => {
    const finding = said(f.finding);
    if (!finding) return [];
    return [{ finding, noticeQuote: said(f.notice_quote) ?? "", records: recordsOf(citations, Array.isArray(f.record_ids) ? (f.record_ids as string[]) : []) }];
  });
  return {
    full: findings.length > 0,
    reason: a.reason.trim(),
    capability: said(a.capability) ?? "",
    requirement: said(a.requirement) ?? "",
    noticeQuote: said(a.notice_quote) ?? "",
    bridge: said(a.bridge) ?? "",
    gap: said(a.gap) ?? "",
    records: recordsOf(citations, a.record_ids),
    findings,
    uncertainty: said(a.uncertainty),
    boundary: said(a.boundary),
    eligibilityReason: said(a.eligibility_reason),
    wouldChange: said(a.would_change),
    nextStep: said(a.next_step),
    counterargument: said(a.counterargument),
    conclusion: said(a.conclusion),
  };
}
