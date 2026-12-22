import type { Assessment } from "./review";
export type DirectEvidence = {
  answer: Assessment;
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
