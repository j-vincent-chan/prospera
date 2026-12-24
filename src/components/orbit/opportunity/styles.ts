/**
 * Class strings the opportunity page's parts share. `cn` joins class names
 * and settles nothing between them, so none of these names a property a
 * caller is expected to add (a color, a width): each caller names its own.
 */
export const overline = "font-orbit-mono text-orbit-label font-medium uppercase";
export const quiet = "inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[14px] font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45";
export const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[7px] border border-orbit-line px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45";
export const primary = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[7px] bg-orbit-act px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-act-ink hover:text-orbit-act-ink hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45";
const input = "w-full rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[16px] leading-[1.45] text-orbit-ink placeholder:text-orbit-muted";
export const field = `min-h-[44px] ${input}`;
/** A field for several lines. Its height is its own, since `field` already names one. */
export const area = `min-h-[240px] resize-y ${input}`;
/** A field for a sentence or two. */
export const lines = `min-h-[92px] resize-y ${input}`;
export const th = "border-b border-orbit-line pb-[9px] pr-4 text-left align-bottom font-orbit-mono text-[10.5px] font-medium uppercase leading-normal tracking-[0.06em] text-orbit-muted";
export const td = "border-b border-orbit-rule py-[13px] pr-4 align-top text-[14px] leading-normal max-[900px]:block max-[900px]:border-0 max-[900px]:px-0 max-[900px]:py-[3px]";
/** Below 900px a row is a block, and each value carries its column's name in front of it. */
export const labelled = "max-[900px]:before:mr-2 max-[900px]:before:font-orbit-mono max-[900px]:before:text-[10.5px] max-[900px]:before:font-medium max-[900px]:before:uppercase max-[900px]:before:text-orbit-muted max-[900px]:before:content-[attr(data-l)]";
export const fold = "group border-t border-orbit-rule";
export const foldSummary = "flex min-h-[48px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-orbit-ink marker:hidden [&::-webkit-details-marker]:hidden";

/** "Jan 5", from an ISO day. For a line raised in the browser; the page's own dates come from the server. */
export const dayWord = (iso: string): string => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The chip that says whether a notice is open, only forecast, or closed. Used on the notice's page and under Dates on Today. */
export const STATUS_LOOK = {
  open: "border-orbit-mint text-orbit-mint",
  forecast: "border-orbit-violet text-orbit-violet",
  closed: "border-orbit-amber text-orbit-amber",
} as const;
