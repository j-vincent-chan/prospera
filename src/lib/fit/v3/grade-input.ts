import { dossier, type Dossier } from "../v2/evidence";
import { instructions } from "./prompt";
import { tokenFor } from "./review";

export function announcementText(sections: unknown) {
  if (
    !Array.isArray(sections) ||
    !sections.every((s) => typeof s?.heading === "string" && typeof s.text === "string") ||
    !sections.some((s) => s.text.trim())
  )
    return null;
  const value = sections
    .map((s) => s.heading + "\n" + s.text)
    .join("\n\n")
    .trim();
  return value.length >= 80 && value.length <= 2000000 ? value : null;
}

/** Identical public input and fingerprint for new candidates and historical checks. */
export async function directInput(
  p: { id: string; records: Record<string, string> },
  n: Omit<Dossier, "case" | "records"> & { id: string },
) {
  const evidence = dossier.parse({
    case: "F" + p.id + "-" + n.id,
    title: n.title,
    notice: n.notice,
    sponsor_document: n.sponsor_document,
    records: p.records,
  });
  const token = await tokenFor({ mode: "direct", dossier: evidence }, instructions("direct"));
  return { evidence, token };
}
