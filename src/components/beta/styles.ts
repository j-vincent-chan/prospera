/**
 * The controls of the private beta's own pages: Orbit's (the sign-in page's,
 * `components/entry/styles.ts`) at the height a single-field page wants.
 * They only resolve inside `BetaFrame`, which carries Orbit's colors.
 */
/**
 * The field's edge is what shows where to type, so it is drawn at more than 3:1 against the page and against its own
 * fill (WCAG 1.4.11): 3.4 and 3.2. Orbit's hairline color, which the sign-in page uses, is 2.1.
 */
export const field =
  "h-[52px] w-full rounded-[7px] border border-orbit-muted/55 bg-orbit-panel/70 px-4 text-[16px] leading-[1.4] text-orbit-ink placeholder:text-orbit-muted/75 transition-[border-color,background-color] duration-200 hover:border-orbit-muted/80 focus:border-orbit-blue focus:bg-orbit-panel aria-[invalid=true]:border-orbit-red/80 disabled:opacity-60";
export const primary =
  "group inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-[7px] bg-orbit-act px-5 text-[15.5px] font-semibold leading-none text-orbit-act-ink transition-[filter,transform] duration-200 hover:text-orbit-act-ink hover:brightness-110 active:scale-[0.99] active:brightness-95 disabled:cursor-progress disabled:opacity-70 disabled:hover:brightness-100";
/** The arrow after a label, which leans forward a little under the pointer. */
export const arrow = "inline-block transition-transform duration-200 group-hover:translate-x-[3px]";
/** A small link in a sentence: the accent color, underlined only under the pointer. */
export const quietLink = "rounded-[3px] font-[580] text-orbit-blue underline-offset-4 hover:text-orbit-blue hover:underline";
export const eyebrow =
  "inline-flex items-center rounded-full border border-orbit-blue/25 bg-orbit-blue/[0.07] px-3 py-[5px] font-orbit-mono text-[11px] font-medium uppercase leading-none tracking-[0.16em] text-orbit-blue";
export const headline = "font-orbit-serif text-[clamp(33px,4.6vw,46px)] font-[450] leading-[1.08] tracking-[-0.034em] text-orbit-ink [text-wrap:balance]";
export const lead = "text-[17px] leading-[1.55] text-orbit-text [text-wrap:balance]";
export const small = "text-[13.5px] leading-[1.5] text-orbit-muted";
