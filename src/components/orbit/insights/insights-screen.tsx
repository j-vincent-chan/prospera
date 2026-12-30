"use client";

import Link from "next/link";
import { AheadBody } from "@/components/orbit/insights/ahead-body";
import { BriefingBody } from "@/components/orbit/insights/briefing-body";
import { FieldBody } from "@/components/orbit/insights/field-body";
import { chip, ConnectionsBody } from "@/components/orbit/landscape/landscape-screen";
import { overline } from "@/components/orbit/opportunity/styles";
import type { InsightsPage } from "@/lib/orbit/insights/model";
import { ORBIT_LABELS } from "@/lib/orbit/paths";
import { cn } from "@/lib/utils/cn";

/**
 * Insights, rebuilt (Insights spec, section 1): the frame. Each view is an
 * address of its own.
 */
export function InsightsScreen({ page }: { page: InsightsPage }) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.overline}</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.headline}</h1>
      </div>

      <nav aria-label={`${ORBIT_LABELS.landscape} views`} className="mt-3.5 flex flex-wrap gap-2.5">
        {page.tabs.map((t) => (
          <Link key={t.view} href={t.href} aria-current={t.current ? "page" : undefined} className={cn(chip, t.current ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
            {t.word}
          </Link>
        ))}
      </nav>

      {/* Keyed by its address, so a row held after "Shortlist" never shows under another community or filter. */}
      {page.body.view === "briefing" ? <BriefingBody key={page.body.lenses.find((l) => l.current)!.href} view={page.body} /> : null}
      {page.body.view === "ahead" ? <AheadBody key={page.body.windows.find((w) => w.current)!.href} view={page.body} /> : null}
      {page.body.view === "field" ? <FieldBody key={`${page.body.lenses.find((l) => l.current)?.href} ${page.body.chosen?.detail.key}`} view={page.body} /> : null}
      {page.body.view === "connections" ? <ConnectionsBody body={page.body} /> : null}
    </div>
  );
}
