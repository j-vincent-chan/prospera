/**
 * Asking for a theme's write-up and checking the reply
 * (`theme-writeups.ts` says what a write-up is and why it can be trusted).
 * Pure: no database, no network, no model. A model's reply comes in as text.
 * Used by `scripts/theme-writeups.ts` only, never by a page.
 *
 * A request holds no person's name: a theme's name, its subjects, and
 * published titles and abstracts.
 */
import { createHash } from "node:crypto";
import { OVERVIEW, sentencesOf } from "@/lib/orbit/people/research-overview";
import { WRITEUP_FINDINGS, WRITEUP_QUESTIONS, writeupKey, type ThemeWriteup, type WrittenFinding, type WrittenQuestion } from "@/lib/orbit/people/theme-writeups";

/** The version of the instructions below. Change it whenever `INSTRUCTIONS` or a check changes. */
export const WRITEUP_PROTOCOL = "theme-writeup.2";

/** The version of the instructions for the Research overview (`research-overview.ts`), asked for in the same chat. Change it whenever `OVERVIEW_INSTRUCTIONS` or a check on the overview changes. The themes' instructions and the request's code do not change with it, so a reply written before the overview was asked for still answers its request. */
export const OVERVIEW_PROTOCOL = "research-overview.2";

/** How many abstracts a theme's request carries at most, and how much of each. */
export const WRITEUP_ABSTRACTS = 10;
export const WRITEUP_ABSTRACT_CHARS = 2400;
/** How many of a theme's titles a request lists at most, the ones the person led first. */
export const WRITEUP_TITLES = 80;

/** Words a profile must not use about anyone's work unless a person chose them. "Breakthrough infections" is the medical term and is left alone. */
const PRAISE = /\b(novel|groundbreaking|ground-breaking|pioneer(?:ing|ed|s)?|landmark|seminal|world-leading|world-class|cutting-edge|breakthrough(?!\s+(?:[a-z-]+\s+){0,2}(?:infections?|cases?|disease|bleeding|pain|seizures?))|revolution(?:ary|ized|ised)|first-ever|renowned|leading expert|state-of-the-art)\b/i;
/**
 * A sentence is about the work, never about a person. "The group" is left alone: in a study it is the treated group, the control group.
 * So is "the laboratory" as a place ("grown in the laboratory", "the laboratory reference test"); it counts only where it acts ("the lab showed", "the lab's"), and not after "in" ("experiments in the laboratory found").
 */
const PERSON = /\b(the (?:investigators?|researchers?|scientists?|authors?|pi)|(?<!\bin )the (?:lab|laboratory)(?:['’]s|\s+(?:has|had|have|found|finds|showed|shows|demonstrated|developed|develops|reported|reports|studies|studied|investigates|investigated|focuses|focused|works|worked|aims|discovered|identified|led|leads))|this (?:investigator|researcher|scientist|lab|laboratory)|(?:his|her|their) (?:lab|laboratory|team|work|research)|dr\.?\s|professor)\b/i;

/** One paper of a theme, as a request carries it. */
export type RequestPaper = { id: string; year: number | null; journal: string | null; led: boolean; title: string; /** Given only for a paper the person led. */ abstract?: string };
export type RequestTheme = { theme: string; subjects: string[]; methods: string[]; papers: RequestPaper[] };
export type WriteupRequest = { /** 24 hex characters worked out from everything else in the request. */ request: string; themes: RequestTheme[] };

const THEME_INSTRUCTIONS = [
  "You are writing two short sections of a research profile page, for each research theme in the data below. The reader works in a university research development office and is not a specialist in the field.",
  "Each theme has a name, its subjects, its methods and a list of published papers. Every paper has an id, a year, a journal and a title. A paper marked \"led\": true was led by the person the profile is about (first, senior or only author); some of those also carry their abstract.",
  "",
  "For each theme write:",
  "",
  `1. "questions": exactly ${WRITEUP_QUESTIONS.asked} research questions that this body of work is trying to answer.`,
  `   - One sentence each, in plain words, ending with a question mark, at most 30 words.`,
  `   - Each question must rest on the listed papers. In "papers" give the ids of the 1 to ${WRITEUP_QUESTIONS.papers} listed papers that most directly address it.`,
  "   - Ask about the science. Do not mention any person, lab, group or team.",
  "",
  `2. "findings": up to ${WRITEUP_FINDINGS.most} findings. Each finding is what ONE paper reported, and that paper must be marked led and have an abstract below.`,
  "   - \"text\": one sentence, at most 40 words, in plain words, saying what that paper found. Say only what its abstract says. Use no number that is not in the abstract. Make the study or the result the subject of the sentence, never a person.",
  "   - \"matters\": one sentence, at most 30 words, on why the finding matters, only if the abstract itself says why. Otherwise null.",
  "   - \"paper\": the id of that paper. Use each paper for at most one finding.",
  "   - If no led paper in the theme has an abstract, return an empty list. Fewer good findings are better than a weak one.",
  "",
];
const RULES = [
  "Do not use these words: novel, groundbreaking, pioneering, landmark, seminal, breakthrough, revolutionary, cutting-edge, state-of-the-art, world-leading, renowned.",
  "Use no external sources or tools, and nothing you remember about these papers or their authors: only the data below.",
  "",
  "Return one JSON object and nothing else, with no Markdown, in exactly this shape:",
];
const SHAPE_THEMES = '"themes": [{"theme": "<the theme\'s name exactly as given>", "questions": [{"text": "...", "papers": ["<id>"]}], "findings": [{"text": "...", "matters": null, "paper": "<id>"}]}]';
const SHAPE_REQUEST = '"request": "<the request code from the data>"';

/** The themes' instructions alone: what a chat is given where no overview is asked for. */
export const INSTRUCTIONS = [...THEME_INSTRUCTIONS, ...RULES, `{${SHAPE_REQUEST}, ${SHAPE_THEMES}}`].join("\n");

/** What the overview must be, asked the same way in either kind of chat. */
const OVERVIEW_RULES = [
  "   - Say what the work as a whole is about, the main questions that drive it, and, where there is more than one theme, how the themes connect.",
  "   - Rest only on the theme names, subjects, titles and abstracts below. Use no number.",
  "   - Make the work the subject of each sentence (\"The work…\", \"These studies…\"). Do not mention any person, lab, group or team, and ask no question.",
  "",
];
const OVERVIEW_ASK = `write "overview": ${OVERVIEW.least} or ${OVERVIEW.most} sentences, at most 80 words in all, in plain words.`;

/** The third section, asked once for the whole body of work (`research-overview.ts`). */
export const OVERVIEW_INSTRUCTIONS = [`3. Once, for the whole body of work and not for each theme, ${OVERVIEW_ASK}`, ...OVERVIEW_RULES];

/** The overview asked for alone, where the themes already have their write-ups: the same data, the same rules for the overview, and nothing asked about each theme. */
export const OVERVIEW_ONLY_INSTRUCTIONS = [
  "You are writing a short overview for the top of a research profile page. The reader works in a university research development office and is not a specialist in the field.",
  "The data below is one body of research, as its themes. Each theme has a name, its subjects, its methods and a list of published papers. Every paper has an id, a year, a journal and a title. A paper marked \"led\": true was led by the person the profile is about (first, senior or only author); some of those also carry their abstract.",
  "",
  `For the whole body of work, ${OVERVIEW_ASK}`,
  ...OVERVIEW_RULES,
];

const clean = (s: string): string => s.replace(/\s+/g, " ").trim();
const words = (s: string): number => (clean(s) ? clean(s).split(" ").length : 0);
const same = (a: string, b: string): boolean => clean(a).toLowerCase() === clean(b).toLowerCase();
const numbers = (s: string): string[] => s.match(/\d+(?:[.,]\d+)*/g)?.map((n) => n.replace(/,/g, "")) ?? [];
const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** Everyday names that carry a figure and count nothing: an abstract says "SARS-CoV-2" or "pyridoxine" where a plain sentence says "COVID-19" or "vitamin B6". */
const NAMED_FIGURE = /\bcovid-19\b|\bvitamin [a-k]-?\d{1,2}\b/gi;
const SPELLED = new RegExp(`\\b(?:${[...UNITS, ...TENS, "hundred", "thousand"].join("|")})(?:(?:[ -]+and)?[ -]+(?:${[...UNITS, ...TENS, "hundred", "thousand"].join("|")}))*\\b`, "gi");
/** "One-hundred twenty-seven" is 127, "One thousand thirty-nine" is 1039, "five" is 5. */
function spelled(run: string): number {
  let total = 0, current = 0;
  for (const word of run.toLowerCase().split(/[ -]+/)) {
    if (word === "hundred") current = (current || 1) * 100;
    else if (word === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
    }
    else if (TENS.includes(word)) current += (TENS.indexOf(word) + 2) * 10;
    else if (UNITS.includes(word)) current += UNITS.indexOf(word);
  }
  return total + current;
}
/**
 * Every number a paper's own text gives, as digits: the figures as written, a figure whose thousands are set apart by spaces
 * ("12 096" is 12096), and a number spelled out ("Twenty-eight patients" is 28). A sentence may write any of these as a figure.
 */
function sourceNumbers(s: string): Set<string> {
  const out = new Set(numbers(s));
  for (const m of s.match(/\b\d{1,3}(?:[ \u00a0\u2009\u202f]\d{3})+\b/g) ?? []) out.add(m.replace(/\D/g, ""));
  for (const m of s.match(SPELLED) ?? []) out.add(String(spelled(m)));
  return out;
}

/** One theme's papers as a request carries them: the person's own first, then the newest. */
export type ThemeInput = { theme: string; subjects: readonly string[]; methods: readonly string[]; /** The papers Atlas marks as typical of the theme. */ typical?: readonly string[]; papers: ReadonlyArray<{ pmid: string; year: number | null; journal: string | null; led: boolean; title: string; abstract?: string | null }> };

/**
 * Pure. The request for one person: every theme given, each with its titles
 * and the abstracts of papers the person led (Atlas's typical ones first,
 * then the newest). A theme with no paper is left out. Null when nothing is
 * left to ask about.
 */
export function writeupRequest(themes: readonly ThemeInput[]): WriteupRequest | null {
  const out: RequestTheme[] = [];
  for (const t of themes) {
    const numbered = t.papers.filter((p) => /^\d+$/.test(p.pmid) && clean(p.title));
    if (!numbered.length) continue;
    const newest = [...numbered].sort((a, b) => Number(b.led) - Number(a.led) || (b.year ?? 0) - (a.year ?? 0) || a.pmid.localeCompare(b.pmid));
    const typical = new Map((t.typical ?? []).map((id, i) => [id, i] as const));
    const withAbstract = newest.filter((p) => p.led && clean(p.abstract ?? "").length >= 200).sort((a, b) => (typical.get(a.pmid) ?? 99) - (typical.get(b.pmid) ?? 99));
    const carried = new Set(withAbstract.slice(0, WRITEUP_ABSTRACTS).map((p) => p.pmid));
    // Every paper whose abstract is carried is listed, whatever the limit on titles.
    const listed = [...newest.filter((p) => carried.has(p.pmid)), ...newest.filter((p) => !carried.has(p.pmid))].slice(0, Math.max(WRITEUP_TITLES, carried.size));
    out.push({
      theme: clean(t.theme),
      subjects: t.subjects.map(clean).filter(Boolean),
      methods: t.methods.map(clean).filter(Boolean),
      papers: listed.map((p) => ({ id: p.pmid, year: p.year, journal: p.journal ? clean(p.journal) : null, led: p.led, title: clean(p.title), ...(carried.has(p.pmid) ? { abstract: clean(p.abstract!).slice(0, WRITEUP_ABSTRACT_CHARS) } : {}) })),
    });
  }
  if (!out.length) return null;
  const request = createHash("sha256").update(JSON.stringify([WRITEUP_PROTOCOL, out])).digest("hex").slice(0, 24);
  return { request, themes: out };
}

/** The whole text a chat is given. With `overview`, the same chat is also asked for the person's Research overview: only where `req` holds every named theme of theirs. With `overview: "only"`, the chat is asked for the overview and nothing else. */
export function writeupPrompt(req: WriteupRequest, opts: { overview?: boolean | "only" } = {}): string {
  const instructions =
    opts.overview === "only"
      ? [...OVERVIEW_ONLY_INSTRUCTIONS, ...RULES, `{${SHAPE_REQUEST}, "overview": "..."}`].join("\n")
      : opts.overview
        ? [...THEME_INSTRUCTIONS, ...OVERVIEW_INSTRUCTIONS, ...RULES, `{${SHAPE_REQUEST}, "overview": "...", ${SHAPE_THEMES}}`].join("\n")
        : INSTRUCTIONS;
  return [instructions, "", "Data", JSON.stringify(req, null, 1)].join("\n");
}

export type ThemeVerdict = { theme: string; ok: true; writeup: ThemeWriteup } | { theme: string; ok: false; why: string };

function parse(raw: string): unknown {
  const body = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(body);
  } catch {
    return JSON.parse(body.replace(/[“”]/g, '"'));
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One sentence, checked. Returns why it is turned away, or null. */
function sentenceFault(text: string, most: number, avoid: readonly string[]): string | null {
  if (words(text) < 5) return "too short";
  if (words(text) > most) return `over ${most} words`;
  if (PRAISE.test(text)) return "a word of praise";
  if (PERSON.test(text)) return "it speaks of a person";
  const lower = text.toLowerCase();
  const named = avoid.find((n) => n.trim().length >= 3 && new RegExp(`\\b${n.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower));
  if (named) return "it names the person";
  return null;
}

/**
 * Pure. A chat's reply to `req`, checked theme by theme. A theme that passes
 * every check comes back ready to save; one that fails comes back with the
 * reason, and the others are not held up by it. Throws when the reply is not
 * an answer to this request at all.
 *
 * `avoid` is the person's names: a reply that uses one is turned away.
 */
export function acceptWriteups(req: WriteupRequest, raw: string, avoid: readonly string[] = []): ThemeVerdict[] {
  const reply = parse(raw);
  if (!isRecord(reply)) throw new Error("The reply is not one JSON object.");
  if (reply.request !== req.request) throw new Error("The reply answers a different request.");
  const given = Array.isArray(reply.themes) ? reply.themes.filter(isRecord) : [];

  return req.themes.map((t): ThemeVerdict => {
    const fail = (why: string): ThemeVerdict => ({ theme: t.theme, ok: false, why });
    const got = given.find((g) => typeof g.theme === "string" && same(g.theme, t.theme));
    if (!got) return fail("the reply has no such theme");
    const ids = new Map(t.papers.map((p) => [p.id, p] as const));

    const askedRaw = Array.isArray(got.questions) ? got.questions.filter(isRecord) : [];
    if (askedRaw.length < WRITEUP_QUESTIONS.least || askedRaw.length > WRITEUP_QUESTIONS.most) return fail(`${askedRaw.length} questions`);
    const questions: WrittenQuestion[] = [];
    for (const [i, q] of askedRaw.entries()) {
      const text = typeof q.text === "string" ? clean(q.text) : "";
      const at = `question ${i + 1}`;
      if (!text.endsWith("?")) return fail(`${at}: not a question`);
      const fault = sentenceFault(text, WRITEUP_QUESTIONS.words, avoid);
      if (fault) return fail(`${at}: ${fault}`);
      const pmids = Array.isArray(q.papers) ? [...new Set(q.papers.map(String))] : [];
      if (!pmids.length || pmids.length > WRITEUP_QUESTIONS.papers) return fail(`${at}: names ${pmids.length} papers`);
      if (pmids.some((id) => !ids.has(id))) return fail(`${at}: names a paper it was not given`);
      questions.push({ text, pmids });
    }

    const foundRaw = Array.isArray(got.findings) ? got.findings.filter(isRecord) : [];
    if (foundRaw.length > WRITEUP_FINDINGS.most) return fail(`${foundRaw.length} findings`);
    const findings: WrittenFinding[] = [];
    const used = new Set<string>();
    for (const [i, f] of foundRaw.entries()) {
      const at = `finding ${i + 1}`;
      const text = typeof f.text === "string" ? clean(f.text) : "";
      const matters = typeof f.matters === "string" && clean(f.matters) ? clean(f.matters) : null;
      const pmid = typeof f.paper === "string" || typeof f.paper === "number" ? String(f.paper) : "";
      const paper = ids.get(pmid);
      if (!paper) return fail(`${at}: names a paper it was not given`);
      if (!paper.led || !paper.abstract) return fail(`${at}: its paper is not one the person led with an abstract given`);
      if (used.has(pmid)) return fail(`${at}: the same paper twice`);
      used.add(pmid);
      const fault = sentenceFault(text, WRITEUP_FINDINGS.words, avoid) ?? (matters ? sentenceFault(matters, WRITEUP_FINDINGS.mattersWords, avoid) : null);
      if (fault) return fail(`${at}: ${fault}`);
      if (text.endsWith("?")) return fail(`${at}: a question`);
      const source = sourceNumbers(`${paper.title} ${paper.abstract} ${paper.year ?? ""}`);
      const stray = numbers(`${text} ${matters ?? ""}`.replace(NAMED_FIGURE, " ")).find((n) => !source.has(n));
      if (stray) return fail(`${at}: the number ${stray} is not in the abstract`);
      findings.push({ text, matters, pmid });
    }
    return { theme: t.theme, ok: true, writeup: { questions, findings } };
  });
}


export type OverviewVerdict = { ok: true; overview: { text: string; /** The keys of the themes it was written from: every theme of the request. */ themes: string[] } } | { ok: false; why: string };

/**
 * Pure. The Research overview in a chat's reply to `req`, checked: two or
 * three sentences about the work, none a question, none with a word of
 * praise or a person in it, and no number but one the request's own theme
 * names, subjects and titles carry ("16S", "COVID-19"). Throws when the
 * reply is not an answer to this request at all.
 */
export function acceptOverview(req: WriteupRequest, raw: string, avoid: readonly string[] = []): OverviewVerdict {
  const reply = parse(raw);
  if (!isRecord(reply)) throw new Error("The reply is not one JSON object.");
  if (reply.request !== req.request) throw new Error("The reply answers a different request.");
  const fail = (why: string): OverviewVerdict => ({ ok: false, why });
  const text = typeof reply.overview === "string" ? clean(reply.overview) : "";
  if (!text) return fail("the reply has no overview");
  const sentences = sentencesOf(text);
  if (sentences.length < OVERVIEW.least || sentences.length > OVERVIEW.most) return fail(`${sentences.length} ${sentences.length === 1 ? "sentence" : "sentences"}`);
  if (words(text) > OVERVIEW.words) return fail(`over ${OVERVIEW.words} words`);
  for (const [i, sentence] of sentences.entries()) {
    if (sentence.endsWith("?")) return fail(`sentence ${i + 1}: a question`);
    const fault = sentenceFault(sentence, OVERVIEW.sentenceWords, avoid);
    if (fault) return fail(`sentence ${i + 1}: ${fault}`);
  }
  const source = new Set(numbers(req.themes.map((t) => [t.theme, ...t.subjects, ...t.methods, ...t.papers.map((p) => p.title)].join(" ")).join(" ")));
  // As with a finding: "COVID-19" and "vitamin B6" are names, where a title says "SARS-CoV-2" or "pyridoxine".
  const stray = numbers(text.replace(NAMED_FIGURE, " ")).find((n) => !source.has(n));
  if (stray) return fail(`the number ${stray} is in no theme name, subject or title`);
  return { ok: true, overview: { text, themes: req.themes.map((t) => writeupKey(t.theme)) } };
}
