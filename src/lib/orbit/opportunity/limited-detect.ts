/**
 * Does a notice's own text limit how many applications one institution may
 * send? (Live map, trap 4.) Pure: stored text in, the sentence out.
 *
 * The app only knows a notice is a limited submission once a curator has
 * published an overlay for it. Until then nothing would ever suggest asking
 * the campus program. This reads the notice text already stored and returns
 * the sentence that sets a limit for each institution, so a person can read
 * it and decide. It never decides anything itself, and it proposes no date.
 *
 * It is strict on purpose. A missed sentence costs nothing new, because the
 * notice is treated as it is today. A wrong one sends someone to ask the
 * campus program about a notice that has no limit. So:
 *
 *   - the sentence must name a small number, a thing that is submitted, and
 *     an institution, in one sentence;
 *   - NIH's standard wording that an organization "may submit more than one
 *     application" is the opposite of a limit, and does not match;
 *   - a limit for each investigator ("one application per PD/PI") is not a
 *     limit for each institution, and does not match;
 *   - "at least two" is a floor, not a limit, and does not match.
 *
 * Order: the notice's own sections first, eligibility sections before the
 * rest, then the summary.
 */

export type LimitFinding = {
  /** The sentence that sets the limit, as the notice wrote it. A long one is cut around the limit. */
  sentence: string;
  /** Where it was found: the notice's stored sections, or its summary. */
  source: "notice" | "summary";
  /** The heading of the section it came from, when the text was sectioned. */
  heading: string | null;
};

const INSTITUTION = "(?:(?:applicant|eligible|sponsoring|nominating|home|domestic)\\s+)?(?:institution|organization|organisation|university|campus|school|college)";
const NUMBER = "(?:one|two|three|four|five|[1-5]|a\\s+single)";
const UNIT = "(?:applications?|proposals?|nominations?|nominees?|candidates?|submissions?|letters?\\s+of\\s+(?:intent|inquiry)|pre-?applications?|pre-?proposals?|concept\\s+(?:papers?|notes?)|applicants?|entries|entry)";
const BETWEEN = "(?:[\\w-]+\\s+){0,3}?";
const SUBMITS = "(?:submit|submits|nominate|nominates|put\\s+forward|puts\\s+forward|endorse|endorses|forward|forwards|limited\\s+to|restricted\\s+to)";

/** "Only one application per institution", "no more than two nominees from each university". */
const UNIT_THEN_SCOPE = new RegExp(
  `\\b(${NUMBER})\\s+${BETWEEN}${UNIT}\\b[^.;:]{0,90}?\\b(?:per|from\\s+(?:each|any(?:\\s+one)?|a\\s+single|one|a\\s+given|the\\s+same)|for\\s+each|by\\s+(?:each|any(?:\\s+one)?|a\\s+single))\\s+(?:[\\w-]+\\s+){0,2}?${INSTITUTION}\\b`,
  "gi",
);

/** "Each institution may submit only one application", "institutions are limited to two nominations". */
const SCOPE_THEN_UNIT = new RegExp(`\\b${INSTITUTION}s?\\b(?=[^.;:]{0,110}?\\b${SUBMITS}\\b)[^.;:]{0,110}?\\b(${NUMBER})\\s+${BETWEEN}${UNIT}\\b`, "gi");

/** The campus term itself. Sponsors seldom use it, and when they do it means this. */
const NAMED = /\blimited[-\s]submissions?\b/gi;

/** A limit for each person, not for each institution. */
const PER_PERSON = /\bper\s+(?:pd\/?pi|pi|principal\s+investigator|investigator|applicant|individual|person|faculty(?:\s+member)?|project\s+director|candidate|fellow|trainee)\b/i;
const NEGATION = /(?:\b(?:no|not|cannot|never|neither|nor)\b|n['’]t\b)[^.;:]{0,40}$/i;

const ABBREVIATION = /\b(e\.g|i\.e|U\.S|etc|vs|No|Dr|Inc|approx|Sec|Fig)\.(\s)/g;
const STOP = "\u0001";

/** Pure. The sentences of a block of text. Text is stored one paragraph or list item to a line. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    const guarded = line.replace(ABBREVIATION, (_m, word: string, space: string) => `${word}${STOP}${space}`);
    for (const part of guarded.split(/(?<=[.!?])["”’)]?\s+(?=[A-Z0-9“"(])/)) {
      const sentence = part.replaceAll(STOP, ".").replace(/\s+/g, " ").trim();
      if (sentence) out.push(sentence);
    }
  }
  return out;
}

/** Pure. Whether the number at `at` is a real upper limit: not "more than one" said as a permission, and not "at least two". */
function isLimit(sentence: string, at: number): boolean {
  const before = sentence.slice(Math.max(0, at - 80), at);
  if (/\b(?:at\s+least|a\s+minimum\s+of|minimum\s+of|or\s+more)\s*$/i.test(before)) return false;
  const more = /\bmore\s+than\s*$/i.exec(before);
  // "No more than one", "may not submit more than one": a limit. "May submit more than one": a permission.
  if (more) return NEGATION.test(before.slice(0, more.index));
  return true;
}

/** The number and the thing submitted, at the end of a scope-first match: where its number starts. */
const NUMBER_AT_END = new RegExp(`\\b${NUMBER}\\s+${BETWEEN}${UNIT}$`, "i");

/** Pure. Where in the sentence a limit for each institution is stated, or -1. */
function limitAt(sentence: string): number {
  for (const pattern of [UNIT_THEN_SCOPE, SCOPE_THEN_UNIT]) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(sentence); m; m = pattern.exec(sentence)) {
      // The unit-first pattern opens on its number; the scope-first one ends on it.
      const number = pattern === UNIT_THEN_SCOPE ? m.index : m.index + (NUMBER_AT_END.exec(m[0])?.index ?? 0);
      // "One application per investigator" inside the same clause makes it a limit for each person.
      if (PER_PERSON.test(sentence.slice(m.index, m.index + m[0].length + 40))) continue;
      if (isLimit(sentence, number)) return m.index;
    }
  }
  NAMED.lastIndex = 0;
  const named = NAMED.exec(sentence);
  if (named && !/\bnot\s+(?:a\s+|an\s+)?$/i.test(sentence.slice(0, named.index))) return named.index;
  return -1;
}

const MAX_SENTENCE = 320;

/** Pure. A long sentence cut to the part around the limit, on word boundaries. */
function around(sentence: string, at: number): string {
  if (sentence.length <= MAX_SENTENCE) return sentence;
  let from = Math.max(0, Math.min(at - 100, sentence.length - MAX_SENTENCE));
  if (from > 0) from = sentence.indexOf(" ", from) + 1;
  let to = Math.min(sentence.length, from + MAX_SENTENCE);
  if (to < sentence.length) to = sentence.lastIndexOf(" ", to);
  return `${from > 0 ? "… " : ""}${sentence.slice(from, to).trim()}${to < sentence.length ? " …" : ""}`;
}

/** Pure. The first sentence of `text` that limits applications for each institution, or null. */
export function findLimitSentence(text: string | null | undefined): string | null {
  if (!text?.trim()) return null;
  for (const sentence of sentencesOf(text)) {
    const at = limitAt(sentence);
    if (at >= 0) return around(sentence, at);
  }
  return null;
}

type Section = { section: string; heading: string | null; text: string };

/** Pure. The stored sections, whatever shape the column holds: rows without text are dropped. */
function sectionsOf(value: unknown): Section[] {
  if (!Array.isArray(value)) return [];
  const out: Section[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as { section?: unknown; heading?: unknown; text?: unknown };
    if (typeof r.text !== "string" || !r.text.trim()) continue;
    out.push({ section: typeof r.section === "string" ? r.section : "", heading: typeof r.heading === "string" && r.heading.trim() ? r.heading.trim() : null, text: r.text });
  }
  return out;
}

/**
 * Pure. What the notice's own words say about a limit for each institution.
 * `sections` is `funding_opportunities.guide_sections` as stored; `summary`
 * is the notice's description. Null when neither states one.
 */
export function detectInstitutionLimit(input: { sections: unknown; summary: string | null | undefined }): LimitFinding | null {
  const sections = sectionsOf(input.sections);
  // Eligibility is Section III of an NIH notice, and where a limit is stated. It is read first.
  const ordered = [...sections.filter((s) => /^III/i.test(s.section)), ...sections.filter((s) => !/^III/i.test(s.section))];
  for (const s of ordered) {
    const sentence = findLimitSentence(s.text);
    if (sentence) return { sentence, source: "notice", heading: s.heading };
  }
  const sentence = findLimitSentence(input.summary);
  return sentence ? { sentence, source: "summary", heading: null } : null;
}
