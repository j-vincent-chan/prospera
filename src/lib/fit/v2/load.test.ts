import { it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPair } from "./load";
const pi = "924e2c5a-d3b0-4503-b05a-2c9f08d9d5af";
const notice = "48fae680-cc92-4451-911c-88d714cb7e10";
function session(sections: unknown) {
  const data: Record<string, unknown> = {
    investigators: { full_name: "Example" },
    funding_opportunities: { title: "Testing", opportunity_number: "TEST", guide_sections: sections },
    investigator_nih_grants: [{ project_title: "Award", is_contact_pi: false, project_num: "G23" }],
    investigator_publications: Array.from({ length: 101 }, (_, i) => ({ title: "Paper", pmid: i + 1 })),
    investigator_clinical_trials: [{ nct_id: "NCT001", title: "Research" }],
  };
  const from = (table: string) => {
    const result = { data: data[table], error: null };
    const query = {
      select: (fields: string) => {
        expect(fields).not.toMatch(/email|private|biosketch|notes|raw_json/);
        return query;
      },
      eq: (field: string, value: string) => {
        if (field === "identity_status") expect(value).toBe("verified");
        return query;
      },
      is: () => query,
      order: () => query,
      maybeSingle: async () => result,
      limit: async () => result,
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}
it("builds a scoped public dossier and discloses truncation", async () => {
  const x = await loadPair(
    session([
      {
        heading: "Sponsor",
        text: "Eligible applicants must provide a full description of the proposed community services project.",
      },
    ]),
    pi,
    notice,
  );
  expect(x.limited).toBe(true);
  expect(x.evidence.records.P100).toContain("PMID 100");
  expect(x.evidence.records.P101).toBeUndefined();
  expect(x.evidence.records.G1).toContain("not contact PI");
  expect(x.evidence.records.T1).toContain("NCT001");
  expect(x.evidence.case).toContain(pi);
});
it("stops before an incomplete notice or an unrecognized pair is scored", async () => {
  await expect(loadPair(session(null), pi, notice)).rejects.toThrow(/full announcement/);
  await expect(loadPair(session(null), "bogus", notice)).rejects.toThrow(/Invalid pair/);
});
