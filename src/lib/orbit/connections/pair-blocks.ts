/**
 * Fits a pair's papers into the panel that is open for the pair.
 *
 * `panel.ts` says everything the map already knows about two people the
 * moment a pair is opened, and leaves a "slot" where each list of papers
 * goes. The screen then asks the server for the papers (`pair.ts`), and this
 * puts them in their slots, in Atlas's words (`pairWords`): the papers
 * together, the papers in common through a study group, example papers on
 * the subjects the two share, and the subjects only one of them publishes
 * on. Until they arrive, the first slot says they are being read.
 *
 * Pure, and safe for the browser: a panel and an answer in, sections out.
 */
import type { PairEvidence, PairPaper } from "@/lib/orbit/connections/pair";
import type { Panel, PanelBlock, PanelRecord } from "@/lib/orbit/connections/panel";
import { nn, pairWords } from "@/lib/orbit/connections/words";

/** Two short lists side by side, each under a person's name: the subjects only one of the two publishes on. */
export type SidesBlock = { type: "sides"; key: string; sides: Array<{ label: string; items: string[] }> };

/** What a screen draws: the panel's own blocks, and the one this file adds. */
export type ScreenBlock = PanelBlock | SidesBlock;
export type ScreenSection = { key: string; blocks: ScreenBlock[] };

/** Where the screen is with one pair's papers. */
export type PairState = { state: "loading" } | { state: "failed" } | { state: "ready"; evidence: PairEvidence };

/** Papers together listed before the rest are asked for. Atlas's page lists five and links to the rest. */
export const PAIR_FIRST = 5;

export const PAIR_READING = "Reading their papers from Atlas…";
export const PAIR_UNREAD = "Their papers could not be read just now. Everything above comes from the map itself, and still stands.";

export const pubmedHref = (pmid: string): string => `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`;

const say = (key: string, voice: "sub" | "small", text: string, status = false): PanelBlock => (status ? { type: "text", key, voice, text, status: true } : { type: "text", key, voice, text });
const heading = (key: string, text: string): PanelBlock => ({ type: "heading", key, level: 3, parts: [{ text, dots: [] }] });

/** Pure. The open pair's sections with every slot filled, or the panel's own sections when no pair is open. */
export function withPairEvidence(panel: Pick<Panel, "sections" | "pair">, got: PairState | null): ScreenSection[] {
  const pair = panel.pair;
  if (!pair) return panel.sections;
  const [first, second] = [pair.first.short, pair.second.short];
  const evidence = got?.state === "ready" ? got.evidence : null;
  const record = (p: PairPaper, who: string, n: number): PanelRecord => ({ key: `${p.pmid}-${n}`, by: `${who ? `${who} · ` : ""}${p.year == null ? pairWords.noYear : p.year}`, text: p.title ?? pairWords.untitled, href: pubmedHref(p.pmid), note: null });
  const records = (key: string, papers: PairPaper[], who: (p: PairPaper) => string): PanelBlock => ({ type: "records", key, items: papers.map((p, n) => record(p, who(p), n)) });

  // Until the papers arrive, one line says so, where the first list will be.
  let said = false;
  const waiting = (): PanelBlock[] => {
    if (said) return [];
    said = true;
    return [say(got?.state === "failed" ? "pair-unread" : "pair-reading", "small", got?.state === "failed" ? PAIR_UNREAD : PAIR_READING, true)];
  };

  const slot = (kind: "papers" | "group" | "subjects" | "only"): ScreenBlock[] => {
    if (!evidence) return waiting();
    if (kind === "papers") {
      const all = evidence.together;
      if (!all.length) return [];
      const rest = all.slice(PAIR_FIRST);
      return [
        heading("pair-papers-h", pairWords.together),
        records("pair-papers", all.slice(0, PAIR_FIRST), () => ""),
        ...(rest.length ? [{ type: "fold", key: "pair-papers-rest", title: `Show ${nn(rest.length, "more paper", "more papers")}`, aside: null, blocks: [records("pair-papers-more", rest, () => "")] } satisfies PanelBlock] : []),
      ];
    }
    if (kind === "group") {
      const all = evidence.group;
      if (!all.length) return [];
      return [
        heading("pair-group-h", pairWords.group),
        say("pair-group-why", "sub", pairWords.groupWhy(all.length, pair.co)),
        { type: "fold", key: "pair-group-fold", title: pairWords.groupShow(all.length), aside: null, blocks: [records("pair-group", all, (p) => pairWords.inGroup(p.who === "both" ? "both" : p.who === "first" ? "first" : "second", first, second))] },
      ];
    }
    if (kind === "subjects") return evidence.onShared.length ? [heading("pair-subjects-h", pairWords.onShared), records("pair-subjects", evidence.onShared, (p) => (p.who === "second" ? second : first))] : [];
    if (!evidence.onlyFirst.length && !evidence.onlySecond.length) return [];
    return [heading("pair-only-h", pairWords.onlyOne), { type: "sides", key: "pair-only", sides: [{ label: first, items: evidence.onlyFirst }, { label: second, items: evidence.onlySecond }] }];
  };

  // Whether Atlas lists the two under shared subjects is the one thing the map does not hold for a pair with no
  // paper together that an NIH project or a trial joins. Their papers' reader knows, so it is said here.
  const unsaid = evidence != null && pair.listed === null;
  const listed = unsaid && evidence.listed.length ? evidence.listed : null;
  const more = !evidence ? "" : pair.whyMore === "both" ? pairWords.bothPublish(evidence.subjects) : pair.whyMore === "touch" || (unsaid && !listed) ? pairWords.touch(evidence.subjects) : "";
  // "2 shared subjects" and "3 more through a group", beside the other tags, once they are known.
  const tags = !evidence ? [] : [...(listed ? [pairWords.listedTag(listed.length)] : []), ...(evidence.group.length ? [pairWords.groupTag(evidence.group.length, pair.co)] : [])];

  const fitted = (b: PanelBlock): ScreenBlock[] => {
    if (b.type === "slot") return slot(b.slot);
    if (b.type === "pills" && b.key === "pair-tags" && tags.length) return [{ ...b, items: [...b.items.slice(0, pair.groupTagAt), ...tags, ...b.items.slice(pair.groupTagAt)] }];
    if (b.type === "text" && b.key === "pair-why" && listed) return [{ ...b, text: pairWords.listed(listed, first, second) }];
    if (b.type === "text" && b.key === "pair-why" && more) return [{ ...b, text: `${b.text} ${more}` }];
    return [b];
  };

  return panel.sections.map((s) => ({ ...s, blocks: s.blocks.flatMap(fitted) })).filter((s) => s.blocks.length > 0);
}
