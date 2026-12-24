/**
 * What a search in plain words means (spec §3). Pure: words in, filters and
 * topic words out. No Supabase, no clock: the caller passes today.
 *
 * "R01 for Maya due before March" becomes three filters a person can see and
 * remove. Whatever is left is the topic. Each filter remembers the words it
 * came from (`raw`), so removing the filter removes those words.
 *
 * The parser never guesses beyond what it is told exists:
 *
 *   - a mechanism (R01) or a sponsor (NIH, NIAID) is a filter only when the
 *     catalog holds one, so "IL17" or "P53" stays a topic word;
 *   - a person is a filter only when the directory holds exactly one person
 *     of that name. A full name is enough. A first or last name alone needs
 *     "for" in front. When more words follow it, the name must also be a
 *     word no notice uses, because a directory has people called Long, Young
 *     and Bell, and "for long covid" is not about one of them. A name several
 *     people share is reported as unsure, not guessed.
 *
 * Filters of the same kind widen the search (R01 or R21). Filters of
 * different kinds narrow it. That is `group`.
 */
import { addDays, shortDate } from "@/lib/orbit/dates";
import { STOP_WORDS } from "@/lib/orbit/search/topic";

export type SearchPerson = { id: string; fullName: string; firstName: string; lastName: string };

/** What the catalog holds, so a word is only read as a mechanism or a sponsor when one exists. */
export type SearchFacets = {
  /** Activity codes, upper case: "R01". */
  mechanisms: ReadonlySet<string>;
  /** Sponsors as shown, with the case they are shown in: "NIH", "DoD". */
  sponsors: ReadonlySet<string>;
  /** NIH institutes, upper case: "NIAID". */
  institutes: ReadonlySet<string>;
};

export type SearchFilter = {
  /** What the chip says. */
  label: string;
  /** The words this came from, as typed (lower case). Removing the filter removes them. */
  raw: string;
  /** Filters that share a group widen the search; different groups narrow it. */
  group: string;
} & (
  | { kind: "due"; /** Inclusive. */ from: string | null; /** Exclusive. */ before: string | null }
  | { kind: "amount"; min: number | null; max: number | null }
  | { kind: "limited" }
  | { kind: "letter" }
  | { kind: "early" }
  | { kind: "no_trial" }
  /** Sponsor lists it as open, and Prospera cannot say it is actionable: its dates need checking, or no date is ahead. */
  | { kind: "standing"; standing: "verify" | "not_actionable" }
  | { kind: "mechanism"; code: string }
  | { kind: "sponsor"; sponsor: string }
  | { kind: "institute"; institute: string }
  | { kind: "foundations" }
  | { kind: "person"; personId: string; name: string }
);

/** Words that named several people, so none was chosen. */
export type UnsureName = { words: string; people: SearchPerson[] };

export type ParsedSearch = {
  filters: SearchFilter[];
  /** The topic: what is left once the filters are taken out, without filler words. */
  words: string[];
  unsure: UnsureName[];
};

export type ParseContext = {
  today: string;
  facets: SearchFacets;
  /** The directory. Empty where people are not searched. */
  people: readonly SearchPerson[];
  /** Whether any notice uses this word. Lets "for Maya islet repair" name a person while "for long covid" does not. Without it, a single name counts only as the last thing said. */
  isCatalogWord?: (word: string) => boolean;
};

export const EMPTY_FACETS: SearchFacets = { mechanisms: new Set(), sponsors: new Set(), institutes: new Set() };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** "due", "closing" or "deadline" in front of a date changes nothing, and is taken out with it. */
const DUE_WORD = "(?:(?:due|closing|deadline)\\s+)?";

/** Other names a sponsor goes by. The sponsor's own name, as the catalog shows it, always works. */
const SPONSOR_ALIASES: ReadonlyArray<readonly [pattern: string, sponsor: string]> = [
  ["national institutes of health", "NIH"],
  ["national science foundation", "NSF"],
  ["cdmrp|defense|department of defense", "DoD"],
  ["centers for disease control", "CDC"],
];

/**
 * Pure. Whether a sponsor's name can be read out of a search without
 * mistaking a topic for it: an acronym (NIH, DoD, HRSA) or a name of several
 * words. A sponsor shown as one ordinary word ("Education") is not read from
 * that word alone, because the word is far more often the topic.
 */
export function sponsorIsNameable(name: string): boolean {
  const n = name.trim();
  if (/\s/.test(n)) return n.length > 5;
  return /^[A-Za-z&-]{2,8}$/.test(n) && (n.match(/[A-Z]/g)?.length ?? 0) >= 2 && !STOP_WORDS.has(n.toLowerCase());
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Pure. Lower case, straight apostrophes, no accents: how a name is compared. */
export function nameKey(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/’/g, "'").replace(/[^a-z' -]+/g, " ").replace(/\s+/g, " ").trim();
}

type Month = { index: number; first: string };

/**
 * Pure. The month a word names, as the one that is current or comes next:
 * in December, "March" is next March and "December" is this one.
 */
function monthOf(word: string, today: string): Month {
  const index = MONTHS.findIndex((m) => m.startsWith(word.slice(0, 3)));
  const year = Number(today.slice(0, 4)) + (index + 1 >= Number(today.slice(5, 7)) ? 0 : 1);
  return { index, first: `${year}-${String(index + 1).padStart(2, "0")}-01` };
}
const monthAfter = (m: Month): string => new Date(Date.UTC(Number(m.first.slice(0, 4)), m.index + 1, 1)).toISOString().slice(0, 10);
const monthName = (m: Month): string => capital(MONTHS[m.index]!);

/** A filter before the words it came from are attached. Written out so each kind keeps its own fields. */
type Found = SearchFilter extends infer F ? (F extends SearchFilter ? Omit<F, "raw"> : never) : never;

/** The directory, by the ways a person can be named. */
function nameIndex(people: readonly SearchPerson[]) {
  const full = new Map<string, SearchPerson[]>();
  const single = new Map<string, SearchPerson[]>();
  const add = (map: Map<string, SearchPerson[]>, key: string, p: SearchPerson) => {
    if (!key) return;
    const have = map.get(key);
    if (!have) map.set(key, [p]);
    else if (!have.includes(p)) have.push(p);
  };
  for (const p of people) {
    const first = nameKey(p.firstName);
    const last = nameKey(p.lastName);
    add(full, nameKey(p.fullName), p);
    if (first && last) add(full, `${first} ${last}`, p);
    if (first && last) add(full, `${first.split(" ")[0]} ${last}`, p);
    add(single, first, p);
    add(single, first.split(" ")[0] ?? "", p);
    add(single, last, p);
  }
  return { full, single };
}

/** Pure. See the file comment. */
export function parseSearch(query: string, ctx: ParseContext): ParsedSearch {
  const filters: SearchFilter[] = [];
  const unsure: UnsureName[] = [];
  let s = ` ${query.toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim()} `;

  /** Takes the first match out of the query when `read` makes a filter of it. Returns whether it did. */
  const take = (re: RegExp, read: (m: RegExpMatchArray) => Found | null): boolean => {
    const m = s.match(re);
    if (!m) return false;
    const found = read(m);
    if (!found) return false;
    filters.push({ ...found, raw: m[0].trim() } as SearchFilter);
    s = s.replace(m[0], " ");
    return true;
  };

  // Dates. Each is one filter, so two dates narrow the search.
  take(new RegExp(`\\s${DUE_WORD}(?:in |within )?(?:the )?next\\s+(\\d+)?\\s*(day|week|month)s?\\s`), (m) => {
    const days = (Number(m[1]) || 1) * { day: 1, week: 7, month: 30 }[m[2] as "day" | "week" | "month"];
    const until = addDays(ctx.today, days);
    return { kind: "due", label: `Due by ${shortDate(until)}`, group: "due-next", from: null, before: addDays(until, 1) };
  });
  take(new RegExp(`\\s${DUE_WORD}before\\s+${MONTH_RE}\\s`), (m) => {
    let month = monthOf(m[1]!, ctx.today);
    // "Before March", said in March, is about next March.
    if (month.first <= ctx.today) month = { index: month.index, first: `${Number(month.first.slice(0, 4)) + 1}${month.first.slice(4)}` };
    return { kind: "due", label: `Due before ${monthName(month)}`, group: "due-before", from: null, before: month.first };
  });
  take(new RegExp(`\\s${DUE_WORD}(?:by|until)\\s+(?:the end of )?${MONTH_RE}\\s`), (m) => {
    const month = monthOf(m[1]!, ctx.today);
    return { kind: "due", label: `Due by the end of ${monthName(month)}`, group: "due-by", from: null, before: monthAfter(month) };
  });
  take(new RegExp(`\\s${DUE_WORD}(?:after|from)\\s+${MONTH_RE}\\s`), (m) => {
    const month = monthOf(m[1]!, ctx.today);
    return { kind: "due", label: `Due after ${monthName(month)}`, group: "due-after", from: monthAfter(month), before: null };
  });
  take(new RegExp(`\\s(?:(?:due|closing)(?: in)?|in)\\s+${MONTH_RE}\\s|^\\s*${MONTH_RE}\\s*$`), (m) => {
    const month = monthOf((m[1] ?? m[2])!, ctx.today);
    return { kind: "due", label: `Due in ${monthName(month)}`, group: "due-in", from: month.first, before: monthAfter(month) };
  });

  // An amount needs a dollar sign, a unit or at least four digits: "over 65" is about age. A floor and a ceiling can both be given.
  const amount = (side: "min" | "max") => {
    const words = side === "min" ? "over|above|at least|more than|>" : "under|below|less than|up to|<";
    return take(new RegExp(`\\s(?:${words})\\s*(\\$?)\\s*(\\d[\\d,.]*)\\s*(k|m|million|thousand)?(?:\\s*(?:a|per)\\s*year)?\\s`), (m) => {
      const value = parseFloat(m[2]!.replace(/,/g, "")) * ({ k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 }[m[3] ?? ""] ?? 1);
      if (!Number.isFinite(value) || (!m[1] && !m[3] && value < 1000)) return null;
      const shown = `$${value.toLocaleString("en-US")}`;
      return side === "min" ? { kind: "amount", label: `At least ${shown}`, group: "amount-min", min: value, max: null } : { kind: "amount", label: `Up to ${shown}`, group: "amount-max", min: null, max: value };
    });
  };
  amount("min");
  amount("max");

  take(/\s(limited submissions?|one per institution)\s/, () => ({ kind: "limited", label: "One per institution", group: "limited" }));
  take(/\s(letters? of intent|letter first|concept notes?|loi)\s/, () => ({ kind: "letter", label: "Letter first", group: "letter" }));
  take(/\s(early[- ](?:career|stage)(?: investigators?| faculty| awards?)?|new investigators?|junior faculty)\s/, () => ({ kind: "early", label: "Early-career", group: "early" }));
  take(/\s(no clinical trials?|without an? clinical trial)\s/, () => ({ kind: "no_trial", label: "No clinical trial", group: "no_trial" }));
  take(/\s(dates? (?:needs?|needing|to) (?:check(?:ing)?|verif(?:y|ying|ication))|needs? (?:checking|verification|verifying)|check dates?|to verify)\s/, () => ({ kind: "standing", label: "Dates need checking", group: "standing", standing: "verify" }));
  take(/\s(not actionable|no dates? ahead|not accepting(?: applications)?)\s/, () => ({ kind: "standing", label: "Not actionable now", group: "standing", standing: "not_actionable" }));

  // Mechanisms: every code the catalog holds. One the catalog does not hold stays a topic word.
  for (const m of Array.from(s.matchAll(/(?<=\s)([a-z]{1,2}\d{2})s?(?=\s)/g))) {
    const code = m[1]!.toUpperCase();
    if (!ctx.facets.mechanisms.has(code) || filters.some((f) => f.kind === "mechanism" && f.code === code)) continue;
    take(new RegExp(`\\s${escapeRe(m[0])}\\s`), () => ({ kind: "mechanism", label: code, group: "mechanism", code }));
  }

  // Sponsors and NIH institutes: the names the catalog shows, longest first, then the aliases.
  const takeSponsor = (pattern: string, found: Found) => take(new RegExp(`\\s(?:from )?(?:${pattern})\\s`), () => found);
  const named = (label: string) => filters.some((f) => (f.kind === "sponsor" && f.sponsor === label) || (f.kind === "institute" && f.institute === label));
  const sponsors = Array.from(ctx.facets.sponsors).filter(sponsorIsNameable).sort((a, b) => b.length - a.length || a.localeCompare(b));
  for (const sponsor of sponsors) if (!named(sponsor)) takeSponsor(escapeRe(sponsor.toLowerCase()), { kind: "sponsor", label: sponsor, group: "sponsor", sponsor });
  for (const [pattern, sponsor] of SPONSOR_ALIASES) if (ctx.facets.sponsors.has(sponsor) && !named(sponsor)) takeSponsor(pattern, { kind: "sponsor", label: sponsor, group: "sponsor", sponsor });
  for (const institute of Array.from(ctx.facets.institutes).sort((a, b) => b.length - a.length)) {
    if (institute.length > 1 && !named(institute)) takeSponsor(escapeRe(institute.toLowerCase()), { kind: "institute", label: institute, group: "sponsor", institute });
  }
  take(/\s(foundations?(?: and societies)?|private funders?)\s/, () => ({ kind: "foundations", label: "Foundations and societies", group: "sponsor" }));

  // People.
  if (ctx.people.length) {
    const names = nameIndex(ctx.people);
    const tokens = () => Array.from(s.matchAll(/\S+/g)).map((m) => ({ text: m[0], at: m.index ?? 0 }));
    const keyOf = (words: Array<{ text: string }>) => nameKey(words.map((w) => w.text.replace(/'s$/, "")).join(" "));
    const found = (p: SearchPerson): Found => ({ kind: "person", label: `In range for ${p.fullName}`, group: `person-${p.id}`, personId: p.id, name: p.fullName });
    const cut = (from: number, to: number, filter: Found | null) => {
      const raw = s.slice(from, to).trim();
      if (filter) filters.push({ ...filter, raw } as SearchFilter);
      s = `${s.slice(0, from)} ${s.slice(to)}`;
    };
    // Bounded: each pass takes at most one name out.
    for (let pass = 0; pass < 4; pass++) {
      const list = tokens();
      let took = false;
      for (let i = 0; i < list.length && !took; i++) {
        const lead = /^(for|suits?)$/.test(list[i]!.text);
        // A full name: two to four words, with or without "for".
        for (let len = 4; len >= 2 && !took; len--) {
          const start = lead ? i + 1 : i;
          const words = list.slice(start, start + len);
          if (words.length < len) continue;
          const people = names.full.get(keyOf(words));
          if (!people) continue;
          const end = words[len - 1]!.at + words[len - 1]!.text.length;
          if (people.length === 1) cut(list[i]!.at, end, found(people[0]!));
          else {
            unsure.push({ words: s.slice(list[i]!.at, end).trim(), people });
            cut(list[i]!.at, end, null);
          }
          took = true;
        }
        // A first or last name alone: only after "for", and either as the last thing said or as a word no notice uses.
        if (!took && lead && i + 1 < list.length) {
          const word = list[i + 1]!;
          const key = keyOf([word]);
          const people = i + 2 === list.length || (ctx.isCatalogWord && !ctx.isCatalogWord(key)) ? names.single.get(key) : undefined;
          if (people) {
            const end = word.at + word.text.length;
            if (people.length === 1) cut(list[i]!.at, end, found(people[0]!));
            else {
              unsure.push({ words: s.slice(list[i]!.at, end).trim(), people });
              cut(list[i]!.at, end, null);
            }
            took = true;
          }
        }
      }
      if (!took) break;
    }
  }

  const words = Array.from(
    new Set(
      s
        .replace(/[^\p{L}\p{N}' -]/gu, " ")
        .split(/[\s-]+/)
        .filter((w) => w && !STOP_WORDS.has(w) && (w.length > 1 || /\d/.test(w))),
    ),
  );
  return { filters, words, unsure };
}

export { withoutFilter } from "@/lib/orbit/search/query";
