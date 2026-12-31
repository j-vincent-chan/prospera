/**
 * The written part of a theme's chapter: a few research questions and a few
 * findings (owner's request, 2026-12-30). Pure: no database, no network, no
 * model. This file is what the page needs; how a write-up is asked for and
 * checked is in `theme-writeup-request.ts`.
 *
 * Where the words come from. The record holds no questions and no findings,
 * so these are written by a model, from the theme's paper titles and from
 * the abstracts of papers the person led, through a browser chat
 * (`scripts/theme-writeups.ts`). Three rules keep them honest:
 *
 *   - Every question names the papers it rests on, and every finding names
 *     the one paper that reported it. A reply that names a paper it was not
 *     given is turned away.
 *   - A finding is only ever from a paper the person led and whose abstract
 *     the model was given. A co-author's paper is never the person's finding.
 *   - On the page, a sentence is shown only while its papers are still
 *     counted papers of that theme (`shownWriteup`). When Atlas renames a
 *     theme or a paper leaves it, the stale sentence goes with no extra work.
 */
export const WRITEUP_QUESTIONS = { least: 2, most: 4, asked: 3, words: 34, papers: 3 } as const;
export const WRITEUP_FINDINGS = { most: 3, words: 45, mattersWords: 34 } as const;

export type WrittenQuestion = { text: string; /** The papers it rests on, by PubMed number. */ pmids: string[] };
export type WrittenFinding = { text: string; /** Why it matters, only where the paper's own abstract says. */ matters: string | null; /** The one paper that reported it. */ pmid: string };
export type ThemeWriteup = { questions: WrittenQuestion[]; findings: WrittenFinding[] };

/** One theme's write-up as stored. */
export type StoredWriteup = ThemeWriteup & { /** What wrote it, as reported. */ model: string; /** When, as an ISO time. */ at: string };

const clean = (s: string): string => s.replace(/\s+/g, " ").trim();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What the page shows of a write-up. */
export type ShownWriteup = ThemeWriteup & { /** "Claude Opus 5.6". */ model: string; /** The day it was written, as an ISO date. */ on: string };

/**
 * Pure. What of a stored write-up can still be shown: a question keeps the
 * papers of its that are still counted papers of the theme, and goes when
 * none is; a finding goes when its paper is no longer a counted paper of the
 * theme that the person led. Null when nothing is left, or it does not read
 * as a write-up at all.
 */
export function shownWriteup(stored: unknown, papers: ReadonlyArray<{ pmid: string; led: boolean }>): ShownWriteup | null {
  if (!isRecord(stored)) return null;
  const mine = new Map(papers.map((p) => [p.pmid, p] as const));
  const questions = (Array.isArray(stored.questions) ? stored.questions.filter(isRecord) : []).flatMap((q): WrittenQuestion[] => {
    const text = typeof q.text === "string" ? clean(q.text) : "";
    const pmids = Array.isArray(q.pmids) ? q.pmids.map(String).filter((id) => mine.has(id)) : [];
    return text && pmids.length ? [{ text, pmids }] : [];
  });
  const findings = (Array.isArray(stored.findings) ? stored.findings.filter(isRecord) : []).flatMap((f): WrittenFinding[] => {
    const text = typeof f.text === "string" ? clean(f.text) : "";
    const pmid = typeof f.pmid === "string" ? f.pmid : "";
    return text && mine.get(pmid)?.led ? [{ text, matters: typeof f.matters === "string" && clean(f.matters) ? clean(f.matters) : null, pmid }] : [];
  });
  if (!questions.length && !findings.length) return null;
  const model = typeof stored.model === "string" && clean(stored.model) ? clean(stored.model) : "a model";
  const on = typeof stored.at === "string" && /^\d{4}-\d{2}-\d{2}/.test(stored.at) ? stored.at.slice(0, 10) : "";
  return { questions: questions.slice(0, WRITEUP_QUESTIONS.most), findings: findings.slice(0, WRITEUP_FINDINGS.most), model, on };
}

/** The key a theme's write-up is stored and found under: its name, with case and spacing evened out. */
export const writeupKey = (theme: string): string => clean(theme).toLowerCase();
