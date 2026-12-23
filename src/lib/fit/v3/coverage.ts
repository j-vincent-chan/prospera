import type { SupabaseClient } from "@supabase/supabase-js";

export const categories = [
  "Assessed",
  "Browser review",
  "Pending",
  "Follow-up",
  "Missing evidence",
  "Duplicate",
  "Check dates",
  "Excluded",
] as const;
export type Coverage = {
  id: string;
  opportunity_number: string | null;
  title: string;
  agency_code: string | null;
  coverage: (typeof categories)[number];
  availability: string;
  current_due: string | null;
  window_reason: string;
  guide_fetch_status: string | null;
  browser_only: boolean;
  assessed: number;
  shortlist: number;
};

export function explanation(r: Coverage) {
  switch (r.coverage) {
    case "Excluded":
    case "Check dates":
      return r.window_reason;
    case "Duplicate":
      return "Another record has the same agency, number and title. Only the latest copy enters matching.";
    case "Missing evidence":
      return !r.opportunity_number?.trim()
        ? "Missing announcement number"
        : ((
            {
              error: "Sponsor document retrieval failed",
              not_applicable: "No supported full announcement found",
              not_found: "Sponsor document not found",
              ok: "Check extracted announcement text",
            } as Record<string, string>
          )[r.guide_fetch_status ?? ""] ?? "Awaiting sponsor text");
    case "Browser review":
      return "Awaiting verified Claude browser results. No API charges.";
    case "Pending":
      return r.shortlist
        ? "Awaiting direct ratings within the monthly budget"
        : "Awaiting the next shortlist";
    case "Follow-up":
      return "Awaiting structured review or second opinion";
    case "Assessed":
      return "Direct assessments complete";
  }
}

export async function coverageRows(db: SupabaseClient) {
  const all: Coverage[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db
      .from("fit_v3_coverage")
      .select("*")
      .order("id")
      .range(offset, offset + 999);
    if (error) throw Error("Unable to load federal funding coverage.");
    all.push(...data);
    if (data.length < 1000) return all;
  }
}
