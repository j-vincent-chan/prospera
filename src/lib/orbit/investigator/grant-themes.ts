/**
 * The theme of a grant, on an investigator's Overview (owner's request,
 * 2026-12-31). Pure: no database, no network, no model.
 *
 * A grant's record carries no theme. What ties a grant to the person's
 * themes is their own papers: each paper names the grants that supported
 * it, and PubMed lists them. So a grant takes the leading theme among the
 * papers that acknowledge it: the one with more of them than any other,
 * and more than are in no named theme. A grant no paper acknowledges, or
 * whose papers are spread evenly, stays plain. Nothing is read from a
 * title, and nothing is guessed from the years a grant ran.
 *
 * A paper and a grant are matched by the grant's institute letters and
 * serial number ("AI052116"), which is the part of an NIH number that
 * stays the same from year to year and from one kind of award to the next.
 */

/** The fewest of a grant's papers that must be in one theme for the grant to take it. One paper is not a pattern. */
export const GRANT_THEME_MIN = 2;
/** The most grant numbers kept for one paper, and the longest of them. */
const MOST_GRANTS = 80;
const LONGEST = 60;

const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };

/** Pure. The grant numbers a paper names, from its PubMed record, as PubMed prints them. */
export function grantsFromXml(xml: string): string[] {
  const out = new Set<string>();
  for (const m of xml.matchAll(/<GrantID>([\s\S]*?)<\/GrantID>/gi)) {
    const text = m[1]!.replace(/&(amp|lt|gt|quot|apos);/g, (e) => ENTITY[e] ?? e).replace(/\s+/g, " ").trim();
    if (text && text.length <= LONGEST) out.add(text);
    if (out.size >= MOST_GRANTS) break;
  }
  return Array.from(out);
}

/**
 * Pure. The institute letters and serial number in a grant number, however
 * it is written: "R01 AI052116", "5R01AI052116-21A1", "AI52116" and
 * "R37-AI-052116" are all "AI052116", and an older paper's
 * "1R01 AG-8145-01" is "AG008145". Empty where there is none, as for a
 * foundation's own numbering.
 */
export function grantSerials(text: string | null | undefined): string[] {
  const out = new Set<string>();
  for (const part of String(text ?? "").toUpperCase().split(/[/;,]/)) {
    const m = part.match(/(?:^|[^A-Z])(?:(?:[A-Z]\d{2}|[A-Z]{2}\d)[\s-]*)?([A-Z]{2})[\s-]*(\d{4,6})(?!\d)/);
    if (m) out.add(`${m[1]}${m[2]!.padStart(6, "0")}`);
  }
  return Array.from(out);
}

export type GrantTheme = {
  /** The theme, by its number in the person's own list. */
  k: number;
  name: string;
  /** How many of the papers that acknowledge the grant are in this theme. */
  n: number;
  /** How many of their counted papers acknowledge the grant at all. */
  of: number;
};

export type GrantThemes = {
  /** "unread": the papers' grant numbers have not been read, so nothing is said either way. */
  state: "unread" | "ready";
  /** By the grant's key. A grant with no leading theme is absent. */
  by: Record<string, GrantTheme>;
  /** How many of their counted papers acknowledge each grant, including the grants with no leading theme. */
  papers: Record<string, number>;
};

/**
 * Pure. `papers` are the person's counted papers, `themes` the named themes
 * a grant may take (a paper in no named theme still counts as one of the
 * grant's papers), and `acknowledged` each paper's grant numbers by PubMed
 * number, null where they could not be read.
 */
export function buildGrantThemes(input: { grants: ReadonlyArray<{ key: string; number: string | null }> | null; papers: ReadonlyArray<{ pmid: string; themeK: number }>; themes: ReadonlyArray<{ k: number; name: string }>; acknowledged: ReadonlyMap<string, readonly string[]> | null }): GrantThemes {
  if (!input.acknowledged) return { state: "unread", by: {}, papers: {} };
  const named = new Map(input.themes.map((t) => [t.k, t.name] as const));
  // Each serial number, with the theme of every paper that names it.
  const bySerial = new Map<string, number[]>();
  for (const p of input.papers) {
    const serials = new Set((input.acknowledged.get(p.pmid) ?? []).flatMap(grantSerials));
    for (const s of serials) bySerial.set(s, [...(bySerial.get(s) ?? []), p.themeK]);
  }
  const by: GrantThemes["by"] = {};
  const papers: GrantThemes["papers"] = {};
  for (const g of input.grants ?? []) {
    const themes = grantSerials(g.number).flatMap((s) => bySerial.get(s) ?? []);
    papers[g.key] = themes.length;
    const counts = new Map<number, number>();
    for (const k of themes) if (named.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
    const ranked = [...counts].sort((a, b) => b[1] - a[1]);
    const top = ranked[0];
    // More of its papers than any other theme has, more than are in no named theme, and more than one of them.
    const loose = themes.length - ranked.reduce((n, r) => n + r[1], 0);
    if (top && top[1] >= GRANT_THEME_MIN && top[1] > (ranked[1]?.[1] ?? 0) && top[1] > loose) by[g.key] = { k: top[0], name: named.get(top[0])!, n: top[1], of: themes.length };
  }
  return { state: "ready", by, papers };
}

/** Pure. What a grant's row says about its theme, in words, so that the colour is never the only cue. Null where nothing was read. */
export function grantThemeWords(themes: GrantThemes, key: string): string | null {
  if (themes.state !== "ready") return null;
  const t = themes.by[key];
  const of = themes.papers[key] ?? 0;
  if (t) return t.n === t.of ? `${t.name} · ${t.of === 2 ? "both" : `all ${t.of}`} of your papers that acknowledge this grant` : `${t.name} · ${t.n} of your ${t.of} papers that acknowledge this grant`;
  if (!of) return "None yet · no paper on your record acknowledges this grant";
  return of === 1 ? "None yet · one paper on your record acknowledges this grant" : `No one theme · your ${of} papers that acknowledge this grant are spread across themes`;
}
