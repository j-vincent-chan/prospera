/**
 * The words in the search bar, as text. Pure, and separate from the parser
 * so the browser can use it without loading the parser.
 */
export const QUERY_MAX = 200;

/** Pure. The query with one filter's words taken out: what the bar holds after its chip is removed. Whole words only. */
export function withoutFilter(query: string, raw: string): string {
  const clean = query.replace(/\s+/g, " ").trim();
  const at = ` ${clean.toLowerCase().replace(/’/g, "'")} `.indexOf(` ${raw} `);
  if (at < 0) return clean;
  return `${clean.slice(0, at)} ${clean.slice(at + raw.length)}`.replace(/\s+/g, " ").trim();
}
