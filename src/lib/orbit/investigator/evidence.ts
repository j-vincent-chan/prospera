/**
 * The evidence behind one of a person's own matches, as they may read it
 * (owner's decision, 2026-12-31). Pure, and it imports nothing.
 *
 * The office's Evidence panel shows a plain-English reading of the stored
 * assessment. Of that reading the person is shown the reasons for the match
 * and nothing else: for each one, the notice's own words, what their records
 * show for them, and which records those are.
 *
 * What is deliberately not taken, and so cannot be shown: the grade, the
 * answer and the summary (both weigh the match), what holds the match back,
 * what would raise or lower it, and what the office is advised to ask or do.
 * `ownEvidence` is handed the reasons alone, so none of those reach it.
 *
 * A reason was written for the office, so it speaks of the person by name.
 * The page says so. Nothing here rewrites a sentence.
 */

export type OwnEvidenceRecord = { title: string; meta: string | null; kindWord: string };

/** One reason: a plain claim, what stands behind it, the notice's own words, and the person's records it rests on. */
export type OwnEvidencePoint = { head: string; text: string; quote: string | null; records: OwnEvidenceRecord[] };

export type OwnEvidence = { points: OwnEvidencePoint[] };

/** One reason as the stored reading holds it. */
export type ReasonInput = { head: string; text: string; record_ids: readonly string[]; notice_quote: string };

/** `?evidence=1` on an opportunity's page opens the reasons as the page arrives. */
export const EVIDENCE_PARAM = "evidence";
/** Where the reasons sit on that page. */
export const EVIDENCE_ANCHOR = "me-evidence";

/** The most reasons a reading holds, and so the most shown. */
export const MAX_POINTS = 4;

/** The office's own labels for a grade. A reading is written without them; a reason that has one all the same is left out. */
const GRADE_WORDS = /\b(close fit|worth checking|possible lead|ruled out|strong fit|moderate fit|exploratory|poor fit)\b/i;

const ROLE: Record<string, string> = {
  first: "First author",
  last: "Senior author",
  middle: "Co-author",
  "sole author": "Sole author",
  "consortium member": "Consortium member",
  "contact pi": "Lead investigator",
  pi: "Lead investigator",
  principal_investigator: "Principal investigator",
};

const YEARS = /^\d{4}(\s*[–-]\s*(\d{4}|present))?$/i;
const NUMBER = /^(PMID\s*\d+|NCT\d{6,}|[A-Z0-9]{1,3}\d{2}[A-Z]{2}\d{5,6}\S*)$/i;

/**
 * Pure. One cited record, from the line stored with the assessment:
 * "2015 | Title. | first | PMID 1" for a paper, "2021–2025 | Title | R01AI016071 | contact PI"
 * for an award, "NCT01 | Title | principal_investigator" for a study. A line
 * in no such form is shown whole, as its own title.
 */
export function recordOf(id: string, line: string): OwnEvidenceRecord {
  const parts = line.split("|").map((s) => s.trim()).filter(Boolean);
  const paper = /^P\d/i.test(id) || /\bPMID\b/i.test(line);
  const trial = !paper && (/^T\d/i.test(id) || /\bNCT\d{6,}/.test(line));
  const kindWord = paper ? "Paper" : trial ? "Trial" : /^G\d/i.test(id) || parts.length > 2 ? "Award" : "Record";
  if (parts.length < 2) return { title: line.trim(), meta: null, kindWord };
  const years = parts.find((p) => YEARS.test(p)) ?? null;
  const number = parts.find((p) => NUMBER.test(p)) ?? null;
  const role = parts.find((p) => p !== years && p !== number && (ROLE[p.toLowerCase()] != null || (p.length <= 28 && !/\s\S+\s\S+\s/.test(p) && /^[a-z_ ]+$/.test(p)))) ?? null;
  const rest = parts.filter((p) => p !== years && p !== number && p !== role);
  const title = rest.sort((a, b) => b.length - a.length)[0] ?? line.trim();
  const roleWord = role ? (ROLE[role.toLowerCase()] ?? role.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())) : null;
  // A paper's own number says nothing to its author; an award's or a study's is how they know it.
  const shownNumber = number && !/^PMID/i.test(number) ? number : null;
  const meta = [years, roleWord, shownNumber].filter(Boolean).join(" · ") || null;
  return { title, meta, kindWord };
}

/**
 * Pure. The reasons for one match, for the person the match is about.
 *
 * `reasons` are the reading's reasons and only those. `{first}` and `{name}`
 * are where the reading leaves the person's name out. A reason that still
 * carries a placeholder, or one of the office's words for a grade, is left
 * out whole. Null where nothing is left to show.
 */
export function ownEvidence(reasons: readonly ReasonInput[], who: { name: string; first: string }, records: Readonly<Record<string, OwnEvidenceRecord>>): OwnEvidence | null {
  const fill = (s: string) => s.replace(/\{first\}/g, who.first).replace(/\{name\}/g, who.name).trim();
  const points: OwnEvidencePoint[] = [];
  for (const r of reasons.slice(0, MAX_POINTS)) {
    const head = fill(r.head);
    const text = fill(r.text);
    if (!head || !text || /[{}]/.test(`${head} ${text}`) || GRADE_WORDS.test(`${head} ${text}`)) continue;
    const quote = r.notice_quote.trim().replace(/^[“"]|[”"]$/g, "");
    points.push({ head, text, quote: quote || null, records: r.record_ids.flatMap((id) => (records[id] ? [records[id]!] : [])) });
  }
  return points.length ? { points } : null;
}
