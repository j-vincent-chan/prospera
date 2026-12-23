/**
 * Today's words that the screen needs in the browser as well as on the
 * server: the five groups, in order, and the two sentences under the date.
 * Pure, and it imports nothing, so the browser bundle can take it whole.
 *
 * The screen recounts when a row is settled, so the sentences are functions
 * of the counts and not strings made once on the server.
 */

export const TODAY_GROUPS = ["you", "dates", "quiet", "new", "facts"] as const;

export type TodayGroup = (typeof TODAY_GROUPS)[number];

/** Decision S7: "No answer yet", never "Quiet". */
export const GROUP_WORD: Record<TodayGroup, string> = {
  you: "Waiting on you",
  dates: "Dates",
  quiet: "No answer yet",
  new: "New",
  facts: "Missing facts",
};

export type TodayCounts = Record<TodayGroup, number>;

export const NO_COUNTS: TodayCounts = { you: 0, dates: 0, quiet: 0, new: 0, facts: 0 };

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** "Three", and digits past twelve. */
export const numberWord = (n: number): string => NUMBER_WORDS[n] ?? String(n);

export const totalOf = (counts: TodayCounts): number => TODAY_GROUPS.reduce((sum, g) => sum + counts[g], 0);

/** Pure. "Seven things need you today." An empty day says so. */
export function headlineOf(total: number): string {
  if (total <= 0) return "Nothing needs you right now.";
  return total === 1 ? "One thing needs you today." : `${numberWord(total)} things need you today.`;
}

/** Pure. Who is waiting and which dates press, or that neither does. `inMotion` is how many things wait on someone else. */
export function leadOf(counts: TodayCounts, inMotion: number): string {
  const parts: string[] = [];
  if (counts.you) parts.push(counts.you === 1 ? "One person is waiting on you." : `${numberWord(counts.you)} people are waiting on you.`);
  if (counts.dates) parts.push(counts.dates === 1 ? "One date needs attention." : `${numberWord(counts.dates)} dates need attention.`);
  if (parts.length) return parts.join(" ");
  if (totalOf(counts)) return "Nobody is waiting on you, and no date you control is close.";
  return inMotion ? "Everything in motion is waiting on someone else." : "Nothing is in motion either.";
}
