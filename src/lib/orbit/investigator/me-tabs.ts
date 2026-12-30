/**
 * The sections of My research. Pure, and apart from `me-research.ts` (which
 * reads on the server) so the screen in the browser can name them.
 */

/** The sections of My research, in the order of the office's profile. */
export const ME_TABS = [
  ["overview", "Overview"],
  ["research", "Research"],
  ["funding", "Funding and trials"],
  ["connections", "Connections"],
] as const;
export type MeTab = (typeof ME_TABS)[number][0];
export const ME_TAB_PARAM = "tab";
/** Pure. The section an address names, or Overview. */
export const meTabOf = (value: string | string[] | undefined): MeTab => ME_TABS.find(([id]) => id === value)?.[0] ?? "overview";
