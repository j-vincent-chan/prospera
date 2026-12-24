import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadAtlasPublicRecords } from "@/lib/atlas-share/fit-records";
import { loadFitEvidenceSource } from "../evidence-source";
import { dossier } from "./evidence";

// The caller has checked team membership. Use the session client and public fields only.
export async function loadPair(db: SupabaseClient, investigator: string, opportunity: string) {
  if (!z.uuid().safeParse(investigator).success || !z.uuid().safeParse(opportunity).success)
    throw Error("Invalid pair.");
  const [pi, notice, { records, limited }] = await Promise.all([
    db.from("investigators").select("full_name").eq("id", investigator).is("archived_at", null).maybeSingle(),
    db
      .from("funding_catalog")
      .select(
        "title, opportunity_number, guide_sections, status, forecasted, current_due, availability, window_reason, expiration_date",
      )
      .eq("id", opportunity)
      .maybeSingle(),
    loadPublicRecords(db, investigator),
  ]);
  if ([pi, notice].some((r) => r.error) || !pi.data || !notice.data)
    throw Error("Pair data unavailable. Check team access or import a public evidence file.");
  const sections = z
    .array(z.object({ heading: z.string(), text: z.string() }))
    .safeParse(notice.data.guide_sections);
  if (!sections.success || !sections.data.some((x) => x.text.trim()))
    throw Error("A full announcement is needed. Import a public evidence file with the sponsor text.");
  if (!Object.keys(records).length) throw Error("No verified public records were found.");
  return {
    name: String(pi.data.full_name),
    availability: {
      status: notice.data.status,
      forecasted: notice.data.forecasted,
      close_date: notice.data.current_due,
      availability: notice.data.availability,
      window_reason: notice.data.window_reason,
      expiration: notice.data.expiration_date,
    },
    limited,
    evidence: dossier.parse({
      case: "F" + investigator + "-" + opportunity,
      title: notice.data.title,
      notice: notice.data.opportunity_number,
      records,
      sponsor_document: sections.data.map((s) => s.heading + "\n" + s.text).join("\n\n"),
    }),
  };
}

// Where the records come from is one setting for the whole database (see ../evidence-source).
// The shape is the same either way: keys P1.., G1.., T1.., one line of text each.
export async function loadPublicRecords(db: SupabaseClient, investigator: string) {
  if ((await loadFitEvidenceSource(db)) === "atlas") return loadAtlasPublicRecords(db, investigator);
  return loadProsperaPublicRecords(db, investigator);
}

/** The records from Prospera's own evidence tables, whatever the setting says. Grading calls `loadPublicRecords`. */
export async function loadProsperaPublicRecords(db: SupabaseClient, investigator: string) {
  const [pubs, grants, trials] = await Promise.all([
    db
      .from("investigator_publications")
      .select("title, publication_date, pmid, author_position")
      .eq("investigator_id", investigator)
      .eq("identity_status", "verified")
      .order("publication_date", { ascending: false, nullsFirst: false })
      .order("pmid")
      .limit(101),
    db
      .from("investigator_nih_grants")
      .select("project_title, project_num, fiscal_year, is_contact_pi")
      .eq("investigator_id", investigator)
      .eq("identity_status", "verified")
      .order("fiscal_year", { ascending: false })
      .order("project_num")
      .limit(51),
    db
      .from("investigator_clinical_trials")
      .select("title, nct_id, investigator_role")
      .eq("investigator_id", investigator)
      .eq("identity_status", "verified")
      .order("nct_id")
      .limit(51),
  ]);
  if ([pubs, grants, trials].some((r) => r.error)) throw Error("Public records unavailable.");
  const records: Record<string, string> = {};
  const add = (key: string, values: unknown[]) => {
    const value = values.filter((v) => v != null && v !== "").join(" | ");
    if (value) records[key] = value;
  };
  pubs.data
    ?.slice(0, 100)
    .forEach((p, i) =>
      add("P" + (i + 1), [p.publication_date, p.title, p.author_position, p.pmid ? "PMID " + p.pmid : null]),
    );
  grants.data
    ?.slice(0, 50)
    .forEach((g, i) =>
      add("G" + (i + 1), [
        g.fiscal_year,
        g.project_title,
        g.project_num,
        g.is_contact_pi === true
          ? "contact PI"
          : g.is_contact_pi === false
            ? "not contact PI"
            : "role unknown",
      ]),
    );
  trials.data?.slice(0, 50).forEach((t, i) => add("T" + (i + 1), [t.nct_id, t.title, t.investigator_role]));
  return {
    records,
    limited:
      (pubs.data?.length ?? 0) > 100 || (grants.data?.length ?? 0) > 50 || (trials.data?.length ?? 0) > 50,
  };
}
