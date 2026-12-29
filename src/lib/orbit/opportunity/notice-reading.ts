/**
 * What a notice's stored text says about money, length, who may lead, and
 * what it will turn away. Pure: `funding_opportunities.guide_sections` in,
 * facts out. No model is called and nothing is summarised: a fact is either a
 * number or a rule the text states in a form this file knows, or it is null.
 *
 * It is strict for the reason `limited-detect.ts` is. A missed fact shows as
 * "Not listed", and the reader opens the notice. A wrong one sends someone to
 * plan around a rule that is not there. So each reader looks only at the part
 * of the notice that sets the rule (the award rows, eligibility, the list of
 * what is not responsive), and the sentence itself is kept beside the fact.
 */
import { withRoles, type SectionRole } from "@/lib/fit/profile/section-roles";
import { sentencesOf } from "@/lib/orbit/opportunity/limited-detect";

export type NoticeReading = {
  /** `cap` is the largest amount the budget row names; null with `unlimited` when the row says there is no limit. */
  budget: { unlimited: boolean; cap: string | null; sentence: string } | null;
  /** The longest project period, in years. */
  period: { years: number; sentence: string } | null;
  /** The notice invites any qualified individual to lead, and its eligibility text names no career stage. */
  anyLead: boolean;
  /** The notice's own sentence on who may lead, where its eligibility text has one. Shown where `anyLead` does not settle it. */
  leadWords: string | null;
  /** The notice says one organization may send more than one application. */
  several: boolean;
  /** The notice says no part of the project may be based abroad. False also when the text does not say. */
  domesticOnly: boolean;
  /** What the notice says it will not review, in its own words. */
  turnedAway: string[];
  /** The notice lists more than is kept here, or lists it in a form that cannot be shown item by item. */
  turnedAwayMore: boolean;
  /** The parts of the notice that describe the research it wants: each heading, with its first sentence. */
  topics: Array<{ heading: string; text: string }>;
};

type Section = { part: 1 | 2; section: string; heading: string; text: string; roles: SectionRole[] };

function sectionsOf(value: unknown): Section[] {
  if (!Array.isArray(value)) return [];
  const kept = value.filter((s): s is Omit<Section, "roles"> => Boolean(s) && typeof s === "object" && typeof (s as Section).text === "string" && typeof (s as Section).heading === "string" && typeof (s as Section).section === "string");
  return withRoles(kept);
}

const YEARS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, s.lastIndexOf(" ", max)).replace(/[,;:]$/, "")}…`);

function budgetOf(sections: readonly Section[]): NoticeReading["budget"] {
  const row = sections.find((s) => s.roles.includes("award_info") && /^award budget$/i.test(s.heading.trim()));
  const sentence = row ? sentencesOf(row.text)[0] : undefined;
  if (!row || !sentence) return null;
  if (/\bbudgets?\s+(?:is|are)\s+not\s+limited\b/i.test(sentence)) return { unlimited: true, cap: null, sentence };
  // Amounts from the whole row: a notice can give one limit for most applicants and a lower one for some.
  const amounts = Array.from(row.text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)(\s*(?:million|M)\b)?/g)).map((m) => Number(m[1]!.replace(/,/g, "")) * (m[2] ? 1_000_000 : 1));
  if (!amounts.length || !/\b(?:limited|exceed|up to|maximum|no more than|cap)\b/i.test(row.text)) return null;
  return { unlimited: false, cap: `$${Math.max(...amounts).toLocaleString("en-US")}`, sentence: clip(row.text.replace(/\s+/g, " ").trim(), 240) };
}

function periodOf(sections: readonly Section[]): NoticeReading["period"] {
  const row = sections.find((s) => s.roles.includes("award_info") && /^award project period$/i.test(s.heading.trim()));
  for (const sentence of row ? sentencesOf(row.text) : []) {
    const m = /\b(?:maximum|total)\s+(?:(?:allowable|allowed)\s+)?project\s+period\b[^.]{0,60}?\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:\(\d+\)\s*)?years?\b/i.exec(sentence) ?? /\bproject\s+period\b[^.]{0,60}?\b(?:may\s+not\s+exceed|cannot\s+exceed|up\s+to)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:\(\d+\)\s*)?years?\b/i.exec(sentence);
    const years = m ? (YEARS[m[1]!.toLowerCase()] ?? Number(m[1])) : NaN;
    if (Number.isFinite(years) && years > 0 && years <= 10) return { years, sentence };
  }
  return null;
}

const STAGE = /\b(?:early[-\s]stage|new\s+investigators?|ESIs?|career\s+development|mentor(?:ed|s)?|trainees?|postdoctoral|fellows?|independent\s+(?:faculty|position|appointment))\b/i;

const LEAD_ROLE = /\b(?:PD\/PIs?|PIs?|program\s+directors?|project\s+directors?|principal\s+investigators?|lead\s+investigators?|individual(?:\(s\)|s)?\s+with\s+the\s+skills)\b/i;

function leadWordsOf(eligibility: readonly Section[]): string | null {
  const ordered = [...eligibility.filter((s) => /eligible\s+individuals/i.test(s.heading)), ...eligibility.filter((s) => !/eligible\s+individuals/i.test(s.heading))];
  for (const s of ordered) {
    const sentence = sentencesOf(s.text).map((x) => x.replace(/^[-•*]\s*/, "")).find((x) => x.length >= 40 && !x.endsWith(":") && LEAD_ROLE.test(x));
    if (sentence) return clip(sentence, 300);
  }
  return null;
}

const LIST_INTRO = /(?:not\s+(?:be\s+)?(?:considered\s+)?responsive|non-?responsive)[^\n]*$|will\s+not\s+be\s+reviewed[^\n]*$/i;
/** A line that starts something else: another list, or a pointer elsewhere. */
const LIST_END = /^(?:alternative|note\b|applicants?\s+(?:are|should|who)|investigators?\s+(?:are|should)|for\s+(?:more|further)|see\b|please\b)/i;
const MAX_TURNED_AWAY = 8;

/** The items under "not responsive", in the section that carries the list or wherever a section introduces one. */
function turnedAwayOf(sections: readonly Section[]): { items: string[]; more: boolean } {
  const ordered = [...sections.filter((s) => s.roles.includes("non_responsive")), ...sections.filter((s) => s.roles.includes("objectives"))];
  for (const s of ordered) {
    const lines = s.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const at = lines.findIndex((l) => !/^[-•*]/.test(l) && LIST_INTRO.test(l) && /[:.]$/.test(l));
    if (at < 0) continue;
    const items: string[] = [];
    let nested = false;
    let bulleted: boolean | null = null;
    for (const line of lines.slice(at + 1)) {
      const isBullet = /^[-•*]\s*/.test(line);
      bulleted ??= isBullet;
      if (isBullet !== bulleted || LIST_END.test(line)) break;
      // The same sentence closes every item on some notices, and the heading above the list already says it.
      const item = line.replace(/^[-•*]\s*/, "").replace(/\s+will\s+not\s+be\s+considered\s+responsive(?:\s+to\s+this\s+[^.]*)?\.?$/i, "").trim();
      if (item.length < 12) continue;
      // "Applications proposing any of these planning tasks:" heads a list of its own. The stored text does not say where that one ends, so an item under it cannot be told from one beside it.
      if (/:$/.test(item)) nested = true;
      items.push(clip(item, 260));
      if (!bulleted && items.length >= MAX_TURNED_AWAY) break;
    }
    if (nested) return { items: [], more: true };
    if (items.length) return { items: items.slice(0, MAX_TURNED_AWAY), more: items.length > MAX_TURNED_AWAY };
  }
  return { items: [], more: false };
}

/** Headings that carry the setting and not the request. */
const NOT_A_TOPIC = /^section\s+i\b|background|introduction|rationale|overview|purpose|review|definitions?|resources?|policy|policies|contact|governance|award administration|data\s+(?:sharing|management)|references?/i;

function topicsOf(sections: readonly Section[]): NoticeReading["topics"] {
  return sections
    .filter((s) => s.section === "I" && s.roles.includes("objectives") && !NOT_A_TOPIC.test(s.heading.trim()))
    .flatMap((s) => {
      const opening = (sentencesOf(s.text)[0] ?? "").replace(/^[-•*]\s*/, "");
      return opening.length >= 40 && !opening.endsWith(":") ? [{ heading: s.heading.trim().replace(/[:.]$/, ""), text: clip(opening, 300) }] : [];
    })
    .slice(0, 5);
}

/** Pure. What the stored text says, or null when there is no sectioned text to read. */
export function readNotice(value: unknown): NoticeReading | null {
  const sections = sectionsOf(value);
  if (!sections.length) return null;
  const eligibility = sections.filter((s) => s.roles.includes("eligibility"));
  const words = eligibility.map((s) => s.text).join("\n");
  const turned = turnedAwayOf(sections);
  return {
    budget: budgetOf(sections),
    period: periodOf(sections),
    anyLead: /\bany\s+individual(?:\(s\)|s)?\s+with\s+the\s+skills\b/i.test(words) && !STAGE.test(words),
    leadWords: leadWordsOf(eligibility),
    several: /\bmay\s+submit\s+more\s+than\s+one\s+application\b/i.test(words),
    domesticOnly: /foreign\s+components?[^.]{0,80}\bare\s+not\s+allowed/i.test(words),
    turnedAway: turned.items,
    turnedAwayMore: turned.more,
    topics: topicsOf(sections),
  };
}
