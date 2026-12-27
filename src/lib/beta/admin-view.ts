/**
 * The administrators' screen, as an address: what is searched for, which
 * status is shown, which way it is sorted, which page. Pure, so the table's
 * links and the export share one reading of the query.
 */
import { ACCESS_STATUSES, type AccessStatus } from "@/lib/beta/access";

export const PAGE_SIZE = 25;
export const SEARCH_MAX = 100;

export type StatusFilter = AccessStatus | "all";
export type Sort = "newest" | "oldest";

export type WaitlistView = { q: string; status: StatusFilter; sort: Sort; page: number };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

export function parseView(params: Params): WaitlistView {
  const status = one(params.status);
  const page = Number.parseInt(one(params.page), 10);
  return {
    q: one(params.q).trim().toLowerCase().slice(0, SEARCH_MAX),
    status: (ACCESS_STATUSES as readonly string[]).includes(status) ? (status as AccessStatus) : "all",
    sort: one(params.sort) === "oldest" ? "oldest" : "newest",
    page: Number.isFinite(page) && page > 1 ? Math.min(page, 100_000) : 1,
  };
}

/** The address for a view, leaving out whatever is at its default. A change of search, status or sort starts at page one. */
export function viewHref(view: WaitlistView, change: Partial<WaitlistView> = {}, base = "/admin/waitlist"): string {
  const next = { ...view, ...change };
  if (!("page" in change)) next.page = 1;
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.status !== "all") params.set("status", next.status);
  if (next.sort !== "newest") params.set("sort", next.sort);
  if (next.page > 1) params.set("page", String(next.page));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/** Makes what was typed safe inside an `ilike` pattern: `%`, `_` and `\` mean themselves. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export type Counts = {
  /** Every address on the list. */
  total: number;
  pending: number;
  /** Approved, invited or accepted: everyone who currently holds an approval. */
  approved: number;
  /** Addresses an invitation email has gone to. */
  invitationsSent: number;
  /** Of those, the ones who have signed in. */
  invitationsAccepted: number;
};

/** Invitations accepted out of invitations sent, as a whole percent. Null when none has been sent. */
export function conversion(counts: Pick<Counts, "invitationsSent" | "invitationsAccepted">): number | null {
  if (counts.invitationsSent <= 0) return null;
  return Math.round((counts.invitationsAccepted / counts.invitationsSent) * 100);
}

export const pageCount = (total: number): number => Math.max(1, Math.ceil(total / PAGE_SIZE));
