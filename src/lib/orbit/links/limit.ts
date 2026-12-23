/**
 * A limit on wrong tries at a personal link, counted for each caller.
 *
 * A token is 256 random bits, so guessing one is not a practical attack.
 * This is a second line: a caller who sends many wrong tokens in a short
 * time is answered as if every token were wrong, including a right one,
 * until the window passes. The page it sees does not change, so it learns
 * nothing from being limited.
 *
 * The count is kept in the memory of the running server. On Vercel each
 * instance keeps its own, so this slows a caller down and does not stop a
 * spread-out one. That is said in the pull request's threat model.
 *
 * Pure apart from the map it is given. The caller's address is hashed
 * before it is used as a key, and is never stored or logged in the clear.
 */
export const MAX_WRONG_TRIES = 20;
export const TRY_WINDOW_MS = 10 * 60_000;
/** The most callers remembered at once. The oldest are forgotten first. */
export const MAX_CALLERS = 5_000;

export type TryLog = Map<string, number[]>;

const recent = (log: TryLog, caller: string, now: number): number[] => (log.get(caller) ?? []).filter((t) => now - t < TRY_WINDOW_MS);

/** Whether this caller has used up its wrong tries for now. */
export function isLimited(log: TryLog, caller: string, now: number): boolean {
  return recent(log, caller, now).length >= MAX_WRONG_TRIES;
}

/** Record one wrong try. */
export function noteWrongTry(log: TryLog, caller: string, now: number): void {
  const kept = [...recent(log, caller, now), now];
  log.delete(caller);
  log.set(caller, kept);
  while (log.size > MAX_CALLERS) {
    const oldest = log.keys().next().value;
    if (oldest === undefined) break;
    log.delete(oldest);
  }
}
