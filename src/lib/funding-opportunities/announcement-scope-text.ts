/**
 * The text an announcement's scope is assessed from, and its fingerprint.
 * Server only (it hashes with node's crypto); the decisions themselves are in
 * `announcement-scope.ts`.
 *
 * The document is the part of an announcement that says what it funds: its
 * stated purpose, everything in its description section (research
 * objectives, areas of interest, responsive and non-responsive topics), and
 * who may apply. Budget tables, form instructions, review criteria and
 * contacts say nothing about scope and are left out. A notice with no stored
 * announcement text is read from its synopsis, and the assessment is marked
 * as such.
 */
import { createHash } from "node:crypto";
import { withRoles, type SectionRole } from "@/lib/fit/profile/section-roles";

export type ScopeTextRow = {
  id: string;
  title: string | null;
  opportunity_number: string | null;
  agency: string | null;
  activity_code?: string | null;
  description: string | null;
  guide_sections: unknown;
};

type Section = { part: 1 | 2; section: string; heading: string; text: string; roles?: SectionRole[] };

/** What the description may run to. Longer ones are cut at a section boundary and the cut is stated. */
export const MAX_SCOPE_CHARS = 14_000;
const MAX_ELIGIBILITY_CHARS = 1_800;
const MAX_SYNOPSIS_CHARS = 8_000;

const SCOPE_ROLES = new Set<SectionRole>(["purpose", "objectives", "non_responsive", "synopsis", "team"]);

function sectionsOf(value: unknown): Section[] {
  if (!Array.isArray(value)) return [];
  return value.filter((s): s is Section => Boolean(s) && typeof s === "object" && typeof (s as Section).text === "string" && typeof (s as Section).heading === "string" && typeof (s as Section).section === "string");
}

const strip = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

export type ScopeDocument = {
  /** The text an assessor is given. */
  document: string;
  /** A fingerprint of the title and the whole of the scope text, before any cut. */
  textHash: string;
  read: "full_text" | "synopsis";
  /** How long the sponsor's own description of what it funds is, in characters. */
  scopeChars: number;
  truncated: boolean;
};

/** Pure. The document for one stored notice. */
export function scopeDocument(row: ScopeTextRow): ScopeDocument {
  const all = withRoles(sectionsOf(row.guide_sections));
  const scope = all.filter((s) => s.roles.some((r) => SCOPE_ROLES.has(r)) && s.text.trim());
  const eligibility = all.filter((s) => s.roles.includes("eligibility") && !scope.includes(s) && s.text.trim());
  const header = [`Title: ${row.title ?? ""}`, `Number: ${row.opportunity_number ?? "none"}`, `Sponsor: ${row.agency ?? "not named"}`, row.activity_code ? `Activity code: ${row.activity_code}` : null].filter(Boolean).join("\n");

  if (!scope.length) {
    const synopsis = strip(row.description ?? "");
    const cut = synopsis.length > MAX_SYNOPSIS_CHARS;
    return {
      document: `${header}\n\n[Only the sponsor's synopsis is on file for this notice.]\n\n## Synopsis\n${cut ? synopsis.slice(0, MAX_SYNOPSIS_CHARS) : synopsis}`,
      textHash: fingerprint(row.title, synopsis),
      read: "synopsis",
      scopeChars: synopsis.length,
      truncated: cut,
    };
  }

  const whole = scope.map((s) => `## ${s.heading}\n${s.text.trim()}`).join("\n\n");
  const parts: string[] = [];
  let size = 0;
  let truncated = false;
  for (const s of scope) {
    const block = `## ${s.heading}\n${s.text.trim()}`;
    if (size + block.length > MAX_SCOPE_CHARS) {
      const room = MAX_SCOPE_CHARS - size;
      // Keep the start of the section that does not fit, where it is long enough to say something.
      if (room > 600) parts.push(`${block.slice(0, room)}\n[This section continues in the announcement.]`);
      truncated = true;
      break;
    }
    parts.push(block);
    size += block.length;
  }
  if (truncated) parts.push("[The announcement's description continues beyond this point.]");
  const who = eligibility.map((s) => `## ${s.heading}\n${s.text.trim()}`).join("\n\n").slice(0, MAX_ELIGIBILITY_CHARS);
  return {
    document: [header, parts.join("\n\n"), who ? `# Who may apply\n${who}` : null].filter(Boolean).join("\n\n"),
    textHash: fingerprint(row.title, whole),
    read: "full_text",
    scopeChars: scope.reduce((n, s) => n + s.text.trim().length, 0),
    truncated,
  };
}

function fingerprint(title: string | null, text: string): string {
  return createHash("sha256").update(`${(title ?? "").trim()}\n${text.replace(/\s+/g, " ").trim()}`).digest("hex").slice(0, 32);
}
