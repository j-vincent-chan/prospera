/**
 * What a piece of a screen says without opening anything: its text with every
 * "?" mark's own words taken out — the mark, the name a screen reader reads
 * for it, and the explanation it holds (`help-mark.tsx`).
 *
 * A test that wants the explanation reads the mark's `[role="tooltip"]`
 * instead, so both halves stay checked: what is on the screen, and what is
 * one press away.
 */
export function said(el: Element | null | undefined): string {
  if (!el) return "";
  const copy = el.cloneNode(true) as Element;
  for (const mark of Array.from(copy.querySelectorAll("button[data-help], [role=tooltip]"))) mark.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}
