/**
 * The look of the pages on the way in: signing in, an invitation, choosing a
 * password. Orbit's control styles (`components/orbit/opportunity/styles.ts`)
 * at the size a short form wants. They only resolve inside `EntryFrame`,
 * which carries Orbit's colors and faces.
 *
 * `primary` and `secondary` are full width, which is what a narrow form
 * wants; a page with room adds `sm:w-auto`. Each names its hover color as
 * well, because one of them is sometimes a link, and Orbit's stylesheet gives
 * a hovered link its parent's color unless a class says otherwise.
 */
export const field =
  "min-h-[46px] w-full rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[16px] leading-[1.45] text-orbit-ink placeholder:text-orbit-muted/70";
export const label = "text-[13px] font-semibold text-orbit-text";
export const primary =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-[7px] bg-orbit-act px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-act-ink hover:text-orbit-act-ink hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45";
export const secondary =
  "inline-flex min-h-[46px] w-full items-center justify-center rounded-[7px] border border-orbit-line px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45";

/** A link inside a sentence. */
export const textLink = "font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4";
/** The block a form or a message sits in. */
export const panel = "rounded-[14px] border border-orbit-rule bg-orbit-panel";
/** The padding of that block, and of each row in one that is divided into rows. */
export const panelPad = "p-[clamp(20px,2.4vw,30px)]";
/** A paragraph inside the block. */
export const prose = "text-[15.5px] leading-[1.55] text-orbit-text";
/** A name or an address picked out inside a paragraph. A long address breaks instead of pushing the page sideways. */
export const strong = "font-semibold text-orbit-ink [overflow-wrap:anywhere]";

/** `primary` and `secondary` at the size a row or a page's last line wants: as wide as their words. */
export const primaryRow =
  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[7px] bg-orbit-act px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-act-ink hover:text-orbit-act-ink hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45";
export const secondaryRow =
  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[7px] border border-orbit-line px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45";
/** A way on that is not the main one ("Skip for now", "Back"): words only, with a full-size place to press. */
export const quiet = "inline-flex min-h-[44px] items-center text-[14.5px] font-[580] text-orbit-muted hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45";
/** A field for a sentence or a short list. */
export const area = `min-h-[92px] resize-y ${field}`;
/** The note under a field. */
export const note = "text-[13px] leading-normal text-orbit-muted";
/** The small capitals over a block or a group of choices. */
export const overline = "font-orbit-mono text-orbit-label font-medium uppercase text-orbit-muted";
/** The square with a team's initials. */
export const tile = "flex h-11 w-11 shrink-0 items-center justify-center rounded-[9px] border border-orbit-line bg-orbit-raised font-orbit-mono text-[12.5px] font-medium text-orbit-ink";
/** A one-word state beside a name. The caller names its border and text color. */
export const chip = "inline-flex shrink-0 rounded-full border px-2.5 py-1 font-orbit-mono text-[10.5px] font-medium uppercase leading-none tracking-[0.07em]";
/** A radio button or a tick box. */
export const tick = "size-[18px] shrink-0 cursor-pointer accent-[rgb(var(--orbit-act))] disabled:cursor-not-allowed";
