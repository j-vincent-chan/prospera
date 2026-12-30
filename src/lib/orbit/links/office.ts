/**
 * What a personal link's pages need to know of the office that made it: its
 * name, the holidays it counts working days on and its rule for the campus
 * date. A signed-in page has these from its context. Server only; it reads
 * one row, by the link's own office.
 */
import { cache } from "react";
import type { RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { FIXTURE_TEAM } from "@/lib/orbit/fixtures/data";
import type { OpenedPerson } from "@/lib/orbit/links/account";
import type { HolidayCalendar } from "@/lib/team/types";

export type PageOffice = { name: string; calendar: HolidayCalendar; routing: RoutingRule | null };

type Row = { name: string; routing_days: number; routing_day_type: RoutingRule["dayType"]; routing_holiday_calendar: HolidayCalendar };

/** `null` in fixtures mode. An office whose settings cannot be read counts on UCSF's holidays and has no campus date, as in `lib/orbit/context.ts`. */
export const readPageOffice = cache(async (opened: OpenedPerson | null): Promise<PageOffice> => {
  if (!opened) return { name: FIXTURE_TEAM.name, calendar: "ucsf", routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" } };
  const { data } = await opened.admin.from("teams").select("name, routing_days, routing_day_type, routing_holiday_calendar").eq("id", opened.link.teamId).maybeSingle();
  const r = data as Row | null;
  const calendar = r?.routing_holiday_calendar ?? "ucsf";
  return { name: r?.name ?? "your research development office", calendar, routing: r?.routing_days != null ? { days: r.routing_days, dayType: r.routing_day_type, holidayCalendar: calendar } : null };
});
