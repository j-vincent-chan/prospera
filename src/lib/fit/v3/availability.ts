import {
  fundingListRowScope,
  type FundingListScopeRowInput,
} from "../../funding-opportunities/funding-list-row-scope";

export function availability(row: FundingListScopeRowInput & { expiration: string | null }, today: Date) {
  const asOf = new Date(today.toISOString().slice(0, 10));
  if (row.expiration && new Date(row.expiration) < asOf) return "Expired · historical fit only";
  const bucket = fundingListRowScope(row, asOf);
  if (bucket === "forecasted") return "Forecasted · verify opening date";
  if (bucket === "closed") return "Closed · historical fit only";
  if (!row.close_date || !Number.isFinite(Date.parse(row.close_date)))
    return "No verified deadline · check sponsor";
  return "Listed deadline " + row.close_date.slice(0, 10) + " · verify with sponsor";
}
