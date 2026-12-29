/**
 * How the Opportunities list is narrowed and ordered. Pure, and apart from
 * `opportunities.ts` because the browser narrows a person's own matches with
 * it, and should not have to load the rules with it.
 */
export const QUICK = ["time", "no_trial", "amount", "no_limit"] as const;
export type Quick = (typeof QUICK)[number];
export const QUICK_AMOUNT = 250_000;
export const QUICK_WORD: Record<Quick, string> = { time: "Time enough to write", no_trial: "No trial needed", amount: "$250,000 or more", no_limit: "No campus limit on file" };

export const ORDERS = ["first", "soon", "spare", "amount"] as const;
export type Order = (typeof ORDERS)[number];
export const ORDER_WORD: Record<Exclude<Order, "first">, string> = { soon: "Soonest date", spare: "Most time to spare", amount: "Largest award" };

/** What narrowing and ordering read. Null is "not on file", which never passes a filter and always sorts last. */
export type OppFacts = {
  /** The date worked to: the campus's own where one is ahead, otherwise the sponsor's. */
  on: string | null;
  /** Working days left beyond what one like it usually takes. */
  spare: number | null;
  /** Applications are taken at any time, and no campus date is ahead: there is always time to write. */
  rolling?: boolean;
  ceiling: number | null;
  trial: "required" | "allowed" | "not_allowed" | "unknown";
  limited: boolean;
};

const PASSES: Record<Quick, (f: OppFacts) => boolean> = {
  time: (f) => f.rolling === true || (f.spare != null && f.spare >= 0),
  no_trial: (f) => f.trial === "allowed" || f.trial === "not_allowed",
  amount: (f) => f.ceiling != null && f.ceiling >= QUICK_AMOUNT,
  no_limit: (f) => !f.limited,
};

const spareOf = (f: OppFacts): number | null => (f.rolling ? Infinity : f.spare);
const nullsLast = <T>(a: T | null, b: T | null, by: (x: T, y: T) => number): number => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : by(a, b));

/** Pure. Those that pass every filter, in the order asked for. "First" keeps the order given, and ties keep it too. */
export function narrowAndOrder<T>(items: readonly T[], factsOf: (item: T) => OppFacts, quick: readonly Quick[], order: Order): T[] {
  if (!quick.length && order === "first") return [...items];
  const kept = items.map((item) => ({ item, f: factsOf(item) })).filter(({ f }) => quick.every((q) => PASSES[q](f)));
  if (order === "soon") kept.sort((a, b) => nullsLast(a.f.on, b.f.on, (x, y) => x.localeCompare(y)));
  if (order === "spare") kept.sort((a, b) => nullsLast(spareOf(a.f), spareOf(b.f), (x, y) => (x === y ? 0 : y - x)));
  if (order === "amount") kept.sort((a, b) => nullsLast(a.f.ceiling, b.f.ceiling, (x, y) => y - x));
  return kept.map(({ item }) => item);
}
