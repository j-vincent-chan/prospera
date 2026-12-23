/**
 * Settling a row on Today (spec section 2): "The row becomes one line in the
 * same place, with Undo. Other rows do not jump."
 *
 * After a write the page is read again, and the server no longer lists the
 * row, because the record no longer needs anyone. The screen keeps it where
 * it was, as one line, until the person leaves. These two functions are that
 * bookkeeping. Pure, and types only from the model, so the browser takes
 * them whole.
 */
import type { TodayRow } from "@/lib/orbit/today";
import { NO_COUNTS, type TodayCounts } from "@/lib/orbit/today-words";

/**
 * Pure. The list to show once the server has answered again.
 *
 *   - a row the server still lists stays in its place, as the server now has it;
 *   - a settled row the server no longer lists stays in its place, as it was;
 *   - a row that is gone for any other reason (a teammate dealt with it) leaves;
 *   - a row that is new joins after the row the server puts before it.
 */
export function keepPlaces<R extends { id: string }>(shown: readonly R[], next: readonly R[], settled: ReadonlySet<string>): R[] {
  const fresh = new Map(next.map((r) => [r.id, r]));
  const out: R[] = [];
  const placed = new Set<string>();
  for (const r of shown) {
    const now = fresh.get(r.id);
    if (now) out.push(now);
    else if (settled.has(r.id)) out.push(r);
    else continue;
    placed.add(r.id);
  }
  next.forEach((r, i) => {
    if (placed.has(r.id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const before = out.findIndex((o) => o.id === next[j]!.id);
      if (before >= 0) {
        at = before + 1;
        break;
      }
    }
    out.splice(at, 0, r);
    placed.add(r.id);
  });
  return out;
}

/**
 * Pure. `keepPlaces` for Today's rows. The "New" row holds several notices,
 * each settled on its own, so its notices keep their places the same way,
 * and the row stays for as long as one of them is still shown.
 */
export function keepRows(shown: readonly TodayRow[], next: readonly TodayRow[], settled: ReadonlySet<string>): TodayRow[] {
  const was = shown.find((r) => r.kind === "new");
  const now = next.find((r) => r.kind === "new");
  const subs = keepPlaces(was?.subs ?? [], now?.subs ?? [], settled);
  if (now) return keepPlaces(shown, next.map((r) => (r === now ? { ...now, subs } : r)), settled);
  if (was && subs.length) return keepPlaces(shown.map((r) => (r === was ? { ...was, subs } : r)), next, new Set([...settled, was.id]));
  return keepPlaces(shown, next, settled);
}

/** Pure. A row is done when it is settled, or when every notice in it is. */
export const rowSettled = (row: Pick<TodayRow, "id" | "subs">, settled: ReadonlySet<string>): boolean => settled.has(row.id) || (row.subs.length > 0 && row.subs.every((s) => settled.has(s.id)));

/** Pure. How many rows still need the person, by group. A settled row is not counted. */
export function countRows(rows: readonly Pick<TodayRow, "id" | "group" | "subs">[], settled: ReadonlySet<string>): TodayCounts {
  const counts: TodayCounts = { ...NO_COUNTS };
  for (const r of rows) if (!rowSettled(r, settled)) counts[r.group] += 1;
  return counts;
}
