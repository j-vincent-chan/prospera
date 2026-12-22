import type { Screening } from "./eligibility";
import type { Assessment } from "./review";
export type DirectEvidence = {
  answer: Assessment;
  screening?: Screening | null;
  status?: Screening["status"] | null;
  review?: { status: Screening["status"]; reason: string; at: string; career_timing: string } | null;
  parent?: boolean;
  route?: "Pass" | "Parent only" | "Review" | "Hold" | "Suppress";
  model: string;
  citations: Record<string, string>;
  source: "batch" | "browser";
};
export function directEvidence(row: object) {
  return (row as { components?: { v3?: DirectEvidence } }).components?.v3;
}
export function citationItems(v: DirectEvidence) {
  return v.answer.record_ids.map((id) => {
    const title = v.citations[id];
    const pmid = title.match(/PMID (\d+)/)?.[1],
      trial = title.match(/NCT\d+/)?.[0];
    return {
      id,
      title,
      source: pmid ? "PubMed" : trial ? "ClinicalTrials.gov" : "NIH RePORTER",
      href: pmid
        ? "https://pubmed.ncbi.nlm.nih.gov/" + pmid + "/"
        : trial
          ? "https://clinicaltrials.gov/study/" + trial
          : null,
    };
  });
}
